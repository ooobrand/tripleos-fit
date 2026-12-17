/**
 * app/ui/prime.js — S2 · the prep card «عشان نعطيك نتيجة دقيقة», in the classic look, OVER the welcome.
 * Owns state: prime (overlay on intro).  Leaves to: camera (and denied / inapp / unsupported on a failed start).
 *
 * Three tips (hair off the forehead · face the camera · good light + glasses off), the privacy note (everything runs
 * on the phone; nothing is uploaded), «تمام، ابدأ التحليل» and «رجوع». getUserMedia runs inside the tap (02 §6.1).
 * The tip «شيل النظارة» stands in for the old glasses question: an unanswered report leaves the engine's defaults.
 */
import { icon } from './classic.js';
import { cameraErrorRoute } from './scan.js';

export async function mount(root, ctx) {
  const C = ctx.components, { h } = C;
  const { stage, env } = ctx.services;
  let alive = true, leaving = false, pending = false;
  root.classList.add('c-prep');
  ctx.services.warmup?.();                                         // X-15: the prep card is an intent

  const tip = (ico, title, desc) => h('div', { class: 'c-prep__step' },
    h('div', { class: 'c-prep__stepicon', 'aria-hidden': 'true' }, icon(ctx, ico)),
    h('div', { class: 'c-prep__steptext' }, h('span', { class: 'c-prep__steptitle', i18n: title }), h('span', { class: 'c-prep__stepdesc', i18n: desc })));
  const label = h('span', { i18n: 'c.p.cta' });
  const start = h('button', { class: 'c-btn', type: 'button' }, label, icon(ctx, 'arrow'));
  const cancel = h('button', { class: 'c-btn c-btn--ghost', type: 'button', i18n: 'c.back' });
  const titleId = `c-prep-t-${Math.random().toString(36).slice(2, 7)}`;
  const card = h('div', { class: 'c-prep__card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    h('div', { class: 'c-prep__icon', 'aria-hidden': 'true' }, icon(ctx, 'face')),
    h('h2', { class: 'c-prep__title', id: titleId, i18n: 'c.p.title' }),
    h('p', { class: 'c-prep__sub', i18n: 'c.p.sub' }),
    h('div', { class: 'c-prep__steps' }, tip('bulb', 'c.p.t1', 'c.p.t1d'), tip('person', 'c.p.t2', 'c.p.t2d'), tip('light', 'c.p.t3', 'c.p.t3d')),
    h('div', { class: 'c-notice' }, icon(ctx, 'lock'), h('p', {}, h('strong', { i18n: 'c.p.noteB' }), ' ', h('span', { i18n: 'c.p.note' }))),
    start, cancel);
  root.append(card);

  const close = () => { if (pending || leaving || !alive) return; leaving = true; ctx.back(); };
  cancel.addEventListener('click', close);
  root.addEventListener('click', (e) => { if (e.target === root) close(); });
  ctx.listen(document, 'keydown', (e) => { if (e.key === 'Escape') close(); });
  start.addEventListener('click', () => open());

  function open() {
    if (pending) return;
    pending = true;
    const cameraStart = stage.startCamera();                       // inside the tap (02 §6.1)
    cameraStart.catch(() => {});
    start.setAttribute('aria-busy', 'true');
    ctx.bind(label, 'c.p.wait');
    const r = start.getBoundingClientRect(), origin = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    cameraStart.then(() => {
      if (!alive) { if (ctx.fsm.state === 'intro') stage.stopCamera('cancelled'); return; }   // the card was closed meanwhile
      C.haptic([8]);
      leaving = true;
      ctx.go('camera', { cameraStart, origin });
    }, (e) => {
      if (!alive) return;
      leaving = true;
      const route = cameraErrorRoute(e?.code, env);
      if (e?.code === 'play-blocked') ctx.go('camera', { cameraStart, origin });   // scan.js offers the tap-to-start
      else ctx.go(route.to, route.payload);
    });
  }

  C.afterPaint(() => start.focus({ preventScroll: true }));
  ctx.auto('camera', { cameraStart: null }, 1200);

  return {
    unmount() { alive = false; },
  };
}
