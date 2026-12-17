/**
 * engine/config.js — CALIBRATION: the single source of truth for every measurement constant.
 *
 * Precedence used when the specs disagree (documented per key below):
 *   docs/01b §D (AUTHORITATIVE RULES)  >  docs/02 §11  >  docs/01.
 * Every value marked `uncalibrated` must be replaced by the pilot / card / fit-kit studies (01b §D17)
 * before the product claims absolute accuracy. Pure module: no DOM, no globals.
 */

export const CALIBRATION = deepFreeze({
  version: '2026-09-27',

  // ── Scale (01b D2) ─────────────────────────────────────────────────────────────────────────────
  // K = horizontal visible iris diameter. 11.70 sex unknown, 11.64 F, 11.77 M (Rüfer 2005, Orbscan).
  // 01's 11.95 (Pentacam AXL) is a device offset and is NOT used (01b C11).
  irisMm: 11.7,
  irisMmBySex: { F: 11.64, M: 11.77 },
  irisSdMm: 0.40,
  scale: {
    irisRelSd: 0.035,        // σ_scale, iris ruler (01b D2)
    cardRelSd: 0.018,        // σ_scale, card (not implemented in v1)
    pdOverrideSdMm: 1.0,     // a prescription PD is good to about ±1 mm → σ_scale = 1/PD
  },

  // ── Camera model (02 §3.4 vs 01b D3) ───────────────────────────────────────────────────────────
  // The FOV is defined on the LONG image side so it is orientation-independent (portrait phone video
  // and landscape webcams). 74° ≈ a 23 mm-equivalent front camera on a 4:3 sensor (iPhone 11+).
  // 01b D3 proposes 63° on imageHeight; 63° is MediaPipe's *virtual* camera (environment.proto),
  // not a physical lens, and on landscape video it would imply a 95° horizontal FOV. Kept at 74°;
  // real front cameras span ≈ 60–85°, which is carried by hfovRelSd (focal-length relative SD).
  // The focal length only enters through Δz/d, so ±15 % in f costs ≈ ±2.4 % on faceWidth at 35 cm.
  hfovLongDeg: 74, hfovRelSd: 0.15,
  principalPoint: 'centre',

  signs: { yaw: 1, pitch: 1, roll: 1 },      // flipped by the runtime self-check (geometry.selfCheckSigns)

  // ── Per-frame gates (01b D1 supersedes 02 §3.3/§4.2 where stricter) ────────────────────────────
  gates: {
    yawMax: 5, pitchMax: 8, rollMax: 12,     // D1: |yaw| ≤ 5°, |pitch| ≤ 8°; roll is corrected exactly (02)
    yawIdeal: 4, pitchIdeal: 6,
    weightYawDeg: 5, weightPitchDeg: 7,      // w = exp(−(yaw/5)² − (pitch/7)²)  (02 §3.3)
    blinkMax: 0.35, jawOpenMax: 0.10, smileMax: 0.20, browUpMax: 0.5,   // D1: jawOpen < 0.1, smile < 0.2
    irisAsymMax: 0.08,                        // D1: the two eyes agree within 8 %
    // 05 A13 (T-09, RD-01): real MediaPipe rings are elliptical (dV < dH under the lids; measured ringAgree 0.14–0.23)
    // while the ruler uses dH only (01b D2). Hard reject only above 0.40; 0.15 < r ≤ 0.40 down-weights the frame by
    // exp(−½((r − 0.15)/0.10)²). Was 0.15 (02 §2.4), which rejected 0/75 real frames on a rendered face.
    irisRingAgreeMax: 0.40, irisRingSoft: 0.15, irisRingSoftSd: 0.10,
    minIrisPx: 18,                            // D1 / C30
    irisPxWindow: 15,                         // 05 E-11 (MEAS-06): distance / minIrisPx use the running median iris px of the last 15 frames (≈ 0.5 s)
    distanceMm: [300, 550],                   // D1 (below 300 → "move back")
    distanceTolRel: 0.01,                     // 05 E-11: the gate reads the running-median estimate; ±1 % = its own bias at the edge
    distanceRecommendMm: [350, 500],
    // 02 §4.2 used [0.35, 0.75]; with a 720-px short side and a 74° lens a 133 mm face fills only 0.28 at 500 mm,
    // which would silently cap D1's accepted 300–550 mm range at ≈ 420 mm. Resolution is guarded by minIrisPx.
    faceWidthFrac: [0.25, 0.75], centerTol: 0.15,
    anchorSpeedMax: 0.25, angSpeedMaxDeg: 12, stabilityWindowMs: 500,
    luma: [60, 210], backlightMin: 0.55, clippedMax: 0.05,
    // Geometric expression fallbacks (only when blendshapes are missing), relative to canonical.
    eyeOpenMinRel: 0.45,                      // lid aperture / eye width below 45 % of canonical → blink
    lipGapMaxRel: 0.06,                       // stomion gap / face length above 6 % → jaw open
  },

  // ── Session (02 §3.5; D1 ≥ 30 frames over ≥ 1.5 s; design G9 ≥ 45 frames) ─────────────────────
  scan: { minAccepted: 45, targetAccepted: 60, maxMs: 6000, minSpanMs: 1500, kappa: 4, madK: 3,
          madFloorRel: 0.005, trim: 0.2, majority: 0.5 },   // (per-frame relMad refusal removed: 05 E-11 → dispersion)
  photo: { sdMultiplier: 1.5 },

  // ── Perspective (01b D3 + 02 §3.4) ─────────────────────────────────────────────────────────────
  perspective: {
    enabled: true,
    kz: 1.0,                                  // MediaPipe z uses the x scale; k_z = 1 until the card study
    zRelSd: 0.20,
    cheekDepthMm: [35, 80],                   // plausibility of Δz(234/454) behind the iris plane (D3)
    cheekDepthFallbackMm: 55, fallbackSdMm: 12,
    irisVsCornerMm: 4.5, irisVsCornerTolMm: 6, // iris plane ≈ 4.5 mm in front of the mean eye-corner depth
  },

  // ── PD (01b D5: PD_far = PD_near·(d + r)/d, r = iris plane → centre of rotation) ────────────────
  pd: { convergence: true, irisToRotationCentreMm: 10, rotationRadiusMm: 10, floorSdMm: 0.5, landmarkRel: 0.01 },

  // ── Uncertainty model (01b D4, 02 §3.5) ────────────────────────────────────────────────────────
  landmarkFloorRel: 0.01,                     // C30: 1 % residual landmark floor
  definitionSdMm: { silhouette: 1.8, eye: 0.5, nose: 2.5, brow: 1.0 },   // nose 2.5 per 01b C31/D8
  // σ_map (D4) for widths that feed the frame-width fit, in MESH mm. 05 A4: 4.4 mesh = 4.0 dispenser mm, because the
  // mesh→caliper mapping below is unvalidated (a ±3 % error is ±4 mm on a 141 mm face). Was 2.5.
  mapSdMm: 4.4,

  // ── Occlusion (02 §4.3, 01b D1/D6) ────────────────────────────────────────────────────────────
  occlusion: { deltaE: 18, sdMultiplier: 2.5, beardSdMultiplier: 1.5,
               fabricBoundedFrac: 0.6, accessoryEyeFracMax: 0.10 },
  fabricBounded: { betaExEx: 1.48, templeOffsetMm: 4, minSdMm: 7 },       // D6.4, uncalibrated

  // ── Sanity (01 §3.2 + 01b C4) ──────────────────────────────────────────────────────────────────
  // 05 A6 (T-08): the anthropometric eye-spacing window [0.26, 0.44] was applied to the MESH (canonical 0.418, the
  // engine's own M prior μ 0.43 σ 0.03) and refused ordinary men; now a face is implausible only when |z_E| > eyeSpacingZMax
  // against classify.sourcePrior('E', eyeSpacing) — the same instrument. childHint: 05 E-11 (RT-05) child hypothesis
  // (dispenser ex–ex < 84 mm, or dispenser W_cb < 125 with PD < 56) tested BEFORE the coloured-lens z-test.
  // Round 2 (ADV-7): the child hint needs BOTH a small width and a small PD against ADULT priors of the declared audience
  // (dispenser W_cb: ANSUR II F 133.8 ± 5.6, M 142.6 ± 6.2; PD: F 60.6 ± 3.4 Saudi 3D, M 64.0 ± 3.5 ANSUR II). Declared له / لها:
  // zW < −2.5 AND zPD < −2.0 of that sex (F: W < 119.8 and PD < 53.8; M: W < 127.1 and PD < 57.0). Undeclared («للكل», who
  // may be a child): the women's prior with zW < −2.0 AND zPD < −1.2 (W < 122.6 and PD < 56.5). The old "ex–ex < 84" was the
  // PD in disguise and told every adult with a PD under ≈ 57 mm she was a child. UNCALIBRATED (pilot phase D).
  sanity: { pdMm: [50, 78], faceWidthMaxMm: [112, 172], eyeSpacingZMax: 4,
            pdSoftMm: [54, 72], child: { pdBelow: 54, widthBelow: 118 },
            childHint: { adult: { F: { wMu: 133.8, wSd: 5.6, pdMu: 60.6, pdSd: 3.4 }, M: { wMu: 142.6, wSd: 6.2, pdMu: 64.0, pdSd: 3.5 } },
                         declared: { zW: -2.5, zPD: -2.0 }, undeclared: { zW: -2.0, zPD: -1.2 } } },
  // 05 E-11 (MEAS-05): refuse a scan for dispersion only when the AGGREGATE is uncertain — se / value, not per-frame MAD
  // DEVIATION (documented in docs/05 §8): the work package proposed 1 % / 1.5 %; on the synthetic 0.8–1.0 px scans se(PD)/PD
  // is 1.0–1.6 % while the kept aggregate is accurate (PD err ≤ 1 mm, W 0.9 %), so 1 % refused 34 % of compliant people
  // (B5.2) and mostly accurate scans (A3.2). 2 % refuses only when the aggregate PD is uncertain beyond ≈ 1.3 mm (½ σ_PD).
  dispersion: { pdRelSe: 0.02, templeRelSe: 0.02 },
  // Scale-free coloured / circle-lens check (01b C4/D1): z of irisPx / exExPx against a prior on the SAME instrument
  // (01b C6): MediaPipe's corners 33/263 sit inside the anatomical canthi (canonical ex–ex = 1.411 × eye-centre
  // distance, 88.9 mm at 63 mm), so the prior is K / (1.411 × population PD): F PD 60.6 (Saudi 3D, PMC12974937),
  // M 64.0 (ANSUR II), pooled 62.3. relSd: iris 3.4 %, ex–ex 5 %, landmarks 1.5 %. UNCALIBRATED until the pilot.
  // D1 (strict, default): z > zFlag OR a "yes" to the one-tap question disables the iris ruler. By construction this
  // also blocks ≈ 7 % of natural eyes (z > 1.5); they get the reference-frame / card path (D14), never a wrong size.
  // userAnswerOverridesZ: true lets an explicit "no" re-enable the ruler for zFlag < z ≤ zHard (NOT the default).
  // joint (round 2, E2.1 / ADV-7): the same apparent iris read against the ex–ex AND the face width; a lens shifts both by one
  // common factor, a small PD only the ex–ex, a narrow face only the width → z = min(z_exEx, z_width). z_width uses the width
  // prior per declared sex (dispenser, mapped to the mesh with wcbScale), iris relSd 3.4 % and 2.2 % for the (uncalibrated)
  // mapping and the contour landmarks. exExWidthCorr documents the anatomical correlation (not used by min).
  coloredLens: { ratioMean: 11.7 / (1.411 * 62.3), ratioMeanBySex: { F: 11.64 / (1.411 * 60.6), M: 11.77 / (1.411 * 64.0) },
                 ratioRelSd: 0.06, zFlag: 1.5, zHard: 2.5, userAnswerOverridesZ: false, calibrated: false,
                 joint: { irisRelSd: 0.034, exExWidthCorr: 0.5, widthExtraRelSd: 0.022,
                          widthPrior: { F: { mu: 133.8, sd: 5.6 }, M: { mu: 142.6, sd: 6.2 }, pooled: { mu: 138.2, sd: 7.3 } } } },
  lowBridge: { relMean: 20.3 / 63.0, relSd: 0.12, zFlag: -1, calibrated: false },

  // ── Instrument mapping: MediaPipe mesh mm → dispenser (caliper) mm (01 §8 item 2, 01b D17.3) ─────
  // measure.js reports true millimetres OF THE MESH (iris-scaled, perspective-corrected). MediaPipe's contour points are
  // not caliper points: on the canonical face — MediaPipe's own metric average face, ECD 63 mm — the contour W_cb is
  // 154.8 mm and 234/454 are 153.3 mm apart, while the adult caliper bizygomatic mean is 138.2 mm (ANSUR II pooled;
  // F 133.8, M 142.6). 01's size rules (a_k, the 01 §3.4 class bands, the 112–172 and child < 118 sanity limits) are
  // written in caliper terms, so every width is mapped before a rule sees it. The same premise — the canonical mesh is
  // the average face — centres classify.js's shape priors and the coloured-lens prior below. UNCALIBRATED: population
  // mean ÷ canonical value, to be replaced by the fit-kit regression (01b D17.3).
  // Consumers: recommend.js (sizing), measure.js (sanity / child gates on the mapped width, W_cb_est), synthetic.js
  // (demo personas are authored in caliper terms and meshed with 1 / wcbScale, so demo sizes exercise this mapping).
  // 05 A4 (T-04): every mesh→caliper WIDTH scale × k_map = 1.015 (interim; the evidence offered points upward —
  // photogrammetry depth, MediaPipe tracking the visible silhouette — and the narrow side of the plateau is the harsher
  // one). A 1.5 % shift halves the worst-case error of either candidate (0.8925 or ≈ 0.92). UNVALIDATED: the fit-kit
  // regression (01b D17.3, docs/05 D-1) replaces it.
  instrument: {
    version: 'interim-k1.015-2026-09-28 (UNVALIDATED; 01b D17.3 fit-kit replaces)',
    kMap: 1.015,
    wcbScale: 1.015 * 138.2 / 154.843,        // mm.W_cb (contour max width, 01b D6.3) → dispenser W_cb (0.9059)
    cheekScale: 1.015 * 138.2 / 153.284,      // fallback: mm.cheekWidth (234/454) → dispenser W_cb
    templeScale: 1.015 * 133.4 / 144.291,     // mm.templeWidth (34/264, hinge level) → dispenser W_temple (01 typical W_cb − 4.8)
    contourTempleScale: 1.015 * 133.4 / 154.261, // fallback: mm.W_temple (contour at pupil level)
    exExScale: 92.1 / 88.917,         // mm.exEx (33/263) → Saudi 3D ex–ex (pooled 92.1, PMC12974937)
    noseScale: 1.0,                   // noseWidthPads canonical 18.9 vs 01 W_nb 14–21: no evidence for a correction
    browOffsetMm: 0,                  // browToPupil canonical 18.7 used as-is (open calibration item)
  },

  // ── Try-on placement and render filters (02 §5, §11) — consumed by render/* ────────────────────
  placement: { vertexMm: 12, pantoscopicDeg: 8, pupilAboveDatumMm: 3, endpieceMm: 4.5,
               canonical: { eyeCentreDistMm: 63.0, eyeY: 2.62, corneaZ: 3.95 } },
  filters: { anchor: { minCutoff: 1.5, beta: 0.6, dCutoff: 1 }, angle: { minCutoff: 1.0, beta: 0.05, dCutoff: 1 },
             logScale: { minCutoff: 0.5, beta: 1.0, dCutoff: 1 } },
  perf: { detectBudgetMs: 28, cpuPhotoFallbackMs: 80, dprCap: 2 },
});

/** Mesh → dispenser width mapping (see CALIBRATION.instrument). */
export const INSTRUMENT = CALIBRATION.instrument;

/** Deep-merge overrides onto CALIBRATION (arrays replaced). Returns a new frozen object. */
export function withCalibration(overrides = {}, base = CALIBRATION) {
  return deepFreeze(merge(structuredCloneSafe(base), overrides || {}));
}

/** Iris constant for a declared sex ('F' | 'M' | undefined). Sex is asked, never inferred. */
export function irisMmFor(cal = CALIBRATION, sex) {
  return (sex && cal.irisMmBySex && cal.irisMmBySex[sex]) || cal.irisMm;
}

function merge(a, b) {
  for (const k of Object.keys(b)) {
    const v = b[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) merge(a[k], v);
    else a[k] = Array.isArray(v) ? v.slice() : v;
  }
  return a;
}
function structuredCloneSafe(o) { return JSON.parse(JSON.stringify(o)); }
function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}
