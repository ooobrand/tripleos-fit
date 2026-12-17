// engine/explain.js — reason / caveat / notice texts (ar + en).
// PURE ESM. Every template is filled ONLY from params the engine computed from real measured values
// or catalogue facts (01 §6.5, 03 §13.4 "never hard-code a number in copy"). Codes map 1:1 to the
// 03 copy deck where it has them (s7.r.*, s7.nr.*); new codes are marked NEW.
//
// Honesty rules enforced by construction:
//   · a reason is only emitted by the recommender when its inputs were measured (not missing/occluded);
//   · no template here mentions a feature by itself — the recommender picks the code;
//   · templates avoid words that tests treat as "topic words" in unrelated places (e.g. no "around").

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

/** mm formatting: ≤ 1 decimal, Western digits (03 §13.4). */
export function mm(v, decimals = 0) {
  if (!fin(v)) return '–';
  const k = 10 ** decimals;
  const r = Math.round(v * k) / k;
  return decimals ? r.toFixed(decimals).replace(/\.0$/, '') : String(Math.round(v));
}
const half = (v) => (fin(v) ? String(Math.round(v * 2) / 2) : '–');
const pdText = (p) => (fin(p.pdShown) ? (Number.isInteger(p.pdShown) ? String(p.pdShown) : half(p.pdShown)) : mm(p.pd));
const signed = (v) => (fin(v) ? (v > 0 ? `+${mm(v)}` : mm(v)) : '–');
const range = (a, b) => `${mm(a)}–${mm(b)}`;

export const PERSONAS = Object.freeze({
  pearl:  { shape: 'oval',     ar: 'اللؤلؤة', en: 'The Pearl' },
  moon:   { shape: 'round',    ar: 'البدر',   en: 'The Full Moon' },
  tuwaiq: { shape: 'square',   ar: 'طويق',    en: 'The Tuwaiq' },
  palm:   { shape: 'oblong',   ar: 'النخلة',  en: 'The Palm' },
  sail:   { shape: 'heart',    ar: 'الشراع',  en: 'The Sail' },
  falcon: { shape: 'diamond',  ar: 'الصقر',   en: 'The Falcon' },
  dune:   { shape: 'triangle', ar: 'الكثيب',  en: 'The Dune' },
});
/** Display label for a beard-dominated jaw: "triangle" is never shown with a beard (01b C21). */
export const STRONG_JAW = Object.freeze({ id: 'strong-jaw', ar: 'فكّ بارز مع اللحية', en: 'Strong jawline (with beard)' });

const SHAPE_WORD = {
  oval: { ar: 'بيضاوي', en: 'oval' }, round: { ar: 'دائري', en: 'round' }, square: { ar: 'مربع', en: 'square' },
  oblong: { ar: 'مستطيل', en: 'oblong' }, heart: { ar: 'قلب', en: 'heart' }, diamond: { ar: 'ماسي', en: 'diamond' },
  triangle: { ar: 'مثلث', en: 'triangle' }, 'strong-jaw': { ar: 'فكّ بارز', en: 'strong jawline' },
};
export function shapeWord(k, lang) { return SHAPE_WORD[k]?.[lang] ?? k; }

// ------------------------------------------------------------------ reasons (positive)
const REASONS = {
  sizeExact: { // 03a §10.4 replaces 03's «بالضبط» overclaim. p.type 'sun' → the sunglasses range (01b D7 +2 mm)
    ar: (p) => `عرضها ${mm(p.fw, 1)} مم — في قلب مقاسك${p.type === 'sun' ? ' للشمسية' : ''} (${range(p.min, p.max)} مم).`,
    en: (p) => `${mm(p.fw, 1)} mm wide: right in the middle of your ${p.type === 'sun' ? 'sunglasses ' : ''}${range(p.min, p.max)} mm range.`,
  },
  sizeIn: {
    ar: (p) => `عرضها ${mm(p.fw, 1)} مم، داخل مقاسك${p.type === 'sun' ? ' للشمسية' : ''} (${range(p.min, p.max)} مم).`,
    en: (p) => `${mm(p.fw, 1)} mm, inside your ${p.type === 'sun' ? 'sunglasses ' : ''}${range(p.min, p.max)} mm range.`,
  },
  // p.pd is the engine value (0.1 mm, for audits); the text prints p.pdShown — camera PD to 1 mm, a prescription PD to
  // 0.5 mm (05 §4 E-09, RT-46: never a resolution finer than the uncertainty). Falls back to 1 mm when pdShown is absent.
  pd: {
    ar: (p) => `مراكز العدسات ${mm(p.pdf)} مم وعيونك ${pdText(p)} مم — عيونك بالنص.`,
    en: (p) => `Lens centres at ${mm(p.pdf)} mm, your PD ${pdText(p)} mm. Your eyes sit right in the middle.`,
  },
  pdOk: { // NEW: inside the plateau but 2–4 mm per eye nasal
    ar: (p) => `مراكز العدسات ${mm(p.pdf)} مم وعيونك ${pdText(p)} مم — ضمن المدى المريح للعين.`,
    en: (p) => `Lens centres at ${mm(p.pdf)} mm for your ${pdText(p)} mm PD, within the comfortable centring range.`,
  },
  bridge: {
    ar: (p) => `جسرها ${mm(p.b)} مم قريب من عرض أنفك (${mm(p.nose)} مم) — تثبت بدون ضغط.`,
    en: (p) => `Its ${mm(p.b)} mm bridge is close to your ${mm(p.nose)} mm nose width, so it sits comfortably without pressing.`,
  },
  bridgePads: { // NEW
    ar: (p) => `وسادات أنف قابلة للتعديل — تنضبط على أنفك (${mm(p.nose)} مم) عند التسليم.`,
    en: (p) => `Adjustable nose pads, set to your ${mm(p.nose)} mm nose at fitting.`,
  },
  lowBridgeFit: { // NEW
    ar: () => 'مصمّمة للجسر المنخفض — تثبت على أنفك بدون ما تنزل.',
    en: () => 'Low-bridge fit: made to sit up on a lower nose bridge without slipping.',
  },
  // p.gap = the UNCLAMPED rounded gap (05 E-09, RT-41): a number only when the rim really sits ≥ 2 mm under the brows,
  // never "0 mm"; a rim at or over the brow line just "follows" it.
  brow: {
    ar: (p) => (fin(p.gap) && p.gap >= 2 ? `حافتها العلوية تحت حواجبك بحوالي ${mm(p.gap)} مم — تمشي مع خط حواجبك.` : 'حافتها العلوية تمشي مع خط حواجبك.'),
    en: (p) => (fin(p.gap) && p.gap >= 2 ? `Its top rim sits about ${mm(p.gap)} mm under your brows and follows their line.` : 'The top rim follows your brow line.'),
  },
  depth: { // NEW
    ar: (p) => `عدساتها العميقة (${mm(p.B)} مم) توزّع طول وجهك بأناقة.`,
    en: (p) => `Its deep ${mm(p.B)} mm lenses carry the length of your face gracefully.`,
  },
  shape: {
    ar: (p) => `${p.beard ? 'مع لحيتك يبان خط فكّك قوي — ' : ''}${MECH[p.mech]?.ar(p) ?? ''}`,
    en: (p) => `${p.beard ? 'With your beard your jawline reads strong; ' : ''}${MECH[p.mech]?.en(p) ?? ''}`,
  },
  closeSetBridge: { // NEW (grade C)
    ar: () => 'جسرها الخفيف يفتح المسافة بين عيونك.',
    en: () => 'Its light bridge opens up the space between your eyes.',
  },
  wideSetBridge: { // NEW (grade C)
    ar: () => 'جسرها الواضح يوازن المسافة بين عيونك.',
    en: () => 'Its defined bridge balances the space between your eyes.',
  },
  coveringComfort: { // NEW
    ar: () => 'مفصلات مرنة وأذرع نحيفة — مريحة مع الطرحة.',
    en: () => 'Spring hinges and slim temples: comfortable with a head covering.',
  },
  rxThin: { // NEW
    ar: (p) => `عدستها ${mm(p.A)} مم — مقاس صغير يخلّي عدساتك (${p.F}) أخف وأنحف.`,
    en: (p) => `Its ${mm(p.A)} mm lens keeps your ${p.F} lenses lighter and thinner.`,
  },
  progressiveHeight: { // NEW
    ar: (p) => `عمق العدسة ${mm(p.B)} مم يعطي ارتفاع تركيب ${mm(p.fh)} مم — يكفي للعدسات المتعددة البؤر (progressive).`,
    en: (p) => `Its ${mm(p.B)} mm lens depth gives ${mm(p.fh)} mm fitting height, enough for progressive lenses.`,
  },
  colour: { // NEW (only when undertone/jewellery confidence > 0)
    ar: (p) => `لون ${p.colour.ar} يمشي مع الدرجة ${UNDERTONE[p.undertone]?.ar ?? ''} لبشرتك.`,
    en: (p) => `${p.colour.en} suits your ${UNDERTONE[p.undertone]?.en ?? ''} undertone.`,
  },
};

const UNDERTONE = { warm: { ar: 'الدافية', en: 'warm' }, cool: { ar: 'الباردة', en: 'cool' }, neutral: { ar: 'المحايدة', en: 'neutral' } };

/** Shape mechanisms: frame-specific, never generic persona copy (a cat-eye is not "angular"). */
const MECH = {
  balanced: {
    ar: () => 'ملامحك متوازنة، فاخترنا عرض على قدّ وجهك وخلّينا الشكل يلعب.',
    en: () => 'Your proportions are balanced, so we matched your width and let the shape play.',
  },
  angular: {
    ar: () => 'خطوطها المستقيمة وزواياها تعطي نعومة ملامحك تحديد.',
    en: () => 'Its straight lines and corners add definition to your soft contours.',
  },
  upswept: {
    ar: () => 'أطرافها المرفوعة تشدّ النظر لفوق وللخارج.',
    en: () => 'Its lifted outer corners draw the eye up and out.',
  },
  curved: {
    ar: () => 'انحناءاتها تلطّف زوايا فكّك القوية.',
    en: () => 'Its curves soften the strong angles of your jaw.',
  },
  topWeighted: {
    ar: () => 'حضورها في الأعلى يوازن قوة الجزء السفلي من وجهك.',
    en: () => 'Its stronger top line balances the lower half of your face.',
  },
  browLift: {
    ar: () => 'حافتها العلوية الواضحة توسّع خط الحواجب وتبرز وجناتك.',
    en: () => 'Its defined top rim widens the brow line and frames your cheekbones.',
  },
  softContrast: {
    ar: () => 'انحناءاتها الناعمة توازن بروز وجناتك.',
    en: () => 'Its soft curves balance your high cheekbones.',
  },
  bottomLight: {
    ar: () => 'خفيفة من فوق وأعرض شوي من تحت — توازن أعلى وجهك مع ذقنك.',
    en: () => 'Light on top and fuller below, it balances the top of your face with your chin.',
  },
  deep: {
    ar: (p) => `عدساتها العميقة (${mm(p.B)} مم) توزّع طول وجهك بأناقة.`,
    en: (p) => `Its deep ${mm(p.B)} mm lenses carry the length of your face gracefully.`,
  },
  horizontal: {
    ar: () => 'خطها العرضي الواضح يكسر طول الوجه.',
    en: () => 'Its strong horizontal line breaks up the length of your face.',
  },
};
export const SHAPE_MECHANISMS = Object.freeze(Object.keys(MECH));

/**
 * The promise the results page makes for a single-label face shape (app/i18n.js persona.*.line / .reason), as a
 * predicate on the frame The Match actually is (05 E-14, BEP-04; moved here from the blind-panel harness). `f` carries
 * { family, A, B, topWeight } (engine/catalog.js fitAttributes). Oval makes no family promise ("balanced").
 */
export const PERSONA_PROMISE = Object.freeze({
  round: (f) => ['rectangle', 'square', 'wayfarer', 'geometric', 'browline'].includes(f.family),
  square: (f) => ['round', 'oval', 'panto', 'aviator'].includes(f.family),
  oblong: (f) => (fin(f.A) && fin(f.B) && f.A > 0 && f.B / f.A >= 0.8) || ['aviator', 'butterfly'].includes(f.family),
  heart: (f) => (fin(f.topWeight) ? f.topWeight : 0) <= 0.1,
  diamond: (f) => ['oval', 'cateye', 'browline'].includes(f.family),
  triangle: (f) => ['browline', 'cateye'].includes(f.family) || (fin(f.topWeight) ? f.topWeight : 0) >= 0.5,
});

// ------------------------------------------------------------------ caveats (honest limits on a pick)
const CAVEATS = {
  sizeNear: { // NEW
    ar: (p) => `عرضها ${mm(p.fw, 1)} مم — ${p.dir === 'wider' ? 'أعرض' : 'أضيق'} من نطاقك المثالي${p.type === 'sun' ? ' للشمسية' : ''} (${range(p.min, p.max)} مم) بـ${mm(p.d)} مم، ولسّا ضمن الحد المقبول.`,
    en: (p) => `${mm(p.fw, 1)} mm: ${mm(p.d)} mm ${p.dir === 'wider' ? 'wider' : 'narrower'} than your ideal ${p.type === 'sun' ? 'sunglasses ' : ''}${range(p.min, p.max)} mm range, still within tolerance.`,
  },
  sizeUncertain: { // NEW
    ar: (p) => `دقة المقاس ±${mm(p.sd, 1)} مم — لدقة أعلى اكتب مقاس نظارتك الحالية.`,
    en: (p) => `Size accuracy is ±${mm(p.sd, 1)} mm. Enter the size printed on your current glasses for a sharper fit.`,
  },
  cameraPdNotForOrder: { // NEW (01b D5)
    ar: (p) => `للعدسات الطبية نحتاج قياس PD من الفاحص — قياس الكاميرا تقديري (±${half(p.sd)} مم).`,
    en: (p) => `For prescription lenses, use the PD from your optometrist; the camera value is an estimate (±${half(p.sd)} mm).`,
  },
  adjustAtFitting: { // NEW (01b D6.5)
    ar: (p) => (fin(p.dh) ? `فيه فرق بسيط في ارتفاع العينين (${half(p.dh)} مم) — تنضبط النظارة عند التسليم.` : 'فيه فرق بسيط بين الجهتين — تنضبط النظارة عند التسليم.'),
    en: (p) => (fin(p.dh) ? `Your pupils differ in height by ${half(p.dh)} mm; the frame is adjusted at fitting.` : 'There is a small left–right difference; the frame is adjusted at fitting.'),
  },
  lowBridgeFixed: { // NEW (01b D8)
    ar: () => 'جسرها ثابت وأنفك جسره منخفض — ممكن تنزل شوي؛ الوسادات القابلة للتعديل أثبت.',
    en: () => 'Fixed bridge on a lower nose bridge: it may slip a little. Adjustable pads hold better.',
  },
  rxEdge: { // NEW
    ar: (p) => `مع قوة ${p.F} ومقاس عدسة ${mm(p.A)} مم ممكن تكون الحواف أسمك.`,
    en: (p) => `With ${p.F} lenses and a ${mm(p.A)} mm lens, the edges may be thicker.`,
  },
  templeTight: { // NEW
    ar: (p) => `عرضها قريب من حد عرض رأسك عند الأذن (${mm(p.d)} مم أضيق) — ممكن تضغط شوي.`,
    en: (p) => `It is ${mm(p.d)} mm narrower than your head width at the hinges, so it may press slightly.`,
  },
  referenceOnly: { // NEW
    ar: () => 'المقاس مبني على مقاس نظارتك الحالية.',
    en: () => 'The size is based on the marking of your current glasses.',
  },
  cheekMayTouch: { // NEW (05 §3 A1): the cheek height is NOT measured; a population default only raises this caution
    ar: () => 'عدستها عميقة — مع الابتسامة ممكن تلمس وجناتك، جرّبها وأنت تبتسم.',
    en: () => 'A deep lens: it may touch your cheeks when you smile, so try it on with a smile.',
  },
};

// ------------------------------------------------------------------ not recommended (03 s7.nr.*)
// p.sizeLabel (05 E-09, RT-44): the size the reason is about (the model's size closest to your width), when known.
const sz = (p, ar) => (p.sizeLabel ? (ar ? `مقاس ${p.sizeLabel}: ` : `Size ${p.sizeLabel}: `) : '');
const szEn = (p, s) => (p.sizeLabel ? `Size ${p.sizeLabel}: ${s}` : s.charAt(0).toUpperCase() + s.slice(1));
const NOT_REC = {
  wide: { ar: (p) => `${sz(p, 1)}أعرض من مقاسك بـ${mm(p.d)} مم`, en: (p) => `${sz(p)}${mm(p.d)} mm wider than your range` },
  narrow: { ar: (p) => `${sz(p, 1)}أضيق من مقاسك بـ${mm(p.d)} مم`, en: (p) => `${sz(p)}${mm(p.d)} mm narrower than your range` },
  echo: { ar: () => 'شكلها يشبه ملامحك بدل ما يوازنها', en: () => 'Mirrors your features instead of balancing them' },
  bridge: { ar: (p) => `${sz(p, 1)}جسرها ما يناسب عرض أنفك`, en: (p) => szEn(p, "its bridge doesn't suit your nose width") },
  pd: { ar: (p) => `${sz(p, 1)}مراكز عدساتها بعيدة عن مكان عيونك`, en: (p) => szEn(p, "its lens centres don't line up with your eyes") },
  temple: { ar: (p) => `${sz(p, 1)}عرضها ما يناسب عرض رأسك عند الأذن`, en: (p) => szEn(p, "its width doesn't suit your head width at the hinges") },
  rx: { ar: (p) => `${sz(p, 1)}ما تناسب قوة عدساتك الطبية`, en: (p) => szEn(p, 'not suited to your prescription') },
  rxAll: { ar: () => 'ولا مقاس منها يناسب قوة عدساتك الطبية', en: () => 'None of its sizes suit your prescription' },   // NEW
  progressive: { ar: (p) => `عدستها ${mm(p.B)} مم — أقل من العمق اللازم للعدسات المتعددة البؤر`, en: (p) => `Its ${mm(p.B)} mm lens is too shallow for progressive lenses` },
};

// ------------------------------------------------------------------ notices (whole recommendation)
const NOTICES = {
  'limited-sizes': { ar: () => 'المقاسات المتوفرة حاليًا في مجموعتنا محدودة لمقاسك.', en: () => 'Limited sizes in the current collection for your measurements.' },
  'limited-matches': { ar: () => 'لقينا أقل من ثلاث نظارات تستاهل تكون ضمن ثلاثيّتك.', en: () => 'Fewer than three frames are strong enough to make your Triple O.' },
  // cause-specific "limited" notices (05 E-09, BEP-10): name what narrows the choice, never blame the frames vaguely
  'limited-pd': { ar: () => 'المسافة بين عيونك تضيّق الاختيار — قليل من إطاراتنا يوسّط العدسات على عيونك.', en: () => 'The distance between your pupils narrows the choice: only a few of our frames centre the lenses on your eyes.' },   // NEW
  'limited-bridge': { ar: () => 'جسر أنفك المنخفض يضيّق الاختيار — قليل من إطاراتنا يثبت عليه زين.', en: () => 'Your lower nose bridge narrows the choice: only a few of our frames sit well on it.' },   // NEW
  // p.closest = number of closest options actually shown; the "closest" sentence only when there are some (RT-24, RT-26)
  'no-fit': { ar: (p) => (p.closest === 0 ? 'ما عندنا حاليًا إطار يناسب مقاساتك.' : 'ما عندنا حاليًا إطار داخل مقاسك بالضبط — هذي أقرب الخيارات.'),
              en: (p) => (p.closest === 0 ? 'Nothing in the collection fits your measurements yet.' : 'Nothing in stock sits exactly in your range yet. These are the closest.') },
  // no-fit causes (05 E-09, RT-35): a filter, the shape guard or the prescription is never presented as a size problem
  'no-match-filter': { // NEW · p.filter 'type' | 'audience' | 'excluded'
    ar: (p) => (p.filter === 'type' ? 'ما عندنا حاليًا نظارات من هالنوع — جرّب «الكل».' : p.filter === 'audience' ? 'ما عندنا حاليًا نظارات لهالاختيار — جرّب «للكل».' : 'كل الإطارات مستبعدة باختياراتك.'),
    en: (p) => (p.filter === 'type' ? 'There are no frames of this type in the collection right now. Try «all».' : p.filter === 'audience' ? 'There are no frames for this choice in the collection right now. Try «for everyone».' : 'Every frame was excluded by your choices.'),
  },
  'no-catalogue': { ar: () => 'مجموعتنا مو متاحة حاليًا — جرّب بعد شوي.', en: () => 'The collection is not available right now. Please try again shortly.' },   // NEW (E-08)
  'shape-only': { ar: () => 'عندنا إطارات بمقاسك، بس أشكالها ما تناسب ملامح وجهك — فما رشّحناها لك.', en: () => 'We have frames in your size, but their shapes do not suit your face, so we are not recommending them.' },   // NEW
  // p.rx false: no prescription — then the binding gates were the lens-centre (PD) gates
  'rx-limits': { ar: (p) => (p.rx === false ? 'ما عندنا حاليًا إطار يوسّط العدسات على عيونك.' : 'ما عندنا حاليًا إطار يناسب قوة عدساتك الطبية.'),
                 en: (p) => (p.rx === false ? 'No frame in the collection centres its lenses on your eyes yet.' : 'No frame in the collection suits your prescription yet.') },   // NEW
  'no-stock': { ar: () => 'الإطارات اللي تناسبك نفدت حاليًا.', en: () => 'The frames that fit you are sold out right now.' },   // NEW (E-10)
  'sold-out-matches': { ar: () => 'وحدة من أنسب النظارات لك نفدت — عرضنا لك اللي بعدها.', en: () => 'One of your best matches is sold out, so we are showing the next best.' },   // NEW (E-10)
  'reference-conflict': { ar: () => 'مقاس نظارتك الحالية ما يتفق مع القياس — اعتمدنا القياس. تأكّد من الأرقام المكتوبة على الذراع.', en: () => 'The marking of your glasses and the scan disagree, so we used the scan. Please check the numbers printed on the arm.' },   // NEW (E-11)
  'confirm-lenses': { ar: () => 'مقاسك طلع أصغر من المعتاد — لابس عدسات ملوّنة أو عدسات دائرية؟ أكّد لنا.', en: () => 'Your size came out smaller than usual. Are you wearing coloured or circle contact lenses? Please confirm.' },   // NEW (E-06)
  // p.widestMm / p.narrowestMm (05 E-09, MEAS-11): the catalogue edge the customer is beyond
  'size-edge': {
    ar: (p) => `أقرب إطار عندنا يبعد ${mm(p.d)} مم عن مقاسك المثالي${fin(p.widestMm) ? ` (أعرض إطار عندنا ${mm(p.widestMm, 1)} مم)` : fin(p.narrowestMm) ? ` (أضيق إطار عندنا ${mm(p.narrowestMm, 1)} مم)` : ''}.`,
    en: (p) => `Our closest frame is ${mm(p.d)} mm from your ideal width${fin(p.widestMm) ? ` (our widest frame is ${mm(p.widestMm, 1)} mm)` : fin(p.narrowestMm) ? ` (our narrowest frame is ${mm(p.narrowestMm, 1)} mm)` : ''}.`,
  },
  'needs-scale': { ar: () => 'العدسات الملوّنة تغيّر حجم القزحية، فما نقدر نقيس المقاس بالمليمتر. اكتب مقاس نظارتك الحالية (المكتوب على ذراعها).', en: () => 'Coloured lenses change how big the iris looks, so we can’t size you in millimetres. Enter the size printed on the arm of your current glasses.' },   // no card flow in v1 (01b D2)
  'no-width': { ar: () => 'ما قدرنا نقيس عرض الوجه — أعد القياس أو اكتب مقاس نظارتك الحالية.', en: () => 'We couldn’t measure your width. Rescan, or enter the size printed on your current glasses.' },
  'remove-glasses': { ar: () => 'شيل نظارتك الحالية وأعد القياس — العدسات تغيّر المقاسات.', en: () => 'Take off your current glasses and rescan; their lenses change the measurements.' },
  'move-back': { ar: () => 'ابعد الجوال شوي وأعد القياس.', en: () => 'Hold the phone a little further away and rescan.' },
  'move-closer': { ar: () => 'قرّب الجوال شوي وأعد القياس.', en: () => 'Bring the phone a little closer and rescan.' },
  rescan: { ar: () => 'القراءة غير منطقية — أعد القياس بإضاءة أفضل.', en: () => 'That reading looks implausible. Rescan in better light.' },
  // cause-specific rescan notices (05 E-09, RT-11): blocker code 'rescan-' + metrics.rescan.hint
  'rescan-look-straight': { ar: () => 'خلّ راسك مستقيم وعيونك على الشاشة، وأعد القياس.', en: () => 'Look straight at the screen without turning your head, then rescan.' },
  'rescan-neutral-face': { ar: () => 'ريّح ملامحك: فمك مسكّر وبدون ابتسامة، وأعد القياس.', en: () => 'Relax your face, mouth closed and no smile, then rescan.' },
  'rescan-open-eyes': { ar: () => 'خلّ عيونك مفتوحة طول القياس، وأعد القياس.', en: () => 'Keep your eyes open during the scan, then rescan.' },
  'rescan-hold-still': { ar: () => 'ثبّت الجوال وراسك لحظات، وأعد القياس.', en: () => 'Hold the phone and your head still for a moment, then rescan.' },
  'rescan-more-light': { ar: () => 'الإضاءة خفيفة — قرّب من مصدر نور وأعد القياس.', en: () => 'It is too dark. Move closer to a light and rescan.' },
  'rescan-light-behind-you': { ar: () => 'النور وراك — واجه مصدر النور وأعد القياس.', en: () => 'The light is behind you. Face the light and rescan.' },
  'rescan-too-bright': { ar: () => 'النور قوي على وجهك — ابعد عن الضوء المباشر وأعد القياس.', en: () => 'The light on your face is too bright. Step out of direct light and rescan.' },
  'rescan-look-at-screen': { ar: () => 'طالع وسط الشاشة وعيونك مفتوحة زين، وأعد القياس.', en: () => 'Look at the middle of the screen with your eyes wide open, then rescan.' },
  'rescan-center': { ar: () => 'خلّ وجهك في وسط الإطار، وأعد القياس.', en: () => 'Centre your face in the frame, then rescan.' },
  'rescan-tilt-level': { ar: () => 'عدّل ميلان راسك، وأعد القياس.', en: () => 'Keep your head level, then rescan.' },
  'rescan-chin-up': { ar: () => 'ارفع ذقنك شوي، وأعد القياس.', en: () => 'Raise your chin a little, then rescan.' },
  'rescan-chin-down': { ar: () => 'نزّل ذقنك شوي، وأعد القياس.', en: () => 'Lower your chin a little, then rescan.' },
  'rescan-no-face': { ar: () => 'ضاع وجهك من الكاميرا — خلّه داخل الإطار وأعد القياس.', en: () => 'We lost your face. Keep it inside the frame and rescan.' },
  'kids-sizing': { ar: () => 'مقاساتك أقرب لمقاسات الصغار — ننصح بقياس عند المحل.', en: () => 'Your measurements are in the kids’ range; we recommend an in-store fitting.' },
  'measured-pd-needed': { ar: () => 'لطلب عدسات طبية نحتاج قياس PD من الفاحص.', en: () => 'To order prescription lenses we need a PD measured by your optometrist.' },
  'rx-invalid': { ar: () => 'بيانات الوصفة غير مكتملة.', en: () => 'The prescription details are incomplete.' },
  'reference-only': { ar: () => 'المقاس مبني على مقاس نظارتك الحالية.', en: () => 'Your size is based on the marking of your current glasses.' },
  'shape-unknown': { ar: () => 'شكل وجهك ما بان كفاية، فركّزنا على المقاس', en: () => "Your face shape wasn't clear enough, so we focused on size" },   // 03a s5.noShape
  'shape-covered': { ar: () => 'ركّزنا على المقاس وعيونك وحواجبك.', en: () => 'We focused on your size, eyes and brows.' },   // 01 §1.6 niqab / covered contour
};
/** Notice code for a blocking rescan hint (metrics.rescan.hint → 'rescan-<hint>'), or the generic 'rescan'. */
export function rescanNoticeCode(hint) { return hint && NOTICES[`rescan-${hint}`] ? `rescan-${hint}` : 'rescan'; }

function pick(table, code, params, kind) {
  const t = table[code];
  if (!t) throw new Error(`explain: unknown ${kind} code '${code}'`);
  return { ar: t.ar(params ?? {}), en: t.en(params ?? {}) };
}
export function reasonText(code, params) { return pick(REASONS, code, params, 'reason'); }
export function caveatText(code, params) { return pick(CAVEATS, code, params, 'caveat'); }
export function notRecommendedText(code, params) { return pick(NOT_REC, code, params, 'not-recommended'); }
export function noticeText(code, params) { return pick(NOTICES, code, params, 'notice'); }
export const REASON_CODES = Object.freeze(Object.keys(REASONS));
export const CAVEAT_CODES = Object.freeze(Object.keys(CAVEATS));
export const NOT_RECOMMENDED_CODES = Object.freeze(Object.keys(NOT_REC));
export const NOTICE_CODES = Object.freeze(Object.keys(NOTICES));

// ------------------------------------------------------------------ face description (S5)
const FEATURE_TEXT = {
  'length-below-average': { ar: (v) => `وجهك أقصر من المتوسط نسبةً لعرضه (الطول ÷ العرض ${v}).`, en: (v) => `Your face is shorter than average for its width (length ÷ width ${v}).` },
  'length-above-average': { ar: (v) => `وجهك أطول من المتوسط نسبةً لعرضه (الطول ÷ العرض ${v}).`, en: (v) => `Your face is longer than average for its width (length ÷ width ${v}).` },
  'forehead-wide': { ar: (v) => `جبهتك أعرض من المتوسط نسبةً لعرض وجهك (${v}).`, en: (v) => `Your forehead is wider than average relative to your face (${v}).` },
  'forehead-narrow': { ar: (v) => `جبهتك أضيق من المتوسط نسبةً لعرض وجهك (${v}).`, en: (v) => `Your forehead is narrower than average relative to your face (${v}).` },
  'jaw-wide': { ar: (v) => `فكّك عريض نسبةً لعرض وجهك (${v}).`, en: (v) => `Your jaw is broad relative to your face (${v}).` },
  'jaw-tapered': { ar: (v) => `فكّك يضيق بنعومة نحو الذقن (${v}).`, en: (v) => `Your jaw tapers gently toward the chin (${v}).` },
  'jaw-angular': { ar: () => 'زاوية فكّك واضحة.', en: () => 'Your jaw has a defined corner.' },
  'jaw-soft': { ar: () => 'خط فكّك ناعم ومنحني.', en: () => 'Your jawline is soft and curved.' },
  'chin-broad': { ar: () => 'ذقنك عريض.', en: () => 'Your chin is broad.' },
  'chin-pointed': { ar: () => 'ذقنك رشيق ومدبّب.', en: () => 'Your chin is fine and pointed.' },
  balanced: { ar: () => 'نسب وجهك قريبة من المتوسط.', en: () => 'Your proportions sit close to average.' },
  'beard-jawline': { ar: () => 'لحيتك تعطي خط الفك حضور — أخذناها بالحسبان.', en: () => 'Your beard gives your jawline presence; we took it into account.' },
  'customer-choice': { ar: () => 'الشكل من اختيارك، والمقاسات من القياس.', en: () => 'Shape from your choice, sizes from the scan.' },
};

/** Face description for S5 (persona + blend + measured features). Never describes a missing feature. */
export function describeShape(shape) {
  if (!shape || shape.unknown) {
    const covered = shape?.unknownReason === 'niqab' || shape?.unknownReason === 'fabric';
    return { unknown: true, title: null, blend: null, features: [noticeText(covered ? 'shape-covered' : 'shape-unknown')] };
  }
  const prim = shape.label?.primary;
  const sec = shape.label?.secondary;
  const title = prim === 'strong-jaw' ? { ar: STRONG_JAW.ar, en: STRONG_JAW.en }
    : (() => { const p = PERSONAS[shape.persona?.id]; return p ? { ar: p.ar, en: p.en } : null; })();
  const blend = shape.label?.kind === 'blend' && sec
    ? { ar: `أقرب لـ${shapeWord(prim, 'ar')}، وفيك شي من ${shapeWord(sec, 'ar')}`, en: `Mostly ${shapeWord(prim, 'en')}, with a touch of ${shapeWord(sec, 'en')}` }
    : null;
  const features = (shape.reasons ?? []).map((r) => {
    const t = FEATURE_TEXT[r.code];
    if (!t) return null;
    const v = fin(r.value) ? (Math.round(r.value * 100) / 100).toFixed(2) : '';
    return { code: r.code, ar: t.ar(v), en: t.en(v) };
  }).filter(Boolean);
  return { unknown: false, title, blend, features };
}

/** Size summary for S5 (03 s5.size.*): range, tolerance, class label. */
export function sizeSummaryText(size) {
  if (!size?.available) return null;
  const r = size.rangeMm;
  return {
    ar: `مقاسك ${range(r.min, r.max)} مم${size.classes?.label ? ` · ${size.classes.label}` : ''} (±${mm(size.sigmaMm, 1)} مم)`,
    en: `Your size ${range(r.min, r.max)} mm${size.classes?.label ? ` · ${size.classes.label}` : ''} (±${mm(size.sigmaMm, 1)} mm)`,
  };
}

export { signed as formatSigned };
