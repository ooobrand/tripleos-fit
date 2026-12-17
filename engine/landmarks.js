/**
 * engine/landmarks.js — MediaPipe FaceLandmarker index map (02 §2), verified against the canonical model
 * (engine/canonical-face.js) and mediapipe/python/solutions/face_mesh_connections.py.
 *
 * Naming: R / L = the subject's ANATOMICAL right / left (MediaPipe convention: FACEMESH_RIGHT_EYE holds 33/133,
 * which sit on the image-left of an unmirrored selfie and at canonical x < 0).
 * tests/measure.test.js asserts: every R index has x < 0, its MIRROR partner is the L index, midline x = 0,
 * MIRROR is an involution with zero residual, and FACE_OVAL / LOWER_CONTOUR are closed/ordered chains.
 * Pure module: no DOM, no globals.
 */
import { CANONICAL_468 } from './canonical-face.js';

export const N_LANDMARKS = 478;
export const N_MESH = 468;

// ── Core points (02 §2.1) ──────────────────────────────────────────────────────────────────────
export const LM = Object.freeze({
  top: 10, forehead: 151, glabella: 9, glabellaLow: 8,
  nasion: 168, bridge: 6, dorsum1: 197, dorsum2: 195, dorsum3: 5, noseTip: 4, noseTip2: 1,
  subnasale: 2, menton: 152, stomionUpper: 13, stomionLower: 14,
  eyeOuterR: 33, eyeInnerR: 133, eyeOuterL: 263, eyeInnerL: 362,
  lidUpperR: 159, lidLowerR: 145, lidUpperL: 386, lidLowerL: 374,
  irisR: 468, irisL: 473,
  mouthR: 61, mouthL: 291,
  cheekUnderEyeR: 119, cheekUnderEyeL: 348,
});

/** Iris ring points. Order around the ring is undocumented (02 §2.4) — code must stay order-agnostic. */
export const IRIS = Object.freeze({
  R: Object.freeze({ centre: 468, ring: Object.freeze([469, 470, 471, 472]) }),
  L: Object.freeze({ centre: 473, ring: Object.freeze([474, 475, 476, 477]) }),
});
export const IRIS_ALL = Object.freeze([468, 469, 470, 471, 472, 473, 474, 475, 476, 477]);

// ── Chains ─────────────────────────────────────────────────────────────────────────────────────
/** FACE_OVAL, ordered: top → subject's left (image-right) → chin → subject's right → back to top. */
export const FACE_OVAL = Object.freeze([10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378,
  400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]);

/** The 28 exact midline vertices of the canonical mesh, top → bottom. */
export const MIDLINE = Object.freeze([10, 151, 9, 8, 168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 164, 0, 11, 12, 13, 14, 15,
  16, 17, 18, 200, 199, 175, 152]);
/** Least-squares midline for roll / asymmetry (01b D6.5); excludes the lips (mobile). */
export const MIDLINE_FIT = Object.freeze([10, 151, 9, 8, 168, 6, 197, 195, 5, 4, 1, 2, 164, 0, 17, 18, 200, 199, 175, 152]);
/** Dorsum points whose mean x defines the facial midline for monocular PD (02 §3.4). */
export const DORSUM_MID = Object.freeze([168, 6, 197, 195]);

/** Lower contour 234 → 152 → 454, exactly 21 points (01b C29). */
export const LOWER_CONTOUR = Object.freeze([234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379,
  365, 397, 288, 361, 323, 454]);
/** Jaw chain used for the gonion search (subject's right half of LOWER_CONTOUR, 234 → 152). */
export const JAW_CHAIN_R = Object.freeze([234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152]);
export const JAW_CHAIN_L = Object.freeze([454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152]);
export const GONION_CANDIDATES = Object.freeze({ R: Object.freeze([132, 58, 172, 136]), L: Object.freeze([361, 288, 397, 365]) });

export const BROW_LOWER = Object.freeze({ R: Object.freeze([46, 53, 52, 65, 55]), L: Object.freeze([276, 283, 282, 295, 285]) });
export const BROW_UPPER = Object.freeze({ R: Object.freeze([70, 63, 105, 66, 107]), L: Object.freeze([300, 293, 334, 296, 336]) });

export const EYE_CONTOUR = Object.freeze({
  R: Object.freeze([33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]),
  L: Object.freeze([263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466]),
});
export const EYE_UPPER_LID = Object.freeze({ R: Object.freeze([246, 161, 160, 159, 158, 157, 173]), L: Object.freeze([466, 388, 387, 386, 385, 384, 398]) });

// ── Width pairs (02 §2.2), each [R, L] ─────────────────────────────────────────────────────────
export const PAIRS = Object.freeze({
  templeWidth: Object.freeze([34, 264]),        // hinge-level head width at eye level (primary size metric)
  faceWidth: Object.freeze([127, 356]),         // silhouette at eye level
  cheekWidth: Object.freeze([234, 454]),        // silhouette at cheekbone level (near pre-auricular)
  cheekFrontWidth: Object.freeze([227, 447]),   // lateral cheekbone, front (less depth-sensitive)
  foreheadWidth: Object.freeze([54, 284]),
  foreheadLowWidth: Object.freeze([21, 251]),   // brow-tail height; often under hijab / ghutra
  jawWidth172: Object.freeze([172, 397]),
  jawWidth58: Object.freeze([58, 288]),
  chinWidth: Object.freeze([149, 378]),
  noseWidthUpper: Object.freeze([193, 417]),
  noseWidthPads: Object.freeze([188, 412]),
  exEx: Object.freeze([33, 263]),
  enEn: Object.freeze([133, 362]),
  mouthWidth: Object.freeze([61, 291]),
  cheekUnderEye: Object.freeze([119, 348]),
});

/**
 * Occlusion patches (02 §4.3). vision/pixels.js samples a small patch around the MEAN image position of the
 * listed landmarks and reports it as CIE Lab in FaceFrame.pixels.patches[name] = [L, a, b].
 * cheekR/cheekL (and foreheadC as a back-up) are the skin references; every other patch is compared by ΔE76.
 */
export const OCCLUSION_PATCHES = Object.freeze({
  templeR: Object.freeze([21, 162]), templeL: Object.freeze([251, 389]),
  foreheadR: Object.freeze([54, 103]), foreheadL: Object.freeze([284, 332]), foreheadC: Object.freeze([151, 9]),
  chin: Object.freeze([152, 175]), jawR: Object.freeze([148, 176]), jawL: Object.freeze([377, 400]),
  nose: Object.freeze([4, 5]),
  cheekR: Object.freeze([50, 205]), cheekL: Object.freeze([280, 425]),
  browR: Object.freeze([105, 66]), browL: Object.freeze([334, 296]),
});

/** The 39 "Act I" scan dots of the design (03 §S4): every other FACE_OVAL point + brows, eyes, iris, nose, mouth. */
export const SCAN_DOTS = Object.freeze([...FACE_OVAL.filter((_, i) => i % 2 === 0), 70, 63, 105, 66, 107, 336, 296, 334, 293,
  300, 33, 133, 362, 263, 468, 473, 168, 6, 1, 61, 291]);

/** Stable, mostly rigid points for the Procrustes pose fallback (no lips / jaw). */
export const RIGID_SET = Object.freeze([10, 151, 9, 8, 168, 6, 197, 195, 5, 4, 33, 133, 362, 263, 34, 264, 127, 356,
  21, 251, 54, 284, 227, 447, 234, 454, 50, 280, 193, 417, 46, 276, 70, 300, 105, 334]);

// ── MIRROR (computed once from the canonical mesh; iris blocks mapped by ring position) ────────
const _mirror = buildMirror();
/** MIRROR[i] = the index of i's left/right mirror partner (478 entries; midline points map to themselves). */
export const MIRROR = _mirror.map;
/** Max residual (cm) of the mirror match on the canonical mesh — 0 for the official model. */
export const MIRROR_RESIDUAL_CM = _mirror.residual;

function buildMirror() {
  const n = N_MESH, V = CANONICAL_468, m = new Int16Array(N_LANDMARKS);
  let worst = 0;
  for (let i = 0; i < n; i++) {
    const x = -V[3 * i], y = V[3 * i + 1], z = V[3 * i + 2];
    let best = -1, bd = Infinity;
    for (let j = 0; j < n; j++) {
      const d = (V[3 * j] - x) ** 2 + (V[3 * j + 1] - y) ** 2 + (V[3 * j + 2] - z) ** 2;
      if (d < bd) { bd = d; best = j; }
    }
    m[i] = best; worst = Math.max(worst, Math.sqrt(bd));
  }
  // Iris: 468 ↔ 473, ring 469+k ↔ 474+k. Only opposite pairs are ever used, so the unknown ring order is harmless.
  for (let k = 0; k < 5; k++) { m[468 + k] = 473 + k; m[473 + k] = 468 + k; }
  return { map: m, residual: worst };
}

/** Canonical vertex i as [x, y, z] cm (iris indices return null). */
export function canonicalPoint(i) {
  if (i < 0 || i >= N_MESH) return null;
  return [CANONICAL_468[3 * i], CANONICAL_468[3 * i + 1], CANONICAL_468[3 * i + 2]];
}
