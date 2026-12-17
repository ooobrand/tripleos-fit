/**
 * engine/quality.js — per-frame capture gates (02 §4.2 with the stricter 01b D1 limits from config.js).
 * assessFrame(faceFrame, pose, ctx) → Quality { ok, weight, hints, reject, scores, checks, metrics, entry }.
 * Every non-finite input fails closed (01b D16). Pure module: no DOM, no globals.
 */
import { CALIBRATION, irisMmFor } from './config.js';
import { LM, PAIRS, N_LANDMARKS } from './landmarks.js';
import { focalLengthPx, irisMeasure, isFiniteArray, isNum } from './geometry.js';

/** UI chip priority, highest first (03 S3): noface → far/close → dark/backlit → centre → yaw → roll → pitch → expression → hold. */
export const HINT_PRIORITY = Object.freeze(['no-face', 'move-closer', 'move-back', 'more-light', 'light-behind-you',
  'too-bright', 'center', 'look-straight', 'tilt-level', 'chin-up', 'chin-down', 'open-eyes', 'neutral-face', 'hold-still']);

/** Reject code → hint code (null = silent reject). */
export const REJECT_HINT = Object.freeze({
  'no-face': 'no-face', 'non-finite': 'no-face', 'no-pose': 'no-face',
  'too-far': 'move-closer', 'face-too-small': 'move-closer', 'iris-too-small': 'move-closer',
  'too-close': 'move-back', 'face-too-large': 'move-back',
  'off-centre': 'center', yaw: 'look-straight', roll: 'tilt-level', 'pitch-down': 'chin-up', 'pitch-up': 'chin-down',
  moving: 'hold-still', blink: 'open-eyes', 'jaw-open': 'neutral-face', smile: 'neutral-face', 'brow-raise': 'neutral-face',
  dark: 'more-light', backlit: 'light-behind-you', bright: 'too-bright', clipped: 'too-bright',
  'iris-ring': null, 'iris-asym': null, 'iris-invalid': null,
});

// Canonical relative eye aperture and lip gap for the geometric fallbacks (canonical-face.js: 159/145, 33/133, 13/14).
const CANON_EYE_OPEN = (2.964 - 2.294) / 2.591;

/**
 * @param {FaceFrame} faceFrame
 * @param {Pose|null} pose  from geometry.poseForFrame / poseFromMatrix
 * @param {{ history?: object[], pixels?: object, calibration?: object, sex?: 'F'|'M', iris?: object, target?: [number, number] }} ctx
 *        target: where the UI asks the nasion to sit, in normalised IMAGE coordinates (unmirrored, like the landmarks);
 *        the ±centerTol framing check is measured from it (03a §13: the ghost O2 sits off the image centre). Default [0.5, 0.5].
 * @returns {Quality}
 */
export function assessFrame(faceFrame, pose, ctx = {}) {
  const cal = ctx.calibration || CALIBRATION, g = cal.gates;
  const reject = [];
  const res = { ok: false, weight: 0, hints: [], reject, scores: { framing: 0, pose: 0, stability: 0, light: null, expression: 0, iris: 0 },
    checks: { distance: 'fail', level: 'fail', light: 'unknown' }, metrics: {}, entry: null };
  const L = faceFrame && faceFrame.landmarks;
  const img = faceFrame && faceFrame.image;
  if (!L || !img || !(img.width > 0 && img.height > 0)) { reject.push('no-face'); return finish(res); }
  if (!isFiniteArray(L, N_LANDMARKS * 3)) { reject.push(L.length < N_LANDMARKS * 3 ? 'no-face' : 'non-finite'); return finish(res); }
  const W = img.width, H = img.height;
  const P = i => [L[3 * i] * W, L[3 * i + 1] * H];

  // ── iris & distance ──
  const f = focalLengthPx(W, H, cal.hfovLongDeg);
  const iris = ctx.iris || irisMeasure(L, W, H, f);   // off-axis corrected, as measureFrame does (05 E-11)
  const K = irisMmFor(cal, ctx.sex);
  // 05 E-11 (MEAS-06): the distance / iris-size gates use the running median iris px of the last ~15 frames (≈ 0.5 s),
  // so a frame's own iris noise cannot select which frames enter the average near the 300 / 550 mm edges
  const win = Math.max(1, g.irisPxWindow || 1);
  const past = (ctx.history || []).slice(-(win - 1)).map(e => e && e.irisPx).filter(v => isNum(v) && v > 0);
  const irisPxGate = iris.finite ? medianOf([...past, iris.meanPx]) : NaN;
  const distanceMm = iris.finite ? (f * K) / irisPxGate : NaN;
  const [ua, va] = P(LM.nasion);
  const fw = Math.hypot(P(PAIRS.faceWidth[0])[0] - P(PAIRS.faceWidth[1])[0], P(PAIRS.faceWidth[0])[1] - P(PAIRS.faceWidth[1])[1]);
  const faceWidthFrac = fw / Math.min(W, H);
  const tgt = Array.isArray(ctx.target) && isNum(ctx.target[0]) && isNum(ctx.target[1]) ? ctx.target : [0.5, 0.5];
  const off = [ua / W - tgt[0], va / H - tgt[1]];
  const ipdPx = Math.hypot(...sub2(P(LM.irisL), P(LM.irisR)));
  res.metrics = { distanceMm: isNum(distanceMm) ? distanceMm : null, irisPx: iris.finite ? iris.meanPx : null, irisPxGate: isNum(irisPxGate) ? irisPxGate : null,
    faceWidthFrac, centreOffset: off, ipdPx, irisAsym: iris.asym, irisRingAgree: iris.ringAgreeMax };

  let framingOk = true;
  if (!iris.finite) { reject.push('iris-invalid'); framingOk = false; }
  else {
    // D1 limits on the running median, with the estimator's own ±1 % tolerance (a customer AT 300 mm is not refused by a
    // −0.5 % distance-estimator bias; 290 / 560 mm still are)
    const tol = isNum(g.distanceTolRel) ? g.distanceTolRel : 0;
    if (distanceMm < g.distanceMm[0] * (1 - tol)) { reject.push('too-close'); framingOk = false; }
    else if (distanceMm > g.distanceMm[1] * (1 + tol)) { reject.push('too-far'); framingOk = false; }
    if (irisPxGate < g.minIrisPx) { reject.push('iris-too-small'); framingOk = false; }
  }
  if (faceWidthFrac < g.faceWidthFrac[0]) { reject.push('face-too-small'); framingOk = false; }
  else if (faceWidthFrac > g.faceWidthFrac[1]) { reject.push('face-too-large'); framingOk = false; }
  const distOk = framingOk;
  if (Math.abs(off[0]) > g.centerTol || Math.abs(off[1]) > g.centerTol) { reject.push('off-centre'); framingOk = false; }
  res.scores.framing = framingOk ? 1 : 0;
  res.checks.distance = distOk ? 'pass' : 'fail';

  // ── pose ──
  let poseOk = false;
  if (!pose || ![pose.yaw, pose.pitch, pose.roll].every(isNum)) reject.push('no-pose');
  else {
    poseOk = true;
    if (Math.abs(pose.yaw) > g.yawMax) { reject.push('yaw'); poseOk = false; }
    if (Math.abs(pose.pitch) > g.pitchMax) { reject.push(pose.pitch > 0 ? 'pitch-down' : 'pitch-up'); poseOk = false; }
    if (Math.abs(pose.roll) > g.rollMax) { reject.push('roll'); poseOk = false; }
    res.scores.pose = Math.exp(-((pose.yaw / g.weightYawDeg) ** 2) - (pose.pitch / g.weightPitchDeg) ** 2);
  }
  res.checks.level = poseOk ? 'pass' : 'fail';

  // ── stability over the last window ──
  const t = isNum(faceFrame.t) ? faceFrame.t : 0;
  res.entry = { t, u: ua, v: va, ipdPx, irisPx: iris.finite ? iris.meanPx : null, yaw: pose ? pose.yaw : null, pitch: pose ? pose.pitch : null, roll: pose ? pose.roll : null };
  let stable = true;
  const hist = ctx.history || [];
  let oldest = null;
  for (const e of hist) if (e && isNum(e.t) && t - e.t <= g.stabilityWindowMs && t - e.t > 0 && (!oldest || e.t < oldest.t)) oldest = e;
  if (oldest && (t - oldest.t) >= 100 && ipdPx > 0) {
    const dt = (t - oldest.t) / 1000;
    const speed = Math.hypot(ua - oldest.u, va - oldest.v) / ipdPx / dt;
    let ang = 0;
    if (pose && isNum(oldest.yaw)) ang = Math.max(Math.abs(pose.yaw - oldest.yaw), Math.abs(pose.pitch - oldest.pitch), Math.abs(pose.roll - oldest.roll)) / dt;
    res.metrics.anchorSpeed = speed; res.metrics.angSpeed = ang;
    if (speed > g.anchorSpeedMax || ang > g.angSpeedMaxDeg) { reject.push('moving'); stable = false; }
  }
  res.scores.stability = stable ? 1 : 0;

  // ── expression ──
  let exprOk = true;
  const bs = faceFrame.blendshapes;
  if (bs && typeof bs === 'object') {
    const v = k => (isNum(bs[k]) ? bs[k] : 0);
    if (Math.max(v('eyeBlinkLeft'), v('eyeBlinkRight')) > g.blinkMax) { reject.push('blink'); exprOk = false; }
    if (v('jawOpen') > g.jawOpenMax) { reject.push('jaw-open'); exprOk = false; }
    if (Math.max(v('mouthSmileLeft'), v('mouthSmileRight')) > g.smileMax) { reject.push('smile'); exprOk = false; }
    if (v('browInnerUp') > g.browUpMax) { reject.push('brow-raise'); exprOk = false; }
  } else {
    // Geometric fallback when blendshapes are unavailable.
    const open = side => {
      const [up, lo, o, i] = side === 'R' ? [LM.lidUpperR, LM.lidLowerR, LM.eyeOuterR, LM.eyeInnerR] : [LM.lidUpperL, LM.lidLowerL, LM.eyeOuterL, LM.eyeInnerL];
      return Math.hypot(...sub2(P(up), P(lo))) / (Math.hypot(...sub2(P(o), P(i))) || 1);
    };
    const eyeOpen = Math.min(open('R'), open('L')) / CANON_EYE_OPEN;
    const lipGap = Math.hypot(...sub2(P(LM.stomionUpper), P(LM.stomionLower))) / (Math.hypot(...sub2(P(LM.top), P(LM.menton))) || 1);
    res.metrics.eyeOpenRel = eyeOpen; res.metrics.lipGapRel = lipGap;
    if (eyeOpen < g.eyeOpenMinRel) { reject.push('blink'); exprOk = false; }
    if (lipGap > g.lipGapMaxRel) { reject.push('jaw-open'); exprOk = false; }
  }
  res.scores.expression = exprOk ? 1 : 0;

  // ── iris sanity (silent) ──
  // 05 A13: a ring more elliptical than irisRingSoft only down-weights the frame (the ruler uses dH alone, 01b D2);
  // only a ring beyond irisRingAgreeMax (0.40) is rejected
  let irisOk = iris.finite;
  res.ringWeight = 1;
  if (iris.finite && iris.ringAgreeMax > g.irisRingAgreeMax) { reject.push('iris-ring'); irisOk = false; }
  else if (iris.finite && isNum(g.irisRingSoft) && iris.ringAgreeMax > g.irisRingSoft) {
    res.ringWeight = Math.exp(-0.5 * ((iris.ringAgreeMax - g.irisRingSoft) / (g.irisRingSoftSd || 0.10)) ** 2);
  }
  if (iris.finite && iris.asym > g.irisAsymMax) { reject.push('iris-asym'); irisOk = false; }
  res.scores.iris = irisOk ? res.ringWeight : 0;

  // ── light (only when pixel statistics are supplied) ──
  const px = ctx.pixels || faceFrame.pixels;
  if (px && isNum(px.faceLuma)) {
    let lightOk = true;
    if (px.faceLuma < g.luma[0]) { reject.push('dark'); lightOk = false; }
    else if (px.faceLuma > g.luma[1]) { reject.push('bright'); lightOk = false; }
    if (isNum(px.bgLuma) && px.bgLuma > 0 && px.faceLuma / px.bgLuma < g.backlightMin) { reject.push('backlit'); lightOk = false; }
    if (isNum(px.clipped) && px.clipped > g.clippedMax) { reject.push('clipped'); lightOk = false; }
    res.scores.light = lightOk ? 1 : 0;
    res.checks.light = lightOk ? 'pass' : 'fail';
  }

  return finish(res);
}

/** Reject codes that stay silent per frame (no hint flicker); a scan refused mostly for them gets 'look-at-screen'. */
export const SILENT_REJECTS = Object.freeze(['iris-ring', 'iris-asym', 'iris-invalid']);

function finish(res) {
  res.ok = res.reject.length === 0;
  res.weight = res.ok ? res.scores.pose * (isNum(res.ringWeight) ? res.ringWeight : 1) : 0;
  res.poseWeight = res.ok ? res.scores.pose : 0;   // capture quality without the anatomical ring factor
  const hints = new Set();
  for (const r of res.reject) { const h = REJECT_HINT[r]; if (h) hints.add(h); }
  res.hints = HINT_PRIORITY.filter(h => hints.has(h));
  // [API] 05 E-03: every reject of this frame is a silent iris code (the UI shows no chip for it)
  res.silent = res.reject.length > 0 && res.reject.every(r => SILENT_REJECTS.includes(r));
  return res;
}

function medianOf(a) {
  const s = a.filter(isNum).sort((x, y) => x - y);
  if (!s.length) return NaN;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Append a Quality.entry to a history array, dropping entries older than keepMs. Returns the array. */
export function pushHistory(history, entry, keepMs = 1000) {
  if (entry) history.push(entry);
  const t = entry ? entry.t : history.length ? history[history.length - 1].t : 0;
  while (history.length && t - history[0].t > keepMs) history.shift();
  return history;
}

function sub2(a, b) { return [a[0] - b[0], a[1] - b[1]]; }
