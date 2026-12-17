/**
 * engine/measure.js — per-frame measurement, multi-frame aggregation and the Metrics contract (02 §3.4–§3.5,
 * §8.2–§8.3) with the measurement rules of 01b §D1–D6 and D16.
 *
 * Pipeline per frame:
 *   1. pose R (transformation matrix, else Procrustes fallback)            geometry.poseForFrame
 *   2. iris ruler: horizontal ring diameter per eye, order-agnostic         geometry.irisMeasure
 *   3. perspective-correct back-projection of all 478 points at their own depth d + Δ_i
 *      (Δ_i = k_z·(w_i − w_iris), 01b D3) and frontalisation Q = Rᵀ(C − C_168) geometry.reconstructFace
 *   4. scale s = iris_px / K (px per mm at the iris plane), or from a user PD; distance d = f / s
 *   5. metrics on the frontal model (extractMetrics), PD_far = PD_near·(d + r)/d (01b D5)
 * Session: gates (quality.js) → robust aggregation (aggregate.js) → uncertainty model (01b D4/D5) →
 *   occlusion / glasses / coloured-lens / sanity rules → Metrics. Missing values are null, never NaN.
 * Pure module: no DOM, no globals.
 */
import { CALIBRATION, irisMmFor } from './config.js';
import { CANONICAL_468 } from './canonical-face.js';
import {
  LM, PAIRS, FACE_OVAL, DORSUM_MID, MIDLINE_FIT, LOWER_CONTOUR, JAW_CHAIN_R, JAW_CHAIN_L, BROW_LOWER, BROW_UPPER,
  IRIS_ALL, N_LANDMARKS,
} from './landmarks.js';
import {
  angleAt, clamp, focalLengthPx, irisMeasure, isFiniteArray, isNum, meanW, pointAtArcLength,
  polylineYAtX, poseForFrame, reconstructFace,
} from './geometry.js';
import { median, robustAggregate, rss, trueFraction } from './aggregate.js';
import { assessFrame, pushHistory, SILENT_REJECTS } from './quality.js';
import { sourcePrior } from './classify.js';   // call-time only (classify.js imports deriveRatios from here)

export const METRICS_SCHEMA = 'ooo.metrics/1';

// ── Metric catalogue ───────────────────────────────────────────────────────────────────────────
/** Keys whose sd uses σ_map (they feed the frame-width fit, 01b D4). */
const FIT_WIDTHS = ['templeWidth', 'faceWidth', 'cheekWidth', 'W_cb', 'W_temple'];
const SILHOUETTE = ['cheekFrontWidth', 'foreheadWidth', 'foreheadLowWidth', 'jawWidth', 'jawWidth172', 'jawWidth58', 'chinWidth',
  'faceLength', 'lowerFace', 'nasionMenton', 'L_n', 'W_fh', 'W_jaw'];
const EYE = ['pdMonoR', 'pdMonoL', 'eyeCentreDist', 'eyeWidth', 'exEx', 'enEn', 'irisCentreDist', 'pupilHeightDiff', 'canthalHeightDiff'];
const NOSE = ['noseWidthUpper', 'noseWidthPads', 'bridgeProtrusion'];
// everything else (browToPupil, browThickness, pupilToCheek, midFace, mouthWidth, cheekUnderEye) uses definitionSdMm.brow
const PD_KEYS = ['pd', 'pdNear'];
const DEG_DEF_SD = { jawAngle: 3, chinAngle: 3 };
const UNITLESS_DEF_SD = { superellipseN: 0.15, browArch: 0.02, halfWidthAsym: 0.01 };

/** Ratio definitions — the single place where shape ratios are defined (classify/recommend import deriveRatios). */
export const RATIO_DEFS = Object.freeze({
  // 02 §2.5 (deviation-from-canonical family)
  lengthToCheek: { num: 'faceLength', den: 'cheekWidth' },
  lengthToFace: { num: 'faceLength', den: 'faceWidth' },
  foreheadToCheek: { num: 'foreheadWidth', den: 'cheekWidth' },
  jawToCheek: { num: 'jawWidth172', den: 'cheekWidth' },
  jawToForehead: { num: 'jawWidth172', den: 'foreheadWidth' },
  chinToJaw: { num: 'chinWidth', den: 'jawWidth172' },
  lowerToMid: { num: 'lowerFace', den: 'midFace' },
  jawAngleDeg: { deg: 'jawAngle' },
  lengthIndex: { num: 'L_n', den: 'cheekWidth' },          // nasion→menton ÷ 234/454 (the mesh "R" classify.js uses)
  // 01 §1.1/§1.3 CONTOUR features as defined in 01b D6.3 (W(y) polygon crossings, n_se, θ_chin). Their canonical
  // values differ from 01's anthropometric priors (canonical F 0.80 vs 0.87, θ_chin 159° vs 128°), so they must be
  // z-scored against canonical-centred priors (canonicalBaseline()), never against 01 §1.3 directly (01b C6).
  contourR: { num: 'L_n', den: 'W_cb' },
  contourF: { num: 'W_fh', den: 'W_cb' },
  contourT: { num: 'W_jaw', den: 'W_cb' },
  contourJ: { unitless: 'superellipseN' },
  contourP: { deg: 'chinAngle' },
  // 01 §4 secondary traits
  eyeSpacing: { num: 'enEn', den: 'exEx' },
  noseLength: { num: 'midFace', den: 'L_n' },
  bridgeRel: { num: 'bridgeProtrusion', den: 'eyeCentreDist' },
  browToPupilRel: { num: 'browToPupil', den: 'eyeCentreDist' },
  browArch: { unitless: 'browArch' },
  halfWidthAsym: { unitless: 'halfWidthAsym' },
});

/** Map from 01's symbols to the keys in Metrics.mm (for readers of 01/01b). */
export const SYMBOLS = Object.freeze({
  W_cb: 'W_cb', W_temple: 'W_temple', W_fh: 'W_fh', W_jaw: 'W_jaw', L_n: 'L_n', L_10: 'faceLength', PD: 'pd',
  en_en: 'enEn', ex_ex: 'exEx', W_nb: 'noseWidthPads', h_browLow: 'browToPupil', t_brow: 'browThickness',
  n_se: 'superellipseN (unitless)', theta_chin: 'chinAngle (deg)',
});

const div = (a, b) => (isNum(a) && isNum(b) && b > 0 ? a / b : null);

/**
 * Shape and trait ratios from mm / deg / unitless values. Any missing input → null (never NaN).
 * @param {object} mm  @param {object} [deg]  @param {object} [unitless]
 */
export function deriveRatios(mm = {}, deg = {}, unitless = {}) {
  const out = {};
  for (const [k, d] of Object.entries(RATIO_DEFS)) {
    if (d.deg) out[k] = isNum(deg && deg[d.deg]) ? deg[d.deg] : null;
    else if (d.unitless) out[k] = isNum(unitless && unitless[d.unitless]) ? unitless[d.unitless] : null;
    else out[k] = div(mm && mm[d.num], mm && mm[d.den]);
  }
  return out;
}

// ── Geometry on the frontal model (mm) ─────────────────────────────────────────────────────────
/**
 * All metrics from a frontal face-frame point set in mm (x → subject's left, y up, z toward the camera).
 * Used for both the measurement (reconstructed points) and the synthetic ground truth (true 3D model),
 * so the two cannot drift apart by definition. Iris centres 468/473 must be present.
 * @returns {{ mm, deg, unitless, depth }} depth[key] = mean depth of the key's points behind the iris plane (mm)
 */
export function extractMetrics(Q) {
  const X = i => Q[3 * i], Y = i => Q[3 * i + 1], Z = i => Q[3 * i + 2];
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  const mm = {}, deg = {}, unitless = {}, depth = {};
  const zIris = (Z(LM.irisR) + Z(LM.irisL)) / 2;
  const dep = idx => zIris - mean(idx.map(Z));

  const yP = (Y(LM.irisR) + Y(LM.irisL)) / 2;
  const xMid = mean(DORSUM_MID.map(X));
  mm.irisCentreDist = Math.hypot(X(LM.irisR) - X(LM.irisL), Y(LM.irisR) - Y(LM.irisL)); depth.irisCentreDist = 0;
  mm.pdMonoR = Math.abs(X(LM.irisR) - xMid); mm.pdMonoL = Math.abs(X(LM.irisL) - xMid);
  const mRx = (X(LM.eyeOuterR) + X(LM.eyeInnerR)) / 2, mLx = (X(LM.eyeOuterL) + X(LM.eyeInnerL)) / 2;
  mm.eyeCentreDist = Math.abs(mLx - mRx); depth.eyeCentreDist = dep([LM.eyeOuterR, LM.eyeInnerR, LM.eyeOuterL, LM.eyeInnerL]);
  mm.eyeWidth = (Math.hypot(X(33) - X(133), Y(33) - Y(133)) + Math.hypot(X(263) - X(362), Y(263) - Y(362))) / 2;
  depth.eyeWidth = dep([33, 133, 263, 362]);
  for (const [k, [a, b]] of Object.entries(PAIRS)) { mm[k] = Math.abs(X(a) - X(b)); depth[k] = dep([a, b]); }

  mm.faceLength = Y(LM.top) - Y(LM.menton); depth.faceLength = dep([LM.top, LM.menton]);
  mm.midFace = Y(LM.nasion) - Y(LM.subnasale); depth.midFace = dep([LM.nasion, LM.subnasale]);
  mm.lowerFace = Y(LM.subnasale) - Y(LM.menton); depth.lowerFace = dep([LM.subnasale, LM.menton]);
  mm.nasionMenton = Y(LM.nasion) - Y(LM.menton); depth.nasionMenton = dep([LM.nasion, LM.menton]);
  mm.L_n = mm.nasionMenton; depth.L_n = depth.nasionMenton;
  mm.bridgeProtrusion = Z(LM.bridge) - (Z(LM.eyeInnerR) + Z(LM.eyeInnerL)) / 2; depth.bridgeProtrusion = 0;

  // Contour widths W(y) on the FACE_OVAL polygon (01 §1.1).
  const ox = FACE_OVAL.map(X), oy = FACE_OVAL.map(Y), oz = FACE_OVAL.map(Z);
  const widthAt = y => polygonWidthAtZ(ox, oy, oz, y);
  const w0 = widthAt(yP);
  if (w0) { mm.W_temple = w0.width; depth.W_temple = zIris - w0.z; }
  let best = null;
  // 0.5 mm grid: part of the W_cb definition (classify.js pins canonical values computed with it).
  for (let y = yP - 35; y <= yP + 5 + 1e-9; y += 0.5) { const w = widthAt(y); if (w && (!best || w.width > best.width)) best = { ...w, y }; }
  if (best) { mm.W_cb = best.width; depth.W_cb = zIris - best.z; }
  const browTop = (Math.max(...BROW_UPPER.R.map(Y)) + Math.max(...BROW_UPPER.L.map(Y))) / 2;
  const wfh = widthAt(browTop + 0.5 * (Y(LM.top) - browTop));
  if (wfh) { mm.W_fh = wfh.width; depth.W_fh = zIris - wfh.z; }
  const wj = widthAt((Y(LM.stomionUpper) + Y(LM.stomionLower)) / 2);
  if (wj) { mm.W_jaw = wj.width; depth.W_jaw = zIris - wj.z; }

  // Gonial angle by the classic two-tangent construction: total-least-squares lines through the ramus
  // (234, 93, 132, 58) and the lower mandibular border (136, 150, 149, 176, 148); the gonion is their
  // intersection projected onto the jaw contour. Smooth under landmark noise (a max-turning-vertex rule is not:
  // it jumps between 58 / 172 / 136). jawWidth = |Δx| of the two projected gonions.
  const gR = gonionTangent(RAMUS.R, BODY.R, JAW_CHAIN_R, X, Y), gL = gonionTangent(RAMUS.L, BODY.L, JAW_CHAIN_L, X, Y);
  if (gR && gL) {
    mm.jawWidth = Math.abs(gR.p[0] - gL.p[0]); depth.jawWidth = depth.jawWidth172;
    deg.jawAngle = (gR.angle + gL.angle) / 2;
  }
  // Chin angle θ_chin at 152 between the contour points at arc length 0.15·W_cb (01b C29 / D6.3).
  if (isNum(mm.W_cb)) {
    const s = 0.15 * mm.W_cb;
    const chainR = [...JAW_CHAIN_R].reverse().map(i => [X(i), Y(i)]), chainL = [...JAW_CHAIN_L].reverse().map(i => [X(i), Y(i)]);
    deg.chinAngle = angleAt(pointAtArcLength(chainR, s), [X(152), Y(152)], pointAtArcLength(chainL, s));
  }
  // Jaw squareness n_se (01b D6.3): a = W(0)/2, b = y_0 − y_152, least squares on lower-contour points with y < 0.
  if (isNum(mm.W_temple)) {
    const a = mm.W_temple / 2, b = yP - Y(LM.menton);
    const pts = LOWER_CONTOUR.filter(i => Y(i) < yP).map(i => [Math.abs((X(i) - xMid) / a), Math.abs((Y(i) - yP) / b)]);
    unitless.superellipseN = fitSuperellipseN(pts);
  }

  // Brows (01 §1.1 / §4).
  const browAt = (chain, xp) => polylineYAtX(chain.map(X), chain.map(Y), xp);
  const sides = [['R', LM.irisR, LM.cheekUnderEyeR], ['L', LM.irisL, LM.cheekUnderEyeL]];
  const b2p = [], thick = [], p2c = [], arch = [];
  for (const [s, ip, ck] of sides) {
    const lo = browAt(BROW_LOWER[s], X(ip)), up = browAt(BROW_UPPER[s], X(ip));
    if (isNum(lo)) b2p.push(lo - Y(ip));
    if (isNum(lo) && isNum(up)) thick.push(up - lo);
    p2c.push(Y(ip) - Y(ck));
    arch.push(archIndex(BROW_UPPER[s].map(i => [X(i), Y(i)])));
  }
  if (b2p.length) mm.browToPupil = mean(b2p);
  if (thick.length) mm.browThickness = mean(thick);
  mm.pupilToCheek = mean(p2c);
  unitless.browArch = mean(arch);

  // Asymmetry against the least-squares midline (01b D6.5): x = a + b·y.
  const ml = MIDLINE_FIT.map(i => [X(i), Y(i)]);
  const my = mean(ml.map(p => p[1])), mx = mean(ml.map(p => p[0]));
  let sxy = 0, syy = 0;
  for (const [x, y] of ml) { sxy += (x - mx) * (y - my); syy += (y - my) ** 2; }
  const slope = syy > 0 ? sxy / syy : 0, norm = Math.hypot(slope, 1);
  const h = i => (X(i) * slope + Y(i)) / norm;
  mm.pupilHeightDiff = h(LM.irisR) - h(LM.irisL);
  mm.canthalHeightDiff = h(LM.eyeInnerR) - h(LM.eyeInnerL);
  if (w0 && isNum(mm.W_cb)) {
    const xm = mx + slope * (yP - my);
    unitless.halfWidthAsym = Math.abs((w0.right - xm) - (xm - w0.left)) / mm.W_cb;
  }
  return { mm, deg, unitless, depth };
}

function polygonWidthAtZ(px, py, pz, y) {
  let lo = Infinity, hi = -Infinity, zlo = 0, zhi = 0, hits = 0;
  const n = px.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, y0 = py[i], y1 = py[j];
    if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
      const t = (y - y0) / (y1 - y0);
      const x = px[i] + t * (px[j] - px[i]), z = pz[i] + t * (pz[j] - pz[i]);
      if (x < lo) { lo = x; zlo = z; }
      if (x > hi) { hi = x; zhi = z; }
      hits++;
    }
  }
  return hits >= 2 ? { width: hi - lo, left: lo, right: hi, z: (zlo + zhi) / 2 } : null;
}

const RAMUS = { R: [234, 93, 132, 58], L: [454, 323, 361, 288] };
const BODY = { R: [136, 150, 149, 176, 148], L: [365, 379, 378, 400, 377] };
function tlsLine(pts) {
  const n = pts.length, mx = pts.reduce((s, p) => s + p[0], 0) / n, my = pts.reduce((s, p) => s + p[1], 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of pts) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { c: [mx, my], d: [Math.cos(th), Math.sin(th)] };
}
function gonionTangent(ramus, body, chain, X, Y) {
  const r = tlsLine(ramus.map(i => [X(i), Y(i)])), b = tlsLine(body.map(i => [X(i), Y(i)]));
  const det = r.d[0] * (-b.d[1]) - r.d[1] * (-b.d[0]);
  if (Math.abs(det) < 1e-9) return null;
  const dx = b.c[0] - r.c[0], dy = b.c[1] - r.c[1];
  const t = (dx * (-b.d[1]) - dy * (-b.d[0])) / det;
  const g = [r.c[0] + t * r.d[0], r.c[1] + t * r.d[1]];
  // orient: ramus toward its top point, body toward the chin
  const top = [X(ramus[0]), Y(ramus[0])], chin = [X(body[body.length - 1]), Y(body[body.length - 1])];
  let u = r.d; if ((top[0] - g[0]) * u[0] + (top[1] - g[1]) * u[1] < 0) u = [-u[0], -u[1]];
  let v = b.d; if ((chin[0] - g[0]) * v[0] + (chin[1] - g[1]) * v[1] < 0) v = [-v[0], -v[1]];
  const angle = Math.acos(clamp(u[0] * v[0] + u[1] * v[1], -1, 1)) * 180 / Math.PI;
  // project g onto the jaw polyline
  const pts = chain.map(i => [X(i), Y(i)]);
  let best = null, bd = Infinity;
  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k], c = pts[k + 1], ex = c[0] - a[0], ey = c[1] - a[1], L2 = ex * ex + ey * ey || 1;
    const tt = clamp(((g[0] - a[0]) * ex + (g[1] - a[1]) * ey) / L2, 0, 1);
    const q = [a[0] + tt * ex, a[1] + tt * ey], dd = Math.hypot(q[0] - g[0], q[1] - g[1]);
    if (dd < bd) { bd = dd; best = q; }
  }
  return { p: best, corner: g, angle };
}

/** Least-squares n for |X|^n + |Y|^n = 1 (grid 1.0–8.0 then golden-section refinement). */
export function fitSuperellipseN(pts) {
  if (!pts.length) return null;
  const E = n => { let e = 0; for (const [x, y] of pts) { const r = x ** n + y ** n - 1; e += r * r; } return e; };
  let bn = 1, be = Infinity;
  for (let n = 1; n <= 8 + 1e-9; n += 0.1) { const e = E(n); if (e < be) { be = e; bn = n; } }
  let lo = Math.max(1, bn - 0.1), hi = Math.min(8, bn + 0.1);
  const gr = (Math.sqrt(5) - 1) / 2;
  for (let it = 0; it < 30; it++) {
    const c = hi - gr * (hi - lo), d = lo + gr * (hi - lo);
    if (E(c) < E(d)) hi = d; else lo = c;
  }
  return (lo + hi) / 2;
}

function archIndex(pts) {        // pts ordered tail → head (70 … 107); max elevation above the chord / chord length
  const a = pts[0], b = pts[pts.length - 1];
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  if (!(L > 0)) return null;
  let m = 0;
  for (let k = 1; k < pts.length - 1; k++) {
    const t = ((pts[k][0] - a[0]) * dx + (pts[k][1] - a[1]) * dy) / (L * L);
    const yc = a[1] + t * dy;
    m = Math.max(m, (pts[k][1] - yc) * Math.abs(dx) / L);
  }
  return m / L;
}

// ── Occlusion patches (02 §4.3) ────────────────────────────────────────────────────────────────
const deltaE76 = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const isLab = p => Array.isArray(p) && p.length >= 3 && p.every(isNum);
/** Plausible skin in CIE Lab (broad: all Fitzpatrick types, camera white-balance drift). */
export function isSkinLike(p) {
  if (!isLab(p)) return false;
  const [L, a, b] = p, h = Math.atan2(b, a) * 180 / Math.PI, C = Math.hypot(a, b);
  return L >= 15 && L <= 95 && C >= 6 && C <= 50 && h >= 15 && h <= 85;
}

/**
 * Per-frame occlusion classification from FaceFrame.pixels.patches (ΔE76 > cal.occlusion.deltaE vs skin reference).
 * @returns {{ checked:boolean, occluded:Record<string,boolean>, deltaE:Record<string,number>, reference:number[]|null }}
 */
export function classifyPatches(patches, cal = CALIBRATION) {
  const out = { checked: false, occluded: {}, deltaE: {}, reference: null, cheeksSkin: null };
  if (!patches || typeof patches !== 'object') return out;
  const cR = isSkinLike(patches.cheekR) ? patches.cheekR : null, cL = isSkinLike(patches.cheekL) ? patches.cheekL : null;
  const fc = isSkinLike(patches.foreheadC) ? patches.foreheadC : null;
  const refs = [cR, cL].filter(Boolean);
  out.cheeksSkin = refs.length > 0;
  const ref = refs.length ? refs[0].map((_, k) => refs.reduce((s, r) => s + r[k], 0) / refs.length) : fc;
  if (!ref) return out;
  out.checked = true; out.reference = ref;
  const refFor = name => (/R$/.test(name) && cR) || (/L$/.test(name) && cL) || ref;
  for (const name of ['templeR', 'templeL', 'foreheadR', 'foreheadL', 'foreheadC', 'chin', 'jawR', 'jawL', 'nose', 'cheekR', 'cheekL']) {
    const p = patches[name];
    if (!isLab(p)) continue;
    const r = name.startsWith('cheek') ? (fc || ref) : refFor(name);
    const dE = deltaE76(p, r);
    out.deltaE[name] = dE;
    out.occluded[name] = name.startsWith('cheek') ? !isSkinLike(p) : dE > cal.occlusion.deltaE;
  }
  return out;
}

// ── Per-frame measurement ──────────────────────────────────────────────────────────────────────
/**
 * @param {FaceFrame} faceFrame
 * @param {{ calibration?, pdOverrideMm?, sex?: 'F'|'M', pose? }} [opts]
 * @returns {FrameSample} { t, ok, reject, weight, pose, pxPerMm, distanceMm, iris, mm, deg, unitless, ratios, depth, obs, scaleMethod }
 */
export function measureFrame(faceFrame, opts = {}) {
  const cal = opts.calibration || CALIBRATION, g = cal.gates;
  const t = faceFrame && isNum(faceFrame.t) ? faceFrame.t : 0;
  const sample = { t, ok: false, reject: [], weight: 0, pose: null, pxPerMm: null, distanceMm: null, iris: null,
    mm: null, deg: null, unitless: null, ratios: null, depth: null, obs: null, scaleMethod: null, flags: {} };
  const L = faceFrame && faceFrame.landmarks, img = faceFrame && faceFrame.image;
  if (!L || !img || !(img.width > 0 && img.height > 0) || L.length < N_LANDMARKS * 3) { sample.reject.push('no-face'); return sample; }
  if (!isFiniteArray(L, N_LANDMARKS * 3)) { sample.reject.push('non-finite'); return sample; }
  const W = img.width, H = img.height;
  sample.obs = observePixels(faceFrame.pixels, cal);

  const pose = opts.pose || poseForFrame(faceFrame, cal);
  if (!pose || !pose.R || !pose.R.every(isNum)) { sample.reject.push('no-pose'); return sample; }
  sample.pose = pose;

  const f = focalLengthPx(W, H, cal.hfovLongDeg);
  const iris = irisMeasure(L, W, H, f);
  sample.iris = { rPx: iris.R.dH, lPx: iris.L.dH, meanPx: iris.meanPx, ringAgree: iris.ringAgreeMax, asym: iris.asym, swapped: iris.swapped };
  if (!iris.finite) { sample.reject.push('iris-invalid'); return sample; }
  if (iris.ringAgreeMax > g.irisRingAgreeMax) sample.reject.push('iris-ring');
  // 05 A13: an elliptical ring between irisRingSoft and irisRingAgreeMax only down-weights the frame
  const ringW = iris.ringAgreeMax > (g.irisRingSoft ?? Infinity) && iris.ringAgreeMax <= g.irisRingAgreeMax
    ? Math.exp(-0.5 * ((iris.ringAgreeMax - g.irisRingSoft) / (g.irisRingSoftSd || 0.10)) ** 2) : 1;
  if (iris.asym > g.irisAsymMax) sample.reject.push('iris-asym');
  const bs = faceFrame.blendshapes;
  if (bs && Math.max(bs.eyeBlinkLeft || 0, bs.eyeBlinkRight || 0) > g.blinkMax) sample.reject.push('blink');

  const K = irisMmFor(cal, opts.sex);
  const sIris = iris.meanPx / K;
  const pers = cal.perspective;
  const r = cal.pd.irisToRotationCentreMm;

  // Depth reference: the iris landmarks' own z, sanity-checked against the eye corners (≈ 4.5 mm behind).
  let kz = pers.enabled ? pers.kz : 0;
  let wRef = meanW(L, W, IRIS_ALL);
  const wCorners = meanW(L, W, [LM.eyeOuterR, LM.eyeInnerR, LM.eyeOuterL, LM.eyeInnerL]);
  if (kz && Math.abs((kz * (wCorners - wRef)) / sIris - pers.irisVsCornerMm) > pers.irisVsCornerTolMm) {
    wRef = wCorners - (pers.irisVsCornerMm * sIris) / kz;
    sample.flags.depthRefFallback = true;
  }
  const build = kzUse => reconstructFace(L, W, H, pose.R, { focalPx: f, kz: kzUse, wRef });
  const scaleFrom = recon => {
    if (isNum(opts.pdOverrideMm) && opts.pdOverrideMm > 0) {
      // PD_far(px at the iris plane) depends on s through the rotation radius → fixed-point iteration.
      let s = sIris;
      for (let it = 0; it < 4; it++) {
        const g = gazeToPrimary(recon, s, r, cal.pd.convergence, opts.gazeTargetMm);
        s = Math.hypot(g.R[0] - g.L[0], g.R[1] - g.L[1]) / opts.pdOverrideMm;
      }
      return { s, method: 'pd-override' };
    }
    return { s: sIris, method: 'iris' };
  };
  let rec = build(kz);
  let sc = scaleFrom(rec);
  if (kz) {
    // Plausibility of the silhouette depth Δz(234/454) (01b D3): outside [35, 80] mm → rescale to 55 mm.
    const dCheek = (rec.depthPx[234] + rec.depthPx[454]) / 2 / sc.s;
    const [lo, hi] = pers.cheekDepthMm;
    if (!(dCheek >= lo && dCheek <= hi)) {
      kz = dCheek > 1 ? kz * (pers.cheekDepthFallbackMm / dCheek) : 0;
      sample.flags.perspectiveFallback = true;
      rec = build(kz);
      sc = scaleFrom(rec);
    }
    sample.cheekDepthMm = dCheek;
  }
  const s = sc.s;
  if (!(isNum(s) && s > 0)) { sample.reject.push('scale-invalid'); return sample; }
  const d = f / s;
  const Qmm = new Float64Array(rec.Q.length);
  for (let i = 0; i < Qmm.length; i++) Qmm[i] = rec.Q[i] / s;
  // Near → far (01b D5, generalised to 3D): each iris centre lies on the line from its rotation centre (r mm
  // behind the iris plane) to the fixation target (the camera by default). Rotate it back to primary gaze.
  const pdNear = Math.hypot(Qmm[3 * LM.irisR] - Qmm[3 * LM.irisL], Qmm[3 * LM.irisR + 1] - Qmm[3 * LM.irisL + 1]);
  const gz = gazeToPrimary(rec, s, r, cal.pd.convergence, opts.gazeTargetMm);
  for (const [idx, p] of [[LM.irisR, gz.R], [LM.irisL, gz.L]]) for (let k = 0; k < 3; k++) Qmm[3 * idx + k] = p[k] / s;

  const ex = extractMetrics(Qmm);
  ex.mm.pdNear = pdNear;
  ex.mm.pd = ex.mm.irisCentreDist;
  ex.depth.pd = ex.depth.pdNear = 0;
  sample.pdD5 = pdNear * (cal.pd.convergence ? (d + r) / d : 1);   // 01b D5 closed form, for cross-checks
  sample.unitlessChecks = { irisToExEx: (iris.meanPx / s) / ex.mm.exEx, irisMmApparent: iris.meanPx / s };

  sample.pxPerMm = s; sample.distanceMm = d; sample.scaleMethod = sc.method; sample.focalPx = f;
  sample.mm = ex.mm; sample.deg = ex.deg; sample.unitless = ex.unitless; sample.depth = ex.depth;
  sample.ratios = deriveRatios(ex.mm, ex.deg, ex.unitless);
  sample.poseW = Math.exp(-((pose.yaw / g.weightYawDeg) ** 2) - (pose.pitch / g.weightPitchDeg) ** 2);
  sample.weight = sample.poseW * ringW;
  sample.ok = sample.reject.length === 0;
  return sample;
}

/**
 * Primary-gaze iris centres (Q frame, iris-plane px). The measured centre q sits on the ray from its rotation
 * centre to the fixation target F: COR = q − r·(F − q)/|F − q|; primary = COR + r·ẑ. For a target on the
 * midline this reproduces PD_far = PD_near·(d + r)/d (01b D5). gazeTargetMm: fixation point in camera
 * coordinates (mm, x right / y up / z toward the viewer); default the camera itself.
 */
export function gazeToPrimary(rec, s, rMm, enabled = true, gazeTargetMm = null) {
  const q = i => [rec.Q[3 * i], rec.Q[3 * i + 1], rec.Q[3 * i + 2]];
  const qR = q(LM.irisR), qL = q(LM.irisL);
  if (!enabled) return { R: qR, L: qL };
  const F = gazeTargetMm ? rec.toQ(gazeTargetMm[0] * s, gazeTargetMm[1] * s, gazeTargetMm[2] * s) : rec.cameraQ;
  const rp = rMm * s;
  const one = c => {
    const v = [F[0] - c[0], F[1] - c[1], F[2] - c[2]], n = Math.hypot(v[0], v[1], v[2]) || 1;
    return [c[0] - (rp * v[0]) / n, c[1] - (rp * v[1]) / n, c[2] - (rp * v[2]) / n + rp];
  };
  return { R: one(qR), L: one(qL) };
}

function observePixels(px, cal) {
  if (!px || typeof px !== 'object') return { patches: null, accessoryEyeFrac: null, lateralFabricFrac: null, faceLuma: null, clipped: null };
  return {
    patches: classifyPatches(px.patches, cal),
    lab: px.patches ? { cheekR: px.patches.cheekR, cheekL: px.patches.cheekL, browR: px.patches.browR, browL: px.patches.browL } : null,
    accessoryEyeFrac: isNum(px.accessoryEyeFrac) ? px.accessoryEyeFrac : null,
    lateralFabricFrac: isNum(px.lateralFabricFrac) ? px.lateralFabricFrac : null,
    faceLuma: isNum(px.faceLuma) ? px.faceLuma : null, bgLuma: isNum(px.bgLuma) ? px.bgLuma : null,
    clipped: isNum(px.clipped) ? px.clipped : null,
  };
}

// ── Aggregation into Metrics ───────────────────────────────────────────────────────────────────
/**
 * @param {FrameSample[]} samples   (only samples with ok && accepted !== false are aggregated)
 * @param {{ calibration?, pdOverrideMm?, sex?, userReports?, source?, total?, spanMs?, rejectCounts?, minAccepted? }} opts
 * @returns {Metrics}
 */
export function aggregateSamples(samples, opts = {}) {
  const cal = opts.calibration || CALIBRATION, scan = cal.scan;
  const all = (samples || []).filter(Boolean);
  const acc = all.filter(s => s.ok && s.accepted !== false && s.mm);
  const source = opts.source || (all[0] && all[0].source) || 'camera';
  const isPhoto = source === 'photo';
  const user = opts.userReports || {};
  const minAccepted = opts.minAccepted ?? (isPhoto ? 1 : scan.minAccepted);
  const ts = acc.map(s => s.t);
  const spanMs = acc.length ? Math.max(...ts) - Math.min(...ts) : 0;
  const aggOpts = { madK: scan.madK, madFloorRel: scan.madFloorRel, trim: scan.trim, kappa: isPhoto ? 1 : scan.kappa };
  const w = acc.map(s => s.weight);

  const aggGroup = group => {
    const keys = new Set();
    for (const s of acc) for (const k of Object.keys(s[group] || {})) keys.add(k);
    const o = {};
    for (const k of keys) o[k] = robustAggregate(acc.map(s => (s[group] ? s[group][k] : null)), w, aggOpts);
    return o;
  };
  const A = { mm: aggGroup('mm'), deg: aggGroup('deg'), unitless: aggGroup('unitless'), ratios: aggGroup('ratios') };
  const depthMed = {};
  for (const k of Object.keys(A.mm)) depthMed[k] = median(acc.map(s => s.depth && s.depth[k]));
  const distanceMm = median(acc.map(s => s.distanceMm));
  const pxPerMm = median(acc.map(s => s.pxPerMm));
  const scaleMethod = acc.length ? acc[0].scaleMethod : (isNum(opts.pdOverrideMm) ? 'pd-override' : 'iris');
  const perspectiveFallback = trueFraction(acc.map(s => !!s.flags.perspectiveFallback)) > scan.majority;

  // ── flags from pixels (all valid frames: occlusion is a property of the person, not of the frame) ──
  const obsFrames = all.filter(s => s.obs);
  const frac = fn => trueFraction(obsFrames.map(fn));
  const occ = name => s => (s.obs.patches && s.obs.patches.checked && name in s.obs.patches.occluded ? s.obs.patches.occluded[name] : null);
  const maj = fn => { const f = frac(fn); return f === null ? null : f >= scan.majority; };
  const any = (...names) => s => { const v = names.map(n => occ(n)(s)); return v.every(x => x === null) ? null : v.some(x => x === true); };
  const occlusionChecked = obsFrames.some(s => s.obs.patches && s.obs.patches.checked);
  const cov = user.covering || null;
  const flags = {
    occlusionChecked,
    occludedTemples: !!maj(any('templeR', 'templeL')),
    occludedForehead: !!maj(any('foreheadR', 'foreheadL', 'foreheadC')),
    occludedLowerFace: !!maj(s => { const c = occ('chin')(s), a = occ('jawR')(s), b = occ('jawL')(s); return [c, a, b].every(x => x === null) ? null : c === true || (a === true && b === true); }),
    occludedNose: !!maj(occ('nose')),
    occludedCheeks: !!maj(s => (s.obs.patches && s.obs.patches.reference ? !s.obs.patches.cheeksSkin : null)),
    // 05 E-11 (RT-07): no segmenter on the real path → the customer's answer (a tight hijab) counts like a detection
    fabricBounded: user.fabricBounded === true || !!maj(s => (isNum(s.obs.lateralFabricFrac) ? s.obs.lateralFabricFrac >= cal.occlusion.fabricBoundedFrac : null)),
    glassesChecked: user.wearingGlasses === true || user.wearingGlasses === false || obsFrames.some(s => isNum(s.obs.accessoryEyeFrac)),
    glassesWorn: user.wearingGlasses === true || !!maj(s => (isNum(s.obs.accessoryEyeFrac) ? s.obs.accessoryEyeFrac > cal.occlusion.accessoryEyeFracMax : null)),
    lowLight: !!maj(s => (isNum(s.obs.faceLuma) ? s.obs.faceLuma < cal.gates.luma[0] : null)),
    fromPhoto: isPhoto,
    perspectiveFallback,
  };
  if (cov === 'hijab' || cov === 'ghutra') flags.occludedForehead = true;
  if (cov === 'niqab') { flags.occludedLowerFace = true; flags.occludedNose = true; }
  flags.niqab = cov === 'niqab' || (flags.occludedLowerFace && (flags.occludedNose || flags.occludedCheeks));
  flags.beard = !flags.niqab && flags.occludedLowerFace;
  flags.covering = cov || (flags.niqab ? 'niqab' : (flags.occludedTemples || flags.occludedForehead) ? 'detected' : null);

  // ── children FIRST (05 E-11, RT-05): an adult-size iris on a small face raises the scale-free iris ratio exactly like a
  //    circle lens. A child-sized face (dispenser ex–ex < 84 mm, or W_cb < 125 with PD < 56) turns the iris ruler off and
  //    takes the kids path — never the "coloured lenses" statement.
  // Round 2 (ADV-7, E2.1): ex–ex alone is the PD in disguise, so "ex–ex < 84" told every adult with a PD under ≈ 57 mm
  // that she was a child. The hypothesis now needs a face that is small in BOTH width and PD against the ADULT priors of
  // the declared audience (له / لها: that sex's priors, strict; للكل — who may be a child — the smaller adult prior, looser).
  const sn0 = cal.sanity, ch = sn0.childHint || {};
  const aVal = k => (A.mm[k] && isNum(A.mm[k].value) ? A.mm[k].value : null);
  const wcbD = isNum(aVal('W_cb')) ? aVal('W_cb') * cal.instrument.wcbScale : null;
  const pdA = aVal('pd');
  const declaredSex = opts.sex === 'F' || opts.sex === 'M' ? opts.sex : null;
  const adult = (ch.adult && ch.adult[declaredSex || 'F']) || null;
  const zLim = (declaredSex ? ch.declared : ch.undeclared) || {};
  const childZ = adult && isNum(wcbD) && isNum(pdA) ? { w: (wcbD - adult.wMu) / adult.wSd, pd: (pdA - adult.pdMu) / adult.pdSd } : null;
  const childHypothesis = scaleMethod === 'iris' && user.coloredLenses !== true && acc.length > 0 && !!childZ &&
    childZ.w < zLim.zW && childZ.pd < zLim.zPD;
  // ── coloured / circle lenses (01b C4, D1) ──
  const ratioIris = median(acc.map(s => s.unitlessChecks && s.unitlessChecks.irisToExEx));
  const cl = cal.coloredLens;
  const rMean = (opts.sex && cl.ratioMeanBySex[opts.sex]) || cl.ratioMean;
  const irisZExEx = isNum(ratioIris) ? (ratioIris - rMean) / (rMean * cl.ratioRelSd) : null;
  // Round 2 (E2.1, ADV-7): an oversized apparent iris shrinks EVERY iris-scaled millimetre alike, while a small PD shrinks
  // only the eye spacing and a narrow face only the width. The lens test therefore reads the iris against the ex–ex AND
  // against the face width (the same ruler, so both deviations are scale-free in effect) and flags only when BOTH read
  // small: z = min(z_exEx, z_width). A small-PD adult with an ordinary face width, or a narrow face with an ordinary PD, is
  // sized; a lens (both shifted by the same factor) is still caught. Natural-eye false alarms fall (both > 1.5 is rarer
  // than one > 1.5). Width only when the contour is the face's own (no fabric / niqab / covered cheeks); else ex–ex alone.
  const joint = cl.joint || null;
  const wMesh = aVal('W_cb');
  const widthUsable = !!joint && isNum(wMesh) && wMesh > 0 && !flags.fabricBounded && !flags.niqab && !flags.occludedCheeks;
  let irisZ = irisZExEx, irisZWidth = null, lensTest = 'ex-ex';
  if (isNum(irisZExEx) && widthUsable) {
    // both deviations in the same (relative, linear) form as the ex–ex z above: (prior / measured − 1) / relSd
    const wp = joint.widthPrior[declaredSex || 'pooled'];
    const sI = joint.irisRelSd, sWa = wp.sd / wp.mu;
    const sW = Math.sqrt(sI * sI + sWa * sWa + joint.widthExtraRelSd ** 2);
    irisZWidth = ((wp.mu / cal.instrument.wcbScale) / wMesh - 1) / sW;
    irisZ = Math.min(irisZExEx, irisZWidth); lensTest = 'joint';
  }
  // D1: the one-tap answer OR the scale-free check disables the iris ruler (strict by default, see config.js).
  flags.coloredLensReported = user.coloredLenses === true;                           // 05 E-11: 'lenses' only for a "yes"
  flags.coloredLensSuspected = user.coloredLenses === true || (!childHypothesis && isNum(irisZ) && irisZ > cl.zFlag);
  const zBlocks = !childHypothesis && isNum(irisZ) && (irisZ > cl.zHard || (irisZ > cl.zFlag && !(cl.userAnswerOverridesZ && user.coloredLenses === false)));
  const lensBlocks = user.coloredLenses === true || zBlocks;
  // 05 E-06 (RT-16): a gallery photo of unknown focal length cannot carry the iris ruler (Δz/d scales with f)
  if (user.scaleUnreliable === 'photo-focal-unknown') flags.scaleUnreliable = 'photo-focal-unknown';
  flags.irisScaleDisabled = scaleMethod === 'iris' && (lensBlocks || flags.glassesWorn || childHypothesis || !!flags.scaleUnreliable);
  flags.childHypothesis = childHypothesis;
  flags.coloredLensTest = lensTest;

  // ── uncertainty model ──
  const sigmaScale = scaleMethod === 'pd-override'
    ? cal.scale.pdOverrideSdMm / opts.pdOverrideMm
    : cal.scale.irisRelSd;
  const zRel = perspectiveFallback ? cal.perspective.fallbackSdMm / cal.perspective.cheekDepthFallbackMm : cal.perspective.zRelSd;
  const perspK = Math.hypot(cal.hfovRelSd, zRel);
  const mult = { ...Object.fromEntries(Object.keys(A.mm).map(k => [k, 1])) };
  // 02 §4.3: covered temples → the eye-level silhouette / temple widths are predicted, not observed (SD × 2.5);
  // a fabric-bounded contour also makes the cheek-level width a lower bound.
  if (flags.occludedTemples || flags.fabricBounded) for (const k of ['templeWidth', 'faceWidth', 'W_temple']) mult[k] *= cal.occlusion.sdMultiplier;
  if (flags.fabricBounded) for (const k of ['cheekWidth', 'W_cb']) mult[k] *= cal.occlusion.sdMultiplier;
  const lowerKeys = ['jawWidth', 'jawWidth172', 'jawWidth58', 'chinWidth', 'W_jaw'];
  if (flags.beard) for (const k of lowerKeys) mult[k] = (mult[k] || 1) * cal.occlusion.beardSdMultiplier;
  const photoMult = isPhoto ? cal.photo.sdMultiplier : 1;

  const mm = {}, sd = {};
  for (const [k, a] of Object.entries(A.mm)) {
    mm[k] = a.value;
    if (!isNum(a.value)) { sd[k] = null; continue; }
    const v = a.value, D = distanceMm || 400, dep = Math.max(0, depthMed[k] || 0);
    let def;
    if (FIT_WIDTHS.includes(k)) def = cal.mapSdMm;
    else if (SILHOUETTE.includes(k)) def = cal.definitionSdMm.silhouette;
    else if (EYE.includes(k)) def = cal.definitionSdMm.eye;
    else if (NOSE.includes(k)) def = cal.definitionSdMm.nose;
    else if (PD_KEYS.includes(k)) def = cal.pd.floorSdMm;
    else def = cal.definitionSdMm.brow;
    const scaleTerm = ['pupilHeightDiff', 'canthalHeightDiff'].includes(k) ? 0 : Math.abs(v) * sigmaScale;
    const persp = Math.abs(v) * (dep / D) * perspK;
    const floor = Math.abs(v) * cal.landmarkFloorRel;
    const convTerm = k === 'pd' || k === 'pdMonoR' || k === 'pdMonoL' ? (mm.pdNear || v) * 3 / D : 0;   // r = 10 ± 3 mm
    sd[k] = rss(a.se, scaleTerm, persp, floor, def, convTerm) * (mult[k] || 1) * photoMult;
  }
  const deg = {}, degSd = {};
  for (const [k, a] of Object.entries(A.deg)) {
    deg[k] = a.value; degSd[k] = isNum(a.value) ? rss(a.se, DEG_DEF_SD[k] || 3) * (flags.beard ? cal.occlusion.beardSdMultiplier : 1) * photoMult : null;
  }
  const unitless = {}, unitlessSd = {};
  for (const [k, a] of Object.entries(A.unitless)) {
    unitless[k] = a.value;
    unitlessSd[k] = isNum(a.value) ? rss(a.se, UNITLESS_DEF_SD[k] || 0.05) * (flags.beard && k === 'superellipseN' ? cal.occlusion.beardSdMultiplier : 1) * photoMult : null;
  }
  const ratios = {}, ratiosSd = {};
  for (const [k, a] of Object.entries(A.ratios)) {
    ratios[k] = a.value;
    ratiosSd[k] = isNum(a.value) ? ratioSd(k, a, { mm, sd, deg, degSd, unitless, unitlessSd, depthMed, D: distanceMm || 400, perspK, cal }) * photoMult : null;
  }

  // ── missing features (never hallucinated, 01 §0.2.4) ──
  const missing = new Set();
  const drop = (...keys) => keys.forEach(k => missing.add(k));
  if (flags.occludedForehead || flags.occludedTemples) drop('foreheadWidth', 'foreheadLowWidth', 'W_fh');
  if (flags.niqab) drop('jawWidth', 'jawWidth172', 'jawWidth58', 'chinWidth', 'W_jaw', 'faceLength', 'lowerFace', 'nasionMenton', 'L_n',
    'mouthWidth', 'noseWidthUpper', 'noseWidthPads', 'bridgeProtrusion', 'cheekWidth', 'cheekFrontWidth', 'faceWidth', 'templeWidth',
    'pupilToCheek', 'cheekUnderEye', 'midFace', 'jawAngle', 'chinAngle', 'superellipseN', 'halfWidthAsym');
  if (flags.fabricBounded) drop('jawWidth', 'jawWidth172', 'jawWidth58', 'chinWidth', 'W_jaw', 'jawAngle', 'chinAngle', 'superellipseN', 'halfWidthAsym');
  for (const k of missing) {
    if (k in mm) { mm[k] = null; sd[k] = null; }
    if (k in deg) { deg[k] = null; degSd[k] = null; }
    if (k in unitless) { unitless[k] = null; unitlessSd[k] = null; }
  }
  for (const [k, d] of Object.entries(RATIO_DEFS)) {
    const inputs = d.deg ? [d.deg] : d.unitless ? [d.unitless] : [d.num, d.den];
    if (inputs.some(x => missing.has(x))) { ratios[k] = null; ratiosSd[k] = null; }
  }
  // Width under a tight covering / niqab: lower bound + ex–ex regression (01b D6.4), σ ≥ 7 mm.
  // 01b's β̂ = 1.48 and the −4 mm temple offset are CALIPER relations, so the estimate is formed on the dispenser scale
  // (CALIBRATION.instrument) and stored back in MESH mm like every other mm value. It goes into its own fields
  // (W_cb_est / W_temple_est): mm.W_cb stays the observed (lower-bound) contour width, or null under a niqab where the
  // contour is the model's guess. recommend.js reads W_cb_est for covered faces.
  if ((flags.fabricBounded || flags.niqab) && isNum(mm.exEx)) {
    const fb = cal.fabricBounded, inst = cal.instrument;
    const visible = !flags.niqab && isNum(mm.W_cb) ? mm.W_cb * inst.wcbScale : 0;
    const est01 = Math.max(visible, fb.betaExEx * mm.exEx * inst.exExScale);
    mm.W_cb_est = est01 / inst.wcbScale; sd.W_cb_est = Math.max(fb.minSdMm / inst.wcbScale, sd.W_cb || 0);
    mm.W_temple_est = (est01 - fb.templeOffsetMm) / inst.contourTempleScale; sd.W_temple_est = Math.max(fb.minSdMm / inst.contourTempleScale, sd.W_temple || 0);
    if (flags.niqab) { mm.W_cb = null; sd.W_cb = null; mm.W_temple = null; sd.W_temple = null; }
    else if (isNum(sd.W_cb)) sd.W_cb = Math.max(fb.minSdMm / inst.wcbScale, sd.W_cb);
    flags.widthEstimated = 'ex-ex-regression';
    for (const k of ['contourR', 'contourF', 'contourT', 'lengthIndex', 'lengthToCheek', 'foreheadToCheek', 'jawToCheek']) { ratios[k] = null; ratiosSd[k] = null; }
  }

  // ── capture validity and rescan (01b D1, 02 §3.5) ──
  const rescan = [];
  if (acc.length < minAccepted) rescan.push('too-few-frames');
  if (!isPhoto && acc.length && spanMs < scan.minSpanMs) rescan.push('too-short');
  const rc = opts.rejectCounts || countRejects(all);
  const dominant = acc.length < minAccepted ? dominantRejects(rc) : [];
  for (const code of dominant) rescan.push(code);
  // 05 E-03: a scan refused mostly for SILENT iris codes (no per-frame chip) still tells the customer what to do
  const silentDominant = dominant.length > 0 && dominant.every(c => SILENT_REJECTS.includes(c));
  // 05 E-11 (MEAS-05): refuse for dispersion only when the AGGREGATE is uncertain (se of the robust mean relative to
  // the value), never because single frames scatter — a 60-frame average of noisy frames is still precise
  if (acc.length >= minAccepted && !isPhoto) {
    const dp = cal.dispersion || { pdRelSe: 0.01, templeRelSe: 0.015 };
    const rel = a => (a && isNum(a.se) && isNum(a.value) && a.value > 0 ? a.se / a.value : null);
    if (isNum(rel(A.mm.pd)) && rel(A.mm.pd) > dp.pdRelSe) rescan.push('unstable-pd');
    if (isNum(rel(A.mm.templeWidth)) && rel(A.mm.templeWidth) > dp.templeRelSe) rescan.push('unstable-width');
  }
  const sn = cal.sanity;
  const implausible = acc.length > 0 && !flags.irisScaleDisabled && (
    (isNum(mm.pd) && (mm.pd < sn.pdMm[0] || mm.pd > sn.pdMm[1])) ||
    // 01 §3.2's 112–172 mm limits are caliper widths: compare the dispenser-scale width (CALIBRATION.instrument)
    (A.mm.W_cb && isNum(A.mm.W_cb.value) && !flags.fabricBounded && !flags.niqab &&
      (A.mm.W_cb.value * cal.instrument.wcbScale < sn.faceWidthMaxMm[0] || A.mm.W_cb.value * cal.instrument.wcbScale > sn.faceWidthMaxMm[1])));
  if (implausible) rescan.push('implausible-scale');
  // 05 A6 (T-08): eye spacing is implausible only when |z_E| > 4 against the SAME instrument's prior (classify.js)
  const eyeSp = ratios.eyeSpacing;
  if (isNum(eyeSp)) {
    const pr = sourcePrior('E', { id: 'eyeSpacing', kind: 'ratio' }, opts.sex === 'F' || opts.sex === 'M' ? opts.sex : null);
    const zE = (eyeSp - pr.mu) / pr.sd;
    if (!isNum(zE) || Math.abs(zE) > (sn.eyeSpacingZMax ?? 4)) rescan.push('implausible-geometry');
  }
  const rescanNeeded = rescan.length > 0;

  const sizeBlocked = rescanNeeded || flags.irisScaleDisabled;
  if (sizeBlocked) for (const k of Object.keys(mm)) { mm[k] = null; sd[k] = null; }
  if (!acc.length || rescan.includes('implausible-geometry')) {
    for (const k of Object.keys(ratios)) { ratios[k] = null; ratiosSd[k] = null; }
    for (const k of Object.keys(deg)) { deg[k] = null; degSd[k] = null; }
    for (const k of Object.keys(unitless)) { unitless[k] = null; unitlessSd[k] = null; }
  }
  // 01 §3.2 child hint (PD < 54 AND caliper face width < 118): the width limit is a caliper value, so the mesh width
  // is mapped first (a mesh W_cb of 118 mm is a ≈ 105 mm caliper face — the unmapped test never fired for real children)
  flags.childSized = childHypothesis || (!sizeBlocked && !flags.coloredLensSuspected && isNum(mm.pd) && isNum(mm.W_cb) &&
    mm.pd < sn.child.pdBelow && mm.W_cb * cal.instrument.wcbScale < sn.child.widthBelow);
  flags.pdSoftWarning = isNum(mm.pd) && (mm.pd < sn.pdSoftMm[0] || mm.pd > sn.pdSoftMm[1]);
  const lb = cal.lowBridge;
  flags.lowBridge = isNum(ratios.bridgeRel) ? (ratios.bridgeRel - lb.relMean) / (lb.relMean * lb.relSd) < lb.zFlag : false;
  flags.asymmetry = isNum(mm.pupilHeightDiff) && isNum(mm.canthalHeightDiff) && Math.abs(mm.pupilHeightDiff) >= 2 &&
    Math.abs(mm.canthalHeightDiff) >= 2 && Math.sign(mm.pupilHeightDiff) === Math.sign(mm.canthalHeightDiff);

  const nKeysTJP = ['jawToCheek', 'jawAngleDeg', 'chinToJaw'].filter(k => !isNum(ratios[k])).length;
  // D14 SizeConfidence thresholds (3 / 5 mm) are dispenser mm: report σ_W on that scale (mesh sd × wcbScale)
  const sWmesh = isNum(mm.W_cb_est) ? sd.W_cb_est : sd.W_cb;
  const sW = isNum(sWmesh) ? sWmesh * cal.instrument.wcbScale : null;
  const sizeConfidence = sizeBlocked || !isNum(sW) ? 'none' : sW <= 3 ? 'high' : sW <= 5 ? 'medium' : 'low';
  // quality = pose steadiness × coverage: the ring factor (05 A13) re-weights frames but is anatomy, not capture quality
  const meanWeight = acc.length ? acc.reduce((s, x) => s + (isNum(x.poseWeight) ? x.poseWeight : isNum(x.poseW) ? x.poseW : x.weight), 0) / acc.length : 0;
  const quality = acc.length ? clamp(meanWeight * Math.min(1, acc.length / scan.targetAccepted) * (rescanNeeded ? 0.5 : 1), 0, 1) : 0;

  return {
    schema: METRICS_SCHEMA, source, createdAt: new Date().toISOString(),
    samples: { accepted: acc.length, total: opts.total ?? all.length, spanMs, rejected: rc },
    calibration: { irisMm: irisMmFor(cal, opts.sex), hfovLongDeg: cal.hfovLongDeg, scaleMethod: flags.irisScaleDisabled ? 'disabled' : scaleMethod,
      version: cal.version, sex: opts.sex || null },
    scale: { pxPerMm: sizeBlocked ? null : pxPerMm, distanceMm, relSd: flags.irisScaleDisabled ? null : sigmaScale },
    mm, sd, ratios, ratiosSd, deg, degSd, unitless, unitlessSd,
    flags,
    missing: [...missing],
    usable: { size: !sizeBlocked && (isNum(mm.W_cb) || isNum(mm.W_cb_est)), pd: !sizeBlocked && isNum(mm.pd), shape: !!acc.length && !flags.niqab && !flags.fabricBounded && nKeysTJP < 2 },
    rescan: { needed: rescanNeeded, reasons: [...new Set(rescan)], hint: silentDominant && rescanHint(rescan) === 'rescan' ? 'look-at-screen' : rescanHint(rescan) },
    confidence: { size: sizeConfidence, sizeSigmaMm: sizeBlocked ? null : sW ?? null },
    // irisToExExZ: the ex–ex-only z (unchanged meaning); irisLensZ: the z the lens decision used (joint with the face width
    // when usable, round 2); irisToWidthZ: the width deviation alone; childZ: the adult-prior z of width / PD (child hint)
    checks: { irisToExEx: ratioIris, irisToExExZ: irisZExEx, irisLensZ: irisZ, irisToWidthZ: irisZWidth, irisLensTest: lensTest,
      childZ: childZ ? { w: Math.round(childZ.w * 100) / 100, pd: Math.round(childZ.pd * 100) / 100 } : null, irisPx: median(acc.map(s => s.iris && s.iris.meanPx)),
      depthRefFallback: trueFraction(acc.map(s => !!s.flags.depthRefFallback)) },
    quality,
    skin: estimateSkin(obsFrames, cal),
  };
}

function ratioSd(k, a, c) {
  const d = RATIO_DEFS[k];
  if (d.deg) return rss(a.se, DEG_DEF_SD[d.deg] || 3);
  if (d.unitless) return rss(a.se, UNITLESS_DEF_SD[d.unitless] || 0.05);
  const r = a.value, n = c.mm[d.num], m = c.mm[d.den];
  // σ_map (mesh → dispenser width) does not apply inside a ratio: both terms come from the same instrument.
  const defOf = key => (FIT_WIDTHS.includes(key) || SILHOUETTE.includes(key) ? c.cal.definitionSdMm.silhouette
    : EYE.includes(key) ? c.cal.definitionSdMm.eye : NOSE.includes(key) ? c.cal.definitionSdMm.nose : c.cal.definitionSdMm.brow);
  const relN = isNum(n) && n ? defOf(d.num) / n : 0, relD = isNum(m) && m ? defOf(d.den) / m : 0;
  const dd = Math.abs((c.depthMed[d.num] || 0) - (c.depthMed[d.den] || 0)) / c.D * c.perspK;
  return rss(a.se, r * Math.hypot(relN, relD, dd, c.cal.landmarkFloorRel * Math.SQRT2));
}

function countRejects(samples) {
  const rc = {};
  for (const s of samples) for (const code of [...(s.reject || []), ...((s.quality && s.quality.reject) || [])]) rc[code] = (rc[code] || 0) + 1;
  return rc;
}
function dominantRejects(rc) {
  const entries = Object.entries(rc || {}).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return [];
  const top = entries[0][1];
  return entries.filter(([, n]) => n >= 0.5 * top).slice(0, 3).map(([c]) => c);
}
const RESCAN_HINTS = { 'too-close': 'move-back', 'face-too-large': 'move-back', 'too-far': 'move-closer', 'face-too-small': 'move-closer',
  'iris-too-small': 'move-closer', yaw: 'look-straight', roll: 'tilt-level', 'pitch-down': 'chin-up', 'pitch-up': 'chin-down',
  moving: 'hold-still', blink: 'open-eyes', 'jaw-open': 'neutral-face', smile: 'neutral-face', 'brow-raise': 'neutral-face', dark: 'more-light', backlit: 'light-behind-you',
  bright: 'too-bright', clipped: 'too-bright', 'off-centre': 'center', 'no-face': 'no-face' };
function rescanHint(reasons) { for (const r of reasons) if (RESCAN_HINTS[r]) return RESCAN_HINTS[r]; return reasons.length ? 'rescan' : null; }

function estimateSkin(frames, cal) {
  const labs = [];
  const brows = [];
  for (const s of frames) {
    const o = s.obs; if (!o || !o.lab) continue;
    for (const p of [o.lab.cheekR, o.lab.cheekL]) if (isSkinLike(p)) labs.push(p);
    for (const p of [o.lab.browR, o.lab.browL]) if (isLab(p)) brows.push(p);
  }
  if (!labs.length) return null;
  const lab = [0, 1, 2].map(k => median(labs.map(p => p[k])));
  const ita = Math.atan((lab[0] - 50) / (lab[2] || 1e-6)) * 180 / Math.PI;
  const hueDeg = Math.atan2(lab[2], lab[1]) * 180 / Math.PI;
  const lumaOk = frames.every(s => !isNum(s.obs && s.obs.clipped) || s.obs.clipped < 0.02) && lab[0] >= 35 && lab[0] <= 85;
  const cheekDiff = frames.map(s => s.obs && s.obs.lab && isLab(s.obs.lab.cheekR) && isLab(s.obs.lab.cheekL) ? Math.abs(s.obs.lab.cheekR[0] - s.obs.lab.cheekL[0]) : null).filter(isNum);
  const evenLight = !cheekDiff.length || median(cheekDiff) < 8;
  // Undertone: hue residual vs an assumed population hue of 55° (01 §5.1). Low reliability by design.
  const u = hueDeg - 55;
  const undertone = u > 4 ? 'warm' : u < -4 ? 'cool' : 'neutral';
  const browL = brows.length ? median(brows.map(p => p[0])) : null;
  return { lab, ita, hueDeg, undertone, confidence: lumaOk && evenLight ? 0.3 : 0, contrastL: isNum(browL) ? lab[0] - browL : null };
}

// ── Sessions ───────────────────────────────────────────────────────────────────────────────────
/**
 * Streaming session for the live scan (S3/S4): push FaceFrames, read progress / hints / live values, then result().
 * @param {{ calibration?, pdOverrideMm?, sex?, userReports?, source?, target? }} opts   target: framing reference for assessFrame
 *        (normalised image coords of the on-screen nasion target); api.setTarget(t) updates it (e.g. after a resize)
 */
export function createMeasureSession(opts = {}) {
  const cal = opts.calibration || CALIBRATION;
  // activeMs: scan time that counts toward scan.maxMs. A gap between frames longer than GAP_MS (tab hidden, F8 paused,
  // face lost) counts as GAP_MS only, so a pause never eats the 6 s budget (capture-screens request).
  const GAP_MS = 250;
  let samples = [], history = [], rejectCounts = {}, total = 0, t0 = null, lastT = null, activeMs = 0, target = opts.target || null;
  const isPhotoOpt = opts.source === 'photo';
  const api = {
    push(frame) {
      total++;
      const isPhoto = isPhotoOpt || (frame && frame.source === 'photo');
      const pose = frame && frame.landmarks ? poseForFrame(frame, cal) : null;
      const q = assessFrame(frame, pose, { history: isPhoto ? [] : history, calibration: cal, sex: opts.sex, target: isPhoto ? null : target });
      if (!isPhoto) pushHistory(history, q.entry, 1000);
      // Frames the gates already rejected only contribute pixel observations (occlusion is per person, not per frame).
      const s = q.ok || isPhoto ? measureFrame(frame, { calibration: cal, pdOverrideMm: opts.pdOverrideMm, sex: opts.sex, pose })
        : { t: frame && isNum(frame.t) ? frame.t : 0, ok: false, reject: [], weight: 0, flags: {}, mm: null,
            obs: frame && frame.landmarks ? observePixels(frame.pixels, cal) : null };
      s.source = frame && frame.source;
      s.quality = { reject: q.reject, hints: q.hints, weight: q.weight };
      s.accepted = q.ok && s.ok;
      if (s.accepted) { s.weight = q.weight; s.poseWeight = q.poseWeight; }
      for (const code of new Set([...q.reject, ...s.reject])) rejectCounts[code] = (rejectCounts[code] || 0) + 1;
      if (t0 === null && frame && isNum(frame.t)) t0 = frame.t;
      if (frame && isNum(frame.t)) { if (lastT !== null && frame.t > lastT) activeMs += Math.min(frame.t - lastT, GAP_MS); lastT = frame.t; }
      samples.push(s);
      const accepted = samples.filter(x => x.accepted);
      const nAcc = accepted.length;
      const span = nAcc ? accepted[nAcc - 1].t - accepted[0].t : 0;
      const elapsed = activeMs;
      const done = (nAcc >= cal.scan.targetAccepted && span >= cal.scan.minSpanMs) || elapsed >= cal.scan.maxMs;
      const live = nAcc ? liveValues(accepted, cal) : null;
      return { quality: q, sample: s, accepted: s.accepted, progress: Math.min(1, nAcc / cal.scan.targetAccepted), acceptedCount: nAcc,
        done, hints: q.hints, checks: q.checks, distanceMm: q.metrics.distanceMm, live };
    },
    result(extra = {}) {
      const ts = samples.filter(x => x.accepted).map(x => x.t);
      return aggregateSamples(samples, { ...opts, ...extra, calibration: cal, total, rejectCounts,
        source: opts.source || (samples[0] && samples[0].source) || 'camera', spanMs: ts.length ? ts[ts.length - 1] - ts[0] : 0 });
    },
    setTarget(t) { target = t || null; },
    reset() { samples = []; history = []; rejectCounts = {}; total = 0; t0 = null; lastT = null; activeMs = 0; },
    get samples() { return samples; },
  };
  return api;
}

function liveValues(accepted, cal) {
  const pick = k => median(accepted.map(s => s.mm[k]));
  const pd = pick('pd'), W = pick('W_cb'), tw = pick('templeWidth');
  // Display values use the SAME dispenser scale as S5 / recommend.js (CALIBRATION.instrument); W_cb / templeWidth stay mesh mm.
  const inst = cal.instrument;
  const faceWidthMm = isNum(W) ? W * inst.wcbScale : null;
  const tol = isNum(faceWidthMm) ? faceWidthMm * Math.hypot(cal.scale.irisRelSd, cal.landmarkFloorRel, 0.035) : null;
  return { pd, W_cb: W, templeWidth: tw, faceWidthMm, templeWidthMm: isNum(tw) ? tw * inst.templeScale : null,
    bridge: pick('noseWidthPads'), tolMm: isNum(tol) ? Math.hypot(tol, cal.mapSdMm) : null, n: accepted.length };
}

/** Convenience (02 §8.2): gate + measure + aggregate over a list of FaceFrames. */
export function measureSession(faceFrames, opts = {}) {
  const s = createMeasureSession(opts);
  for (const f of faceFrames || []) s.push(f);
  return s.result();
}

// ── Canonical baseline and UI helpers ──────────────────────────────────────────────────────────
let _baseline = null;
/**
 * Metrics of the canonical MediaPipe face itself (frontal, cm → mm, synthetic iris at the corner midpoint
 * + (0, 0.2, 4.5) mm), computed with the SAME code as the measurement — for classify.js deviations (02 §2.5).
 */
export function canonicalBaseline() {
  if (_baseline) return _baseline;
  const Q = new Float64Array(N_LANDMARKS * 3);
  for (let i = 0; i < 468 * 3; i++) Q[i] = CANONICAL_468[i] * 10;
  for (const [c, o, inn] of [[468, 33, 133], [473, 263, 362]]) {
    Q[3 * c] = (Q[3 * o] + Q[3 * inn]) / 2; Q[3 * c + 1] = (Q[3 * o + 1] + Q[3 * inn + 1]) / 2 + 0.2; Q[3 * c + 2] = (Q[3 * o + 2] + Q[3 * inn + 2]) / 2 + 4.5;
    for (let k = 1; k <= 4; k++) { const a = (k - 1) * Math.PI / 2; Q[3 * (c + k)] = Q[3 * c] + 5.85 * Math.cos(a); Q[3 * (c + k) + 1] = Q[3 * c + 1] + 5.85 * Math.sin(a); Q[3 * (c + k) + 2] = Q[3 * c + 2]; }
  }
  const ex = extractMetrics(Q);
  ex.mm.pdNear = ex.mm.pd = ex.mm.irisCentreDist;
  _baseline = Object.freeze({ mm: ex.mm, deg: ex.deg, unitless: ex.unitless, ratios: deriveRatios(ex.mm, ex.deg, ex.unitless) });
  return _baseline;
}

/**
 * The personal contour for the "Your O" visual (03 §14 contour64): FACE_OVAL of the frontalised face, resampled to
 * n points by arc length, normalised into [0,1]² (aspect kept), screen orientation (y down, unmirrored),
 * starting at the top (landmark 10) and running clockwise on screen.
 */
export function faceContour(faceFrame, n = 64, cal = CALIBRATION) {
  const pose = poseForFrame(faceFrame, cal);
  if (!pose) return null;
  const { width: W, height: H } = faceFrame.image;
  const { Q } = reconstructFace(faceFrame.landmarks, W, H, pose.R, { focalPx: focalLengthPx(W, H, cal.hfovLongDeg), kz: cal.perspective.kz });
  const pts = FACE_OVAL.map(i => [Q[3 * i], -Q[3 * i + 1]]);
  pts.push(pts[0]);
  let total = 0; for (let k = 1; k < pts.length; k++) total += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  const out = []; for (let k = 0; k < n; k++) out.push(pointAtArcLength(pts, (k / n) * total));
  const xs = out.map(p => p[0]), ys = out.map(p => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), span = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) || 1;
  return out.map(([x, y]) => [(x - x0) / span, (y - y0) / span]);
}

/** Image-px overlay anchors for the S4 calipers (03 §14 overlay): faceW, pd, bridge, faceL, iris circles. */
export function overlayPoints(faceFrame) {
  const { width: W, height: H } = faceFrame.image, L = faceFrame.landmarks;
  const P = i => [L[3 * i] * W, L[3 * i + 1] * H];
  const iris = irisMeasure(L, W, H);
  return {
    faceW: [P(PAIRS.faceWidth[0]), P(PAIRS.faceWidth[1])], temple: [P(PAIRS.templeWidth[0]), P(PAIRS.templeWidth[1])],
    pd: [P(LM.irisR), P(LM.irisL)], bridge: [P(PAIRS.noseWidthPads[0]), P(PAIRS.noseWidthPads[1])],
    faceL: [P(LM.top), P(LM.menton)],
    iris: [{ c: iris.R.centre, r: iris.R.dH / 2 }, { c: iris.L.centre, r: iris.L.dH / 2 }],
  };
}
