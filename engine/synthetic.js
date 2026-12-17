/**
 * engine/synthetic.js — synthetic FaceLandmarker output with ground truth (02 §8.4).
 * Powers the node tests AND the no-camera DEMO mode (vision/synthetic-tracker.js).
 *
 * Model: the real MediaPipe canonical mesh (canonical-face.js), smooth regional morphs, a synthetic iris
 * (disc of the APPARENT iris diameter facing the gaze direction, centre on a 10 mm eye-rotation radius that
 * converges on the camera), a head pose about a neck-side pivot, a pinhole camera with the REAL focal length,
 * MediaPipe-style normalised output (x = u/W, y = v/H, z = relative depth in x-scale), a MediaPipe-style
 * transformation matrix (canonical-size normalised, virtual 63° vFOV camera), blendshapes, pixel statistics
 * (luma, Lab occlusion patches) and seeded noise (AR(1) in sequences ≈ MediaPipe's temporal smoothing).
 *
 * Honesty notes (what these tests can and cannot prove):
 *  - Measurement and truth share extractMetrics(), so tests prove projection / pose / perspective / scale /
 *    noise handling, not that MediaPipe's landmarks sit where a dispensing optician would put a caliper.
 *  - The eye-rotation radius and the MediaPipe z scale (k_z) are modelled with the same values the engine
 *    assumes unless a test overrides them (params.rotationRadiusMm, params.zScale) to probe sensitivity.
 * Pure module: no DOM, no globals.
 */
import { CANONICAL_468 } from './canonical-face.js';
import { EYE_UPPER_LID, EYE_CONTOUR, IRIS, LM, N_LANDMARKS, RIGID_SET, FACE_OVAL } from './landmarks.js';
import { DEG, mat3Apply, matrixFromPose, rotationFromEuler, clamp } from './geometry.js';
import { extractMetrics, deriveRatios } from './measure.js';
import { INSTRUMENT } from './config.js';

const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

export const SYNTH_DEFAULTS = Object.freeze({
  pdMm: 63, sizeScale: undefined,
  morph: Object.freeze({ forehead: 1, cheek: 1, jaw: 1, chin: 1, length: 1, midFace: 1, lowerFace: 1, jawAngle: 0,
    noseWidth: 1, bridgeProtrusion: 1, eyeWidth: 1 }),
  yawDeg: 0, pitchDeg: 0, rollDeg: 0, distanceMm: 350, center: Object.freeze([0.5, 0.46]),
  imageW: 720, imageH: 1280, hfovLongDeg: 74, noisePx: 0.4, zNoisePx: null, poseNoiseDeg: 0.25,
  blink: 0, jawOpen: 0, smile: 0,
  occlusion: Object.freeze({ temples: false, forehead: false, lowerFace: false, nose: false }),
  beard: false, glasses: null, irisMm: null, ringOrder: 0, rotationRadiusMm: 10, zScale: 1,   // irisMm null → sex mean (01b D2)
  fabricBounded: false, skinLab: Object.freeze([62, 13, 18]), fabricLab: Object.freeze([18, 1, -2]),
  pixels: true, light: Object.freeze({ faceLuma: 140, bgLuma: 120, clipped: 0.004 }),
  seed: 1, t: 0, source: 'synthetic',
});

// ── PERSONAS ───────────────────────────────────────────────────────────────────────────────────
// Morphs were solved offline (Nelder–Mead, bounded, regularised toward natural values) to maximise the posterior of
// the intended shape under engine/classify.js's mesh features and canonical-centred priors (01 §1.4 prototypes,
// σ × 1.25 per 01b D6.1; checked for a jaw-angle centre of both 132° and the canonical 129.1°), at ANSUR-II-like
// CALIPER sizes (W_cb ≈ 141 mm M / 133 mm F), anthropometric nasion–menton (≈ 115 M / 111 F for oval) and
// ex–ex ≈ PD + 26–28 mm. tests/synthetic.test.js re-checks the truth features and the classification.
//
// UNITS (integration decision, 2026-09-27). The morphs below are AUTHORED IN CALIPER TERMS. A real MediaPipe mesh is
// wider than a caliper at the contour (canonical = MediaPipe's average face: W_cb 154.8 mm vs the 138.2 mm caliper
// mean; engine/config.js CALIBRATION.instrument), and recommend.js maps every mesh width back with wcbScale. So a
// synthetic person must be meshed the way MediaPipe would mesh them: every OUTLINE morph (forehead, cheek, jaw, chin)
// and the face length are multiplied by MESH_PER_CALIPER = 1 / wcbScale (≈ 1.12). This scales the face outline
// uniformly about the protected eye/nose centre, so every shape ratio (R, F, T, n_se, θ_chin) is unchanged (shape
// posteriors move by ≤ 0.02) while the eyes, iris, PD and nose keep their absolute size. The demo's average man then
// reads mesh W_cb ≈ 158 mm → dispenser 141 mm → an L-class target, as a real average man should.
// The outer eye corners (33/263, |x| ≈ 4.45 cm) sit inside the outline morph's transition band (weight ≈ 0.38), so the
// outline scale would also lengthen each eye by ≈ 2 mm; EYE_WIDTH_COMP (1.12 → 1.04) restores the authored
// ex–ex ≈ PD + 26–28 mm and keeps the rigid eye/nasion anchors canonical-shaped (render/project.js alignment < 3 px).
//
// TRUE MAPPING (05 E-05). By default a persona is meshed with 1 / INSTRUMENT.wcbScale — the engine's own mapping — so
// the demo sizes an average face as intended. That default cannot VALIDATE the mapping (it is circular). A test passes
// params.trueMapping (e.g. 0.8925 or 0.92) to mesh the persona with a mapping independent of the engine's: the engine
// then shows the size error a wrong mapping would cause (tests/synthetic.test.js).
export const MESH_PER_CALIPER = 1 / INSTRUMENT.wcbScale;
const OUTLINE_MORPHS = ['forehead', 'cheek', 'jaw', 'chin', 'length'];
// EYE_WIDTH_COMP was tuned (1.04 / 1.12) for an outline factor of 1 / 0.8925; the outer-corner stretch is linear in
// (factor − 1), so the compensation follows the factor actually used
const COMP_REF_FACTOR = 154.843 / 138.2;
const eyeWidthComp = (f) => 1 - (1 - 1.04 / 1.12) * (f - 1) / (COMP_REF_FACTOR - 1);
function meshMorph(caliper, factor) {
  const m = { ...SYNTH_DEFAULTS.morph, ...(caliper || {}) };
  for (const k of OUTLINE_MORPHS) m[k] *= factor;
  m.eyeWidth *= eyeWidthComp(factor);
  return m;
}
const P = (o) => Object.freeze({ ...o, morph: Object.freeze(meshMorph(o.morph, MESH_PER_CALIPER)), caliperMorph: Object.freeze({ ...(o.morph || {}) }) });
export const PERSONAS = Object.freeze({
  'oval-m': P({ persona: 'oval-m', sex: 'M', shape: 'oval', pdMm: 64.0, morph: { cheek: 0.8965, length: 0.8983, forehead: 0.9014, jaw: 0.8883, jawAngle: -0.0129, chin: 0.9009, eyeWidth: 1.12, lowerFace: 0.9969 } }),
  'oval-f': P({ persona: 'oval-f', sex: 'F', shape: 'oval', pdMm: 60.5, morph: { cheek: 0.8945, length: 0.9155, forehead: 0.8993, jaw: 0.8761, jawAngle: -0.2569, chin: 0.8713, eyeWidth: 1.12, lowerFace: 0.9997 } }),
  'round-f': P({ persona: 'round-f', sex: 'F', shape: 'round', pdMm: 60.5, morph: { cheek: 0.9014, length: 0.8224, forehead: 0.9201, jaw: 0.8303, jawAngle: 0.1817, chin: 0.9289, eyeWidth: 1.12, lowerFace: 0.9882 } }),
  'square-m': P({ persona: 'square-m', sex: 'M', shape: 'square', pdMm: 64.5, morph: { cheek: 0.9019, length: 0.8547, forehead: 0.9344, jaw: 0.9632, jawAngle: 0.3409, chin: 1.0898, eyeWidth: 1.12, lowerFace: 0.9681 } }),
  'oblong-m': P({ persona: 'oblong-m', sex: 'M', shape: 'oblong', pdMm: 64.0, morph: { cheek: 0.8836, length: 0.9701, forehead: 0.9084, jaw: 0.9254, jawAngle: 0.0482, chin: 0.9641, eyeWidth: 1.12, lowerFace: 1.0279 } }),
  'heart-f': P({ persona: 'heart-f', sex: 'F', shape: 'heart', pdMm: 61.0, morph: { cheek: 0.8873, length: 0.9005, forehead: 0.9689, jaw: 0.8486, jawAngle: -0.5925, chin: 0.7482, eyeWidth: 1.12, lowerFace: 0.9862 } }),
  'diamond-f': P({ persona: 'diamond-f', sex: 'F', shape: 'diamond', pdMm: 60.5, morph: { cheek: 0.8881, length: 0.9298, forehead: 0.8196, jaw: 0.8471, jawAngle: -0.6065, chin: 0.7491, eyeWidth: 1.12, lowerFace: 1.0008 } }),
  'triangle-m': P({ persona: 'triangle-m', sex: 'M', shape: 'triangle', pdMm: 64.0, morph: { cheek: 0.9027, length: 0.917, forehead: 0.8551, jaw: 0.987, jawAngle: 0.7629, chin: 1.0599, eyeWidth: 1.12, lowerFace: 1.008 } }),
  'narrow-pd': P({ persona: 'narrow-pd', sex: 'F', shape: 'oval', pdMm: 56.5, sizeScale: 0.96, morph: { cheek: 0.8748, length: 0.9006, forehead: 0.8816, jaw: 0.8627, jawAngle: -0.3312, eyeWidth: 1.12, chin: 0.8544, lowerFace: 0.9927 } }),
  'wide-pd': P({ persona: 'wide-pd', sex: 'M', shape: 'oval', pdMm: 70.0, sizeScale: 1.016, morph: { cheek: 0.9216, length: 0.9165, forehead: 0.9242, jaw: 0.9054, jawAngle: 0.0836, eyeWidth: 1.12, chin: 0.923, lowerFace: 1.0057 } }),
  'narrow-face': P({ persona: 'narrow-face', sex: 'F', shape: 'oval', pdMm: 58.5, morph: { cheek: 0.8697, length: 0.8967, forehead: 0.877, jaw: 0.8592, jawAngle: -0.3502, eyeWidth: 1.12, chin: 0.85, lowerFace: 0.9909 } }),
  'wide-face': P({ persona: 'wide-face', sex: 'M', shape: 'oval', pdMm: 66.0, morph: { cheek: 0.9369, length: 0.9274, forehead: 0.9379, jaw: 0.9155, jawAngle: 0.1423, eyeWidth: 1.12, chin: 0.9362, lowerFace: 1.0108 } }),
  'low-bridge': P({ persona: 'low-bridge', sex: 'F', shape: 'oval', pdMm: 61.0, morph: { cheek: 0.8872, length: 0.9101, forehead: 0.8928, jaw: 0.8712, jawAngle: -0.2844, eyeWidth: 1.12, bridgeProtrusion: 0.55, noseWidth: 1.12, chin: 0.865, lowerFace: 0.9971 } }),
  'hijab-occluded': P({ persona: 'hijab-occluded', sex: 'F', shape: 'round', pdMm: 60.0, covering: 'hijab', occlusion: { temples: true, forehead: true }, fabricLab: [22, 2, -4],
    morph: { cheek: 0.9022, length: 0.8229, forehead: 0.9207, jaw: 0.8308, jawAngle: 0.1837, chin: 0.9295, eyeWidth: 1.12, lowerFace: 0.9884 } }),
  'hijab-tight': P({ persona: 'hijab-tight', sex: 'F', shape: null, pdMm: 60.0, covering: 'hijab', fabricBounded: true, occlusion: { temples: true, forehead: true }, fabricLab: [30, 18, 4],
    morph: { cheek: 0.9019, length: 0.9211, forehead: 0.9059, jaw: 0.8811, jawAngle: -0.2289, eyeWidth: 1.12, chin: 0.8776, lowerFace: 1.0024 } }),
  'bearded': P({ persona: 'bearded', sex: 'M', shape: 'square', pdMm: 65.0, beard: true, occlusion: { lowerFace: true }, fabricLab: [20, 3, 5],
    morph: { cheek: 0.895, length: 0.8504, forehead: 0.9286, jaw: 0.9585, jawAngle: 0.3125, chin: 1.0833, eyeWidth: 1.12, lowerFace: 0.9663 } }),
  'ghutra': P({ persona: 'ghutra', sex: 'M', shape: 'oblong', pdMm: 64.5, covering: 'ghutra', occlusion: { temples: true, forehead: true }, fabricLab: [93, 0, 3],
    morph: { cheek: 0.8831, length: 0.9697, forehead: 0.9079, jaw: 0.925, jawAngle: 0.0459, chin: 0.9636, eyeWidth: 1.12, lowerFace: 1.0277 } }),
  'niqab': P({ persona: 'niqab', sex: 'F', shape: null, pdMm: 60.0, covering: 'niqab', occlusion: { temples: true, forehead: true, lowerFace: true, nose: true }, fabricLab: [16, 0, -1],
    morph: { cheek: 0.8951, length: 0.916, forehead: 0.8999, jaw: 0.8766, jawAngle: -0.2543, eyeWidth: 1.12, chin: 0.8718, lowerFace: 1 } }),
  'glasses-worn': P({ persona: 'glasses-worn', sex: 'M', shape: 'oval', pdMm: 64.0, glasses: { diopters: -4 },
    morph: { cheek: 0.8965, length: 0.8983, forehead: 0.9014, jaw: 0.8883, jawAngle: -0.0129, eyeWidth: 1.12, chin: 0.9009, lowerFace: 0.9969 } }),
  'tinted-contacts': P({ persona: 'tinted-contacts', sex: 'F', shape: 'oval', pdMm: 61.0, irisMm: 13.3,
    morph: { cheek: 0.8872, length: 0.9101, forehead: 0.8928, jaw: 0.8712, jawAngle: -0.2844, eyeWidth: 1.12, chin: 0.865, lowerFace: 0.9971 } }),
});

// ── PRNG ───────────────────────────────────────────────────────────────────────────────────────
export function mulberry32(seed) {
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function gauss(rng) { let u = 0; while (u === 0) u = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng()); }

/** Resolve a SynthParams object (persona + overrides + defaults). */
export function resolveParams(params = {}) {
  const base = params.persona && PERSONAS[params.persona] ? PERSONAS[params.persona] : {};
  const out = { ...SYNTH_DEFAULTS, ...base, ...params };
  // 05 E-05: params.trueMapping meshes the persona's CALIPER morph with 1 / trueMapping (independent of the engine)
  const tm = params.trueMapping;
  const baseMorph = Number.isFinite(tm) && tm > 0 && base.caliperMorph ? meshMorph(base.caliperMorph, 1 / tm) : (base.morph || {});
  out.trueMapping = Number.isFinite(tm) && tm > 0 ? tm : INSTRUMENT.wcbScale;
  out.morph = { ...SYNTH_DEFAULTS.morph, ...baseMorph, ...(params.morph || {}) };
  out.occlusion = { ...SYNTH_DEFAULTS.occlusion, ...(base.occlusion || {}), ...(params.occlusion || {}) };
  out.light = { ...SYNTH_DEFAULTS.light, ...(base.light || {}), ...(params.light || {}) };
  if (!(out.irisMm > 0)) out.irisMm = out.sex === 'M' ? 11.77 : out.sex === 'F' ? 11.64 : 11.7;
  if (!(Number.isFinite(out.irisEllipticity) && out.irisEllipticity > 0)) out.irisEllipticity = ellipticityFor(out);
  return out;
}

/**
 * Visible iris ring ellipticity dV/dH (05 E-03, RD-01): the lids clip the vertical extent, so real MediaPipe rings read
 * ringAgree 0.14–0.23 (the synthetic value used to be 0.03). Drawn per persona and seed, N(0.85, 0.08) clamped to
 * [0.76, 0.94] (ringAgree ≈ 0.06–0.27, the measured real range plus margin); params.irisEllipticity overrides it (1 = circular).
 */
function ellipticityFor(p) {
  let h = 2166136261;
  for (const ch of String(p.persona ?? 'custom')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const r = mulberry32((h ^ Math.imul((p.seed >>> 0) || 1, 2654435761)) >>> 0);
  return clamp(0.85 + 0.08 * gauss(r), 0.76, 0.94);
}

// ── Morphed 3D model (face frame, mm, straight-ahead gaze) ─────────────────────────────────────
const EYE_Y = 2.62;                      // canonical eye-line height (cm)
const IRIS_OFFSET_CM = [0, 0.02, 0.45];  // iris centre = eye-corner midpoint + offset (02 §8.4 step 4)
const PIVOT_CM = [0, -3.0, -5.0];        // head rotation pivot (neck side), canonical cm
const modelCache = new Map();

/** Morphed + scaled model: { pts: Float64Array(478·3) mm (iris straight-ahead), cor: [[x,y,z]R, L], g, eyeY, pivot } */
export function buildModel(p) {
  const key = JSON.stringify([p.morph, p.pdMm, p.sizeScale, p.irisMm, p.glasses, p.rotationRadiusMm]);
  if (modelCache.has(key)) return modelCache.get(key);
  const m = p.morph;
  const n = 468;
  const V = new Float64Array(N_LANDMARKS * 3);
  for (let i = 0; i < n * 3; i++) V[i] = CANONICAL_468[i];
  // 1. lateral band morph (x) with the eye/nose centre protected
  const band = y => {
    const knots = [[6.0, m.forehead], [4.0, m.cheek], [-0.5, m.cheek], [-4.5, m.jaw], [-6.5, m.jaw], [-8.5, m.chin]];
    if (y >= knots[0][0]) return knots[0][1];
    for (let k = 0; k + 1 < knots.length; k++) {
      const [y0, v0] = knots[k], [y1, v1] = knots[k + 1];
      if (y <= y0 && y >= y1) return lerp(v0, v1, smooth(y0, y1, y));
    }
    return knots[knots.length - 1][1];
  };
  for (let i = 0; i < n; i++) {
    const x = V[3 * i], y = V[3 * i + 1];
    const xIn = 3.2 * smooth(-4.5, -1.5, y);
    const w = smooth(xIn, xIn + 3.0, Math.abs(x));
    const s = band(y);
    // 2. jaw squareness: lateral bump around the gonion
    const gb = Math.exp(-(((y + 5.6) / 1.6) ** 2)) * smooth(3.5, 6.5, Math.abs(x));
    V[3 * i] = x * (1 + (s - 1) * w) * (1 + 0.10 * m.jawAngle * gb);
  }
  // 3. nose width, 4. bridge protrusion
  for (let i = 0; i < n; i++) {
    const x = V[3 * i], y = V[3 * i + 1], z = V[3 * i + 2];
    const nu = (1 - smooth(0.9, 1.8, Math.abs(x))) * smooth(-3.0, -2.3, y) * (1 - smooth(3.4, 4.0, y)) * smooth(3.8, 4.6, z);
    V[3 * i] = x * (1 + (m.noseWidth - 1) * nu);
    const nb = (1 - smooth(0.6, 1.6, Math.abs(x))) * smooth(0.0, 0.8, y) * (1 - smooth(3.8, 4.6, y));
    const zb = 3.7;
    if (z > zb) V[3 * i + 2] = zb + (z - zb) * (1 + (m.bridgeProtrusion - 1) * nb);
  }
  // 5. eye width about each eye centre
  const eyeCentre = s => { const [o, i] = s === 'R' ? [33, 133] : [263, 362]; return [(V[3 * o] + V[3 * i]) / 2, (V[3 * o + 1] + V[3 * i + 1]) / 2]; };
  for (const s of ['R', 'L']) {
    const [cx, cy] = eyeCentre(s);
    for (let i = 0; i < n; i++) {
      const x = V[3 * i], y = V[3 * i + 1];
      if (Math.sign(x) !== Math.sign(cx)) continue;
      const e = 1 - smooth(1.6, 2.6, Math.hypot(x - cx, (y - cy) * 1.3));
      V[3 * i] = x + (m.eyeWidth - 1) * (x - cx) * e;
    }
  }
  // 6. vertical morphs anchored at the eye line: length (all), midFace (eye line → subnasale), lowerFace (below)
  const ySub = CANONICAL_468[3 * 2 + 1];
  const vmap = y => {
    if (y >= EYE_Y) return EYE_Y + (y - EYE_Y) * m.length;
    if (y >= ySub) return EYE_Y + (y - EYE_Y) * m.length * m.midFace;
    return EYE_Y + (ySub - EYE_Y) * m.length * m.midFace + (y - ySub) * m.length * m.lowerFace;
  };
  for (let i = 0; i < n; i++) V[3 * i + 1] = vmap(V[3 * i + 1]);
  // 7. global scale (cm → mm) and 8. eye-spacing shift to hit the target PD
  const g = p.sizeScale ?? p.pdMm / 63.0;
  for (let i = 0; i < n * 3; i++) V[i] *= 10 * g;
  const cR = eyeCentre('R'), cL = eyeCentre('L');
  const A = (p.pdMm - (cL[0] - cR[0])) / 2;
  for (const [s, c] of [['R', cR], ['L', cL]]) {
    for (let i = 0; i < n; i++) {
      const x = V[3 * i], y = V[3 * i + 1];
      if (Math.sign(x) !== Math.sign(c[0])) continue;
      const e = 1 - smooth(16 * g, 30 * g, Math.hypot(x - c[0], y - c[1]));
      V[3 * i] = x + Math.sign(c[0]) * A * e;
    }
  }
  // 9. iris (straight-ahead): centre = corner midpoint + offset; ring radius = apparent iris / 2
  const cor = [];
  for (const [s, blk] of [['R', IRIS.R], ['L', IRIS.L]]) {
    const [o, i] = s === 'R' ? [33, 133] : [263, 362];
    const c = [(V[3 * o] + V[3 * i]) / 2 + IRIS_OFFSET_CM[0] * 10 * g, (V[3 * o + 1] + V[3 * i + 1]) / 2 + IRIS_OFFSET_CM[1] * 10 * g,
      (V[3 * o + 2] + V[3 * i + 2]) / 2 + IRIS_OFFSET_CM[2] * 10 * g];
    V[3 * blk.centre] = c[0]; V[3 * blk.centre + 1] = c[1]; V[3 * blk.centre + 2] = c[2];
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2, r = p.irisMm / 2;
      const j = blk.ring[k];
      V[3 * j] = c[0] + r * Math.cos(a); V[3 * j + 1] = c[1] + r * Math.sin(a); V[3 * j + 2] = c[2];
    }
    cor.push([c[0], c[1], c[2] - (p.rotationRadiusMm ?? 10)]);
  }
  const model = { pts: V, cor, g, eyeY: (V[3 * 468 + 1] + V[3 * 473 + 1]) / 2, pivot: PIVOT_CM.map(v => v * 10 * g) };
  if (modelCache.size > 64) modelCache.clear();
  modelCache.set(key, model);
  return model;
}

/** Ground truth on the morphed 3D model (frontal, no perspective): the same extractMetrics() as the engine. */
export function truthFor(params) {
  const p = resolveParams(params);
  const model = buildModel(p);
  if (!model.truth) {
    const e = extractMetrics(model.pts);
    e.mm.pd = e.mm.irisCentreDist;        // far PD: straight-ahead iris centres
    model.truth = { ...e, ratios: deriveRatios(e.mm, e.deg, e.unitless) };
  }
  const ex = model.truth;
  return { mm: { ...ex.mm }, deg: { ...ex.deg }, unitless: { ...ex.unitless }, ratios: { ...ex.ratios },
    persona: p.persona || null, shape: p.shape ?? null, sex: p.sex || null,
    irisMmApparent: p.irisMm,
    expectFlags: { occludedTemples: !!p.occlusion.temples, occludedForehead: !!p.occlusion.forehead, occludedLowerFace: !!p.occlusion.lowerFace,
      beard: !!p.beard, niqab: p.covering === 'niqab', fabricBounded: !!p.fabricBounded, glassesWorn: !!p.glasses, coloredLens: p.irisMm > 12.4 } };
}

// ── One frame ──────────────────────────────────────────────────────────────────────────────────
/**
 * @param {SynthParams} params
 * @returns {{ frame: FaceFrame, truth: TruthMetrics }}
 */
export function synthFace(params = {}) {
  const p = resolveParams(params);
  const rng = params._rng || mulberry32((p.seed >>> 0) * 2654435761 + Math.round((p.t || 0) * 7));
  return renderFrame(p, rng, params._noiseState || null);
}

function renderFrame(p, rng, noiseState) {
  const model = buildModel(p);
  const W = p.imageW, H = p.imageH;
  const f = (Math.max(W, H) / 2) / Math.tan((p.hfovLongDeg * DEG) / 2);
  const pts = Float64Array.from(model.pts);
  const g = model.g;

  // Expressions in the face frame.
  const lidPts = side => EYE_CONTOUR[side].filter(i => !EYE_UPPER_LID[side].includes(i));
  if (p.blink > 0) for (const s of ['R', 'L']) {
    const yLo = lidPts(s).reduce((a, i) => a + pts[3 * i + 1], 0) / lidPts(s).length;
    for (const i of EYE_UPPER_LID[s]) pts[3 * i + 1] -= p.blink * 0.85 * (pts[3 * i + 1] - yLo);
  }
  const ySt = (pts[3 * 13 + 1] + pts[3 * 14 + 1]) / 2;
  if (p.jawOpen > 0) for (let i = 0; i < 468; i++) {
    const y = pts[3 * i + 1]; if (y >= ySt) continue;
    const w = smooth(0, 3 * g, ySt - y) * (1 - 0.6 * smooth(40 * g, 75 * g, Math.abs(pts[3 * i])));
    pts[3 * i + 1] -= p.jawOpen * 22 * g * w;          // jawOpen 1 ≈ 22 mm lower-lip / chin drop
  }
  if (p.smile > 0) for (const i of [61, 291, 185, 409, 40, 270, 146, 375]) { pts[3 * i] += Math.sign(pts[3 * i]) * p.smile * 6 * g; pts[3 * i + 1] += p.smile * 3 * g; }
  // Glasses: optical minification (≈ 1.5 %/D, 01b C13) of everything seen through each lens, about the pupil.
  let irisScale = 1;
  if (p.glasses && p.glasses.diopters) {
    const mfac = 1 + 0.015 * p.glasses.diopters;
    irisScale = mfac;
    for (const c of [LM.irisR, LM.irisL]) {
      const cx = model.pts[3 * c], cy = model.pts[3 * c + 1];
      for (let i = 0; i < 468; i++) {
        const dx = pts[3 * i] - cx, dy = pts[3 * i + 1] - cy;
        const wl = 1 - smooth(19 * g, 25 * g, Math.hypot(dx, dy));
        if (wl <= 0 || Math.sign(pts[3 * i] || cx) !== Math.sign(cx)) continue;
        const k = 1 + (mfac - 1) * wl;
        pts[3 * i] = cx + dx * k; pts[3 * i + 1] = cy + dy * k;
      }
    }
  }
  // Fabric / hair: MediaPipe still returns the points but predicts them from its prior (hallucination).
  const canonicalGuess = i => [CANONICAL_468[3 * i] * 10 * g, (EYE_Y + (CANONICAL_468[3 * i + 1] - EYE_Y)) * 10 * g];
  const pull = (i, wgt) => { const [gx, gy] = canonicalGuess(i); pts[3 * i] = lerp(pts[3 * i], gx * 0.93, wgt); pts[3 * i + 1] = lerp(pts[3 * i + 1], gy * 0.97, wgt * 0.5); };
  if (p.occlusion.forehead || p.occlusion.temples) for (let i = 0; i < 468; i++) {
    const y = CANONICAL_468[3 * i + 1], x = Math.abs(CANONICAL_468[3 * i]);
    const wgt = smooth(3.8, 5.5, y) * smooth(4.0, 6.0, x) * 0.6;
    if (wgt > 0) pull(i, wgt);
  }
  if (p.covering === 'niqab') for (let i = 0; i < 468; i++) { const y = CANONICAL_468[3 * i + 1]; const wgt = smooth(-1.0, -3.0, y) * 0.7; if (wgt > 0) pull(i, wgt); }

  // Pose about the neck-side pivot; camera placement from the frontal configuration.
  const R = rotationFromEuler(p.yawDeg, p.pitchDeg, p.rollDeg);
  const eyeMid = [(model.pts[3 * 468] + model.pts[3 * 473]) / 2, model.eyeY, (model.pts[3 * 468 + 2] + model.pts[3 * 473 + 2]) / 2];
  const D = p.distanceMm;
  const target = [(p.center[0] * W - W / 2) * D / f, -(p.center[1] * H - H / 2) * D / f, -D];
  const T = [target[0] - (eyeMid[0] - model.pivot[0]), target[1] - (eyeMid[1] - model.pivot[1]), target[2] - (eyeMid[2] - model.pivot[2])];
  const toCam = (x, y, z) => { const r = mat3Apply(R, x - model.pivot[0], y - model.pivot[1], z - model.pivot[2]); return [T[0] + r[0], T[1] + r[1], T[2] + r[2]]; };
  const cam = new Float64Array(N_LANDMARKS * 3);
  for (let i = 0; i < 468; i++) { const c = toCam(pts[3 * i], pts[3 * i + 1], pts[3 * i + 2]); cam[3 * i] = c[0]; cam[3 * i + 1] = c[1]; cam[3 * i + 2] = c[2]; }
  // Iris: converge on the camera (or p.gazeTarget), disc perpendicular to the gaze.
  const gazeT = p.gazeTarget || [0, 0, 0];
  const xAxis = mat3Apply(R, 1, 0, 0);
  const irisCam = [];
  model.cor.forEach((corF, e) => {
    const blk = e === 0 ? IRIS.R : IRIS.L;
    const cc = toCam(corF[0], corF[1], corF[2]);
    let dir = [gazeT[0] - cc[0], gazeT[1] - cc[1], gazeT[2] - cc[2]];
    const dn = Math.hypot(...dir); dir = dir.map(v => v / dn);
    const rr = p.rotationRadiusMm ?? 10;
    const c = [cc[0] + rr * dir[0], cc[1] + rr * dir[1], cc[2] + rr * dir[2]];
    const dotx = xAxis[0] * dir[0] + xAxis[1] * dir[1] + xAxis[2] * dir[2];
    let h = [xAxis[0] - dotx * dir[0], xAxis[1] - dotx * dir[1], xAxis[2] - dotx * dir[2]];
    const hn = Math.hypot(...h); h = h.map(v => v / hn);
    const v = [dir[1] * h[2] - dir[2] * h[1], dir[2] * h[0] - dir[0] * h[2], dir[0] * h[1] - dir[1] * h[0]];
    const up = mat3Apply(R, 0, 1, 0);
    const vs = Math.sign(v[0] * up[0] + v[1] * up[1] + v[2] * up[2]) || 1;
    // The lid clips the horizontal meridian only past half closure; the visible vertical extent shrinks earlier.
    // The open-eye vertical extent is the persona's ellipticity (05 E-03) with a small per-frame jitter (ringJitter).
    const ell = (p.irisEllipticity ?? 1) * (1 + (p.ringJitter ?? 0.02) * gauss(rng));
    const rH = (p.irisMm / 2) * irisScale * (1 - 0.3 * smooth(0.5, 1.0, p.blink)), rV = (p.irisMm / 2) * irisScale * ell * (1 - 0.6 * smooth(0.15, 1.0, p.blink));
    cam[3 * blk.centre] = c[0]; cam[3 * blk.centre + 1] = c[1]; cam[3 * blk.centre + 2] = c[2];
    const order = [[0, 1, 2, 3], [1, 2, 3, 0], [0, 3, 2, 1], [2, 1, 0, 3]][p.ringOrder % 4];
    for (let k = 0; k < 4; k++) {
      const a = (order[k] * Math.PI) / 2, ca = Math.cos(a), sa = Math.sin(a);
      const j = blk.ring[k];
      for (let q = 0; q < 3; q++) cam[3 * j + q] = c[q] + rH * ca * h[q] + rV * sa * vs * v[q];
    }
    irisCam.push(c);
  });
  // Project with the REAL camera; z in x-scale px relative to the iris depth (MediaPipe-like).
  const depthRef = -(irisCam[0][2] + irisCam[1][2]) / 2;
  const lm = new Float32Array(N_LANDMARKS * 3);
  const zN = p.zNoisePx ?? p.noisePx * 2;
  const ns = noiseState;
  for (let i = 0; i < N_LANDMARKS; i++) {
    const X = cam[3 * i], Y = cam[3 * i + 1], depth = -cam[3 * i + 2];
    let u = W / 2 + (f * X) / depth, v = H / 2 - (f * Y) / depth;
    let w = ((depth - depthRef) * f) / depthRef * p.zScale;
    const beardBoost = p.beard && CANONICAL_468[3 * Math.min(i, 467) + 1] < -3.5 && i < 468 ? 2.5 : 1;
    const nu = noise(rng, ns, 3 * i) * p.noisePx * beardBoost, nv = noise(rng, ns, 3 * i + 1) * p.noisePx * beardBoost, nw = noise(rng, ns, 3 * i + 2) * zN;
    u += nu; v += nv; w += nw;
    lm[3 * i] = u / W; lm[3 * i + 1] = v / H; lm[3 * i + 2] = w / W;
  }
  // MediaPipe-style matrix: canonical-size normalisation + virtual 63° vFOV camera (02 §8.4 step 7).
  const gmp = rigidScale(pts);
  const Oc = toCam(0, (EYE_Y + (0 - EYE_Y) * p.morph.length) * 10 * g, 0);
  const Do = -Oc[2];
  const uo = W / 2 + (f * Oc[0]) / Do, vo = H / 2 - (f * Oc[1]) / Do;
  const fv = (H / 2) / Math.tan(31.5 * DEG);
  const Dp = (fv * Do) / (f * gmp) / 10;           // cm
  const Rn = p.poseNoiseDeg ? rotationFromEuler(p.yawDeg + gauss(rng) * p.poseNoiseDeg, p.pitchDeg + gauss(rng) * p.poseNoiseDeg, p.rollDeg + gauss(rng) * p.poseNoiseDeg) : R;
  const matrix = matrixFromPose({ R: Rn, t: [((uo - W / 2) * Dp) / fv, (-(vo - H / 2) * Dp) / fv, -Dp], scale: 1 });

  const bn = () => Math.abs(gauss(rng)) * 0.01;
  const blendshapes = { _neutral: 0.9, eyeBlinkLeft: clamp(p.blink + 0.03 + bn(), 0, 1), eyeBlinkRight: clamp(p.blink + 0.03 + bn(), 0, 1),
    jawOpen: clamp(p.jawOpen + 0.01 + bn(), 0, 1), mouthSmileLeft: clamp(p.smile + 0.02 + bn(), 0, 1), mouthSmileRight: clamp(p.smile + 0.02 + bn(), 0, 1),
    browInnerUp: 0.05 + bn() };
  const frame = { t: p.t || 0, source: p.source || 'synthetic', image: { width: W, height: H }, landmarks: lm, matrix, blendshapes };
  if (p.pixels) frame.pixels = synthPixels(p, rng);

  const truth = truthFor(p);
  truth.distanceMm = depthRef;
  truth.pose = { yaw: p.yawDeg, pitch: p.pitchDeg, roll: p.rollDeg };
  truth.focalPx = f;
  truth.mm.pdNear = pdNearTruth(irisCam, R);
  return { frame, truth };
}

function pdNearTruth(irisCam, R) {
  const d = [irisCam[1][0] - irisCam[0][0], irisCam[1][1] - irisCam[0][1], irisCam[1][2] - irisCam[0][2]];
  const Rt = [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
  const q = mat3Apply(Rt, d[0], d[1], d[2]);
  return Math.hypot(q[0], q[1]);
}

function rigidScale(pts) {
  let pc = [0, 0, 0], cc = [0, 0, 0]; const n = RIGID_SET.length;
  for (const i of RIGID_SET) for (let k = 0; k < 3; k++) { pc[k] += pts[3 * i + k] / n; cc[k] += CANONICAL_468[3 * i + k] * 10 / n; }
  let a = 0, b = 0;
  for (const i of RIGID_SET) for (let k = 0; k < 3; k++) { a += (pts[3 * i + k] - pc[k]) ** 2; b += (CANONICAL_468[3 * i + k] * 10 - cc[k]) ** 2; }
  return Math.sqrt(a / b);
}

function noise(rng, state, k) {
  const z = gauss(rng);
  if (!state) return z;
  const a = state.rho;
  if (state.prev[k] === undefined) state.prev[k] = z;
  else state.prev[k] = a * state.prev[k] + Math.sqrt(1 - a * a) * z;
  return state.prev[k];
}

function synthPixels(p, rng) {
  const jit = (lab, s = 1.2) => lab.map(v => v + gauss(rng) * s);
  const skin = p.skinLab, fab = p.beard ? [22, 3, 6] : p.fabricLab;
  const o = p.occlusion;
  const patches = {
    cheekR: jit(skin), cheekL: jit(skin), foreheadC: jit(o.forehead && p.covering === 'niqab' ? skin : skin),
    templeR: jit(o.temples ? fab : skin), templeL: jit(o.temples ? fab : skin),
    foreheadR: jit(o.forehead ? fab : skin), foreheadL: jit(o.forehead ? fab : skin),
    chin: jit(o.lowerFace ? fab : skin), jawR: jit(o.lowerFace ? fab : skin), jawL: jit(o.lowerFace ? fab : skin),
    nose: jit(o.nose ? fab : skin), browR: jit([28, 4, 8]), browL: jit([28, 4, 8]),
  };
  if (p.covering === 'niqab') { patches.cheekR = jit(fab); patches.cheekL = jit(fab); }
  return {
    faceLuma: p.light.faceLuma + gauss(rng) * 2, bgLuma: p.light.bgLuma + gauss(rng) * 2, clipped: p.light.clipped,
    patches,
    accessoryEyeFrac: p.glasses ? 0.32 : 0.0,
    lateralFabricFrac: p.fabricBounded ? 0.8 : o.temples ? 0.25 : 0.0,
  };
}

// ── Sequences (tests + DEMO) ───────────────────────────────────────────────────────────────────
const blinkProfile = dt => (dt < 0 || dt > 150 ? 0 : dt < 60 ? dt / 60 : 1 - (dt - 60) / 90);

/** Motion model: returns per-time offsets { yaw, pitch, roll, blink, dx, dy } for a motion kind. */
export function motionAt(kind, tMs, seed = 1) {
  const r = mulberry32(seed * 7919 + 13);
  const ph = [r() * 6.28, r() * 6.28, r() * 6.28, r() * 6.28];
  const s = tMs / 1000;
  const sway = (amp) => ({ yaw: amp * Math.sin(2 * Math.PI * 0.2 * s + ph[0]), pitch: amp * 0.35 * Math.sin(2 * Math.PI * 0.13 * s + ph[1]),
    roll: amp * 0.25 * Math.sin(2 * Math.PI * 0.17 * s + ph[2]) });
  const micro = () => ({ yaw: 0.7 * Math.sin(2 * Math.PI * 0.45 * s + ph[0]), pitch: 0.5 * Math.sin(2 * Math.PI * 0.33 * s + ph[1]),
    roll: 0.35 * Math.sin(2 * Math.PI * 0.29 * s + ph[2]) });
  const blinkEvery = (period, jitterMs = 400) => {
    let b = 0; const k0 = Math.floor(tMs / period);
    for (let k = Math.max(0, k0 - 1); k <= k0 + 1; k++) {
      const rr = mulberry32(seed * 104729 + k * 31); const tb = k * period + 300 + rr() * jitterMs;
      b = Math.max(b, blinkProfile(tMs - tb));
    }
    return b;
  };
  let o;
  switch (kind) {
    case 'idle': o = { ...sway(6), blink: blinkEvery(3600) }; break;
    case 'hold': o = { ...micro(), blink: blinkEvery(4200) }; break;
    case 'blink': o = { ...micro(), blink: blinkEvery(700, 100) }; break;
    case 'turn': o = { yaw: 20 * Math.sin((2 * Math.PI * tMs) / 4000), pitch: micro().pitch, roll: micro().roll, blink: blinkEvery(4000) }; break;
    case 'nod': o = { yaw: micro().yaw, pitch: 10 * Math.sin((2 * Math.PI * tMs) / 2500), roll: micro().roll, blink: blinkEvery(4000) }; break;
    case 'scan': {
      // idle sway settling (0–1.5 s) → hold still (1.5–4.5 s) → slow turn L/R (4.5–7 s) → hold.
      if (s < 1.5) { const amp = lerp(6, 0.8, smooth(0, 1.5, s)); o = { ...sway(amp) }; }
      else if (s < 4.5 || s >= 7) o = { ...micro() };
      else { const u = (s - 4.5) / 2.5; o = { ...micro(), yaw: 18 * Math.sin(2 * Math.PI * u) * (u < 1 ? 1 : 0) }; }
      o.blink = Math.max(blinkProfile(tMs - 800), blinkProfile(tMs - 3300), blinkProfile(tMs - 5600));
      break;
    }
    default: o = { yaw: 0, pitch: 0, roll: 0, blink: 0 };
  }
  return { yaw: o.yaw || 0, pitch: o.pitch || 0, roll: o.roll || 0, blink: o.blink || 0 };
}

/**
 * @param {SynthParams & { durationMs?: number, fps?: number, motion?: 'idle'|'scan'|'turn'|'nod'|'blink'|'hold', rho?: number }} params
 * @yields {{ frame: FaceFrame, truth: TruthMetrics }}
 */
export function* synthSequence(params = {}) {
  const { durationMs = 3000, fps = 30, motion = 'hold', rho = 0.6 } = params;
  const base = resolveParams(params);
  const rng = mulberry32((base.seed >>> 0) * 2654435761 + 17);
  const state = { rho, prev: [] };
  const n = Math.max(1, Math.round((durationMs * fps) / 1000));
  const t0 = base.t || 0;
  for (let k = 0; k < n; k++) {
    const t = t0 + (k * 1000) / fps;
    const m = motionAt(motion, t - t0, base.seed);
    const p = { ...base, t, yawDeg: base.yawDeg + m.yaw, pitchDeg: base.pitchDeg + m.pitch, rollDeg: base.rollDeg + m.roll,
      blink: Math.max(base.blink, m.blink) };
    const out = renderFrame(p, rng, state);
    out.truth.motion = { kind: motion, ...m };
    yield out;
  }
}

/** Convenience: an array of frames (FaceFrame[]) plus the static truth of a sequence. */
export function synthFrames(params = {}) {
  const frames = []; let truth = null;
  for (const { frame, truth: tr } of synthSequence(params)) { frames.push(frame); truth = truth || tr; }
  return { frames, truth };
}

/**
 * Real-time stream for DEMO mode (vision/synthetic-tracker.js): frames at arbitrary, strictly increasing timestamps
 * with the same motion model and persistent AR(1) landmark noise as synthSequence.
 *   const s = createSynthStream({ persona: 'square-m', motion: 'scan', seed: 7 }); s.frameAt(performance.now())
 * `over` may adjust pose offsets / expressions / placement per call (e.g. { blink: 1 } or { yawDeg: 12 }).
 */
export function createSynthStream(params = {}) {
  const base = resolveParams(params);
  const rho = params.rho ?? 0.6;
  let rng, state, t0, lastT;
  const reset = () => { rng = mulberry32((base.seed >>> 0) * 2654435761 + 17); state = { rho, prev: [] }; t0 = null; lastT = -Infinity; };
  reset();
  return {
    params: base,
    frameAt(tMs, over = {}) {
      if (t0 === null) t0 = tMs;
      const t = Math.max(tMs, lastT + 1); lastT = t;                       // MediaPipe VIDEO mode needs increasing timestamps
      const m = motionAt(over.motion || base.motion || 'hold', t - t0, base.seed);
      const p = { ...base, ...over, t,
        yawDeg: (over.yawDeg ?? base.yawDeg) + m.yaw, pitchDeg: (over.pitchDeg ?? base.pitchDeg) + m.pitch,
        rollDeg: (over.rollDeg ?? base.rollDeg) + m.roll, blink: Math.max(over.blink ?? base.blink, m.blink) };
      const out = renderFrame(p, rng, state);
      out.truth.motion = { kind: over.motion || base.motion || 'hold', ...m };
      return out;
    },
    reset,
  };
}
