/**
 * vision/pixels.js — pixel statistics for engine/quality.js and engine/measure.js (02 §4.2, §4.3).
 *
 *   const px = createPixelSampler({ width: 96, every: 6 });
 *   faceFrame.pixels = px.sample(video, faceFrame)   // { faceLuma, bgLuma, clipped, frameLuma, patches: { templeR: [L,a,b], … } }
 *
 * Every `every`-th call does the work (≈ 1 ms on a 96-px-wide copy); the others return the last result.
 * The camera stream is same-origin, so the canvas is never tainted. Nothing leaves the device.
 * Not produced (need a segmenter, v2): accessoryEyeFrac, lateralFabricFrac (01b D1) — the engine treats them as unknown.
 */
import { FACE_OVAL, OCCLUSION_PATCHES } from '../engine/landmarks.js';

const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const LIN = new Float32Array(256).map((_, i) => lin(i));
/** sRGB (0…255) → CIE L*a*b* (D65). Pure; exported for tests. */
export function rgbToLab(r, g, b) {
  const R = LIN[r | 0], G = LIN[g | 0], B = LIN[b | 0];
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f(X), fy = f(Y), fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
const luma709 = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function createPixelSampler({ width = 96, every = 6 } = {}) {
  let canvas = null, ctx = null, n = 0, last = null;
  const ensure = (w, h) => {
    if (!canvas) {
      canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
      ctx = canvas.getContext('2d', { willReadFrequently: true });
    }
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  };

  function compute(src, faceFrame) {
    const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
    if (!sw || !sh) return null;
    const W = width, H = Math.max(1, Math.round(width * sh / sw));
    ensure(W, H);
    try { ctx.drawImage(src, 0, 0, W, H); } catch { return null; }
    let data;
    try { data = ctx.getImageData(0, 0, W, H).data; } catch { return null; }   // tainted / unavailable → no pixel stats
    let all = 0;
    for (let i = 0; i < data.length; i += 4) all += luma709(data[i], data[i + 1], data[i + 2]);
    const frameLuma = all / (W * H);
    const out = { frameLuma, faceLuma: null, bgLuma: null, clipped: null, patches: null };
    const L = faceFrame && faceFrame.landmarks;
    if (!L) return out;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of FACE_OVAL) { const x = L[3 * i] * W, y = L[3 * i + 1] * H; if (!(x === x && y === y)) return out; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    // inner face box (shrunk 18 %: no hair / background corners), outer = everything beyond the box grown by 10 %
    const w = x1 - x0, h = y1 - y0;
    const ix0 = x0 + 0.18 * w, ix1 = x1 - 0.18 * w, iy0 = y0 + 0.18 * h, iy1 = y1 - 0.18 * h;
    const ox0 = x0 - 0.1 * w, ox1 = x1 + 0.1 * w, oy0 = y0 - 0.1 * h, oy1 = y1 + 0.1 * h;
    let fs = 0, fn = 0, fc = 0, bs = 0, bn = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = 4 * (y * W + x), l = luma709(data[k], data[k + 1], data[k + 2]);
      if (x >= ix0 && x <= ix1 && y >= iy0 && y <= iy1) { fs += l; fn++; if (l >= 250) fc++; }
      else if (x < ox0 || x > ox1 || y < oy0 || y > oy1) { bs += l; bn++; }
    }
    out.faceLuma = fn ? fs / fn : null; out.bgLuma = bn ? bs / bn : null; out.clipped = fn ? fc / fn : null;
    const patches = {};
    for (const [name, idx] of Object.entries(OCCLUSION_PATCHES)) {
      let px = 0, py = 0; for (const i of idx) { px += L[3 * i] * W; py += L[3 * i + 1] * H; }
      px = Math.round(px / idx.length); py = Math.round(py / idx.length);
      let r = 0, g = 0, b = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = px + dx, Y = py + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const k = 4 * (Y * W + X); r += data[k]; g += data[k + 1]; b += data[k + 2]; c++;
      }
      if (c) patches[name] = rgbToLab(r / c, g / c, b / c);
    }
    out.patches = patches;
    return out;
  }

  return {
    sample(src, faceFrame, { force = false } = {}) {
      if (!src) return last;
      if (force || !last || n++ % every === 0) { const r = compute(src, faceFrame); if (r) last = r; }
      return last;
    },
    reset() { last = null; n = 0; },
    get last() { return last; },
  };
}
