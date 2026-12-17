/**
 * app/ui/intro.js — S1 · the welcome, as the cover of the issue («غلاف», app/ui/cover.js · styles/cover.css).
 * Owns state: intro.  Leaves to: prime (the blur question) · results (a returning customer's saved size).
 *
 * The cover takes the colour and the photo of the frame whose store page opened the room (?pid=, embed/loader.js);
 * the house colour otherwise. «FIND YOUR O'S» in Kiona, the owner's line «بنعطيك أنسب نظارة على وجهك» and one button
 * «ابدأ التجربة المجانية · START». Nothing is asked before the scan: the engine ranks the whole collection (audience
 * «للكل», type «الاثنين») unless the link already said ?for= / ?type= or a saved choice exists — those still apply.
 */
import { issueForPid, setIssue, productImg, topBar, kicker } from './cover.js';

export async function mount(root, ctx) {
  const C = ctx.components, { h } = C;
  const { memory } = ctx.services;
  const store = ctx.store;
  root.classList.add('c-page', 'v-page', 'v-welcome');

  // the classic flow asks nothing up front: everyone sees the whole collection, ranked for their face
  if (!store.get('audienceChoice')) ctx.services.setAudience?.('all');
  if (!store.get('typeChoice')) ctx.services.setType?.('any');

  const issue = issueForPid(ctx.params.pid || store.get('pid'));
  setIssue(ctx.regions.app, issue);

  const saved = memory?.has?.() ? memory.load() : null;
  const returning = !!(saved && saved.metrics);

  const cta = h('button', { class: 'v-cta', type: 'button' }, h('span', { i18n: 'v.w.cta' }), kicker(ctx, 'START', 'v-cta__kick'));
  cta.addEventListener('click', () => {
    if (cta.getAttribute('aria-busy') === 'true') return;
    ctx.services.warmup?.();                                         // X-15: MediaPipe starts on the first intent
    const r = cta.getBoundingClientRect();
    ctx.go('prime', { origin: { x: r.left + r.width / 2, y: r.top + r.height / 2 } });
  });
  const seeSavedLink = returning ? h('button', { class: 'v-link', type: 'button', i18n: 'c.w.saved', on: { click: () => seeSaved() } }) : null;

  const photo = productImg(issue);
  const cover = h('div', { class: 'v-cover v-deep' },
    topBar(ctx),
    h('div', { class: 'v-folio', dir: 'ltr', lang: 'en' }, h('span', { text: 'ISSUE 01' }), h('span', { text: 'THE FACE EDITION' })),
    h('h1', { class: 'v-find', lang: 'en', dir: 'ltr' }, h('span', { text: 'FIND' }), h('span', { text: 'YOUR' }), h('span', { text: "O'S" })),
    photo ? h('img', { class: 'v-cover__frame', src: photo, alt: issue.name, decoding: 'async', fetchpriority: 'high' }) : null);
  const body = h('div', { class: 'v-welcome__body' },
    h('h2', { class: 'v-welcome__h', i18n: 'v.w.h' }),
    seeSavedLink,
    cta,
    h('p', { class: 'v-welcome__note', i18n: 'v.w.note' }));   // the owner's line (R2-C-Cover board)
  root.append(h('div', { class: 'v-sheet' }, cover, body));

  /** Returning: the saved DERIVED metrics (never images) → the contents page; the camera is not needed for it. */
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

  return { unmount() {} };
}
