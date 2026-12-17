/**
 * app/ui/ooo.js — the OOO reference geometry (docs/03a §1.7 D, verbatim; unit-tested in tests/ooo.test.js).
 * PURE: no DOM, no globals. D = outer Ø of one O.
 *
 * MASTER = the owner's artwork (assets/brand/ooo-logo-original.png), MEASURED (03a §1.2 audit; T-30 / DX90):
 *   stroke 0.054 D · slit 0.238 D (flat cuts) · O-to-O gap 0.205 D (pitch 1.205 D, mark 3.41 D wide) ·
 *   the eye O's (O1 / O3, horizontal slit) carry their slit 0.033 D BELOW the O's centre, so the upper arc — the lid —
 *   is the heavier half; the midline O (O2, vertical slit) is centred. ® at O3 centre + (0.386 D, −0.744 D), Ø 0.13 D.
 *   At D 100: stroke 5.4, slit 23.8, gap 20.5, centres x 50 / 170.5 / 291, H cuts at y 41.4 / 65.2.
 *   Overlay IoU against the PNG ink: see verify/shots/experience-r2/logo-iou.json (tools: scratch fit, 03a §1.2).
 * Used by app/ui/components.js (DOM/SVG builders), the reticle (S3/S4) and the share card (canvas Path2D).
 */
export const OOO = Object.freeze({ stroke: 0.054, slit: 0.238, gap: 0.205, pitch: 1.205, aspect: 3.41, slitOffset: 0.033,
  reg: Object.freeze({ d: 0.13, dx: 0.386, dy: -0.744 }) });           // ® Ø and centre offset from O3 centre, in D
export const oStroke = (D) => Math.max(1.5, OOO.stroke * D);        // CSS px; "small cut" below D ≈ 27.8
const f = (n) => { const s = (Math.round(n * 1000) / 1000).toFixed(3).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };

/** Two filled half-shapes of one slit O, exact flat cuts (the geometry of assets/brand/ooo-mark*.svg).
 *  axis 'h' = slit horizontal (gaps at 3 & 9 o'clock), 'v' = vertical (gaps at 12 & 6).
 *  offset = where the slit's centre line sits, in px from the O's centre (+ = down for 'h', + = right for 'v'):
 *  the master eye O is offset 0.033 D down, the midline O is centred.
 *  reg = Off-Register shear in px along the slit (half A +reg, half B -reg). */
export function oHalves(cx, cy, D, { axis = 'h', w = OOO.stroke * D, slit = OOO.slit * D, reg = 0, offset = axis === 'h' ? OOO.slitOffset * D : 0 } = {}) {
  const R = D / 2, ri = R - w, h = slit / 2;
  if (axis === 'h') {
    const a = cx + reg, b = cx - reg, yA = cy + offset - h, yB = cy + offset + h;   // the two flat cuts
    const oA = Math.sqrt(R * R - (yA - cy) ** 2), iA = Math.sqrt(Math.max(0, ri * ri - (yA - cy) ** 2));
    const oB = Math.sqrt(R * R - (yB - cy) ** 2), iB = Math.sqrt(Math.max(0, ri * ri - (yB - cy) ** 2));
    return [
      `M${f(a - oA)} ${f(yA)}A${f(R)} ${f(R)} 0 0 1 ${f(a + oA)} ${f(yA)}L${f(a + iA)} ${f(yA)}A${f(ri)} ${f(ri)} 0 0 0 ${f(a - iA)} ${f(yA)}Z`,
      `M${f(b - oB)} ${f(yB)}A${f(R)} ${f(R)} 0 0 0 ${f(b + oB)} ${f(yB)}L${f(b + iB)} ${f(yB)}A${f(ri)} ${f(ri)} 0 0 1 ${f(b - iB)} ${f(yB)}Z`];
  }
  if (offset) {
    const a = cy - reg, b = cy + reg, xA = cx + offset - h, xB = cx + offset + h;
    const oA = Math.sqrt(R * R - (xA - cx) ** 2), iA = Math.sqrt(Math.max(0, ri * ri - (xA - cx) ** 2));
    const oB = Math.sqrt(R * R - (xB - cx) ** 2), iB = Math.sqrt(Math.max(0, ri * ri - (xB - cx) ** 2));
    return [
      `M${f(xA)} ${f(a - oA)}A${f(R)} ${f(R)} 0 0 0 ${f(xA)} ${f(a + oA)}L${f(xA)} ${f(a + iA)}A${f(ri)} ${f(ri)} 0 0 1 ${f(xA)} ${f(a - iA)}Z`,
      `M${f(xB)} ${f(b - oB)}A${f(R)} ${f(R)} 0 0 1 ${f(xB)} ${f(b + oB)}L${f(xB)} ${f(b + iB)}A${f(ri)} ${f(ri)} 0 0 0 ${f(xB)} ${f(b - iB)}Z`];
  }
  const xo = Math.sqrt(R * R - h * h), xi = Math.sqrt(ri * ri - h * h);
  const a = cy - reg, b = cy + reg;
  return [
    `M${f(cx - h)} ${f(a - xo)}A${f(R)} ${f(R)} 0 0 0 ${f(cx - h)} ${f(a + xo)}L${f(cx - h)} ${f(a + xi)}A${f(ri)} ${f(ri)} 0 0 1 ${f(cx - h)} ${f(a - xi)}Z`,
    `M${f(cx + h)} ${f(b - xo)}A${f(R)} ${f(R)} 0 0 1 ${f(cx + h)} ${f(b + xo)}L${f(cx + h)} ${f(b + xi)}A${f(ri)} ${f(ri)} 0 0 0 ${f(cx + h)} ${f(b - xi)}Z`];
}

/** The mark laid out from its top-left corner; D = outer Ø of one O. */
export function markLayout(D, x0 = 0, y0 = 0) {
  const p = OOO.pitch * D, cy = y0 + D / 2;
  return { D, w: oStroke(D), slit: OOO.slit * D, slitOffset: OOO.slitOffset * D, gap: OOO.gap * D, pitch: p, width: OOO.aspect * D, height: D,
    centres: [[x0 + D / 2, cy], [x0 + D / 2 + p, cy], [x0 + D / 2 + 2 * p, cy]], axes: ['h', 'v', 'h'] };
}

export function markPaths(D, x0 = 0, y0 = 0, { w = OOO.stroke * D } = {}) {
  const m = markLayout(D, x0, y0);
  return m.centres.flatMap(([x, y], i) => oHalves(x, y, D, { axis: m.axes[i], w }));
}

/** ® placement for a mark whose top-left is (x0, y0). */
export function regMark(D, x0 = 0, y0 = 0) {
  const m = markLayout(D, x0, y0), [cx3, cy3] = m.centres[2];
  return { cx: cx3 + OOO.reg.dx * D, cy: cy3 + OOO.reg.dy * D, d: OOO.reg.d * D };
}

/** LOCK reticle from live landmarks (view px, same mirroring as the video). */
export function reticleFromEyes(irisA, irisB, bridge6, { yawGain = 3, clamp = 0.085 } = {}) {
  let A = irisA, B = irisB; if (A.x > B.x) [A, B] = [B, A];
  const ux = B.x - A.x, uy = B.y - A.y, pd = Math.hypot(ux, uy);
  if (!(pd > 0) || !bridge6) return null;
  const s0 = ((bridge6.x - A.x) * ux + (bridge6.y - A.y) * uy) / (pd * pd) - 0.5;   // 0 = bridge centred between pupils
  const yawShift = Math.max(-clamp, Math.min(clamp, s0 * yawGain));
  return { A, B, pd, D: pd / (2 * OOO.pitch), axisDeg: Math.atan2(uy, ux) * 180 / Math.PI, yawShift };
}

/** What to draw. Axis: the true eye-line angle, quantised to 0 inside a ±detentDeg visual detent.
 *  O2: the (gained) yaw read-out, pinned to the centre while the ENGINE's yaw gate passes (frontal = !quality.reject.includes('yaw')).
 *  exact === true means the canonical mark is drawn on the face. */
export function reticleView(r, { frontal = false, detentDeg = 2.5 } = {}) {
  if (!r) return null;
  const level = Math.abs(r.axisDeg) <= detentDeg, axisDeg = level ? 0 : r.axisDeg;
  const mx = (r.A.x + r.B.x) / 2, my = (r.A.y + r.B.y) / 2;
  const t = axisDeg * Math.PI / 180, ux = Math.cos(t), uy = Math.sin(t), half = r.pd / 2;
  const A = { x: mx - ux * half, y: my - uy * half }, B = { x: mx + ux * half, y: my + uy * half };
  const s = frontal ? 0 : r.yawShift;
  const M = { x: mx + ux * s * r.pd, y: my + uy * s * r.pd };
  return { D: r.D, axisDeg, centres: [A, M, B], exact: level && s === 0 };
}

/** Ghost target inside the aperture (view px). */
export function reticleTarget(ap, { liveD = null, liveDistMm = null, targetDistMm = 425 } = {}) {
  let D = liveD && liveDistMm ? liveD * liveDistMm / targetDistMm : 0.14 * ap.D;
  D = Math.max(0.10 * ap.D, Math.min(0.20 * ap.D, D));
  const y = ap.cy - 0.08 * ap.D, p = OOO.pitch * D;
  return { D, axisDeg: 0, centres: [{ x: ap.cx - p, y }, { x: ap.cx, y }, { x: ap.cx + p, y }] };
}

/** Bezel ticks hidden by the aperture's vertical slit (72 ticks, index 0 at 12 o'clock). */
export function bezelTickHidden(i, apD) { const r = apD / 2 + 6; return Math.abs(Math.sin(i * 5 * Math.PI / 180)) * r < OOO.slit * apD / 2 + 1; }

// ── Additions (UI owner): pure helpers built on the geometry above ────────────────────────────

/** viewBox + paths for the signature lockup (mark + ®) at D; the ® ring is stroked at 0.01 D. */
export function signatureGeometry(D = 100) {
  const top = -0.31 * D;                                    // ooo-mark-r.svg: viewBox 0 -31 341 131 at D 100
  return { viewBox: [0, f(top), f(OOO.aspect * D), f(1.31 * D)].join(' '), width: OOO.aspect * D, height: 1.31 * D,
    paths: markPaths(D), reg: regMark(D), regStroke: 0.01 * D };
}

/** Persona glyph points (docs/03 §3.5): 64 points from 12 o'clock, clockwise on screen (y down), height −1…1. */
export const PERSONA_SHAPES = Object.freeze(['pearl', 'moon', 'tuwaiq', 'palm', 'sail', 'falcon', 'dune']);
export function personaPoints(id, n = 64) {
  const sg = (v) => (v < 0 ? -1 : v > 0 ? 1 : 0);
  const pw = (v, e) => sg(v) * Math.abs(v) ** e;
  const out = [];
  for (let i = 0; i < n; i++) {
    const th = -Math.PI / 2 + 2 * Math.PI * i / n, c = Math.cos(th), s = Math.sin(th);
    let p;
    switch (id) {
      case 'pearl': p = [0.84 * c, s]; break;
      case 'moon': p = [c, s]; break;
      case 'tuwaiq': p = [0.92 * pw(c, 0.5), 0.96 * pw(s, 0.5)]; break;
      case 'palm': p = [0.70 * pw(c, 2 / 3), pw(s, 2 / 3)]; break;
      // y grows downward on screen, so "top" is s < 0: the heart is widest near the TOP (−s), the dune near the base.
      case 'sail': p = [c * (0.92 - 0.18 * s), s]; break;
      case 'falcon': p = [0.88 * pw(c, 1.25), pw(s, 1.25)]; break;
      case 'dune': p = [c * (0.92 + 0.18 * s), s]; break;
      default: p = [c, s];
    }
    out.push(p);
  }
  return out;
}

/** 64-point unit circle, same start and direction as the glyphs (for the Contour Morph). */
export const circlePoints = (n = 64, r = 1) => personaPoints('moon', n).map(([x, y]) => [x * r, y * r]);

/** Index-aligned linear morph between two equal-length point lists. */
export function morphPoints(a, b, t) {
  const n = Math.min(a.length, b.length), out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = [a[i][0] + (b[i][0] - a[i][0]) * t, a[i][1] + (b[i][1] - a[i][1]) * t];
  return out;
}

/** Closed SVG path through points (straight segments; 64 points read as a smooth curve at UI sizes). */
export function closedPath(pts, k = 1, ox = 0, oy = 0) {
  if (!pts || !pts.length) return '';
  let d = `M${f(ox + pts[0][0] * k)} ${f(oy + pts[0][1] * k)}`;
  for (let i = 1; i < pts.length; i++) d += `L${f(ox + pts[i][0] * k)} ${f(oy + pts[i][1] * k)}`;
  return d + 'Z';
}

/**
 * "Your O" (docs/03 §3.6): normalise a contour (engine measure.faceContour → [0,1]² from the top, clockwise)
 * to face height 1 centred at (0,0), start at the topmost point, and apply a 3-tap moving average twice.
 * Visual only — never used for any measurement.
 */
export function yourOPoints(contour) {
  if (!Array.isArray(contour) || contour.length < 8) return null;
  let pts = contour.map(([x, y]) => [x, y]);
  const ys = pts.map((p) => p[1]), xs = pts.map((p) => p[0]);
  const y0 = Math.min(...ys), y1 = Math.max(...ys), h = (y1 - y0) || 1;
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (y0 + y1) / 2;
  pts = pts.map(([x, y]) => [(x - cx) / h, (y - cy) / h]);
  let top = 0; for (let i = 1; i < pts.length; i++) if (pts[i][1] < pts[top][1]) top = i;
  pts = [...pts.slice(top), ...pts.slice(0, top)];
  // keep clockwise-on-screen order (shoelace > 0 with y down)
  let area = 0; for (let i = 0; i < pts.length; i++) { const [x1, y1b] = pts[i], [x2, y2] = pts[(i + 1) % pts.length]; area += x1 * y2 - x2 * y1b; }
  if (area < 0) pts = [pts[0], ...pts.slice(1).reverse()];
  for (let pass = 0; pass < 2; pass++) {
    const n = pts.length;
    pts = pts.map((_, i) => { const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n]; return [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3]; });
  }
  return pts;
}
