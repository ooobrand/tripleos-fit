/**
 * app/ui/intro.js — S1 · the welcome, in the classic room.ooo.sa look (app/ui/classic.js, styles/classic.css).
 * Owns state: intro.  Leaves to: prime (the prep card overlay) · tryon / results (a returning customer's saved size).
 *
 * «اكتشف نظارتك»: the store's logo header, the black camera tile, the headline, one black pill «ابدأ التحليل» and the
 * three steps of «كيف يشتغل التحليل؟». Nothing is asked before the scan, as in the first fitting room: the engine
 * ranks the whole collection (audience «للكل», type «الاثنين») unless the link already said ?for= / ?type= or a saved
 * choice exists — those still apply.
 */
import { siteHeader, footer, icon } from './classic.js';

export async function mount(root, ctx) {
  const C = ctx.components, { h } = C;
  const { stage, memory } = ctx.services;
  const store = ctx.store;
  root.classList.add('c-page', 'c-intro');

  // the classic flow asks nothing up front: everyone sees the whole collection, ranked for their face
  if (!store.get('audienceChoice')) ctx.services.setAudience?.('all');
  if (!store.get('typeChoice')) ctx.services.setType?.('any');

  const saved = memory?.has?.() ? memory.load() : null;
  const returning = !!(saved && saved.metrics);

  const cta = h('button', { class: 'c-btn-hero', type: 'button' }, icon(ctx, 'camera'), h('span', { i18n: 'c.w.cta' }));
  cta.addEventListener('click', () => {
    if (cta.getAttribute('aria-busy') === 'true') return;
    ctx.services.warmup?.();                                         // X-15: MediaPipe starts on the first intent
    const r = cta.getBoundingClientRect();
    ctx.go('prime', { origin: { x: r.left + r.width / 2, y: r.top + r.height / 2 } });
  });
  const seeSavedLink = returning
    ? h('button', { class: 'c-link', type: 'button', i18n: 'c.w.saved', on: { click: () => seeSaved() } })
    : null;

  const step = (n, label, desc) => h('div', { class: 'c-step' },
    h('div', { class: 'c-step__n', text: ctx.lang === 'ar' ? '١٢٣'[n - 1] : String(n) }),
    h('div', { class: 'c-step__l', i18n: label }), h('div', { class: 'c-step__d', i18n: desc }));
  const line = () => h('div', { class: 'c-step__line', 'aria-hidden': 'true' });

  const page = h('div', { class: 'c-wrap' },
    h('div', { class: 'c-welcome' },
      h('div', { class: 'c-hero' },
        h('div', { class: 'c-hero__icon', 'aria-hidden': 'true' }, icon(ctx, 'face')),
        h('h1', { class: 'c-hero__title', i18n: 'c.w.title' }),
        h('p', { class: 'c-hero__sub', i18n: 'c.w.sub' }),
        h('div', { class: 'c-hero__btns' }, cta, seeSavedLink)),
      h('div', { class: 'c-divider', 'aria-hidden': 'true' }),
      h('section', { class: 'c-section' },
        h('h2', { class: 'c-section__h', i18n: 'c.w.how' }),
        h('div', { class: 'c-steps' }, step(1, 'c.w.s1', 'c.w.s1d'), line(), step(2, 'c.w.s2', 'c.w.s2d'), line(), step(3, 'c.w.s3', 'c.w.s3d')))),
    footer(ctx));
  root.append(siteHeader(ctx), page);

  /** Returning: the saved DERIVED metrics (never images) → the selection grid; the camera is not needed for it. */
  function seeSaved() {
    let analysis = null;
    try {
      const prefs = { ...store.get('prefs'), shapeOverride: saved.shapeOverride || store.get('prefs')?.shapeOverride || null };
      analysis = ctx.services.analyze(saved.metrics, prefs);
    } catch (e) { console.error('[facefit] saved size', e); }
    if (!analysis?.recommendation) { ctx.toast({ key: 't.error', kind: 'warn' }); return; }
    ctx.services.warmup?.();
    ctx.go('results', { analysis });
  }

  C.afterPaint(() => cta.focus({ preventScroll: true }));
  ctx.auto('prime', {}, 1400);
  void stage;

  return {
    on(type) {
      if (type === 'lang') root.querySelectorAll('.c-step__n').forEach((el, i) => { el.textContent = ctx.lang === 'ar' ? '١٢٣'[i] : String(i + 1); });
    },
    unmount() {},
  };
}
