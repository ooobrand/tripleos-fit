// engine/recommend.js — Metrics + ShapeResult + catalog + prefs → ranked picks with reasons.
// PURE ESM: no DOM, no globals, deterministic (ties broken on frame id, 01b D16).
//
// Implements docs/01b-fit-science-review.md §D (AUTHORITATIVE) on top of docs/01-fit-science.md:
//   D7  size target: FTW*_aes = W_cb + Σp·a_k (+2 sun, total ≤ +6), clipped to the physical window
//       [W_temple+f_ab, W_temple+10+f_ab], optionally fused with the customer's own frame marking.
//   D12 SIZE FIRST: S = S_fit × (0.4 + 0.6·S_style). σ_W never enters S (only P_fit / wording).
//   Hard gates fail CLOSED: any non-finite gate input excludes the frame (D16).
//   D8 bridge · D9 vertical (δ-averaged brow/cheek) + family-relative depth · D10 PD/Rx/progressive
//   D11 graded matrix + family-relative refinement · D13 guard, MMR diversity, O-slots, never relax gates
//   D14 SizeConfidence and ShapeConfidence reported separately; "Fits you" only if P_fit ≥ 0.80.
//
// AMENDED by docs/05-verification-triage.md §3 (A1–A13), which wins where it differs from 01b §D:
//   A1 g_cheek = 1 unless the cheek contact is MEASURED (the 28/30 mm default only raises the 'cheekMayTouch' caveat)
//   A2 bridge: pads free within ±8 mm of the nose, fixed within ±2.5 mm (σ_nose); fixed gate |b| > 8 kept
//   A3 close-/wide-set trait only for |z_E| ≥ 1.5 · A5 soft shape guard for 0.15 ≤ p_k < 0.30 · A7 plano-sun PD tier
//   A8 "measured fit is the gate, the face decides": in the fit band (Δw within the plateau ± 1 mm and C_nw ≥ 0.85)
//      frames rank on S_style (fit terms only break near-ties); out of band they rank on S. Selection draws from the
//      pool P = inBand ∨ S ≥ 0.70·Smax with a style floor (E_p[M′] ≥ +0.5 preferred) and never one family.
//   A9 hysteresis on a rescan · A10 audience 'any' → unisex frames · A11 every "no / limited" notice names its cause ·
//      A12 reference fusion only for consistent evidence.
// ROUND 2 (docs/06 "not solved yet"): the in-band style term is measured / declared style only (S_shape, S_pref, a declared
//   colour, the low-bridge / Rx-asymmetry pads trait); brow coverage, depth, the eye-spacing / face-scale traits and the
//   camera undertone are tie-breaks ≤ 0.004. Frames within rank.tieWindow are equally styled and ordered by how centred
//   the eyes sit in the MODEL at the customer's width (pickBest). Type 'any' / 'both' («الاثنين») → The Match is the best
//   of either type and the trio holds ≥ 1 optical and ≥ 1 sun frame (typeMix). size.classes.likely = the Match's class.
//   Statement / Wildcard prefer a family not yet shown. XXL tier (> 151.5 mm).
//
// INSTRUMENT MAPPING (read this before trusting any mm). 01's size rules are written for a dispenser's
// face width (≈ caliper bizygomatic, ANSUR II scale: F 133.8, M 142.6 mm, pooled 138.2). measure.js
// reports MediaPipe-mesh widths: on the canonical (average, ECD 63 mm) face the contour W_cb is 154.8 mm,
// cheekWidth 234/454 153.3 mm and templeWidth 34/264 144.3 mm. Feeding raw mesh widths into 01's rules
// would size an average adult ~15 mm too wide (a whole size class). INSTRUMENT maps mesh → dispenser
// scale with UNCALIBRATED constants = population mean ÷ canonical value; the fit-kit study (01b D17.3)
// must replace them. Override via metrics.calibration.instrument or opts.instrument.

import { SHAPES, eyeSpacingZ, occlusionState, toFitScienceValue } from './classify.js';
import { familyOf, fitAttributes, sizeClassOf, FAMILIES, parseFrameMarking, isSoldOut } from './catalog.js';
import { reasonText, caveatText, notRecommendedText, noticeText, rescanNoticeCode, PERSONA_PROMISE } from './explain.js';
import { INSTRUMENT } from './config.js';
import { deriveRatios } from './measure.js';

// ------------------------------------------------------------------ 01b §B corrected matrix
export const SCORE_MATRIX = Object.freeze({
  frameCols: FAMILIES,
  matrix: {
    oval:     [ 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1],
    round:    [-2,-1, 2, 1, 2, 1, 0, 1, 1,-1,-1],
    square:   [ 2, 2,-1,-2, 0, 1, 2, 1, 0,-1, 2],
    oblong:   [ 1, 1,-1, 1, 1, 1, 2, 1, 1, 2, 1],
    heart:    [ 2, 2, 0,-1,-1,-1, 1,-2, 0,-1, 1],
    diamond:  [ 1, 2, 1, 0, 1, 2,-1, 2, 0,-1, 1],
    triangle: [ 0, 0, 0,-1, 1, 2, 1, 2, 0, 0,-1],
  },
  grade: {
    oval:     ['A','A','A','A','A','A','A','A','C','B','B'],
    round:    ['A','B','A','A','A','B','C','B','C','B','B'],
    square:   ['A','A','B','A','C','B','B','B','C','B','B'],
    oblong:   ['B','B','A','B','B','B','B','B','C','B','C'],
    heart:    ['A','A','C','C','B','C','C','A','C','C','B'],
    diamond:  ['B','B','C','C','B','B','C','B','C','C','C'],
    triangle: ['B','B','C','C','B','A','B','A','C','C','C'],
  },
  gradeWeight: { A: 1.0, B: 0.75, C: 0.5 },
});

/** 01b §B familyNorms (defaults; D11 refinement and D9 relative depth use deviations from these). */
export const FAMILY_NORMS = Object.freeze({
  round:     { cornerRoundness: 1.00, topWeight: 0.0, upsweep: 0.00, depthRatio: 0.95 },
  oval:      { cornerRoundness: 0.85, topWeight: 0.0, upsweep: 0.00, depthRatio: 0.72 },
  rectangle: { cornerRoundness: 0.25, topWeight: 0.1, upsweep: 0.00, depthRatio: 0.58 },
  square:    { cornerRoundness: 0.25, topWeight: 0.1, upsweep: 0.00, depthRatio: 0.88 },
  wayfarer:  { cornerRoundness: 0.35, topWeight: 0.5, upsweep: 0.35, depthRatio: 0.74 },
  cateye:    { cornerRoundness: 0.55, topWeight: 0.6, upsweep: 0.90, depthRatio: 0.68 },
  aviator:   { cornerRoundness: 0.70, topWeight: 0.3, upsweep: 0.10, depthRatio: 0.88 },
  browline:  { cornerRoundness: 0.50, topWeight: 0.9, upsweep: 0.20, depthRatio: 0.72 },
  geometric: { cornerRoundness: 0.30, topWeight: 0.0, upsweep: 0.00, depthRatio: 0.88 },
  butterfly: { cornerRoundness: 0.70, topWeight: 0.3, upsweep: 0.50, depthRatio: 0.90 },
  panto:     { cornerRoundness: 0.80, topWeight: 0.0, upsweep: 0.00, depthRatio: 0.86 },
});

/** 01 §6.2 refinement sensitivities τ (per face shape). */
export const REFINE_TAU = Object.freeze({
  top:   { heart: -1, triangle: +1, diamond: +0.5 },
  up:    { round: +0.5, diamond: +0.5, triangle: +0.5, heart: -0.5 },
  round: { square: +1, round: -1, heart: +0.5 },
});

/** 01 §6.4 adjacent families (oversized renamed butterfly, 01b C23). */
const ADJACENT_GROUPS = [['round', 'oval', 'panto'], ['rectangle', 'square', 'wayfarer'], ['cateye', 'browline'], ['aviator', 'butterfly'], ['geometric', 'square']];

/** 01 §5.2 colour-family affinity (grade C). */
export const COLOUR_AFFINITY = Object.freeze({
  honey_tortoise: { warm: 1, neutral: 0.5, cool: -0.5 }, dark_tortoise: { warm: 0.5, neutral: 0.5, cool: 0 },
  gold: { warm: 1, neutral: 0.5, cool: -0.5 }, olive: { warm: 1, neutral: 0.5, cool: -0.5 },
  warm_brown: { warm: 1, neutral: 0.5, cool: -0.5 }, coral: { warm: 0.5, neutral: 0, cool: -0.5 },
  black: { warm: 0, neutral: 0.5, cool: 1 }, silver: { warm: -0.5, neutral: 0.5, cool: 1 },
  grey_blue: { warm: -0.5, neutral: 0.5, cool: 1 }, plum: { warm: -0.5, neutral: 0, cool: 1 },
  rose: { warm: -0.25, neutral: 0, cool: 0.5 }, crystal: { warm: 0, neutral: 0.5, cool: 0.5 },
});
const TINT_AFFINITY = { brown: { warm: 0.5, neutral: 0.25, cool: 0 }, green: { warm: 0.5, neutral: 0.25, cool: 0 }, smoke: { warm: 0, neutral: 0.25, cool: 0.5 }, rose: { warm: 0, neutral: 0, cool: 0.25 } };

/** Mesh → dispenser-scale mapping (UNCALIBRATED; see header). Single source: engine/config.js CALIBRATION.instrument. */
export { INSTRUMENT };

export const FIT_RULES = Object.freeze({
  version: '01b-D+05§3·2026-09-28',
  aK: { oval: 1, round: -1, square: 0, oblong: 3, diamond: 1, triangle: 2 },   // heart computed (D7)
  aUnknown: 1, aHeartMin: 1, heartMarginMm: 4, sunAddMm: 2, targetAddCapMm: 6,
  fabricAllowanceMm: { over: 4, under: 0, unknown: 2 },
  templeWindowMm: [0, 10],
  width: {
    plateau: { optical: [-2, 3], sun: [-2, 4] },
    narrowSd: 2.5, wideSd: { optical: 3.5, sun: 4.5 },
    gate: { optical: [-6, 8], sun: [-6, 10] },
  },
  temple: { gate: [-3, 14], sd: 2 },
  pFitWindow: [-4, 6], fitsYouMin: 0.80, likelyFitsMin: 0.55, singleClassMin: 0.75,
  // round 2: XXL (> 151.5, one more 6 mm step) for the widest faces (GT12 156 mm); zones / classes carry it like the others
  sizeBands: [125.5, 131.5, 138.5, 145.5, 151.5], sizeLabels: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
  templeLengthBySize: { XS: 135, S: 135, M: 140, L: 145, XL: 150, XXL: 150 },
  pd: {
    // closeSetZ −1.5 (05 A3, was −1): the narrowed plateau and the close-/wide-set reasons need |z_E| ≥ 1.5 until the pilot
    negSd: 2.5, gateLo: -6, closeSetZ: -1.5, closeSetPlateauHi: 6,
    plano: { hi: 8, sd: 4, gateHi: 14 },
    planoSun: { hi: 10, sd: 5, gateHi: 14 },       // 05 A7: sunglasses without Rx — no prism at F = 0 (gate unchanged)
    rxLow: { hi: 8, sd: 3, gateHi: 12 },          // |F| < 2.75 D
    rxMid: { hi: 6, sd: 2.5, gateHi: 10, wrapMax: 5 },     // 2.75 ≤ |F| < 4
    rxHigh: { hi: 4, sd: 2, gateHi: 8, aMax: 54, aSoft: 52, aSoftSd: 2, edSoft: 56, edSoftPlus: 52, edSd: 2 },
  },
  // 05 A2: b = BW − W_nb is free within padsFreeMm (adjustable pads) / fixedFreeMm (= σ_nose, fixed bridges) until
  // noseScale is calibrated (D-6); beyond it a Gaussian (pads σ 4, fixed σ √(2² + 2.5²) = 3.2); fixed gate |b| > 8 kept
  bridge: { noseSd: 2.5, fitSd: { fixed: 2, pads: 4 }, gateAbs: 8, fixedFreeMm: 2.5, padsFreeMm: 8, lowBridgeFactor: 0.6, lowBridgeMarginMm: 2, unknownFixed: 0.9 },
  vertical: { delta0: 2, deltaSpread: 3, deltaWeights: [0.25, 0.5, 0.25], browHi: 6, browLoFactor: { optical: 0.5, sun: 1.0 }, browSd: 3,
              cheekClear: 2, cheekSd: 2.5, cheekDefault: { F: 28, M: 30, pooled: 29 }, cheekRiseMm: 4,
              browThicknessDefault: { F: 7.5, M: 9.5, pooled: 8.5 } },
  depth: { k: 0.06, clip: 0.12, sunAdd: 0.03, sd: 0.10 },
  progressive: { fhMin: { standard: 17, short: 14 }, minBelow: 9 },
  exponents: { pd: 0.6, b: 0.4, cheek: 0.5, t: 0.2, top: 0.5, rho: 0.5 },
  style: { shape: 0.45, prop: 0.20, feat: 0.15, col: 0.10, pref: 0.10 },
  composite: { base: 0.4, style: 0.6 },
  // 05 A8 ranking: in the fit band (Δw ∈ plateau ± eqMm, C_nw ≥ band) rank = 1 + S_style + tie-breaks; else rank = S.
  // styleFloorM: E_p[M′] a pick should reach (tiers); boldShapeWindow: the bold bonus only near the tier's best S_shape;
  // softGuardP: A5 soft guard lower bound; outOfBandMinRel: pool floor S ≥ 0.70·Smax; hysteresis: A9 rescan margin.
  rank: { eqMm: 1, band: 0.85, gwTie: 0.02, coreTie: 0.02, comfortTie: 0.03, styleFloorM: 0.5, boldShapeWindow: 0.10, softGuardP: 0.15, outOfBandMinRel: 0.70, hysteresis: 0.02, asymNudge: 0.005,
          // round 2 (T-01 / K6): the in-band style term is MEASURED / DECLARED style only (S_shape, S_pref, S_col). Near-ties are
          // broken by the MEASURED fit centre — between sizes of one model the width nearest the plateau centre (widthCentreTie
          // per mm), between models how centred the eyes sit in the model at the customer's width (pdCentreTie per mm of the
          // model's frame PD − PD off the PD-plateau centre, pickBest) — then by the UNCALIBRATED terms (brow coverage g_top —
          // browOffsetMm D-7; family-relative depth g_rho and the S_feat traits — canonical-centred priors D-2), tie weight only.
          widthCentreTie: 0.001, pdCentreTie: 0.003, uncalTie: 0.004, featTie: 0.004,
          // tieWindow: frames within 0.01 of rankCore (≈ 0.05 matrix point — below any grade step, the size of refinement
          // noise) are equally styled; pdTieTol: numerically equal lens centres (pickBest)
          tieWindow: 0.01, pdTieTol: 0.01 },
  // minRel: legacy name of rank.outOfBandMinRel (01b D13's 0.80·S1 floor is replaced by the A8 pool)
  selection: { minRel: 0.70, lambda: 0.35, boldBonus: 0.1, guardM: -0.75, guardTol: 0.05, guardP: 0.30, count: 3 },
  boostMax: 0.03,
  cardAvailable: false,   // 01b D2: the card ruler is enabled only when a card-edge detector ships (not in v1)
  // mapMm 4.0 dispenser mm (05 A4): the mesh→caliper mapping is uncalibrated (±3 % ≈ ±4 mm on a 141 mm face)
  sigmaW: { mapMm: 4.0, floor: { iris: 6.0, card: 4.0, 'pd-override': 4.0 }, floorDefault: 6.0, estimateMin: 7.0 },
  // 05 A12: reference fusion only for consistent evidence (z = |cam − ref| / hypot(σ_cam, σ_ref))
  referenceFusion: { inflateZ: 1.5, conflictZ: 2.5 },
  // 05 E-06 / E-11 measurement plausibility
  lensCheck: { confirmZ: 0.5, sigmaInflateFromZ: 0.8, sigmaInflateToZ: 1.5, sigmaInflatePerZ: 0.06 },
  sizeConfidence: { high: 3, medium: 5 },
  reference: { endpiece: { metal: 5, titanium: 5, acetate: 7, unknown: 6 }, sigma: 3.6, feedbackMm: { tight: 3, loose: -3, fits: 0 },
               ranges: { lensWidth: [40, 62], bridge: [12, 24], templeLength: [120, 155] } },
  betaExEx: 1.48, templeFromCheekMm: 4,
  sanity: { pd: [50, 78], wcb: [112, 172], distance: [300, 550], distanceTolRel: 0.01 },   // tolerance: as quality.js (05 E-11)
  kids: { pdMax: 54, wcbMax: 118 },
  rxCameraPdMax: { iris: 1.5, card: 2.5 },
  faceWidthPrior: { F: { mu: 133.8, sd: 5.6 }, M: { mu: 142.6, sd: 6.2 }, pooled: { mu: 138.2, sd: 7.3 } },
  plusPreferredFamilies: ['round', 'oval', 'panto'], plusOtherFamilyFactor: 0.92,
  rimFactor: { high: { full: 1, semi: 0.8, rimless: 0.6 }, mid: { full: 1, semi: 0.95, rimless: 0.9 } },
});

// ------------------------------------------------------------------ small math
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const pos = (v) => fin(v) && v > 0;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r1 = (v) => (fin(v) ? Math.round(v * 10) / 10 : v);
const r3 = (v) => (fin(v) ? Math.round(v * 1000) / 1000 : v);
const gauss = (x, sd) => Math.exp(-0.5 * (x / sd) ** 2);
function erf(x) {
  const s = Math.sign(x); const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}
export const Phi = (x) => 0.5 * (1 + erf(x / Math.SQRT2));

const colIdx = (f) => FAMILIES.indexOf(f);
export function mEff(k, family) {
  const i = colIdx(family);
  if (i < 0 || !SCORE_MATRIX.matrix[k]) return NaN;
  return SCORE_MATRIX.matrix[k][i] * SCORE_MATRIX.gradeWeight[SCORE_MATRIX.grade[k][i]];
}
/** D11 refined matrix value M′[k, frame]. */
export function mPrime(k, at) {
  const norm = FAMILY_NORMS[at.family];
  const base = mEff(k, at.family);
  if (!norm || !fin(base)) return NaN;
  const dv = (v, n) => (fin(v) ? v - n : 0);
  const adj = dv(at.topWeight, norm.topWeight) * (REFINE_TAU.top[k] ?? 0)
            + dv(at.upsweep, norm.upsweep) * (REFINE_TAU.up[k] ?? 0)
            + dv(at.cornerRoundness, norm.cornerRoundness) * (REFINE_TAU.round[k] ?? 0);
  return clamp(base + 0.5 * adj, -2, 2);
}
const isAdjacent = (a, b) => a !== b && ADJACENT_GROUPS.some((g) => g.includes(a) && g.includes(b));
export function boldnessOf(at) {
  const rv = fin(at.rimVisualWeight) ? at.rimVisualWeight : 0;
  const tw = fin(at.topWeight) ? Math.abs(at.topWeight) : 0;
  const up = fin(at.upsweep) ? at.upsweep : 0;
  return 0.5 * rv + 0.3 * tw + 0.2 * up;
}

// ------------------------------------------------------------------ profile (all customer-side inputs)

function sexOf(prefs) {
  if (prefs?.sex === 'F' || prefs?.sex === 'M') return prefs.sex;
  if (prefs?.audience === 'women') return 'F';
  if (prefs?.audience === 'men') return 'M';
  return null;
}
const sexKey = (sex) => (sex === 'F' || sex === 'M' ? sex : 'pooled');

function rxInfo(rx) {
  if (!rx) return { present: false, valid: true, Fmax: 0, sign: 0, tier: 'plano', progressive: false, label: null };
  const sph = rx.sph, cyl = fin(rx.cyl) ? rx.cyl : 0;
  if (!fin(sph)) return { present: true, valid: false, Fmax: NaN, sign: 0, tier: 'invalid', progressive: !!rx.progressive, label: null };
  const m1 = sph, m2 = sph + cyl;
  const main = Math.abs(m1) >= Math.abs(m2) ? m1 : m2;
  const Fmax = Math.abs(main);
  const tier = Fmax >= 4 ? 'rxHigh' : Fmax >= 2.75 ? 'rxMid' : Fmax > 0 ? 'rxLow' : 'plano';
  const label = `${main > 0 ? '+' : main < 0 ? '−' : ''}${Math.abs(main).toFixed(2)}`;
  return { present: true, valid: true, Fmax, sign: Math.sign(main), tier, progressive: !!rx.progressive, design: rx.design === 'short' ? 'short' : 'standard', label };
}

function parseReference(ref0) {
  if (!ref0) return null;
  const ref = typeof ref0 === 'string' ? (parseFrameMarking(ref0) ?? { lensWidth: NaN }) : ref0;
  const R = FIT_RULES.reference;
  const A = ref.lensWidth, DBL = ref.bridge, TL = ref.templeLength;
  const ok = fin(A) && A >= R.ranges.lensWidth[0] && A <= R.ranges.lensWidth[1] && fin(DBL) && DBL >= R.ranges.bridge[0] && DBL <= R.ranges.bridge[1]
    && (TL == null || (fin(TL) && TL >= R.ranges.templeLength[0] && TL <= R.ranges.templeLength[1]));
  if (!ok) return { valid: false };
  const e = R.endpiece[ref.material] ?? R.endpiece.unknown;
  const fb = R.feedbackMm[ref.feedback] ?? 0;
  return { valid: true, A, DBL, TL: fin(TL) ? TL : null, ftw: 2 * A + DBL + 2 * e + fb, fpd: A + DBL, sigma: R.sigma, material: ref.material ?? 'unknown', feedback: ref.feedback ?? null };
}

/**
 * Build the customer fit profile in dispenser-scale mm (01 symbols). Pure.
 * @returns profile object (see fields below); never throws on missing data.
 */
export function fitProfile(metrics, shape, prefs0 = {}, opts = {}) {
  const prefs = prefs0 && typeof prefs0 === 'object' ? prefs0 : {};   // 05 E-11 (RT-36): prefs may be null
  const Rl = FIT_RULES;
  const inst = { ...INSTRUMENT, ...(metrics?.calibration?.instrument ?? {}), ...(opts.instrument ?? {}) };
  const mm = metrics?.mm && typeof metrics.mm === 'object' ? metrics.mm : {};
  const sd = metrics?.sd && typeof metrics.sd === 'object' ? metrics.sd : {};
  const flags = metrics?.flags && typeof metrics.flags === 'object' ? metrics.flags : {};
  const sex = sexOf(prefs);
  const sk = sexKey(sex);
  const manual = !metrics || metrics.source === 'manual';
  const scaleMethod = manual ? null : (metrics?.calibration?.scaleMethod ?? 'iris');
  // 05 E-11 (RT-07): a fabric-bounded contour the customer REPORTED counts like a detected one
  const occ = occlusionState(metrics, { covering: prefs.covering, ...(prefs.fabricBounded === true ? { fabricBounded: true } : {}) });
  const covering = occ.covering;
  const beard = occ.beard || (!!prefs.beard && !occ.niqab);
  const fabricBounded = occ.fabricBounded;
  const niqab = occ.niqab;
  // coloured lenses: a "yes" (prefs / the scan's userReports) vs the scale-free z-test alone (05 E-11: noRuler wording)
  const lensAnswered = prefs.coloredLenses === true || flags.coloredLensReported === true;
  const coloredLens = !!(lensAnswered || flags.coloredLensSuspected || flags.coloredLensSuspect);
  const glasses = !!(flags.glassesWorn || prefs.wearingGlasses);
  const childSized = !manual && flags.childSized === true && flags.irisScaleDisabled === true;   // 05 E-11 (RT-05)
  const photoScale = !manual && flags.scaleUnreliable === 'photo-focal-unknown';               // 05 E-06 (RT-16)
  const irisDisabled = !manual && (flags.irisScaleDisabled === true || scaleMethod === 'disabled' ||
    (coloredLens && (scaleMethod === 'iris' || scaleMethod == null)));
  const ref = parseReference(prefs.refMarking);
  const refOk = !!ref?.valid;
  const rx = rxInfo(prefs.rx);
  const notes = [];
  const blockers = [];

  if (!manual) {
    if (glasses) blockers.push({ code: 'remove-glasses', prompt: 'remove_glasses' });
    const dist = metrics?.scale?.distanceMm;
    const dTol = Rl.sanity.distanceTolRel ?? 0;
    if (fin(dist) && dist < Rl.sanity.distance[0] * (1 - dTol)) blockers.push({ code: 'move-back', prompt: 'move_back' });
    if (fin(dist) && dist > Rl.sanity.distance[1] * (1 + dTol)) blockers.push({ code: 'move-closer', prompt: 'move_closer' });
    if (metrics?.rescan?.needed === true && !blockers.length) {
      const h = metrics.rescan.hint;
      // 05 E-09 (RT-11): the blocker names the cause — 'rescan-<hint>' — and only a hint-less rescan is generic
      blockers.push(h === 'move-back' ? { code: 'move-back', prompt: 'move_back' } : h === 'move-closer' ? { code: 'move-closer', prompt: 'move_closer' }
        : { code: rescanNoticeCode(h), prompt: 'rescan', hint: h ?? null, reasons: metrics.rescan.reasons ?? [] });
    }
  }
  const cameraMm = !manual && blockers.length === 0 && !irisDisabled;
  // ratios (scale-free) remain usable with coloured lenses; nothing is usable through spectacle lenses
  const cameraRatios = !manual && blockers.length === 0;

  // --- widths (dispenser scale). For covered faces measure.js stores the 01b D6.4 estimate (β̂ = 1.48 on dispenser
  //     ex–ex, lower-bounded by the visible width) in mm.W_cb_est (mesh mm); it is recomputed here only if absent.
  const exExMesh = pos(mm.exEx) ? mm.exEx : (pos(mm.eyeCentreDist) && pos(mm.eyeWidth) ? mm.eyeCentreDist + mm.eyeWidth : NaN);
  const exEx01 = exExMesh * inst.exExScale;
  const covered = niqab || fabricBounded || !!flags.widthEstimated;
  let W_cb = NaN, wSource = null, wKey = null;
  if (cameraMm) {
    const est = pos(mm.W_cb_est) ? mm.W_cb_est * inst.wcbScale : Rl.betaExEx * exEx01;
    const visible = !niqab && pos(mm.cheekWidth) ? mm.cheekWidth * inst.cheekScale : NaN;
    if (covered) {
      if (fin(visible) && fin(est)) { W_cb = Math.max(visible, est); wSource = visible > est ? 'visible-lower-bound' : 'ex-ex-estimate'; }
      else if (fin(est)) { W_cb = est; wSource = 'ex-ex-estimate'; }
      else if (fin(visible)) { W_cb = visible; wSource = 'visible-lower-bound'; }
    } else if (pos(mm.W_cb)) { W_cb = mm.W_cb * inst.wcbScale; wSource = 'camera'; wKey = 'W_cb'; }
    else if (fin(visible)) { W_cb = visible; wSource = 'camera'; wKey = 'cheekWidth'; }
  }
  const faceMeasured = wSource === 'camera';
  let W_temple = NaN, templeSource = null;
  if (cameraMm && !covered && !flags.occludedTemples) {
    if (pos(mm.templeWidth)) { W_temple = mm.templeWidth * inst.templeScale; templeSource = 'camera'; }
    else if (pos(mm.W_temple)) { W_temple = mm.W_temple * inst.contourTempleScale; templeSource = 'camera'; }
  }
  if (!fin(W_temple) && fin(W_cb)) { W_temple = W_cb - Rl.templeFromCheekMm; templeSource = 'estimate'; }   // D16 default

  // σ_W (D4) — used ONLY for P_fit, SizeConfidence and wording (never in S, 01b C2).
  // measure.js's sd for W_cb / cheekWidth already contains σ_map; we only rescale it to dispenser mm.
  let sigmaW = NaN;
  if (fin(W_cb)) {
    let s0 = NaN;
    if (wKey === 'W_cb' && pos(sd.W_cb)) s0 = sd.W_cb * inst.wcbScale;
    else if (wKey === 'cheekWidth' && pos(sd.cheekWidth)) s0 = sd.cheekWidth * inst.cheekScale;
    else if (fin(metrics?.scale?.relSd)) s0 = Math.hypot(W_cb * metrics.scale.relSd, Rl.sigmaW.mapMm);
    const floor = Rl.sigmaW.floor[scaleMethod] ?? Rl.sigmaW.floorDefault;
    sigmaW = fin(s0) ? Math.max(s0, floor) : floor;
    if (!faceMeasured) sigmaW = Math.max(sigmaW, Rl.sigmaW.estimateMin);
  }
  // 05 E-06 (RT-03): an iris a little large for the eye (0.8 < z ≤ 1.5, below the coloured-lens flag) makes the iris
  // ruler less trustworthy: σ_scale += (z − 0.8)·0.06. WORDING ONLY — σ_W, P_fit and the size classes (invariant 11).
  // the z the lens decision used (joint iris / ex–ex / width, round 2), else the ex–ex-only z of older metrics
  const irisZ = fin(metrics?.checks?.irisLensZ) ? metrics.checks.irisLensZ : fin(metrics?.checks?.irisToExExZ) ? metrics.checks.irisToExExZ : NaN;
  const LC = Rl.lensCheck;
  if (fin(sigmaW) && fin(W_cb) && scaleMethod === 'iris' && fin(irisZ) && irisZ > LC.sigmaInflateFromZ && irisZ <= LC.sigmaInflateToZ) {
    const s0 = fin(metrics?.scale?.relSd) ? metrics.scale.relSd : 0.035;
    const add = (irisZ - LC.sigmaInflateFromZ) * LC.sigmaInflatePerZ;
    sigmaW = Math.sqrt(Math.max(0, sigmaW ** 2 - (W_cb * s0) ** 2) + (W_cb * (s0 + add)) ** 2);
  }

  // sanity (01 §3.2) on measured values
  const pdCam = cameraMm && pos(mm.pd) ? mm.pd : NaN;
  if (cameraMm) {
    if (faceMeasured && fin(W_cb) && (W_cb < Rl.sanity.wcb[0] || W_cb > Rl.sanity.wcb[1])) blockers.push({ code: 'rescan', prompt: 'rescan', field: 'faceWidth' });
    if (fin(pdCam) && (pdCam < Rl.sanity.pd[0] || pdCam > Rl.sanity.pd[1])) blockers.push({ code: 'rescan', prompt: 'rescan', field: 'pd' });
  }
  const blocked = blockers.length > 0;
  const cameraSize = cameraMm && !blocked && fin(W_cb) && fin(W_temple);
  // 05 E-06 (MEAS-03.3): a very small iris-scaled face with a slightly large iris is the signature of tinted / circle
  // lenses just under the detector → ask ("are you wearing coloured lenses?") instead of sizing silently.
  const fpS = FIT_RULES.faceWidthPrior[sk];
  const confirmLenses = cameraSize && faceMeasured && scaleMethod === 'iris' && !lensAnswered && fin(irisZ) && irisZ > LC.confirmZ
    && W_cb < fpS.mu - 2 * fpS.sd;

  // --- shape-dependent width addition
  const known = !!shape && !shape.unknown && shape.probs;
  const F01 = known && fin(shape?.raw?.F) ? toFitScienceValue('F', shape.raw.F, shape.source?.F, { sex, priors: shape.params?.priors }) : null;
  const W_fh01 = fin(F01) && fin(W_cb) ? F01 * W_cb : NaN;
  const aHeart = fin(W_fh01) ? Math.max(Rl.aHeartMin, W_fh01 + Rl.heartMarginMm - W_cb) : Rl.aHeartMin;
  let sumPA = Rl.aUnknown;
  if (known) {
    sumPA = 0;
    for (const k of SHAPES) sumPA += (shape.probs[k] ?? 0) * (k === 'heart' ? aHeart : Rl.aK[k]);
  }
  // D7 f_ab: 4 over fabric · 0 under / no covering / ghutra default · 2 covering with placement unknown. A covering the
  // camera DETECTED over the temples (measure.js flags.covering 'detected') is a covering of unknown kind: placement
  // unknown until the customer answers the S5 question (prompt 'temple-placement', 01b C27).
  const coveredTemples = covering === 'hijab' || covering === 'niqab' || ((covering === 'none' || !covering) && flags.covering === 'detected' && !!flags.occludedTemples);
  const fAb = prefs.templesOverFabric === true ? Rl.fabricAllowanceMm.over : prefs.templesOverFabric === false ? Rl.fabricAllowanceMm.under
    : coveredTemples ? Rl.fabricAllowanceMm.unknown : 0;

  // reference-only fallbacks (documented defaults, D16 style — never "skip the gate")
  let W_templeEff = W_temple, templeSourceEff = templeSource;
  if (!cameraSize && refOk) { W_templeEff = ref.ftw - fAb - (Rl.templeWindowMm[0] + Rl.templeWindowMm[1]) / 2; templeSourceEff = 'reference'; }

  const targets = {};
  let refConflict = false;
  for (const type of ['optical', 'sun']) {
    let cam = null;
    if (cameraSize) {
      const add = Math.min(Rl.targetAddCapMm, sumPA + (type === 'sun' ? Rl.sunAddMm : 0));
      const aes = W_cb + add;
      const lo = W_temple + fAb + Rl.templeWindowMm[0], hi = W_temple + fAb + Rl.templeWindowMm[1];
      cam = { aes, window: [lo, hi], value: clamp(aes, lo, hi), sigma: sigmaW, clipped: aes < lo ? 'up' : aes > hi ? 'down' : null };
    }
    let value = NaN, sigma = NaN, source = null, fusionZ = null;
    if (cam && refOk) {
      const refVal = ref.ftw + (type === 'sun' ? Rl.sunAddMm : 0);
      // 05 A12 (RT-45): fuse only consistent evidence. z > 2.5 → keep the camera and ask; 1.5 < z ≤ 2.5 → σ × z
      const z = Math.abs(cam.value - refVal) / Math.hypot(cam.sigma, ref.sigma);
      fusionZ = r3(z);
      if (z > Rl.referenceFusion.conflictZ) { value = cam.value; sigma = cam.sigma; source = 'camera'; refConflict = true; }
      else {
        const w1 = 1 / cam.sigma ** 2, w2 = 1 / ref.sigma ** 2;
        value = (cam.value * w1 + refVal * w2) / (w1 + w2); sigma = 1 / Math.sqrt(w1 + w2); source = 'camera+reference';
        if (z > Rl.referenceFusion.inflateZ) sigma *= z;
      }
    } else if (cam) { value = cam.value; sigma = cam.sigma; source = 'camera'; }
    else if (refOk) { value = ref.ftw + (type === 'sun' ? Rl.sunAddMm : 0); sigma = ref.sigma; source = 'reference'; }
    targets[type] = { value, sigma, source, cam, ref: refOk ? ref.ftw : null, fusionZ };
  }
  const sizeAvailable = fin(targets.optical.value);

  // --- PD
  let PD = NaN, pdSource = null, sigmaPD = NaN;
  if (fin(pdCam) && !blocked) {
    PD = pdCam; pdSource = scaleMethod === 'pd-override' ? 'user' : 'camera';
    sigmaPD = fin(sd.pd) ? sd.pd : NaN;
  } else if (refOk) {
    PD = ref.fpd - (FIT_RULES.pd.plano.hi / 2); pdSource = 'reference-estimate';   // centre of the customer's own frame's plateau
  }
  const rxLimit = FIT_RULES.rxCameraPdMax[scaleMethod === 'card' ? 'card' : 'iris'];
  // 05 E-06 (RT-01): a camera PD goes to a prescription order only when the scan KNOWS no spectacles were worn — the
  // customer answered "no" (or a segmenter checked) — because lenses kept on bias the PD by up to 4 mm unseen.
  const glassesRuledOut = flags.glassesChecked === true && flags.glassesWorn === false;
  const cameraPDAllowedForOrder = !rx.present ? null
    : pdSource === 'user' ? true
    : !rx.valid || rx.progressive ? false
    : pdSource === 'camera' ? rx.Fmax <= rxLimit && glassesRuledOut : false;

  // --- other fit inputs
  const W_nb = cameraMm && !blocked && !niqab && pos(mm.noseWidthPads) ? mm.noseWidthPads * inst.noseScale : NaN;
  const browLow = cameraRatios && !blocked && fin(mm.browToPupil) && !irisDisabled ? mm.browToPupil + inst.browOffsetMm : NaN;
  const tBrow = fin(mm.browThickness) ? mm.browThickness : Rl.vertical.browThicknessDefault[sk];
  // 05 A1: the cheek contact height scores a frame ONLY when it was measured (D9 smile test); the population default
  // (28 F / 30 M / 29 pooled, −4 with a cheek rise) is never a score factor — it only raises the 'cheekMayTouch' caveat.
  const cheekRise = flags.cheekRise ? Rl.vertical.cheekRiseMm : 0;
  const hCheekMeasured = !niqab && fin(mm.cheekContact);
  const hCheek = hCheekMeasured ? mm.cheekContact - cheekRise : NaN;
  const hCheekDefault = niqab ? NaN : Rl.vertical.cheekDefault[sk] - cheekRise;
  const zR = known && fin(shape.features?.R) ? shape.features.R : 0;
  const eyeZ = cameraRatios && !blocked ? eyeSpacingZ(metrics, sex) : null;
  const fp = FIT_RULES.faceWidthPrior[sk];
  const faceScaleZ = beard ? 1 : (faceMeasured ? (W_cb - fp.mu) / fp.sd : null);
  // low / flat nasal bridge (01 §3.5, D8): measure.js flag, else bridge projection z < −1 on the canonical-centred prior
  const bRel = fin(metrics?.ratios?.bridgeRel) ? metrics.ratios.bridgeRel : (deriveRatios(mm, metrics?.deg ?? {}, metrics?.unitless ?? {}).bridgeRel ?? NaN);   // single ratio definition (measure.js)
  const lowBridge = !niqab && (flags.lowBridge === true || (flags.lowBridge == null && fin(bRel) && (bRel / 0.32222 - 1) / 0.12 < -1));
  // asymmetry (01 §4, D6.5): pupil height on the midline axis, flagged only when the canthal line agrees
  const dh = fin(mm.pupilHeightDiff) ? Math.abs(mm.pupilHeightDiff) : NaN;
  const dc = fin(mm.canthalHeightDiff) ? Math.abs(mm.canthalHeightDiff) : NaN;
  const hwa = fin(metrics?.unitless?.halfWidthAsym) ? metrics.unitless.halfWidthAsym : (fin(metrics?.ratios?.halfWidthAsym) ? metrics.ratios.halfWidthAsym : NaN);
  const adjustmentNeeded = typeof flags.asymmetry === 'boolean'
    ? flags.asymmetry || (fin(hwa) && hwa >= 0.04)
    : (fin(dh) && fin(dc) && dh >= 2 && dc >= 2 && Math.sign(mm.pupilHeightDiff) === Math.sign(mm.canthalHeightDiff)) || (fin(hwa) && hwa >= 0.04);
  const kids = childSized || (!coloredLens && faceMeasured && fin(PD) && fin(W_cb) && PD < Rl.kids.pdMax && W_cb < Rl.kids.wcbMax);
  const templeLengthScored = !(covering === 'hijab' || covering === 'niqab' || covering === 'ghutra');

  // --- colour inputs (01 §5)
  let undertone = null, cUnder = 0, colourDeclared = false;
  const jew = prefs.jewellery;
  if (jew === 'gold' || jew === 'silver' || jew === 'both') { undertone = jew === 'gold' ? 'warm' : jew === 'silver' ? 'cool' : 'neutral'; cUnder = 0.6; colourDeclared = true; }
  else if (metrics?.skin && !flags.lowLight && ['warm', 'neutral', 'cool'].includes(metrics.skin.undertone)) {
    undertone = metrics.skin.undertone; cUnder = Math.min(0.3, fin(metrics.skin.confidence) ? metrics.skin.confidence : 0);
  }
  const ita = metrics?.skin && !flags.lowLight && fin(metrics.skin.ita) ? metrics.skin.ita : NaN;
  const cDepth = fin(ita) ? Math.min(0.5, fin(metrics.skin.confidence) ? metrics.skin.confidence : 0) : 0;

  // --- status
  let status = 'ok';
  const prompts = [];
  if (!rx.valid) { status = 'needs-input'; notes.push('rx-invalid'); }
  else if (blocked && !refOk) { status = 'blocked'; for (const b of blockers) prompts.push(b.prompt); }
  else if (irisDisabled && !refOk) { status = 'needs-scale'; prompts.push('reference-frame', ...(Rl.cardAvailable ? ['card'] : [])); }
  else if (!sizeAvailable) { status = 'needs-scale'; prompts.push(manual ? 'reference-frame' : 'rescan', 'reference-frame'); }
  // D14: offer the reference frame first and the card second — the card only once a card-edge detector exists (01b D2)
  if (scaleMethod === 'iris' && sizeAvailable && !refOk) prompts.push('reference-frame', ...(Rl.cardAvailable ? ['card'] : []));
  if (coveredTemples && prefs.templesOverFabric !== true && prefs.templesOverFabric !== false) prompts.push('temple-placement'); // 01b C27
  if (status === 'ok' && confirmLenses) { prompts.push('confirm-lenses'); notes.push('confirm-lenses'); }             // 05 E-06
  if (status === 'ok' && refConflict) { prompts.push('confirm-reference'); notes.push('reference-conflict'); }       // 05 A12

  // --- size summary (displayed type: prefs.type or optical)
  const dispType = prefs.type === 'sun' ? 'sun' : 'optical';
  const T = targets[dispType];
  const size = { available: sizeAvailable && status !== 'blocked' && status !== 'needs-scale', type: dispType };
  if (size.available) {
    const pl = FIT_RULES.width.plateau[dispType], gt = FIT_RULES.width.gate[dispType];
    size.targetMm = r1(T.value);
    size.rangeMm = shownRange(T.value, pl);
    size.toleranceMm = shownRange(T.value, gt);
    size.ranges = { optical: shownRange(targets.optical.value, FIT_RULES.width.plateau.optical), sun: shownRange(targets.sun.value, FIT_RULES.width.plateau.sun) };
    size.sigmaMm = r1(T.sigma);
    size.confidence = T.sigma <= FIT_RULES.sizeConfidence.high ? 'high' : T.sigma <= FIT_RULES.sizeConfidence.medium ? 'medium' : 'low';
    size.source = T.source;
    size.faceWidthMm = fin(W_cb) ? r1(W_cb) : null;
    size.faceWidthMeasured = faceMeasured;
    size.templeWidthMm = fin(W_temple) ? r1(W_temple) : null;
    size.classes = sizeClassProbs(T.value, T.sigma);
    size.zones = sizeZones();
    size.targets = { optical: r1(targets.optical.value), sun: r1(targets.sun.value) };
    size.confirmSize = size.confidence === 'low';   // 05 E-07 [API]: camera-only σ cannot separate adjacent sizes
    if (targets[dispType].fusionZ != null) size.referenceZ = targets[dispType].fusionZ;
  } else {
    size.confidence = 'none';
    size.confirmSize = false;
    // 03a §10.5 s5.noRuler.* — 05 E-06/E-11: 'lenses' only for a "yes"; the z-test alone is 'iris-ruler-unreliable'
    size.noRuler = glasses ? 'glasses' : childSized ? 'child' : photoScale ? 'photo'
      : irisDisabled ? (lensAnswered ? 'lenses' : coloredLens ? 'iris-ruler-unreliable' : flags.glassesWorn ? 'glasses' : 'iris-ruler-unreliable') : null;
  }

  return {
    schema: 'ooo.fitprofile/1', status, prompts: [...new Set(prompts)], blockers, notes,
    manual, scaleMethod, sex, covering, beard, fabricBounded, niqab, coloredLens, glasses, irisDisabled, childSized, irisZ: fin(irisZ) ? irisZ : null,
    W_cb, wSource, faceMeasured, W_temple: W_templeEff, templeSource: templeSourceEff, sigmaW, fAb,
    shapeKnown: known, sumPA, aHeart, targets, size,
    PD, pdSource, sigmaPD, cameraPDAllowedForOrder, rx,
    W_nb, browLow, tBrow, hCheek, hCheekMeasured, hCheekDefault, zR, eyeZ, faceScaleZ, lowBridge, adjustmentNeeded, pupilHeightDiff: dh,
    kids, templeLengthScored, undertone, cUnder, ita, cDepth, colourDeclared,
    ref: refOk ? ref : (ref ? { valid: false } : null),
    inst,
  };
}

/** The plateau / gate window as displayed: whole mm, rounded INWARD, so the text can never contradict the gate. */
export function shownRange(value, [lo, hi]) {
  if (!fin(value)) return null;
  const a = Math.ceil(value + lo - 1e-9), b = Math.floor(value + hi + 1e-9);
  return a <= b ? { min: a, max: b } : { min: Math.round(value + lo), max: Math.round(value + hi) };
}

/** Size-class probabilities of FTW* (01 §3.4 bands; D7/D14 single class only if P ≥ 0.75). */
export function sizeClassProbs(mu, sigma) {
  const b = FIT_RULES.sizeBands, L = FIT_RULES.sizeLabels, n = L.length;
  const cdf = (x) => (sigma > 0 ? Phi((x - mu) / sigma) : (mu <= x ? 1 : 0));
  const p = L.map((_, i) => (i === 0 ? cdf(b[0]) : i === n - 1 ? 1 - cdf(b[n - 2]) : cdf(b[i]) - cdf(b[i - 1])));
  const probs = Object.fromEntries(L.map((l, i) => [l, r3(p[i])]));
  for (let i = 0; i < n; i++) p[i] = r3(p[i]);   // decide on the reported values
  // 01b D7: the class OF FTW* (not the arg-max bin: with a wide σ the open-ended XS / XXL bins collect tail mass and
  // could out-vote the class the target is actually in); a single class only if its P ≥ 0.75, else FTW*'s class and
  // its more probable neighbour.
  let best = 0; while (best < n - 1 && !(mu < b[best])) best++;
  if (!fin(mu)) { best = 0; for (let i = 1; i < n; i++) if (p[i] > p[best]) best = i; }
  if (p[best] >= FIT_RULES.singleClassMin) return { probs, label: L[best], single: true, classes: [L[best]], likely: L[best], likelySource: 'target' };
  const left = best > 0 ? p[best - 1] : -1, right = best < n - 1 ? p[best + 1] : -1;
  const pair = right >= left ? [best, best + 1] : [best - 1, best];
  return { probs, label: `${L[pair[0]]}–${L[pair[1]]}`, single: false, classes: pair.map((i) => L[i]), likely: L[best], likelySource: 'target' };
}
/**
 * size + classes.likely from the picks (round 2, ADV-8): the headline class is the class of the first pick of the displayed
 * type (The Match whenever it is of that type), and classes / label are widened to the range that contains it.
 * Pure; returns a copy (profile.size is never mutated).
 */
export function withLikelyClass(size, picks) {
  const c = size.classes, L = FIT_RULES.sizeLabels;
  const lead = (picks ?? []).find((p) => p.type === size.type && p.fit?.sizeLabel);
  if (!lead) return { ...size, classes: { ...c, likely: c.likely ?? c.classes[0], likelySource: 'target' } };
  const m = lead.fit.sizeLabel, src = lead === picks[0] ? 'match' : 'pick';
  let classes = c.classes;
  if (!classes.includes(m)) {
    const idx = [...classes.map((k) => L.indexOf(k)), L.indexOf(m)].filter((i) => i >= 0);
    const lo = Math.min(...idx), hi = Math.max(...idx);
    classes = L.slice(lo, hi + 1);
  }
  const label = classes.length === 1 ? classes[0] : `${classes[0]}–${classes[classes.length - 1]}`;
  return { ...size, classes: { ...c, classes, label, single: classes.length === 1, likely: m, likelySource: src } };
}
/** The class zones on the dispenser scale, { XS: [null, 125.5], …, XXL: [151.5, null] } (FIT_RULES.sizeBands). */
export function sizeZones() {
  const b = FIT_RULES.sizeBands, L = FIT_RULES.sizeLabels;
  return Object.fromEntries(L.map((l, i) => [l, [i === 0 ? null : b[i - 1], i === L.length - 1 ? null : b[i]]]));
}

// ------------------------------------------------------------------ per-frame scoring

function pdTier(profile, frameType) {
  const P = FIT_RULES.pd;
  let t;
  if (profile.rx.present && profile.rx.valid && profile.rx.tier !== 'plano') t = { ...P[profile.rx.tier], tier: profile.rx.tier };
  else if (frameType === 'sun') t = { ...P.planoSun, tier: 'planoSun' };   // 05 A7: plano sun, no prism at F = 0
  else t = { ...P.plano, tier: 'plano' };
  if (fin(profile.eyeZ) && profile.eyeZ <= P.closeSetZ) t.hi = Math.min(t.hi, P.closeSetPlateauHi);
  t.gateLo = P.gateLo;
  return t;
}

function deltaAvg(fn) {
  const V = FIT_RULES.vertical;
  const ds = [V.delta0 - V.deltaSpread, V.delta0, V.delta0 + V.deltaSpread];
  let s = 0; for (let i = 0; i < 3; i++) s += V.deltaWeights[i] * fn(ds[i]);
  return s;
}

function colourScore(profile, at) {
  const cU = profile.cUnder, cD = profile.cDepth;
  const cCol = Math.max(cU, cD);
  if (cCol <= 0) return { S: 0.5, c: 0 };
  let u = 0;
  const U = COLOUR_AFFINITY[at.colourFamily];
  if (profile.undertone && U) {
    u = U[profile.undertone];
    const Tt = at.type === 'sun' && at.tintFamily ? TINT_AFFINITY[at.tintFamily] : null;
    if (Tt) u = 0.75 * u + 0.25 * Tt[profile.undertone];
  }
  let dp = 0;
  if (fin(profile.ita)) {
    if (profile.ita < -10) {
      if (['gold', 'dark_tortoise', 'plum'].includes(at.colourFamily)) dp += 0.25;
      if (at.colourFamily === 'warm_brown' && at.colourValue === 'dark') dp -= 0.25;
    } else if (profile.ita > 50 && at.colourFamily === 'crystal' && at.colourValue === 'light') dp -= 0.25;
  }
  return { S: clamp(0.5 + 0.25 * (cU * u + cD * dp), 0, 1), c: cCol };
}

function prefScore(profile, at, prefs, frame) {
  let s = 0.5;
  const vibes = Array.isArray(prefs?.vibes) ? prefs.vibes : [];
  const bold = boldnessOf(at);
  if (vibes.includes('bold')) s += 0.4 * (bold - 0.5);
  if (vibes.includes('minimal')) s -= 0.4 * (bold - 0.5);
  const tags = frame?.tags ?? [];
  if (vibes.includes('classic') && (tags.includes('classic') || tags.includes('iconic'))) s += 0.1;
  if (vibes.includes('playful') && (tags.includes('playful') || tags.includes('statement') || frame?.collection === 'signature')) s += 0.1;
  if (prefs?.material && prefs.material === at.material) s += 0.1;
  if (profile.covering === 'hijab' || profile.covering === 'niqab') s += (at.springHinge ? 0.1 : 0) + (at.slimTemples ? 0.05 : 0);
  if (prefs?.colour && prefs.colour === at.colourFamily) s += 0.15;
  return clamp(s, 0, 1);
}

function featureScore(profile, at, rhoRel) {
  const traits = [];
  const eyeZ = profile.eyeZ;
  if (fin(eyeZ)) {
    if (eyeZ < 0) traits.push({ s: clamp(-eyeZ, 0, 2) / 2, W: { bvw: -1, up: 0.3 } });
    else traits.push({ s: clamp(eyeZ, 0, 2) / 2, W: { bvw: 1 } });
  }
  if (profile.shapeKnown && fin(profile.zR)) traits.push({ s: clamp(profile.zR, -2, 2) / 2, W: { depth: 0.5, deco: 0.6 } });
  // pads affinity (05 E-01 h): a low bridge, or an asymmetry that has to be fitted into prescription lenses
  if (profile.lowBridge || (profile.adjustmentNeeded && profile.rx?.present)) traits.push({ s: 1, W: { pads: 0.8 } });
  if (fin(profile.faceScaleZ)) traits.push({ s: clamp(profile.faceScaleZ, -2, 2) / 2, W: { rvw: 0.5 } });
  const attr = {
    bvw: fin(at.bridgeVisualWeight) ? at.bridgeVisualWeight : 0,
    up: fin(at.upsweep) ? at.upsweep : 0,
    depth: fin(rhoRel) ? clamp(rhoRel / FIT_RULES.depth.clip, -1, 1) : 0,
    deco: at.decorativeTemples,
    pads: at.bridgeType === 'pads' || at.lowBridgeFit ? 1 : 0,
    rvw: fin(at.rimVisualWeight) ? at.rimVisualWeight : 0,
  };
  let sum = 0;
  for (const t of traits) for (const [a, w] of Object.entries(t.W)) sum += t.s * w * attr[a];
  // (the D6.5 thick-straight-top nudge moved to a rank tie-break, 05 §3.2 — asymmetry never re-ranks families)
  return clamp(0.5 + 0.5 * Math.tanh(sum / 2), 0, 1);
}
/** D6.5 (05 §3.2): pupil heights differ ≥ 3 mm and the frame has a thick straight top line. */
function asymNudgeApplies(profile, at) {
  return fin(profile.pupilHeightDiff) && profile.pupilHeightDiff >= 3 && at.topFlat >= 0.5 && fin(at.rimTop) && at.rimTop >= 5;
}

/**
 * Score one frame + colourway against a profile. Returns a full ScoredFrame (passes flag + gates),
 * scores are computed for rejected frames too (for "not recommended" appeal ranking) but a rejected
 * frame's `score` is null.
 */
export function scoreWithProfile(profile, shape, frame, colorway = null, prefs = {}) {
  const Rl = FIT_RULES;
  const at = fitAttributes(frame, colorway);
  const type = at.type === 'sun' ? 'sun' : 'optical';
  const gates = [];
  const fail = (code, params = {}) => gates.push({ code, params });

  // ---- validity of frame data (fail closed)
  if (!at.family) fail('invalid-frame', { field: 'family' });
  for (const k of ['A', 'B', 'DBL', 'FTW', 'FPD']) if (!pos(at[k])) fail('invalid-frame', { field: k });

  // ---- width (D7)
  const T = profile.targets?.[type];
  const target = T?.value;
  const dw = at.FTW - target;
  const pl = Rl.width.plateau[type], gw = Rl.width.gate[type];
  if (!fin(dw)) fail('invalid-input', { field: 'width' });
  else if (dw < gw[0]) fail('too-narrow', { d: r1(-dw) });
  else if (dw > gw[1]) fail('too-wide', { d: r1(dw) });
  let g_w = NaN;
  if (fin(dw)) g_w = dw < pl[0] ? gauss(dw - pl[0], Rl.width.narrowSd) : dw > pl[1] ? gauss(dw - pl[1], Rl.width.wideSd[type]) : 1;

  // ---- temple window (D7)
  const et = at.FTW - (profile.W_temple + profile.fAb);
  if (!fin(et)) fail('invalid-input', { field: 'templeWidth' });
  else if (et < Rl.temple.gate[0]) fail('temple-pinch', { d: r1(-et) });
  else if (et > Rl.temple.gate[1]) fail('temple-wide', { d: r1(et) });
  const g_tw = fin(et) ? (et < 0 ? gauss(et, Rl.temple.sd) : 1) : NaN;

  // ---- PD (D10)
  const tier = pdTier(profile, type);
  const d = at.FPD - profile.PD;
  if (!fin(d)) fail('invalid-input', { field: 'pd' });
  else if (d < tier.gateLo) fail('pd-outside', { d: r1(d) });
  else if (d > tier.gateHi) fail('pd-decentration', { d: r1(d) });
  let g_pd = NaN;
  if (fin(d)) g_pd = d < 0 ? gauss(d, Rl.pd.negSd) : d <= tier.hi ? 1 : gauss(d - tier.hi, tier.sd);

  // ---- bridge (D8)
  const B_ = Rl.bridge;
  let g_b = 1, b = NaN;
  if (profile.niqab) g_b = at.bridgeType === 'pads' ? 1 : B_.unknownFixed;
  else if (!fin(profile.W_nb)) g_b = at.bridgeType === 'pads' ? 1 : B_.unknownFixed;
  else {
    b = at.BW - profile.W_nb;
    if (!fin(b)) fail('invalid-input', { field: 'bridge' });
    else {
      // 05 A2: free band (pads ±8 mm, fixed ±2.5 mm = σ_nose), Gaussian beyond it
      const ab = Math.abs(b);
      g_b = at.bridgeType === 'pads'
        ? (ab <= B_.padsFreeMm ? 1 : gauss(ab - B_.padsFreeMm, B_.fitSd.pads))
        : (ab <= B_.fixedFreeMm ? 1 : gauss(ab - B_.fixedFreeMm, Math.hypot(B_.fitSd.fixed, B_.noseSd)));
      if (at.bridgeType === 'fixed' && Math.abs(b) > B_.gateAbs) fail('bridge', { b: r1(b) });
      if (profile.lowBridge && at.bridgeType === 'fixed' && !at.lowBridgeFit && at.BW >= profile.W_nb + B_.lowBridgeMarginMm) g_b *= B_.lowBridgeFactor;
    }
  }
  if (profile.lowBridge && !fin(b) && at.bridgeType === 'fixed' && !at.lowBridgeFit) g_b *= B_.lowBridgeFactor;

  // ---- Rx (D10) and progressive
  const rx = profile.rx;
  let g_rx = 1;
  if (rx.present && rx.valid && rx.tier !== 'plano') {
    if (at.maxRxRecommended < rx.Fmax) fail('rx-frame-limit', { F: rx.label });
    if (rx.tier === 'rxMid' && at.wrapDeg > tier.wrapMax) fail('rx-wrap', { wrap: at.wrapDeg });
    if (rx.tier === 'rxHigh') {
      if (at.A > tier.aMax) fail('rx-lens-width', { A: at.A });
      if (rx.sign < 0 && at.rim === 'rimless') fail('rx-rimless');
      if (rx.sign < 0 && fin(at.baseCurve) && at.baseCurve > 6) fail('rx-base-curve', { base: at.baseCurve });
      if (rx.sign > 0 && (at.family === 'butterfly' || at.wrapDeg > 5)) fail('rx-plus-shape');
      if (at.A > tier.aSoft) g_rx *= gauss(at.A - tier.aSoft, tier.aSoftSd);
      const edLim = rx.sign > 0 ? tier.edSoftPlus : tier.edSoft;
      if (fin(at.ED) && at.ED > edLim) g_rx *= gauss(at.ED - edLim, tier.edSd);
      if (rx.sign > 0 && !Rl.plusPreferredFamilies.includes(at.family)) g_rx *= Rl.plusOtherFamilyFactor;
      g_rx *= Rl.rimFactor.high[at.rim] ?? 1;
    } else if (rx.tier === 'rxMid') g_rx *= Rl.rimFactor.mid[at.rim] ?? 1;
  }
  if (rx.present && rx.valid && rx.progressive) {
    const V = Rl.vertical, fh = Rl.progressive.fhMin[rx.design ?? 'standard'];
    if (at.B / 2 + V.delta0 < fh || at.B / 2 - V.delta0 < Rl.progressive.minBelow) fail('progressive-height', { B: at.B });
  }
  if (prefs?.lashExtensions && type === 'sun' && at.wrapDeg > 5) fail('lash-wrap', { wrap: at.wrapDeg });

  // ---- vertical fit (D9, δ-averaged)
  const V = Rl.vertical;
  let g_cheek = 1, cheek0 = NaN, cheekDefault0 = NaN;
  if (fin(profile.hCheek)) {   // measured only (05 A1)
    const f = (dl) => { const c = profile.hCheek - (at.B / 2 + dl + at.rimBottom); return c >= V.cheekClear ? 1 : gauss(V.cheekClear - c, V.cheekSd); };
    g_cheek = deltaAvg(f);
    cheek0 = profile.hCheek - (at.B / 2 + V.delta0 + at.rimBottom);
  } else if (fin(profile.hCheekDefault)) cheekDefault0 = profile.hCheekDefault - (at.B / 2 + V.delta0 + at.rimBottom);   // caveat only
  let g_top = 1, brow0 = NaN, browOk0 = null;
  if (fin(profile.browLow)) {
    const lo = -V.browLoFactor[type] * profile.tBrow, hi = V.browHi;
    const f = (dl) => { const g = profile.browLow - (at.B / 2 - dl + at.rimTop); return g < lo ? gauss(g - lo, V.browSd) : g > hi ? gauss(g - hi, V.browSd) : 1; };
    g_top = deltaAvg(f);
    brow0 = profile.browLow - (at.B / 2 - V.delta0 + at.rimTop);
    browOk0 = brow0 >= lo && brow0 <= hi;
  }
  const norm = FAMILY_NORMS[at.family];
  const rhoRel = norm && fin(at.depthRatio) ? at.depthRatio - norm.depthRatio : NaN;
  const rhoTarget = clamp(Rl.depth.k * (profile.zR ?? 0), -Rl.depth.clip, Rl.depth.clip) + (type === 'sun' ? Rl.depth.sunAdd : 0);
  const g_rho = fin(rhoRel) ? gauss(rhoRel - rhoTarget, Rl.depth.sd) : 1;

  // ---- temple length (01 §3.7), not scored under head coverings
  let g_t = 1;
  if (profile.templeLengthScored && fin(at.TL) && fin(target)) {
    const cls = sizeClassOf(target);
    const tl = Rl.templeLengthBySize[cls];
    const dt = Math.abs(at.TL - tl);
    g_t = dt <= 5 ? 1 : dt <= 10 ? 0.85 : 0.6;
  }

  // ---- score split (05 A8): C_nw = measured non-width fit (g_b carries the low-bridge factor); comfort = unmeasured /
  //      uncalibrated terms. S_fit = g_w·C_nw·comfort, so S (display and out-of-band ranking) keeps its D12 form.
  //      g_cheek is 1 unless the cheek contact was MEASURED (A1); a measured contact is a measured non-width fit term,
  //      so it then sits in C_nw (a lens that sits on the cheeks leaves the fit band, GT02 / GT18), not in comfort.
  const E = Rl.exponents;
  const gw0 = fin(g_w) ? g_w : 0;
  const cheekF = Math.pow(g_cheek, E.cheek);
  const core = (fin(g_tw) ? g_tw : 0) * Math.pow(fin(g_pd) ? g_pd : 0, E.pd) * Math.pow(g_b, E.b) * g_rx * (profile.hCheekMeasured ? cheekF : 1);
  const comfort = (profile.hCheekMeasured ? 1 : cheekF) * Math.pow(g_t, E.t);
  const S_fit = gw0 * core * comfort;
  const S_prop = Math.pow(g_top, E.top) * Math.pow(g_rho, E.rho);

  // ---- shape (D11)
  const mP = {};
  for (const k of SHAPES) mP[k] = mPrime(k, at);
  let S_shape = 0.5, guard = null, styleM = null;
  if (profile.shapeKnown && shape?.probs) {
    let Ev = 0, E2 = 0;
    for (const k of SHAPES) { const p = shape.probs[k] ?? 0; const m = fin(mP[k]) ? mP[k] : 0; Ev += p * m; E2 += p * m * m; }
    const SD = Math.sqrt(Math.max(0, E2 - Ev * Ev));
    // 05 A5 soft guard: shapes with 0.15 ≤ p_k < 0.30 still pull a clearly unflattering frame (M′ < −0.75) down
    let soft = 0;
    for (const k of SHAPES) { const p = shape.probs[k] ?? 0; if (p >= Rl.rank.softGuardP && p < Rl.selection.guardP && fin(mP[k])) soft += p * Math.max(0, -0.75 - mP[k]); }
    S_shape = clamp((Ev - 0.5 * SD + 2) / 4 - soft, 0, 1);
    styleM = Ev;
    const Sel = Rl.selection;
    // D13 guard. guardTol: a −1·B cell (−0.75) is not "rescued" by refinement noise < 0.05 matrix points
    for (const k of SHAPES) if ((shape.probs[k] ?? 0) >= Sel.guardP && fin(mP[k]) && mP[k] <= Sel.guardM + Sel.guardTol) { guard = { shape: k, m: r3(mP[k]), p: r3(shape.probs[k]) }; break; }
  }
  const S_feat = featureScore(profile, at, rhoRel);
  // the one S_feat trait that is a FIT concern (05 E-01 h, 01 §3.5 / D6.5): a low / flat nasal bridge, or an asymmetry to
  // be fitted into prescription lenses, wants adjustable pads (or a low-bridge fit) — it keeps its style weight in the rank
  const padsTrait = profile.lowBridge || (profile.adjustmentNeeded && profile.rx?.present);
  const S_pads = padsTrait ? (at.bridgeType === 'pads' || at.lowBridgeFit ? 0.5 + 0.5 * Math.tanh(0.4) : 0.5) : null;
  const col = colourScore(profile, at);
  const S_pref = prefScore(profile, at, prefs, frame);
  const W = Rl.style;
  // S_style (01b D12 weights) stays the DISPLAYED style and feeds S (out-of-band ranking, fallback). The in-band rank uses
  // S_styleRank: only what is measured or declared about THIS face — the shape posterior, the customer's own answers and
  // the confidence-weighted colour evidence (round 2, T-01 / K6). S_prop (brow coverage g_top on the uncalibrated
  // browOffsetMm, D-7; depth g_rho on the canonical-centred zR prior) and S_feat (eye-spacing / face-scale / low-bridge
  // priors, D-2) carry no calibrated evidence about this face, so they only break ties (rank.uncalTie / featTie).
  const S_style = (W.shape * S_shape + W.prop * S_prop + W.feat * S_feat + W.col * col.c * col.S + W.pref * S_pref) / (W.shape + W.prop + W.feat + W.pref + W.col * col.c);
  // colour ranks only on a DECLARED source (the jewellery answer); the camera's skin undertone / depth (low confidence,
  // uncalibrated) is a tie-break like the other unmeasured terms (fairness C9.3: it never changes WHICH models are picked)
  const cRank = profile.colourDeclared ? col.c : 0;
  const S_styleRank = (W.shape * S_shape + W.col * cRank * col.S + W.pref * S_pref + (S_pads != null ? W.feat * S_pads : 0))
    / (W.shape + W.pref + W.col * cRank + (S_pads != null ? W.feat : 0));
  const passes = gates.length === 0;
  const raw = S_fit * (Rl.composite.base + Rl.composite.style * S_style);
  const boost = passes ? clamp(at.boost, 0, Rl.boostMax) : 0;
  const score = passes && fin(raw) ? raw + boost : null;
  // ---- fit band + rank (05 A8): measured fit is the gate (width within the plateau ± 1 mm and C_nw ≥ 0.85), and inside
  //      it the face decides: rank = 1 + S_style (+ ±0.02–0.03 fit / comfort tie-breaks). Out of band, rank = S (< 1).
  const RK = Rl.rank;
  const inBand = passes && fin(dw) && dw >= pl[0] - RK.eqMm && dw <= pl[1] + RK.eqMm && core >= RK.band;
  const asymNudge = asymNudgeApplies(profile, at) ? -RK.asymNudge : 0;
  // tie-breaks, largest first: measured fit terms (g_w, C_nw, comfort — A8); then the measured fit CENTRE — the lens centres
  // off the PD-plateau centre (eyes in the middle of the lenses, least decentration; width inside the band carries no
  // evidence, A8, so widthCentreTie is 0); then the uncalibrated terms (≤ 0.004 each). rankCore is the rank without the
  // centre / uncalibrated ties: selection treats frames within rank.tieWindow of each other on rankCore as EQUALLY styled and
  // orders them by the tie keys (pickBest), so noise in a style term far below a matrix point can never flip The Match.
  const pdCentre = fin(d) ? Math.abs(d - tier.hi / 2) : NaN;
  // within a model the size nearest the plateau centre wins a tie (the between-model PD tie is pickBest's, per model)
  const centreTie = fin(dw) ? -RK.widthCentreTie * Math.abs(dw - (pl[0] + pl[1]) / 2) : 0;
  const uncalTie = RK.uncalTie * (S_prop - 1) + RK.featTie * (S_feat - 0.5) + (profile.colourDeclared ? 0 : RK.featTie * col.c * (col.S - 0.5));
  const rankCore = score == null ? null
    : inBand ? 1 + S_styleRank + RK.gwTie * (gw0 - 1) + RK.coreTie * (core - 1) + RK.comfortTie * (comfort - 1) + boost + asymNudge
    : score;
  const rank = rankCore == null ? null : inBand ? rankCore + centreTie + uncalTie : rankCore;
  const soldOut = isSoldOut(frame, colorway ?? null);

  // ---- probability of fit + wording (D7/D14): σ never enters S
  const sig = T?.sigma;
  // decided on the value that is REPORTED (3 decimals) so the wording and the number can never disagree
  const pFit = fin(dw) && pos(sig) ? r3(Phi((Rl.pFitWindow[1] - dw) / sig) - Phi((Rl.pFitWindow[0] - dw) / sig)) : NaN;
  let claim = null;
  // round 2 (measurement B4.5): no fit claim while the size itself is flagged «للتأكيد» (confidence low, σ > 5 mm): a
  // «likely fits» badge next to «confirm your size» contradicts itself; claims come with the reference-frame path
  if (passes && profile.size?.available && !profile.size.confirmSize && !profile.kids && fin(pFit)) claim = pFit >= Rl.fitsYouMin ? 'fits' : pFit >= Rl.likelyFitsMin ? 'likely' : null;
  const inPlateau = fin(dw) && dw >= pl[0] && dw <= pl[1];
  const verdict = !passes ? 'poor' : dw < pl[0] ? 'snug' : dw > pl[1] ? 'roomy' : S_fit >= 0.9 ? 'ideal' : 'good';

  return {
    frameId: frame?.id, modelId: at.modelId, colorwayId: colorway?.id ?? frame?.colorways?.[0]?.id ?? null,
    family: at.family, type, passes, gates, guard,
    score,
    // [API] 05 E-01 f: rank (the ordering key), inBand (fit band), core (= C_nw), styleM (= Σ p_k·M′[k], null if shape unknown)
    rank, inBand, core: r3(core), styleM: fin(styleM) ? r3(styleM) : null,
    soldOut,
    appeal: fin(S_style) ? S_style : 0,
    boldness: boldnessOf(at),
    components: {
      size: r3(S_fit), proportion: r3(S_prop), style: r3(S_style), styleRank: r3(S_styleRank), shape: r3(S_shape), features: r3(S_feat),
      colour: r3(col.S), colourConfidence: r3(col.c), preference: r3(S_pref), availability: soldOut ? 0 : 1,
      core: r3(core), comfort: r3(comfort),
      parts: { g_w: r3(g_w), g_tw: r3(g_tw), g_pd: r3(g_pd), g_b: r3(g_b), g_cheek: r3(g_cheek), g_t: r3(g_t), g_rx: r3(g_rx), g_top: r3(g_top), g_rho: r3(g_rho) },
    },
    mPrime: Object.fromEntries(SHAPES.map((k) => [k, r3(mP[k])])),
    fit: {
      widthMm: at.FTW, targetMm: r1(target), widthDeltaMm: r1(dw), widthDeltaSd: r1(sig), pFitsWidth: r3(pFit),
      pFit: r3(pFit), inPlateau, inRange: passes, inBand, claim, verdict,   // pFit alias + claim tier for the UI badge (03a §10.1, §13)
      framePdMm: at.FPD, framePdDeltaMm: r1(d), pdPlateau: [0, tier.hi],
      bridgeDeltaMm: r1(b), templeClearanceMm: r1(et),
      browGapMm: r1(brow0), browOk: browOk0,
      cheekClearanceMm: fin(cheek0) ? r1(cheek0) : null, cheekMeasured: fin(cheek0),
      cheekClearanceDefaultMm: fin(cheekDefault0) ? r1(cheekDefault0) : null,
      lensHeightOk: g_cheek >= 0.8 && g_top >= 0.8,
      sizeLabel: sizeClassOf(at.FTW),
    },
    _at: at, _S_shape: S_shape, _rankCore: rankCore, _pdCentre: pdCentre, _pdHi: tier.hi, _target: target, _uncal: uncalTie,
  };
}

/** Contract: scoreFrame(metrics, shape, frame, colorway?, prefs?) → ScoredFrame (try-on "fit badge"). */
export function scoreFrame(metrics, shape, frame, colorway = null, prefs = {}, opts = {}) {
  const profile = opts.profile ?? fitProfile(metrics, shape, prefs, opts);
  const sf = scoreWithProfile(profile, shape, frame, colorway, prefs);
  const out = finalize(sf, profile, shape, frame, prefs);
  return out;
}

// ------------------------------------------------------------------ reasons / caveats for a scored frame

function shapeMechanism(k, at) {
  const cr = at.cornerRoundness, tw = at.topWeight, up = at.upsweep;
  switch (k) {
    case 'oval': return 'balanced';
    case 'round': return fin(cr) && cr <= 0.5 ? 'angular' : fin(up) && up >= 0.5 ? 'upswept' : null;
    case 'square': return fin(cr) && cr >= 0.6 ? 'curved' : fin(up) && up >= 0.5 ? 'upswept' : fin(tw) && tw >= 0.5 ? 'topWeighted' : null;
    case 'oblong': return fin(at.depthRatio) && at.depthRatio >= 0.8 ? 'deep' : (fin(tw) && tw >= 0.5) || at.bridgeStyle === 'double' ? 'horizontal' : null;
    case 'heart': return fin(tw) && tw <= 0.2 ? 'bottomLight' : null;
    case 'diamond': return fin(tw) && tw >= 0.5 ? 'browLift' : fin(cr) && cr >= 0.6 ? 'softContrast' : null;
    case 'triangle': return fin(tw) && tw >= 0.3 ? 'topWeighted' : fin(up) && up >= 0.5 ? 'upswept' : null;
    default: return null;
  }
}

/** Mechanisms whose copy names the jaw, the chin or the cheekbones (hidden under a niqab / fabric-bounded contour). */
const COVERED_MECH = new Set(['curved', 'softContrast', 'bottomLight', 'browLift']);
/** PD as the customer reads it (05 E-09, RT-46): a camera PD to 1 mm, a typed prescription PD to 0.5 mm. */
function pdDisplay(profile) {
  if (!fin(profile.PD) || profile.pdSource === 'reference-estimate') return null;
  return profile.pdSource === 'user' ? Math.round(profile.PD * 2) / 2 : Math.round(profile.PD);
}

function finalize(sf, profile, shape, frame, prefs) {
  const at = sf._at;
  const reasons = [];
  const caveats = [];
  const add = (list, code, w, params = {}) => { const text = list === reasons ? reasonText(code, params) : caveatText(code, params); list.push({ code, weight: r3(w), params, text }); };
  const size = profile.size;
  if (sf.passes && size?.available) {
    // the range quoted is THIS frame's type's range (optical vs sun target, 01b D7), rounded inward (shownRange)
    const pl = FIT_RULES.width.plateau[sf.type];
    const rng = shownRange(profile.targets?.[sf.type]?.value, pl) ?? size.rangeMm;
    if (sf.fit.inPlateau) {
      const mid = (pl[0] + pl[1]) / 2;
      // a width inside the plateau but outside the whole-mm range as printed (a half-mm frame at the rounded edge)
      // gets no size sentence rather than "143.5 mm, inside your 139–143 mm range"
      if (at.FTW < rng.min || at.FTW > rng.max) { /* no size claim */ }
      else if (sf.fit.claim && Math.abs(sf.fit.widthDeltaMm - mid) <= 1) add(reasons, 'sizeExact', 0.5, { fw: at.FTW, min: rng.min, max: rng.max, type: sf.type });
      else add(reasons, 'sizeIn', 0.45, { fw: at.FTW, min: rng.min, max: rng.max, type: sf.type });
    } else {
      const wider = sf.fit.widthDeltaMm > pl[1];
      const excess = wider ? sf.fit.widthDeltaMm - pl[1] : pl[0] - sf.fit.widthDeltaMm;
      add(caveats, 'sizeNear', 0, { fw: at.FTW, d: Math.max(1, Math.round(excess)), dir: wider ? 'wider' : 'narrower', min: rng.min, max: rng.max, type: sf.type });
    }
    if (!sf.fit.claim && !profile.kids) add(caveats, 'sizeUncertain', 0, { sd: sf.fit.widthDeltaSd });
  }
  if (sf.passes && profile.shapeKnown && shape?.primary) {
    const k = shape.primary;
    const m = sf.mPrime[k];
    const mech0 = shapeMechanism(k, at);
    let mech = mech0 === 'balanced' && !sf.fit.inPlateau ? null : mech0;   // its copy says "we matched your width"
    // 05 E-09 (RT-08, inv. 16): copy about the jaw / chin / cheekbones is never shown when the lower face or the contour
    // is covered — even when the customer picked the shape themselves
    if ((profile.niqab || profile.fabricBounded) && COVERED_MECH.has(mech)) mech = null;
    // the claim must hold for the face as measured, not only for its primary label: on a blend (oval 0.6 / round 0.3) an
    // oval frame is not "balanced" for the round share — require the posterior mean E_p[M′] ≥ 0.75 as well (05 E-01, BEP K9)
    const holds = sf.styleM == null || sf.styleM >= 0.75;
    if (fin(m) && m >= 0.75 && mech && holds) add(reasons, 'shape', 0.2 + 0.1 * m, { mech, face: shape.label?.primary ?? k, beard: !!profile.beard && !profile.niqab, B: at.B });
  }
  if (sf.passes && fin(profile.PD) && profile.pdSource !== 'reference-estimate' && sf.components.parts.g_pd === 1) {
    // pd = the engine value (audits); pdShown = what the text prints (05 E-09, RT-46): camera 1 mm, prescription 0.5 mm
    add(reasons, Math.abs(sf.fit.framePdDeltaMm) <= 4 ? 'pd' : 'pdOk', Math.abs(sf.fit.framePdDeltaMm) <= 4 ? 0.25 : 0.18, { pdf: at.FPD, pd: profile.PD, pdShown: pdDisplay(profile) });
  }
  if (sf.passes && fin(profile.W_nb)) {
    if (profile.lowBridge && at.lowBridgeFit) add(reasons, 'lowBridgeFit', 0.35);
    else if (at.bridgeType === 'pads') add(reasons, 'bridgePads', profile.lowBridge || profile.adjustmentNeeded ? 0.3 : 0.15, { nose: r1(profile.W_nb) });
    else if (Math.abs(sf.fit.bridgeDeltaMm) <= 2.5 && Math.abs(at.DBL - profile.W_nb) <= 3.5) add(reasons, 'bridge', 0.2, { b: at.DBL, nose: r1(profile.W_nb) });
    if (profile.lowBridge && at.bridgeType === 'fixed' && !at.lowBridgeFit) add(caveats, 'lowBridgeFixed', 0);
  }
  if (sf.passes && sf.fit.browOk === true && fin(sf.fit.browGapMm)) {
    // 05 E-09 (RT-41): the UNCLAMPED rounded gap; a number only when ≥ 2 mm, "follows your brow line" down to −½·t_brow
    const gap = Math.round(sf.fit.browGapMm);
    if (gap >= 2 || sf.fit.browGapMm >= -0.5 * profile.tBrow) add(reasons, 'brow', 0.12, { gap });
  }
  if (sf.passes && fin(profile.eyeZ)) {   // 05 A3: only for |z_E| ≥ 1.5
    const zc = FIT_RULES.pd.closeSetZ;
    if (profile.eyeZ <= zc && at.bridgeVisualWeight <= 0.35) add(reasons, 'closeSetBridge', 0.08);
    if (profile.eyeZ >= -zc && at.bridgeVisualWeight >= 0.6) add(reasons, 'wideSetBridge', 0.08);
  }
  if (sf.passes && (profile.covering === 'hijab' || profile.covering === 'niqab') && at.springHinge) add(reasons, 'coveringComfort', 0.1);
  const rx = profile.rx;
  if (sf.passes && rx.present && rx.valid && rx.tier === 'rxHigh') {
    if (at.A <= FIT_RULES.pd.rxHigh.aSoft) add(reasons, 'rxThin', 0.3, { A: at.A, F: rx.label });
    else add(caveats, 'rxEdge', 0, { A: at.A, F: rx.label });
  }
  if (sf.passes && rx.present && rx.valid && rx.progressive) add(reasons, 'progressiveHeight', 0.4, { B: at.B, fh: r1(at.B / 2 + FIT_RULES.vertical.delta0) });
  if (sf.passes && sf.components.colourConfidence >= 0.25 && sf.components.colour >= 0.62 && profile.undertone && frame?.colorways) {
    const cw = frame.colorways.find((c) => c.id === sf.colorwayId);
    if (cw) add(reasons, 'colour', 0.05, { colour: cw.name, undertone: profile.undertone });
  }
  if (sf.passes && profile.adjustmentNeeded) add(caveats, 'adjustAtFitting', 0, { dh: profile.pupilHeightDiff });
  if (sf.passes && fin(sf.fit.templeClearanceMm) && sf.fit.templeClearanceMm < 0) add(caveats, 'templeTight', 0, { d: Math.abs(Math.round(sf.fit.templeClearanceMm)) || 1 });
  // 05 A1: an unmeasured cheek height only ever raises a caution (weight 0), never a score penalty
  // (never under a niqab or a fabric-bounded contour: no cheek / jaw / chin wording there — inv. 16, RT-06)
  if (sf.passes && !profile.hCheekMeasured && !profile.niqab && !profile.fabricBounded && fin(sf.fit.cheekClearanceDefaultMm) && sf.fit.cheekClearanceDefaultMm < 0) add(caveats, 'cheekMayTouch', 0);
  reasons.sort((a, b) => b.weight - a.weight || a.code.localeCompare(b.code));
  const { _at, appeal, _cws, _frame, _S_shape, _rankCore, _pdCentre, _pdHi, _target, _pdModel, _uncal, _came, ...pub } = sf;
  const rangeMm = size?.available ? shownRange(profile.targets?.[sf.type]?.value, FIT_RULES.width.plateau[sf.type]) : null;
  const colorwaysPassing = (sf._cws ?? []).filter((x) => x.passes).sort((a, b) => b.rank - a.rank || (a.colorwayId < b.colorwayId ? -1 : 1)).map((x) => x.colorwayId);
  return { ...pub, fit: { ...pub.fit, rangeMm }, colorwaysPassing, reasons: reasons.slice(0, 3), allReasons: reasons, caveats };
}

// ------------------------------------------------------------------ selection

const COLOUR_TIE = 0.005;   // colourways whose S is within this of the frame's best are interchangeable
/** Colour families a frame can be shown in (in stock) without losing more than COLOUR_TIE of score. */
function colourOptions(sf) {
  const opts = (sf._cws ?? [sf]).filter((x) => x.passes && !x.soldOut && x.score >= sf.score - COLOUR_TIE).map((x) => x._at.colourFamily);
  return opts.length ? opts : [sf._at.colourFamily];
}
/** 01 §6.4 similarity. Colour counts only when the clash is unavoidable (every near-best colourway of a
 *  shares b's colour family) — the engine chooses the colourway, so it never forces three black frames. */
function similarity(a, b) {
  if (a.modelId === b.modelId) return 1.0 + 0.5;
  let s = 0;
  if (a.family === b.family) s += 0.5; else if (isAdjacent(a.family, b.family)) s += 0.2;
  if (b._at.colourFamily && colourOptions(a).every((f) => f === b._at.colourFamily)) s += 0.15;
  if (a._at.rim === b._at.rim) s += 0.10;
  // (round 2, fairness C6: the old "|ΔFTW| < 3 → +0.05" term is gone — every pick is sized to the same face, so width
  // proximity is no design difference; it only flipped the MMR slots when a scale wobble moved a model to its next size)
  return s;
}
/** Ranking order (05 A8): sf.rank (desc), then frame id (01b D16: deterministic ties). */
const byScore = (a, b) => (b.rank - a.rank) || (a.frameId < b.frameId ? -1 : a.frameId > b.frameId ? 1 : 0);
/**
 * The best of a set under the round-2 equivalence: frames whose value (rankCore, or an MMR value built on it) is within
 * rank.tieWindow of the best are EQUALLY good for this face; among them the lens centres nearest the PD-plateau centre win
 * (measured), then the uncalibrated tie terms, then rank / frame id. Stable under measurement noise far below a matrix
 * point (a rescan cannot flip The Match on a 0.002 wobble of a style term) and it spreads equally good models by PD.
 */
function pickBest(list, value = (s) => s._rankCore, prefer = null) {
  if (!list.length) return null;
  const RK = FIT_RULES.rank;
  const vals = list.map((s) => (fin(value(s)) ? value(s) : -Infinity));
  const best = Math.max(...vals);
  let Q = list.filter((s, i) => vals[i] >= best - RK.tieWindow - 1e-12);
  if (prefer) { const q = Q.filter(prefer); if (q.length) Q = q; }
  return Q.sort(tieOrder)[0];
}
function tieOrder(a, b) {
  const RK = FIT_RULES.rank;
  const pc = (s) => (fin(s._pdModel) ? s._pdModel : fin(s._pdCentre) ? s._pdCentre : Infinity);
  const pa = pc(a), pb = pc(b);
  if (Math.abs(pa - pb) > RK.pdTieTol && (fin(pa) || fin(pb))) return pa - pb;
  const ua = fin(a._uncal) ? a._uncal : 0, ub = fin(b._uncal) ? b._uncal : 0;
  if (Math.abs(ua - ub) > 1e-9) return ub - ua;
  return byScore(a, b);
}
/**
 * How centred the eyes sit in a MODEL at this customer's width (round 2): the model's frame PD interpolated at the target
 * across its sizes, minus the PD, off the PD-plateau centre. A model-level property evaluated at the measured width — it
 * moves smoothly with the width, so a rescan that tips a model from one size to the next cannot flip The Match.
 */
function modelPdCentre(all, profile) {
  const byModel = new Map();
  for (const s of all) { if (!byModel.has(s.modelId)) byModel.set(s.modelId, []); byModel.get(s.modelId).push(s); }
  for (const list of byModel.values()) {
    const pts = list.filter((s) => fin(s._at?.FTW) && fin(s._at?.FPD)).map((s) => [s._at.FTW, s._at.FPD]).sort((a, b) => a[0] - b[0]);
    for (const s of list) {
      const T = s._target, PD = profile.PD;
      if (!pts.length || !fin(T) || !fin(PD) || !fin(s._pdHi)) { s._pdModel = s._pdCentre; continue; }
      let fpd;
      if (T <= pts[0][0]) fpd = pts[0][1];
      else if (T >= pts[pts.length - 1][0]) fpd = pts[pts.length - 1][1];
      else { let i = 1; while (pts[i][0] < T) i++; const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; fpd = x1 > x0 ? y0 + (y1 - y0) * (T - x0) / (x1 - x0) : y0; }
      s._pdModel = Math.abs(fpd - PD - s._pdHi / 2);
    }
  }
}
/** Colour twins (one model, one size, other colours as their own products): the one the customer came for leads. */
const twinFirst = (a, b) => (a.modelId === b.modelId && a.fit?.sizeLabel === b.fit?.sizeLabel && !!a._came !== !!b._came ? (a._came ? -1 : 1) : 0);
/** Best frame per model, best first. */
function bestPerModel(list) {
  const m = new Map();
  for (const s of list) { const c = m.get(s.modelId); if (!c || (twinFirst(s, c) || byScore(s, c)) < 0) m.set(s.modelId, s); }
  return [...m.values()].sort(byScore);
}
/** A colourway beats another: passes > in stock > rank > appeal (the best colourway per frame, 05 E-01 f / E-10). */
function betterColourway(a, b) {
  if (a.passes !== b.passes) return a.passes;
  if (a.passes && a.soldOut !== b.soldOut) return !a.soldOut;
  const ra = a.passes ? a.rank : -1, rb = b.passes ? b.rank : -1;
  return ra > rb + 1e-12 || (Math.abs(ra - rb) <= 1e-12 && a.appeal > b.appeal + 1e-12);
}

/** Audience the customer asked for (05 A10): the له/لها answer, else the declared sex, else 'any' (→ unisex only). */
function audienceOf(prefs) {
  if (prefs?.audience === 'women' || prefs?.audience === 'men') return prefs.audience;
  if (prefs?.sex === 'F') return 'women';
  if (prefs?.sex === 'M') return 'men';
  return 'any';
}
const isCameFor = (frame, prefs) => !!prefs?.cameFor && !!frame && (frame.id === prefs.cameFor || (frame.modelId ?? frame.id) === prefs.cameFor);

function filterReason(frame, prefs) {
  if (Array.isArray(prefs?.excludeIds) && prefs.excludeIds.includes(frame.id)) return 'excluded';
  // 'optical' | 'sun' filter; 'both' (a mixed triad) and 'any' (one type, chosen in selection) never filter (05 A10b)
  if (prefs?.type && prefs.type !== 'any' && prefs.type !== 'both' && frame.type !== prefs.type) return 'type';
  if (!prefs?.showAll) {
    const aud = frame.audience ?? 'unisex';
    const want = audienceOf(prefs);
    if (want === 'women' && aud === 'men') return 'audience';
    if (want === 'men' && aud === 'women') return 'audience';
    // له/لها skipped and no sex declared → unisex frames only; the deep-linked product is still scored (its verdict)
    if (want === 'any' && aud !== 'unisex' && !isCameFor(frame, prefs)) return 'audience';
  }
  return null;
}

const NR_CODE = {
  'too-wide': 'wide', 'too-narrow': 'narrow', 'temple-pinch': 'temple', 'temple-wide': 'temple', 'pd-decentration': 'pd', 'pd-outside': 'pd',
  bridge: 'bridge', 'rx-frame-limit': 'rx', 'rx-wrap': 'rx', 'rx-lens-width': 'rx', 'rx-rimless': 'rx', 'rx-base-curve': 'rx', 'rx-plus-shape': 'rx',
  'progressive-height': 'progressive', 'lash-wrap': 'rx',
};
const WIDTH_GATES = new Set(['too-wide', 'too-narrow']);
const SIZE_GATES = new Set(['too-wide', 'too-narrow', 'temple-pinch', 'temple-wide']);
const isRxGate = (code) => typeof code === 'string' && (code.startsWith('rx-') || code.startsWith('pd-') || code === 'progressive-height' || code === 'lash-wrap');
const absDw = (s) => (fin(s.fit.widthDeltaMm) ? Math.abs(s.fit.widthDeltaMm) : Infinity);
const byAbsDw = (a, b) => absDw(a) - absDw(b) || (a.frameId < b.frameId ? -1 : a.frameId > b.frameId ? 1 : 0);

/**
 * Contract: recommend(metrics, shape, catalog, prefs?) → Recommendation.
 * opts: { instrument, count, profile }
 * prefs (besides 02 §8.3): type 'optical' | 'sun' | 'both' (mixed triad) | 'any' (one type, 05 A10b); audience;
 * previousMatch (a modelId: A9 hysteresis on a rescan); cameFor; colour; jewellery; excludeIds; showAll.
 */
export function recommend(metrics, shape, catalog, prefs0 = {}, opts = {}) {
  const prefs = prefs0 && typeof prefs0 === 'object' ? prefs0 : {};
  const Rl = FIT_RULES, RK = Rl.rank, Sel = Rl.selection;
  const cat = (Array.isArray(catalog) ? catalog : []).filter((f) => f && typeof f === 'object');
  const profile = opts.profile ?? fitProfile(metrics, shape, prefs, opts);
  const notices = [];
  const note = (code, params = {}) => { if (!notices.some((n) => n.code === code)) notices.push({ code, params, text: noticeText(code, params) }); };

  const base = {
    schema: 'ooo.recommendation/1', status: profile.status, prompts: profile.prompts, notices,
    picks: [], alternatives: [], more: [], moreDetail: [], closest: [], rejected: [], notRecommended: [], filtered: 0,
    cameFor: null, size: profile.size, candidatesTop8: [],
    undertone: profile.cUnder > 0 ? profile.undertone : null,   // 03 §14: optional, only when a source exists
    shape: shape ? { unknown: !!shape.unknown, label: shape.label ?? null, persona: shape.persona ?? null, confidence: shape.confidence ?? 0, promise: null }
      : { unknown: true, label: null, persona: null, confidence: 0, promise: null },
    pd: { valueMm: fin(profile.PD) && profile.pdSource !== 'reference-estimate' ? r1(profile.PD) : null, displayMm: pdDisplay(profile),
          sdMm: r1(profile.sigmaPD), source: profile.pdSource,
          cameraPDAllowedForOrder: profile.cameraPDAllowedForOrder, promptMeasuredPD: profile.cameraPDAllowedForOrder === false,
          recordMonocular: profile.rx.present && profile.adjustmentNeeded },
    adjustmentNeeded: profile.adjustmentNeeded, kidsSizing: profile.kids, previousMatchKept: false, selection: null,
    // [API] round 2 (T-14): what the trio holds per product type; mixRequired for 'any' / 'both' / unset («الاثنين»)
    typeMix: { requested: prefs.type ?? 'any', mixRequired: !prefs.type || prefs.type === 'any' || prefs.type === 'both', optical: 0, sun: 0, mixed: false, matchType: null, reason: null },
    counts: { catalog: cat.length, considered: 0, filtered: 0, passing: 0, eligible: 0, inStock: 0, pool: 0 },
    filteredBy: { type: 0, audience: 0, excluded: 0 },
    explain: { method: 'ooo-fit/01b-D+05§3', rules: Rl.version, instrument: profile.inst.version, weights: { ...Rl.style },
      composite: 'rank = 1 + S_style (+ fit tie-breaks) in the fit band, else S = S_fit × (0.4 + 0.6·S_style)' },
  };
  if (cat.length === 0) { base.status = 'no-catalogue'; note('no-catalogue'); return base; }   // 05 E-08: fail closed
  if (profile.status === 'needs-input') { note('rx-invalid'); return base; }
  if (profile.status === 'blocked') { for (const b of profile.blockers) note(b.code); return base; }
  if (profile.status === 'needs-scale') { note(profile.childSized ? 'kids-sizing' : profile.irisDisabled ? 'needs-scale' : 'no-width'); return base; }
  if (profile.kids) note('kids-sizing');
  if (profile.cameraPDAllowedForOrder === false) note('measured-pd-needed');
  if (profile.shapeKnown === false) note(profile.niqab || profile.fabricBounded ? 'shape-covered' : 'shape-unknown');
  if (profile.size?.source === 'reference') note('reference-only');
  for (const n of profile.notes) if (n === 'confirm-lenses' || n === 'reference-conflict') note(n);

  // ---- score every frame × colourway, keep the best colourway per frame (passes > in stock > rank)
  const all = [];
  for (const frame of cat) {
    const fr = filterReason(frame, prefs);
    if (fr) { base.counts.filtered++; base.filteredBy[fr]++; continue; }
    base.counts.considered++;
    const cws = Array.isArray(frame.colorways) && frame.colorways.length ? frame.colorways : [null];
    let best = null;
    const cwScores = [];
    for (const cw of cws) {
      const sf = scoreWithProfile(profile, shape, frame, cw, prefs);
      sf._frame = frame;
      sf._came = isCameFor(frame, prefs);
      cwScores.push(sf);
      if (!best || betterColourway(sf, best)) best = sf;
    }
    for (const x of cwScores) x._cws = cwScores;
    all.push(best);
  }
  base.filtered = base.counts.filtered;
  modelPdCentre(all, profile);
  const passing = all.filter((s) => s.passes).sort(byScore);
  base.counts.passing = passing.length;
  const eligibleAll = passing.filter((s) => !s.guard);
  const eligible = eligibleAll.filter((s) => !s.soldOut);   // 05 E-10: sold-out frames never become picks / alternatives
  base.counts.eligible = eligibleAll.length;
  base.counts.inStock = eligible.length;

  // rejected (gate failures) — honest list with the first failing reason
  for (const s of all) if (!s.passes) base.rejected.push({ frameId: s.frameId, why: s.gates[0].code, params: s.gates[0].params, gates: s.gates.map((g) => g.code) });
  base.rejected.sort((a, b) => (a.frameId < b.frameId ? -1 : 1));

  const count = opts.count ?? Sel.count;
  if (eligibleAll.length === 0) {
    // 05 E-09 (RT-35, RT-25): name the cause — a filter, the shape guard or the prescription is not a size problem
    if (base.counts.considered === 0) {
      const fb = base.filteredBy;
      const filter = fb.type >= fb.audience && fb.type >= fb.excluded ? 'type' : fb.audience >= fb.excluded ? 'audience' : 'excluded';
      base.status = 'no-match-filter';
      note('no-match-filter', { filter });
      base.cameFor = cameForVerdict(prefs, all, profile, shape, cat);
      return base;
    }
    // rx-limits: every frame that clears the size gates (width / temple) fails a prescription / lens-centre gate
    const sized = all.filter((s) => !s.gates.some((g) => SIZE_GATES.has(g.code) || g.code.startsWith('invalid')));
    const cause = passing.length > 0 ? 'shape-only'
      : (sized.length > 0 && sized.every((s) => s.gates.some((g) => isRxGate(g.code)))) || all.every((s) => isRxGate(s.gates[0]?.code)) ? 'rx-limits' : 'no-fit';
    base.status = 'no-fit';
    const near = all.filter((s) => fin(s.fit.widthDeltaMm)).sort(byAbsDw);
    const seen = new Set();
    for (const s0 of near) {
      if (seen.has(s0.modelId)) continue; seen.add(s0.modelId);
      // a colour twin the customer came for stands for its model (same size, same fit)
      const s = s0._came ? s0 : (near.find((x) => x !== s0 && x._came && x.modelId === s0.modelId && x.fit.sizeLabel === s0.fit.sizeLabel) ?? s0);
      const why = s.gates[0]?.code ?? (s.guard ? 'shape-guard' : null);
      // 'outside-your-size' only for a real size gate (width / temple); otherwise the gate that binds (05 E-09)
      base.closest.push({ frameId: s.frameId, modelId: s.modelId, sizeLabel: s.fit.sizeLabel, colorwayId: s.colorwayId, family: s.family, widthMm: s.fit.widthMm, widthDeltaMm: s.fit.widthDeltaMm,
        label: SIZE_GATES.has(why) ? 'outside-your-size' : why, inRange: false, why });
      if (base.closest.length >= 2) break;
    }
    note(cause, cause === 'no-fit' ? { closest: base.closest.length } : cause === 'rx-limits' ? { rx: !!profile.rx.present } : {});
    base.notRecommended = buildNotRecommended(all, profile, shape, new Set(base.closest.map((c) => all.find((s) => s.frameId === c.frameId)?.modelId)));
    base.cameFor = cameForVerdict(prefs, all, profile, shape, cat);
    return base;
  }
  const restOf = (exclude) => {
    const m = new Map();
    for (const s of eligibleAll) {
      if (exclude.has(s.modelId)) continue;
      const c = m.get(s.modelId);
      if (!c || (c.soldOut && !s.soldOut) || (c.soldOut === s.soldOut && (twinFirst(s, c) || byScore(s, c)) < 0)) m.set(s.modelId, s);
    }
    return [...m.values()].sort(byScore);
  };
  const detail = (s) => ({ frameId: s.frameId, modelId: s.modelId, family: s.family, type: s.type, colorwayId: s.colorwayId, soldOut: !!s.soldOut });
  if (eligible.length === 0) {   // 05 E-10: everything that fits is sold out
    base.status = 'no-stock';
    note('no-stock');
    const rest = restOf(new Set());
    base.more = rest.map((s) => s.frameId);
    base.moreDetail = rest.map(detail);
    base.notRecommended = buildNotRecommended(all, profile, shape);
    base.cameFor = cameForVerdict(prefs, all, profile, shape, cat);
    return base;
  }

  // ---- 05 A8 selection: pool P (fit band, or S ≥ 0.70·Smax), best frame per model; tiers prefer inBand ∧ style-ok
  const Smax = Math.max(...eligible.map((s) => s.score));
  const inPool = (s) => s.inBand || s.score >= RK.outOfBandMinRel * Smax;
  const P = bestPerModel(eligible.filter(inPool));
  base.counts.pool = P.length;
  const ok = (s) => s.styleM == null || s.styleM >= RK.styleFloorM;
  const tiers0 = (A) => [A.filter((s) => s.inBand && ok(s)), A.filter(ok), A.filter((s) => s.inBand), A].find((a) => a.length) ?? [];
  // round 2 (T-14 / ADV-4; replaces 05 A10b's one-type rule): type 'any' / 'both' / unset («الاثنين») → The Match is the best
  // frame of EITHER type, and the trio holds at least one optical AND one sun frame whenever a suitable one (in P) exists
  const mixMode = !prefs.type || prefs.type === 'any' || prefs.type === 'both';
  const tiers = tiers0;
  // «الاثنين»: The Match is the best of either type; between EQUALLY good frames (an optical design and its sun twin) the
  // optical one leads — the dispensing default — so a rescan cannot flip The Match between a frame and its sun twin
  let match = pickBest(tiers(P), undefined, mixMode ? (x) => x.type === 'optical' : null);
  // 05 A9 hysteresis: a rescan keeps the previous Match while it is still admissible, style-ok and within 0.02 rank
  if (prefs.previousMatch != null && prefs.previousMatch !== '') {
    const pm = String(prefs.previousMatch);
    const prevModel = cat.find((f) => f.id === pm)?.modelId ?? pm;
    const prev = P.find((s) => s.modelId === prevModel);
    if (prev && prev.modelId !== match.modelId && ok(prev) && prev.rank >= match.rank - RK.hysteresis) {
      match = prev; base.previousMatchKept = true;
    } else if (prev && prev.modelId === match.modelId) base.previousMatchKept = true;
  }
  // audit trail of the A8 admissibility (every pick is inBand ∨ S ≥ outOfBandMinRel·Smax)
  base.selection = { Smax, outOfBandMinRel: RK.outOfBandMinRel, poolModels: P.length, type: mixMode ? 'mixed' : (prefs.type ?? null),
    poolByType: { optical: P.filter((x) => x.type === 'optical').length, sun: P.filter((x) => x.type === 'sun').length } };
  const picked = [match];
  const mmr = (s, bonus) => s._rankCore + bonus - Sel.lambda * Math.max(...picked.map((p) => similarity(s, p)));
  // round 2 (fairness C7; 03 «الأنسب · الجريئة · المفاجأة»): the Statement and the Wildcard come from a family not yet shown
  // whenever the SAME tier (fit band ∧ style floor first) holds one that no plausible face shape (p ≥ softGuardP) rates below
  // zero — several equally good models of one family no longer fill the trio with one silhouette, and a new family is never
  // bought with a frame a likely runner-up shape dislikes
  const plausible = profile.shapeKnown && shape?.probs ? SHAPES.filter((k) => (shape.probs[k] ?? 0) >= RK.softGuardP) : [];
  const robust = (x) => plausible.every((k) => !(x.mPrime?.[k] < 0));
  const choose = (bold) => {
    const cand0 = tiers(P.filter((s) => !picked.some((p) => p.modelId === s.modelId)));
    if (!cand0.length) return null;
    const fams = new Set(picked.map((p) => p.family));
    const fresh = cand0.filter((s) => !fams.has(s.family) && robust(s));
    const cand = fresh.length ? fresh : cand0;
    const shMax = Math.max(...cand.map((s) => s._S_shape));
    // the bold bonus only for frames whose shape score is within 0.10 of the tier's best (05 A8); MMR ties → pickBest
    return pickBest(cand, (s) => mmr(s, bold && s._S_shape >= shMax - RK.boldShapeWindow - 1e-12 ? Sel.boldBonus * s.boldness : 0));
  };
  const statement = picked.length < count ? choose(true) : null; if (statement) picked.push(statement);
  const wildcard = picked.length < count ? choose(false) : null; if (wildcard) picked.push(wildcard);
  // ≥ 2 distinct families (01 §6.4 constraint 1): never a one-family triad while another family is eligible
  if (picked.length >= 2 && new Set(picked.map((p) => p.family)).size < 2) {
    const other = (A) => A.filter((s) => s.family !== picked[0].family && !picked.some((p) => p.modelId === s.modelId));
    const alt = pickBest(tiers(other(P))) ?? pickBest(tiers(other(bestPerModel(eligible))));
    if (alt) picked[picked.length - 1] = alt;
  }
  // pads preference for Rx + asymmetry (01 §4, D6.5): ensure one pads option if eligible
  if ((profile.rx.present && profile.adjustmentNeeded) && !picked.some((p) => p._at.bridgeType === 'pads')) {
    const alt = P.filter((s) => s._at.bridgeType === 'pads' && !picked.some((p) => p.modelId === s.modelId)).sort(byScore)[0];
    if (alt && picked.length >= 2) {
      const cand = [...picked.slice(0, -1), alt];
      if (new Set(cand.map((p) => p.family)).size >= Math.min(2, cand.length)) picked[picked.length - 1] = alt;
    } else if (alt) picked.push(alt);
  }
  // round 2 (T-14): a mixed request gets both types — the wildcard (else the statement) slot, never The Match, goes to the
  // suitable frame of the missing type chosen by the same MMR as the other slots (a family not yet shown first), keeping
  // ≥ 2 families and the one pads frame an Rx + asymmetry customer needs
  let mixReason = null;
  if (mixMode && picked.length && new Set(picked.map((p) => p.type)).size < 2) {
    const T = picked[0].type;
    const others = P.filter((x) => x.type !== T && !picked.some((p) => p.modelId === x.modelId));
    const padsNeeded = profile.rx.present && profile.adjustmentNeeded;
    const mmrTo = (keep) => (x) => x._rankCore - Sel.lambda * Math.max(...keep.map((p) => similarity(x, p)));
    const bestFor = (keep) => {
      const fams = new Set(keep.map((p) => p.family));
      const fresh = others.filter((x) => !fams.has(x.family) && robust(x)), two = others.filter((x) => new Set([...keep, x].map((p) => p.family)).size >= 2);
      for (const A of [fresh, two]) { const t = tiers(A); if (t.length) return pickBest(t, mmrTo(keep)); }
      return null;
    };
    if (!others.length) mixReason = `no-suitable-${T === 'sun' ? 'optical' : 'sun'}`;
    else if (picked.length < count) { const alt = bestFor(picked); if (alt) picked.push(alt); else mixReason = 'families'; }
    else {
      let done = false;
      // a slot whose family repeats another pick's goes first (the mix then also restores a third family), then the wildcard
      const dup = (i) => picked.some((p, j) => j !== i && p.family === picked[i].family);
      const slots = picked.map((_, i) => i).filter((i) => i >= 1).sort((a, b) => (dup(b) - dup(a)) || (b - a));
      for (const slot of slots) {
        const keep = picked.filter((_, i) => i !== slot);
        if (padsNeeded && picked[slot]._at.bridgeType === 'pads' && !keep.some((p) => p._at.bridgeType === 'pads')) continue;
        const alt = bestFor(keep);
        if (alt) { picked[slot] = alt; done = true; break; }
      }
      if (!done) mixReason = 'families';
    }
  }

  // colourway per pick: among near-tied in-stock colourways, avoid colour families already shown (a triad, not three
  // kohl frames) — never when the customer chose a colour or a metal (05 E-16), and only to a colourway that is still
  // admissible (same fit-band status for an in-band pick, else S ≥ 0.70·Smax)
  const diversify = !prefs.colour && !prefs.jewellery;
  const usedColours = new Set();
  const finalPicks = picked.slice(0, count).map((s) => {
    let chosen = s;
    if (diversify && usedColours.has(s._at.colourFamily)) {
      const alt = (s._cws ?? []).filter((x) => x.passes && !x.soldOut && x.score >= s.score - COLOUR_TIE
          && (s.inBand ? x.inBand : x.score >= RK.outOfBandMinRel * Smax) && !usedColours.has(x._at.colourFamily))
        .sort((a, b) => b.score - a.score || (a.colorwayId < b.colorwayId ? -1 : 1))[0];
      if (alt) chosen = alt;
    }
    usedColours.add(chosen._at.colourFamily);
    return chosen;
  });
  // 05 E-07 [API]: the passing sizes of the same model, nearest width first, at most 2 — the size to confirm. The size
  // shown (s) is always one of them; the other is the nearest remaining passing size.
  const sizeOptionsFor = (s) => {
    const other = eligible.filter((x) => x.modelId === s.modelId && x.frameId !== s.frameId && x.fit.sizeLabel !== s.fit.sizeLabel).sort(byAbsDw)[0];
    return [s, ...(other ? [other] : [])].sort(byAbsDw)
      .map((x) => ({ frameId: x.frameId, sizeLabel: x.fit.sizeLabel, widthMm: x.fit.widthMm, widthDeltaMm: x.fit.widthDeltaMm, inBand: !!x.inBand }));
  };
  const roles = ['match', 'statement', 'wildcard'];
  base.picks = finalPicks.map((s, i) => ({ slot: i + 1, role: roles[i], ...finalize(s, profile, shape, s._frame, prefs), sizeOptions: sizeOptionsFor(s) }));
  // round 2 (ADV-8) [API]: the size headline comes from the SAME decision as The Match — size.classes.likely is the class of
  // the Match (or, when The Match is of the other product type, of the best pick of the displayed type) and the shown
  // class range always contains it. The probabilities stay what they are; the UI reads classes.likely, never an arg-max.
  if (base.size?.available && base.size.classes) base.size = withLikelyClass(base.size, base.picks);
  {
    const nO = base.picks.filter((p) => p.type === 'optical').length, nS = base.picks.filter((p) => p.type === 'sun').length;
    base.typeMix = { ...base.typeMix, optical: nO, sun: nS, mixed: nO > 0 && nS > 0, matchType: base.picks[0]?.type ?? null,
      reason: mixMode && !(nO > 0 && nS > 0) ? (mixReason ?? `no-suitable-${nO ? 'sun' : 'optical'}`) : null };
  }

  // "limited" notices name their cause (05 A11, E-09 BEP-10) and appear only when the pool itself is short
  if (base.picks.length < count && P.length < count) {
    base.status = 'limited';
    note(limitedCause(all, P, passing.length < count));
  }
  // 'size-edge' says "our CLOSEST frame is d mm from your ideal width": only true when no eligible frame is inside its
  // plateau. A top pick that is merely near its range (while others fit) carries its own sizeNear caveat instead.
  const outside = (x) => { const pl = Rl.width.plateau[x.type]; const w = x.fit.widthDeltaMm; return w < pl[0] ? pl[0] - w : w > pl[1] ? w - pl[1] : 0; };
  if (base.picks.length && !eligible.some((x) => x.fit.inPlateau)) {
    const nearest = [...eligible].sort((a, b) => outside(a) - outside(b) || (a.frameId < b.frameId ? -1 : 1))[0];
    const widths = all.filter((s) => s.type === nearest.type && fin(s.fit.widthMm)).map((s) => s.fit.widthMm);
    const params = { d: Math.max(1, Math.round(outside(nearest))) };
    if (widths.length && nearest.fit.widthDeltaMm < Rl.width.plateau[nearest.type][0]) params.widestMm = Math.max(...widths);
    else if (widths.length) params.narrowestMm = Math.min(...widths);
    note('size-edge', params);
  }
  // round 3 (06 open item 2): a full trio can still sit entirely outside the ideal plateau while some other eligible frame
  // is inside it (e.g. of the other type, or a model the PD / bridge factor sank) — say what narrows the choice, never silence
  // "ideal" = inside the width plateau AND the frame PD inside its plateau (lens centres over the pupils)
  const noted = (c) => notices.some((n) => n.code === c);
  const idealW = (p) => !!p.fit?.inPlateau;
  const idealPd = (p) => { const d = p.fit?.framePdDeltaMm, pl = p.fit?.pdPlateau; return !fin(d) || !pl || (d >= pl[0] && d <= pl[1]); };
  if (base.picks.length && base.picks.every((p) => !(idealW(p) && idealPd(p))) && !noted('size-edge') && !notices.some((n) => n.code.startsWith('limited-'))) {
    if (base.picks.every(idealW)) note('limited-pd');           // widths fit; only the lens centres are off
    else if (base.picks.every(idealPd)) note('limited-sizes');  // lens centres fine; only the widths are off
    else { const cause = limitedCause(all, P, false); note(cause === 'limited-matches' ? 'limited-sizes' : cause); }
  }
  // 05 E-10: a better passing frame was dropped only because it is sold out
  if (eligibleAll.some((s) => s.soldOut && s.rank > match.rank + 1e-12 && !finalPicks.some((p) => p.modelId === s.modelId))) note('sold-out-matches');

  // 05 E-14 [API]: does The Match keep the promise the results page prints for this face shape?
  if (profile.shapeKnown && shape?.primary && finalPicks[0]) {
    const at = finalPicks[0]._at, k = shape.primary;
    let key = shapeMechanism(k, at) ?? 'generic';
    if ((profile.niqab || profile.fabricBounded) && COVERED_MECH.has(key)) key = 'generic';
    base.shape.promise = { consistent: PERSONA_PROMISE[k] ? !!PERSONA_PROMISE[k](at) : true, key, family: at.family };
  }

  // alternatives + "more that fit" (best size per model, in stock first, excluding picks); sold-out models stay in more
  const pickedModels = new Set(base.picks.map((p) => p.modelId));
  const rest = restOf(pickedModels);
  base.alternatives = rest.filter((s) => !s.soldOut).slice(0, 3).map((s) => ({ ...finalize(s, profile, shape, s._frame, prefs), sizeOptions: sizeOptionsFor(s) }));
  base.more = rest.map((s) => s.frameId);
  base.moreDetail = rest.map(detail);   // 05 E-16 [API]: colourway = the best in-stock one (honours prefs.colour / jewellery)
  base.candidatesTop8 = bestPerModel(eligible).slice(0, 8).map((s) => s.frameId);   // Zoetrope (03 §14), best first
  base.notRecommended = buildNotRecommended(all, profile, shape, pickedModels);
  base.cameFor = cameForVerdict(prefs, all, profile, shape, cat);
  return base;
}

/**
 * Why the pool is short (05 E-09, BEP-10): for every considered model outside P, its binding term — a PD gate or the
 * PD factor ('limited-pd'), the bridge (incl. the low-bridge factor, 'limited-bridge'), the width / temple window
 * ('limited-sizes') — and the most frequent cause wins (ties: pd > bridge > sizes). 'limited-matches' otherwise.
 */
function limitedCause(all, P, fewPassing) {
  const inP = new Set(P.map((s) => s.modelId));
  const tally = { pd: 0, bridge: 0, sizes: 0, other: 0 };
  const models = new Map();
  for (const s of all) { if (inP.has(s.modelId)) continue; if (!models.has(s.modelId)) models.set(s.modelId, []); models.get(s.modelId).push(s); }
  const E = FIT_RULES.exponents;
  const lg = (v) => Math.log(Math.max(fin(v) ? v : 1e-9, 1e-9));
  for (const frames of models.values()) {
    const ok = frames.filter((s) => s.passes && !s.guard);
    if (ok.length) {
      const s = [...ok].sort(byScore)[0], g = s.components.parts;
      const terms = { sizes: lg(g.g_w) + lg(g.g_tw), pd: E.pd * lg(g.g_pd), bridge: E.b * lg(g.g_b), other: lg(g.g_rx) };
      const [k, v] = Object.entries(terms).sort((a, b) => a[1] - b[1])[0];
      tally[v < Math.log(0.97) ? k : 'other']++;
    } else if (frames.some((s) => s.passes && s.guard)) tally.other++;
    else {
      const s = [...frames].sort(byAbsDw)[0];
      const code = s.gates[0]?.code;
      tally[SIZE_GATES.has(code) ? 'sizes' : code?.startsWith('pd-') ? 'pd' : code === 'bridge' ? 'bridge' : 'other']++;
    }
  }
  const order = ['pd', 'bridge', 'sizes'];
  const top = Math.max(tally.pd, tally.bridge, tally.sizes);
  if (top > 0) return `limited-${order.find((k) => tally[k] === top)}`;
  return fewPassing ? 'limited-sizes' : 'limited-matches';
}

/**
 * "Not for you" (05 E-09, RT-44): per model with no passing size, the size closest to the customer's width decides the
 * reason. A model some size of which clears the width gates is never called too wide / too narrow — its binding
 * non-width gate is named (with that size's label); a model every size of which fails the prescription gates is
 * "none of its sizes suit your prescription".
 */
function buildNotRecommended(all, profile, shape, exclude = new Set()) {
  const out = [];
  const used = new Set(exclude);
  const push = (s, code, params) => {
    if (used.has(s.modelId) || out.length >= 3) return;
    used.add(s.modelId);
    out.push({ frameId: s.frameId, colorwayId: s.colorwayId, family: s.family, reason: { code, params }, text: notRecommendedText(code, params) });
  };
  const passingModels = new Set(all.filter((s) => s.passes).map((s) => s.modelId));
  const byModel = new Map();
  for (const s of all) {
    if (s.passes || passingModels.has(s.modelId) || !s.gates.some((g) => NR_CODE[g.code])) continue;
    if (!byModel.has(s.modelId)) byModel.set(s.modelId, []);
    byModel.get(s.modelId).push(s);
  }
  const entries = [];
  for (const frames of byModel.values()) {
    const widthOk = frames.filter((s) => !s.gates.some((g) => WIDTH_GATES.has(g.code)));
    const s = [...(widthOk.length ? widthOk : frames)].sort(byAbsDw)[0];
    const appeal = Math.max(...frames.map((x) => x.appeal));
    let code = null, params = {};
    if (frames.every((x) => x.gates.some((g) => g.code.startsWith('rx-')))) code = 'rxAll';
    else if (widthOk.length) {
      const g = s.gates.find((x) => NR_CODE[x.code] && !WIDTH_GATES.has(x.code));
      code = g ? NR_CODE[g.code] : null;
      if (code === 'progressive') params = { B: s._at.B };
    } else {
      const g = s.gates.find((x) => WIDTH_GATES.has(x.code));
      const pl = FIT_RULES.width.plateau[s.type];
      code = NR_CODE[g.code];
      params = code === 'wide' ? { d: Math.max(1, Math.round(s.fit.widthDeltaMm - pl[1])) } : { d: Math.max(1, Math.round(pl[0] - s.fit.widthDeltaMm)) };
    }
    if (!code) continue;
    if (code !== 'rxAll' && s.fit.sizeLabel) params.sizeLabel = s.fit.sizeLabel;
    entries.push({ s, code, params, appeal });
  }
  // the most appealing models a customer would reach for first
  entries.sort((a, b) => b.appeal - a.appeal || (a.s.frameId < b.s.frameId ? -1 : 1));
  for (const e of entries.slice(0, 2)) push(e.s, e.code, e.params);
  // the best-fitting frame the shape guard removed ("echo")
  if (profile.shapeKnown) {
    const echo = all.filter((s) => s.passes && s.guard).sort(byScore)[0];
    if (echo) push(echo, 'echo', { face: echo.guard.shape });
  }
  for (const e of entries.slice(2)) push(e.s, e.code, e.params);
  return out;
}

/**
 * The deep-linked product («اللي جيت عشانها», 05 E-09 RT-43): a frame that passes every gate is 'fits' / 'likely' /
 * 'near' (from its claim) — never "wider / narrower" for a width that is statistically indistinguishable from the
 * range. 'wider' / 'narrower' only for a width-gate failure or an excess ≥ max(2, ½·σ_W); d is omitted below 2 mm.
 */
function cameForVerdict(prefs, all0, profile, shape, cat) {
  const id = prefs?.cameFor;
  if (!id) return null;
  // the deep-linked product gets a verdict even when the audience / type filter hides it from the picks
  let all = all0;
  if (!all.some((s) => s.frameId === id || s.modelId === id)) {
    all = (cat ?? []).filter((f) => f.id === id || (f.modelId ?? f.id) === id).map((f) => scoreWithProfile(profile, shape, f, null, prefs));
  }
  const target = all.find((s) => s.frameId === id) ?? null;
  const modelId = target ? target.modelId : id;
  const same = all.filter((s) => s.modelId === modelId);
  if (!same.length || !profile.size?.available) return same.length ? { frameId: (target ?? same[0]).frameId, verdict: null, d: null } : null;
  const exact = target ?? [...same].sort(byAbsDw)[0];
  const pl = FIT_RULES.width.plateau[exact.type];
  const dw = exact.fit.widthDeltaMm;
  const dir = dw > pl[1] ? 'wider' : dw < pl[0] ? 'narrower' : null;
  const excess = dir === 'wider' ? dw - pl[1] : dir === 'narrower' ? pl[0] - dw : 0;
  const sig = profile.targets?.[exact.type]?.sigma;
  const thr = Math.max(2, fin(sig) ? 0.5 * sig : 0);
  const widthGate = exact.gates.find((g) => WIDTH_GATES.has(g.code));
  let verdict;
  if (!exact.passes) verdict = widthGate ? (widthGate.code === 'too-wide' ? 'wider' : 'narrower') : dir && excess >= thr ? dir : 'not-suitable';
  else verdict = dir && excess >= thr ? dir : exact.fit.claim === 'fits' ? 'fits' : exact.fit.claim === 'likely' ? 'likely' : 'near';
  const dRound = Math.round(excess);
  const d = (verdict === 'wider' || verdict === 'narrower') && dRound >= 2 ? dRound : null;
  const bestSize = same.filter((s) => s.passes).sort(byScore)[0];
  return { frameId: exact.frameId, verdict, d, passes: exact.passes, claim: exact.fit.claim ?? null, inBand: !!exact.inBand, why: exact.gates[0]?.code ?? null,
           bestSizeFrameId: bestSize && bestSize.frameId !== exact.frameId ? bestSize.frameId : null };
}

// ------------------------------------------------------------------ sold-out twin (05 E-16 [API])

/**
 * The closest in-stock twin of a sold-out pick / alternative / rail frame, from the engine's own ranking. Pure.
 * Order: (1) the same frame in its next passing colourway, (2) same type and family, (3) same type, (4) highest rank.
 * @param {object} rec  a Recommendation
 * @param {string} frameId
 * @param {(frameId:string, colorwayId?:string) => boolean} [soldOut]  e.g. (id, cw) => isSoldOut(frameById(id), cw)
 * @returns {{ frameId:string, colorwayId:string|null, sameFrame:boolean }|null}
 */
export function twinOf(rec, frameId, soldOut = () => false) {
  if (!rec || !frameId) return null;
  const isOut = typeof soldOut === 'function' ? soldOut : () => false;
  const src = rec.picks?.find((p) => p.frameId === frameId) ?? rec.alternatives?.find((p) => p.frameId === frameId) ?? null;
  const md = rec.moreDetail?.find((x) => x.frameId === frameId) ?? null;
  const cws = src?.colorwaysPassing ?? [];
  const cur = src?.colorwayId ?? md?.colorwayId ?? null;
  if (!isOut(frameId)) for (const c of cws) if (c !== cur && !isOut(frameId, c)) return { frameId, colorwayId: c, sameFrame: true };
  const type = src?.type ?? md?.type ?? null, family = src?.family ?? md?.family ?? null;
  const picked = new Set((rec.picks ?? []).map((p) => p.frameId));
  const info = new Map();
  for (const a of rec.alternatives ?? []) info.set(a.frameId, { type: a.type, family: a.family, colorwayId: a.colorwayId });
  for (const m of rec.moreDetail ?? []) if (!info.has(m.frameId)) info.set(m.frameId, m);
  const order = [...(rec.alternatives ?? []).map((a) => a.frameId), ...(rec.more ?? [])].filter((id, i, a) => a.indexOf(id) === i);
  const pool = order.filter((id) => id !== frameId && !picked.has(id) && !(info.get(id)?.soldOut) && !isOut(id));
  const pickOf = (id) => (id ? { frameId: id, colorwayId: info.get(id)?.colorwayId ?? null, sameFrame: false } : null);
  return pickOf(pool.find((id) => type && family && info.get(id)?.type === type && info.get(id)?.family === family)
    ?? pool.find((id) => type && info.get(id)?.type === type) ?? pool[0] ?? null);
}
/** twinOf(...)?.frameId — the drop-in form app/ui/results.js twinFor delegates to (string id | null). */
export function twinFor(rec, frameId, soldOut = () => false) { return twinOf(rec, frameId, soldOut)?.frameId ?? null; }
