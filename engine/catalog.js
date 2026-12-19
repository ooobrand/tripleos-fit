// engine/catalog.js — DEMO parametric catalog + schema validation + derived dimensions.
// PURE ESM: no DOM, no globals, deterministic.
//
// Schema 'ooo.frame/1' (docs/02-tech-architecture.md §8.3), extended with the fit attributes the
// recommender needs (docs/01-fit-science.md §6.1 + docs/01b-fit-science-review.md D15) in `fit`:
//   endpieceWidth, rimTop, rimBottom, bridgeWidthAtPads, topWeight, bridgeVisualWeight, rimVisualWeight,
//   decorativeTemples, springHinge, slimTemples, lowBridgeFit, baseCurve, maxRxRecommended,
//   (optional overrides) cornerRoundness, upsweep, effectiveDiameter.
// Each colourway additionally carries `colourFamily` / `colourValue` (01 §5.2).
// Real products drop in later with geometry.kind 'image' — then `fit.cornerRoundness`, `fit.upsweep`
// and `dims.totalWidth` (measured end-piece to end-piece, D15) become REQUIRED because they can no
// longer be derived from parametric geometry.
//
// Boxing dims are generated consistently: FTW = 2A + DBL + 2·endpieceWidth (01b D15), B = A·aspect.
// All numbers are DEMO values chosen to be realistic for their construction (acetate end-pieces
// 7–10 mm per side, metal 4.5–8 mm, cat-eye wings ≈10 mm) — they are not real SKUs.

import { LENS_ED } from './lens-metrics.js';
import { PRODUCTS } from './products.js';

export const FRAME_SCHEMA = 'ooo.frame/1';

/** Matrix families (01b §B column order). */
export const FAMILIES = Object.freeze(['round', 'oval', 'rectangle', 'square', 'wayfarer', 'cateye', 'aviator', 'browline', 'geometric', 'butterfly', 'panto']);

/** Contract `shape` enum (02 §8.3) → matrix family. 'oversized' is a size, not a shape (01b C23). */
const SHAPE_TO_FAMILY = Object.freeze({
  round: 'round', oval: 'oval', panto: 'panto', square: 'square', rectangle: 'rectangle', 'cat-eye': 'cateye', cateye: 'cateye',
  aviator: 'aviator', wayfarer: 'wayfarer', browline: 'browline', geometric: 'geometric', butterfly: 'butterfly', oversized: 'butterfly',
});
export const SHAPE_ENUM = Object.freeze([...Object.keys(SHAPE_TO_FAMILY), 'ooo-signature']);

export const COLOUR_FAMILIES = Object.freeze(['honey_tortoise', 'dark_tortoise', 'gold', 'olive', 'warm_brown', 'coral', 'black', 'silver', 'grey_blue', 'plum', 'rose', 'crystal']);

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r1 = (v) => Math.round(v * 10) / 10;

/** Matrix family of a frame; null if it cannot be resolved (then validateFrame reports it). */
export function familyOf(frame) {
  if (!frame) return null;
  if (frame.family && FAMILIES.includes(frame.family)) return frame.family;
  return SHAPE_TO_FAMILY[frame.shape] ?? null;
}

/** Corner roundness from parametric lens params (0 sharp … 1 round). Superellipse n=2 → 1, n=5 → 0. */
export function cornerRoundnessOf(lens) {
  if (!lens) return null;
  if (fin(lens.sides) && lens.sides >= 3) return ({ 3: 0.1, 4: 0.15, 5: 0.25, 6: 0.35, 7: 0.4, 8: 0.45 })[Math.min(8, Math.round(lens.sides))] ?? 0.45;
  if (!fin(lens.n)) return null;
  return clamp((5 - lens.n) / 3, 0, 1);
}

/** Effective diameter (2 × longest radius from the box centre) of the boxed lens, approximated on the
 *  parametric superellipse / regular polygon. Used only for the high-Rx soft preferences. */
export function effectiveDiameterOf(A, B, lens) {
  const a = A / 2, b = B / 2;
  let rmax = 0;
  if (lens && fin(lens.sides) && lens.sides >= 3) {
    const n = Math.round(lens.sides);
    // flat-topped regular polygon inscribed in the box
    for (let i = 0; i < n; i++) {
      const t = (Math.PI * 2 * i) / n + (n % 2 === 0 ? Math.PI / n : 0);
      const x = Math.cos(t), y = Math.sin(t);
      rmax = Math.max(rmax, Math.hypot(a * x / Math.max(...polyExtent(n, 'x')), b * y / Math.max(...polyExtent(n, 'y'))));
    }
  } else {
    const ne = fin(lens?.n) ? lens.n : 2;
    for (let i = 0; i <= 360; i++) {
      const t = (i * Math.PI) / 720; // 0..π/2 by symmetry
      const c = Math.cos(t), s = Math.sin(t);
      const r = Math.pow(Math.pow(Math.abs(c / a), ne) + Math.pow(Math.abs(s / b), ne), -1 / ne);
      if (r > rmax) rmax = r;
    }
  }
  return r1(2 * rmax);
}
function polyExtent(n, axis) {
  const v = [];
  for (let i = 0; i < n; i++) {
    const t = (Math.PI * 2 * i) / n + (n % 2 === 0 ? Math.PI / n : 0);
    v.push(Math.abs(axis === 'x' ? Math.cos(t) : Math.sin(t)));
  }
  return v;
}

/**
 * Contract helper (02 §8.2): { totalWidth, framePd, frameHeight } (+ extras used by the engine).
 * totalWidth: explicit dims.totalWidth, else 2A + DBL + 2·endpiece (fit.endpieceWidth, default 4.5 per 02).
 */
export function derivedDims(frame) {
  const d = frame?.dims ?? {};
  const f = frame?.fit ?? {};
  const A = d.lensWidth, B = d.lensHeight, DBL = d.bridge;
  const e = fin(f.endpieceWidth) ? f.endpieceWidth : 4.5;
  const totalWidth = fin(d.totalWidth) ? d.totalWidth : (fin(A) && fin(DBL) ? 2 * A + DBL + 2 * e : NaN);
  const framePd = fin(A) && fin(DBL) ? A + DBL : NaN;
  const rimTop = fin(f.rimTop) ? f.rimTop : (fin(d.rimThickness) ? d.rimThickness : NaN);
  const rimBottom = fin(f.rimBottom) ? f.rimBottom : (fin(d.rimThickness) ? d.rimThickness : NaN);
  const frameHeight = fin(d.frameHeight) ? d.frameHeight : (fin(B) ? B + (fin(rimTop) ? rimTop : 0) + (fin(rimBottom) ? rimBottom : 0) : NaN);
  const endpieceWidth = fin(d.totalWidth) && fin(A) && fin(DBL) ? (d.totalWidth - 2 * A - DBL) / 2 : e;
  const effectiveDiameter = fin(f.effectiveDiameter) ? f.effectiveDiameter
    : (fin(A) && fin(B) ? effectiveDiameterOf(A, B, frame?.geometry?.kind === 'parametric' ? frame.geometry.lens : null) : NaN);
  return { totalWidth, framePd, frameHeight, endpieceWidth, effectiveDiameter, rimTop, rimBottom };
}

/** Size class of a frame total width (01 §3.4 bands; round 2 adds XXL above 151.5 — one more 6 mm step, so a model can
 *  carry an honest size for the widest 2–3 % of faces, e.g. GT12's 156 mm, without two sizes sharing the label XL). */
export function sizeClassOf(ftw) {
  if (!fin(ftw)) return null;
  if (ftw <= 125.5) return 'XS';
  if (ftw <= 131.5) return 'S';
  if (ftw <= 138.5) return 'M';
  if (ftw <= 145.5) return 'L';
  if (ftw <= 151.5) return 'XL';
  return 'XXL';
}

const VALUE_FACTOR = { dark: 1.0, mid: 0.85, light: 0.6 };

/**
 * Everything the recommender reads from a frame (+ colourway), with explicit values winning over
 * geometry-derived ones. Non-finite values are passed through as NaN so that gates fail closed.
 */
export function fitAttributes(frame, colorway = null) {
  const d = frame?.dims ?? {};
  const f = frame?.fit ?? {};
  const g = frame?.geometry ?? {};
  const dd = derivedDims(frame);
  const lens = g.kind === 'parametric' ? g.lens : null;
  const family = familyOf(frame);
  const nosePads = frame?.nosePads;
  const bridgeType = nosePads === 'adjustable' ? 'pads' : 'fixed';
  const cw = colorway ?? frame?.colorways?.[0] ?? null;
  const vf = VALUE_FACTOR[cw?.colourValue] ?? 1;
  const bvwBase = fin(f.bridgeVisualWeight) ? f.bridgeVisualWeight : NaN;
  const bridgeVisualWeight = fin(cw?.bridgeVisualWeight) ? cw.bridgeVisualWeight : (fin(bvwBase) ? clamp(bvwBase * vf, 0, 1) : NaN);
  const A = d.lensWidth, B = d.lensHeight;
  return {
    id: frame?.id, modelId: frame?.modelId ?? frame?.id, family, type: frame?.type, material: frame?.material, rim: frame?.rim,
    audience: frame?.audience ?? 'unisex',
    A, B, DBL: d.bridge, TL: d.templeLength, FTW: dd.totalWidth, FPD: dd.framePd, ED: dd.effectiveDiameter,
    frameHeight: dd.frameHeight, endpieceWidth: dd.endpieceWidth,
    rimTop: dd.rimTop, rimBottom: dd.rimBottom,
    BW: fin(f.bridgeWidthAtPads) ? f.bridgeWidthAtPads : d.bridge,
    bridgeType, bridgeStyle: g.bridgeStyle ?? null,
    lowBridgeFit: nosePads === 'low-bridge' || f.lowBridgeFit === true,
    cornerRoundness: fin(f.cornerRoundness) ? f.cornerRoundness : cornerRoundnessOf(lens),
    upsweep: fin(f.upsweep) ? f.upsweep : (fin(lens?.upsweep) ? lens.upsweep : NaN),
    topWeight: fin(f.topWeight) ? f.topWeight : NaN,
    topFlat: fin(lens?.topFlat) ? lens.topFlat : 0,
    depthRatio: fin(A) && fin(B) && A > 0 ? B / A : NaN,
    bridgeVisualWeight,
    rimVisualWeight: fin(f.rimVisualWeight) ? f.rimVisualWeight : NaN,
    decorativeTemples: f.decorativeTemples === true ? 1 : 0,
    springHinge: f.springHinge === true,
    slimTemples: f.slimTemples === true,
    wrapDeg: fin(d.wrapDeg) ? d.wrapDeg : 0,
    baseCurve: fin(f.baseCurve) ? f.baseCurve : NaN,
    maxRxRecommended: fin(f.maxRxRecommended) ? f.maxRxRecommended : Infinity,
    colourFamily: cw?.colourFamily ?? null,
    colourValue: cw?.colourValue ?? null,
    tintFamily: cw?.lens?.tintFamily ?? null,
    boost: fin(frame?.boost) ? frame.boost : 0,
  };
}

// ------------------------------------------------------------------ validation

const inRange = (v, lo, hi) => fin(v) && v >= lo && v <= hi;

/** @returns {string[]} [] = valid */
export function validateFrame(frame) {
  const e = [];
  if (!frame || typeof frame !== 'object') return ['frame: not an object'];
  if (frame.schema !== FRAME_SCHEMA) e.push(`schema: expected '${FRAME_SCHEMA}'`);
  if (typeof frame.id !== 'string' || !frame.id) e.push('id: required string');
  if (!frame.name || typeof frame.name.ar !== 'string' || typeof frame.name.en !== 'string' || !frame.name.ar || !frame.name.en) e.push('name: {ar,en} required');
  if (!['sun', 'optical'].includes(frame.type)) e.push("type: 'sun'|'optical'");
  if (!SHAPE_ENUM.includes(frame.shape)) e.push(`shape: unknown '${frame.shape}'`);
  if (!familyOf(frame)) e.push('family: unresolved (shape ooo-signature needs `family`)');
  if (!['acetate', 'metal', 'titanium', 'tr90', 'mixed'].includes(frame.material)) e.push('material: invalid');
  if (!['full', 'semi', 'rimless'].includes(frame.rim)) e.push('rim: invalid');
  if (!['integrated', 'adjustable', 'low-bridge'].includes(frame.nosePads)) e.push('nosePads: invalid');
  const d = frame.dims ?? {};
  if (!inRange(d.lensWidth, 36, 66)) e.push('dims.lensWidth: 36–66 mm');
  if (!inRange(d.lensHeight, 20, 62)) e.push('dims.lensHeight: 20–62 mm');
  if (!inRange(d.bridge, 10, 28)) e.push('dims.bridge: 10–28 mm');
  if (!inRange(d.templeLength, 115, 160)) e.push('dims.templeLength: 115–160 mm');
  if (d.totalWidth != null && !inRange(d.totalWidth, 105, 170)) e.push('dims.totalWidth: 105–170 mm');
  const f = frame.fit ?? {};
  for (const k of ['rimTop', 'rimBottom']) if (!inRange(f[k], 0, 12)) e.push(`fit.${k}: 0–12 mm required (01b D15)`);
  if (!inRange(f.endpieceWidth, 0, 16) && !fin(d.totalWidth)) e.push('fit.endpieceWidth or dims.totalWidth required (01b D15)');
  if (!inRange(f.topWeight, -1, 1)) e.push('fit.topWeight: −1…1 required');
  if (!inRange(f.bridgeVisualWeight, 0, 1)) e.push('fit.bridgeVisualWeight: 0–1 required');
  if (!inRange(f.rimVisualWeight, 0, 1)) e.push('fit.rimVisualWeight: 0–1 required');
  if (f.bridgeWidthAtPads != null && !inRange(f.bridgeWidthAtPads, 8, 28)) e.push('fit.bridgeWidthAtPads: 8–28 mm');
  const dd = derivedDims(frame);
  if (!inRange(dd.totalWidth, 105, 170)) e.push('derived totalWidth out of range');
  if (fin(d.totalWidth) && fin(f.endpieceWidth) && fin(d.lensWidth) && fin(d.bridge)) {
    const calc = 2 * d.lensWidth + d.bridge + 2 * f.endpieceWidth;
    if (Math.abs(calc - d.totalWidth) > 0.6) e.push(`dims.totalWidth ${d.totalWidth} ≠ 2A+DBL+2e = ${r1(calc)} (01b D15)`);
  }
  const g = frame.geometry ?? {};
  if (g.kind === 'parametric') {
    const L = g.lens ?? {};
    if (!inRange(L.n, 1.5, 8)) e.push('geometry.lens.n: 1.5–8');
    if (!inRange(L.aspect, 0.4, 1.1)) e.push('geometry.lens.aspect: 0.4–1.1');
    else if (fin(d.lensWidth) && fin(d.lensHeight) && Math.abs(L.aspect - d.lensHeight / d.lensWidth) > 0.02) e.push('geometry.lens.aspect must equal lensHeight/lensWidth (±0.02)');
    for (const k of ['topFlat', 'bottomDrop', 'upsweep']) if (!inRange(L[k], 0, 1)) e.push(`geometry.lens.${k}: 0–1`);
    if (!inRange(L.noseTaper, 0, 0.5)) e.push('geometry.lens.noseTaper: 0–0.5');
    if (!inRange(L.tiltDeg, -15, 15)) e.push('geometry.lens.tiltDeg: −15…15');
    if (!(L.sides === 0 || inRange(L.sides, 3, 12))) e.push('geometry.lens.sides: 0 or 3–12');
    if (!['keyhole', 'saddle', 'double', 'o-ring'].includes(g.bridgeStyle)) e.push('geometry.bridgeStyle invalid');
    if (typeof g.browBar !== 'boolean') e.push('geometry.browBar: boolean');
  } else if (g.kind === 'image') {
    if (typeof g.front !== 'string' || !g.front) e.push('geometry.front: image path required');
    if (!inRange(g.widthMm, 105, 170)) e.push('geometry.widthMm required');
    if (!fin(d.totalWidth)) e.push('dims.totalWidth required for image frames (measured, 01b D15)');
    if (!inRange(f.cornerRoundness, 0, 1)) e.push('fit.cornerRoundness required for image frames');
    if (!inRange(f.upsweep, 0, 1)) e.push('fit.upsweep required for image frames');
  } else e.push("geometry.kind: 'parametric'|'image'");
  if (!Array.isArray(frame.colorways) || frame.colorways.length < 1) e.push('colorways: ≥1 required');
  else {
    const ids = new Set();
    frame.colorways.forEach((c, i) => {
      if (!c || typeof c.id !== 'string' || !c.id) e.push(`colorways[${i}].id required`);
      else if (ids.has(c.id)) e.push(`colorways[${i}].id duplicate`); else ids.add(c.id);
      if (!c?.name?.ar || !c?.name?.en) e.push(`colorways[${i}].name {ar,en} required`);
      if (!c?.frame || !['solid', 'tortoise', 'crystal', 'marble', 'metal'].includes(c.frame.pattern)) e.push(`colorways[${i}].frame.pattern invalid`);
      if (!c?.lens || typeof c.lens !== 'object') e.push(`colorways[${i}].lens required`);
      if (c?.colourFamily != null && !COLOUR_FAMILIES.includes(c.colourFamily)) e.push(`colorways[${i}].colourFamily invalid`);
      if (c?.colourValue != null && !['light', 'mid', 'dark'].includes(c.colourValue)) e.push(`colorways[${i}].colourValue invalid`);
    });
  }
  if (frame.audience != null && !['women', 'men', 'unisex'].includes(frame.audience)) e.push("audience: 'women'|'men'|'unisex'");
  if (frame.boost != null && !inRange(frame.boost, 0, 0.03)) e.push('boost: 0–0.03 (01 §6.3)');
  return e;
}

// ------------------------------------------------------------------ demo catalogue generator

/** Colourway library (names follow the 03 copy deck where it has them). */
const CW = {
  kohl:      { id: 'kohl', name: { ar: 'كُحلي', en: 'Kohl' }, colourFamily: 'black', colourValue: 'dark', frame: { pattern: 'solid', base: '#141416', finish: 'gloss', opacity: 1 } },
  kohlMatte: { id: 'kohl-matte', name: { ar: 'كُحلي مطفي', en: 'Matte Kohl' }, colourFamily: 'black', colourValue: 'dark', frame: { pattern: 'solid', base: '#1a1a1c', finish: 'matte', opacity: 1 } },
  tortoise:  { id: 'tortoise', name: { ar: 'صدفي', en: 'Tortoise' }, colourFamily: 'dark_tortoise', colourValue: 'dark', frame: { pattern: 'tortoise', base: '#3a2415', accent: '#b0702c', finish: 'gloss', opacity: 1 } },
  honey:     { id: 'honey', name: { ar: 'عسلي', en: 'Honey' }, colourFamily: 'honey_tortoise', colourValue: 'mid', frame: { pattern: 'tortoise', base: '#8a5a2b', accent: '#dca85c', finish: 'gloss', opacity: 0.94 } },
  crystal:   { id: 'crystal', name: { ar: 'كريستال', en: 'Crystal' }, colourFamily: 'crystal', colourValue: 'light', frame: { pattern: 'crystal', base: '#e9e5dc', finish: 'gloss', opacity: 0.35 } },
  smoke:     { id: 'smoke-crystal', name: { ar: 'كريستال دخاني', en: 'Smoke Crystal' }, colourFamily: 'grey_blue', colourValue: 'mid', frame: { pattern: 'crystal', base: '#6b6e74', finish: 'gloss', opacity: 0.55 } },
  olive:     { id: 'olive', name: { ar: 'زيتوني', en: 'Olive' }, colourFamily: 'olive', colourValue: 'mid', frame: { pattern: 'solid', base: '#4b5238', finish: 'matte', opacity: 1 } },
  ember:     { id: 'ember', name: { ar: 'جمري', en: 'Ember' }, colourFamily: 'coral', colourValue: 'mid', frame: { pattern: 'solid', base: '#c2462b', finish: 'gloss', opacity: 1 } },
  roseCr:    { id: 'rose-crystal', name: { ar: 'وردي كريستال', en: 'Rose Crystal' }, colourFamily: 'rose', colourValue: 'light', frame: { pattern: 'crystal', base: '#d9a3a0', finish: 'gloss', opacity: 0.5 } },
  sand:      { id: 'sand', name: { ar: 'رملي', en: 'Sand' }, colourFamily: 'warm_brown', colourValue: 'mid', frame: { pattern: 'marble', base: '#b58c62', accent: '#e2c7a2', finish: 'matte', opacity: 1 } },
  brass:     { id: 'brass', name: { ar: 'نحاسي', en: 'Brass' }, colourFamily: 'gold', colourValue: 'mid', frame: { pattern: 'metal', base: '#b8893a', finish: 'gloss', opacity: 1 } },
  silver:    { id: 'silver', name: { ar: 'فضي', en: 'Silver' }, colourFamily: 'silver', colourValue: 'light', frame: { pattern: 'metal', base: '#c9ccd1', finish: 'gloss', opacity: 1 } },
  gunmetal:  { id: 'gunmetal', name: { ar: 'رصاصي', en: 'Gunmetal' }, colourFamily: 'silver', colourValue: 'dark', frame: { pattern: 'metal', base: '#55585e', finish: 'matte', opacity: 1 } },
  roseGold:  { id: 'rose-gold', name: { ar: 'ذهبي وردي', en: 'Rose Gold' }, colourFamily: 'rose', colourValue: 'mid', frame: { pattern: 'metal', base: '#c48f7a', finish: 'gloss', opacity: 1 } },
  kohlBrass: { id: 'kohl-brass', name: { ar: 'كُحلي ونحاسي', en: 'Kohl & Brass' }, colourFamily: 'black', colourValue: 'dark', frame: { pattern: 'solid', base: '#141416', accent: '#b8893a', finish: 'gloss', opacity: 1 } },
  tortBrass: { id: 'tortoise-brass', name: { ar: 'صدفي ونحاسي', en: 'Tortoise & Brass' }, colourFamily: 'dark_tortoise', colourValue: 'dark', frame: { pattern: 'tortoise', base: '#3a2415', accent: '#b8893a', finish: 'gloss', opacity: 1 } },
  kohlSilver:{ id: 'kohl-silver', name: { ar: 'كُحلي وفضي', en: 'Kohl & Silver' }, colourFamily: 'black', colourValue: 'dark', frame: { pattern: 'solid', base: '#141416', accent: '#c9ccd1', finish: 'matte', opacity: 1 } },
  bone:      { id: 'bone', name: { ar: 'عاجي', en: 'Bone' }, colourFamily: 'crystal', colourValue: 'light', frame: { pattern: 'solid', base: '#e8dfcf', finish: 'matte', opacity: 1 } },
};

/** Lens library: optical clear + sun tints (03 copy: دخاني عنبري زيتوني وردي شفاف). */
const LENS = {
  clear: { tint: null, tintFamily: null, opacityTop: 0.04, opacityBottom: 0.04, mirror: null, polarized: false, clear: true },
  smoke: { tint: '#2b2b2f', tintFamily: 'smoke', opacityTop: 0.84, opacityBottom: 0.72, mirror: null, polarized: true, clear: false },
  amber: { tint: '#5a3a22', tintFamily: 'brown', opacityTop: 0.80, opacityBottom: 0.64, mirror: null, polarized: true, clear: false },
  olive: { tint: '#3c4a33', tintFamily: 'green', opacityTop: 0.82, opacityBottom: 0.72, mirror: null, polarized: true, clear: false },
  rose:  { tint: '#9a6a6a', tintFamily: 'rose', opacityTop: 0.78, opacityBottom: 0.30, mirror: null, polarized: false, clear: false },
};
const TINT_NAME = {
  smoke: { ar: 'دخاني', en: 'Smoke' }, amber: { ar: 'عنبري', en: 'Amber' }, olive: { ar: 'زيتوني', en: 'Olive' }, rose: { ar: 'وردي', en: 'Rose' },
};

function colourway(key, lensKey) {
  const base = CW[key];
  const lens = { ...LENS[lensKey] };
  const id = lensKey === 'clear' ? base.id : `${base.id}-${lensKey}`;
  const name = lensKey === 'clear' ? base.name
    : { ar: `${base.name.ar} · عدسة ${TINT_NAME[lensKey].ar}`, en: `${base.name.en} · ${TINT_NAME[lensKey].en} lens` };
  return { id, name, colourFamily: base.colourFamily, colourValue: base.colourValue, frame: { ...base.frame }, lens, salla: { productId: null, options: {} } };
}

/**
 * Parametric model table. sizes: [label, A, DBL, e, TL]. Everything else is shared by the model.
 * `cw`: [colourKey, lensKey] pairs.
 * Size ladders (05 E-13, T-12): one size per class and the row label IS the computed class (frame-id suffix = class);
 * consecutive sizes of a model ≤ 6 mm apart (the plateau is 5 mm wide), ladders staggered across models so every
 * target from 128 to 150 mm has ≥ 3 PD-compatible models; L+ / XL sizes are widened through the end-pieces rather
 * than the lens, so the frame PD stays ≤ 72 mm (≈ 1 per model narrow size A 46–48 / DBL 15–16 for small PDs).
 * Round 2: an XXL tier (152–155 mm, frame PD 74–75 — the PD of a face that wide) on the men-reaching models and the
 * women's XXL through the wings (frame PD 70), XS sun sizes for narrow women; frame PD never shrinks as a model grows.
 */
const MODELS = [
  // ------------------------------ OPTICAL · core
  { key: 'najd-1', ar: 'نجد N°1', en: 'Najd N°1', type: 'optical', shape: 'wayfarer', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'unisex',
    lens: { n: 3.9, aspect: 0.76, topFlat: 0.6, bottomDrop: 0, upsweep: 0.35, noseTaper: 0.12, tiltDeg: 4, sides: 0 }, bridgeStyle: 'saddle', browBar: false,
    fit: { rimTop: 6, rimBottom: 4, bwDelta: -1, topWeight: 0.5, bridgeVisualWeight: 0.6, rimVisualWeight: 0.8, baseCurve: 4, maxRx: 8, springHinge: false, slimTemples: false },
    sizes: [['S', 47, 16, 9.5, 135], ['M', 50, 18, 8.5, 140], ['L', 51, 17, 11, 145], ['XL', 53, 19, 11, 150], ['XXL', 55, 20, 11.5, 150]],
    cw: [['kohl', 'clear'], ['tortoise', 'clear'], ['smoke', 'clear']], tags: ['iconic', 'classic'], price: 449 },
  { key: 'diriyah-2', ar: 'الدرعية N°2', en: 'Diriyah N°2', type: 'optical', shape: 'rectangle', material: 'acetate', rim: 'full', nosePads: 'low-bridge', audience: 'unisex',
    lens: { n: 4.2, aspect: 0.60, topFlat: 0.3, bottomDrop: 0, upsweep: 0.05, noseTaper: 0.05, tiltDeg: 0, sides: 0 }, bridgeStyle: 'saddle', browBar: false,
    fit: { rimTop: 5, rimBottom: 4.5, bwDelta: -1, topWeight: 0.15, bridgeVisualWeight: 0.55, rimVisualWeight: 0.7, baseCurve: 4, maxRx: 8 },
    sizes: [['S', 50, 16, 7.5, 135], ['M', 52, 17, 8, 140], ['L', 54, 18, 8.5, 145], ['XL', 54, 18, 11.5, 150], ['XXL', 56, 19, 11.5, 150]],
    cw: [['kohlMatte', 'clear'], ['tortoise', 'clear'], ['olive', 'clear']], tags: ['low-bridge-fit', 'classic'], price: 449 },
  { key: 'najd-5', ar: 'نجد N°5', en: 'Najd N°5', type: 'optical', shape: 'square', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'unisex',
    lens: { n: 4.2, aspect: 0.86, topFlat: 0.35, bottomDrop: 0, upsweep: 0.05, noseTaper: 0.08, tiltDeg: 0, sides: 0 }, bridgeStyle: 'keyhole', browBar: false,
    fit: { rimTop: 5.5, rimBottom: 5, bwDelta: -2, topWeight: 0.1, bridgeVisualWeight: 0.45, rimVisualWeight: 0.8, baseCurve: 4, maxRx: 8 },
    sizes: [['S', 47, 18, 9.5, 135], ['M', 49, 19, 10, 140], ['L', 51, 20, 10.5, 145], ['XL', 52, 20, 12.5, 150], ['XXL', 55, 20, 12, 150]],
    cw: [['kohl', 'clear'], ['honey', 'clear'], ['crystal', 'clear']], tags: ['statement'], price: 469 },
  { key: 'hegra-3', ar: 'الحِجر N°3', en: 'Hegra N°3', type: 'optical', shape: 'round', material: 'titanium', rim: 'full', nosePads: 'adjustable', audience: 'unisex',
    lens: { n: 2.0, aspect: 0.92, topFlat: 0, bottomDrop: 0, upsweep: 0, noseTaper: 0.02, tiltDeg: 0, sides: 0 }, bridgeStyle: 'saddle', browBar: false,
    fit: { rimTop: 2, rimBottom: 2, bwDelta: -1, topWeight: 0, bridgeVisualWeight: 0.25, rimVisualWeight: 0.3, baseCurve: 4, maxRx: 6, springHinge: true, slimTemples: true },
    sizes: [['XS', 46, 19, 7, 135], ['S', 48, 20, 7.5, 135], ['M', 50, 21, 8, 140], ['L', 51, 21, 10, 145], ['XL', 51, 21, 13, 150]],
    cw: [['brass', 'clear'], ['silver', 'clear'], ['gunmetal', 'clear']], tags: ['light', 'classic'], price: 590 },
  { key: 'farasan-1', ar: 'فرسان N°1', en: 'Farasan N°1', type: 'optical', shape: 'oval', material: 'titanium', rim: 'rimless', nosePads: 'adjustable', audience: 'unisex',
    lens: { n: 2.45, aspect: 0.72, topFlat: 0.1, bottomDrop: 0.05, upsweep: 0.05, noseTaper: 0.08, tiltDeg: 2, sides: 0 }, bridgeStyle: 'saddle', browBar: false,
    fit: { rimTop: 0.5, rimBottom: 0.5, bwDelta: -1, topWeight: -0.2, bridgeVisualWeight: 0.1, rimVisualWeight: 0.05, baseCurve: 4, maxRx: 4, springHinge: true, slimTemples: true },
    sizes: [['XS', 47, 16, 7.5, 135], ['S', 50, 16, 7, 135], ['M', 52, 17, 7.5, 140], ['L', 54, 17, 8.5, 145], ['XL', 55, 17, 9.5, 150]],
    cw: [['silver', 'clear'], ['brass', 'clear'], ['roseGold', 'clear']], tags: ['light', 'minimal'], price: 690 },
  { key: 'alula-4', ar: 'العُلا N°4', en: 'AlUla N°4', type: 'optical', shape: 'panto', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'unisex',
    lens: { n: 2.6, aspect: 0.86, topFlat: 0.3, bottomDrop: 0.05, upsweep: 0, noseTaper: 0.2, tiltDeg: 0, sides: 0 }, bridgeStyle: 'keyhole', browBar: false,
    fit: { rimTop: 5, rimBottom: 4.5, bwDelta: -2, topWeight: 0, bridgeVisualWeight: 0.4, rimVisualWeight: 0.7, baseCurve: 4, maxRx: 8 },
    sizes: [['S', 47, 16, 9.5, 135], ['M', 49, 19, 9, 140], ['L', 51, 17, 11, 145], ['XL', 52, 20, 11, 150]],
    cw: [['tortoise', 'clear'], ['honey', 'clear'], ['crystal', 'clear']], tags: ['classic'], price: 449 },
  // Narrow-bridge women's fit: Saudi women's PD is ≈ 58 ± 3.4 mm (01 §3.2), below ANSUR — small eyes, bold temples.
  { key: 'farasan-4', ar: 'فرسان N°4', en: 'Farasan N°4', type: 'optical', shape: 'oval', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'women',
    lens: { n: 2.45, aspect: 0.74, topFlat: 0.1, bottomDrop: 0.05, upsweep: 0.1, noseTaper: 0.1, tiltDeg: 3, sides: 0 }, bridgeStyle: 'keyhole', browBar: false,
    fit: { rimTop: 5, rimBottom: 4, bwDelta: -2, topWeight: 0.05, bridgeVisualWeight: 0.35, rimVisualWeight: 0.7, baseCurve: 4, maxRx: 8 },
    sizes: [['XS', 45, 14, 9, 135], ['S', 47, 15, 9.5, 135], ['M', 49, 16, 10, 140], ['L', 51, 16, 11, 145], ['XL', 52, 16, 13, 145], ['XXL', 56, 14, 13, 150]],
    cw: [['tortoise', 'clear'], ['roseCr', 'clear'], ['honey', 'clear'], ['kohl', 'clear']], tags: ['narrow-fit', 'classic', 'feminine'], price: 449 },
  { key: 'asir-6', ar: 'عسير N°6', en: 'Asir N°6', type: 'optical', shape: 'cat-eye', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'women',
    lens: { n: 3.3, aspect: 0.66, topFlat: 0.3, bottomDrop: 0.1, upsweep: 0.9, noseTaper: 0.12, tiltDeg: 6, sides: 0 }, bridgeStyle: 'saddle', browBar: false,
    fit: { rimTop: 6.5, rimBottom: 3.5, bwDelta: -1, topWeight: 0.6, bridgeVisualWeight: 0.5, rimVisualWeight: 0.8, baseCurve: 4, maxRx: 8 },
    sizes: [['XS', 45, 14, 9, 135], ['S', 47, 15, 9.5, 135], ['M', 49, 16, 10, 140], ['L', 51, 17, 10.5, 145], ['XL', 52, 16, 13, 145], ['XXL', 56, 14, 13, 150]],
    cw: [['kohl', 'clear'], ['tortoise', 'clear'], ['ember', 'clear'], ['roseCr', 'clear']], tags: ['statement', 'feminine'], price: 469 },
  { key: 'tabuk-2', ar: 'تبوك N°2', en: 'Tabuk N°2', type: 'optical', shape: 'browline', material: 'mixed', rim: 'semi', nosePads: 'adjustable', audience: 'unisex',
    lens: { n: 3.5, aspect: 0.72, topFlat: 0.55, bottomDrop: 0.05, upsweep: 0.2, noseTaper: 0.1, tiltDeg: 2, sides: 0 }, bridgeStyle: 'saddle', browBar: true,
    fit: { rimTop: 7, rimBottom: 1, bwDelta: -1, topWeight: 0.9, bridgeVisualWeight: 0.35, rimVisualWeight: 0.65, baseCurve: 4, maxRx: 6 },
    sizes: [['S', 48, 18, 8.5, 135], ['M', 50, 19, 9, 140], ['L', 52, 20, 9.5, 145], ['XL', 53, 19, 12, 150], ['XXL', 55, 20, 12, 150]],
    cw: [['kohlBrass', 'clear'], ['tortBrass', 'clear'], ['kohlSilver', 'clear']], tags: ['classic', 'statement'], price: 520 },
  { key: 'qurayyah-3', ar: 'قُريّة N°3', en: 'Qurayyah N°3', type: 'optical', shape: 'geometric', material: 'metal', rim: 'full', nosePads: 'adjustable', audience: 'unisex',
    lens: { n: 2.0, aspect: 0.88, topFlat: 0.3, bottomDrop: 0, upsweep: 0, noseTaper: 0.05, tiltDeg: 0, sides: 6 }, bridgeStyle: 'saddle', browBar: false,
    fit: { rimTop: 2, rimBottom: 2, bwDelta: -1, topWeight: 0, bridgeVisualWeight: 0.3, rimVisualWeight: 0.35, baseCurve: 4, maxRx: 6, springHinge: true, slimTemples: true },
    sizes: [['S', 48, 16, 8.5, 135], ['M', 50, 19, 8, 140], ['L', 52, 17, 10, 145], ['XL', 53, 19, 11, 150]],
    cw: [['brass', 'clear'], ['silver', 'clear'], ['gunmetal', 'clear']], tags: ['playful', 'light'], price: 520 },
  { key: 'tabuk-5', ar: 'تبوك N°5', en: 'Tabuk N°5', type: 'optical', shape: 'aviator', material: 'metal', rim: 'full', nosePads: 'adjustable', audience: 'unisex',
    lens: { n: 2.9, aspect: 0.86, topFlat: 0.35, bottomDrop: 0.4, upsweep: 0.1, noseTaper: 0.3, tiltDeg: 0, sides: 0 }, bridgeStyle: 'double', browBar: true,
    fit: { rimTop: 2, rimBottom: 1.5, bwDelta: -1, topWeight: 0.3, bridgeVisualWeight: 0.8, rimVisualWeight: 0.35, baseCurve: 4, maxRx: 6, springHinge: true, slimTemples: true },
    sizes: [['S', 52, 14, 6.5, 135], ['M', 54, 15, 7, 140], ['L', 56, 15, 8, 145], ['XL', 57, 15, 10, 150], ['XXL', 59, 16, 10, 150]],
    cw: [['brass', 'clear'], ['silver', 'clear'], ['gunmetal', 'clear']], tags: ['iconic'], price: 520 },
  // ------------------------------ OPTICAL · O signature (the slit O, 03a): eye · midline · eye
  { key: 'ufuq', ar: 'أُفُق', en: 'Ufuq', type: 'optical', shape: 'ooo-signature', family: 'round', collection: 'signature', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'unisex',
    story: { ar: 'الـO بشقّه الأفقي — على خط الحدقتين اللي يقيس عليه الفاحص', en: 'The O with a horizontal slit, drawn on the pupil line an optician measures along' },
    lens: { n: 2.0, aspect: 0.90, topFlat: 0, bottomDrop: 0, upsweep: 0, noseTaper: 0.02, tiltDeg: 0, sides: 0 }, bridgeStyle: 'o-ring', browBar: false,
    signature: { slit: 'horizontal', slitMm: 2.4 },
    fit: { rimTop: 5, rimBottom: 5, bwDelta: -1, topWeight: 0, bridgeVisualWeight: 0.5, rimVisualWeight: 0.85, baseCurve: 4, maxRx: 8 },
    sizes: [['S', 46, 19, 10, 135], ['M', 48, 20, 10.5, 140], ['L', 50, 21, 11, 145], ['XL', 51, 21, 13, 150]],
    cw: [['kohl', 'clear'], ['bone', 'clear'], ['ember', 'clear']], tags: ['signature', 'statement'], price: 590 },
  { key: 'mihwar', ar: 'مِحوَر', en: 'Mihwar', type: 'optical', shape: 'ooo-signature', family: 'panto', collection: 'signature', material: 'titanium', rim: 'full', nosePads: 'adjustable', audience: 'unisex',
    story: { ar: 'الـO بشقّه العمودي — على خط منتصف الوجه', en: 'The O with a vertical slit, set on the midline of your face' },
    lens: { n: 2.6, aspect: 0.86, topFlat: 0.25, bottomDrop: 0.05, upsweep: 0, noseTaper: 0.18, tiltDeg: 0, sides: 0 }, bridgeStyle: 'keyhole', browBar: false,
    signature: { slit: 'vertical', slitMm: 2.4 },
    fit: { rimTop: 2, rimBottom: 2, bwDelta: -1, topWeight: 0, bridgeVisualWeight: 0.3, rimVisualWeight: 0.4, baseCurve: 4, maxRx: 6, springHinge: true, slimTemples: true },
    sizes: [['S', 47, 18, 8, 135], ['M', 49, 19, 8.5, 140], ['L', 51, 20, 9, 145], ['XL', 52, 20, 11, 150]],
    cw: [['brass', 'clear'], ['silver', 'clear'], ['gunmetal', 'clear']], tags: ['signature', 'light'], price: 650 },
  // ------------------------------ OPTICAL · round 2 (T-01 / K6): ONE unisex optical oval used to decide 4 of 7 face shapes. More
  // oval / round / panto models for BOTH audiences, a second aviator and browline, every model in consecutive ≤ 6 mm sizes, the
  // frame PD growing with size and staggered between models (equally good models are then separated by how centred the eyes sit)
  { key: 'yanbu-1', ar: 'ينبع N°1', en: 'Yanbu N°1', type: 'optical', shape: 'oval', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'men',
    lens: { n: 2.45, aspect: 0.72, topFlat: 0.15, bottomDrop: 0.05, upsweep: 0.05, noseTaper: 0.12, tiltDeg: 2, sides: 0 }, bridgeStyle: 'keyhole', browBar: false,
    fit: { rimTop: 5.5, rimBottom: 4.5, bwDelta: -2, topWeight: 0.1, bridgeVisualWeight: 0.5, rimVisualWeight: 0.75, baseCurve: 4, maxRx: 8 },
    sizes: [['S', 48, 16, 9, 135], ['M', 50, 17, 9.5, 140], ['L', 52, 18, 10, 145], ['XL', 54, 18, 11, 150], ['XXL', 56, 18, 12, 150]],
    cw: [['kohlMatte', 'clear'], ['tortoise', 'clear'], ['olive', 'clear']], tags: ['classic'], price: 469 },
  { key: 'umluj-2', ar: 'أملج N°2', en: 'Umluj N°2', type: 'optical', shape: 'oval', material: 'metal', rim: 'full', nosePads: 'adjustable', audience: 'unisex',
    lens: { n: 2.5, aspect: 0.74, topFlat: 0.1, bottomDrop: 0.05, upsweep: 0.05, noseTaper: 0.08, tiltDeg: 2, sides: 0 }, bridgeStyle: 'saddle', browBar: false,
    fit: { rimTop: 2, rimBottom: 2, bwDelta: -1, topWeight: 0, bridgeVisualWeight: 0.3, rimVisualWeight: 0.35, baseCurve: 4, maxRx: 6, springHinge: true, slimTemples: true },
    sizes: [['XS', 47, 15, 6.5, 135], ['S', 49, 16, 7, 135], ['M', 51, 17, 7.5, 140], ['L', 53, 17, 8.5, 145], ['XL', 54, 18, 10, 150]],
    cw: [['gunmetal', 'clear'], ['brass', 'clear'], ['roseGold', 'clear']], tags: ['light', 'classic'], price: 540 },
  { key: 'abha-3', ar: 'أبها N°3', en: 'Abha N°3', type: 'optical', shape: 'round', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'unisex',
    lens: { n: 2.0, aspect: 0.94, topFlat: 0, bottomDrop: 0, upsweep: 0, noseTaper: 0.05, tiltDeg: 0, sides: 0 }, bridgeStyle: 'keyhole', browBar: false,
    fit: { rimTop: 5, rimBottom: 5, bwDelta: -2, topWeight: 0, bridgeVisualWeight: 0.45, rimVisualWeight: 0.8, baseCurve: 4, maxRx: 8 },
    sizes: [['S', 46, 17, 10, 135], ['M', 48, 18, 10.5, 140], ['L', 50, 19, 11, 145], ['XL', 52, 19, 12, 150], ['XXL', 54, 20, 12.5, 150]],
    cw: [['tortoise', 'clear'], ['kohl', 'clear'], ['honey', 'clear']], tags: ['classic', 'statement'], price: 469 },
  { key: 'duba-1', ar: 'ضباء N°1', en: 'Duba N°1', type: 'optical', shape: 'round', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'women',
    lens: { n: 2.1, aspect: 0.9, topFlat: 0.05, bottomDrop: 0.05, upsweep: 0.1, noseTaper: 0.06, tiltDeg: 2, sides: 0 }, bridgeStyle: 'saddle', browBar: false,
    fit: { rimTop: 4.5, rimBottom: 4, bwDelta: -2, topWeight: 0, bridgeVisualWeight: 0.35, rimVisualWeight: 0.6, baseCurve: 4, maxRx: 8 },
    sizes: [['XS', 44, 16, 9, 135], ['S', 46, 16, 10, 135], ['M', 48, 17, 10.5, 140], ['L', 50, 17, 11.5, 145], ['XL', 51, 18, 13, 145]],
    cw: [['roseCr', 'clear'], ['honey', 'clear'], ['crystal', 'clear'], ['kohl', 'clear']], tags: ['feminine', 'classic'], price: 449 },
  { key: 'hail-2', ar: 'حائل N°2', en: 'Hail N°2', type: 'optical', shape: 'panto', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'men',
    lens: { n: 2.6, aspect: 0.84, topFlat: 0.3, bottomDrop: 0.05, upsweep: 0, noseTaper: 0.2, tiltDeg: 0, sides: 0 }, bridgeStyle: 'keyhole', browBar: false,
    fit: { rimTop: 6, rimBottom: 5, bwDelta: -2, topWeight: 0.15, bridgeVisualWeight: 0.5, rimVisualWeight: 0.85, baseCurve: 4, maxRx: 8 },
    sizes: [['S', 47, 19, 9, 135], ['M', 49, 19, 10, 140], ['L', 51, 20, 10.5, 145], ['XL', 53, 19, 12, 150], ['XXL', 55, 20, 12.5, 150]],
    cw: [['kohl', 'clear'], ['tortoise', 'clear'], ['smoke', 'clear']], tags: ['classic', 'statement'], price: 469 },
  { key: 'taif-4', ar: 'الطائف N°4', en: 'Taif N°4', type: 'optical', shape: 'panto', material: 'metal', rim: 'full', nosePads: 'adjustable', audience: 'women',
    lens: { n: 2.6, aspect: 0.86, topFlat: 0.2, bottomDrop: 0.05, upsweep: 0.05, noseTaper: 0.18, tiltDeg: 0, sides: 0 }, bridgeStyle: 'keyhole', browBar: false,
    fit: { rimTop: 1.5, rimBottom: 1.5, bwDelta: -1, topWeight: 0, bridgeVisualWeight: 0.25, rimVisualWeight: 0.3, baseCurve: 4, maxRx: 6, springHinge: true, slimTemples: true },
    sizes: [['XS', 47, 15, 7, 135], ['S', 49, 16, 7.5, 135], ['M', 51, 16, 8.5, 140], ['L', 53, 16, 9.5, 145], ['XL', 54, 17, 11, 145]],
    cw: [['roseGold', 'clear'], ['brass', 'clear'], ['silver', 'clear']], tags: ['light', 'feminine'], price: 540 },
  { key: 'sudair-5', ar: 'سدير N°5', en: 'Sudair N°5', type: 'optical', shape: 'aviator', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'unisex',
    lens: { n: 2.9, aspect: 0.86, topFlat: 0.45, bottomDrop: 0.35, upsweep: 0.1, noseTaper: 0.28, tiltDeg: 0, sides: 0 }, bridgeStyle: 'keyhole', browBar: false,
    fit: { rimTop: 5, rimBottom: 4, bwDelta: -2, topWeight: 0.35, bridgeVisualWeight: 0.55, rimVisualWeight: 0.75, baseCurve: 4, maxRx: 8 },
    sizes: [['XS', 48, 14, 7.5, 135], ['S', 50, 14, 8, 135], ['M', 52, 15, 8.5, 140], ['L', 54, 15, 9.5, 145], ['XL', 55, 16, 10.5, 150], ['XXL', 57, 16, 11.5, 150]],
    cw: [['tortoise', 'clear'], ['kohl', 'clear'], ['sand', 'clear']], tags: ['iconic', 'statement'], price: 499 },
  { key: 'khaybar-2', ar: 'خيبر N°2', en: 'Khaybar N°2', type: 'optical', shape: 'browline', material: 'mixed', rim: 'semi', nosePads: 'adjustable', audience: 'men',
    lens: { n: 3.6, aspect: 0.70, topFlat: 0.6, bottomDrop: 0.05, upsweep: 0.2, noseTaper: 0.1, tiltDeg: 2, sides: 0 }, bridgeStyle: 'saddle', browBar: true,
    fit: { rimTop: 7.5, rimBottom: 1, bwDelta: -1, topWeight: 0.9, bridgeVisualWeight: 0.4, rimVisualWeight: 0.7, baseCurve: 4, maxRx: 6 },
    sizes: [['S', 48, 17, 7.5, 135], ['M', 50, 18, 8, 140], ['L', 52, 19, 8.5, 145], ['XL', 54, 18, 10, 150], ['XXL', 56, 19, 10.5, 150]],
    cw: [['tortBrass', 'clear'], ['kohlSilver', 'clear'], ['kohlBrass', 'clear']], tags: ['classic'], price: 540 },
  // ------------------------------ SUN
  { key: 'alula-1', ar: 'العُلا N°1', en: 'AlUla N°1', type: 'sun', shape: 'aviator', material: 'metal', rim: 'full', nosePads: 'adjustable', audience: 'unisex',
    lens: { n: 2.9, aspect: 0.86, topFlat: 0.35, bottomDrop: 0.45, upsweep: 0.1, noseTaper: 0.3, tiltDeg: 0, sides: 0 }, bridgeStyle: 'double', browBar: true,
    fit: { rimTop: 2, rimBottom: 1.5, bwDelta: -1, topWeight: 0.3, bridgeVisualWeight: 0.8, rimVisualWeight: 0.35, baseCurve: 6, maxRx: 4, springHinge: true, slimTemples: true },
    sizes: [['S', 53, 14, 4, 135], ['M', 55, 14, 5, 140], ['L', 57, 14, 6, 145], ['XL', 58, 14, 8, 150], ['XXL', 60, 14, 9, 150]], wrapDeg: 5,
    cw: [['brass', 'olive'], ['brass', 'amber'], ['silver', 'smoke'], ['gunmetal', 'smoke']], tags: ['iconic'], price: 549 },
  { key: 'najd-2', ar: 'نجد N°2', en: 'Najd N°2', type: 'sun', shape: 'wayfarer', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'unisex',
    lens: { n: 3.9, aspect: 0.78, topFlat: 0.6, bottomDrop: 0, upsweep: 0.35, noseTaper: 0.12, tiltDeg: 5, sides: 0 }, bridgeStyle: 'saddle', browBar: false,
    fit: { rimTop: 6, rimBottom: 4.5, bwDelta: -1, topWeight: 0.5, bridgeVisualWeight: 0.6, rimVisualWeight: 0.85, baseCurve: 6, maxRx: 6 },
    sizes: [['XS', 45, 15, 9, 135], ['S', 47, 16, 9.5, 135], ['M', 50, 19, 8, 140], ['L', 52, 20, 8.5, 145], ['XL', 53, 19, 11, 150], ['XXL', 55, 20, 11.5, 150]], wrapDeg: 5,
    cw: [['kohl', 'smoke'], ['tortoise', 'amber'], ['olive', 'olive']], tags: ['iconic'], price: 499 },
  { key: 'asir-4', ar: 'عسير N°4', en: 'Asir N°4', type: 'sun', shape: 'butterfly', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'women',
    lens: { n: 2.8, aspect: 0.90, topFlat: 0.2, bottomDrop: 0.25, upsweep: 0.5, noseTaper: 0.3, tiltDeg: 6, sides: 0 }, bridgeStyle: 'keyhole', browBar: false,
    fit: { rimTop: 5.5, rimBottom: 4, bwDelta: -2, topWeight: 0.3, bridgeVisualWeight: 0.45, rimVisualWeight: 0.8, baseCurve: 6, maxRx: 4 },
    sizes: [['XS', 48, 14, 7, 135], ['S', 50, 15, 7, 135], ['M', 52, 16, 7.5, 140], ['L', 54, 16, 8, 145], ['XL', 55, 16, 10, 145]], wrapDeg: 6,
    cw: [['kohl', 'smoke'], ['tortoise', 'amber'], ['roseCr', 'rose']], tags: ['statement', 'feminine'], price: 549 },
  { key: 'diriyah-5', ar: 'الدرعية N°5', en: 'Diriyah N°5', type: 'sun', shape: 'rectangle', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'unisex',
    lens: { n: 4.2, aspect: 0.64, topFlat: 0.35, bottomDrop: 0, upsweep: 0.1, noseTaper: 0.06, tiltDeg: 2, sides: 0 }, bridgeStyle: 'saddle', browBar: false,
    fit: { rimTop: 5.5, rimBottom: 4.5, bwDelta: -1, topWeight: 0.2, bridgeVisualWeight: 0.55, rimVisualWeight: 0.8, baseCurve: 6, maxRx: 6 },
    sizes: [['S', 50, 16, 6.5, 135], ['M', 52, 16, 7, 140], ['L', 54, 17, 7.5, 145], ['XL', 55, 17, 9.5, 150], ['XXL', 57, 17, 10.5, 150]], wrapDeg: 5,
    cw: [['kohlMatte', 'smoke'], ['tortoise', 'amber'], ['sand', 'amber']], tags: ['classic'], price: 499 },
  { key: 'tabuk-3', ar: 'تبوك N°3', en: 'Tabuk N°3', type: 'sun', shape: 'browline', material: 'mixed', rim: 'semi', nosePads: 'adjustable', audience: 'unisex',
    lens: { n: 3.5, aspect: 0.76, topFlat: 0.55, bottomDrop: 0.08, upsweep: 0.2, noseTaper: 0.1, tiltDeg: 2, sides: 0 }, bridgeStyle: 'saddle', browBar: true,
    fit: { rimTop: 7, rimBottom: 1, bwDelta: -1, topWeight: 0.9, bridgeVisualWeight: 0.35, rimVisualWeight: 0.65, baseCurve: 6, maxRx: 6 },
    sizes: [['S', 49, 17, 8, 135], ['M', 51, 19, 8, 140], ['L', 53, 19, 9, 145], ['XL', 53, 19, 12, 150], ['XXL', 55, 20, 12.5, 150]], wrapDeg: 4,
    cw: [['kohlBrass', 'olive'], ['tortBrass', 'amber'], ['kohlSilver', 'smoke']], tags: ['classic'], price: 549 },
  { key: 'qurayyah-6', ar: 'قُريّة N°6', en: 'Qurayyah N°6', type: 'sun', shape: 'geometric', material: 'metal', rim: 'full', nosePads: 'adjustable', audience: 'unisex',
    lens: { n: 2.0, aspect: 0.90, topFlat: 0.3, bottomDrop: 0, upsweep: 0, noseTaper: 0.05, tiltDeg: 0, sides: 8 }, bridgeStyle: 'saddle', browBar: true,
    fit: { rimTop: 2, rimBottom: 2, bwDelta: -1, topWeight: 0.2, bridgeVisualWeight: 0.5, rimVisualWeight: 0.35, baseCurve: 6, maxRx: 4, springHinge: true, slimTemples: true },
    sizes: [['S', 50, 17, 6.5, 135], ['M', 52, 18, 7, 140], ['L', 53, 18, 8.5, 145], ['XL', 54, 18, 10.5, 150], ['XXL', 56, 18, 11, 150]], wrapDeg: 4,
    cw: [['brass', 'amber'], ['silver', 'smoke'], ['gunmetal', 'olive']], tags: ['playful'], price: 549 },
  { key: 'asir-2', ar: 'عسير N°2', en: 'Asir N°2', type: 'sun', shape: 'cat-eye', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'women',
    lens: { n: 3.3, aspect: 0.72, topFlat: 0.3, bottomDrop: 0.12, upsweep: 0.85, noseTaper: 0.15, tiltDeg: 7, sides: 0 }, bridgeStyle: 'saddle', browBar: false,
    fit: { rimTop: 6.5, rimBottom: 4, bwDelta: -1, topWeight: 0.6, bridgeVisualWeight: 0.5, rimVisualWeight: 0.85, baseCurve: 6, maxRx: 6 },
    sizes: [['XS', 46, 15, 8.5, 135], ['S', 48, 15, 9, 135], ['M', 50, 16, 9.5, 140], ['L', 52, 17, 10, 145], ['XL', 53, 17, 12, 145]], wrapDeg: 5,
    cw: [['kohl', 'smoke'], ['tortoise', 'amber'], ['ember', 'amber']], tags: ['statement', 'feminine'], price: 529 },
  { key: 'ufuq-sun', ar: 'أُفُق شمس', en: 'Ufuq Sun', type: 'sun', shape: 'ooo-signature', family: 'round', collection: 'signature', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'unisex',
    story: { ar: 'الـO الأفقي بعدسة شمسية', en: 'The horizontal-slit O, in sun' },
    lens: { n: 2.0, aspect: 0.94, topFlat: 0, bottomDrop: 0, upsweep: 0, noseTaper: 0.02, tiltDeg: 0, sides: 0 }, bridgeStyle: 'o-ring', browBar: false,
    signature: { slit: 'horizontal', slitMm: 2.4 },
    fit: { rimTop: 5.5, rimBottom: 5.5, bwDelta: -1, topWeight: 0, bridgeVisualWeight: 0.5, rimVisualWeight: 0.85, baseCurve: 6, maxRx: 6 },
    sizes: [['XS', 45, 16, 8, 135], ['S', 47, 16, 9, 135], ['M', 49, 20, 8, 140], ['L', 51, 21, 8.5, 145], ['XL', 52, 20, 11, 150]], wrapDeg: 4,
    cw: [['kohl', 'smoke'], ['honey', 'amber'], ['ember', 'amber']], tags: ['signature', 'statement'], price: 599 },
  // round 2: a sun OVAL (the family 01b §B rates +2 for square / heart faces had no sun model), so «الاثنين» trios do not
  // hand one sun browline to half of a population
  { key: 'umluj-5', ar: 'أملج N°5', en: 'Umluj N°5', type: 'sun', shape: 'oval', material: 'metal', rim: 'full', nosePads: 'adjustable', audience: 'unisex',
    lens: { n: 2.5, aspect: 0.8, topFlat: 0.1, bottomDrop: 0.1, upsweep: 0.05, noseTaper: 0.1, tiltDeg: 2, sides: 0 }, bridgeStyle: 'saddle', browBar: false,
    fit: { rimTop: 2, rimBottom: 2, bwDelta: -1, topWeight: 0.05, bridgeVisualWeight: 0.3, rimVisualWeight: 0.35, baseCurve: 6, maxRx: 4, springHinge: true, slimTemples: true },
    sizes: [['XS', 48, 15, 5.5, 135], ['S', 50, 16, 6, 135], ['M', 52, 16, 7, 140], ['L', 54, 17, 7.5, 145], ['XL', 55, 17, 9.5, 150], ['XXL', 57, 18, 10, 150]], wrapDeg: 4,
    cw: [['gunmetal', 'smoke'], ['brass', 'amber'], ['roseGold', 'rose']], tags: ['light', 'classic'], price: 569 },
  // ------------------------------ SUN · men (05 E-13: the men's sun breadth the fairness audit found missing)
  { key: 'tayma-2', ar: 'تيماء N°2', en: 'Tayma N°2', type: 'sun', shape: 'square', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'men',
    lens: { n: 4.2, aspect: 0.84, topFlat: 0.4, bottomDrop: 0, upsweep: 0.05, noseTaper: 0.08, tiltDeg: 3, sides: 0 }, bridgeStyle: 'keyhole', browBar: false,
    fit: { rimTop: 6, rimBottom: 5, bwDelta: -2, topWeight: 0.2, bridgeVisualWeight: 0.55, rimVisualWeight: 0.85, baseCurve: 6, maxRx: 6 },
    sizes: [['S', 50, 18, 6.5, 135], ['M', 52, 18, 7.5, 140], ['L', 54, 18, 8.5, 145], ['XL', 55, 17, 11, 150], ['XXL', 57, 18, 11, 150]], wrapDeg: 5,
    cw: [['kohl', 'smoke'], ['tortoise', 'amber'], ['olive', 'olive']], tags: ['classic', 'statement'], price: 529 },
  { key: 'jubbah-1', ar: 'جُبّة N°1', en: 'Jubbah N°1', type: 'sun', shape: 'panto', material: 'metal', rim: 'full', nosePads: 'adjustable', audience: 'men',
    lens: { n: 2.6, aspect: 0.86, topFlat: 0.25, bottomDrop: 0.05, upsweep: 0, noseTaper: 0.18, tiltDeg: 0, sides: 0 }, bridgeStyle: 'keyhole', browBar: true,
    fit: { rimTop: 2.5, rimBottom: 2, bwDelta: -1, topWeight: 0.2, bridgeVisualWeight: 0.45, rimVisualWeight: 0.4, baseCurve: 6, maxRx: 4, springHinge: true, slimTemples: true },
    sizes: [['S', 51, 17, 5.5, 135], ['M', 53, 17, 6.5, 140], ['L', 54, 17, 8, 145], ['XL', 55, 17, 10, 150], ['XXL', 57, 18, 10.5, 150]], wrapDeg: 4,
    cw: [['gunmetal', 'smoke'], ['brass', 'amber'], ['silver', 'smoke']], tags: ['classic', 'light'], price: 549 },
];

/** Build one frame from a model definition and a size row. Exported so tests / importers can make frames. */
export function buildFrame(model, sizeRow) {
  const [label, A, DBL, e, TL] = sizeRow;
  const B = r1(A * model.lens.aspect);
  const FTW = r1(2 * A + DBL + 2 * e);
  const f = model.fit ?? {};
  const sizeLabel = sizeClassOf(FTW);
  const bwDelta = fin(f.bwDelta) ? f.bwDelta : 0;
  const frame = {
    schema: FRAME_SCHEMA,
    id: `ooo-${model.key}-${label.toLowerCase()}`,
    modelId: `ooo-${model.key}`,
    name: { ar: model.ar, en: model.en },
    collection: model.collection ?? 'core',
    type: model.type,
    shape: model.shape,
    ...(model.family ? { family: model.family } : {}),
    dims: {
      lensWidth: A, lensHeight: B, bridge: DBL, templeLength: TL, totalWidth: FTW,
      frameHeight: r1(B + f.rimTop + f.rimBottom), rimThickness: Math.max(f.rimTop, f.rimBottom),
      wrapDeg: model.wrapDeg ?? (model.type === 'sun' ? 5 : 2), pantoscopicDeg: 8,
    },
    material: model.material, rim: model.rim, nosePads: model.nosePads,
    weightClass: f.rimVisualWeight >= 0.75 ? 'bold' : f.rimVisualWeight >= 0.4 ? 'medium' : 'thin',
    geometry: {
      kind: 'parametric',
      lens: { ...model.lens, aspect: r1(B / A * 100) / 100 },
      bridgeStyle: model.bridgeStyle, browBar: !!model.browBar,
      ...(model.signature ? { signature: { ...model.signature } } : {}),
    },
    fit: {
      endpieceWidth: e, rimTop: f.rimTop, rimBottom: f.rimBottom,
      bridgeWidthAtPads: r1(DBL + bwDelta),
      topWeight: f.topWeight, bridgeVisualWeight: f.bridgeVisualWeight, rimVisualWeight: f.rimVisualWeight,
      decorativeTemples: !!f.decorativeTemples, springHinge: !!f.springHinge, slimTemples: !!f.slimTemples,
      lowBridgeFit: model.nosePads === 'low-bridge', baseCurve: f.baseCurve, maxRxRecommended: f.maxRx,
      // ED of the lens the renderer DRAWS (tools/gen-lens-metrics.js → engine/lens-metrics.js), so the high-Rx ED rules
      // (01b D10) score what the customer sees; the superellipse approximation is only a fallback for unlisted frames
      ...(Number.isFinite(LENS_ED[`ooo-${model.key}-${label.toLowerCase()}`]) ? { effectiveDiameter: LENS_ED[`ooo-${model.key}-${label.toLowerCase()}`] } : {}),
    },
    colorways: model.cw.map(([c, l]) => colourway(c, l)),
    audience: model.audience,
    tags: [...(model.tags ?? []), model.audience],
    sizeLabel,
    sizeMarking: `${A}□${DBL}-${TL}`,
    ...(model.story ? { story: model.story } : {}),
    salla: { productId: null, url: null },
    price: { amount: model.price, currency: 'SAR' },
    demo: true,
  };
  return frame;
}

function buildCatalog() {
  const frames = [];
  for (const m of MODELS) for (const s of m.sizes) frames.push(buildFrame(m, s));
  return frames;
}

/**
 * Validate a whole catalogue (05 E-08, RT-20/21): per-frame validateFrame plus cross-frame rules. The FIRST valid entry
 * wins; a later entry that repeats a frame id, repeats a (modelId, sizeLabel) pair with a colourway already listed (a
 * size of one model in OTHER colours is a colour twin: one body sold as its own product, 2026-12-19), or reuses a
 * salla.productId that belongs to another model is reported and dropped (the UI resolves every id with frameById, so a duplicate would show
 * the wrong frame). Frames marked demo:true are refused unless `allowDemo` (the demo catalogue itself).
 * @returns {{ frames: object[], errors: {id:string, errors:string[]}[] }}
 */
export function validateCatalog(list, { allowDemo = false } = {}) {
  const frames = [], errors = [];
  const ids = new Set(), modelSize = new Map(), productModel = new Map();
  (Array.isArray(list) ? list : []).forEach((f, i) => {
    const id = typeof f?.id === 'string' && f.id ? f.id : `#${i}`;
    const e = validateFrame(f);
    if (!e.length) {
      const modelId = f.modelId ?? f.id;
      const size = f.sizeLabel ?? sizeClassOf(derivedDims(f).totalWidth);
      if (f.demo === true && !allowDemo) e.push('demo: a DEMO frame is not allowed in the store catalogue');
      if (ids.has(f.id)) e.push(`id: duplicate '${f.id}' (the first entry is kept)`);
      const cwIds = (f.colorways ?? []).map((c) => c?.id).filter(Boolean);
      const seenCw = modelSize.get(`${modelId}|${size}`);
      if (seenCw && (!cwIds.length || cwIds.some((c) => seenCw.has(c)))) e.push(`modelId+sizeLabel: duplicate '${modelId}' size ${size}`);
      const pids = [f.salla?.productId, ...(f.colorways ?? []).map((c) => c?.salla?.productId)].filter((p) => p != null && p !== '').map(String);
      for (const p of new Set(pids)) if (productModel.has(p) && productModel.get(p) !== modelId) e.push(`salla.productId: '${p}' already belongs to model '${productModel.get(p)}'`);
      if (!e.length) {
        ids.add(f.id);
        const k = `${modelId}|${size}`; if (!modelSize.has(k)) modelSize.set(k, new Set()); for (const c of cwIds) modelSize.get(k).add(c);
        for (const p of pids) productModel.set(p, modelId);
        frames.push(f);
      }
    }
    if (e.length) errors.push({ id, errors: e });
  });
  return { frames, errors };
}

/** The engine test suite pins the demo catalogue (tests/_demo-catalog.js sets OOO_CATALOG=demo) so its golden cases keep
 *  a full size/family range whatever engine/products.js holds; tests/products.test.js checks the real frames. Browsers
 *  have no `process`, so the store always runs on its own products. */
const FORCE_DEMO = typeof process !== 'undefined' && process?.env?.OOO_CATALOG === 'demo';
/** True while engine/products.js is EMPTY (the parametric demo catalogue is in use). One entered product, valid or not,
 *  switches the demo off for good: the catalogue then FAILS CLOSED (05 E-08) — only valid real frames, possibly none. */
export const CATALOG_IS_DEMO = FORCE_DEMO || (PRODUCTS ?? []).length === 0;
const _checked = CATALOG_IS_DEMO ? validateCatalog(buildCatalog(), { allowDemo: true }) : validateCatalog(PRODUCTS, { allowDemo: false });
/** Validation problems of the catalogue in use: [{ id, errors }] (empty when every entry is valid). */
export const CATALOG_ERRORS = deepFreeze(_checked.errors);
/** The catalogue the recommender uses: the valid real frames (may be []), or the DEMO catalogue while products.js is empty. */
export const CATALOG = deepFreeze(_checked.frames.map((f) => structuredClone(f)));
export const DEMO_MODELS = deepFreeze(MODELS.map((m) => ({ ...m })));

// ------------------------------------------------------------------ stock (05 E-10)
const outOfStock = (o) => !!o && typeof o === 'object' && (o.soldOut === true || o.available === false || (fin(o.stock) && o.stock <= 0));
/**
 * Sold-out predicate shared by the engine and the UI. True when the frame itself is flagged (soldOut:true,
 * available:false or stock ≤ 0), or when `colorwayId` (an id or a colourway object) names a flagged colourway, or —
 * without a colourway — when every colourway of the frame is flagged (no in-stock colourway left).
 */
export function isSoldOut(frame, colorwayId = null) {
  if (!frame || typeof frame !== 'object') return false;
  if (outOfStock(frame)) return true;
  const cws = Array.isArray(frame.colorways) ? frame.colorways : [];
  if (colorwayId != null) {
    const cw = typeof colorwayId === 'object' ? colorwayId : cws.find((c) => c?.id === colorwayId);
    return outOfStock(cw);
  }
  return cws.length > 0 && cws.every(outOfStock);
}

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

/**
 * Parse a temple-arm marking such as "52□18-140", "52-18-140", "52 18 140", "52[]18 145", "٥٢□١٨-١٤٠".
 * @returns {{lensWidth:number, bridge:number, templeLength:number|null}|null}  (null when implausible, F6 ranges)
 */
export function parseFrameMarking(str) {
  if (typeof str !== 'string') return null;
  const west = str.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
  const nums = (west.match(/\d+(?:[.,]\d+)?/g) ?? []).map((x) => Number(x.replace(',', '.')));
  if (nums.length < 2) return null;
  const [A, DBL, TL = null] = nums;
  const ok = A >= 40 && A <= 62 && DBL >= 12 && DBL <= 24 && (TL == null || (TL >= 120 && TL <= 155));
  return ok ? { lensWidth: A, bridge: DBL, templeLength: TL } : null;
}

/** Lookup helper. */
export function frameById(id, catalog = CATALOG) { return catalog.find((f) => f.id === id) ?? null; }

/**
 * The colour twins of a frame: the same model in the same size, in another colour sold as its own product (e.g. Gold O's
 * and Otto Lens, one titanium body). The recommender shows the model once; the frame page offers the twins. [] when none.
 */
export function colourTwins(frameOrId, catalog = CATALOG) {
  const f = typeof frameOrId === 'string' ? frameById(frameOrId, catalog) : frameOrId;
  if (!f) return [];
  const model = f.modelId ?? f.id, size = f.sizeLabel ?? sizeClassOf(derivedDims(f).totalWidth);
  return catalog.filter((x) => x.id !== f.id && (x.modelId ?? x.id) === model && (x.sizeLabel ?? sizeClassOf(derivedDims(x).totalWidth)) === size);
}

/**
 * A store product id (Salla ?pid= / bridge init.productId) → the catalogue frame id the recommender knows.
 * Matches a frame id, a model id, frame.salla.productId or any colourway's salla.productId; null when unmapped.
 */
export function frameIdForProduct(pid, catalog = CATALOG) {
  if (pid == null || pid === '') return null;
  const k = String(pid);
  if (catalog.some((f) => f.id === k)) return k;                       // already a frame id
  if (catalog.some((f) => (f.modelId ?? f.id) === k)) return k;        // a model id: the verdict picks the best size itself
  const hits = catalog.filter((f) => (f.salla?.productId != null && String(f.salla.productId) === k)
    || (f.colorways ?? []).some((c) => c?.salla?.productId != null && String(c.salla.productId) === k));
  if (!hits.length) return null;
  const models = new Set(hits.map((f) => f.modelId ?? f.id));
  return hits.length === 1 ? hits[0].id : models.size === 1 ? [...models][0] : hits[0].id;   // one product = one model (sizes as options)
}
