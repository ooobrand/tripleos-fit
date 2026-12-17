/**
 * render/project.js — Triple O's FaceFit (PURE: no window / document / canvas)
 * canonical cm → camera (pose matrix) → image px (MediaPipe virtual camera, vFOV 63°)
 * → 2D alignment residual (similarity) → view px (object-fit mapping).
 *
 * Conventions (02 §2, §3.2–3.3, §5.2):
 *  - canonical face space in cm: +x = subject's left, +y = up, +z = out of the face (toward the camera);
 *  - the facial transformation matrix is 16 numbers, COLUMN-major, canonical cm → camera cm;
 *  - camera at the origin looking down −Z; image v grows downward; landmarks are NEVER mirrored here.
 */

export const MP_VFOV_DEG = 63;
const DEG = Math.PI / 180;

/** Placement constants (mirror of engine/config.js CALIBRATION.placement, 02 §11). */
export const PLACEMENT = Object.freeze({
  vertexMm: 12, pantoscopicDeg: 8, pupilAboveDatumMm: 3, endpieceMm: 4.5,
  canonical: Object.freeze({ eyeCentreDistMm: 63.0, eyeY: 2.62, corneaZ: 3.95 }),
});

/**
 * Canonical-model points the renderer needs (cm, from canonical_face_model.obj, 02 §2.1–2.2).
 * 234/454 z is the silhouette depth used for the ear point (02 §5.3).
 */
export const CANON = Object.freeze({
  168: [0, 3.27, 5.24], 6: [0, 2.47, 5.79],
  33: [-4.45, 2.66, 3.17], 133: [-1.86, 2.59, 3.76], 362: [1.86, 2.59, 3.76], 263: [4.45, 2.66, 3.17],
  templeHalfWidth: 7.215, z234: -2.436,
});
/** Alignment anchors (02 §5.2 step 4). */
export const ALIGN_IDX = [168, 6, 33, 133, 362, 263];
export const ALIGN_CANON = Float32Array.from(ALIGN_IDX.flatMap((i) => CANON[i]));

/** MediaPipe virtual-camera focal length in px for an image of height H. */
export function focalV(H) { return (H / 2) / Math.tan((MP_VFOV_DEG / 2) * DEG); }

/**
 * Project canonical-cm points through the column-major pose matrix with MediaPipe's virtual camera.
 * @param {Float32Array|number[]} pointsCm xyz triplets
 * @returns {Float32Array} uv pairs in image px (unmirrored)
 */
export function projectCanonical(pointsCm, m16, videoW, videoH, out) {
  const n = (pointsCm.length / 3) | 0;
  if (!out || out.length < 2 * n) out = new Float32Array(2 * n);
  const f = focalV(videoH), cx = videoW / 2, cy = videoH / 2;
  const m = m16;
  for (let i = 0; i < n; i++) {
    const x = pointsCm[3 * i], y = pointsCm[3 * i + 1], z = pointsCm[3 * i + 2];
    const X = m[0] * x + m[4] * y + m[8] * z + m[12];
    const Y = m[1] * x + m[5] * y + m[9] * z + m[13];
    const Z = m[2] * x + m[6] * y + m[10] * z + m[14];
    const w = Math.max(1e-6, -Z);
    out[2 * i] = cx + (f * X) / w;
    out[2 * i + 1] = cy - (f * Y) / w;
  }
  return out;
}

/** Camera-space Z (cm, negative in front of the camera) of one canonical point. Larger = closer. */
export function cameraZ(m, x, y, z) { return m[2] * x + m[6] * y + m[10] * z + m[14]; }

/**
 * Least-squares 2D similarity (no reflection) mapping src → dst: dst ≈ s·R(θ)·src + t.
 * @param {Float32Array} src uv pairs @param {Float32Array} dst uv pairs @param {number[]} [w] weights
 */
export function fitSimilarity(src, dst, w) {
  const n = Math.min(src.length, dst.length) >> 1;
  let W = 0, msx = 0, msy = 0, mdx = 0, mdy = 0;
  for (let i = 0; i < n; i++) {
    const wi = w ? w[i] : 1; W += wi;
    msx += wi * src[2 * i]; msy += wi * src[2 * i + 1]; mdx += wi * dst[2 * i]; mdy += wi * dst[2 * i + 1];
  }
  if (!(W > 0)) return { s: 1, theta: 0, tx: 0, ty: 0 };
  msx /= W; msy /= W; mdx /= W; mdy /= W;
  let a = 0, b = 0, ss = 0;
  for (let i = 0; i < n; i++) {
    const wi = w ? w[i] : 1;
    const sx = src[2 * i] - msx, sy = src[2 * i + 1] - msy, dx = dst[2 * i] - mdx, dy = dst[2 * i + 1] - mdy;
    a += wi * (sx * dx + sy * dy); b += wi * (sx * dy - sy * dx); ss += wi * (sx * sx + sy * sy);
  }
  if (!(ss > 1e-12)) return { s: 1, theta: 0, tx: mdx - msx, ty: mdy - msy };
  const theta = Math.atan2(b, a);
  const s = Math.hypot(a, b) / ss;
  const c = Math.cos(theta) * s, sn = Math.sin(theta) * s;
  return { s, theta, tx: mdx - (c * msx - sn * msy), ty: mdy - (sn * msx + c * msy) };
}

/** Apply a similarity { s, theta, tx, ty } to uv pairs (in place if out === pts). */
export function applySimilarity(sim, pts, out) {
  const n = pts.length >> 1;
  if (!out) out = new Float32Array(pts.length);
  const c = Math.cos(sim.theta) * sim.s, s = Math.sin(sim.theta) * sim.s;
  for (let i = 0; i < n; i++) {
    const x = pts[2 * i], y = pts[2 * i + 1];
    out[2 * i] = c * x - s * y + sim.tx; out[2 * i + 1] = s * x + c * y + sim.ty;
  }
  return out;
}

/**
 * Video px → view px for `object-fit: cover | contain` (the canvas overlays the <video> box).
 * The returned function also carries { scale, ox, oy } for inlined hot loops. No mirroring here:
 * mirroring is CSS scaleX(-1) on both the video and the overlay (02 §5.2 step 5).
 */
export function videoToView(fit, videoW, videoH, viewW, viewH) {
  const sc = fit === 'contain' ? Math.min(viewW / videoW, viewH / videoH) : Math.max(viewW / videoW, viewH / videoH);
  const ox = (viewW - videoW * sc) / 2, oy = (viewH - videoH * sc) / 2;
  const fn = (u, v) => [ox + u * sc, oy + v * sc];
  fn.scale = sc; fn.ox = ox; fn.oy = oy; fn.fit = fit;
  fn.inverse = (x, y) => [(x - ox) / sc, (y - oy) / sc];
  return fn;
}

/* ------------------------------------------------------------------ pose helpers */

/** Same decomposition as engine/geometry.js poseFromMatrix (R = Ry(yaw)·Rx(pitch)·Rz(roll)). */
export function poseFromMatrix(d) {
  const sx = Math.hypot(d[0], d[1], d[2]), sy = Math.hypot(d[4], d[5], d[6]), sz = Math.hypot(d[8], d[9], d[10]);
  const r00 = d[0] / sx, r10 = d[1] / sx, r20 = d[2] / sx;
  const r01 = d[4] / sy, r11 = d[5] / sy, r21 = d[6] / sy;
  const r02 = d[8] / sz, r12 = d[9] / sz, r22 = d[10] / sz;
  return {
    yaw: Math.atan2(r02, r22) / DEG,
    pitch: Math.asin(Math.max(-1, Math.min(1, -r12))) / DEG,
    roll: Math.atan2(r10, r11) / DEG,
    scale: (sx + sy + sz) / 3,
    t: [d[12], d[13], d[14]],
    R: [r00, r01, r02, r10, r11, r12, r20, r21, r22],
  };
}

/** Row-major 3×3 R = Ry(yaw)·Rx(pitch)·Rz(roll), degrees. */
export function eulerToR(yawDeg, pitchDeg, rollDeg) {
  const a = yawDeg * DEG, b = pitchDeg * DEG, c = rollDeg * DEG;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
  return [
    ca * cc + sa * sb * sc, -ca * sc + sa * sb * cc, sa * cb,
    cb * sc, cb * cc, -sb,
    -sa * cc + ca * sb * sc, sa * sc + ca * sb * cc, ca * cb,
  ];
}

/** Column-major 4×4 from a row-major 3×3 rotation, a uniform scale and a translation (cm). */
export function composeMatrix(R, t, scale = 1, out) {
  const m = out || new Float32Array(16);
  m[0] = R[0] * scale; m[1] = R[3] * scale; m[2] = R[6] * scale; m[3] = 0;
  m[4] = R[1] * scale; m[5] = R[4] * scale; m[6] = R[7] * scale; m[7] = 0;
  m[8] = R[2] * scale; m[9] = R[5] * scale; m[10] = R[8] * scale; m[11] = 0;
  m[12] = t[0]; m[13] = t[1]; m[14] = t[2]; m[15] = 1;
  return m;
}

/**
 * Rough pose matrix from 2D landmarks only (photo path / tracker without a matrix):
 * roll from the eye line, yaw from nose-vs-cheek offset, distance from the eye-corner span.
 * The similarity residual fit then snaps the result onto the detected points.
 * @param {Float32Array} lm normalised landmarks (478·3) @returns {Float32Array} m16
 */
export function matrixFrom2D(lm, W, H) {
  const P = (i) => [lm[3 * i] * W, lm[3 * i + 1] * H];
  const r = P(33), l = P(263), ri = P(133), li = P(362), nose = P(4), c1 = P(234), c2 = P(454), br = P(168);
  const er = [(r[0] + ri[0]) / 2, (r[1] + ri[1]) / 2], el = [(l[0] + li[0]) / 2, (l[1] + li[1]) / 2];
  const roll = Math.atan2(-(el[1] - er[1]), el[0] - er[0]) / DEG;
  const half = Math.hypot(c2[0] - c1[0], c2[1] - c1[1]) / 2 || 1;
  const yaw = Math.asin(Math.max(-0.9, Math.min(0.9, (nose[0] - (c1[0] + c2[0]) / 2) / half))) / DEG * 0.9;
  const R = eulerToR(yaw, 0, roll);
  const f = focalV(H);
  const ecdPx = Math.hypot(el[0] - er[0], el[1] - er[1]) || 1;
  const D = (f * 6.3) / ecdPx;                        // canonical eye-centre distance 6.3 cm
  // place canonical 168 on the detected 168
  const c168 = CANON[168];
  const X168 = R[0] * c168[0] + R[1] * c168[1] + R[2] * c168[2];
  const Y168 = R[3] * c168[0] + R[4] * c168[1] + R[5] * c168[2];
  const Z168 = R[6] * c168[0] + R[7] * c168[1] + R[8] * c168[2];
  const tz = -D - Z168;
  const w = -(Z168 + tz);
  const tx = ((br[0] - W / 2) * w) / f - X168;
  const ty = (-(br[1] - H / 2) * w) / f - Y168;
  return composeMatrix(R, [tx, ty, tz], 1);
}

/* ------------------------------------------------------------------ frame placement */

/**
 * Placement of the frame (mm, frame space) in canonical cm for this user (02 §5.2 step 2).
 * k_u = 63.0 / eyeCentreDist_user: a frame dimension L mm becomes L/10·k_u canonical cm,
 * so a 140 mm frame looks wider on a narrow face and narrower on a wide one, as in reality.
 * The frame's datum line sits pupilAboveDatum below the eye line; its vertex plane (lens centres,
 * z = 0 in frame space) sits vertexMm in front of the cornea apex.
 */
export function placementFor(metrics, frame, calibration) {
  const cal = { ...PLACEMENT, ...((calibration && calibration.placement) || calibration || {}) };
  const canon = { ...PLACEMENT.canonical, ...(cal.canonical || {}) };
  const mm = (metrics && metrics.mm) || {};
  const ecd = [mm.eyeCentreDist, mm.pd, mm.pdNear].find((v) => Number.isFinite(v) && v > 40 && v < 90);
  const ku = ecd ? canon.eyeCentreDistMm / ecd : 1;
  const pad = Number.isFinite(frame && frame.placement && frame.placement.pupilAboveDatumMm) ? frame.placement.pupilAboveDatumMm
    : Number.isFinite(frame && frame.dims && frame.dims.pupilAboveDatum) ? frame.dims.pupilAboveDatum : cal.pupilAboveDatumMm;
  const k = ku / 10; // canonical cm per frame mm
  const templeHalf = Number.isFinite(mm.templeWidth) && mm.templeWidth > 90 ? (mm.templeWidth / 2) * k : CANON.templeHalfWidth;
  return {
    ku, k, ecdMm: ecd || canon.eyeCentreDistMm,
    origin: [0, canon.eyeY - pad * k, canon.corneaZ + cal.vertexMm * k],
    ear: { x: templeHalf + 0.2 * ku, y: canon.eyeY + 0.5 * ku, z: CANON.z234 - 2.0 * ku },
  };
}

/** Frame-space mm xyz → canonical cm xyz for a placement. */
export function frameToCanonical(buf3, pl, out) {
  const n = (buf3.length / 3) | 0;
  if (!out || out.length < 3 * n) out = new Float32Array(3 * n);
  const k = pl.k, ox = pl.origin[0], oy = pl.origin[1], oz = pl.origin[2];
  for (let i = 0; i < n; i++) {
    out[3 * i] = ox + buf3[3 * i] * k; out[3 * i + 1] = oy + buf3[3 * i + 1] * k; out[3 * i + 2] = oz + buf3[3 * i + 2] * k;
  }
  return out;
}
/** Canonical cm → frame mm (inverse of frameToCanonical). */
export function canonicalToFrame(p, pl) { return [(p[0] - pl.origin[0]) / pl.k, (p[1] - pl.origin[1]) / pl.k, (p[2] - pl.origin[2]) / pl.k]; }
