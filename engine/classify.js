// engine/classify.js — Metrics → soft face-shape probabilities.
// PURE ESM: no DOM, no globals, deterministic.
//
// Algorithm: docs/01-fit-science.md §1.3–1.5 as corrected by docs/01b-fit-science-review.md §D6:
//   · 7 z-space prototypes (01 §1.4), τ = 1, π_k = 1/7, Mahalanobis distance with an optional feature
//     correlation matrix Σ_z (identity until the pilot exists, 01b D6.2).
//   · Until the unlabelled pilot (≥150 in-app scans) exists, prior SDs are inflated ×1.25 and no
//     single-shape label is shown unless p1 ≥ 0.6 (01b D6.1).
//   · Unknown shape if C_shape < 0.25, ≥2 of {T,J,P} missing, fabric-bounded contour or niqab (D6.6).
//   · Beard: s_J, s_P ×1.5, and "triangle" is never displayed — «فكّ بارز» instead (D6.4, C21).
//
// PRIORS — DOCUMENTED DEVIATION FROM 01b D6.1's LITERAL TEXT ("01's §1.3 priors ×1.25").
// measure.js computes 01's own contour definitions (W(y) crossings, n_se, θ_chin) on the MediaPipe mesh.
// On the canonical face (the mesh's average, oval face, 02 §2.5) those read F = 0.80 (01 prior 0.87 → z −1.8)
// and θ_chin = 159° (01 prior 128° → z +3.1). Scoring them against 01 §1.3 would label the AVERAGE face
// triangle/square — precisely the instrument mismatch 01b C6 warns about. So by default every prior is
// CENTRED ON THE CANONICAL FACE (same instrument) and keeps 01's SDs (relative SD for ratios, absolute
// for n and angles), ×1.25. `opts.priors = 'fit-science-01'` gives the literal D6.1 behaviour for
// comparison. Both are uncalibrated; the pilot (01b D17.1) must replace them.
// CANONICAL values below were computed with measure.canonicalBaseline() (tests/classify.test.js checks
// they still match the live measure.js, so a definition change there fails CI instead of silently
// shifting everybody's shape).

import { deriveRatios } from './measure.js';

export const SHAPES = Object.freeze(['oval', 'round', 'square', 'oblong', 'heart', 'diamond', 'triangle']);
export const FEATURES = Object.freeze(['R', 'F', 'T', 'J', 'P']);

/** 01 §1.4 z-space prototypes: μ and tolerance s for R · F · T · J · P. */
export const PROTOTYPES = Object.freeze({
  oval:     { mu: [ 0.3,  0.0, -0.3, -0.3,  0.0], s: [0.9, 1.0, 0.9, 1.0, 1.0] },
  round:    { mu: [-1.3,  0.2,  0.5, -1.2,  0.8], s: [0.8, 1.2, 1.0, 0.8, 1.0] },
  square:   { mu: [-0.9,  0.3,  1.3,  1.3,  1.2], s: [0.9, 1.2, 0.8, 0.8, 1.0] },
  oblong:   { mu: [ 1.6,  0.3,  0.3,  0.3,  0.3], s: [0.8, 1.0, 1.0, 1.2, 1.2] },
  heart:    { mu: [ 0.0,  1.4, -1.3, -0.3, -1.2], s: [1.2, 0.8, 0.8, 1.2, 0.9] },
  diamond:  { mu: [ 0.5, -1.3, -1.2, -0.3, -1.0], s: [1.1, 0.8, 0.8, 1.2, 1.0] },
  triangle: { mu: [ 0.0, -0.9,  2.2,  0.6,  0.8], s: [1.2, 0.9, 0.9, 1.2, 1.2] },
});

/** 03 §10 persona ids (UI). */
export const PERSONA_IDS = Object.freeze({
  oval: 'pearl', round: 'moon', square: 'tuwaiq', oblong: 'palm', heart: 'sail', diamond: 'falcon', triangle: 'dune',
});

/** 01 §1.3 priors (+ the 01 §4 eye-spacing trait E), in 01's own anthropometric terms. */
export const FIT_SCIENCE_PRIORS = Object.freeze({
  R: { F: { mu: 0.85, sd: 0.05 }, M: { mu: 0.83, sd: 0.05 } },   // L_n / W_cb
  F: { F: { mu: 0.87, sd: 0.04 }, M: { mu: 0.87, sd: 0.04 } },   // W_fh / W_cb
  T: { F: { mu: 0.85, sd: 0.05 }, M: { mu: 0.89, sd: 0.05 } },   // W_jaw / W_cb
  J: { F: { mu: 2.30, sd: 0.25 }, M: { mu: 2.30, sd: 0.25 } },   // superellipse exponent n_se
  P: { F: { mu: 128,  sd: 10   }, M: { mu: 128,  sd: 10   } },   // chin angle θ_chin (deg)
  E: { F: { mu: 0.34, sd: 0.025 }, M: { mu: 0.36, sd: 0.025 } }, // en_en / ex_ex (Saudi 3D)
});

/** Canonical-face values of every feature source, computed with measure.canonicalBaseline() (2026-09-27). */
export const CANONICAL = Object.freeze({
  contourR: 0.81853, contourF: 0.79911, contourT: 0.88745, contourJ: 2.37394, contourP: 159.18712,
  lengthIndex: 0.82686, foreheadToCheek: 0.81931, jawToCheek: 0.7751, jawAngleDeg: 129.08797, chinToJaw: 0.54047,
  eyeSpacing: 0.41756, bridgeRel: 0.32222, lowerToMid: 1.36461,
});

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const pos = (v) => fin(v) && v > 0;
const div = (a, b) => (pos(a) && pos(b) ? a / b : null);
const first = (...v) => { for (const x of v) if (fin(x)) return x; return null; };

/**
 * Feature sources, in order of preference. kind:
 *   'ratio' — 01 ratio feature; canonical-centred prior μ = c·μ01_sex/μ01_pooled, σ = σ01_sex·c/μ01_pooled
 *   'abs'   — 01 absolute feature (n, degrees); μ = c + (μ01_sex − μ01_pooled), σ = σ01
 *   'proxy' — contract proxy for a 01 feature (ENGINEERING ESTIMATE sd), sign maps it onto 01's direction
 */
export const FEATURE_SOURCES = Object.freeze({
  R: [
    { id: 'contourR', kind: 'ratio', get: (m) => first(m.ratios.contourR, m.ratios.R) },
    { id: 'lengthIndex', kind: 'ratio', get: (m) => first(m.ratios.lengthIndex) },
  ],
  F: [
    { id: 'contourF', kind: 'ratio', get: (m) => first(m.ratios.contourF, m.ratios.F) },
    { id: 'foreheadToCheek', kind: 'ratio', get: (m) => first(m.ratios.foreheadToCheek) },
  ],
  T: [
    { id: 'contourT', kind: 'ratio', get: (m) => first(m.ratios.contourT, m.ratios.T) },
    { id: 'jawToCheek', kind: 'ratio', get: (m) => first(m.ratios.jawToCheek) },
  ],
  J: [
    { id: 'contourJ', kind: 'abs', get: (m) => first(m.ratios.contourJ, m.ratios.J) },
    { id: 'jawAngleDeg', kind: 'proxy', sd: 8, sign: -1, get: (m) => first(m.ratios.jawAngleDeg) },
  ],
  P: [
    { id: 'contourP', kind: 'abs', get: (m) => first(m.ratios.contourP, m.ratios.P) },
    { id: 'chinToJaw', kind: 'proxy', sd: 0.045, sign: +1, get: (m) => first(m.ratios.chinToJaw) },
  ],
});

export const CLASSIFY_DEFAULTS = Object.freeze({
  priors: 'canonical',        // 'canonical' (default, see header) | 'fit-science-01' (01b D6.1 literal)
  sdInflation: 1.25,          // 01b D6.1 (until pilot)
  tau: 1.0,
  missingPenalty: 0.85,       // per missing feature, 01 §1.5
  unknownConfidence: 0.25,
  singleLabelMinP: 0.6,       // 01b D6.1
  blendRatio: 0.6,            // 01 §1.5: blend if p2 ≥ 0.6·p1
  beardSdFactor: 1.5,         // 01b D6.4
  reasonZ: 0.6,
});

function pooled(table) {
  const a = table.F, b = table.M;
  return { mu: (a.mu + b.mu) / 2, sd: Math.sqrt((a.sd * a.sd + b.sd * b.sd) / 2 + ((a.mu - b.mu) / 2) ** 2) };
}
function sexPrior(table, sex) { return sex === 'F' || sex === 'M' ? table[sex] : pooled(table); }
const normSex = (sex) => (sex === 'F' || sex === 'M' ? sex : null);

/** 01 §1.3 prior (01's own terms). */
export function fitSciencePrior(feature, sex) { return sexPrior(FIT_SCIENCE_PRIORS[feature], normSex(sex)); }

/**
 * Prior {mu, sd, sign} for a feature source on the instrument. Exported so the synthetic generator and
 * the pilot tooling use exactly the numbers the classifier uses.
 */
export function sourcePrior(feature, source, sex, opts = {}) {
  const mode = opts.priors ?? CLASSIFY_DEFAULTS.priors;
  const canon = { ...CANONICAL, ...(opts.canonical ?? {}) };
  const tab = FIT_SCIENCE_PRIORS[feature];
  const s = sexPrior(tab, normSex(sex)), p = pooled(tab);
  if (source.kind === 'proxy') return { mu: canon[source.id], sd: source.sd, sign: source.sign };
  if (mode === 'fit-science-01' && source.id.startsWith('contour')) return { mu: s.mu, sd: s.sd, sign: 1 };
  const c = canon[source.id];
  if (source.kind === 'ratio') return { mu: c * s.mu / p.mu, sd: s.sd * c / p.mu, sign: 1 };
  return { mu: c + (s.mu - p.mu), sd: s.sd, sign: 1 };
}

/**
 * Ratios come ONLY from engine/measure.js#deriveRatios (single definition). A ratio the Metrics object carries — including
 * an explicit null, which measure.js writes when a feature is occluded or estimated — always wins; ratios it does not
 * carry at all are derived from its mm / deg / unitless values with the same definitions.
 */
function view(metrics) {
  const mm = metrics?.mm ?? {}, deg = metrics?.deg ?? {}, unitless = metrics?.unitless ?? {};
  const given = metrics?.ratios && typeof metrics.ratios === 'object' ? metrics.ratios : {};
  let derived = {};
  try { derived = deriveRatios(mm, deg, unitless); } catch { derived = {}; }
  const ratios = { ...derived };
  for (const k of Object.keys(given)) ratios[k] = given[k];
  return { mm, ratios, deg, unitless, flags: metrics?.flags ?? {} };
}

/** Occlusion / covering state shared by classify and recommend. */
export function occlusionState(metrics, opts = {}) {
  const flags = metrics?.flags ?? {};
  const covering = opts.covering ?? (flags.covering && flags.covering !== 'detected' ? flags.covering : null) ?? 'none';
  const niqab = covering === 'niqab' || flags.niqab === true || (flags.niqab == null && !!flags.occludedLowerFace && !flags.beard);
  const beard = !niqab && !!(opts.beard ?? flags.beard);
  const fabricBounded = !!(opts.fabricBounded ?? flags.fabricBounded);
  const foreheadHidden = !!flags.occludedForehead || !!flags.occludedTemples || covering === 'hijab' || covering === 'ghutra' || niqab;
  return { covering, niqab, beard, fabricBounded, foreheadHidden };
}

/**
 * Raw feature values + z-scores (NOT inflated) from a contract Metrics object.
 * Missing / occluded / non-finite → null (never hallucinated).
 */
export function shapeFeatures(metrics, opts = {}) {
  const sex = normSex(opts.sex);
  const m = view(metrics);
  const occ = occlusionState(metrics, opts);
  const allowed = {
    R: !occ.niqab,
    F: !occ.niqab && !occ.fabricBounded && !occ.foreheadHidden,
    T: !occ.niqab && !occ.fabricBounded && !(occ.beard && m.flags.mouthCornersVisible === false),
    J: !occ.niqab && !occ.fabricBounded,
    P: !occ.niqab && !occ.fabricBounded,
  };
  const raw = {}, z = {}, source = {};
  for (const f of FEATURES) {
    raw[f] = null; z[f] = null; source[f] = null;
    if (!allowed[f]) continue;
    for (const src of FEATURE_SOURCES[f]) {
      const v = src.get(m);
      if (!fin(v) || v <= 0) continue;
      const pr = sourcePrior(f, src, sex, opts);
      const zz = pr.sign * (v - pr.mu) / pr.sd;
      if (!fin(zz)) continue;
      raw[f] = v; z[f] = zz; source[f] = src.id;
      break;
    }
  }
  const missing = FEATURES.filter((f) => z[f] == null);
  return { raw, z, source, missing, sex, ...occ };
}

/**
 * Translate an instrument feature value into 01's anthropometric terms by z-equivalence (same z under both
 * priors). recommend.js uses it for the heart rule a_heart = max(1, W_fh + 4 − W_cb), which is written in 01 mm.
 */
export function toFitScienceValue(feature, raw, sourceId, opts = {}) {
  if (!fin(raw)) return null;
  const src = (FEATURE_SOURCES[feature] ?? []).find((s) => s.id === sourceId) ?? (feature === 'E' ? { id: 'eyeSpacing', kind: 'ratio' } : null);
  if (!src) return null;
  const p = sourcePrior(feature, src, opts.sex, opts);
  const q = fitSciencePrior(feature, opts.sex);
  const z = p.sign * (raw - p.mu) / p.sd;
  return q.mu + z * q.sd;
}

/** Eye-spacing trait z (01 §4) on the instrument; null if not measurable. */
export function eyeSpacingZ(metrics, sex, opts = {}) {
  const m = view(metrics);
  const v = first(m.ratios.eyeSpacing);
  if (!fin(v)) return null;
  const pr = sourcePrior('E', { id: 'eyeSpacing', kind: 'ratio' }, sex, opts);
  const z = (v - pr.mu) / pr.sd;
  return fin(z) ? z : null;
}

// ---------- small linear algebra (Σ_z inverse over available features) ----------
function invert(mat) {
  const n = mat.length;
  const a = mat.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    if (Math.abs(a[p][c]) < 1e-12) return null;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c];
    for (let j = 0; j < 2 * n; j++) a[c][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = a[r][c];
      if (f !== 0) for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j];
    }
  }
  return a.map((row) => row.slice(n));
}
function quad(u, inv) {
  if (!inv) return u.reduce((s, x) => s + x * x, 0);
  let d = 0;
  for (let i = 0; i < u.length; i++) for (let j = 0; j < u.length; j++) d += u[i] * inv[i][j] * u[j];
  return d;
}

/** Soft membership from (already inflated) z-scores (01 §1.5 + 01b D6.2). */
export function membership(zInfl, opts = {}) {
  const o = { ...CLASSIFY_DEFAULTS, ...opts };
  const idx = FEATURES.map((f, i) => (zInfl[f] == null ? -1 : i)).filter((i) => i >= 0);
  const inv = Array.isArray(o.corr) ? invert(idx.map((i) => idx.map((j) => o.corr[i][j]))) : null;
  const logw = {};
  for (const k of SHAPES) {
    const P = PROTOTYPES[k];
    const u = idx.map((i) => {
      let s = P.s[i];
      if (o.beard && (i === 3 || i === 4)) s *= o.beardSdFactor;
      return (zInfl[FEATURES[i]] - P.mu[i]) / s;
    });
    logw[k] = -(idx.length ? quad(u, inv) : 0) / (2 * o.tau * o.tau) + Math.log(1 / SHAPES.length);
  }
  const mx = Math.max(...Object.values(logw));
  let sum = 0;
  const w = {};
  for (const k of SHAPES) { w[k] = Math.exp(logw[k] - mx); sum += w[k]; }
  const probs = {};
  for (const k of SHAPES) probs[k] = w[k] / sum;
  return probs;
}

export function entropyConfidence(probs, nMissing, penalty = CLASSIFY_DEFAULTS.missingPenalty) {
  let H = 0;
  for (const k of SHAPES) { const p = probs[k]; if (p > 0) H -= p * Math.log(p); }
  return Math.max(0, Math.min(1, (1 - H / Math.log(SHAPES.length)) * Math.pow(penalty, nMissing)));
}

const REASON_CODES = {
  R: ['length-below-average', 'length-above-average'],
  F: ['forehead-narrow', 'forehead-wide'],
  T: ['jaw-tapered', 'jaw-wide'],
  J: ['jaw-soft', 'jaw-angular'],
  P: ['chin-pointed', 'chin-broad'],
};

/**
 * Classify face shape (02 §8.2).
 * @param {object} metrics  contract 'ooo.metrics/1'
 * @param {object} [opts]   { sex:'F'|'M'|null, covering, beard, fabricBounded, priors, canonical, sdInflation, corr, tau }
 * @returns ShapeResult (02 §8.3) + { label, persona, unknown, unknownReason, missing, raw, source }
 */
export function classifyFaceShape(metrics, opts = {}) {
  const o = { ...CLASSIFY_DEFAULTS, ...opts };
  const f = shapeFeatures(metrics, o);
  const zInfl = {};
  for (const k of FEATURES) zInfl[k] = f.z[k] == null ? null : f.z[k] / o.sdInflation;
  const nAvail = FEATURES.length - f.missing.length;
  const probs = nAvail ? membership(zInfl, { ...o, beard: f.beard }) : Object.fromEntries(SHAPES.map((k) => [k, 1 / SHAPES.length]));
  const confidence = nAvail ? entropyConfidence(probs, f.missing.length, o.missingPenalty) : 0;
  const order = [...SHAPES].sort((a, b) => probs[b] - probs[a] || SHAPES.indexOf(a) - SHAPES.indexOf(b));
  const [primary, secondary] = order;
  const tjpMissing = ['T', 'J', 'P'].filter((k) => f.missing.includes(k)).length;

  let unknownReason = null;
  if (f.niqab) unknownReason = 'niqab';
  else if (f.fabricBounded) unknownReason = 'fabric';
  else if (tjpMissing >= 2 || f.missing.includes('R') || nAvail < 3) unknownReason = 'missing-features';
  else if (confidence < o.unknownConfidence) unknownReason = 'low-confidence';
  const unknown = unknownReason != null;

  let kind = 'unknown';
  if (!unknown) {
    const p1 = probs[primary], p2 = probs[secondary];
    kind = p1 >= o.singleLabelMinP && p2 < o.blendRatio * p1 ? 'single' : 'blend';
  }
  const displayOf = (k) => (f.beard && k === 'triangle' ? 'strong-jaw' : k);
  const label = unknown
    ? { kind: 'unknown', primary: null, secondary: null }
    : { kind, primary: displayOf(primary), secondary: kind === 'blend' ? displayOf(secondary) : null };

  const reasons = [];
  if (!unknown) {
    const cand = FEATURES.filter((k) => f.z[k] != null).map((k) => ({ k, z: zInfl[k] }))
      .sort((a, b) => Math.abs(b.z) - Math.abs(a.z) || FEATURES.indexOf(a.k) - FEATURES.indexOf(b.k));
    for (const c of cand) {
      if (Math.abs(c.z) < o.reasonZ) continue;
      reasons.push({ code: REASON_CODES[c.k][c.z > 0 ? 1 : 0], feature: c.k, value: round(f.raw[c.k], 3), z: round(c.z, 2) });
      if (reasons.length >= 3) break;
    }
    if (!reasons.length) reasons.push({ code: 'balanced', feature: null, value: null, z: 0 });
    if (f.beard) reasons.push({ code: 'beard-jawline', feature: 'J', value: null, z: null });
  }

  const features = {};
  for (const k of FEATURES) features[k] = f.z[k] == null ? null : round(zInfl[k], 4);

  return {
    schema: 'ooo.shape/1',
    probs,
    primary: unknown ? null : primary,
    secondary: unknown ? null : secondary,
    confidence: round(confidence, 4),
    features,                       // z-scores as used (inflated), null = missing
    raw: f.raw, source: f.source,
    missing: f.missing,
    unknown, unknownReason,
    label,
    persona: unknown ? null : {
      id: PERSONA_IDS[primary],
      blend: order.slice(0, 2).map((k) => ({ id: PERSONA_IDS[k], shape: k, w: round(probs[k], 3) })),
      overridden: false,
    },
    beard: f.beard,
    reasons,
    params: { priors: o.priors, sdInflation: o.sdInflation, tau: o.tau, sex: f.sex },
  };
}

/** A ShapeResult from the customer's own choice (S5 "pick your shape yourself"). Sizes stay measured. */
export function shapeFromOverride(shapeKey, base = null) {
  if (!SHAPES.includes(shapeKey)) throw new Error(`unknown shape '${shapeKey}'`);
  const probs = Object.fromEntries(SHAPES.map((k) => [k, k === shapeKey ? 1 : 0]));
  // 05 E-09 (RT-08): the beard rule holds for a chosen shape too — "triangle" is displayed «فكّ بارز» (01b C21)
  const display = shapeKey === 'triangle' && base?.beard ? 'strong-jaw' : shapeKey;
  return {
    schema: 'ooo.shape/1', probs, primary: shapeKey, secondary: null, confidence: 1,
    features: base?.features ?? {}, raw: base?.raw ?? {}, source: base?.source ?? {}, missing: base?.missing ?? [],
    unknown: false, unknownReason: null,
    label: { kind: 'single', primary: display, secondary: null },
    persona: { id: PERSONA_IDS[shapeKey], blend: [{ id: PERSONA_IDS[shapeKey], shape: shapeKey, w: 1 }], overridden: true },
    beard: !!base?.beard, reasons: [{ code: 'customer-choice', feature: null, value: null, z: null }],
    params: { override: true },
  };
}

/** Unknown-shape result (manual path without a shape choice, niqab, …). */
export function unknownShape(reason = 'missing-features') {
  return {
    schema: 'ooo.shape/1', probs: Object.fromEntries(SHAPES.map((k) => [k, 1 / SHAPES.length])), primary: null, secondary: null,
    confidence: 0, features: {}, raw: {}, source: {}, missing: [...FEATURES], unknown: true, unknownReason: reason,
    label: { kind: 'unknown', primary: null, secondary: null }, persona: null, beard: false, reasons: [], params: {},
  };
}

function round(v, d) { if (!fin(v)) return v; const k = 10 ** d; return Math.round(v * k) / k; }
