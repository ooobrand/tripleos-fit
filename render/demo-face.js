/**
 * render/demo-face.js — Triple O's FaceFit · the DEMO-mode "video" layer (02 §8.5)
 *
 * A stylised, sculpted brand face drawn from (synthetic) landmarks: a bone-plaster atelier head under one
 * warm overhead light on the Kohl stage — the optician's display bust of «البروفة». Not a photo, not a
 * cartoon, never a mesh. Everything is derived from the landmarks, so it turns, nods, blinks and changes
 * shape with the persona exactly like the data the engine sees. The iris is drawn as a true O.
 *
 *   drawDemoFace(ctx, faceFrame, { viewW, viewH, fit: 'cover' })   // ctx in view px (caller applies DPR)
 *   const layer = createDemoFaceLayer(canvas, { dpr });  layer.resize(w, h);  layer.draw(faceFrame);
 */
import { videoToView, projectCanonical } from './project.js';
import { makeCanvas } from './effects.js';
import { CANONICAL_TRIANGLES } from '../engine/canonical-face.js';

const EYE = {
  R: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
  L: [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466],
};
const UPPER_LID = { R: [33, 246, 161, 160, 159, 158, 157, 173, 133], L: [263, 466, 388, 387, 386, 385, 384, 398, 362] };
const BROW = { R: { up: [70, 63, 105, 66, 107], lo: [46, 53, 52, 65, 55] }, L: { up: [300, 293, 334, 296, 336], lo: [276, 283, 282, 295, 285] } };
// the lips as four corner-to-corner contours (inner corners 78 → 308, outer corners 61 → 291 / 291 → 61), index-aligned
const MOUTH_UP = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308];
const MOUTH_LO = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308];
const OUTER_UP = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291];
const OUTER_LO = [291, 375, 321, 405, 314, 17, 84, 181, 91, 146, 61];
/** The canonical mesh's inner-lip gap AT REST (13 ↔ 14 over the mouth width; synthetic personas 0.10–0.13): drawn closed. */
const REST_GAP = 0.135;
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
  152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const DORSUM = [168, 6, 197, 195, 5, 4];
const ALA = { R: [129, 64, 98, 240], L: [358, 294, 327, 460] };
const IRIS = { R: [468, 469, 470, 471, 472], L: [473, 474, 475, 476, 477] };

export const DEMO_PALETTE = Object.freeze({
  stage: '#0B0A09', stageGlow: 'rgba(236,229,216,0.07)',
  lit: '#EFE8DC', mid: '#CBBFAE', shade: '#8E8374', deep: '#4E463C',
  line: 'rgba(58,50,42,0.78)', brow: 'rgba(74,64,54,0.62)', iris: '#4A3B2E', irisDeep: '#1C1612',
  lip: 'rgba(160,112,96,0.42)', lipLine: 'rgba(70,44,36,0.55)',
});

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * Draw the demo face for one FaceFrame into ctx (view px). Returns the mapper used.
 * opts: { viewW, viewH, fit = 'cover', background = true, palette, dots = false }
 */
export function drawDemoFace(ctx, faceFrame, opts = {}) {
  const pal = { ...DEMO_PALETTE, ...(opts.palette || {}) };
  const viewW = opts.viewW || 360, viewH = opts.viewH || 640;
  if (opts.background !== false) {
    ctx.fillStyle = pal.stage; ctx.fillRect(0, 0, viewW, viewH);
  }
  if (!faceFrame || !faceFrame.landmarks) return null;
  const W = faceFrame.image.width, H = faceFrame.image.height;
  const map = videoToView(opts.fit || 'cover', W, H, viewW, viewH);
  const lm = faceFrame.landmarks;
  const n = Math.min(478, (lm.length / 3) | 0);
  const P = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { P[2 * i] = map.ox + lm[3 * i] * W * map.scale; P[2 * i + 1] = map.oy + lm[3 * i + 1] * H * map.scale; }
  const pt = (i) => [P[2 * i], P[2 * i + 1]];

  // face frame axes (roll-aware): right = subject-left eye − subject-right eye; up from chin to forehead
  const eR = mid(pt(33), pt(133)), eL = mid(pt(263), pt(362));
  const E = mid(eR, eL);
  const ex = [eL[0] - eR[0], eL[1] - eR[1]]; const ipd = Math.hypot(ex[0], ex[1]) || 1;
  const ux = [ex[0] / ipd, ex[1] / ipd];
  let uy = [ux[1], -ux[0]];                          // perpendicular, pointing up the face
  const top = pt(10), chin = pt(152);
  if ((top[0] - chin[0]) * uy[0] + (top[1] - chin[1]) * uy[1] < 0) uy = [-uy[0], -uy[1]];
  const toLocal = (p) => [(p[0] - E[0]) * ux[0] + (p[1] - E[1]) * ux[1], (p[0] - E[0]) * uy[0] + (p[1] - E[1]) * uy[1]];
  const toView = (x, y) => [E[0] + ux[0] * x + uy[0] * y, E[1] + ux[1] * x + uy[1] * y];
  const s = ipd / 63;                                 // view px per canonical-ish mm (eye-centre distance ≈ 63)
  const yawCue = clamp(((pt(4)[0] - E[0]) * ux[0] + (pt(4)[1] - E[1]) * ux[1]) / (ipd * 0.9), -0.6, 0.6); // nose offset

  // stage glow behind the head
  if (opts.background !== false) {
    const gc = toView(0, 20 * s);
    const g = ctx.createRadialGradient(gc[0], gc[1], 0, gc[0], gc[1], 260 * s);
    g.addColorStop(0, pal.stageGlow); g.addColorStop(1, 'rgba(236,229,216,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, viewW, viewH);
  }

  // ---------------------------------------------------------------- neck + shoulders (fading into the stage)
  {
    const jr = toLocal(pt(172)), jl = toLocal(pt(397)), cL = toLocal(pt(152));
    const neckTop = Math.min(jr[1], jl[1]) + 6 * s;
    const neckW = Math.abs(jl[0] - jr[0]) * 0.62;
    const cxN = (jr[0] + jl[0]) / 2 + yawCue * 8 * s;
    const yN = cL[1] - 34 * s, ySh = cL[1] - 70 * s;
    const pts = [
      [cxN - neckW / 2, neckTop], [cxN - neckW / 2 - 2 * s, yN], [cxN - neckW * 1.9, ySh], [cxN - neckW * 3.2, ySh - 60 * s],
      [cxN + neckW * 3.2, ySh - 60 * s], [cxN + neckW * 1.9, ySh], [cxN + neckW / 2 + 2 * s, yN], [cxN + neckW / 2, neckTop],
    ].map(([x, y]) => toView(x, y));
    ctx.beginPath(); smoothClosed(ctx, pts, 0.35);
    const a = toView(0, neckTop), b = toView(0, ySh - 40 * s);
    const g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
    g.addColorStop(0, '#6E6559'); g.addColorStop(0.35, '#3A352E'); g.addColorStop(1, 'rgba(11,10,9,0)');
    ctx.fillStyle = g; ctx.fill();
  }

  // ---------------------------------------------------------------- head silhouette
  // With a pose matrix: convex hull of (a projected 3D cranium shell) ∪ (all mesh landmarks), so the
  // silhouette stays true when the head turns (nose and far cheek inside, back of the head on the near side).
  // Without one (photo / static): face oval + a sculpted cranium extension.
  let headV;
  if (faceFrame.matrix && faceFrame.matrix.length >= 16) {
    const shell = cranium();
    const uv = projectCanonical(shell, faceFrame.matrix, W, H);
    const cloud = [];
    for (let i = 0; i < uv.length; i += 2) cloud.push([map.ox + uv[i] * map.scale, map.oy + uv[i + 1] * map.scale]);
    for (let i = 0; i < Math.min(468, n); i++) cloud.push([P[2 * i], P[2 * i + 1]]);
    headV = convexHull(cloud);
  } else {
    const ovalL = OVAL.map((i) => toLocal(pt(i)));
    const topY = Math.max(...ovalL.map((p) => p[1])) || 1;
    headV = ovalL.map(([x, y]) => {
      if (y <= 0) return toView(x, y);
      const t = clamp(y / topY, 0, 1);
      return toView(x * (1 + 0.1 * t * t), y * (1 + 0.62 * t * t * t) + 4 * s * t);
    });
  }
  const head = headV.map(toLocal);
  const R = Math.max(...head.map(([x, y]) => Math.hypot(x, y))) * 1.15;
  const blob = (c, r, color, op = 'source-over', sx = 1, sy = 1, rot = 0) => {
    ctx.save(); ctx.globalCompositeOperation = op;
    ctx.translate(c[0], c[1]); ctx.rotate(Math.atan2(ux[1], ux[0]) + rot); ctx.scale(sx, sy);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, color); g.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
    ctx.fillStyle = g; ctx.fillRect(-r, -r, 2 * r, 2 * r);
    ctx.restore();
  };

  // 1 · the head: dark, warm form (hair / shadow) that melts into the stage — chiaroscuro, not a mannequin
  ctx.save();
  ctx.beginPath(); smoothClosed(ctx, headV, 0.5);
  {
    // shadowed skin at the sides of the face (ears, jaw) → hair in shadow above the hairline
    const a = toView(0, -70 * s), b = toView(0, 105 * s);
    const dg = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
    dg.addColorStop(0, '#3B342D'); dg.addColorStop(0.36, '#4A4239'); dg.addColorStop(0.52, '#2A241F'); dg.addColorStop(0.7, '#171411'); dg.addColorStop(1, '#0D0B0A');
    ctx.fillStyle = dg; ctx.fill();
  }
  ctx.clip();
  blob(toView(-24 * s, 78 * s), 56 * s, 'rgba(236,229,216,0.07)', 'screen', 1.5, 0.6);   // crown sheen
  ctx.restore();

  // 2 · the face: hull of the mesh (keeps the nose inside when the head turns), lifted to the hairline
  const meshL = [];
  for (let i = 0; i < Math.min(468, n); i++) meshL.push(toLocal(pt(i)));
  const hullL = convexHull(meshL);
  const topY = Math.max(...hullL.map((p) => p[1])) || 1;
  const faceV = hullL.map(([x, y]) => { if (y <= 0) return toView(x, y); const t = clamp(y / topY, 0, 1); return toView(x * (1 - 0.03 * t), y * (1 + 0.16 * t * t * t)); });
  const lightC = toView(-22 * s + yawCue * 30 * s, 30 * s);
  ctx.save();
  ctx.beginPath(); smoothClosed(ctx, faceV, 0.5);
  const hg = ctx.createRadialGradient(lightC[0], lightC[1], R * 0.05, lightC[0], lightC[1], R * 1.0);
  // base under the mesh pass (shows only at the hairline lift and hull fringes): dark skin, lit forehead
  hg.addColorStop(0, pal.mid); hg.addColorStop(0.35, pal.shade); hg.addColorStop(0.7, '#5A5147'); hg.addColorStop(1, '#433C34');
  ctx.fillStyle = hg; ctx.fill();
  ctx.clip();

  // volumetric light from the mesh itself (soft: rendered at low resolution and upscaled)
  const meshed = shadeMesh(ctx, lm, W, H, P, n, pal);

  // form shading (all clipped to the face)
  const chinL = toLocal(chin);
  if (!meshed) {
    // jaw + under-chin falloff, side planes (only when the mesh pass is unavailable)
    blob(toView(0, chinL[1] - 14 * s), 70 * s, 'rgba(40,34,28,0.5)', 'multiply', 1.6, 0.7);
    blob(toView(70 * s, 0), 60 * s, 'rgba(50,44,36,0.45)', 'multiply', 0.7, 1.4);
    blob(toView(-72 * s, 4 * s), 55 * s, 'rgba(50,44,36,0.25)', 'multiply', 0.7, 1.4);
  }
  // eye sockets
  for (const side of ['R', 'L']) {
    const cl = toLocal(side === 'R' ? eR : eL);
    blob(toView(cl[0], cl[1] + 3 * s), 21 * s, 'rgba(92,78,64,0.42)', 'multiply', 1.25, 0.85);
  }
  // cheekbones: highlight on the lit side, soft hollow beneath both
  const chR = toLocal(pt(118)), chL = toLocal(pt(347));
  blob(toView(chR[0] + 2 * s, chR[1] - 4 * s), 22 * s, 'rgba(255,250,240,0.35)', 'screen', 1.4, 0.8);
  blob(toView(chL[0] - 2 * s, chL[1] - 4 * s), 20 * s, 'rgba(255,250,240,0.16)', 'screen', 1.4, 0.8);
  const hoR = toLocal(pt(207)), hoL = toLocal(pt(427));
  blob(toView(hoR[0] - 6 * s, hoR[1]), 22 * s, 'rgba(70,60,50,0.14)', 'multiply', 0.8, 1.3);
  blob(toView(hoL[0] + 6 * s, hoL[1]), 22 * s, 'rgba(70,60,50,0.18)', 'multiply', 0.8, 1.3);
  // forehead highlight
  blob(toView(-8 * s, 40 * s), 44 * s, 'rgba(255,251,244,0.30)', 'screen', 1.5, 0.9);
  // soft terminator along the face edge (hairline and jaw turn away from the light)
  ctx.lineJoin = 'round';
  ctx.beginPath(); smoothClosed(ctx, faceV, 0.5);
  ctx.shadowColor = 'rgba(24,20,16,0.55)'; ctx.shadowBlur = 14 * s;
  ctx.lineWidth = 9 * s; ctx.strokeStyle = 'rgba(24,20,16,0.42)'; ctx.stroke();
  ctx.restore();

  // ---------------------------------------------------------------- brows (tapered, sculpted)
  for (const side of ['R', 'L']) {
    const up = BROW[side].up.map(pt), lo = BROW[side].lo.map(pt);
    const mids = up.map((p, i) => mid(p, lo[i]));
    const poly = [];
    // taper: thick at the head (index 4, nasal) → thin at the tail (index 0)
    for (let i = 0; i < mids.length; i++) { const w = 0.25 + 0.75 * (i / (mids.length - 1)); poly.push(lerpP(mids[i], up[i], w * 0.75)); }
    for (let i = mids.length - 1; i >= 0; i--) { const w = 0.25 + 0.75 * (i / (mids.length - 1)); poly.push(lerpP(mids[i], lo[i], w * 0.75)); }
    ctx.beginPath(); smoothClosed(ctx, poly, 0.4);
    ctx.fillStyle = pal.brow; ctx.fill();
    // brow-ridge highlight just above
    ctx.beginPath(); smoothOpen(ctx, up.map((p) => [p[0] + uy[0] * -3.5 * s, p[1] + uy[1] * -3.5 * s]));
    ctx.lineWidth = 3 * s; ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(255,250,240,0.16)'; ctx.stroke();
  }

  // ---------------------------------------------------------------- eyes (almond, iris as a true O, lids)
  for (const side of ['R', 'L']) {
    const eye = EYE[side].map(pt);
    const irisC = pt(IRIS[side][0]);
    let ir = 0; for (let k = 1; k < 5; k++) { const q = pt(IRIS[side][k]); ir += Math.hypot(q[0] - irisC[0], q[1] - irisC[1]); }
    ir = ir / 4 || 5.85 * s;
    const openness = eyeOpenness(eye, ipd);
    ctx.save();
    ctx.beginPath(); smoothClosed(ctx, eye, 0.3);
    ctx.fillStyle = '#E6DED0'; ctx.fill();
    ctx.clip();
    // iris disc with limbal ring, pupil and catchlight
    if (openness > 0.08) {
      const g = ctx.createRadialGradient(irisC[0] - ir * 0.2, irisC[1] - ir * 0.25, ir * 0.1, irisC[0], irisC[1], ir);
      g.addColorStop(0, '#7A6250'); g.addColorStop(0.6, pal.iris); g.addColorStop(1, pal.irisDeep);
      ctx.beginPath(); ctx.arc(irisC[0], irisC[1], ir, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
      ctx.lineWidth = Math.max(0.6, ir * 0.12); ctx.strokeStyle = 'rgba(16,12,10,0.8)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(irisC[0], irisC[1], ir * 0.36, 0, Math.PI * 2); ctx.fillStyle = '#0E0B09'; ctx.fill();
      ctx.beginPath(); ctx.arc(irisC[0] - ir * 0.34, irisC[1] - ir * 0.36, Math.max(0.6, ir * 0.16), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,252,246,0.85)'; ctx.fill();
    }
    // upper-lid shadow falling onto the eye
    const lid = UPPER_LID[side].map(pt);
    ctx.beginPath(); smoothOpen(ctx, lid);
    ctx.lineWidth = Math.max(1, ir * 0.9); ctx.strokeStyle = 'rgba(60,48,38,0.35)'; ctx.stroke();
    ctx.restore();
    // lid line + crease
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); smoothOpen(ctx, lid);
    ctx.lineWidth = Math.max(1, 1.5 * s); ctx.strokeStyle = pal.line; ctx.stroke();
    const crease = lid.map((p, i) => { const w = Math.sin((i / (lid.length - 1)) * Math.PI); return [p[0] - uy[0] * 4.2 * s * w, p[1] - uy[1] * 4.2 * s * w]; });
    ctx.beginPath(); smoothOpen(ctx, crease.slice(1, -1));
    ctx.lineWidth = Math.max(0.7, 0.9 * s); ctx.strokeStyle = 'rgba(70,58,46,0.28)'; ctx.stroke();
    // lower lid hint
    const lower = EYE[side].slice(0, 9).map(pt);
    ctx.beginPath(); smoothOpen(ctx, lower.slice(1, -1));
    ctx.lineWidth = Math.max(0.6, 0.7 * s); ctx.strokeStyle = 'rgba(70,58,46,0.30)'; ctx.stroke();
    ctx.restore();
  }

  // ---------------------------------------------------------------- nose (the mesh pass models it; add nostril shade + tip light)
  {
    ctx.save();
    if (!meshed) {
      const d = DORSUM.map(pt);
      ctx.lineCap = 'round'; ctx.beginPath(); smoothOpen(ctx, d.slice(1));
      ctx.lineWidth = 3.5 * s; ctx.strokeStyle = 'rgba(255,251,244,0.13)'; ctx.stroke();
    }
    for (const side of ['R', 'L']) {
      const a = ALA[side].map(pt);
      const c = mid(a[2], mid(a[3], pt(2)));
      blobAt(ctx, c, 3.2 * s, 'rgba(46,34,26,0.55)', 'multiply');
    }
    const tip = pt(4), sub = pt(2);
    blobAt(ctx, mid(tip, sub), 7 * s, 'rgba(70,56,44,0.28)', 'multiply');
    blobAt(ctx, [tip[0] - ux[0] * 1.5 * s, tip[1] - ux[1] * 1.5 * s - 1 * s], 4 * s, 'rgba(255,252,246,0.22)', 'screen');
    ctx.restore();
  }

  // ---------------------------------------------------------------- mouth (sculpted, soft rose-tan, CLOSED at rest)
  // MediaPipe's canonical mesh — and so every synthetic persona — rests with the inner lips ~0.11 of the mouth width
  // apart. Drawn literally, that is a dark open mouth, and the REAL FaceLandmarker then reads jawOpen ≈ 0.15 and the
  // engine's D1 gate (< 0.10) rejects the frame (docs/06 R10). A bust's mouth at rest is closed: both inner contours meet
  // on ONE seam midway between them; only an opening beyond the canonical rest gap (a real jaw-open expression) parts them.
  {
    const up = MOUTH_UP.map(pt), lo = MOUTH_LO.map(pt);
    const mw = Math.hypot(pt(291)[0] - pt(61)[0], pt(291)[1] - pt(61)[1]) || 1;
    const gap = Math.hypot(pt(14)[0] - pt(13)[0], pt(14)[1] - pt(13)[1]);
    const part = clamp((gap / mw - REST_GAP) / Math.max(1e-6, gap / mw), 0, 1);      // 0 at rest → lips meet
    const seam = up.map((u, i) => mid(u, lo[i]));
    const upIn = seam.map((m, i) => lerpP(m, up[i], part)), loIn = seam.map((m, i) => lerpP(m, lo[i], part));
    const outUp = OUTER_UP.map(pt), outLo = OUTER_LO.map(pt);
    ctx.save();
    // lower lip: fuller and lit from above
    ctx.beginPath(); smoothClosed(ctx, [...outLo, ...loIn], 0.3);
    ctx.fillStyle = pal.lip; ctx.fill();
    // upper lip: the same rose, a shade deeper (it faces down, away from the overhead light)
    ctx.beginPath(); smoothClosed(ctx, [...outUp, ...upIn.slice().reverse()], 0.3);
    ctx.fillStyle = pal.lip; ctx.fill();
    ctx.fillStyle = 'rgba(120,80,66,0.26)'; ctx.fill();
    if (part > 0.04) {                                   // a genuine opening: the dark between the parted lips
      ctx.beginPath(); smoothClosed(ctx, [...upIn, ...loIn.slice().reverse()], 0.3);
      ctx.fillStyle = 'rgba(40,24,20,0.7)'; ctx.fill();
    }
    // the seam: one fine line, deepest at the centre, fading into the corners (commissures)
    const g = ctx.createLinearGradient(pt(61)[0], pt(61)[1], pt(291)[0], pt(291)[1]);
    g.addColorStop(0, 'rgba(70,44,36,0.25)'); g.addColorStop(0.18, pal.lipLine); g.addColorStop(0.82, pal.lipLine); g.addColorStop(1, 'rgba(70,44,36,0.25)');
    ctx.beginPath(); smoothOpen(ctx, [pt(61), ...upIn, pt(291)]);
    ctx.lineWidth = Math.max(0.9, 1.15 * s); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = g; ctx.stroke();
    // a soft shadow the upper lip casts on the lower one, just under the seam
    ctx.beginPath(); smoothOpen(ctx, loIn.map((p) => [p[0] - uy[0] * 1.2 * s, p[1] - uy[1] * 1.2 * s]));
    ctx.lineWidth = 2.4 * s; ctx.strokeStyle = 'rgba(90,60,50,0.14)'; ctx.stroke();
    for (const c of [pt(61), pt(291)]) blobAt(ctx, c, 2.2 * s, 'rgba(60,40,32,0.30)', 'multiply');
    // lower-lip highlight
    blobAt(ctx, mid(pt(14), pt(17)), 7 * s, 'rgba(255,248,240,0.22)', 'screen');
    ctx.restore();
  }

  if (opts.dots) {
    ctx.save(); ctx.fillStyle = 'rgba(245,241,233,0.4)';
    for (const i of OVAL) { ctx.beginPath(); ctx.arc(P[2 * i], P[2 * i + 1], 1.2, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }
  return map;
}

/** Convenience layer: owns a canvas, applies DPR, redraws per frame. */
export function createDemoFaceLayer(canvas, opts = {}) {
  const ctx = canvas.getContext('2d');
  let fit = opts.fit || 'cover';
  let dpr = Math.min(opts.dpr || (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1), 2);
  let viewW = canvas.clientWidth || 360, viewH = canvas.clientHeight || 640;
  const resize = (w, h) => {
    if (w) viewW = w; if (h) viewH = h;
    canvas.width = Math.round(viewW * dpr); canvas.height = Math.round(viewH * dpr);
  };
  resize();
  return {
    canvas, resize,
    draw(faceFrame) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return drawDemoFace(ctx, faceFrame, { viewW, viewH, fit, palette: opts.palette, dots: opts.dots });
    },
    setFit(f) { if (f === 'cover' || f === 'contain') fit = f; },
    get size() { return { viewW, viewH, dpr }; },
  };
}

/* ---------------------------------------------------------------- helpers */

let meshBuf = null, vnBuf = null, shBuf = null;
/**
 * Lambert + soft Blinn sheen per canonical triangle, lit from the upper-left-front key light, drawn into a
 * ~¼-resolution buffer in ~40 colour buckets and upscaled with smoothing: sculpted light, never a visible mesh.
 * Returns false when no canvas / triangles are available.
 */
function shadeMesh(ctx, lm, W, H, P, n, pal) {
  if (!CANONICAL_TRIANGLES || n < 468 || typeof ctx.drawImage !== 'function') return false;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < 468; i++) { const x = P[2 * i], y = P[2 * i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const k = 0.18, pad = 3;
  const bw = Math.ceil((x1 - x0) * k) + 2 * pad, bh = Math.ceil((y1 - y0) * k) + 2 * pad;
  if (!(bw > 4 && bh > 4) || bw > 2048 || bh > 2048) return false;
  if (!meshBuf) meshBuf = makeCanvas(bw, bh);
  if (!meshBuf) return false;
  if (meshBuf.width < bw || meshBuf.height < bh) { meshBuf.width = Math.max(bw, meshBuf.width); meshBuf.height = Math.max(bh, meshBuf.height); }
  const g = meshBuf.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, meshBuf.width, meshBuf.height);
  g.setTransform(k, 0, 0, k, pad - x0 * k, pad - y0 * k);
  const L = norm3([-0.58, 0.46, 0.67]), Hh = norm3([L[0], L[1], L[2] + 1]);
  const NB = 40, buckets = Array.from({ length: NB }, () => []);
  const T = CANONICAL_TRIANGLES;
  // smooth (area-weighted) vertex normals, then Lambert + Blinn per vertex, averaged per triangle
  const N = vnBuf || (vnBuf = new Float32Array(468 * 3)), S = shBuf || (shBuf = new Float32Array(468));
  N.fill(0);
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t], b = T[t + 1], c = T[t + 2];
    const ax = lm[3 * a] * W, ay = -lm[3 * a + 1] * H, az = -lm[3 * a + 2] * W;
    const ux = lm[3 * b] * W - ax, uy = -lm[3 * b + 1] * H - ay, uz = -lm[3 * b + 2] * W - az;
    const vx = lm[3 * c] * W - ax, vy = -lm[3 * c + 1] * H - ay, vz = -lm[3 * c + 2] * W - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    for (const i of [a, b, c]) { N[3 * i] += nx; N[3 * i + 1] += ny; N[3 * i + 2] += nz; }
  }
  for (let i = 0; i < 468; i++) {
    let nx = N[3 * i], ny = N[3 * i + 1], nz = N[3 * i + 2];
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const diff = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
    const spec = Math.pow(Math.max(0, nx * Hh[0] + ny * Hh[1] + nz * Hh[2]), 24);
    const graze = 1 - Math.max(0, nz);                      // silhouette falloff
    const v = 0.08 + 0.86 * Math.pow(diff, 1.2) - 0.28 * graze * graze + 0.12 * spec;
    S[i] = v < 0 ? 0 : v > 1 ? 1 : v;
  }
  for (let t = 0; t < T.length; t += 3) {
    const v = (S[T[t]] + S[T[t + 1]] + S[T[t + 2]]) / 3;
    buckets[Math.min(NB - 1, Math.floor(v * NB))].push(T[t], T[t + 1], T[t + 2]);
  }
  const deep = hex('#3A332B'), mid = hex('#A39786'), lit = hex(pal.lit);
  g.lineJoin = 'round'; g.lineWidth = 1.2 / k;
  for (let bI = 0; bI < NB; bI++) {
    const tri = buckets[bI];
    if (!tri.length) continue;
    const v = (bI + 0.5) / NB;
    const c = v < 0.55 ? lerp3(deep, mid, v / 0.55) : lerp3(mid, lit, (v - 0.55) / 0.45);
    const col = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
    g.beginPath();
    for (let i = 0; i < tri.length; i += 3) {
      const p = tri[i], q = tri[i + 1], r = tri[i + 2];
      g.moveTo(P[2 * p], P[2 * p + 1]); g.lineTo(P[2 * q], P[2 * q + 1]); g.lineTo(P[2 * r], P[2 * r + 1]); g.closePath();
    }
    g.fillStyle = col; g.strokeStyle = col; g.fill(); g.stroke();
  }
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  try { ctx.imageSmoothingQuality = 'high'; } catch { /* ignore */ }
  ctx.globalAlpha *= 0.92;
  // docs/05 X-16: the 40 light buckets meet in hard steps at this resolution — a ~0.6 % blur of the face turns them
  // into sculpted plaster (per-vertex light, no visible facets). Engines without ctx.filter keep the stepped light.
  const blur = Math.max(1, 0.006 * Math.hypot(x1 - x0, y1 - y0));
  if ('filter' in ctx) ctx.filter = `blur(${blur.toFixed(2)}px)`;
  ctx.drawImage(meshBuf, 0, 0, bw, bh, x0 - pad / k, y0 - pad / k, bw / k, bh / k);
  ctx.restore();
  return true;
}
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const hex = (c) => { const h = c.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; };
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

let shellCache = null;
/** Upper cranium as an ellipsoid in canonical cm (the mesh stops mid-forehead and has no back of head). */
function cranium() {
  if (shellCache) return shellCache;
  const pts = [];
  const C = [0, 1.9, -3.1], Rr = [7.75, 10.6, 9.9];
  for (let iv = 0; iv <= 9; iv++) {
    const v = (-8 + (98 * iv) / 9) * Math.PI / 180;
    for (let iu = 0; iu < 28; iu++) {
      const u = (iu / 28) * Math.PI * 2;
      const y = C[1] + Rr[1] * Math.sin(v);
      if (y < -0.5) continue;
      pts.push(Rr[0] * Math.cos(v) * Math.cos(u), y, C[2] + Rr[2] * Math.cos(v) * Math.sin(u));
    }
  }
  shellCache = Float32Array.from(pts);
  return shellCache;
}
/** Andrew's monotone chain; returns hull points in order. */
function convexHull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  hi.pop(); lo.pop();
  const h = lo.concat(hi);
  // drop near-duplicate vertices so the smoothing spline stays calm
  const out = [];
  for (const q of h) { const l = out[out.length - 1]; if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) > 2) out.push(q); }
  return out;
}

function mid(a, b) { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
function lerpP(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
function eyeOpenness(eye, ipd) {
  // vertical extent of the eye contour relative to the eye-centre distance
  let y0 = Infinity, y1 = -Infinity; for (const p of eye) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  return (y1 - y0) / (ipd * 0.16);
}
function blobAt(ctx, c, r, color, op) {
  ctx.save(); ctx.globalCompositeOperation = op;
  const g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], r);
  g.addColorStop(0, color); g.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
  ctx.fillStyle = g; ctx.fillRect(c[0] - r, c[1] - r, 2 * r, 2 * r);
  ctx.restore();
}
/** Closed Catmull-Rom-ish curve through points (tension t). */
function smoothClosed(ctx, pts, t = 0.5) {
  const n = pts.length; if (n < 3) return;
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    ctx.bezierCurveTo(p1[0] + (p2[0] - p0[0]) * t / 3, p1[1] + (p2[1] - p0[1]) * t / 3, p2[0] - (p3[0] - p1[0]) * t / 3, p2[1] - (p3[1] - p1[1]) * t / 3, p2[0], p2[1]);
  }
  ctx.closePath();
}
function smoothOpen(ctx, pts, t = 0.5) {
  const n = pts.length; if (n < 2) return;
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    ctx.bezierCurveTo(p1[0] + (p2[0] - p0[0]) * t / 3, p1[1] + (p2[1] - p0[1]) * t / 3, p2[0] - (p3[0] - p1[0]) * t / 3, p2[1] - (p3[1] - p1[1]) * t / 3, p2[0], p2[1]);
  }
}
