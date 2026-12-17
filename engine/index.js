// engine/index.js — convenience facade for the recommendation side of the engine.
// PURE ESM. analyze(metrics, prefs) → { shape, recommendation } plus re-exports.
//
// metrics may be null (F6 "fitting without camera"): then the shape comes only from prefs.shapeOverride
// and the size only from prefs.refMarking (01b C10). Nothing is invented when both are missing.

import { classifyFaceShape, shapeFromOverride, unknownShape, SHAPES } from './classify.js';
import { recommend, scoreFrame, fitProfile } from './recommend.js';
import { CATALOG } from './catalog.js';
import { describeShape, sizeSummaryText } from './explain.js';

/** 'for her' / 'for him' is asked, never inferred (01 §1.3). */
export function sexFromPrefs(prefs = {}) {
  if (prefs?.sex === 'F' || prefs?.sex === 'M') return prefs.sex;
  if (prefs?.audience === 'women') return 'F';
  if (prefs?.audience === 'men') return 'M';
  return null;
}

/**
 * @param {object|null} metrics  'ooo.metrics/1' (engine/measure.js) or null for the manual path
 * @param {object} [prefs]       Prefs (02 §8.3) + { covering, templesOverFabric, coloredLenses, wearingGlasses, rx,
 *                               refMarking:{lensWidth,bridge,templeLength,material,feedback}, jewellery, colour,
 *                               shapeOverride, cameFor, showAll, lashExtensions, material }
 * @param {object} [opts]        { catalog, classify: {...classifyFaceShape opts}, instrument, count }
 * @returns {{ shape, recommendation, profile, face, sizeText }}
 */
export function analyze(metrics, prefs0 = {}, opts = {}) {
  const prefs = prefs0 && typeof prefs0 === 'object' ? prefs0 : {};   // 05 E-11 (RT-36): prefs may be null
  const sex = sexFromPrefs(prefs);
  // 05 E-11 (RT-07): a fabric-bounded contour the customer reported makes the shape unknown like a detected one (D6.6)
  const measured = metrics ? classifyFaceShape(metrics, { sex, covering: prefs.covering, ...(prefs.fabricBounded === true ? { fabricBounded: true } : {}), ...(opts.classify ?? {}) }) : null;
  const shape = prefs.shapeOverride && SHAPES.includes(prefs.shapeOverride)
    ? shapeFromOverride(prefs.shapeOverride, measured)
    : (measured ?? unknownShape(metrics ? 'missing-features' : 'no-scan'));
  const profile = fitProfile(metrics, shape, prefs, opts);
  const recommendation = recommend(metrics, shape, opts.catalog ?? CATALOG, prefs, { ...opts, profile });
  return { shape, recommendation, profile, face: describeShape(shape), sizeText: sizeSummaryText(recommendation.size) };
}

export {
  classifyFaceShape, shapeFromOverride, unknownShape, shapeFeatures, eyeSpacingZ, membership, sourcePrior,
  SHAPES, FEATURES, PROTOTYPES, PERSONA_IDS, CANONICAL, FIT_SCIENCE_PRIORS, CLASSIFY_DEFAULTS,
} from './classify.js';
export {
  recommend, scoreFrame, fitProfile, scoreWithProfile, sizeClassProbs, mEff, mPrime, boldnessOf, Phi, twinFor, twinOf,
  SCORE_MATRIX, FAMILY_NORMS, REFINE_TAU, COLOUR_AFFINITY, INSTRUMENT, FIT_RULES,
} from './recommend.js';
export {
  CATALOG, CATALOG_IS_DEMO, CATALOG_ERRORS, DEMO_MODELS, FAMILIES, FRAME_SCHEMA, validateFrame, validateCatalog, derivedDims, fitAttributes,
  familyOf, sizeClassOf, isSoldOut, buildFrame, frameById, frameIdForProduct, effectiveDiameterOf, cornerRoundnessOf, parseFrameMarking,
} from './catalog.js';
export {
  reasonText, caveatText, notRecommendedText, noticeText, describeShape, sizeSummaryText, PERSONAS, STRONG_JAW, shapeWord,
  PERSONA_PROMISE, rescanNoticeCode,
} from './explain.js';
