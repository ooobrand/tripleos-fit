/**
 * app/ui/router.js — mounts screen modules for FSM states (docs/04 §2).
 *
 * Screen module contract:  export function mount(root, ctx) → { unmount(), enter?(state, payload), on?(type, detail) }
 *   (mount may be async). A BASE module stays mounted while the FSM moves between states it owns (camera → align →
 *   scan → analyze all live in scan.js): the router calls enter(state, payload) instead of remounting.
 *   OVERLAY states (prime, detail, bag, paused) mount a second module on top; the base stays mounted underneath and
 *   gets on('overlay', { state, open }).
 * Transitions: Iris opens from payload.origin {x,y} (the tapped control, graft G16) or the aperture centre;
 * reduced motion → 200 ms cross-fade. Mounting is serialised; a newer transition wins.
 */
import { SCREEN_OF, isOverlay } from '../state.js';
import { reducedMotion } from './components.js';

const LOADERS = {
  intro: () => import('./intro.js'), prime: () => import('./prime.js'), scan: () => import('./scan.js'),
  results: () => import('./results.js'), tryon: () => import('./tryon.js'), detail: () => import('./detail.js'),
  bag: () => import('./bag.js'), share: () => import('./share.js'), fallback: () => import('./fallback.js'),
};

export function createRouter({ fsm, bus, screenRoot, overlayRoot, makeCtx, loaders = LOADERS }) {
  let base = null;      // { name, inst, el, ctx }
  let over = null;      // { name, state, inst, el, ctx }
  let queue = Promise.resolve();
  let token = 0;

  const safe = (fn, label) => { try { return fn(); } catch (e) { console.error(`[facefit] ${label} failed`, e); bus.emit('router:error', { label, message: String(e && e.message) }); return undefined; } };

  async function mountSafe(mod, el, ctx, name) {
    try { return await mod.mount(el, ctx); }
    catch (e) { console.error(`[facefit] ${name}.mount failed`, e); bus.emit('router:error', { label: `${name}.mount`, message: String(e && e.message) }); return null; }
  }
  async function load(name) {
    const mod = await loaders[name]();
    if (typeof mod.mount !== 'function') throw new Error(`app/ui/${name}.js must export mount(root, ctx)`);
    return mod;
  }
  function section(name, cls = '') {
    const el = document.createElement('section');
    el.className = `screen screen--${name}${cls ? ` ${cls}` : ''}`;
    el.dataset.screen = name;
    return el;
  }
  function irisVars(el, origin) {
    if (origin && Number.isFinite(origin.x) && Number.isFinite(origin.y)) { el.style.setProperty('--ix', `${origin.x}px`); el.style.setProperty('--iy', `${origin.y}px`); }
  }
  async function animateOut(el, back) {
    if (!el) return;
    const cls = back ? 'is-back-leaving' : 'is-leaving';
    el.classList.add(cls);
    await new Promise((r) => setTimeout(r, reducedMotion() ? 200 : back ? 560 : 240));
    el.remove();
  }
  async function unmountOverlay(back = true) {
    if (!over) return;
    const o = over; over = null;
    safe(() => o.inst?.unmount?.(), `${o.name}.unmount`); o.ctx._cleanup();
    base?.inst?.on && safe(() => base.inst.on('overlay', { state: o.state, open: false }), `${base.name}.on(overlay)`);
    await animateOut(o.el, back);
  }
  async function unmountBase(back) {
    if (!base) return;
    const b = base; base = null;
    safe(() => b.inst?.unmount?.(), `${b.name}.unmount`); b.ctx._cleanup();
    animateOut(b.el, back);            // do not await: the new screen irises in over the old one
  }

  async function apply(ev) {
    const my = ++token;
    const { to, payload = {} } = ev;
    const name = SCREEN_OF[to];
    if (!name) return;
    const back = !!payload.back;
    if (isOverlay(to)) {
      if (over && over.name === name) { safe(() => over.inst?.enter?.(to, payload), `${name}.enter`); over.state = to; return; }
      await unmountOverlay(false);
      const mod = await load(name); if (my !== token) return;
      const el = section(name, 'screen--overlay'); overlayRoot.append(el);
      const ctx = makeCtx({ state: to, payload, screen: name, root: el, overlay: true });
      const inst = await mountSafe(mod, el, ctx, name);
      over = { name, state: to, inst, el, ctx };
      safe(() => inst?.enter?.(to, payload), `${name}.enter`);
      base?.inst?.on && safe(() => base.inst.on('overlay', { state: to, open: true }), `${base.name}.on(overlay)`);
      return;
    }
    await unmountOverlay(true);
    if (base && base.name === name) { base.state = to; safe(() => base.inst?.enter?.(to, payload), `${name}.enter`); return; }
    const mod = await load(name); if (my !== token) return;
    const el = section(name);
    if (reducedMotion()) el.classList.add('is-fading');
    else { irisVars(el, payload.origin); el.classList.add(back ? 'is-back-entering' : 'is-entering'); }
    const settle = () => el.classList.remove('is-entering', 'is-back-entering', 'is-fading');
    el.addEventListener('animationend', (e) => { if (e.target === el) settle(); });
    setTimeout(settle, 760);              // never leave a screen clipped if animation events are throttled
    await unmountBase(back);
    screenRoot.append(el);
    const ctx = makeCtx({ state: to, payload, screen: name, root: el, overlay: false });
    const inst = await mountSafe(mod, el, ctx, name);
    if (my !== token && base) { safe(() => inst?.unmount?.(), `${name}.unmount`); ctx._cleanup(); el.remove(); return; }
    base = { name, state: to, inst, el, ctx };
    safe(() => inst?.enter?.(to, payload), `${name}.enter`);
    bus.emit('router:mounted', { screen: name, state: to });
  }

  const off = fsm.on((ev) => { queue = queue.then(() => apply(ev)).catch((e) => { console.error('[facefit] router', e); bus.emit('router:error', { message: String(e && e.message) }); }); });

  return {
    get base() { return base && { name: base.name, state: base.state }; },
    get overlay() { return over && { name: over.name, state: over.state }; },
    /** Broadcast a global event to mounted screens (e.g. 'lang', 'resume', 'interrupted'). */
    broadcast(type, detail) { for (const s of [base, over]) if (s?.inst?.on) safe(() => s.inst.on(type, detail), `${s.name}.on(${type})`); },
    get idle() { return queue; },
    destroy() { off(); },
  };
}
