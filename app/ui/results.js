/**
 * app/ui/results.js — S5 · «اختر النظارة», the classic selection grid (app/ui/classic.js). The kit below is unchanged.
 * (Before the classic look this screen was the dark «وجهك» reveal: docs/03 S5, 03a §4.5, docs/05 X-02/X-06/X-09/X-12.)
 * Owns state: results (base). Renders ONLY what engine/index.js analyze() returned (store.analysis):
 *   persona + blend (shape.persona / analysis.face) · size (recommendation.size: class label, σ, confirmSize) · PD
 *   (recommendation.pd.displayMm) · bridge (analysis.profile.W_nb) · notices / prompts · calibration (metrics.samples).
 * The override («مو مقتنع؟ اختر شكلك بنفسك»), the glasses-arm numbers and every one-tap answer re-run the ENGINE through
 * ctx.services.analyze — the UI never ranks or sizes anything.
 *
 * Size honesty (X-02): the headline is the engine's size CLASS («L–XL · غالبًا L») with its tolerance («تقريبي ±8 مم»);
 * the 4-mm width window moves into «كل المقاسات». When the camera size is approximate (confidence 'low') the glasses-arm
 * numbers are the first action, above «وريني ثلاثيّتي».
 *
 * Also exports the small "results kit" the other result screens (tryon / detail / bag / share) share. Every helper
 * is a pure lookup over engine / catalogue output (no DOM at module level, so tests can import it under Node).
 */
import * as ENGINE_CATALOG from '../../engine/catalog.js';
import * as ENGINE_RECOMMEND from '../../engine/recommend.js';

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Kit (pure helpers, shared by S5–S9)
// ═════════════════════════════════════════════════════════════════════════════════════════════
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const SHAPE_OF_PERSONA = Object.freeze({ pearl: 'oval', moon: 'round', tuwaiq: 'square', palm: 'oblong', sail: 'heart', falcon: 'diamond', dune: 'triangle' });

let STYLES = null;
/** Inject styles/screens-results.css once (index.html links it; docs/04 §9). Resolves when loaded (≤ 1.5 s). */
export function ensureStyles() {
  if (typeof document === 'undefined') return Promise.resolve();
  if (STYLES) return STYLES;
  const id = 'ooo-screens-results';
  let link = document.getElementById(id);
  STYLES = new Promise((resolve) => {
    if (link && link.sheet) { resolve(); return; }
    if (!link) {
      link = document.createElement('link');
      link.id = id; link.rel = 'stylesheet';
      link.href = new URL('../../styles/screens-results.css', import.meta.url).href;
      document.head.append(link);
    }
    const t = setTimeout(resolve, 1500);
    link.addEventListener('load', () => { clearTimeout(t); resolve(); }, { once: true });
    link.addEventListener('error', () => { clearTimeout(t); resolve(); }, { once: true });
  });
  return STYLES;
}

/** The persona to show: the ENGINE's label override first (01b D6.4 beard → never "triangle"), else persona.<id>. */
export function personaTitle(analysis, lang, t) {
  const shape = analysis?.shape;
  if (!shape || shape.unknown) return null;
  const id = shape.persona?.id || null;
  const other = lang === 'ar' ? 'en' : 'ar';
  const eng = analysis.face?.title;
  if (eng && eng[lang]) return { id, text: eng[lang], alt: eng[other] || null, overridden: !!shape.persona?.overridden };
  if (!id || !t) return null;
  return { id, text: t(`persona.${id}`, null, { lang }), alt: t(`persona.${id}`, null, { lang: other }), overridden: !!shape.persona?.overridden };
}

/** The frames the tray shows: the engine's picks; in the no-fit case the engine's closest (outside your size). */
export function trayPicks(rec) {
  if (!rec) return [];
  if (rec.picks?.length) return rec.picks.map((p) => ({ ...p, kind: 'pick' }));
  return (rec.closest || []).slice(0, 3).map((c, i) => ({ ...c, slot: i + 1, kind: 'closest', fit: null, reasons: [], caveats: [] }));
}

export function colourwayOf(frame, id) {
  const list = frame?.colorways || [];
  return list.find((c) => c.id === id) || list[0] || null;
}
/** The Salla product id comes ONLY from the catalogue mapping (docs/04 §4 bridge). */
export function productIdOf(frame, cw) { return cw?.salla?.productId ?? frame?.salla?.productId ?? null; }

/**
 * The scored entry for a frame: a pick / alternative the engine already returned, else the engine's scoreFrame
 * (the try-on "fit badge" contract, 02 §8.2). Never a UI estimate.
 */
export function scoredFor(analysis, frameId, colorwayId, engine, prefs = {}) {
  const rec = analysis?.recommendation;
  if (!rec || !frameId) return null;
  const hit = (list) => (list || []).find((p) => p.frameId === frameId && (!colorwayId || p.colorwayId === colorwayId))
    || (list || []).find((p) => p.frameId === frameId);
  const own = hit(rec.picks) || hit(rec.alternatives);
  if (own && (!colorwayId || own.colorwayId === colorwayId)) return own;
  const frame = engine?.catalog?.frameById?.(frameId);
  const score = engine?.recommend?.scoreFrame || engine?.index?.scoreFrame;
  if (!frame || !score) return own || null;
  const cw = colourwayOf(frame, colorwayId || own?.colorwayId);
  try { return score(null, analysis.shape, frame, cw, prefs, { profile: analysis.profile }); } catch { return own || null; }
}

/**
 * The size range a scored frame is judged against. The engine judges each frame against the plateau of ITS type
 * (optical / sun, 01b D7) but reports size.rangeMm only for the displayed type. Order: the frame's own fit.rangeMm
 * (if the engine adds it) → size.rangeMm when the types agree → the engine's plateau around fit.targetMm, rounded
 * exactly as engine/recommend.js does for its sizeNear caveat.
 */
export function rangeFor(scored, size, fitRules) {
  if (scored?.fit?.rangeMm && isNum(scored.fit.rangeMm.min)) return scored.fit.rangeMm;
  if (!size?.available) return null;
  const type = scored?.type || size.type;
  if (!scored || type === size.type || !isNum(scored.fit?.targetMm)) return size.rangeMm;
  const pl = fitRules?.width?.plateau?.[type];
  if (!pl) return size.rangeMm;
  return { min: Math.round(scored.fit.targetMm + pl[0]), max: Math.round(scored.fit.targetMm + pl[1]) };
}
/**
 * Out of the ideal range, as the ENGINE decided it (docs/05 X-12): a passing frame whose engine verdict is fits / likely /
 * near is never "wider / narrower"; direction and delta come from the engine's sizeNear caveat params; d is null when the
 * engine gave none (never print "0 mm").
 */
export function outOfRange(scored) {
  if (!scored) return null;
  const v = scored.fit?.verdict;
  if (v === 'fits' || v === 'likely' || v === 'near') return null;
  const c = (scored.caveats || []).find((x) => x.code === 'sizeNear');
  if (!c) return null;
  const d = isNum(c.params?.d) && c.params.d >= 1 ? c.params.d : null;
  return { dir: c.params?.dir === 'narrower' ? 'narrower' : 'wider', d };
}
/**
 * Defensive guard: a size reason whose own numbers contradict it (frame width outside the quoted range) is an engine
 * inconsistency, never shown.
 */
export function saneReasons(list) {
  return (list || []).filter((r) => {
    if (r?.code !== 'sizeIn' && r?.code !== 'sizeExact') return true;
    const p = r.params || {};
    return !(isNum(p.fw) && isNum(p.min) && isNum(p.max) && (p.fw < p.min - 0.5 || p.fw > p.max + 0.5));
  });
}
/**
 * Sold out? The ENGINE's rule (engine/catalog.js isSoldOut: soldOut / available:false / stock ≤ 0, at frame or colourway
 * level; docs/05 X-12), re-exported with the demo test hook (demoIds: ?soldout=). cw: a colourway object or id, or null
 * for the frame as a whole.
 */
export function isSoldOut(frame, cw, demoIds = []) {
  if (!frame) return false;
  if (demoIds.includes(frame.id) || demoIds.includes(frame.modelId)) return true;
  const cwId = cw && typeof cw === 'object' ? cw.id : cw ?? null;
  if (typeof ENGINE_CATALOG.isSoldOut === 'function') return cwId != null ? ENGINE_CATALOG.isSoldOut(frame, cwId) : ENGINE_CATALOG.isSoldOut(frame);
  const out = (o) => !!o && (o.soldOut === true || o.available === false || (isNum(o.stock) && o.stock <= 0));
  const cwo = cwId != null ? (frame.colorways || []).find((c) => c.id === cwId) : null;
  return out(frame) || out(cwo);
}
/**
 * The next passing colourway of the SAME frame that is in stock (docs/05 X-13: a sold-out colourway offers the same frame
 * first). soldOut(frameId, colorwayId) → boolean.
 */
export function colourTwin(rec, frameId, colorwayId, soldOut = () => false) {
  const src = rec?.picks?.find((p) => p.frameId === frameId) || rec?.alternatives?.find((p) => p.frameId === frameId);
  return (src?.colorwaysPassing || []).find((c) => c !== colorwayId && !soldOut(frameId, c)) || null;
}
/**
 * Closest twin of a sold-out frame (docs/05 X-13), same signature as before. Delegates to the ENGINE's twinOf / twinFor
 * (engine/recommend.js E-16: 1. the same frame's next passing colourway that is in stock · 2. same type and family ·
 * 3. same type · 4. highest rank) with the caller's soldOut(frameId, colorwayId?) predicate. Rule 1 is read colour first:
 * the same frame comes back when its current colourway is out (or the frame is not out at all) and another passing
 * colourway is in stock. With no predicate the asked frame itself is the one sold out (the classic call).
 * A frame whose every colourway is sold out counts as sold out in the search. Local fallback when the engine lacks twinOf.
 */
export function twinFor(rec, frameId, frameById, soldOut) {
  if (!rec || !frameId) return null;
  const given = typeof soldOut === 'function';
  const out = (id, cw) => { if (!given) return id === frameId; try { return !!soldOut(id, cw); } catch { return false; } };
  const fam = (id) => rec.alternatives?.find((a) => a.frameId === id)?.family ?? rec.moreDetail?.find((m) => m.frameId === id)?.family
    ?? (frameById?.(id) && ENGINE_CATALOG.familyOf ? ENGINE_CATALOG.familyOf(frameById(id)) : frameById?.(id)?.family) ?? null;
  const typ = (id) => rec.alternatives?.find((a) => a.frameId === id)?.type ?? rec.moreDetail?.find((m) => m.frameId === id)?.type ?? frameById?.(id)?.type ?? null;
  const frameOut = (id) => { const f = frameById?.(id); const cws = f?.colorways || []; return out(id) || (cws.length > 0 && cws.every((c) => out(id, c.id))); };
  const src = rec.picks?.find((p) => p.frameId === frameId) || rec.alternatives?.find((p) => p.frameId === frameId);
  const md = rec.moreDetail?.find((x) => x.frameId === frameId);
  const cur = src?.colorwayId ?? md?.colorwayId ?? null;
  // 1. the same frame in its next passing colourway (a colour-specific answer wins over a frame-level one)
  if (src && cur != null && (out(frameId, cur) || !out(frameId)) && colourTwin(rec, frameId, cur, out)) return frameId;
  // 2–4. another frame: the engine's ranking (the asked frame is excluded, rule 1 is settled above)
  const pred = (id, cw) => (id === frameId ? true : cw == null ? frameOut(id) : out(id, cw));
  const eng = ENGINE_RECOMMEND.twinOf || null;
  if (eng) {
    try { const r = eng(rec, frameId, pred); if (r && r.frameId && r.frameId !== frameId) return r.frameId; } catch { /* fall back below */ }
  }
  const family = src?.family ?? md?.family ?? fam(frameId), type = src?.type ?? md?.type ?? typ(frameId);
  const pool = [...(rec.alternatives || []).map((a) => a.frameId), ...(rec.more || [])]
    .filter((id, i, a) => a.indexOf(id) === i && id !== frameId && !frameOut(id) && !(rec.picks || []).some((p) => p.frameId === id));
  return pool.find((id) => type && family && typ(id) === type && fam(id) === family) || pool.find((id) => type && typ(id) === type) || pool[0] || null;
}

/**
 * Calibration line text. The copy deck prints the iris constant as «⌀11.7»; the engine uses a sex-specific K
 * (01b D2: 11.64 F / 11.77 M). We print the ENGINE's value (≤ 1 decimal) so the line never states a number the
 * engine did not use.
 */
export function calibrationText(t, num, metrics, size) {
  if (!metrics) return null;
  // the iris line describes the camera ruler: none when the size came from the glasses marking alone
  if (size && size.available && size.source === 'reference') return null;
  const tol = isNum(size?.sigmaMm) ? num(size.sigmaMm, 1) : '–';
  const photo = metrics.source === 'photo';
  const K = metrics.calibration?.irisMm;
  const iris = isNum(K) ? String(Math.round(K * 100) / 100) : '11.7';          // the K the engine used (01b D2)
  const s = photo ? t('s5.ref.photo', { t: tol, iris }) : t('s4.ref', { k: metrics.samples?.accepted ?? '–', n: metrics.samples?.total ?? '–', t: tol, iris });
  if (metrics.calibration?.scaleMethod && metrics.calibration.scaleMethod !== 'iris') return null;   // not an iris ruler: no iris line
  return s;
}

/** Engine notices that belong on S5 (the tray-related ones are shown on S6). */
export const S5_NOTICE_SKIP = Object.freeze(['size-edge', 'limited-sizes', 'limited-matches', 'limited-pd', 'limited-bridge', 'no-fit', 'shape-unknown',
  'shape-covered', 'no-match-filter', 'shape-only', 'rx-limits', 'no-catalogue', 'no-stock', 'sold-out-matches']);

/**
 * The size headline (X-02): the engine's class label, the likely class, and the tolerance. Pure.
 * The likely class is the engine's classes.likely — the size of The Match (ADV-8) — never an arg-max of the probabilities,
 * which could name a class the Match is not in. The probability sort remains only for engines without that field.
 */
export function sizeHeadline(size) {
  if (!size?.available) return null;
  const c = size.classes || null;
  const label = c?.label || null;
  let likely = null;
  if (c && !c.single && Array.isArray(c.classes)) {
    likely = c.likely && c.classes.includes(c.likely) ? c.likely
      : c.probs ? [...c.classes].sort((a, b) => (c.probs[b] ?? 0) - (c.probs[a] ?? 0))[0] || null : null;
  }
  return { label, likely, sigma: isNum(size.sigmaMm) ? size.sigmaMm : null, approx: size.confidence === 'low' };
}
/** PD as shown everywhere (X-02): «≈ 64 مم (±2)» from the engine's displayMm. Pure. */
export function pdDisplay(pd) {
  if (!pd) return null;
  const v = isNum(pd.displayMm) ? pd.displayMm : isNum(pd.valueMm) ? Math.round(pd.valueMm) : null;
  if (!isNum(v)) return null;
  return { v, t: isNum(pd.sdMm) ? Math.max(1, Math.round(pd.sdMm)) : null };
}
/**
 * The copy key (+ vars) for an engine notice: the code itself, or the variant its params select (round 2: every engine
 * notice has AR / AR-feminine / EN copy in app/i18n.js). Pure; `num` formats mm (≤ 1 decimal, Western digits).
 */
export function noticeKey(n, num = (v) => String(v)) {
  if (!n?.code) return null;
  const p = n.params || {};
  switch (n.code) {
    case 'no-fit': return p.closest === 0 ? { key: 'n.no-fit.none' } : { key: 'n.no-fit' };
    case 'no-match-filter': return { key: p.filter === 'type' ? 'n.no-match-filter.type' : p.filter === 'audience' ? 'n.no-match-filter.audience' : p.filter === 'excluded' ? 'n.no-match-filter.excluded' : 'n.no-match-filter' };
    case 'rx-limits': return { key: p.rx === false ? 'n.rx-limits.pd' : 'n.rx-limits' };
    case 'size-edge':
      if (isNum(p.widestMm)) return { key: 'n.size-edge.wide', vars: { d: num(p.d, 0), w: num(p.widestMm, 1) } };
      if (isNum(p.narrowestMm)) return { key: 'n.size-edge.narrow', vars: { d: num(p.d, 0), w: num(p.narrowestMm, 1) } };
      return { key: 'n.size-edge', vars: { d: num(p.d, 0) } };
    default: return { key: `n.${n.code}`, vars: p };
  }
}
/** A notice's text: the UI copy (AR / AR-feminine / EN) when the deck has the code, else the engine's own sentence. */
export function noticeText(n, ctx) {
  if (!n) return '';
  const k = noticeKey(n, (v, d) => (ctx?.fmt?.num ? ctx.fmt.num(v, d) : String(v)));
  if (k && ctx?.i18n?.has?.(k.key)) return ctx.t(k.key, k.vars || {});
  return n.text?.[ctx?.lang] ?? n.text?.en ?? '';
}
/** Same for a pick's caveat (S7 «حدودها بصراحة»): c.<code>, or the variant its params select; else the engine sentence. */
export function caveatKey(c, num = (v) => String(v)) {
  if (!c?.code) return null;
  const p = c.params || {};
  const half = (v) => (isNum(v) ? String(Math.round(v * 2) / 2) : '–');
  switch (c.code) {
    case 'sizeNear': return { key: `c.sizeNear.${p.dir === 'wider' ? 'wider' : 'narrower'}${p.type === 'sun' ? '.sun' : ''}`,
      vars: { fw: num(p.fw, 1), d: num(p.d, 0), min: num(p.min, 0), max: num(p.max, 0) } };
    case 'sizeUncertain': return { key: 'c.sizeUncertain', vars: { sd: num(p.sd, 1) } };
    case 'cameraPdNotForOrder': return { key: 'c.cameraPdNotForOrder', vars: { sd: half(p.sd) } };
    case 'adjustAtFitting': return isNum(p.dh) ? { key: 'c.adjustAtFitting', vars: { dh: half(p.dh) } } : { key: 'c.adjustAtFitting.side' };
    case 'rxEdge': return { key: 'c.rxEdge', vars: { F: String(p.F ?? ''), A: num(p.A, 0) } };
    case 'templeTight': return { key: 'c.templeTight', vars: { d: num(p.d, 0) } };
    default: return { key: `c.${c.code}`, vars: p };
  }
}
export function caveatText(c, ctx) {
  if (!c) return '';
  const k = caveatKey(c, (v, d) => (ctx?.fmt?.num ? ctx.fmt.num(v, d) : String(v)));
  if (k && ctx?.i18n?.has?.(k.key)) return ctx.t(k.key, k.vars || {});
  return c.text?.[ctx?.lang] ?? c.text?.en ?? '';
}
/**
 * «الاثنين» (prefs.type 'any'): what the triad holds, from the engine's recommendation.typeMix (round 2). null when the
 * customer asked for one type, or when there is nothing to say. Pure.
 */
export function typeMixKey(rec) {
  const m = rec?.typeMix;
  if (!m || !m.mixRequired || !(m.optical + m.sun > 0)) return null;
  if (m.mixed) return 'tm.mixed';
  if (m.reason === 'no-suitable-sun' || (!m.sun && m.optical)) return 'tm.noSun';
  if (m.reason === 'no-suitable-optical' || (!m.optical && m.sun)) return 'tm.noOptical';
  return null;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// S5 screen
// ═════════════════════════════════════════════════════════════════════════════════════════════
const isNumR = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * S5 · «اختر النظارة» in the classic look: the «تم التحليل بنجاح» banner (shape · the engine's first feature line ·
 * the engine's size line) with «تحليل من جديد», then EVERY frame of the collection as a two-column grid, in the
 * engine's order, each card wearing the engine's own verdict (app/ui/classic.js matchClass). A tap opens the studio
 * with that frame on the customer's face.
 */
export async function mount(root, ctx) {
  await ensureStyles();
  const C = ctx.components, { h } = C;
  const { stage, engine } = ctx.services;
  const K = await import('./classic.js');
  const { drawFrameArt } = await import('./tryon.js');
  const F = await ctx.services.render.frames();
  root.classList.add('c-page', 'c-results');

  const analysis = ctx.payload.analysis || ctx.store.get('analysis');
  if (ctx.payload.analysis && ctx.store.get('analysis') !== analysis) ctx.store.set({ analysis });
  const prefs = () => ctx.store.get('prefs') || {};
  const liveSource = () => { const m = ctx.store.get('metrics'); return !!m && m.source !== 'manual' && m.source !== 'photo'; };

  const page = h('div', { class: 'c-wrap' });
  root.append(K.siteHeader(ctx), page);

  function leave() { stage.stopCamera('user'); ctx.go('intro', { back: true }); }
  function again() {
    const cameraStart = stage.startCamera();                     // inside the tap (02 §6.1)
    cameraStart.catch(() => {});
    ctx.go('camera', { cameraStart });
  }
  function open(item, card) {
    const pick = (analysis.recommendation?.picks || []).find((p) => p.frameId === item.frame.id);
    const selected = { slot: pick ? pick.slot : 'pick', frameId: item.frame.id, colorwayId: item.colorwayId };
    ctx.store.set({ selected });
    let cameraStart = null;
    if (liveSource() && !stage.live) { cameraStart = stage.startCamera(); cameraStart.catch(() => {}); }   // inside the tap
    const r = card.getBoundingClientRect();
    ctx.go('tryon', { selected, from: 'results', cameraStart, origin: { x: r.left + r.width / 2, y: r.top + r.height / 2 } });
  }

  function banner() {
    const shape = K.shapeText(ctx, analysis);
    const feature = analysis.face?.features?.[0]?.[ctx.lang] || '';
    const size = analysis.sizeText?.[ctx.lang] || '';
    const desc = [feature, size ? `${size}.` : '', ctx.t('c.sel.sorted')].filter(Boolean).join(' ');
    const re = h('button', { class: 'c-reanalyze', type: 'button', i18nAria: 'c.sel.again', title: ctx.t('c.sel.again') }, K.icon(ctx, 'refresh'));
    re.addEventListener('click', again);
    return h('div', { class: 'c-banner', role: 'status' },
      h('div', { class: 'c-banner__emoji', 'aria-hidden': 'true', text: '✨' }),
      h('div', { class: 'c-banner__info' },
        h('div', { class: 'c-banner__ok', i18n: 'c.sel.ok' }),
        shape ? h('div', { class: 'c-banner__title', i18n: ['c.sel.face', { shape }] }) : null,
        h('div', { class: 'c-banner__desc', html: C.numbersToHTML(desc) })),
      re);
  }

  function card(item, i) {
    const f = item.frame;
    const sun = f.type === 'sun';
    const img = K.productImage(f);
    const art = img ? h('img', { src: img, alt: '', loading: i < 4 ? 'eager' : 'lazy', decoding: 'async' }) : h('canvas', { 'aria-hidden': 'true' });
    const name = f.name?.[ctx.lang] || f.name?.en || f.id;
    const price = isNumR(f.price?.amount) ? h('div', { class: 'c-card__price', html: ctx.fmt.priceHTML(f.price.amount) }) : null;
    const el = h('button', { class: `c-card is-${item.match}`, type: 'button', style: `animation-delay:${Math.min(i, 8) * 60}ms`, dataset: { frame: f.id } },
      h('div', { class: `c-badge${sun ? ' c-badge--sun' : ''}` }, K.icon(ctx, sun ? 'sun' : 'shield'), h('span', { i18n: sun ? 'c.badge.sun' : 'c.badge.optical' })),
      h('div', { class: 'c-card__img' }, art),
      h('div', { class: 'c-card__name', lang: 'en', dir: 'ltr', text: name }),
      price,
      h('div', { class: `c-match c-match--${item.match}` }, h('span', { class: 'c-match__dot', 'aria-hidden': 'true' }), h('span', { class: 'c-match__label', i18n: `c.m.${item.match}` })));
    el.addEventListener('click', () => open(item, el));
    if (!img) requestAnimationFrame(() => { const w = el.querySelector('.c-card__img')?.getBoundingClientRect().width || 140; drawFrameArt(art, F, f, colourwayOf(f, item.colorwayId), { w: w - 20, h: (w - 20) * 0.44 }); });
    return el;
  }

  let items = [];
  function render() {
    items = K.rankAll(analysis, engine, prefs());
    page.replaceChildren(
      K.screenHeader(ctx, { title: 'c.sel.title', onBack: leave }),
      banner(),
      h('div', { class: 'c-grid' }, ...items.map(card)),
      K.footer(ctx));
  }
  render();
  stage.setMode('off');

  // ?auto=1 tour: the first card → the studio
  if (ctx.params.auto && items[0]) ctx.auto('tryon', { selected: { slot: 1, frameId: items[0].frame.id, colorwayId: items[0].colorwayId }, from: 'results' }, 2200);

  return {
    on(type) { if (type === 'lang' || type === 'gender') render(); },
    unmount() {},
  };
}

/** Gradient map kohl-900 → bone-100, contrast 1.1, grain 8 % (03 S5 step 2). In place; memory only. */
export function duotone(g, w, h) {
  const img = g.getImageData(0, 0, w, h), d = img.data;
  const A = [11, 10, 9], B = [236, 229, 216];
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < d.length; i += 4) {
    let l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
    l = (l - 0.5) * 1.1 + 0.5 + (rnd() - 0.5) * 0.08;
    l = l < 0 ? 0 : l > 1 ? 1 : l;
    d[i] = A[0] + (B[0] - A[0]) * l; d[i + 1] = A[1] + (B[1] - A[1]) * l; d[i + 2] = A[2] + (B[2] - A[2]) * l;
  }
  g.putImageData(img, 0, 0);
}
