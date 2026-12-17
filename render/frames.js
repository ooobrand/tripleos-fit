/**
 * render/frames.js — Triple O's FaceFit
 * Parametric eyewear in millimetres (pure geometry) + material rendering (ctx injected).
 *
 * Frame space (02 §5.2): origin at the bridge centre on the datum line (the horizontal line
 * through both lens box centres), +x toward the SUBJECT'S LEFT (image-right in an unmirrored
 * front view), +y up, +z toward the camera. Lens box centres sit at (±(A + DBL)/2, 0).
 * Lens-local outlines use +x = temporal (outward), −x = nasal, +y = up, counter-clockwise.
 *
 * Honesty rules baked in (tests enforce them):
 *  - every lens outline is normalised to its boxed size exactly: width A, depth B (ISO 8624);
 *  - lens box centres are exactly A + DBL apart (frame PD), inner lens edges exactly DBL apart;
 *  - the front is exactly FTW wide end-piece to end-piece (dims.totalWidth, else 2A + DBL + 2·endpiece);
 *  - temples are TL long (hinge → tip, along the temple).
 *
 * Geometry functions (lensOutline, buildFrameModel, measureLens, templeRibbon …) never touch
 * window/document/canvas. Drawing functions (drawFrameModel, drawThumbnail) receive a ctx.
 */
import {
  parseColor, rgba, mix, shade, mixWhite, overlayTint, clamp, smoothstep, hashString,
  materialPattern, shadowSprite, reflectionStrength, mirrorOf,
} from './effects.js';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/* ================================================================== families */

export const SHAPES = ['round', 'oval', 'panto', 'square', 'rectangle', 'cat-eye', 'aviator', 'wayfarer',
  'browline', 'geometric', 'butterfly', 'oversized', 'ooo-signature'];

const ALIAS = {
  cateye: 'cat-eye', cat_eye: 'cat-eye', 'cat eye': 'cat-eye', teardrop: 'aviator', pilot: 'aviator',
  trapezoid: 'wayfarer', clubmaster: 'browline', hexagon: 'geometric', octagon: 'geometric',
  signature: 'ooo-signature', ooo: 'ooo-signature', rect: 'rectangle', 'p3': 'panto',
};
export function normaliseShape(s) {
  const k = String(s || 'round').toLowerCase().trim();
  return SHAPES.includes(k) ? k : (ALIAS[k] || 'round');
}

/** Shape parameters per family. Catalog `geometry.lens` values override these. */
export const FAMILY_DEFAULTS = {
  round: { n: 2.0, aspect: 0.95, topFlat: 0, noseTaper: 0.03 },
  oval: { n: 2.2, aspect: 0.72, topFlat: 0.05, noseTaper: 0.05 },
  panto: { n: 2.0, aspect: 0.86, topFlat: 0.34, noseTaper: 0.06, taper: 0.07 },
  square: { n: 4.0, aspect: 0.88, topFlat: 0.1, noseTaper: 0.05 },
  rectangle: { n: 4.8, aspect: 0.58, topFlat: 0.1, noseTaper: 0.06 },
  'cat-eye': { n: 2.5, aspect: 0.68, topFlat: 0.1, upsweep: 0.85, noseTaper: 0.12, taper: 0.06 },
  aviator: { n: 2.15, aspect: 0.88, topFlat: 0.38, bottomDrop: 0.5, noseTaper: 0.2 },
  wayfarer: { n: 3.2, aspect: 0.74, topFlat: 0.3, upsweep: 0.3, noseTaper: 0.08, tiltDeg: 4, taper: 0.16 },
  browline: { n: 2.8, aspect: 0.72, topFlat: 0.5, upsweep: 0.15, noseTaper: 0.07, taper: 0.08 },
  geometric: { n: 2.0, aspect: 0.88, sides: 8, corner: 0.16, noseTaper: 0.02 },
  butterfly: { n: 2.4, aspect: 0.9, topFlat: 0.12, upsweep: 0.5, bottomDrop: 0.18, noseTaper: 0.14 },
  oversized: { n: 3.0, aspect: 0.9, topFlat: 0.15, upsweep: 0.2, noseTaper: 0.1 },
  'ooo-signature': { n: 2.0, aspect: 1.0, slit: 0.24 },
};
const LENS_BASE = { n: 2, aspect: 0.9, topFlat: 0, bottomDrop: 0, upsweep: 0, noseTaper: 0, tiltDeg: 0, sides: 0, taper: 0, corner: 0.16 };

/** Merged lens parameters for a catalog frame (family defaults ← catalog geometry.lens). */
export function lensParams(frame) {
  const fam = normaliseShape(frame && frame.shape);
  const g = (frame && frame.geometry && frame.geometry.lens) || {};
  const out = { ...LENS_BASE, ...FAMILY_DEFAULTS[fam] };
  for (const k of Object.keys(g)) if (typeof g[k] === 'number' && Number.isFinite(g[k])) out[k] = g[k];
  // a catalog `sides: 0` on a geometric frame means "use the family default polygon"
  if (fam === 'geometric' && !(out.sides >= 3)) out.sides = FAMILY_DEFAULTS.geometric.sides;
  return out;
}

/* ================================================================== lens outline */

const smooth01 = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

function superPoint(t, p) {
  const c = Math.cos(t), s = Math.sin(t);
  const top = s >= 0, temporal = c >= 0;
  let nq = top ? p.n * (1 + 1.4 * p.topFlat) : p.n;
  if (top && temporal) nq *= 1 + 0.6 * p.upsweep;
  if (!top && !temporal) nq = Math.max(1.6, nq * (1 - 0.25 * p.bottomDrop));
  nq = Math.min(6, Math.max(1.2, nq));             // cap: real lenses keep a corner radius (ED ≈ A + 0…9 mm)
  const e = 2 / nq;
  return [Math.sign(c) * Math.pow(Math.abs(c), e), Math.sign(s) * Math.pow(Math.abs(s), e)];
}

function polygonDense(p, perCorner = 18) {
  const k = clamp(Math.round(p.sides), 3, 16);
  const off = Math.PI / 2 - Math.PI / k;          // an edge centred at 12 o'clock (flat top)
  const V = [];
  for (let i = 0; i < k; i++) V.push([Math.cos(off + TAU * i / k), Math.sin(off + TAU * i / k)]);
  // normalise to the unit box first so fillets are proportional
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of V) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  for (const v of V) { v[0] = (2 * (v[0] - x0) / (x1 - x0)) - 1; v[1] = (2 * (v[1] - y0) / (y1 - y0)) - 1; }
  const f = clamp(p.corner, 0, 0.49);
  const out = [];
  for (let i = 0; i < k; i++) {
    const P = V[(i - 1 + k) % k], C = V[i], Q = V[(i + 1) % k];
    const a = [C[0] + (P[0] - C[0]) * f, C[1] + (P[1] - C[1]) * f];
    const b = [C[0] + (Q[0] - C[0]) * f, C[1] + (Q[1] - C[1]) * f];
    for (let j = 0; j <= perCorner; j++) {
      const t = j / perCorner, u = 1 - t;
      out.push([u * u * a[0] + 2 * u * t * C[0] + t * t * b[0], u * u * a[1] + 2 * u * t * C[1] + t * t * b[1]]);
    }
  }
  // rotate so we start at the temporal extreme (max x, near y = 0), keeping CCW order
  let best = 0, bs = -Infinity;
  for (let i = 0; i < out.length; i++) { const s = out[i][0] - Math.abs(out[i][1]) * 0.25; if (s > bs) { bs = s; best = i; } }
  return out.slice(best).concat(out.slice(0, best));
}

function modifyPoint(u, w, p, aspect) {
  let X = u, Y = w;
  if (p.taper) X *= 1 - p.taper * (1 - w) / 2;                                  // trapezoid: bottom narrower
  if (p.noseTaper && X < 0 && w < 0) X *= 1 - p.noseTaper * Math.pow(-w, 1.3);   // nasal lower cut
  if (p.bottomDrop && w < 0) Y *= 1 + p.bottomDrop * (0.55 * (1 - u) / 2 - 0.22 * (1 + u) / 2); // teardrop
  Y *= aspect;
  if (p.upsweep) {                                                               // cat-eye / butterfly wing
    const s = smooth01((u + 0.15) / 1.15), s2 = s * s;                           // lift concentrated in the outer third
    Y += p.upsweep * aspect * (0.12 * s + 0.26 * s2) * (0.6 + 0.4 * w);
    if (w > 0) X += p.upsweep * 0.09 * s2 * w;
  }
  if (p.tiltDeg) Y += Math.tan(p.tiltDeg * DEG) * X * (1 + w) / 2 * 0.9;          // top line rises toward temple
  return [X, Y];
}

/** Resample a closed polyline (array of [x, y]) at equal arc length → Float32Array(2·samples). */
function resampleClosed(P, samples) {
  const n = P.length;
  const cum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % n];
    cum[i + 1] = cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const L = cum[n];
  const out = new Float32Array(samples * 2);
  let j = 0;
  for (let s = 0; s < samples; s++) {
    const target = (s / samples) * L;
    while (j < n - 1 && cum[j + 1] < target) j++;
    const seg = cum[j + 1] - cum[j] || 1;
    const t = (target - cum[j]) / seg;
    const a = P[j], b = P[(j + 1) % n];
    out[2 * s] = a[0] + (b[0] - a[0]) * t;
    out[2 * s + 1] = a[1] + (b[1] - a[1]) * t;
  }
  return out;
}

/**
 * Lens outline in lens-local mm: centred on the lens box centre, +x temporal, +y up,
 * counter-clockwise, starting at the temporal extreme. Boxed width is exactly A, depth exactly B.
 * @param {object} params  { n, aspect, topFlat, bottomDrop, upsweep, noseTaper, tiltDeg, sides, taper, corner }
 * @returns {Float32Array} [x0, y0, x1, y1, …] (samples points)
 */
export function lensOutline(params, A, B, samples = 96) {
  const p = { ...LENS_BASE, ...(params || {}) };
  A = num(A, 50); B = num(B, A * p.aspect);
  const aspect = B / A;
  const raw = [];
  if (p.sides >= 3) {
    for (const [u, w] of polygonDense(p)) raw.push(modifyPoint(u, w, p, aspect));
  } else {
    const N = 720;
    for (let i = 0; i < N; i++) {
      const [u, w] = superPoint((i / N) * TAU, p);
      raw.push(modifyPoint(u, w, p, aspect));
    }
  }
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of raw) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const sx = A / (x1 - x0), sy = B / (y1 - y0), mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  for (const q of raw) { q[0] = (q[0] - mx) * sx; q[1] = (q[1] - my) * sy; }
  const out = resampleClosed(raw, Math.max(8, samples | 0));
  // resampling can shave the extremes by a few µm — re-box exactly
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (let i = 0; i < out.length; i += 2) {
    a0 = Math.min(a0, out[i]); a1 = Math.max(a1, out[i]); b0 = Math.min(b0, out[i + 1]); b1 = Math.max(b1, out[i + 1]);
  }
  const kx = A / (a1 - a0), ky = B / (b1 - b0), cx = (a0 + a1) / 2, cy = (b0 + b1) / 2;
  for (let i = 0; i < out.length; i += 2) { out[i] = (out[i] - cx) * kx; out[i + 1] = (out[i + 1] - cy) * ky; }
  return out;
}

/** Objective measurements of an outline (lens-local): boxed size, ED, area, perimeter, shape cues. */
export function measureLens(pts) {
  const n = pts.length >> 1;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, area = 0, per = 0;
  for (let i = 0; i < n; i++) {
    const x = pts[2 * i], y = pts[2 * i + 1];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    const j = (i + 1) % n, xj = pts[2 * j], yj = pts[2 * j + 1];
    area += x * yj - xj * y; per += Math.hypot(xj - x, yj - y);
  }
  area /= 2;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  let rmax = 0, lowX = 0, lowY = Infinity, hiX = 0, hiY = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = pts[2 * i], y = pts[2 * i + 1];
    rmax = Math.max(rmax, Math.hypot(x - cx, y - cy));
    if (y < lowY) { lowY = y; lowX = x; }
    if (y > hiY) { hiY = y; hiX = x; }
  }
  const A = x1 - x0, B = y1 - y0;
  const topAt = (xq) => { let best = -Infinity; for (let i = 0; i < n; i++) if (Math.abs(pts[2 * i] - xq) < A * 0.04) best = Math.max(best, pts[2 * i + 1]); return best; };
  const widthAt = (yq) => { const xs = contourXsAtY(pts, yq); return xs.length >= 2 ? Math.max(...xs) - Math.min(...xs) : 0; };
  return {
    A, B, ED: 2 * rmax, area, perimeter: per, depthRatio: B / A,
    /** 1 = ellipse-like corners, 0 = box corners (area-based, orientation free) */
    cornerRoundness: clamp((1 - area / (A * B)) / (1 - Math.PI / 4), 0, 1),
    /** rise of the top edge from the nasal to the temporal quarter, mm (cat-eye > 0) */
    upsweepMm: topAt(cx + A * 0.3) - topAt(cx - A * 0.3),
    /** x of the lowest point relative to the box centre, mm (nasal < 0: aviator teardrop) */
    lowPointX: lowX - cx, highPointX: hiX - cx,
    topWidth: widthAt(cy + B * 0.3), bottomWidth: widthAt(cy - B * 0.3),
    area: Math.abs(area),
  };
}

/* ================================================================== polygon helpers */

function signedArea(pts, off = 0, n = pts.length >> 1) {
  let a = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += pts[2 * (off + i)] * pts[2 * (off + j) + 1] - pts[2 * (off + j)] * pts[2 * (off + i) + 1];
  }
  return a / 2;
}
function reversePoly(pts) {
  const n = pts.length >> 1, out = new Float32Array(pts.length);
  for (let i = 0; i < n; i++) { out[2 * i] = pts[2 * (n - 1 - i)]; out[2 * i + 1] = pts[2 * (n - 1 - i) + 1]; }
  return out;
}
function ensureCCW(pts) { return signedArea(pts) < 0 ? reversePoly(pts) : pts; }
function pointInPoly(x, y, pts) {
  const n = pts.length >> 1;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[2 * i], yi = pts[2 * i + 1], xj = pts[2 * j], yj = pts[2 * j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** All x where a closed contour crosses the horizontal line y. */
function contourXsAtY(pts, y) {
  const n = pts.length >> 1, xs = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, y0 = pts[2 * i + 1], y1 = pts[2 * j + 1];
    if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
      const t = (y - y0) / (y1 - y0);
      xs.push(pts[2 * i] + (pts[2 * j] - pts[2 * i]) * t);
    }
  }
  return xs;
}
/** Outward unit normals of a CCW closed polyline (central differences). */
function normalsCCW(pts) {
  const n = pts.length >> 1, N = new Float32Array(pts.length);
  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n, b = (i + 1) % n;
    const dx = pts[2 * b] - pts[2 * a], dy = pts[2 * b + 1] - pts[2 * a + 1];
    const L = Math.hypot(dx, dy) || 1;
    N[2 * i] = dy / L; N[2 * i + 1] = -dx / L;
  }
  return N;
}
/** Offset a CCW contour outward by d(nx, ny, x, y) mm per point. */
function offsetContour(pts, dfn) {
  const N = normalsCCW(pts), n = pts.length >> 1, out = new Float32Array(pts.length);
  for (let i = 0; i < n; i++) {
    const nx = N[2 * i], ny = N[2 * i + 1], x = pts[2 * i], y = pts[2 * i + 1];
    const d = dfn(nx, ny, x, y);
    out[2 * i] = x + nx * d; out[2 * i + 1] = y + ny * d;
  }
  return out;
}
/** Longest contiguous run of a closed contour where keep(x, y) ≥ 0, with interpolated ends. */
function runWhere(pts, keep) {
  const n = pts.length >> 1;
  const v = new Float64Array(n);
  let start = -1;
  for (let i = 0; i < n; i++) { v[i] = keep(pts[2 * i], pts[2 * i + 1]); if (v[i] < 0 && start < 0) start = i; }
  if (start < 0) return Float32Array.from(pts); // everything kept
  const runs = [];
  let cur = null;
  for (let k = 1; k <= n; k++) {
    const i = (start + k) % n, h = (start + k - 1) % n;
    if (v[i] >= 0) {
      if (!cur) {
        const t = v[h] / (v[h] - v[i]);
        cur = [pts[2 * h] + (pts[2 * i] - pts[2 * h]) * t, pts[2 * h + 1] + (pts[2 * i + 1] - pts[2 * h + 1]) * t];
      }
      cur.push(pts[2 * i], pts[2 * i + 1]);
    } else if (cur) {
      const t = v[h] / (v[h] - v[i]);
      cur.push(pts[2 * h] + (pts[2 * i] - pts[2 * h]) * t, pts[2 * h + 1] + (pts[2 * i + 1] - pts[2 * h + 1]) * t);
      runs.push(cur); cur = null;
    }
  }
  if (cur) runs.push(cur);
  runs.sort((a, b) => b.length - a.length);
  return Float32Array.from(runs[0] || []);
}
/** Closed band polygon between an outer run and an inner run (both CCW-ordered). */
function bandPolygon(outerRun, innerRun) {
  const out = new Float32Array(outerRun.length + innerRun.length);
  out.set(outerRun, 0);
  const m = innerRun.length >> 1;
  for (let i = 0; i < m; i++) { out[outerRun.length + 2 * i] = innerRun[2 * (m - 1 - i)]; out[outerRun.length + 2 * i + 1] = innerRun[2 * (m - 1 - i) + 1]; }
  return ensureCCW(out);
}
function ellipsePoly(cx, cy, rx, ry, rot = 0, n = 20) {
  const pts = new Float32Array(2 * n), c = Math.cos(rot), s = Math.sin(rot);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, x = rx * Math.cos(a), y = ry * Math.sin(a);
    pts[2 * i] = cx + x * c - y * s; pts[2 * i + 1] = cy + x * s + y * c;
  }
  return pts;
}
/** Local lens → frame coordinates. side 'L' = subject left (+x), 'R' = subject right (mirrored, re-ordered CCW). */
function placeLens(local, side, cx) {
  const n = local.length >> 1, out = new Float32Array(local.length);
  if (side === 'L') { for (let i = 0; i < n; i++) { out[2 * i] = cx + local[2 * i]; out[2 * i + 1] = local[2 * i + 1]; } return out; }
  for (let i = 0; i < n; i++) { const k = n - 1 - i; out[2 * i] = -cx - local[2 * k]; out[2 * i + 1] = local[2 * k + 1]; }
  return out;
}
function mirrorX(pts, reorder = true) {
  const n = pts.length >> 1, out = new Float32Array(pts.length);
  for (let i = 0; i < n; i++) { const k = reorder ? n - 1 - i : i; out[2 * i] = -pts[2 * k]; out[2 * i + 1] = pts[2 * k + 1]; }
  return out;
}
function polyline(fn, n) { const out = new Float32Array(2 * (n + 1)); for (let i = 0; i <= n; i++) { const [x, y] = fn(i / n); out[2 * i] = x; out[2 * i + 1] = y; } return out; }

/* ================================================================== dims */

export const PLACEMENT_DEFAULTS = { endpieceMm: 4.5 };

/** Resolve boxing dimensions (mm) with the 01b D15 conventions. */
export function frameDims(frame) {
  const d = (frame && frame.dims) || {};
  const fit = (frame && frame.fit) || {};
  const lp = lensParams(frame || {});
  const A = num(d.lensWidth, 50);
  const B = num(d.lensHeight, A * lp.aspect);
  const DBL = num(d.bridge, 19);
  const TL = num(d.templeLength, 145);
  const warnings = [];
  // 01b D15 fields may live in dims, in frame.fit (engine/catalog.js) or at the top level
  const pick = (k) => num(d[k], num(fit[k], num(frame && frame[k], NaN)));
  let e = pick('endpieceWidth');
  let FTW = num(d.totalWidth, NaN);
  if (!Number.isFinite(FTW)) {
    if (!Number.isFinite(e)) e = PLACEMENT_DEFAULTS.endpieceMm;
    FTW = 2 * A + DBL + 2 * e;
  } else {
    const e2 = (FTW - 2 * A - DBL) / 2;
    if (Number.isFinite(e) && Math.abs(e - e2) > 0.25) warnings.push(`endpieceWidth ${e} disagrees with totalWidth (implies ${e2.toFixed(2)}); totalWidth wins`);
    e = e2;
  }
  if (e < 0.8) { warnings.push(`endpiece ${e.toFixed(2)} mm is implausible; clamped to 0.8`); e = 0.8; FTW = 2 * A + DBL + 2 * e; }
  return {
    A, B, DBL, TL, FTW, endpiece: e, framePd: A + DBL,
    wrapDeg: clamp(num(d.wrapDeg, 0), 0, 25), pantoDeg: clamp(num(d.pantoscopicDeg, 8), -5, 20),
    rimThickness: num(d.rimThickness, NaN), rimTop: pick('rimTop'), rimBottom: pick('rimBottom'),
    frameHeight: num(d.frameHeight, NaN),
    warnings,
  };
}

/* ================================================================== model */

const geomCache = new Map();
const modelCache = new Map();

function signature(frame) {
  const fit = frame.fit || {};
  return JSON.stringify([frame.id, frame.shape, frame.material, frame.rim, frame.nosePads, frame.weightClass,
    frame.dims, frame.geometry && frame.geometry.lens, frame.geometry && frame.geometry.bridgeStyle,
    frame.geometry && frame.geometry.browBar, frame.rimTop, frame.rimBottom, frame.endpieceWidth, frame.templeMaterial,
    fit.endpieceWidth, fit.rimTop, fit.rimBottom]);
}

/** Resolve a colourway (object, id or index) with safe defaults. */
export function resolveColorway(frame, colorway) {
  const list = (frame && frame.colorways) || [];
  let cw = null;
  if (colorway && typeof colorway === 'object') cw = colorway;
  else if (typeof colorway === 'string') cw = list.find((c) => c.id === colorway) || null;
  else if (typeof colorway === 'number') cw = list[colorway] || null;
  if (!cw) cw = list[0] || { id: 'default' };
  const f = cw.frame || {};
  const metalFrame = frame.material === 'metal' || frame.material === 'titanium';
  const pattern = f.pattern || (metalFrame ? 'metal' : 'solid');
  const base = f.base || (pattern === 'metal' ? '#C9A96E' : '#0E0D0C');
  const L = cw.lens || {};
  const clear = !!L.clear || (L.tint == null && frame.type === 'optical');
  return {
    id: cw.id || 'default', name: cw.name || null,
    frame: {
      pattern, base, accent: f.accent || null, finish: f.finish || (pattern === 'metal' ? 'polished' : 'gloss'),
      opacity: clamp(num(f.opacity, pattern === 'crystal' ? 0.42 : 1), 0.05, 1),
      metal: f.metal || (pattern === 'metal' || metalFrame ? base
        : (f.accent && (frame.material === 'mixed' || ['ooo-signature', 'browline'].includes(normaliseShape(frame.shape))) ? f.accent : '#C8CBD0')),
    },
    lens: {
      tint: clear ? (L.tint || '#EEF2F2') : (L.tint || '#2B2B2F'),
      opacityTop: clamp(num(L.opacityTop, clear ? 0.05 : 0.8), 0, 1),
      opacityBottom: clamp(num(L.opacityBottom, clear ? 0.05 : num(L.opacityTop, 0.8)), 0, 1),
      mirror: L.mirror || null, polarized: !!L.polarized, clear,
    },
  };
}

/**
 * Build (cached) the frame geometry in mm for a catalog frame + colourway.
 * @returns {FrameModel}
 *  { id, colorwayId, shape, material, rim, dims, geom, cw, buf3, parts, hingeL, hingeR, … }
 */
export function buildFrameModel(frame, colorway) {
  if (!frame) throw new Error('buildFrameModel: frame required');
  const sig = signature(frame);
  let geom = geomCache.get(sig);
  if (!geom) { geom = buildGeometry(frame); geom.key = hashString(sig).toString(36); geomCache.set(sig, geom); }
  const cw = resolveColorway(frame, colorway);
  const mkey = `${sig}|${JSON.stringify(cw)}`;
  let model = modelCache.get(mkey);
  if (model) return model;
  model = {
    id: frame.id, colorwayId: cw.id, frame, shape: geom.shape, material: geom.material, rim: geom.rim,
    type: frame.type || 'optical', dims: geom.dims, geom, cw,
    seed: hashString(`${frame.id}|${cw.id}`) % 997,
    buf3: geom.buf3, parts: geom.parts, hinge: geom.hinge, bounds: geom.bounds,
  };
  modelCache.set(mkey, model);
  if (modelCache.size > 400) modelCache.delete(modelCache.keys().next().value);
  return model;
}

function buildGeometry(frame) {
  const shape = normaliseShape(frame.shape);
  const lp = lensParams(frame);
  const dims = frameDims(frame);
  const { A, B, DBL, FTW, TL, endpiece } = dims;
  const material = ['acetate', 'metal', 'titanium', 'tr90', 'mixed'].includes(frame.material) ? frame.material : 'acetate';
  const bridgeStyle = (frame.geometry && frame.geometry.bridgeStyle) || (material === 'metal' || material === 'titanium' ? (shape === 'aviator' ? 'double' : 'saddle') : 'keyhole');
  const browBar = !!(frame.geometry && frame.geometry.browBar) || shape === 'browline';
  let rim = ['full', 'semi', 'rimless'].includes(frame.rim) ? frame.rim : 'full';
  const weight = frame.weightClass || 'medium';
  const plastic = material === 'acetate' || material === 'tr90';
  const metalFront = material === 'metal' || material === 'titanium';
  const cx = (A + DBL) / 2;
  const samples = 128;

  const localLens = lensOutline(lp, A, B, samples);
  const lensL = placeLens(localLens, 'L', cx), lensR = placeLens(localLens, 'R', cx);

  // --- rim bands (mm, in front view) -------------------------------------------------
  const wByClass = { thin: 3.3, medium: 4.3, bold: 5.6 }[weight] || 4.3;
  let side = plastic ? clamp(num(dims.rimThickness, wByClass), 1.6, 9) : clamp(num(dims.rimThickness, material === 'titanium' ? 1.05 : 1.3), 0.7, 2.4);
  if (material === 'mixed') side = clamp(num(dims.rimThickness, 1.2), 0.7, 2.4);
  let top = num(dims.rimTop, plastic ? side * 1.08 : side);
  let bottom = num(dims.rimBottom, plastic ? side * 0.9 : side);
  if (!plastic) { top = clamp(top, 0.7, browBar ? 9 : 2.6); bottom = clamp(bottom, 0.5, 2.6); }
  const sideT = Math.min(side, Math.max(0.6, endpiece - 0.35));   // temporal band never exceeds FTW
  const sideN = shape === 'ooo-signature' && plastic ? Math.min(side, 2.6) : side; // slim nasal band leaves room for the O2 bridge
  const wing = plastic ? lp.upsweep * (weight === 'bold' ? 3.4 : 2.4) : 0;
  const depth = plastic ? clamp(side * 1.05, 3.8, 7.5) : 1.4;
  const groove = plastic ? 0.4 : 0.25;

  // upswept lenses (cat-eye, wayfarer): thicken the nasal top so the front's brow line stays straight
  const upRise = plastic ? Math.max(0, measureLens(localLens).upsweepMm) : 0;
  const band = (nx, ny, x = 0) => {
    const s = nx > 0 ? side + (sideT - side) * nx * nx : side + (sideN - side) * nx * nx;
    let d = s + (top - s) * Math.pow(Math.max(0, ny), 2) + (bottom - s) * Math.pow(Math.max(0, -ny), 2);
    if (wing) d += wing * Math.pow(Math.max(0, nx * 0.72 + ny * 0.69), 6);
    if (upRise > 0.5 && ny > 0) d += 0.55 * upRise * smoothstep(0.3 * A, -0.45 * A, x) * ny;
    return d;
  };

  const outer = [], holes = [], wires = [], pads = [], rivets = [], streaks = [], warnings = dims.warnings.slice();
  const addOuter = (name, pts) => outer.push({ name, pts: ensureCCW(pts) });
  const addWire = (name, pts, width, closed = false, kind = 'metal', under = false) => wires.push({ name, pts, width, closed, kind, under });

  // hinge height
  let yH = plastic ? B * 0.2 + lp.upsweep * B * 0.12 : B * 0.25;
  if (shape === 'aviator' || bridgeStyle === 'double') yH = B * 0.34;
  if (browBar) yH = B * 0.3;
  if (rim === 'rimless') yH = B * 0.16;
  if (shape === 'ooo-signature') yH = 0;
  yH = clamp(yH, -B * 0.3, B * 0.45);

  // metal eyewire: centreline placed so its outer edge sits rimTop beyond the lens box (01b D15)
  const eyewireLocal = (w) => offsetContour(localLens, () => (metalFront && Number.isFinite(dims.rimTop) ? Math.max(0.3 * w, Math.min(dims.rimTop, 3) - w / 2) : 0.3 * w));
  const tabBoth = (x0, x1, yc, h0, h1, r) => {
    // trapezoid tab with rounded outer corners (x0 inside the rim → x1 = FTW/2)
    const pts = [];
    const seg = 5;
    pts.push(x0, yc - h0 / 2);
    for (let i = 0; i <= seg; i++) { const a = -Math.PI / 2 + (i / seg) * Math.PI / 2; pts.push(x1 - r + r * Math.cos(a), yc - h1 / 2 + r + r * Math.sin(a)); }
    for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI / 2; pts.push(x1 - r + r * Math.cos(a), yc + h1 / 2 - r + r * Math.sin(a)); }
    pts.push(x0, yc + h0 / 2);
    const L = ensureCCW(Float32Array.from(pts));
    return [L, ensureCCW(mirrorX(L))];
  };

  // ----------------------------------------------------------------- per construction
  const outerLocal = offsetContour(localLens, band);
  const holeLocal = offsetContour(localLens, () => -groove);
  const rimOuterL = placeLens(outerLocal, 'L', cx), rimOuterR = placeLens(outerLocal, 'R', cx);

  if (shape === 'ooo-signature') {
    // The mark, worn. O1 / O3 = the lenses: rims cut by a flat horizontal slit at 3 & 9 o'clock (the
    // pupil line); O2 = the bridge: a small O cut by a vertical slit (the facial midline).
    // A fine metal chassis (eyewires + an eye-line bar from hinge to hinge) carries the lenses and
    // shows through the slits. Acetate models get acetate arcs; titanium models are all-metal.
    const slit = clamp(num(lp.slit, 0.24), 0.1, 0.4);
    // logo: slit 24 on an outer Ø100 → half-slit 12 = slit · R_out (R_out = 50)
    const R_out = B / 2 + top;
    const hs = slit * R_out;
    const ew = plastic ? 0.9 : clamp(side * 0.7, 0.9, 1.6);
    const ewOff = plastic ? ew * 0.3 : Math.max(ew * 0.3, top - ew / 2);
    const ewL = placeLens(offsetContour(localLens, () => ewOff), 'L', cx);
    if (plastic) {
      for (const sideName of ['L', 'R']) {
        const outerS = placeLens(outerLocal, sideName, cx), holeS = placeLens(holeLocal, sideName, cx);
        addOuter(`arcTop${sideName}`, bandPolygon(runWhere(outerS, (x, y) => y - hs), runWhere(holeS, (x, y) => y - hs)));
        streaks.push(runWhere(offsetContour(outerS, () => -0.42 * top), (x, y) => y - hs - 1.2));
        addOuter(`arcBot${sideName}`, bandPolygon(runWhere(outerS, (x, y) => -hs - y), runWhere(holeS, (x, y) => -hs - y)));
      }
      addWire('eyewireL', ewL, ew, true, 'metal', true);
      addWire('eyewireR', mirrorX(ewL), ew, true, 'metal', true);
    } else {
      const hsm = slit * (B / 2 + ewOff + ew / 2);
      for (const [nm, P0] of [['L', ewL], ['R', mirrorX(ewL)]]) {
        addWire(`arcTop${nm}`, runWhere(P0, (x, y) => y - hsm), ew);
        addWire(`arcBot${nm}`, runWhere(P0, (x, y) => -hsm - y), ew);
      }
    }
    // eye-line bar through the slits (behind the acetate), hinge to hinge
    const bar = plastic ? 1.3 : Math.max(1.2, ew);
    const xin = Math.min(...contourXsAtY(lensL, 0));
    const xT = Math.max(...contourXsAtY(lensL, 0));
    addWire('bridgeLine', Float32Array.from([-xin - 0.5, 0, xin + 0.5, 0]), bar, false, 'metal', true);
    addWire('endL', Float32Array.from([xT - 1.0, 0, FTW / 2 - 1.1, 0]), bar + 0.4, false, 'metal', true);
    addWire('endR', Float32Array.from([-xT + 1.0, 0, -FTW / 2 + 1.1, 0]), bar + 0.4, false, 'metal', true);
    // O2 bridge ornament: a small O with a vertical slit, centred on the bar
    // (metal on every model: it must read at 10 mm, and it is the part that rests on the nose crest)
    const rr = clamp(DBL / 2 - (plastic ? sideN : ew) - 1.0 - bar / 2, 3, 8.5);
    const vs = slit * (rr + bar / 2);
    const ring = ellipsePoly(0, 0, rr, rr, 0, 72);
    addWire('o2Right', runWhere(ring, (x) => x - vs), bar);
    addWire('o2Left', runWhere(ring, (x) => -vs - x), bar);
    // nose support as catalogued: pads only when the catalog says so (integrated = the O2 rests on the nose)
    if (frame.nosePads === 'adjustable' || frame.nosePads === 'low-bridge' || !plastic) pads.push(...nosePads(lensL, lensR, DBL, B, 'adjustable', wires));
  } else if (browBar && !metalFront) {
    // Browline: acetate brow bars over a fine metal chassis, adjustable pads, metal bridge
    const bw = clamp(num(dims.rimTop, weight === 'bold' ? 7.2 : 6.2), 3, 10);
    const browLocal = offsetContour(localLens, (nx, ny) => 0.9 + (bw - 0.9) * Math.pow(Math.max(0, ny), 1.2) + (nx > 0 ? (sideT - 0.9) * nx * nx * 0.6 : 0.4));
    const innerLocal = offsetContour(localLens, () => -0.9);
    const cut = (x, y) => y - (-B * 0.02 + (B * 0.26) * (0.5 - x / A)); // lower at the temple, higher at the nose
    const oRun = runWhere(browLocal, cut), iRun = runWhere(innerLocal, cut);
    const browL = placeLens(bandPolygon(oRun, iRun), 'L', cx);
    addOuter('browL', browL); addOuter('browR', ensureCCW(mirrorX(browL)));
    const stL = placeLens(runWhere(offsetContour(browLocal, (nx, ny) => -0.42 * (0.9 + (bw - 0.9) * Math.max(0, ny))), (x, y) => cut(x, y) - 1.5), 'L', cx);
    streaks.push(stL, mirrorX(stL));
    const ew = clamp(num(dims.rimBottom, 1.1), 0.8, 1.8);   // fine chassis under the brow bar
    addWire('eyewireL', placeLens(eyewireLocal(ew), 'L', cx), ew, true, 'metal', true);
    addWire('eyewireR', placeLens(eyewireLocal(ew), 'R', cx), ew, true, 'metal', true);
    // endpiece tab continues the brow bar to the hinge
    const xT = cx + A / 2 - 1.5;
    const [tL, tR] = tabBoth(xT, FTW / 2, yH, 8.5, 6.2, 1.8);
    addOuter('endL', tL); addOuter('endR', tR);
    // metal bridge arch
    const yb = B * 0.3;
    const xs = contourXsAtY(placeLens(eyewireLocal(ew), 'L', cx), yb);
    const xa = xs.length ? Math.min(...xs) : DBL / 2;
    addWire('bridge', polyline((t) => { const x = -xa + 2 * xa * t; return [x, yb + (B * 0.12) * Math.sin(Math.PI * t)]; }, 16), 1.5);
    pads.push(...nosePads(lensL, lensR, DBL, B, 'adjustable', wires));
    for (const sgn of [1, -1]) {
      rivets.push({ x: sgn * (cx + A * 0.36), y: B / 2 + bw * 0.45, r: 0.6 }, { x: sgn * (cx + A * 0.22), y: B / 2 + bw * 0.5, r: 0.6 });
      rivets.push({ x: sgn * (cx - A * 0.32), y: B / 2 + bw * 0.42, r: 0.55 });
    }
  } else if (rim === 'rimless') {
    const yb = B * 0.22;
    const xN = Math.min(...contourXsAtY(lensL, yb)), xT = Math.max(...contourXsAtY(lensL, yH));
    addWire('bridge', polyline((t) => { const x = -xN - 0.6 + 2 * (xN + 0.6) * t; return [x, yb + 2.2 * Math.sin(Math.PI * t)]; }, 16), 1.3);
    for (const sgn of [1, -1]) {
      addWire(sgn > 0 ? 'mountNL' : 'mountNR', Float32Array.from([sgn * (xN - 0.8), yb, sgn * (xN + 2.2), yb]), 1.8);
      addWire(sgn > 0 ? 'endL' : 'endR', Float32Array.from([sgn * (xT - 2.2), yH, sgn * (FTW / 2 - 1.0), yH]), 1.6);
    }
    pads.push(...nosePads(lensL, lensR, DBL, B, 'adjustable', wires));
  } else if (rim === 'semi') {
    const tb = plastic ? clamp(top, 2.5, 7) : clamp(top, 1.2, 3);
    const upper = offsetContour(localLens, (nx, ny) => (plastic ? 0.8 : 0.6) + (tb - 0.8) * Math.pow(Math.max(0, ny), 1.1));
    const inner = offsetContour(localLens, () => -0.5);
    const cut = (x, y) => y - (-B * 0.05 + B * 0.1 * (0.5 - x / A));
    const barL = placeLens(bandPolygon(runWhere(upper, cut), runWhere(inner, cut)), 'L', cx);
    if (plastic) { addOuter('browL', barL); addOuter('browR', ensureCCW(mirrorX(barL))); }
    else { addOuter('browL', barL); addOuter('browR', ensureCCW(mirrorX(barL))); }
    // nylon cord along the lower lens edge
    const cordL = placeLens(runWhere(offsetContour(localLens, () => 0.15), (x, y) => -(y - (-B * 0.05 + B * 0.1 * (0.5 - x / A))) + 1.5), 'L', cx);
    addWire('cordL', cordL, 0.45, false, 'nylon'); addWire('cordR', mirrorX(cordL, false), 0.45, false, 'nylon');
    const xT = cx + A / 2 - 1.2;
    const [tL, tR] = tabBoth(xT, FTW / 2, yH, plastic ? 7.5 : 3.6, plastic ? 5.6 : 2.6, plastic ? 1.6 : 1.0);
    addOuter('endL', tL); addOuter('endR', tR);
    const yb = B * 0.3, xa = Math.min(...contourXsAtY(lensL, yb));
    addWire('bridge', polyline((t) => { const x = -xa + 2 * xa * t; return [x, yb + B * 0.1 * Math.sin(Math.PI * t)]; }, 16), plastic ? 2.2 : 1.4);
    pads.push(...nosePads(lensL, lensR, DBL, B, 'adjustable', wires));
  } else if (metalFront) {
    const ew = side;
    if (browBar && bridgeStyle !== 'double') {   // metal brow bar across the top (catalog browBar on metal fronts)
      const ewTmp = placeLens(eyewireLocal(ew), 'L', cx);
      const yt = B / 2 - 1.0, xt = Math.max(...contourXsAtY(ewTmp, yt));
      addWire('browBar', polyline((t) => { const x = -xt + 2 * xt * t; return [x, yt + 1.2 - 0.6 * Math.sin(Math.PI * t)]; }, 24), 1.4);
    }
    const ewL = placeLens(eyewireLocal(ew), 'L', cx), ewR = placeLens(eyewireLocal(ew), 'R', cx);
    addWire('eyewireL', ewL, ew, true); addWire('eyewireR', ewR, ew, true);
    metalBridge(bridgeStyle, ewL, A, B, DBL, cx, addWire);
    const xT = Math.max(...contourXsAtY(ewL, yH));
    addWire('endL', Float32Array.from([xT - 0.3, yH, FTW / 2 - 1.1, yH]), 1.9);
    addWire('endR', Float32Array.from([-xT + 0.3, yH, -FTW / 2 + 1.1, yH]), 1.9);
    pads.push(...nosePads(lensL, lensR, DBL, B, frame.nosePads === 'integrated' ? 'adjustable' : (frame.nosePads || 'adjustable'), wires));
  } else {
    // acetate / tr90 full rim: rings + integrated bridge + endpiece tabs
    addOuter('rimL', rimOuterL); addOuter('rimR', rimOuterR);
    holes.push({ name: 'holeL', pts: ensureCCW(placeLens(holeLocal, 'L', cx)) }, { name: 'holeR', pts: ensureCCW(placeLens(holeLocal, 'R', cx)) });
    const br = acetateBridge(bridgeStyle, rimOuterL, A, B, DBL, side, top, weight, frame.nosePads);
    for (const b of br.outer) addOuter(b.name, b.pts);
    for (const w of br.wires) addWire(w.name, w.pts, w.width);
    // endpiece tab
    const xs = contourXsAtY(rimOuterL, yH);
    const xRim = xs.length ? Math.max(...xs) : cx + A / 2 + sideT;
    const hE = clamp(side * 1.6, 5.5, 10) + lp.upsweep * 1.5;
    if (FTW / 2 - xRim > 0.25) {
      const [tL, tR] = tabBoth(cx + A / 2 - 1.2, FTW / 2, yH, hE * 1.5, hE, Math.min(2.2, hE / 3));
      addOuter('endL', tL); addOuter('endR', tR);
    }
    const xp = (Math.min(FTW / 2, xRim + 0.6) + cx + A / 2) / 2;
    for (const sgn of [1, -1]) rivets.push({ x: sgn * xp, y: yH + 1.5, r: 0.55 }, { x: sgn * xp, y: yH - 1.5, r: 0.55 });
    if (frame.nosePads === 'adjustable') pads.push(...nosePads(lensL, lensR, DBL, B, 'adjustable', wires));
  }

  // geometry must honour FTW exactly: acetate that would overhang (cat-eye wings) is trimmed flat
  // at ±FTW/2 — which is exactly what an end-piece face looks like — and anything else is flagged
  // soft limit (tanh knee over the last 1.6 mm) so trimmed wings keep a rounded end instead of a hard cut
  // (normalised so the widest point lands exactly on ±FTW/2; untouched when nothing overhangs)
  const Lx = FTW / 2, knee = 1.6;
  let over = 0;
  for (const s of outer) for (let i = 0; i < s.pts.length; i += 2) over = Math.max(over, Math.abs(s.pts[i]) - (Lx - knee));
  if (over > knee + 0.01) {
    const norm = Math.tanh(over / knee);
    for (const s of outer) for (let i = 0; i < s.pts.length; i += 2) {
      const x = s.pts[i], ax = Math.abs(x);
      if (ax > Lx - knee) s.pts[i] = Math.sign(x) * (Lx - knee + knee * Math.tanh((ax - (Lx - knee)) / knee) / norm);
    }
  }
  let gx = 0;
  for (const s of outer) for (let i = 0; i < s.pts.length; i += 2) gx = Math.max(gx, Math.abs(s.pts[i]));
  for (const w of wires) for (let i = 0; i < w.pts.length; i += 2) gx = Math.max(gx, Math.abs(w.pts[i]) + (w.closed ? w.width / 2 : 0));
  if (gx > FTW / 2 + 0.3) warnings.push(`front geometry ${(2 * gx).toFixed(1)} mm exceeds FTW ${FTW.toFixed(1)} mm`);

  // silhouette masks: an outer segment is on the union's boundary if its midpoint is inside no other outer shape and no hole
  for (const s of outer) {
    const n = s.pts.length >> 1;
    s.mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const mx = (s.pts[2 * i] + s.pts[2 * j]) / 2, my = (s.pts[2 * i + 1] + s.pts[2 * j + 1]) / 2;
      let inside = false;
      for (const o of outer) if (o !== s && pointInPoly(mx, my, o.pts)) { inside = true; break; }
      if (!inside) for (const h of holes) if (pointInPoly(mx, my, h.pts)) { inside = true; break; }
      s.mask[i] = inside ? 0 : 1;
    }
  }

  // bevel / streak contours in model space (inherit the silhouette masks, so union-internal edges stay dark)
  const hl = [];
  const RINGISH = /^rim/;   // closed rings get a masked closed streak; bands (arcs, brows) got open streaks above
  for (const s of outer) {
    hl.push({ name: s.name + ':bevel', kind: 'bevel', pts: offsetContour(s.pts, () => -0.38), mask: s.mask });
    if (RINGISH.test(s.name)) {
      hl.push({ name: s.name + ':streak', kind: 'streak', mask: s.mask,
        pts: offsetContour(s.pts, (nx, ny) => -Math.max(0.7, 0.4 * (ny > 0 ? (browBar ? Math.min(top, 7) : top) : side))) });
    }
  }
  for (const h of holes) hl.push({ name: h.name + ':bevel', kind: 'holeBevel', pts: offsetContour(h.pts, () => 0.34), mask: null });
  streaks.forEach((pts, i) => { if (pts.length >= 4) hl.push({ name: 'streak' + i, kind: 'streak', pts, mask: null, open: true }); });

  // vertical extent
  let yMin = Infinity, yMax = -Infinity;
  const scan = (pts) => { for (let i = 1; i < pts.length; i += 2) { yMin = Math.min(yMin, pts[i]); yMax = Math.max(yMax, pts[i]); } };
  scan(lensL); for (const s of outer) scan(s.pts); for (const w of wires) scan(w.pts);

  // temple profile
  const templeMaterial = frame.templeMaterial || (metalFront || rim === 'rimless' ? 'metal' : 'acetate');
  const temple = templeMaterial === 'metal'
    ? { kind: 'metal', h0: 2.0, h1: 1.6, width: 1.3, tipLen: 30, tipH: 3.2, sockLen: 48 }
    : { kind: 'acetate', h0: clamp(side * 1.35, 4.2, 8.5) + (lp.upsweep * 1.2), h1: clamp(side * 0.8, 3, 5.2), width: clamp(side * 0.75, 2.6, 4.6), tipLen: 32, tipH: 3.4, sockLen: 0 };
  temple.TL = TL; temple.splayDeg = 4; temple.bendDeg = 36; temple.pins = templeMaterial === 'acetate';

  const geom = {
    shape, material, rim, bridgeStyle, browBar, weight, plastic, metalFront, dims, lp, cx,
    A, B, DBL, FTW, TL, endpiece, bands: { side, sideT, top, bottom, depth }, yHinge: yH,
    lens: { L: lensL, R: lensR, local: localLens }, outer, holes, wires, pads, rivets, hl,
    yMin, yMax, temple, warnings, lensShadow: 0.35,
    measured: measureLens(localLens),
  };
  pack3D(geom);
  return geom;
}

function nosePads(lensL, lensR, DBL, B, kind, wires) {
  if (kind !== 'adjustable' && kind !== 'low-bridge') return [];
  const out = [];
  const yp = -B * 0.12 - 1.5;
  const px = DBL / 2 + 0.8;
  for (const sgn of [1, -1]) {
    const pts = ellipsePoly(sgn * px, yp, 2.9, 5.4, sgn * -0.28, 22);
    out.push({ name: sgn > 0 ? 'padL' : 'padR', pts, z: -7 });
    // pad arm: from the rim's nasal edge at about the datum to the pad back
    const xs = contourXsAtY(sgn > 0 ? lensL : lensR, B * 0.12);
    const xr = xs.length ? (sgn > 0 ? Math.min(...xs) : Math.max(...xs)) : sgn * DBL / 2;
    wires.push({ name: sgn > 0 ? 'padArmL' : 'padArmR', width: 0.8, closed: false, kind: 'metal', z: -3,
      pts: polyline((t) => [xr + (sgn * px - xr) * t - sgn * 1.4 * Math.sin(Math.PI * t), B * 0.12 + (yp + 3.5 - B * 0.12) * t], 8) });
  }
  return out;
}

function metalBridge(style, ewL, A, B, DBL, cx, addWire) {
  const attach = (y) => { const xs = contourXsAtY(ewL, y); return xs.length ? Math.min(...xs) : DBL / 2; };
  if (style === 'double') {
    const yt = B / 2 - 1.2, xt = attach(yt);
    addWire('topBar', polyline((t) => { const x = -xt + 2 * xt * t; return [x, yt + 1.0 - 0.9 * Math.sin(Math.PI * t)]; }, 16), 1.35);
    const yb = B * 0.12, xb = attach(yb);
    addWire('bridge', polyline((t) => { const x = -xb + 2 * xb * t; return [x, yb + B * 0.13 * Math.sin(Math.PI * t)]; }, 18), 1.35);
  } else if (style === 'o-ring') {
    const r = DBL * 0.42, y0 = B * 0.12;
    addWire('ring', ellipsePoly(0, y0, r, r, 0, 28), 1.3, true);
    const xa = attach(y0);
    addWire('ringJoin', Float32Array.from([-xa, y0, -r, y0]), 1.3); addWire('ringJoin2', Float32Array.from([r, y0, xa, y0]), 1.3);
  } else if (style === 'keyhole') {
    const yb = B * 0.1, xb = attach(yb);
    addWire('bridge', polyline((t) => { const x = -xb + 2 * xb * t; const s = Math.sin(Math.PI * t); return [x, yb + B * 0.26 * Math.pow(s, 0.6)]; }, 20), 1.45);
  } else {
    const yb = B * 0.2, xb = attach(yb);
    addWire('bridge', polyline((t) => { const x = -xb + 2 * xb * t; return [x, yb + B * 0.12 * Math.sin(Math.PI * t)]; }, 16), 1.45);
  }
}

function acetateBridge(style, rimOuterL, A, B, DBL, side, top, weight, nosePads) {
  const outer = [], wires = [];
  const xb = DBL / 2 + side * 0.55;
  // rim outer top height where the bridge meets the rims
  let yTopAt = -Infinity;
  const n = rimOuterL.length >> 1;
  for (let i = 0; i < n; i++) if (Math.abs(rimOuterL[2 * i] - xb) < 1.2) yTopAt = Math.max(yTopAt, rimOuterL[2 * i + 1]);
  if (!Number.isFinite(yTopAt)) yTopAt = B / 2 + top;
  const dip = weight === 'bold' ? 0.6 : 1.1;
  const hb = clamp(side * 1.15, 3.6, 7.5);
  const yApex = yTopAt - dip - hb;
  const topCurve = (x) => yTopAt - dip * (1 - Math.pow(x / xb, 2));
  const pts = [];
  const N = 24;
  for (let i = 0; i <= N; i++) { const x = xb - (2 * xb * i) / N; pts.push(x, topCurve(x)); }   // top, right → left
  if (style === 'saddle' || style === 'double') {
    const yLow = yApex - (weight === 'bold' ? 9 : 7.5);
    for (let i = 0; i <= N; i++) { const x = -xb + (2 * xb * i) / N; const t = x / xb; pts.push(x, yLow + (yApex - yLow) * Math.pow(Math.max(0, 1 - t * t), 0.55)); }
  } else if (style === 'o-ring') {
    const yLow = yApex - 4;
    for (let i = 0; i <= N; i++) { const x = -xb + (2 * xb * i) / N; const t = x / xb; pts.push(x, yLow + (yApex - yLow) * Math.sqrt(Math.max(0, 1 - t * t))); }
  } else { // keyhole: steep shoulders, narrow round arch
    const rk = Math.max(2.5, (xb - side * 0.55) * 0.62);
    const yLow = yApex - rk - (weight === 'bold' ? 6.5 : 5.5);
    for (let i = 0; i <= N; i++) {
      const x = -xb + (2 * xb * i) / N, ax = Math.abs(x);
      let y;
      if (ax <= rk) y = yApex - rk + Math.sqrt(Math.max(0, rk * rk - x * x));
      else { const t = (ax - rk) / (xb - rk); y = (yApex - rk) + (yLow - (yApex - rk)) * (1 - Math.cos(Math.PI * t)) / 2; }
      pts.push(x, y);
    }
  }
  outer.push({ name: 'bridge', pts: Float32Array.from(pts) });
  if (style === 'double') {
    const yt = yTopAt + 1.2;
    wires.push({ name: 'topBar', width: 1.3, pts: polyline((t) => { const x = -(xb + 3) + 2 * (xb + 3) * t; return [x, yt - 0.8 * Math.sin(Math.PI * t)]; }, 14) });
  }
  if (nosePads === 'low-bridge') {
    for (const sgn of [1, -1]) outer.push({ name: sgn > 0 ? 'restL' : 'restR', pts: ellipsePoly(sgn * (DBL / 2 + 0.2), yApex - 9, 2.2, 5.5, sgn * -0.35, 18) });
  }
  return { outer, wires };
}

/** Pack every 2D part into one 3D buffer (front positions + back copies for extrusion). */
function pack3D(g) {
  const k = g.dims.wrapDeg > 0 ? Math.tan(g.dims.wrapDeg * DEG) / (2 * g.cx) : 0;
  const th = g.dims.pantoDeg * DEG, ct = Math.cos(th), st = Math.sin(th);
  const parts = [];
  const chunks = [];
  let count = 0;
  const push = (name, role, pts2, zOff, extra = {}) => {
    const n = pts2.length >> 1;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = pts2[2 * i], y = pts2[2 * i + 1];
      const z = -k * (x * x - g.cx * g.cx) + zOff;       // lens centres sit on z = 0 (vertex plane)
      a[3 * i] = x; a[3 * i + 1] = y * ct - z * st; a[3 * i + 2] = y * st + z * ct;
    }
    const part = { name, role, off: count, n, ...extra };
    parts.push(part); chunks.push(a); count += n;
    return part;
  };
  const d = g.bands.depth;
  push('lensL', 'lens', g.lens.L, -d * 0.45, { side: 'L' });
  push('lensR', 'lens', g.lens.R, -d * 0.45, { side: 'R' });
  for (const s of g.outer) {
    const f = push(s.name, 'outer', s.pts, 0, { mask: s.mask });
    const b = push(s.name + ':back', 'back', s.pts, -d);
    f.back = b.off;
  }
  for (const h of g.holes) {
    const f = push(h.name, 'hole', h.pts, 0);
    const b = push(h.name + ':back', 'back', h.pts, -d);
    f.back = b.off;
  }
  for (const w of g.wires) push(w.name, w.kind === 'nylon' ? 'nylon' : 'wire', w.pts, num(w.z, w.closed ? -0.2 : -0.4), { width: w.width, closed: w.closed, under: !!w.under });
  for (const p of g.pads) push(p.name, 'pad', p.pts, p.z);
  for (const h of g.hl) push(h.name, 'hl', h.pts, 0.05, { kind: h.kind, mask: h.mask, open: !!h.open });
  if (g.rivets.length) {
    const r2 = new Float32Array(g.rivets.length * 2);
    g.rivets.forEach((r, i) => { r2[2 * i] = r.x; r2[2 * i + 1] = r.y; });
    push('rivets', 'rivet', r2, 0.2, { radii: g.rivets.map((r) => r.r) });
  }
  // anchors: lens box centres, lens tops/bottoms, datum ends — used for gradients and affine fits
  const anch = Float32Array.from([
    g.cx, 0, -g.cx, 0, 0, 0,
    g.cx, g.B / 2, g.cx, -g.B / 2, -g.cx, g.B / 2, -g.cx, -g.B / 2,
    0, g.yMax, 0, g.yMin, g.FTW / 2, 0, -g.FTW / 2, 0,
    -g.FTW * 0.08, g.yMax, g.FTW * 0.08, g.yMin,         // 11, 12: key-light diagonal (upper-left → lower-right)
  ]);
  push('anchors', 'anchor', anch, 0);
  const buf = new Float32Array(count * 3);
  let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  g.buf3 = buf;
  g.parts = parts;
  g.partByName = Object.fromEntries(parts.map((p) => [p.name, p]));
  // hinge (back of the endpiece, temple axis) in the same 3D frame
  const hz = (x) => -k * (x * x - g.cx * g.cx) - d;
  const hx = g.FTW / 2 - g.temple.width / 2 - 0.3;
  const hy = g.yHinge;
  const h3 = (x) => { const z = hz(x); return [x, hy * ct - z * st, hy * st + z * ct]; };
  g.hinge = { L: h3(hx), R: h3(-hx) };
  g.wrapK = k;
  g.bounds = { x0: -g.FTW / 2, x1: g.FTW / 2, y0: g.yMin, y1: g.yMax };
}

/**
 * Temple arm ribbon in frame mm.
 * target: optional 3D point (frame mm) where the temple meets the ear (try-on). Without it,
 * the arm runs straight back with a small outward splay (thumbnails) and bends down behind the ear.
 * @returns {{ pts: Float32Array, n: number, tipFrom: number }} pts = n upper + n lower points (xyz)
 */
export function templeRibbon(model, side, target = null, opts = {}) {
  const g = model.geom || model;
  const T = g.temple;
  const H = g.hinge[side];
  const sgn = side === 'L' ? 1 : -1;
  const nStraight = opts.segments || 12;
  let dir, Ls;
  const tipLen = opts.noTip ? 0 : T.tipLen;
  if (target) {
    dir = [target[0] - H[0], target[1] - H[1], target[2] - H[2]];
    Ls = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    dir = dir.map((v) => v / Ls);
  } else {
    const sp = T.splayDeg * DEG;
    dir = [sgn * Math.sin(sp), -0.03, -Math.cos(sp)];
    const L = Math.hypot(...dir); dir = dir.map((v) => v / L);
    Ls = T.TL - T.tipLen;
  }
  const up0 = [0, 1, 0];
  const dd = up0[0] * dir[0] + up0[1] * dir[1] + up0[2] * dir[2];
  let up = [up0[0] - dd * dir[0], up0[1] - dd * dir[1], up0[2] - dd * dir[2]];
  const ul = Math.hypot(...up) || 1; up = up.map((v) => v / ul);
  const centre = [], heights = [];
  for (let i = 0; i <= nStraight; i++) {
    const t = i / nStraight;
    centre.push([H[0] + dir[0] * Ls * t, H[1] + dir[1] * Ls * t, H[2] + dir[2] * Ls * t]);
    heights.push(T.h0 + (T.h1 - T.h0) * smoothstep(0, 0.55, t));
  }
  const tipFrom = centre.length - 1;
  if (tipLen > 0) {
    const nt = 5, bend = T.bendDeg * DEG;
    const E = centre[centre.length - 1];
    for (let i = 1; i <= nt; i++) {
      const a = bend * (i / nt), s = tipLen * (i / nt);
      const c = Math.cos(a * 0.5), sn = Math.sin(a * 0.5);
      centre.push([E[0] + dir[0] * s * c - up[0] * s * sn, E[1] + dir[1] * s * c - up[1] * s * sn, E[2] + dir[2] * s * c - up[2] * s * sn]);
      heights.push(T.kind === 'metal' ? T.tipH : T.h1 * (1 - 0.15 * i / nt));
    }
  }
  const n = centre.length;
  const pts = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const c = centre[i], h = heights[i] / 2;
    pts[3 * i] = c[0] + up[0] * h; pts[3 * i + 1] = c[1] + up[1] * h; pts[3 * i + 2] = c[2] + up[2] * h;
    const j = n + i;
    pts[3 * j] = c[0] - up[0] * h; pts[3 * j + 1] = c[1] - up[1] * h; pts[3 * j + 2] = c[2] - up[2] * h;
  }
  const sockFrom = T.sockLen ? Math.max(0, Math.round(nStraight * (1 - T.sockLen / Math.max(Ls, 1)))) : n;
  return { pts, n, tipFrom, sockFrom, kind: T.kind, length: Ls + tipLen };
}

/* ================================================================== projectors */

/**
 * Orthographic/perspective product-shot projector for thumbnails.
 * view: 'front' | 'three-quarter'. box: { x, y, w, h, pxPerMm?, side?: 'left'|'right', pad? }.
 */
export function viewProjector(model, view = 'front', box = { x: 0, y: 0, w: 300, h: 150 }) {
  const g = model.geom || model;
  const tq = view === 'three-quarter';
  const yaw = tq ? (box.side === 'left' ? 36 : -36) * DEG : 0;
  const pitch = (tq ? 9 : 4) * DEG;
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const Dc = tq ? 460 : 900;
  const rot = (x, y, z) => { // Rx(pitch) then Ry(yaw)
    const y1 = y * cp - z * sp, z1 = y * sp + z * cp;
    return [x * cy + z1 * sy, y1, -x * sy + z1 * cy];
  };
  const raw = (x, y, z) => { const [X, Y, Z] = rot(x, y, z); const s = Dc / (Dc - Z); return [X * s, -Y * s, Z]; };
  // fit: bounds of the front + visible temples
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const acc = (x, y, z) => { const p = raw(x, y, z); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); };
  const b = g.buf3;
  for (const p of g.parts) {
    if (p.role === 'back' || p.role === 'anchor') continue;
    for (let i = 0; i < p.n; i++) acc(b[3 * (p.off + i)], b[3 * (p.off + i) + 1], b[3 * (p.off + i) + 2]);
  }
  const temples = tq ? {} : null;
  if (tq) {
    for (const s of ['L', 'R']) {
      temples[s] = templeRibbon(g, s);
      const t = temples[s].pts;
      for (let i = 0; i < t.length; i += 3) acc(t[i], t[i + 1], t[i + 2]);
    }
  }
  const padF = box.pad ?? 0.07;
  const bw = x1 - x0, bh = y1 - y0;
  const k = box.pxPerMm || Math.min((box.w * (1 - 2 * padF)) / bw, (box.h * (1 - 2 * padF)) / bh);
  const ox = box.x + box.w / 2 - k * (x0 + x1) / 2;
  const oy = box.y + box.h / 2 - k * (y0 + y1) / 2 + (box.dy || 0);
  const project = (buf3, out) => {
    const n = (buf3.length / 3) | 0;
    out = out && out.length >= 2 * n ? out : new Float32Array(2 * n);
    for (let i = 0; i < n; i++) {
      const p = raw(buf3[3 * i], buf3[3 * i + 1], buf3[3 * i + 2]);
      out[2 * i] = ox + k * p[0]; out[2 * i + 1] = oy + k * p[1];
    }
    return out;
  };
  const depth = (x, y, z) => rot(x, y, z)[2];
  return finishProjector({ project, depth, pxPerMm: k, temples, yawDeg: yaw / DEG, view }, g);
}

/* ================================================================== image fronts (real products)
 * geometry: { kind: 'image', front: <URL of a transparent PNG/WebP, front view, lenses level>, widthMm: <physical width
 * the image's full pixel width represents>, anchor: { x, y } = image fraction of the midpoint between the two lens box
 * centres (default 0.5, 0.5) }. Serve with CORS (Access-Control-Allow-Origin) so snapshots stay untainted. */
const FRONTS = new Map();
/** The loaded front image for a URL, or null (not loaded yet / no DOM / failed). Starts loading on first call. */
export function frontImage(url) {
  if (!url || typeof Image === 'undefined') return null;
  let e = FRONTS.get(url);
  if (!e) {
    const img = new Image(); img.crossOrigin = 'anonymous'; img.decoding = 'async';
    e = { img, ok: false, failed: false };
    img.onload = () => { e.ok = img.naturalWidth > 0; }; img.onerror = () => { e.failed = true; };
    img.src = url; FRONTS.set(url, e);
    if (img.complete && img.naturalWidth > 0) e.ok = true;
  }
  return e.ok ? e.img : null;
}
/** Resolves with the loaded front image (or null on failure / no DOM): static thumbnails await it, then redraw. */
export function loadFront(url) {
  if (!url || typeof Image === 'undefined') return Promise.resolve(null);
  const hit = frontImage(url); if (hit) return Promise.resolve(hit);
  const e = FRONTS.get(url);
  if (!e || e.failed) return Promise.resolve(null);
  return new Promise((res) => { const done = () => res(e.ok ? e.img : null); e.img.addEventListener('load', done, { once: true }); e.img.addEventListener('error', done, { once: true }); });
}
/** Image px (u, v) → front-plane mm (x → subject's left = image right, y up), as a canvas transform [a, b, c, d, e, f]. */
export function imageFrontTransform(geometry, imgW, imgH) {
  const s = geometry.widthMm / imgW, ax = num(geometry.anchor?.x, 0.5), ay = num(geometry.anchor?.y, 0.5);
  return [s, 0, 0, -s, -s * ax * imgW, s * ay * imgH];
}
function drawImageFront(ctx, model, proj, alpha) {
  const geo = model.frame.geometry, img = frontImage(geo.front), A = proj.affine;
  if (!img || !A || !(geo.widthMm > 0)) return false;
  const T = imageFrontTransform(geo, img.naturalWidth, img.naturalHeight);
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.transform(A[0], A[1], A[2], A[3], A[4], A[5]);
  ctx.transform(T[0], T[1], T[2], T[3], T[4], T[5]);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
  return true;
}

/** Adds up-vector, affine (front-plane mm → screen) to a projector. */
export function finishProjector(P, g) {
  const q = P.project(Float32Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0, g.cx, 0, 0, -g.cx, 0, 0, 0, -10, 0]));
  const ux = q[4] - q[0], uy = q[5] - q[1], ul = Math.hypot(ux, uy) || 1;
  P.up = [ux / ul, uy / ul];
  const rx = q[2] - q[0], ry = q[3] - q[1], rl = Math.hypot(rx, ry) || 1;
  P.right = [rx / rl, ry / rl];
  // least-squares affine from 5 front-plane points (x, y) → screen
  const src = [[0, 0], [10, 0], [0, 10], [g.cx, 0], [-g.cx, 0], [0, -10]];
  P.affine = fitAffine(src, [[q[0], q[1]], [q[2], q[3]], [q[4], q[5]], [q[6], q[7]], [q[8], q[9]], [q[10], q[11]]]);
  if (!P.pxPerMm) P.pxPerMm = Math.hypot(P.affine[0], P.affine[1]);
  return P;
}

function fitAffine(src, dst) {
  // solve [x y 1]·[a c e]ᵀ = X and [x y 1]·[b d f]ᵀ = Y
  let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, n = src.length;
  let bx = [0, 0, 0], by = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const [x, y] = src[i], [X, Y] = dst[i];
    sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y;
    bx[0] += x * X; bx[1] += y * X; bx[2] += X; by[0] += x * Y; by[1] += y * Y; by[2] += Y;
  }
  const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]];
  const solve = (m, v) => {
    const a = m.map((r, i) => [...r, v[i]]);
    for (let c = 0; c < 3; c++) {
      let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
      [a[c], a[p]] = [a[p], a[c]];
      const d = a[c][c] || 1e-9;
      for (let r = 0; r < 3; r++) if (r !== c) { const f = a[r][c] / d; for (let k = c; k < 4; k++) a[r][k] -= f * a[c][k]; }
    }
    return [a[0][3] / (a[0][0] || 1e-9), a[1][3] / (a[1][1] || 1e-9), a[2][3] / (a[2][2] || 1e-9)];
  };
  const [a, c, e] = solve(M, bx), [b, d, f] = solve(M, by);
  return [a, b, c, d, e, f];
}

/* ================================================================== drawing */

const LIGHT = (() => { const x = -0.38, y = -0.92, l = Math.hypot(x, y); return [x / l, y / l]; })(); // screen, from upper-left
const WARM_WHITE = '#FFF8EE';

function tracePoly(ctx, P, off, n, closed = true, reverse = false) {
  if (n < 2) return;
  if (!reverse) {
    ctx.moveTo(P[2 * off], P[2 * off + 1]);
    for (let i = 1; i < n; i++) ctx.lineTo(P[2 * (off + i)], P[2 * (off + i) + 1]);
  } else {
    ctx.moveTo(P[2 * (off + n - 1)], P[2 * (off + n - 1) + 1]);
    for (let i = n - 2; i >= 0; i--) ctx.lineTo(P[2 * (off + i)], P[2 * (off + i) + 1]);
  }
  if (closed) ctx.closePath();
}
function gradientAlong(ctx, P, a, b, stops) {
  const g = ctx.createLinearGradient(P[2 * a], P[2 * a + 1], P[2 * b], P[2 * b + 1]);
  for (const [t, c] of stops) g.addColorStop(clamp(t, 0, 1), c);
  return g;
}

function metalStops(metal, finish) {
  const m = parseColor(metal);
  const matte = finish === 'matte' || finish === 'brushed';
  const k = matte ? 0.55 : 1;
  return [
    [0, rgba(shade(m, 0.55 * k))], [0.22, rgba(m)], [0.46, rgba(shade(m, -0.38 * k))],
    [0.58, rgba(m)], [0.82, rgba(shade(m, 0.42 * k))], [1, rgba(shade(m, -0.2 * k))],
  ];
}

/** Acetate fill style for the front / temples. */
function acetateFill(ctx, model, P, env, affine) {
  const f = model.cw.frame;
  if ((f.pattern === 'tortoise' || f.pattern === 'marble' || f.pattern === 'horn') && env.patterns !== false) {
    const pat = materialPattern(ctx, f.pattern, f.base, f.accent || (f.pattern === 'marble' ? '#E6DFD2' : '#9A5B2A'), model.seed, affine);
    if (pat) return pat;
    return rgba(mix(f.base, f.accent || '#9A5B2A', 0.35));
  }
  if (f.pattern === 'crystal') return rgba(f.base, f.opacity);
  if (f.pattern === 'fade' && P) {
    const a = model.parts.find((p) => p.name === 'anchors').off;
    return gradientAlong(ctx, P, a + 7, a + 8, [[0, rgba(f.base, 1)], [0.55, rgba(f.base, 0.9)], [1, rgba(f.accent || f.base, 0.35)]]);
  }
  if (f.pattern === 'metal') return rgba(f.base);
  return rgba(f.base, f.opacity);
}

/**
 * Draw a frame model through a projector.
 * env: { alpha, lensMode: 'multiply'|'glass', shadow, reflections, patterns, sweep (0..1|null),
 *        light (scene multiplier), faceClip (Float32Array view polygon), templeAlpha: { L, R },
 *        nearSide: 'L'|'R', templeFade: bool, templeTargets: { L, R } (frame mm), reflectShift,
 *        thumb: bool, drawTemples: bool }
 */
export function drawFrameModel(ctx, model, proj, env = {}) {
  const g = model.geom;
  const P = proj.project(g.buf3, env.scratch);
  const f = model.cw.frame;
  const k = proj.pxPerMm;
  const light = num(env.light, 1);
  const alpha = clamp(num(env.alpha, 1), 0, 1);
  if (alpha <= 0.001) return P;
  // real products: the supplier's front photo, placed by the same front-plane affine (falls back to the parametric
  // stand-in while the image loads, if it fails, and for the three-quarter thumbnail view)
  if (model.frame?.geometry?.kind === 'image' && proj.view !== 'three-quarter' && drawImageFront(ctx, model, proj, alpha)) return P;
  const gloss = f.finish !== 'matte';
  const crystal = f.pattern === 'crystal';
  const A = model.parts.find((p) => p.name === 'anchors').off;
  const parts = model.parts;
  const outerParts = parts.filter((p) => p.role === 'outer');
  const holeParts = parts.filter((p) => p.role === 'hole');
  const lensParts = parts.filter((p) => p.role === 'lens');
  ctx.save();
  ctx.globalAlpha = alpha;

  // 1 · contact shadow (sprite, multiply)
  if (env.shadow) drawShadow(ctx, model, proj, env, light);

  // 2 · temples (far first, clipped outside the face; then near)
  if (env.drawTemples !== false && (proj.temples || env.templeTargets)) drawTemples(ctx, model, proj, env);

  // 3 · pads (behind the lenses)
  for (const p of parts) {
    if (p.role !== 'pad') continue;
    ctx.beginPath(); tracePoly(ctx, P, p.off, p.n, true);
    ctx.fillStyle = 'rgba(236,229,216,0.30)'; ctx.fill();
    ctx.lineWidth = Math.max(0.5, 0.25 * k); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.stroke();
  }
  for (const p of parts) if (p.role === 'wire' && /^padArm/.test(p.name)) drawWire(ctx, P, p, model, k, A, 0.9);

  // 4 · lens tint
  drawLenses(ctx, model, P, proj, env, lensParts, A, k, light);

  // 4b · metal chassis that sits under acetate (browline / slit-O eyewires)
  for (const p of parts) if (p.role === 'wire' && p.under) drawWire(ctx, P, p, model, k, A, 1);

  // 5 · acetate side walls (extrusion) — silhouette segments only
  if (outerParts.length) {
    const wallFill = crystal ? rgba(shade(f.base, 0.1), Math.min(1, f.opacity + 0.25)) : rgba(shade(f.pattern === 'tortoise' ? mix(f.base, f.accent || '#9A5B2A', 0.3) : f.base, -0.42));
    ctx.beginPath();
    for (const p of outerParts) addWalls(ctx, P, p.off, p.back, p.n, p.mask);
    for (const p of holeParts) addWalls(ctx, P, p.off, p.back, p.n, null);
    ctx.fillStyle = wallFill; ctx.fill('nonzero');
  }

  // 6 · acetate front face (clip out the lens holes, fill the union of outer shapes)
  if (outerParts.length) {
    ctx.save();
    if (holeParts.length) {
      ctx.beginPath();
      ctx.rect(-1e5, -1e5, 2e5, 2e5);
      for (const h of holeParts) tracePoly(ctx, P, h.off, h.n, true);
      ctx.clip('evenodd');
    }
    ctx.beginPath();
    for (const p of outerParts) tracePoly(ctx, P, p.off, p.n, true);
    ctx.fillStyle = acetateFill(ctx, model, P, env, proj.affine);
    ctx.fill('nonzero');
    // lighting overlay: top light, bottom falloff
    const lit = gradientAlong(ctx, P, A + 7, A + 8, gloss
      ? [[0, `rgba(255,248,238,${0.16 * light})`], [0.28, 'rgba(255,248,238,0.03)'], [0.6, 'rgba(0,0,0,0.05)'], [1, 'rgba(0,0,0,0.30)']]
      : [[0, `rgba(255,248,238,${0.08 * light})`], [0.5, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.22)']]);
    ctx.fillStyle = lit; ctx.fill('nonzero');
    if (crystal) { ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fill('nonzero'); }
    ctx.restore();
  }

  // 7 · metal: eyewires, bridges, endpieces, cords
  for (const p of parts) {
    if (p.role === 'wire' && !p.under && !/^padArm/.test(p.name)) drawWire(ctx, P, p, model, k, A, 1);
    else if (p.role === 'nylon') {
      ctx.beginPath(); tracePoly(ctx, P, p.off, p.n, false);
      ctx.lineWidth = Math.max(0.6, p.width * k); ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.stroke();
    }
  }
  // hinges (visible barrels in oblique views)
  if (proj.temples && Math.abs(proj.yawDeg || 0) > 5) drawHinges(ctx, model, proj, k);
  // rivets / pins
  const rv = parts.find((p) => p.role === 'rivet');
  if (rv) for (let i = 0; i < rv.n; i++) drawRivet(ctx, P[2 * (rv.off + i)], P[2 * (rv.off + i) + 1], Math.max(0.7, rv.radii[i] * k), f.metal, light);

  // 8 · bevel highlights and specular streaks: continuous strokes of precomputed model-space contours,
  //     coloured by a key-light gradient (upper-left → lower-right) and masked to the union silhouette
  const hlParts = parts.filter((p) => p.role === 'hl');
  const keyGrad = (stops) => gradientAlong(ctx, P, A + 11, A + 12, stops);
  const hiC = (a) => `rgba(255,248,238,${clamp(a * light, 0, 1).toFixed(3)})`;
  if (outerParts.length && env.bevel !== false) {
    const gl = gloss ? 1 : 0.45;
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // the rounded outer bevel turning away from the light
    ctx.beginPath(); for (const p of outerParts) traceMasked(ctx, P, p.off, p.n, p.mask);
    ctx.lineWidth = Math.max(0.8, 0.6 * k);
    ctx.strokeStyle = keyGrad([[0, 'rgba(0,0,0,0)'], [0.5, 'rgba(0,0,0,0.14)'], [1, `rgba(0,0,0,${crystal ? 0.3 : 0.55})`]]); ctx.stroke();
    // bevel line just inside the outer edge: bright where it faces the key light
    ctx.beginPath(); for (const p of hlParts) if (p.kind === 'bevel') traceMasked(ctx, P, p.off, p.n, p.mask);
    ctx.lineWidth = Math.max(0.6, 0.3 * k);
    ctx.strokeStyle = keyGrad([[0, hiC(0.72 * gl)], [0.3, hiC(0.26 * gl)], [0.55, hiC(0.05)], [1, hiC(0.02)]]); ctx.stroke();
    // aperture bevel: shaded at the top of each lens opening, lit at the bottom
    ctx.beginPath(); for (const p of hlParts) if (p.kind === 'holeBevel') traceMasked(ctx, P, p.off, p.n, null);
    ctx.lineWidth = Math.max(0.6, 0.34 * k);
    ctx.strokeStyle = keyGrad([[0, 'rgba(0,0,0,0.5)'], [0.35, 'rgba(0,0,0,0.14)'], [0.62, hiC(0.08 * gl)], [1, hiC(0.55 * gl)]]); ctx.stroke();
    // soft softbox reflection across the rounded top of the rims
    if (gloss) {
      ctx.beginPath(); for (const p of hlParts) if (p.kind === 'streak') { if (p.open) tracePoly(ctx, P, p.off, p.n, false); else traceMasked(ctx, P, p.off, p.n, p.mask); }
      const st = (a) => keyGrad([[0, hiC(a)], [0.2, hiC(a * 0.45)], [0.38, 'rgba(255,248,238,0)'], [1, 'rgba(255,248,238,0)']]);
      ctx.lineWidth = Math.max(1.6, 1.5 * k); ctx.strokeStyle = st(0.09); ctx.stroke();
      ctx.lineWidth = Math.max(0.7, 0.5 * k); ctx.strokeStyle = st(0.26); ctx.stroke();
    }
    if (crystal) { // light piping: clear acetate glows along every edge
      ctx.beginPath(); for (const p of hlParts) if (p.kind === 'holeBevel' || p.kind === 'bevel') traceMasked(ctx, P, p.off, p.n, p.mask);
      ctx.lineWidth = Math.max(0.5, 0.22 * k); ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.stroke();
    }
    ctx.restore();
  }

  // 9 · lens edge for semi / rimless / slit rims (the polished bevel catches light)
  if (g.rim !== 'full' || g.shape === 'ooo-signature') {
    ctx.save(); ctx.lineJoin = 'round';
    ctx.beginPath(); for (const p of lensParts) tracePoly(ctx, P, p.off, p.n, true);
    ctx.lineWidth = Math.max(0.6, 0.4 * k); ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.stroke();
    ctx.lineWidth = Math.max(0.5, 0.25 * k);
    ctx.strokeStyle = keyGrad([[0, hiC(0.5)], [0.35, hiC(0.12)], [0.7, hiC(0.08)], [1, hiC(0.35)]]); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
  return P;
}

/** Trace the masked runs of a closed contour as open sub-paths (no stitching at mask gaps). */
function traceMasked(ctx, P, off, n, mask) {
  if (!mask) { tracePoly(ctx, P, off, n, true); return; }
  let start = -1;
  for (let i = 0; i < n; i++) if (!mask[i]) { start = i; break; }
  if (start < 0) { tracePoly(ctx, P, off, n, true); return; }
  let open = false;
  for (let k2 = 1; k2 <= n; k2++) {
    const i = (start + k2) % n;
    if (mask[i]) {
      if (!open) { ctx.moveTo(P[2 * (off + i)], P[2 * (off + i) + 1]); open = true; }
      const j = (i + 1) % n; ctx.lineTo(P[2 * (off + j)], P[2 * (off + j) + 1]);
    } else open = false;
  }
}

function addWalls(ctx, P, off, back, n, mask) {
  for (let i = 0; i < n; i++) {
    if (mask && !mask[i]) continue;
    const j = (i + 1) % n;
    const ax = P[2 * (off + i)], ay = P[2 * (off + i) + 1], bx = P[2 * (off + j)], by = P[2 * (off + j) + 1];
    const cx = P[2 * (back + j)], cy = P[2 * (back + j) + 1], dx = P[2 * (back + i)], dy = P[2 * (back + i) + 1];
    const area = (ax * by - bx * ay) + (bx * cy - cx * by) + (cx * dy - dx * cy) + (dx * ay - ax * dy);
    if (Math.abs(area) < 0.02) continue;
    if (area > 0) { ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.lineTo(dx, dy); }
    else { ctx.moveTo(dx, dy); ctx.lineTo(cx, cy); ctx.lineTo(bx, by); ctx.lineTo(ax, ay); }
    ctx.closePath();
  }
}

function drawWire(ctx, P, p, model, k, A, alphaMul) {
  const metal = model.cw.frame.metal;
  const fin = model.cw.frame.pattern === 'metal' ? model.cw.frame.finish : 'polished';
  const w = Math.max(0.7, p.width * k);
  ctx.save();
  ctx.globalAlpha *= alphaMul;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath(); tracePoly(ctx, P, p.off, p.n, !!p.closed);
  ctx.lineWidth = w; ctx.strokeStyle = rgba(shade(metal, -0.55)); ctx.stroke();
  ctx.lineWidth = w * 0.74; ctx.strokeStyle = gradientAlong(ctx, P, A + 7, A + 8, metalStops(metal, fin)); ctx.stroke();
  // specular line toward the key light
  ctx.translate(LIGHT[0] * w * 0.2, LIGHT[1] * w * 0.2);
  ctx.beginPath(); tracePoly(ctx, P, p.off, p.n, !!p.closed);
  ctx.globalAlpha *= fin === 'matte' ? 0.3 : 0.7;
  ctx.lineWidth = Math.max(0.35, w * 0.26); ctx.strokeStyle = WARM_WHITE; ctx.stroke();
  ctx.restore();
}

function drawRivet(ctx, x, y, r, metal, light) {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, rgba(shade(metal, 0.75)));
  g.addColorStop(0.5, rgba(metal));
  g.addColorStop(1, rgba(shade(metal, -0.5)));
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = g; ctx.fill();
  void light;
}

function drawHinges(ctx, model, proj, k) {
  const g = model.geom;
  for (const s of ['L', 'R']) {
    const h = g.hinge[s];
    const q = proj.project(Float32Array.from(h));
    const r = Math.max(0.8, 1.05 * k);
    drawRivet(ctx, q[0], q[1], r, model.cw.frame.metal, 1);
  }
}

function drawLenses(ctx, model, P, proj, env, lensParts, A, k, light) {
  const L = model.cw.lens;
  const multiply = env.lensMode === 'multiply';
  const overlay = env.lensMode === 'overlay';   // transparent canvas over a <video>: no blend modes reach the video
  const polar = L.polarized ? 0.04 : 0;
  const oT = clamp(L.opacityTop + polar, 0, 1), oB = clamp(L.opacityBottom + polar, 0, 1);
  const mir = mirrorOf(L);
  const refl = env.reflections === false ? 0 : reflectionStrength(L, env.reflectionAlpha) * (env.thumb ? 1.6 : 1) * light;
  for (const p of lensParts) {
    const top = p.side === 'L' ? A + 3 : A + 5, bot = p.side === 'L' ? A + 4 : A + 6;
    ctx.save();
    ctx.beginPath(); tracePoly(ctx, P, p.off, p.n, true);
    // tint
    if (overlay) {
      ctx.fillStyle = gradientAlong(ctx, P, top, bot, [[0, overlayTint(L.tint, oT)], [1, overlayTint(L.tint, oB)]]);
      ctx.fill();
      if (!L.clear) { ctx.fillStyle = `rgba(40,38,36,${(0.04 + 0.06 * (oT + oB) / 2).toFixed(3)})`; ctx.fill(); }
    } else if (multiply) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = gradientAlong(ctx, P, top, bot, [[0, mixWhite(L.tint, oT)], [1, mixWhite(L.tint, oB)]]);
      ctx.fill();
      // a faint body haze so dark lenses read as glass, not holes
      if (!L.clear) { ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = `rgba(40,38,36,${(0.05 + 0.08 * (oT + oB) / 2).toFixed(3)})`; ctx.fill(); }
    } else {
      const glassA = (o) => (L.clear ? 0.025 : 0.14 + 0.84 * o);
      ctx.fillStyle = gradientAlong(ctx, P, top, bot, [[0, rgba(L.tint, glassA(oT))], [1, rgba(L.tint, glassA(oB))]]);
      ctx.fill();
      // reflector bounce at the bottom (product-shot fill light)
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = gradientAlong(ctx, P, top, bot, [[0, 'rgba(0,0,0,0)'], [0.62, 'rgba(0,0,0,0)'], [1, `rgba(236,229,216,${L.clear ? 0.05 : 0.10})`]]);
      ctx.fill();
    }
    // reflections (screen), clipped to the lens
    if (refl > 0) {
      ctx.clip();
      ctx.globalCompositeOperation = 'screen';
      const x0 = P[2 * top], y0 = P[2 * top + 1], x1 = P[2 * bot], y1 = P[2 * bot + 1];
      const h = Math.hypot(x1 - x0, y1 - y0) || 1;
      const cxL = (x0 + x1) / 2, cyL = (y0 + y1) / 2;
      const R = h * 1.2;
      // fill only the lens bounding box (fill-rate matters on phones)
      let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      for (let i = 0; i < p.n; i++) { const x = P[2 * (p.off + i)], y = P[2 * (p.off + i) + 1]; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
      const fillLens = () => ctx.fillRect(bx0 - 1, by0 - 1, bx1 - bx0 + 2, by1 - by0 + 2);
      // sky: brighter at the top
      ctx.fillStyle = gradientAlong(ctx, P, top, bot, [[0, `rgba(255,248,238,${(refl * (L.clear ? 0.3 : 0.55)).toFixed(3)})`], [0.45, 'rgba(255,248,238,0)'], [1, 'rgba(255,248,238,0)']]);
      fillLens();
      // soft 115° environment band, parallax with yaw / head x
      const shift = clamp(num(env.reflectShift, 0), -0.6, 0.6);
      const ang = 25 * DEG;
      const gx = Math.cos(ang), gy = Math.sin(ang);
      const band = ctx.createLinearGradient(cxL - gx * R, cyL - gy * R, cxL + gx * R, cyL + gy * R);
      const c = clamp(0.36 + shift + (p.side === 'L' ? 0.04 : -0.04), 0.1, 0.9);
      band.addColorStop(0, 'rgba(255,255,255,0)');
      band.addColorStop(clamp(c - 0.12, 0, 1), 'rgba(255,255,255,0)');
      band.addColorStop(c, `rgba(255,252,246,${(refl * 0.9).toFixed(3)})`);
      band.addColorStop(clamp(c + 0.05, 0, 1), `rgba(255,252,246,${(refl * 0.35).toFixed(3)})`);
      band.addColorStop(clamp(c + 0.16, 0, 1), 'rgba(255,255,255,0)');
      band.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = band; fillLens();
      // softbox strip: an elongated soft reflection high on the lens, toward the temple, following the frame's tilt
      const lx = (p.side === 'L' ? 1 : -1);
      const wx = cxL + proj.right[0] * lx * h * 0.16 + proj.up[0] * h * 0.3, wy = cyL + proj.right[1] * lx * h * 0.16 + proj.up[1] * h * 0.3;
      ctx.save();
      ctx.translate(wx, wy); ctx.rotate(Math.atan2(proj.right[1], proj.right[0]) - lx * 0.12); ctx.scale(1, 0.2);
      const rr = h * 0.34;
      const rw = ctx.createRadialGradient(0, 0, 0, 0, 0, rr);
      const pk = refl * (env.thumb ? 1.25 : 0.75);
      rw.addColorStop(0, `rgba(255,255,255,${pk.toFixed(3)})`); rw.addColorStop(0.55, `rgba(255,255,255,${(pk * 0.45).toFixed(3)})`); rw.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rw; ctx.fillRect(-rr, -rr, 2 * rr, 2 * rr);
      ctx.restore();
      // mirror coating
      if (mir) {
        ctx.fillStyle = gradientAlong(ctx, P, top, bot, [[0, rgba(shade(mir.color, 0.25), mir.strength)], [0.55, rgba(mir.color, mir.strength * 0.75)], [1, rgba(shade(mir.color, -0.2), mir.strength * 0.45)]]);
        fillLens();
      }
      // AR-coating residual (clear optical lenses only)
      if (L.clear) {
        ctx.fillStyle = gradientAlong(ctx, P, top, bot, [[0, 'rgba(120,200,160,0.05)'], [0.5, 'rgba(0,0,0,0)'], [1, 'rgba(170,120,210,0.05)']]);
        fillLens();
      }
      // Specular Sweep (03 §6.2.15): 115° band across the frame, 18% of lens width, peak .35
      if (env.sweep != null && env.sweep >= 0 && env.sweep <= 1) {
        const ex = [P[2 * (A + 10)], P[2 * (A + 10) + 1]], wxs = [P[2 * (A + 9)], P[2 * (A + 9) + 1]];
        const fw = Math.hypot(wxs[0] - ex[0], wxs[1] - ex[1]) || 1;
        const pos = -0.3 + 1.6 * env.sweep;
        const sx = ex[0] + (wxs[0] - ex[0]) * pos, sy = ex[1] + (wxs[1] - ex[1]) * pos;
        const bw = (model.geom.A * k) * 0.18;
        const a2 = -65 * DEG; // 115° band
        const dx = Math.cos(a2), dy = Math.sin(a2);
        const nx = -dy, ny = dx;
        const sg = ctx.createLinearGradient(sx - nx * bw, sy - ny * bw, sx + nx * bw, sy + ny * bw);
        sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,255,0.35)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.moveTo(sx - nx * bw - dx * fw, sy - ny * bw - dy * fw); ctx.lineTo(sx + nx * bw - dx * fw, sy + ny * bw - dy * fw);
        ctx.lineTo(sx + nx * bw + dx * fw, sy + ny * bw + dy * fw); ctx.lineTo(sx - nx * bw + dx * fw, sy - ny * bw + dy * fw);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

function drawShadow(ctx, model, proj, env, light) {
  const L = model.cw.lens;
  const lensShadow = L.clear ? 0.1 : clamp(0.15 + 0.3 * (L.opacityTop + L.opacityBottom) / 2, 0.15, 0.45);
  const spr = shadowSprite(model.geom, env.thumb ? 2.5 : 3, env.thumb ? 4.5 : 2.6, lensShadow);
  if (!spr || !proj.affine) return;
  const [a, b, c, d, e, f] = proj.affine;
  const dropMm = env.thumb ? 9 : 2;
  ctx.save();
  // model (x, y) → screen: shift down by dropMm in model space
  ctx.transform(a, b, c, d, e - c * dropMm, f - d * dropMm);
  ctx.scale(1, -1);
  ctx.globalCompositeOperation = env.lensMode === 'multiply' ? 'multiply' : 'source-over';
  ctx.globalAlpha *= clamp((env.shadowAlpha ?? 0.24) * light, 0, 0.5);
  try { ctx.drawImage(spr.canvas, spr.x0, -spr.y1, spr.w, spr.h); } catch { /* canvas-less env */ }
  ctx.restore();
}

function drawTemples(ctx, model, proj, env) {
  const g = model.geom;
  // near side: the hinge closer to the camera
  let near = env.nearSide;
  if (!near) {
    const dl = proj.depth(...g.hinge.L), dr = proj.depth(...g.hinge.R);
    near = dl >= dr ? 'L' : 'R';
  }
  const order = near === 'L' ? ['R', 'L'] : ['L', 'R']; // far first
  for (const s of order) {
    const ta = env.templeAlpha ? num(env.templeAlpha[s], 1) : 1;
    if (ta <= 0.01) continue;
    let rib;
    if (env.templeTargets && env.templeTargets[s]) rib = templeRibbon(g, s, env.templeTargets[s], { noTip: true });
    else if (proj.temples && proj.temples[s]) rib = proj.temples[s];
    else continue;
    const Q = proj.project(rib.pts);
    ctx.save();
    ctx.globalAlpha *= ta;
    if (s !== near && env.faceClip) {
      ctx.beginPath(); ctx.rect(-1e5, -1e5, 2e5, 2e5);
      const fc = env.faceClip; ctx.moveTo(fc[0], fc[1]); for (let i = 2; i < fc.length; i += 2) ctx.lineTo(fc[i], fc[i + 1]); ctx.closePath();
      ctx.clip('evenodd');
    }
    drawTempleRibbon(ctx, model, proj, rib, Q, env.templeFade && s === near, s === near);
    ctx.restore();
  }
}

function drawTempleRibbon(ctx, model, proj, rib, Q, fade, isNear) {
  const n = rib.n;
  const f = model.cw.frame;
  const k = proj.pxPerMm;
  const acetate = rib.kind === 'acetate';
  const fillMain = acetate ? acetateFill(ctx, model, null, {}, proj.affine) : rgba(f.metal);
  const fillSock = acetate ? fillMain : rgba(f.pattern === 'metal' ? '#1b1a18' : f.base, 1);
  const segAlpha = (i) => (fade ? 1 - smoothstep(0.6 * (n - 1), n - 1, i) : 1);
  const quad = (i) => {
    const a = i, b = i + 1, c = n + i + 1, d = n + i;
    ctx.moveTo(Q[2 * a], Q[2 * a + 1]); ctx.lineTo(Q[2 * b], Q[2 * b + 1]); ctx.lineTo(Q[2 * c], Q[2 * c + 1]); ctx.lineTo(Q[2 * d], Q[2 * d + 1]); ctx.closePath();
  };
  const groups = new Map();
  for (let i = 0; i < n - 1; i++) {
    const a = fade ? Math.round(segAlpha(i + 0.5) * 8) / 8 : 1;
    if (a <= 0) continue;
    const sock = i >= rib.sockFrom;
    const key = `${a}|${sock}`;
    if (!groups.has(key)) groups.set(key, { a, sock, idx: [] });
    groups.get(key).idx.push(i);
  }
  for (const gr of groups.values()) {
    ctx.save();
    ctx.globalAlpha *= gr.a;
    ctx.beginPath(); for (const i of gr.idx) quad(i);
    ctx.fillStyle = gr.sock ? fillSock : fillMain; ctx.fill('nonzero');
    // shading: lighter upper edge, darker lower edge
    if (!acetate && !gr.sock) { ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fill('nonzero'); }
    ctx.restore();
  }
  // edge lines
  ctx.save();
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(Q[0], Q[1]); for (let i = 1; i < n; i++) ctx.lineTo(Q[2 * i], Q[2 * i + 1]);
  ctx.lineWidth = Math.max(0.5, 0.3 * k); ctx.strokeStyle = `rgba(255,248,238,${acetate ? 0.35 : 0.6})`;
  if (fade) ctx.strokeStyle = gradientTemple(ctx, Q, n, `rgba(255,248,238,${acetate ? 0.35 : 0.6})`);
  ctx.stroke();
  ctx.beginPath(); ctx.moveTo(Q[2 * n], Q[2 * n + 1]); for (let i = 1; i < n; i++) ctx.lineTo(Q[2 * (n + i)], Q[2 * (n + i) + 1]);
  ctx.lineWidth = Math.max(0.5, 0.35 * k); ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  if (fade) ctx.strokeStyle = gradientTemple(ctx, Q, n, 'rgba(0,0,0,0.45)');
  ctx.stroke();
  ctx.restore();
  // signature: three micro pins (the OOO) on the outer face of acetate temples, near the hinge
  if (acetate && model.geom.temple.pins && isNear && Math.abs(proj.yawDeg || 0) > 12) {
    for (let j = 0; j < 3; j++) {
      const t = 0.1 + j * 0.028;
      const i0 = Math.floor(t * (n - 1)), fr = t * (n - 1) - i0;
      const mx = (Q[2 * i0] + Q[2 * (n + i0)]) / 2 * (1 - fr) + (Q[2 * (i0 + 1)] + Q[2 * (n + i0 + 1)]) / 2 * fr;
      const my = (Q[2 * i0 + 1] + Q[2 * (n + i0) + 1]) / 2 * (1 - fr) + (Q[2 * (i0 + 1) + 1] + Q[2 * (n + i0 + 1) + 1]) / 2 * fr;
      drawRivet(ctx, mx, my, Math.max(0.6, 0.5 * k), model.cw.frame.metal, 1);
    }
  }
}

function gradientTemple(ctx, Q, n, color) {
  const g = ctx.createLinearGradient(Q[0], Q[1], Q[2 * (n - 1)], Q[2 * (n - 1) + 1]);
  g.addColorStop(0, color); g.addColorStop(0.6, color); g.addColorStop(1, 'rgba(0,0,0,0)');
  return g;
}

/* ================================================================== thumbnails */

/**
 * Product thumbnail. box: { x, y, w, h, view: 'front'|'three-quarter', backdrop?: 'none'|'stage'|'paper',
 *                           pxPerMm?, side?, shadow? }
 */
export function drawThumbnail(ctx, frame, colorway, box) {
  const model = buildFrameModel(frame, colorway);
  const view = box.view === 'three-quarter' ? 'three-quarter' : 'front';
  const proj = viewProjector(model, view, box);
  const backdrop = box.backdrop || 'none';
  if (backdrop !== 'none') drawBackdrop(ctx, box, backdrop);
  drawFrameModel(ctx, model, proj, {
    lensMode: backdrop === 'paper' ? 'multiply' : 'glass',
    shadow: box.shadow ?? backdrop === 'paper',
    shadowAlpha: 0.32, thumb: true, patterns: box.patterns, reflections: true,
    sweep: box.sweep ?? null, alpha: box.alpha ?? 1,
  });
  return proj;
}

function drawBackdrop(ctx, box, kind) {
  ctx.save();
  if (kind === 'paper') {
    const g = ctx.createLinearGradient(box.x, box.y, box.x, box.y + box.h);
    g.addColorStop(0, '#F3EEE5'); g.addColorStop(1, '#E3DBCC');
    ctx.fillStyle = g; ctx.fillRect(box.x, box.y, box.w, box.h);
  } else {
    ctx.fillStyle = '#15130F'; ctx.fillRect(box.x, box.y, box.w, box.h);
    const cx = box.x + box.w / 2, cy = box.y + box.h * 0.46, r = Math.max(box.w, box.h) * 0.62;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, 'rgba(236,229,216,0.13)'); g.addColorStop(0.45, 'rgba(236,229,216,0.05)'); g.addColorStop(1, 'rgba(236,229,216,0)');
    ctx.fillStyle = g; ctx.fillRect(box.x, box.y, box.w, box.h);
  }
  ctx.restore();
}

/* ================================================================== SVG */

const f2 = (v) => (Math.round(v * 100) / 100).toString();
function svgPath(P, off, n, closed = true, reverse = false) {
  let s = '';
  for (let k2 = 0; k2 < n; k2++) {
    const i = reverse ? n - 1 - k2 : k2;
    s += (k2 ? 'L' : 'M') + f2(P[2 * (off + i)]) + ' ' + f2(P[2 * (off + i) + 1]);
  }
  return s + (closed ? 'Z' : '');
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * Standalone SVG of the frame in millimetres (viewBox units = mm at 1 px/mm unless opts.pxPerMm).
 * opts: { view: 'front'|'three-quarter', strokeOnly: bool, stroke: 'currentColor', strokeWidth }
 */
export function frameToSVG(frame, colorway, opts = {}) {
  const model = buildFrameModel(frame, colorway);
  const g = model.geom;
  const view = opts.view === 'three-quarter' ? 'three-quarter' : 'front';
  const k = opts.pxPerMm || 2;
  const W = (g.FTW + (view === 'three-quarter' ? 70 : 12)) * k, H = (g.yMax - g.yMin + 16) * k;
  const proj = viewProjector(model, view, { x: 0, y: 0, w: W, h: H, pxPerMm: k });
  const P = proj.project(g.buf3);
  const parts = model.parts;
  const outers = parts.filter((p) => p.role === 'outer'), holes = parts.filter((p) => p.role === 'hole'), lenses = parts.filter((p) => p.role === 'lens');
  const wires = parts.filter((p) => p.role === 'wire' || p.role === 'nylon');
  const id = `ooo${hashString(model.id + model.colorwayId + view + (opts.strokeOnly ? 's' : 'f')).toString(36)}`;
  const label = frame.name && (frame.name.en || frame.name.ar) ? esc(frame.name.en || frame.name.ar) : esc(model.id);
  const head = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f2(W)} ${f2(H)}" width="${f2(W)}" height="${f2(H)}" role="img" aria-label="${label}">`;
  const temples = [];
  if (proj.temples) {
    for (const s of ['L', 'R']) {
      const rib = proj.temples[s], Q = proj.project(rib.pts), n = rib.n;
      let d = ''; for (let i = 0; i < n; i++) d += (i ? 'L' : 'M') + f2(Q[2 * i]) + ' ' + f2(Q[2 * i + 1]);
      for (let i = n - 1; i >= 0; i--) d += 'L' + f2(Q[2 * (n + i)]) + ' ' + f2(Q[2 * (n + i) + 1]);
      temples.push(d + 'Z');
    }
  }
  if (opts.strokeOnly) {
    const sc = opts.stroke || 'currentColor', sw = opts.strokeWidth || 1.5;
    let body = `<g fill="none" stroke="${sc}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round">`;
    for (const t of temples) body += `<path d="${t}" opacity=".5"/>`;
    for (const p of outers) { // silhouette runs only
      let d = '', open = false;
      for (let i = 0; i < p.n; i++) {
        const j = (i + 1) % p.n;
        if (p.mask[i]) { if (!open) { d += `M${f2(P[2 * (p.off + i)])} ${f2(P[2 * (p.off + i) + 1])}`; open = true; } d += `L${f2(P[2 * (p.off + j)])} ${f2(P[2 * (p.off + j) + 1])}`; } else open = false;
      }
      if (d) body += `<path d="${d}"/>`;
    }
    for (const h of holes) body += `<path d="${svgPath(P, h.off, h.n)}"/>`;
    if (!holes.length) for (const l of lenses) body += `<path d="${svgPath(P, l.off, l.n)}" opacity="${outers.length ? 0.6 : 1}"/>`;
    for (const w of wires) body += `<path d="${svgPath(P, w.off, w.n, !!w.closed)}" stroke-width="${f2(Math.max(sw * 0.8, w.width * k * 0.5))}"/>`;
    return `${head}${body}</g></svg>`;
  }
  const cw = model.cw, L = cw.lens, fr = cw.frame;
  const A0 = parts.find((p) => p.name === 'anchors').off;
  const yT = P[2 * (A0 + 7) + 1], yB = P[2 * (A0 + 8) + 1];
  let defs = `<defs><linearGradient id="${id}l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${rgba(L.tint, L.clear ? 0.08 : 0.14 + 0.84 * L.opacityTop)}"/><stop offset="1" stop-color="${rgba(L.tint, L.clear ? 0.08 : 0.14 + 0.84 * L.opacityBottom)}"/></linearGradient>`;
  defs += `<linearGradient id="${id}m" gradientUnits="userSpaceOnUse" x1="0" y1="${f2(yT)}" x2="0" y2="${f2(yB)}">${metalStops(fr.metal, fr.finish).map(([t, c]) => `<stop offset="${t}" stop-color="${c}"/>`).join('')}</linearGradient>`;
  defs += `<linearGradient id="${id}s" gradientUnits="userSpaceOnUse" x1="0" y1="${f2(yT)}" x2="0" y2="${f2(yB)}"><stop offset="0" stop-color="#FFF8EE" stop-opacity=".18"/><stop offset=".3" stop-color="#FFF8EE" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></linearGradient>`;
  let fill = rgba(fr.base, fr.opacity);
  if (fr.pattern === 'tortoise' || fr.pattern === 'horn' || fr.pattern === 'marble') {
    const a = parseColor(fr.accent || (fr.pattern === 'marble' ? '#E6DFD2' : '#9A5B2A')), b = parseColor(fr.base);
    defs += `<filter id="${id}t" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${fr.pattern === 'marble' ? '0.02 0.08' : '0.045 0.03'}" numOctaves="4" seed="${model.seed}"/>` +
      `<feColorMatrix type="matrix" values="0 0 0 ${f2((a[0] - b[0]) / 255 * 3)} ${f2(b[0] / 255 - (a[0] - b[0]) / 255)}  0 0 0 ${f2((a[1] - b[1]) / 255 * 3)} ${f2(b[1] / 255 - (a[1] - b[1]) / 255)}  0 0 0 ${f2((a[2] - b[2]) / 255 * 3)} ${f2(b[2] / 255 - (a[2] - b[2]) / 255)}  0 0 0 0 1"/><feComposite in2="SourceGraphic" operator="in"/></filter>`;
    fill = rgba(fr.base);
  }
  let maskHoles = '';
  if (holes.length) {
    defs += `<mask id="${id}h" maskUnits="userSpaceOnUse" x="0" y="0" width="${f2(W)}" height="${f2(H)}"><rect width="${f2(W)}" height="${f2(H)}" fill="#fff"/>${holes.map((h) => `<path d="${svgPath(P, h.off, h.n)}" fill="#000"/>`).join('')}</mask>`;
    maskHoles = ` mask="url(#${id}h)"`;
  }
  defs += '</defs>';
  let body = '';
  const tempFill = g.temple.kind === 'metal' ? `url(#${id}m)` : fill;
  for (const t of temples) body += `<path d="${t}" fill="${tempFill}"/>`;
  for (const l of lenses) body += `<path d="${svgPath(P, l.off, l.n)}" fill="url(#${id}l)"/>`;
  if (outers.length) {
    const d = outers.map((p) => svgPath(P, p.off, p.n)).join('');
    body += `<g${maskHoles}><path d="${d}" fill="${fill}" fill-rule="nonzero"/>`;
    if (fr.pattern === 'tortoise' || fr.pattern === 'horn' || fr.pattern === 'marble') body += `<path d="${d}" fill="#fff" filter="url(#${id}t)" opacity=".85"/>`;
    body += `<path d="${d}" fill="url(#${id}s)"/></g>`;
  }
  for (const w of wires) {
    if (w.role === 'nylon') { body += `<path d="${svgPath(P, w.off, w.n, false)}" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="${f2(w.width * k)}"/>`; continue; }
    const d = svgPath(P, w.off, w.n, !!w.closed);
    body += `<path d="${d}" fill="none" stroke="${rgba(shade(fr.metal, -0.55))}" stroke-width="${f2(w.width * k)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    body += `<path d="${d}" fill="none" stroke="url(#${id}m)" stroke-width="${f2(w.width * k * 0.74)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  // soft 115° lens streak
  for (const l of lenses) body += `<path d="${svgPath(P, l.off, l.n)}" fill="none" stroke="#FFF8EE" stroke-opacity=".22" stroke-width="${f2(0.35 * k)}"/>`;
  return `${head}${defs}${body}</svg>`;
}

/** Convenience: every family's outline with its boxed dims (render-lab QA). */
export function familyOutlines(A = 50, samples = 96) {
  return SHAPES.map((s) => { const p = { ...LENS_BASE, ...FAMILY_DEFAULTS[s] }; const B = A * p.aspect; const pts = lensOutline(p, A, B, samples); return { shape: s, A, B, pts, measured: measureLens(pts) }; });
}

/**
 * Pure: the boxing numbers of the lens this renderer DRAWS for a catalog frame (A, B, ED, depthRatio, …).
 * For parametric demo frames the drawn outline is the product, so these are the values the recommender
 * should score (e.g. the high-Rx ED gates, 01b D10). engine/* may not import render/*, so the catalog
 * should store them (fit.effectiveDiameter) — see tests/frames.test.js "engine ED matches the drawn lens".
 */
export function lensMetricsForFrame(frame, samples = 256) {
  const d = frameDims(frame);
  return measureLens(lensOutline(lensParams(frame), d.A, d.B, samples));
}
