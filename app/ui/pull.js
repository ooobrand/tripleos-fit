/**
 * app/ui/pull.js — pull the room down to close it, like a phone's sheet (owner, 2026-12-17). Embedded only.
 *
 * The store's loader owns the sheet (embed/loader.js): while the finger pulls, the room sends bridge.drag(dy) and the
 * sheet follows; on release bridge.drop(close) — far or fast enough closes the room, otherwise it settles back.
 * A pull starts only from a page that is already at its top (so scrolling a list never closes the room), mostly
 * downward, and never inside the room's own sheets (they have their own drag, components.js createSheet). Only when
 * the loader said it can move its sheet (init.pull): an older cached loader just ignores the room, as before.
 * The finger is read in SCREEN coordinates: the frame itself moves with the sheet, so its own clientY would stand still.
 * can() says when a pull may start at all (main.js: never while the camera works); when mustAsk() is true (past the scan)
 * a pull far enough lets the sheet settle back and calls ask() — the same «leave?» question as ✕.
 */
const SKIP = '.sheet-wrap, .v-coverview, input, textarea, select, [data-no-pull]';

export function installPull({ el, bridge, can = () => true, mustAsk = () => false, ask = () => {}, beforeClose = () => {} } = {}) {
  if (!el || !bridge?.embedded) return () => {};
  let x0 = 0, y0 = 0, t0 = 0, dy = 0, armed = false, on = false, raf = 0;

  const scroller = (n) => {
    for (; n && n !== el; n = n.parentElement) {
      if (n.scrollHeight > n.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(n).overflowY)) return n;
    }
    return null;
  };
  const send = () => { raf = 0; bridge.drag(dy); };

  function start(e) {
    on = false; dy = 0;
    if (!bridge.init?.pull || !can() || e.touches.length !== 1 || e.target.closest?.(SKIP)) { armed = false; return; }
    const sc = scroller(e.target);
    armed = !sc || sc.scrollTop <= 0;
    x0 = e.touches[0].screenX; y0 = e.touches[0].screenY;
  }
  function move(e) {
    if (!armed) return;
    const p = e.touches[0], d = p.screenY - y0, dx = Math.abs(p.screenX - x0);
    if (!on) {
      if (d < -6 || dx > 14) { armed = false; return; }        // up, or sideways: the page's own gesture
      if (d < 10 || d < dx * 1.5) return;
      on = true; y0 = p.screenY; t0 = performance.now();
    }
    e.preventDefault();                                           // the page itself stays put while the sheet moves
    dy = Math.max(0, p.screenY - y0);
    if (!raf) raf = requestAnimationFrame(send);
  }
  function end() {
    armed = false;
    if (!on) return;
    on = false; cancelAnimationFrame(raf); raf = 0;
    const v = dy / Math.max(1, performance.now() - t0);           // px per ms
    const close = dy > 140 || (dy > 50 && v > 0.55);
    if (close && mustAsk()) { bridge.drop(false); ask(); return; }
    if (close) beforeClose();
    bridge.drop(close);
  }

  el.addEventListener('touchstart', start, { passive: true });
  el.addEventListener('touchmove', move, { passive: false });
  el.addEventListener('touchend', end);
  el.addEventListener('touchcancel', end);
  return () => {
    el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move);
    el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end);
  };
}
