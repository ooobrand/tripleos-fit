/**
 * app/ui/prime.js — S2 · «تبي نغبّش ملامح وجهك؟», the page before the camera («غلاف», app/ui/cover.js), OVER the welcome.
 * Owns state: prime (overlay on intro).  Leaves to: camera (and denied / inapp / unsupported on a failed start).
 *
 * The issue's deep block with the three O's, the middle one frosted («PRIVATE EDITION · BLURRED · STILL PRECISE»),
 * the owner's question and reassurance (the analysis runs on the phone; the picture never leaves it), and two buttons
 * that both start the camera: «غبّشه لاهنت» blurs the picture on screen only (stage.setBlur; the measurements read the
 * sharp video) and «لا، عادي» keeps it clear. «رجوع» goes back to the welcome. getUserMedia runs inside the tap (02 §6.1).
 */
import { topBar, trio, kicker } from './cover.js';
import { cameraErrorRoute } from './scan.js';

export async function mount(root, ctx) {
  const C = ctx.components, { h } = C;
  const { stage, env } = ctx.services;
  let alive = true, leaving = false, pending = false;
  root.classList.add('c-page', 'v-page', 'v-ask');
  ctx.services.warmup?.();                                         // X-15: the question is an intent

  const close = () => { if (pending || leaving || !alive) return; leaving = true; ctx.back(); };
  const yesLabel = h('span', { i18n: 'v.p.yes' }), noLabel = h('span', { i18n: 'c.p.blurNo' });
  const blurYes = h('button', { class: 'v-btn', type: 'button' }, yesLabel);
  const blurNo = h('button', { class: 'v-btn v-btn--line', type: 'button' }, noLabel);
  const cancel = h('button', { class: 'v-link v-ask__back', type: 'button', i18n: 'c.back' });
  const titleId = `v-ask-t-${Math.random().toString(36).slice(2, 7)}`;
  const o3 = trio(ctx, { frost: true, cls: 'v-ask__trio' });
  root.append(h('div', { class: 'v-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    h('div', { class: 'v-ask__top v-deep' },
      topBar(ctx, { start: 'blank', kick: 'PRIVATE EDITION' }),
      o3,
      kicker(ctx, 'BLURRED · STILL PRECISE', 'v-ask__cap')),
    h('div', { class: 'v-ask__body' },
      h('h2', { class: 'v-ask__h', id: titleId, i18n: 'c.p.blurQ' }),
      h('p', { class: 'v-ask__p', i18n: 'v.p.body' }),
      h('div', { class: 'v-duo', role: 'group', 'aria-labelledby': titleId }, blurYes, blurNo),
      cancel)));

  cancel.addEventListener('click', close);
  ctx.listen(document, 'keydown', (e) => { if (e.key === 'Escape') close(); });
  // the middle O shows the choice before the camera opens: frosted for «غبّشه», clear for «عادي»
  const preview = (blur) => o3.classList.toggle('is-clear', !blur);
  blurYes.addEventListener('pointerenter', () => preview(true)); blurNo.addEventListener('pointerenter', () => preview(false));
  blurYes.addEventListener('focus', () => preview(true)); blurNo.addEventListener('focus', () => preview(false));
  blurYes.addEventListener('click', () => open(true, blurYes, yesLabel, blurNo));
  blurNo.addEventListener('click', () => open(false, blurNo, noLabel, blurYes));

  function open(blur, btn, label, other) {
    if (pending) return;
    pending = true;
    preview(blur);
    stage.setBlur(blur);                                           // before the first frame shows
    const cameraStart = stage.startCamera();                       // inside the tap (02 §6.1)
    cameraStart.catch(() => {});
    btn.setAttribute('aria-busy', 'true');
    other.disabled = true;
    ctx.bind(label, 'c.p.wait');
    const r = btn.getBoundingClientRect(), origin = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    cameraStart.then(() => {
      if (!alive) { if (ctx.fsm.state === 'intro') stage.stopCamera('cancelled'); return; }   // the page was closed meanwhile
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

  C.afterPaint(() => blurYes.focus({ preventScroll: true }));
  ctx.auto('camera', { cameraStart: null }, 1200);

  return {
    unmount() { alive = false; },
  };
}
