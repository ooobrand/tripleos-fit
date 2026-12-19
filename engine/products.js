// engine/products.js — THE STORE'S REAL FRAMES (schema 'ooo.frame/1', validated by engine/catalog.js validateFrame).
//
// While this list is empty the app runs on the 79-frame parametric DEMO catalogue (engine/catalog.js MODELS).
// As soon as it holds at least one frame, CATALOG = the VALID frames of this list only — demo frames are never mixed
// with real stock (a customer must never be recommended a frame the store does not sell). Invalid entries are dropped
// and listed in CATALOG_ERRORS (engine/catalog.js); `npm test` fails while any entry is invalid.
//
// One entry per SIZE (the recommender judges each size's total width). README.md → "Adding real products" has the full
// field list, a worked example and how to fill `salla.productId` / `salla.options` for the cart.
//
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// المنتجات السبع منقولة من النسخة القديمة (github.com/ooobrand/Triple-O-s-Room) — 2026-12-17
//
// ⚠️ المقاسات تقديرية — لازم تنقاس بالمسطرة قبل الإطلاق (01b D15):
//   · A-DBL-TL (عرض العدسة · الجسر · الذراع): من وصف المنتج في ooo.sa (يُكتب هناك مقلوبًا: 143-21-54 = 54□21-143).
//   · totalWidth (العرض الكلي) وlensHeight (ارتفاع العدسة) والحواف: مقاسة من صورة المنتج بالبكسل،
//     بمقياس = عرض العدسة بالبكسل ÷ A (مع 1 مم مخفي داخل الحافة من كل جهة في الإطارات الكاملة).
//   · لما تقيس العرض الكلي فعليًا: غيّر رقم `ftw` فقط، و`widthMm` (حجم الصورة على الوجه) يتعدّل معه تلقائيًا.
//   · الأسعار من صفحات المتجر بتاريخ النقل.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const photo = (file) => new URL(`../assets/products/${file}`, import.meta.url).href;

/** Image width in mm, so that the frame's pixel extent (bboxPx of imgPx) equals its total width `ftw`. */
const imageWidthMm = (ftw, imgPx, bboxPx) => Math.round((ftw * imgPx) / bboxPx * 10) / 10;

const CLEAR = { tint: null, tintFamily: null, opacityTop: 0.04, opacityBottom: 0.04, mirror: null, polarized: false, clear: true };
const SMOKE = { tint: '#2b2b2f', tintFamily: 'smoke', opacityTop: 0.84, opacityBottom: 0.72, mirror: null, polarized: false, clear: false };

/** Shared shape of one store frame (a single size, a single colourway = one Salla product). `modelId`: frames that are one
 *  body in other colours (each its own Salla product) share it — the recommender shows the model once and the frame page
 *  offers the other colour (engine/catalog.js colourTwins). */
function frame({ id, modelId = id, name, type, shape, material, rim, nosePads, audience, marking, ftw, lensHeight, photoFile, imgPx, bboxPx, anchor,
  fit, colour, lens, productId, url, price, weightClass, tags, measured = false }) {
  const [lensWidth, bridge, templeLength] = marking;
  return {
    schema: 'ooo.frame/1', id, modelId,
    name: { ar: name, en: name },
    collection: 'core', type, shape, material, rim, nosePads, audience,
    dims: { lensWidth, lensHeight, bridge, templeLength, totalWidth: ftw },
    sizeMarking: `${lensWidth}□${bridge}-${templeLength}`,
    measured, // false = تقدير من الصورة والوصف، مو مقاس بالمسطرة
    weightClass,
    geometry: { kind: 'image', front: photo(photoFile), widthMm: imageWidthMm(ftw, imgPx, bboxPx), anchor },
    fit: { springHinge: false, slimTemples: false, lowBridgeFit: false, ...fit },
    colorways: [{ ...colour, lens, salla: { productId, options: {} } }],
    salla: { productId, options: {}, url },
    price: { amount: price, currency: 'SAR' },
    tags: [...tags, audience],
  };
}

export const PRODUCTS = [
  // ── نظارات طبية / حماية من أشعة الأجهزة (Blue-Lights) ────────────────────────────────────────────────────────────
  frame({
    id: 'clear-grant', name: 'Clear Grant', type: 'optical', shape: 'panto', material: 'tr90', rim: 'full', nosePads: 'integrated', audience: 'unisex',
    // ⚠️ أقل المقاسات ثقة: المتجر يكتب 51-19-145 (نفس نص Gold O's وOtto Lens)، والقديمة كتبت 43-28-148،
    //    والصورة تقول الجسر ≈ 22 مم مع عدسة 51. قِسها أول وحدة.
    marking: [51, 19, 145], ftw: 148.5, lensHeight: 47,
    photoFile: 'clear-grant.png', imgPx: 900, bboxPx: 900, anchor: { x: 0.502, y: 0.51 },
    fit: { rimTop: 3.5, rimBottom: 3, topWeight: 0.1, bridgeVisualWeight: 0.3, rimVisualWeight: 0.25, cornerRoundness: 0.65, upsweep: 0.1, baseCurve: 4, maxRxRecommended: 6 },
    colour: { id: 'crystal', name: { ar: 'شفاف', en: 'Crystal' }, colourFamily: 'crystal', colourValue: 'light', frame: { pattern: 'crystal', base: '#e9e8e6', finish: 'gloss', opacity: 0.35 } },
    lens: CLEAR, productId: 1958318280, url: 'https://ooo.sa/clear-grant/p1958318280', price: 149, weightClass: 'medium', tags: ['classic'],
  }),
  frame({
    id: 'gold-os', modelId: 'otto-gold', name: "Gold O's", type: 'optical', shape: 'geometric', material: 'metal', rim: 'rimless', nosePads: 'adjustable', audience: 'unisex',
    marking: [51, 19, 145], ftw: 140.8, lensHeight: 48,
    photoFile: 'gold-os.png', imgPx: 900, bboxPx: 900, anchor: { x: 0.499, y: 0.5 },
    fit: { rimTop: 0, rimBottom: 0, topWeight: 0.3, bridgeVisualWeight: 0.3, rimVisualWeight: 0.1, cornerRoundness: 0.2, upsweep: 0.05, slimTemples: true, baseCurve: 4, maxRxRecommended: 4 },
    colour: { id: 'gold', name: { ar: 'ذهبي', en: 'Gold' }, colourFamily: 'gold', colourValue: 'mid', frame: { pattern: 'metal', base: '#c9a45c', finish: 'gloss', opacity: 1 } },
    lens: CLEAR, productId: 1847781190, url: 'https://ooo.sa/gold-o-s/p1847781190', price: 169, weightClass: 'thin', tags: ['light', 'statement'],
  }),
  frame({
    id: 'otto-lens', modelId: 'otto-gold', name: 'Otto Lens', type: 'optical', shape: 'geometric', material: 'metal', rim: 'rimless', nosePads: 'adjustable', audience: 'unisex',
    // نفس هيكل Gold O's باللون الأسود
    marking: [51, 19, 145], ftw: 140.5, lensHeight: 48,
    photoFile: 'otto-lens.png', imgPx: 900, bboxPx: 898, anchor: { x: 0.5, y: 0.5 },
    fit: { rimTop: 0, rimBottom: 0, topWeight: 0.3, bridgeVisualWeight: 0.35, rimVisualWeight: 0.15, cornerRoundness: 0.2, upsweep: 0.05, slimTemples: true, baseCurve: 4, maxRxRecommended: 4 },
    colour: { id: 'black', name: { ar: 'أسود', en: 'Black' }, colourFamily: 'black', colourValue: 'dark', frame: { pattern: 'metal', base: '#1c1c1e', finish: 'matte', opacity: 1 } },
    lens: CLEAR, productId: 1762356395, url: 'https://ooo.sa/otto-lens/p1762356395', price: 199, weightClass: 'thin', tags: ['light'],
  }),
  frame({
    id: 'o-twenty-two', name: 'O Twenty-Two', type: 'optical', shape: 'rectangle', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'unisex',
    marking: [51, 18, 144], ftw: 144.7, lensHeight: 38,
    photoFile: 'o-twenty-two.png', imgPx: 971, bboxPx: 939, anchor: { x: 0.5, y: 0.52 },
    fit: { rimTop: 5, rimBottom: 3, topWeight: 0.5, bridgeVisualWeight: 0.7, rimVisualWeight: 0.75, cornerRoundness: 0.15, upsweep: 0.05, baseCurve: 4, maxRxRecommended: 8 },
    colour: { id: 'smoke-crystal', name: { ar: 'رمادي كريستال', en: 'Smoke Crystal' }, colourFamily: 'grey_blue', colourValue: 'mid', frame: { pattern: 'crystal', base: '#6b6e74', finish: 'gloss', opacity: 0.6 } },
    lens: CLEAR, productId: 1492962778, url: 'https://ooo.sa/o-twenty-two/p1492962778', price: 154, weightClass: 'bold', tags: ['statement'],
  }),

  // ── نظارات شمسية ─────────────────────────────────────────────────────────────────────────────────────────────────
  frame({
    id: 'one-os', name: "One O's", type: 'sun', shape: 'butterfly', material: 'metal', rim: 'rimless', nosePads: 'adjustable', audience: 'women',
    marking: [59, 16, 147], ftw: 138.5, lensHeight: 48.5,
    photoFile: 'os-one.png', imgPx: 989, bboxPx: 951, anchor: { x: 0.5, y: 0.49 },
    fit: { rimTop: 0, rimBottom: 0, topWeight: 0.3, bridgeVisualWeight: 0.2, rimVisualWeight: 0.3, cornerRoundness: 0.2, upsweep: 0.4, slimTemples: true, baseCurve: 6, maxRxRecommended: 3 },
    colour: { id: 'silver-smoke', name: { ar: 'فضي · عدسة دخانية', en: 'Silver · Smoke lens' }, colourFamily: 'silver', colourValue: 'light', frame: { pattern: 'metal', base: '#c9ccd1', finish: 'gloss', opacity: 1 } },
    lens: SMOKE, productId: 367741828, url: 'https://ooo.sa/o-s-one/p367741828', price: 199, weightClass: 'thin', tags: ['statement'],
  }),
  frame({
    id: 'laoze', name: 'Laoze', type: 'sun', shape: 'cat-eye', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'women',
    // ⚠️ المتجر يكتب نفس مقاس Como O's (143-21-54) — ممكن منسوخ. الصورة تطابقه، بس العرض الكلي (153) كبير لإطار نسائي.
    marking: [54, 21, 143], ftw: 152.8, lensHeight: 35.5,
    photoFile: 'laoze.png', imgPx: 891, bboxPx: 867, anchor: { x: 0.5, y: 0.52 },
    fit: { rimTop: 5, rimBottom: 3, topWeight: 0.4, bridgeVisualWeight: 0.8, rimVisualWeight: 0.85, cornerRoundness: 0.9, upsweep: 0.6, baseCurve: 6, maxRxRecommended: 4 },
    colour: { id: 'black-smoke', name: { ar: 'أسود · عدسة دخانية', en: 'Black · Smoke lens' }, colourFamily: 'black', colourValue: 'dark', frame: { pattern: 'solid', base: '#141416', finish: 'gloss', opacity: 1 } },
    lens: SMOKE, productId: 696485643, url: 'https://ooo.sa/laoze/p696485643', price: 299, weightClass: 'bold', tags: ['statement'],
  }),
  frame({
    id: 'como-os', name: "Como O's", type: 'sun', shape: 'square', material: 'acetate', rim: 'full', nosePads: 'integrated', audience: 'unisex',
    marking: [54, 21, 143], ftw: 144.2, lensHeight: 42.3,
    photoFile: 'como-os.png', imgPx: 893, bboxPx: 865, anchor: { x: 0.496, y: 0.505 },
    fit: { rimTop: 3.5, rimBottom: 3, topWeight: 0.3, bridgeVisualWeight: 0.6, rimVisualWeight: 0.6, cornerRoundness: 0.35, upsweep: 0.2, baseCurve: 6, maxRxRecommended: 4 },
    colour: { id: 'brown-smoke', name: { ar: 'بني شفاف · عدسة دخانية', en: 'Brown Crystal · Smoke lens' }, colourFamily: 'warm_brown', colourValue: 'mid', frame: { pattern: 'crystal', base: '#7a3e24', finish: 'gloss', opacity: 0.8 } },
    lens: SMOKE, productId: 1408039081, url: 'https://ooo.sa/como-o-s/p1408039081', price: 219, weightClass: 'medium', tags: ['classic'],
  }),
];
