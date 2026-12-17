/**
 * render/effects.js — Triple O's FaceFit
 * Colour maths, cached offscreen material tiles (tortoise / marble / horn / grain),
 * contact-shadow sprites, lens tint + reflection helpers and small easing utilities.
 *
 * Importing this module never touches the DOM. Canvases are created lazily through
 * makeCanvas(), which prefers OffscreenCanvas, then document.createElement('canvas'),
 * then a factory injected with setCanvasFactory() (Node tests). When no canvas can be
 * made, every generator returns null and callers fall back to flat colours.
 */

import { OOO, markPaths } from '../app/ui/ooo.js';

/* ------------------------------------------------------------------ canvas factory */

let canvasFactory = null;
/** Inject a canvas factory (w, h) => canvas-like object. Used by headless tests. */
export function setCanvasFactory(fn) { canvasFactory = typeof fn === 'function' ? fn : null; }

export function makeCanvas(w, h) {
  w = Math.max(1, Math.ceil(w)); h = Math.max(1, Math.ceil(h));
  try {
    if (canvasFactory) return canvasFactory(w, h);
    if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
    if (typeof document !== 'undefined' && document.createElement) {
      const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
    }
  } catch { /* fall through */ }
  return null;
}

/* ------------------------------------------------------------------ colour */

const NAMED = { white: [255, 255, 255, 1], black: [0, 0, 0, 1], transparent: [0, 0, 0, 0] };
const colourCache = new Map();

/** Parse #rgb, #rgba, #rrggbb, #rrggbbaa, rgb(), rgba() → [r, g, b, a] (0–255, a 0–1). */
export function parseColor(c, fallback = [128, 128, 128, 1]) {
  if (Array.isArray(c)) return [c[0], c[1], c[2], c[3] ?? 1];
  if (typeof c !== 'string') return fallback.slice();
  const hit = colourCache.get(c);
  if (hit) return hit.slice();
  let out = null;
  const s = c.trim().toLowerCase();
  if (NAMED[s]) out = NAMED[s].slice();
  else if (s[0] === '#') {
    let h = s.slice(1);
    if (h.length === 3 || h.length === 4) h = [...h].map((ch) => ch + ch).join('');
    if (/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(h)) {
      out = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16),
        h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
    }
  } else {
    const m = s.match(/^rgba?\(([^)]+)\)$/);
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      if (p.length >= 3 && p.slice(0, 3).every(Number.isFinite)) out = [p[0], p[1], p[2], Number.isFinite(p[3]) ? p[3] : 1];
    }
  }
  if (!out) return fallback.slice();
  colourCache.set(c, out);
  return out.slice();
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export { clamp };
const c255 = (v) => clamp(Math.round(v), 0, 255);

export function rgba(c, a) {
  const p = parseColor(c);
  const al = a === undefined ? p[3] : a;
  return `rgba(${c255(p[0])},${c255(p[1])},${c255(p[2])},${+clamp(al, 0, 1).toFixed(4)})`;
}
/** Linear mix of two colours (t = 0 → a, 1 → b). Alpha mixes too. */
export function mix(a, b, t) {
  const p = parseColor(a), q = parseColor(b);
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t, p[3] + (q[3] - p[3]) * t];
}
/** k < 0 darkens toward black, k > 0 lightens toward white. */
export function shade(c, k) {
  const p = parseColor(c);
  const t = k < 0 ? [0, 0, 0] : [255, 255, 255];
  const a = Math.abs(k);
  return [p[0] + (t[0] - p[0]) * a, p[1] + (t[1] - p[1]) * a, p[2] + (t[2] - p[2]) * a, p[3]];
}
/** Relative luminance 0..1 (sRGB, approximate). */
export function luma(c) {
  const p = parseColor(c);
  return (0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]) / 255;
}
/**
 * Beer-Lambert-like multiply colour for a lens: mix(white, tint, opacity).
 * Drawn with globalCompositeOperation = 'multiply', white = no change.
 */
export function mixWhite(tint, opacity) {
  const p = parseColor(tint);
  const o = clamp(opacity, 0, 1);
  return `rgb(${c255(255 - o * (255 - p[0]))},${c255(255 - o * (255 - p[1]))},${c255(255 - o * (255 - p[2]))})`;
}

/* ------------------------------------------------------------------ easing */

/** CSS cubic-bezier(x1, y1, x2, y2) as a function of t ∈ [0, 1]. */
export function cubicBezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t) => ((ax * t + bx) * t + cx) * t;
  const sy = (t) => ((ay * t + by) * t + cy) * t;
  const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i++) {
      const e = sx(t) - x;
      if (Math.abs(e) < 1e-5) break;
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    if (t < 0 || t > 1 || Math.abs(sx(t) - x) > 1e-3) { // bisection fallback
      let lo = 0, hi = 1; t = x;
      for (let i = 0; i < 24; i++) { const v = sx(t); if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; }
    }
    return sy(t);
  };
}
/** Motion tokens from 03 §4.3. */
export const EASE = {
  drop: cubicBezier(0.3, 1.4, 0.5, 1),
  couture: cubicBezier(0.16, 1, 0.3, 1),
  iris: cubicBezier(0.7, 0, 0.2, 1),
  standard: cubicBezier(0.4, 0, 0.2, 1),
};
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ------------------------------------------------------------------ seeded noise */

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashString(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Periodic value noise on a px × py lattice (tiles seamlessly; px ≠ py gives an anisotropic grain). */
function makePeriodicNoise(seed, px, py = px) {
  const rnd = mulberry32(seed);
  const grid = new Float32Array(px * py);
  for (let i = 0; i < grid.length; i++) grid[i] = rnd();
  return (x, y) => { // x, y in lattice units
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const x0 = ((xi % px) + px) % px, y0 = ((yi % py) + py) % py;
    const x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = grid[y0 * px + x0], b = grid[y0 * px + x1];
    const c = grid[y1 * px + x0], d = grid[y1 * px + x1];
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
}
/** fbm over periodic octaves: u, v ∈ [0, 1) tile coordinates. */
function makeFbm(seed, basePx, octaves, basePy = basePx) {
  const layers = [];
  for (let o = 0; o < octaves; o++) layers.push({ n: makePeriodicNoise(seed + o * 1013, basePx << o, basePy << o), px: basePx << o, py: basePy << o });
  return (u, v) => {
    let sum = 0, amp = 0.5, norm = 0;
    for (let o = 0; o < layers.length; o++) {
      const L = layers[o];
      sum += amp * L.n(u * L.px, v * L.py); norm += amp; amp *= 0.5;
    }
    return sum / norm;
  };
}

/* ------------------------------------------------------------------ material tiles */

const tileCache = new Map();
export const TILE_PX = 256;          // tile edge in px
export const TILE_MM = 44;           // the tile covers 44 mm of acetate: blotches ~3–12 mm

function rampColor(stops, t, out) {
  // stops: [[t, [r,g,b]], …] sorted
  if (t <= stops[0][0]) { const c = stops[0][1]; out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; return out; }
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i - 1], [t1, c1] = stops[i];
      const k = (t - t0) / (t1 - t0 || 1), s = k * k * (3 - 2 * k);
      out[0] = c0[0] + (c1[0] - c0[0]) * s; out[1] = c0[1] + (c1[1] - c0[1]) * s; out[2] = c0[2] + (c1[2] - c0[2]) * s;
      return out;
    }
  }
  const c = stops[stops.length - 1][1]; out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; return out;
}

function paintTile(kind, base, accent, seed) {
  const size = TILE_PX;
  const cv = makeCanvas(size, size);
  if (!cv) return null;
  const g = cv.getContext('2d');
  if (!g || typeof g.createImageData !== 'function') return null;
  const img = g.createImageData(size, size);
  const d = img.data;
  const B = parseColor(base), A = parseColor(accent || (kind === 'marble' ? '#e9e3d6' : '#9A5B2A'));
  const warp = makeFbm(seed ^ 0x9e37, 3, 3);
  const warp2 = makeFbm(seed ^ 0x51ed, 3, 3);
  const main = kind === 'tortoise' ? makeFbm(seed, 5, 4, 8) : makeFbm(seed, 4, 4);    // tortoise: streaks ~9 × 5.5 mm
  const cloud = makeFbm(seed ^ 0x7777, 3, 3, 5);
  const fine = makeFbm(seed ^ 0xabc, 16, 2);
  const col = [0, 0, 0];
  let stops;
  if (kind === 'tortoise') {
    // havana: mostly deep brown, translucent amber clouds, rare honey flecks
    const deep = shade(B, -0.55), amber = mix(B, A, 0.55), honey = shade(A, 0.16);
    stops = [[0.0, deep], [0.36, deep], [0.52, B], [0.66, amber], [0.8, A], [0.93, honey], [1, honey]];
  } else if (kind === 'horn') {
    stops = [[0, shade(B, -0.4)], [0.4, B], [0.6, mix(B, A, 0.5)], [0.85, A], [1, shade(A, 0.2)]];
  } else if (kind === 'marble') {
    stops = [[0, B], [0.55, mix(B, A, 0.25)], [0.8, mix(B, A, 0.7)], [1, A]];
  } else { // grain
    stops = [[0, shade(B, -0.08)], [1, shade(B, 0.08)]];
  }
  stops = stops.map(([t, c]) => [t, [c[0], c[1], c[2]]]);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let t;
      if (kind === 'tortoise' || kind === 'horn') {
        // domain-warped fbm, stretched along a diagonal grain like real havana acetate
        const wx = warp(u, v) - 0.5, wy = warp2(u, v) - 0.5;
        const uu = u + 0.3 * wx, vv = v + 0.3 * wy;
        let n = main(uu, vv);
        if (kind === 'tortoise') n = 0.62 * n + 0.38 * cloud(uu, vv);
        n = kind === 'tortoise' ? clamp((n - 0.5) * 2.1 + 0.46, 0, 1) : clamp((n - 0.5) * 1.6 + 0.5, 0, 1);
        const f = fine(u, v);
        t = clamp(n + (f - 0.5) * 0.08, 0, 1);
        if (kind === 'tortoise' && f < 0.18) t *= 0.6; // dark specks
      } else if (kind === 'marble') {
        const w = warp(u, v) * 3.2 + warp2(u, v) * 1.6;
        const s = Math.abs(Math.sin((u * 2 + v) * Math.PI * 2 + w * Math.PI * 2));
        t = clamp(Math.pow(1 - s, 5) * 1.2 + (main(u, v) - 0.5) * 0.5 + 0.2, 0, 1);
      } else {
        t = fine(u, v);
      }
      rampColor(stops, t, col);
      const i = (y * size + x) * 4;
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return cv;
}

/** Cached material tile canvas (TILE_PX², seamless) or null when no canvas is available. */
export function materialTile(kind, base, accent, seed = 7) {
  const key = `${kind}|${base}|${accent}|${seed}`;
  if (tileCache.has(key)) return tileCache.get(key);
  let tile = null;
  try { tile = paintTile(kind, base, accent, seed); } catch { tile = null; }
  tileCache.set(key, tile);
  return tile;
}

const patternCache = new WeakMap(); // ctx → Map(key → CanvasPattern)
/**
 * Pattern for a material tile mapped into frame millimetres by `affine`
 * ([a, b, c, d, e, f]: screen = [a c e; b d f]·[xMm, yMm, 1], model y up).
 * Returns null if patterns are unsupported (the caller then uses a flat colour).
 */
export function materialPattern(ctx, kind, base, accent, seed, affine) {
  const tile = materialTile(kind, base, accent, seed);
  if (!tile || !ctx || typeof ctx.createPattern !== 'function') return null;
  let m = patternCache.get(ctx);
  if (!m) { m = new Map(); patternCache.set(ctx, m); }
  const key = `${kind}|${base}|${accent}|${seed}`;
  let pat = m.get(key);
  if (pat === undefined) {
    try { pat = ctx.createPattern(tile, 'repeat'); } catch { pat = null; }
    m.set(key, pat);
  }
  if (!pat) return null;
  if (affine && typeof pat.setTransform === 'function' && typeof DOMMatrix === 'function') {
    const k = TILE_MM / TILE_PX;
    const [a, b, c, d, e, f] = affine;
    // tile px → mm (y flipped because model y is up), then mm → screen
    try { pat.setTransform(new DOMMatrix([a * k, b * k, -c * k, -d * k, e, f])); } catch { /* ignore */ }
  }
  return pat;
}

/* ------------------------------------------------------------------ shadow sprite */

const shadowCache = new Map();
/**
 * Soft contact-shadow sprite for a frame model, pre-rendered once per geometry.
 * Silhouette filled offscreen at x − 10000 with shadowOffsetX = 10000 (Safari has no ctx.filter).
 * Returns { canvas, x0, y1, w, h } in model mm (x0 = left, y1 = top, model y up) or null.
 */
export function shadowSprite(geom, pxPerMm = 3, blurMm = 2.6, lensAlpha = 0.3) {
  const key = `${geom.key}|${pxPerMm}|${blurMm}|${lensAlpha.toFixed(2)}`;
  if (shadowCache.has(key)) return shadowCache.get(key);
  let out = null;
  try {
    const pad = blurMm * 3 + 2;
    const x0 = -geom.FTW / 2 - pad, x1 = geom.FTW / 2 + pad;
    const y1 = geom.yMax + pad, y0 = geom.yMin - pad;
    const w = x1 - x0, h = y1 - y0;
    const cv = makeCanvas(w * pxPerMm, h * pxPerMm);
    const g = cv && cv.getContext('2d');
    if (g) {
      const toPx = (x, y) => [(x - x0) * pxPerMm - 10000, (y1 - y) * pxPerMm];
      g.shadowColor = 'rgba(0,0,0,1)';
      g.shadowBlur = blurMm * pxPerMm;
      g.shadowOffsetX = 10000;
      g.fillStyle = '#000';
      g.beginPath();
      for (const s of geom.outer) polyPath(g, s.pts, toPx, true);
      for (const wv of geom.wires) if (wv.closed) polyPath(g, wv.outline || wv.pts, toPx, true);
      g.fill('nonzero');
      // lenses cast a lighter, tinted shadow
      g.globalAlpha = lensAlpha;
      g.beginPath();
      polyPath(g, geom.lens.R, toPx, true); polyPath(g, geom.lens.L, toPx, true);
      g.fill();
      // wires (bridge, pad arms) as thick strokes
      g.globalAlpha = 1;
      g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#000';
      for (const wv of geom.wires) {
        if (wv.closed) continue;
        g.lineWidth = Math.max(1, wv.width * pxPerMm * 1.2);
        g.beginPath(); polyPath(g, wv.pts, toPx, false); g.stroke();
      }
      out = { canvas: cv, x0, y1, w, h };
    }
  } catch { out = null; }
  shadowCache.set(key, out);
  return out;
}

function polyPath(g, pts, toPx, closed) {
  const n = pts.length >> 1;
  if (n < 2) return;
  let p = toPx(pts[0], pts[1]);
  g.moveTo(p[0], p[1]);
  for (let i = 1; i < n; i++) { p = toPx(pts[2 * i], pts[2 * i + 1]); g.lineTo(p[0], p[1]); }
  if (closed) g.closePath();
}

/* ------------------------------------------------------------------ effects config */

/**
 * Effects configuration consumed by render/tryon.js and drawFrameModel().
 * quality 'lite' (F5 low-FPS mode) switches off patterns, the sweep and the shadow blur.
 */
export function createEffects(opts = {}) {
  const lite = opts.quality === 'lite';
  return {
    quality: lite ? 'lite' : 'high',
    patterns: opts.patterns ?? !lite,
    reflections: opts.reflections ?? true,
    shadow: opts.shadow ?? !lite,
    sweep: opts.sweep ?? !lite,
    bevel: opts.bevel ?? true,
    shadowAlpha: opts.shadowAlpha ?? 0.24,          // 0.18–0.28 per 02 §5.4
    reflectionAlpha: opts.reflectionAlpha ?? null,  // null = auto (sun 0.10–0.25, clear 0.05)
  };
}

/** Lens reflection strength per 02 §5.4: sun 0.10–0.25, clear ≈ 0.05; mirrors stronger. */
export function reflectionStrength(lens, override) {
  if (override != null) return override;
  if (!lens || lens.clear) return 0.045;
  const o = ((lens.opacityTop ?? 0.7) + (lens.opacityBottom ?? 0.7)) / 2;
  return clamp(0.10 + 0.15 * o, 0.10, 0.25) + (lens.mirror ? 0.1 : 0);
}

/** Normalise the colourway lens mirror field: null | '#hex' | { color, strength }. */
export function mirrorOf(lens) {
  const m = lens && lens.mirror;
  if (!m) return null;
  if (typeof m === 'string') return { color: m, strength: 0.55 };
  if (typeof m === 'object' && m.color) return { color: m.color, strength: clamp(m.strength ?? 0.55, 0, 1) };
  return null;
}

/** Scene adaptation: face luma (0–255) → multiplier for highlights and the contact shadow. */
export function sceneLight(pixels) {
  const L = pixels && Number.isFinite(pixels.faceLuma) ? pixels.faceLuma : 140;
  return clamp(L / 140, 0.55, 1.2);
}

/* ------------------------------------------------------------------ brand mark */

/**
 * The real Triple O's mark (assets/brand/ooo-mark.svg, the MEASURED master of app/ui/ooo.js): three thin O's
 * (stroke 0.054 D, gap 0.205 D), O1/O3 cut by a horizontal slit 0.238 D high that sits 0.033 D below their centre,
 * O2 by a centred vertical slit. Filled flat-cut halves (no masks). Drawn centred at (cx, cy) with height h (px).
 */
export function drawMark(ctx, cx, cy, h, color = '#F5F1E9') {
  const x0 = cx - (OOO.aspect * h) / 2, y0 = cy - h / 2;
  ctx.save();
  ctx.fillStyle = color;
  const P2 = typeof Path2D === 'function' ? Path2D : null;
  if (P2) for (const d of markPaths(h, x0, y0)) ctx.fill(new P2(d));
  ctx.restore();
}

/**
 * Lens tint for a TRANSPARENT overlay canvas stacked on a <video>: blend modes cannot reach the video,
 * so multiply is approximated by source-over. For a neutral tint this is exact (black at alpha 1 − T);
 * for a coloured tint the colour term is fitted around mid-grey. T = mix(white, tint, opacity).
 */
export function overlayTint(tint, opacity) {
  const p = parseColor(tint), o = clamp(opacity, 0, 1);
  const T = [0, 1, 2].map((i) => 1 - o * (1 - p[i] / 255));
  const tMin = Math.min(T[0], T[1], T[2]);
  const a = 1 - tMin;
  if (a < 1e-3) return 'rgba(0,0,0,0)';
  const c = T.map((t) => clamp((0.5 * (t - tMin)) / a, 0, 1) * 255);
  return `rgba(${c255(c[0])},${c255(c[1])},${c255(c[2])},${+a.toFixed(4)})`;
}
