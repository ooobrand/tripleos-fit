/**
 * app/ui/intro.js — S1 · the welcome, as the cover of the issue («غلاف», app/ui/cover.js · styles/cover.css).
 * Owns state: intro.  Leaves to: prime (the blur question) · results (a returning customer's saved size).
 *
 * The cover takes the colour and the photo of the frame whose store page opened the room (?pid=, embed/loader.js);
 * the house colour otherwise. «FIND YOUR O'S» in Kiona, the owner's line «بنعطيك أنسب نظارة على وجهك» and one button
 * «ابدأ التجربة المجانية · START», and the owner's note under it.
 *
 * The cover turns through the collection (owner, 2026-12-17): the frame slides out to the right as the next one comes
 * in from the left, and the whole cover takes its colour. It starts on the frame whose page opened the room and holds
 * it longer; each next photo is fetched only just before its turn (never all up front: the popup must open fast); it
 * stops for good once START is tapped (the blur question is an overlay over this page and keeps the colour chosen),
 * waits while the tab is hidden, and never moves under reduced motion. Nothing is asked before the scan: the engine ranks the whole collection (audience
 * «للكل», type «الاثنين») unless the link already said ?for= / ?type= or a saved choice exists — those still apply.
 */
import { ISSUE, issueForPid, setIssue, productImg, topBar, kicker } from './cover.js';

/** The turn of the cover: dark and light colours alternate, so every change reads. */
const ROTATION = Object.freeze(['como-os', 'gold-os', 'o-twenty-two', 'clear-grant', 'laoze', 'one-os', 'otto-lens']);
const FIRST_MS = 3200, STEP_MS = 2500, SLIDE_MS = 720;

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
    turning = false;                                                 // the colour chosen stays for the whole issue
    ctx.services.warmup?.();                                         // X-15: MediaPipe starts on the first intent
    const r = cta.getBoundingClientRect();
    ctx.go('prime', { origin: { x: r.left + r.width / 2, y: r.top + r.height / 2 } });
  });
  const seeSavedLink = returning ? h('button', { class: 'v-link', type: 'button', i18n: 'c.w.saved', on: { click: () => seeSaved() } }) : null;

  const frameImg = (iss, first = false) => h('img', { class: 'v-cover__frame', src: productImg(iss), alt: '', decoding: 'async',
    ...(first ? { fetchpriority: 'high' } : {}) });
  let shown = productImg(issue) ? frameImg(issue, true) : null;
  const shelf = h('div', { class: 'v-cover__shelf', 'aria-hidden': 'true' }, shown);
  const cover = h('div', { class: 'v-cover v-deep' },
    topBar(ctx),
    h('div', { class: 'v-folio', dir: 'ltr', lang: 'en' }, h('span', { text: 'ISSUE 01' }), h('span', { text: 'THE FACE EDITION' })),
    h('h1', { class: 'v-find', lang: 'en', dir: 'ltr', 'aria-label': "Find your O's" }, h('span', { text: 'FIND YOUR' }), h('span', { text: "O'S" })),
    shelf);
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

  // ── the turn: out to the right, the next in from the left, the cover's colour with it ──────────────────────
  let turning = !ctx.flags.reducedMotion && !!shown, at = ROTATION.indexOf(issue.id);
  async function turn() {
    if (!turning) return;
    if (document.hidden) { ctx.timeout(turn, 900); return; }
    at = (at + 1) % ROTATION.length;
    const iss = ISSUE[ROTATION[at]];
    const img = frameImg(iss);
    try { await img.decode(); } catch { if (turning) ctx.timeout(turn, STEP_MS); return; }   // not loaded: try the next one
    if (!turning) return;
    const old = shown; shown = img; shelf.append(img);
    const ease = 'cubic-bezier(.65,0,.35,1)';
    img.animate([{ transform: 'translateX(-62%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: SLIDE_MS, easing: ease });
    const out = old.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateX(62%)', opacity: 0 }], { duration: SLIDE_MS, easing: ease, fill: 'forwards' });
    out.finished.then(() => old.remove(), () => old.remove());
    setIssue(ctx.regions.app, iss);
    ctx.timeout(turn, STEP_MS);
  }
  if (turning) ctx.timeout(turn, FIRST_MS);

  C.afterPaint(() => cta.focus({ preventScroll: true }));
  ctx.auto('prime', {}, 1400);

  return { unmount() { turning = false; } };
}
