/**
 * engine/geometry.js — vectors, rotations, pose from the facial transformation matrix, frontalisation,
 * perspective-correct face reconstruction, iris ring measurement, Procrustes pose fallback, photo-flip remap.
 *
 * Conventions (02 §3.2–§3.3):
 *   image px (unmirrored)  u = x·W, v = y·H, w = z·W        (MediaPipe: smaller z = closer)
 *   face-px frame P        (u − W/2, −(v − H/2), −w)         (+x image-right = subject's left, +y up, +z to camera)
 *   rotation               R = Ry(yaw)·Rx(pitch)·Rz(roll), row-major 3×3, canonical → camera
 * Pure module: no DOM, no globals.
 */
import { CALIBRATION } from './config.js';
import { CANONICAL_468 } from './canonical-face.js';
import { LM, IRIS, IRIS_ALL, MIRROR, N_LANDMARKS, RIGID_SET } from './landmarks.js';

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;

// ── small numeric helpers ────────────────────────────────────────────────────────────────────
export const isNum = v => typeof v === 'number' && Number.isFinite(v);
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export function isFiniteArray(a, n = a ? a.length : 0) {
  if (!a || a.length < n) return false;
  for (let i = 0; i < n; i++) if (!Number.isFinite(a[i])) return false;
  return true;
}

// ── 3×3 rotations (row-major) ──────────────────────────────────────────────────────────────────
export function rotationFromEuler(yawDeg = 0, pitchDeg = 0, rollDeg = 0) {
  const a = yawDeg * DEG, b = pitchDeg * DEG, c = rollDeg * DEG;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
  // Ry(a)·Rx(b)·Rz(c)
  return [
    ca * cc + sa * sb * sc, -ca * sc + sa * sb * cc, sa * cb,
    cb * sc, cb * cc, -sb,
    -sa * cc + ca * sb * sc, sa * sc + ca * sb * cc, ca * cb,
  ];
}
export function eulerFromRotation(R) {
  return {
    yaw: Math.atan2(R[2], R[8]) * RAD,
    pitch: Math.asin(clamp(-R[5], -1, 1)) * RAD,
    roll: Math.atan2(R[3], R[4]) * RAD,
  };
}
export function mat3Mul(A, B) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++)
    o[3 * r + c] = A[3 * r] * B[c] + A[3 * r + 1] * B[3 + c] + A[3 * r + 2] * B[6 + c];
  return o;
}
export function mat3Transpose(A) { return [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]]; }
export function mat3Apply(R, x, y, z) {
  return [R[0] * x + R[1] * y + R[2] * z, R[3] * x + R[4] * y + R[5] * z, R[6] * x + R[7] * y + R[8] * z];
}

// ── Pose from the facial transformation matrix (02 §3.3) ─────────────────────────────────────────
/**
 * @param {ArrayLike<number>} m16 column-major 4×4 (canonical cm → camera cm)
 * @param {{yaw:number,pitch:number,roll:number}} [signs] CALIBRATION.signs; a −1 flips that angle and R is rebuilt
 * @returns {Pose|null} { yaw, pitch, roll, roll2D:null, scale, t:[tx,ty,tz], R:number[9] } — null if not usable
 */
export function poseFromMatrix(m16, signs = CALIBRATION.signs) {
  if (!m16 || m16.length < 16 || !isFiniteArray(m16, 16)) return null;
  const d = m16;
  const sx = Math.hypot(d[0], d[1], d[2]), sy = Math.hypot(d[4], d[5], d[6]), sz = Math.hypot(d[8], d[9], d[10]);
  if (!(sx > 1e-9 && sy > 1e-9 && sz > 1e-9)) return null;
  let R = [d[0] / sx, d[4] / sy, d[8] / sz, d[1] / sx, d[5] / sy, d[9] / sz, d[2] / sx, d[6] / sy, d[10] / sz];
  let { yaw, pitch, roll } = eulerFromRotation(R);
  const sg = signs || { yaw: 1, pitch: 1, roll: 1 };
  if (sg.yaw !== 1 || sg.pitch !== 1 || sg.roll !== 1) {
    yaw *= sg.yaw; pitch *= sg.pitch; roll *= sg.roll;
    R = rotationFromEuler(yaw, pitch, roll);
  }
  return { yaw, pitch, roll, roll2D: null, scale: (sx + sy + sz) / 3, t: [d[12], d[13], d[14]], R, source: 'matrix' };
}

/** Inverse of poseFromMatrix: { R (row-major), t (cm), scale } → Float32Array(16) column-major. */
export function matrixFromPose({ R, t = [0, 0, 0], scale = 1 }) {
  const m = new Float32Array(16);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m[c * 4 + r] = R[3 * r + c] * scale;
  m[12] = t[0]; m[13] = t[1]; m[14] = t[2]; m[15] = 1;
  return m;
}

/** Mirror a pose matrix across the image's vertical axis: M' = S·M·S with S = diag(−1, 1, 1, 1). */
export function mirrorMatrix(m16) {
  if (!m16) return null;
  const o = Float32Array.from(m16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) if ((r === 0) !== (c === 0)) o[c * 4 + r] = -o[c * 4 + r];
  return o;
}

/** Focal length in px from the FOV across the LONG image side (orientation-independent). */
export function focalLengthPx(W, H, hfovLongDeg = CALIBRATION.hfovLongDeg) {
  return (Math.max(W, H) / 2) / Math.tan((hfovLongDeg * DEG) / 2);
}

/** roll2D (02 §3.3) from the iris centres: atan2(−(v_L − v_R), u_L − u_R), degrees. */
export function roll2D(landmarks, W, H) {
  const uR = landmarks[3 * LM.irisR] * W, vR = landmarks[3 * LM.irisR + 1] * H;
  const uL = landmarks[3 * LM.irisL] * W, vL = landmarks[3 * LM.irisL + 1] * H;
  return Math.atan2(-(vL - vR), uL - uR) * RAD;
}

// ── Frontalisation / reconstruction ─────────────────────────────────────────────────────────────
/**
 * Contract (02 §8.2): Q frame, px units, origin at 168.
 * Without opts.focalPx: weak perspective, Q_i = Rᵀ(P_i − P_168) (02 §3.2).
 * With opts.focalPx: perspective-correct back-projection (01b D3) — every point is unprojected at its own depth
 *   d + Δ_i, Δ_i = k_z·(w_i − w_ref), and the result is expressed in "iris-plane px" (1 unit = 1/s mm).
 * @returns {Float32Array} 478×3
 */
export function frontalise(landmarks, W, H, R, opts = {}) {
  return reconstructFace(landmarks, W, H, R, opts).Q;
}

/**
 * @param {Float32Array} landmarks 478×3 normalised
 * @param {number[]} R row-major rotation canonical → camera (identity gives camera-frame points)
 * @param {{focalPx?:number, kz?:number, wRef?:number, origin?:number}} opts
 * @returns {{ Q: Float32Array, depthPx: Float32Array|null }} depthPx[i] = Δ_i in iris-plane px (behind = +)
 */
export function reconstructFace(landmarks, W, H, R, opts = {}) {
  const n = Math.min(N_LANDMARKS, Math.floor(landmarks.length / 3));
  const cx = W / 2, cy = H / 2;
  const f = opts.focalPx, kz = opts.kz ?? 1;
  const wRef = opts.wRef ?? meanW(landmarks, W, IRIS_ALL);
  const origin = opts.origin ?? LM.nasion;
  const C = new Float64Array(n * 3);
  const depthPx = f ? new Float32Array(n) : null;
  for (let i = 0; i < n; i++) {
    const u = landmarks[3 * i] * W - cx, v = landmarks[3 * i + 1] * H - cy, w = landmarks[3 * i + 2] * W;
    if (f) {
      const dp = kz * (w - wRef);
      const k = 1 + dp / f;
      depthPx[i] = dp;
      C[3 * i] = u * k; C[3 * i + 1] = -v * k; C[3 * i + 2] = -(f + dp);
    } else {
      C[3 * i] = u; C[3 * i + 1] = -v; C[3 * i + 2] = -w;
    }
  }
  const ox = C[3 * origin], oy = C[3 * origin + 1], oz = C[3 * origin + 2];
  const Rt = R ? mat3Transpose(R) : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const Q = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = C[3 * i] - ox, y = C[3 * i + 1] - oy, z = C[3 * i + 2] - oz;
    Q[3 * i] = Rt[0] * x + Rt[1] * y + Rt[2] * z;
    Q[3 * i + 1] = Rt[3] * x + Rt[4] * y + Rt[5] * z;
    Q[3 * i + 2] = Rt[6] * x + Rt[7] * y + Rt[8] * z;
  }
  // Camera centre expressed in the Q frame (for gaze / convergence geometry).
  const cameraQ = [-(Rt[0] * ox + Rt[1] * oy + Rt[2] * oz), -(Rt[3] * ox + Rt[4] * oy + Rt[5] * oz), -(Rt[6] * ox + Rt[7] * oy + Rt[8] * oz)];
  const toQ = (x, y, z) => { x -= ox; y -= oy; z -= oz; return [Rt[0] * x + Rt[1] * y + Rt[2] * z, Rt[3] * x + Rt[4] * y + Rt[5] * z, Rt[6] * x + Rt[7] * y + Rt[8] * z]; };
  return { Q, depthPx, cameraQ, toQ };
}

export function meanW(landmarks, W, idx) {
  let s = 0, k = 0;
  for (const i of idx) { const w = landmarks[3 * i + 2]; if (Number.isFinite(w)) { s += w; k++; } }
  return k ? (s / k) * W : 0;
}

// ── Iris ruler (02 §2.4, 01b D2) — order-agnostic ───────────────────────────────────────────────
/**
 * Horizontal visible iris diameter per eye, in image px. The iris faces the camera (the user fixates it), so the
 * 2D diameter is used directly; the pair of opposite ring points more parallel to the eye line is "horizontal".
 * With focalPx, dH is corrected for the off-axis projection stretch of a camera-facing disc: an object
 * perpendicular to the viewing ray at off-axis angle θ images 1/cos θ larger along the radial image direction
 * (tangentially 1×), so dH ← dH / (1 + (1/cos θ − 1)·(ê·r̂)²). The raw value is kept as dHRaw.
 * @returns {{ R, L, swapped:boolean, meanPx:number, asym:number, ringAgreeMax:number, finite:boolean }}
 *   R/L: { centre:[u,v], dH, dHRaw, dV, ringAgree }
 */
export function irisMeasure(landmarks, W, H, focalPx = 0) {
  const P = i => [landmarks[3 * i] * W, landmarks[3 * i + 1] * H];
  const mid = (a, b) => { const p = P(a), q = P(b); return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; };
  const eyeR = mid(LM.eyeOuterR, LM.eyeInnerR), eyeL = mid(LM.eyeOuterL, LM.eyeInnerL);
  const cA = P(IRIS.R.centre), cB = P(IRIS.L.centre);
  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const swapped = dist(cA, eyeR) + dist(cB, eyeL) > dist(cA, eyeL) + dist(cB, eyeR);
  let ax = eyeL[0] - eyeR[0], ay = eyeL[1] - eyeR[1];
  const an = Math.hypot(ax, ay) || 1; ax /= an; ay /= an;
  const one = block => {
    const c = P(block.centre), r = block.ring.map(P);
    const p1 = [r[0], r[2]], p2 = [r[1], r[3]];
    const d1 = dist(p1[0], p1[1]), d2 = dist(p2[0], p2[1]);
    const c1 = Math.abs(((p1[1][0] - p1[0][0]) * ax + (p1[1][1] - p1[0][1]) * ay) / (d1 || 1));
    const c2 = Math.abs(((p2[1][0] - p2[0][0]) * ax + (p2[1][1] - p2[0][1]) * ay) / (d2 || 1));
    const hp = c1 >= c2 ? p1 : p2;
    const dHRaw = c1 >= c2 ? d1 : d2, dV = c1 >= c2 ? d2 : d1;
    let dH = dHRaw;
    if (focalPx > 0) {
      const rx = c[0] - W / 2, ry = c[1] - H / 2, rn = Math.hypot(rx, ry);
      if (rn > 0 && dHRaw > 0) {
        const ex = (hp[1][0] - hp[0][0]) / dHRaw, ey = (hp[1][1] - hp[0][1]) / dHRaw;
        const cr = (ex * rx + ey * ry) / rn;
        const secT = Math.sqrt(1 + (rn / focalPx) ** 2);
        dH = dHRaw / (1 + (secT - 1) * cr * cr);
      }
    }
    return { centre: c, dH, dHRaw, dV, ringAgree: Math.abs(dHRaw - dV) / (((dHRaw + dV) / 2) || 1) };
  };
  const A = one(IRIS.R), B = one(IRIS.L);
  const R = swapped ? B : A, L = swapped ? A : B;
  const meanPx = (R.dH + L.dH) / 2;
  const out = { R, L, swapped, meanPx, asym: Math.abs(R.dH - L.dH) / (meanPx || 1), ringAgreeMax: Math.max(R.ringAgree, L.ringAgree) };
  out.finite = [R.dH, L.dH, R.dV, L.dV, meanPx].every(Number.isFinite) && meanPx > 0;
  return out;
}

// ── Procrustes pose fallback (Horn's quaternion method, weighted) ───────────────────────────────
/**
 * Pose from landmarks alone (no transformation matrix, e.g. a photo path without matrices).
 * Fits canonical → observed on RIGID_SET. With opts.focalPx the observed points are perspective-reconstructed
 * first (camera frame), otherwise weak perspective.
 */
export function poseFromLandmarks(landmarks, W, H, opts = {}) {
  const { Q } = reconstructFace(landmarks, W, H, null, { ...opts, origin: LM.nasion });
  const idx = opts.indices || RIGID_SET;
  const n = idx.length;
  let pc = [0, 0, 0], cc = [0, 0, 0];
  for (const i of idx) {
    for (let k = 0; k < 3; k++) { pc[k] += Q[3 * i + k] / n; cc[k] += CANONICAL_468[3 * i + k] / n; }
  }
  const S = new Array(9).fill(0);
  let cn = 0;
  for (const i of idx) {
    const a = [CANONICAL_468[3 * i] - cc[0], CANONICAL_468[3 * i + 1] - cc[1], CANONICAL_468[3 * i + 2] - cc[2]];
    const b = [Q[3 * i] - pc[0], Q[3 * i + 1] - pc[1], Q[3 * i + 2] - pc[2]];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[3 * r + c] += a[r] * b[c];
    cn += a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
  }
  const [Sxx, Sxy, Sxz, Syx, Syy, Syz, Szx, Szy, Szz] = S;
  const N = [
    [Sxx + Syy + Szz, Syz - Szy, Szx - Sxz, Sxy - Syx],
    [Syz - Szy, Sxx - Syy - Szz, Sxy + Syx, Szx + Sxz],
    [Szx - Sxz, Sxy + Syx, -Sxx + Syy - Szz, Syz + Szy],
    [Sxy - Syx, Szx + Sxz, Syz + Szy, -Sxx - Syy + Szz],
  ];
  const { values, vectors } = jacobiEigenSym(N);
  let best = 0; for (let k = 1; k < 4; k++) if (values[k] > values[best]) best = k;
  const [q0, qx, qy, qz] = vectors.map(row => row[best]);
  const R = [
    q0 * q0 + qx * qx - qy * qy - qz * qz, 2 * (qx * qy - q0 * qz), 2 * (qx * qz + q0 * qy),
    2 * (qy * qx + q0 * qz), q0 * q0 - qx * qx + qy * qy - qz * qz, 2 * (qy * qz - q0 * qx),
    2 * (qz * qx - q0 * qy), 2 * (qz * qy + q0 * qx), q0 * q0 - qx * qx - qy * qy + qz * qz,
  ];
  let num = 0;
  for (const i of idx) {
    const a = [CANONICAL_468[3 * i] - cc[0], CANONICAL_468[3 * i + 1] - cc[1], CANONICAL_468[3 * i + 2] - cc[2]];
    const ra = mat3Apply(R, a[0], a[1], a[2]);
    num += ra[0] * (Q[3 * i] - pc[0]) + ra[1] * (Q[3 * i + 1] - pc[1]) + ra[2] * (Q[3 * i + 2] - pc[2]);
  }
  const e = eulerFromRotation(R);
  return { ...e, roll2D: roll2D(landmarks, W, H), scale: num / (cn || 1), t: null, R, source: 'procrustes' };
}

/** Cyclic Jacobi eigen-decomposition of a small symmetric matrix (array of rows). */
export function jacobiEigenSym(Ain, iters = 60) {
  const n = Ain.length;
  const A = Ain.map(r => r.slice());
  const V = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let it = 0; it < iters; it++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += A[p][q] * A[p][q];
    if (off < 1e-22) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(A[p][q]) < 1e-300) continue;
      const theta = (A[q][q] - A[p][p]) / (2 * A[p][q]);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) {
        const akp = A[k][p], akq = A[k][q];
        A[k][p] = c * akp - s * akq; A[k][q] = s * akp + c * akq;
      }
      for (let k = 0; k < n; k++) {
        const apk = A[p][k], aqk = A[q][k];
        A[p][k] = c * apk - s * aqk; A[q][k] = s * apk + c * aqk;
      }
      for (let k = 0; k < n; k++) {
        const vkp = V[k][p], vkq = V[k][q];
        V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq;
      }
    }
  }
  return { values: A.map((r, i) => r[i]), vectors: V };
}

/** Best available pose for a FaceFrame: the matrix (02 §3.3), else the Procrustes fallback. */
export function poseForFrame(frame, cal = CALIBRATION) {
  if (!frame || !frame.landmarks || !frame.image) return null;
  const { width: W, height: H } = frame.image;
  let pose = frame.matrix ? poseFromMatrix(frame.matrix, cal.signs) : null;
  if (!pose) {
    if (!isFiniteArray(frame.landmarks, N_LANDMARKS * 3)) return null;
    pose = poseFromLandmarks(frame.landmarks, W, H, { focalPx: focalLengthPx(W, H, cal.hfovLongDeg), kz: cal.perspective.kz });
  }
  if (isFiniteArray(frame.landmarks, N_LANDMARKS * 3)) pose.roll2D = roll2D(frame.landmarks, W, H);
  return pose;
}

/**
 * Runtime sign self-check (02 §2.4 item 2). sign(yaw) must equal sign(u(4) − mean u(234, 454)) (unmirrored),
 * and matrix roll must agree with roll2D. Returns +1 / −1 per axis, or 0 when the frame is inconclusive.
 */
export function selfCheckSigns(frame, pose) {
  const { width: W, height: H } = frame.image, L = frame.landmarks;
  const r2 = pose.roll2D ?? roll2D(L, W, H);
  // compare along the eye line (roll removed) so a tilted head cannot fake a yaw sign
  const c = Math.cos(r2 * DEG), s = Math.sin(r2 * DEG);
  const along = i => L[3 * i] * W * c - L[3 * i + 1] * H * s;
  const nose = along(LM.noseTip), sil = (along(234) + along(454)) / 2;
  const yaw = Math.abs(pose.yaw) >= 3 && Math.abs(nose - sil) > 2 ? Math.sign(nose - sil) * Math.sign(pose.yaw) : 0;
  const roll = Math.abs(pose.roll) >= 3 && Math.abs(r2) >= 3 ? Math.sign(r2) * Math.sign(pose.roll) : 0;
  return { yaw, roll };
}

// ── Photo-mode flip augmentation (02 §4.4) ─────────────────────────────────────────────────────
const swapLR = name => name.replace(/Left|Right|R$|L$/g, m => ({ Left: 'Right', Right: 'Left', R: 'L', L: 'R' }[m]));
/**
 * A FaceFrame detected on a horizontally flipped image → the equivalent unflipped FaceFrame.
 * orig[j] = mirrorX(flipped[MIRROR[j]]); the matrix becomes S·M·S; blendshape and patch names swap sides.
 * The operation is its own inverse.
 */
export function unflipFaceFrame(frame) {
  const src = frame.landmarks, n = Math.floor(src.length / 3);
  const out = new Float32Array(src.length);
  for (let j = 0; j < n; j++) {
    const i = MIRROR[j];
    out[3 * j] = 1 - src[3 * i]; out[3 * j + 1] = src[3 * i + 1]; out[3 * j + 2] = src[3 * i + 2];
  }
  let blendshapes = null;
  if (frame.blendshapes) { blendshapes = {}; for (const k of Object.keys(frame.blendshapes)) blendshapes[swapLR(k)] = frame.blendshapes[k]; }
  let pixels = frame.pixels ? { ...frame.pixels } : undefined;
  if (pixels && pixels.patches) { const p = {}; for (const k of Object.keys(pixels.patches)) p[swapLR(k)] = pixels.patches[k]; pixels.patches = p; }
  return { ...frame, landmarks: out, matrix: frame.matrix ? mirrorMatrix(frame.matrix) : null, blendshapes, pixels, flipped: !frame.flipped };
}

// ── Polyline / polygon utilities (frontal x–y plane) ────────────────────────────────────────────
/** Width of a closed polygon at height y: outermost right minus outermost left crossing; null if < 2 crossings. */
export function polygonWidthAt(px, py, y) {
  let lo = Infinity, hi = -Infinity, hits = 0;
  const n = px.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const y0 = py[i], y1 = py[j];
    if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
      const x = px[i] + ((y - y0) / (y1 - y0)) * (px[j] - px[i]);
      if (x < lo) lo = x; if (x > hi) hi = x; hits++;
    }
  }
  return hits >= 2 ? { width: hi - lo, left: lo, right: hi } : null;
}

/** Linear interpolation of a polyline y(x) (points sorted internally by x); null outside the x range. */
export function polylineYAtX(xs, ys, x) {
  const idx = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b]);
  for (let k = 0; k + 1 < idx.length; k++) {
    const a = idx[k], b = idx[k + 1];
    if (x >= xs[a] && x <= xs[b]) {
      const t = xs[b] === xs[a] ? 0 : (x - xs[a]) / (xs[b] - xs[a]);
      return ys[a] + t * (ys[b] - ys[a]);
    }
  }
  return null;
}

/** Point at arc length s along a polyline [[x,y],…] (clamped to the ends). */
export function pointAtArcLength(pts, s) {
  let acc = 0;
  for (let k = 0; k + 1 < pts.length; k++) {
    const seg = Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
    if (acc + seg >= s) {
      const t = seg ? (s - acc) / seg : 0;
      return [pts[k][0] + t * (pts[k + 1][0] - pts[k][0]), pts[k][1] + t * (pts[k + 1][1] - pts[k][1])];
    }
    acc += seg;
  }
  return pts[pts.length - 1].slice();
}

/** Interior angle (degrees) at vertex b of the triangle a-b-c in 2D. */
export function angleAt(a, b, c) {
  const v1x = a[0] - b[0], v1y = a[1] - b[1], v2x = c[0] - b[0], v2y = c[1] - b[1];
  const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  return d ? Math.acos(clamp((v1x * v2x + v1y * v2y) / d, -1, 1)) * RAD : null;
}
