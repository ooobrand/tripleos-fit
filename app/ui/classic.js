/**
 * app/ui/classic.js — the classic room.ooo.sa look, shared by every screen (styles/classic.css).
 *
 * White and Apple-like, as the store's first fitting room was: a site header (back to the store · the OOO logo), a
 * screen header (back · title), the camera inside a black rounded 3:4 box, product cards on light wells, black pill
 * buttons and a gold accent. Only the LOOK is classic: every number, rank and label still comes from the engine.
 *
 *   siteHeader(ctx) · screenHeader(ctx, { title, onBack }) · footer(ctx) · icon(name)
 *   dockStage(ctx, slot) → undock()     the ONE live stage (#stage) is laid exactly over `slot` while docked
 *   matchClass(rec, frameId, scored)    'perfect' | 'high' | 'neutral' | 'avoid' — from the engine's own verdicts
 *   rankAll(analysis, engine, prefs)    every catalogue frame, the engine's order first, with its match class
 *   shapeKey(analysis) · productImage(frame)
 */
import { scoredFor, colourwayOf } from './results.js';

const LOGO = new URL('../../assets/brand/ooo-logo.jpg', import.meta.url).href;
export const UI_VERSION = 'v2.0';
export const STORE_URL = 'https://ooo.sa';

/** Inline icons (static markup, no user data). */
const ICONS = {
  store: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 7l-5 5 5 5V7z"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l1.41 1.41L7.83 11H20v2H7.83l5.58 5.59L12 20l-8-8 8-8z"/></svg>',
  face: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11.75c-.69 0-1.25.56-1.25 1.25s.56 1.25 1.25 1.25 1.25-.56 1.25-1.25-.56-1.25-1.25-1.25zm6 0c-.69 0-1.25.56-1.25 1.25s.56 1.25 1.25 1.25 1.25-.56 1.25-1.25-.56-1.25-1.25-1.25zM12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2z"/></svg>',
  camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
  bulb: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2C8.13 2 5 5.13 5 9c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.26c1.81-1.27 3-3.36 3-5.74 0-3.87-3.13-7-7-7zM9 21c0 .55.45 1 1 1h4c.55 0 1-.45 1-1v-1H9v1z"/></svg>',
  person: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>',
  light: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zM2 13h2c.55 0 1-.45 1-1s-.45-1-1-1H2c-.55 0-1 .45-1 1s.45 1 1 1zm18 0h2c.55 0 1-.45 1-1s-.45-1-1-1h-2c-.55 0-1 .45-1 1s.45 1 1 1zM11 2v2c0 .55.45 1 1 1s1-.45 1-1V2c0-.55-.45-1-1-1s-1 .45-1 1zm0 18v2c0 .55.45 1 1 1s1-.45 1-1v-2c0-.55-.45-1-1-1s-1 .45-1 1z"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z" transform="scale(-1 1) translate(-24 0)"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10"/><path d="M20.49 15a9 9 0 0 1-14.85 3.36L1 14"/></svg>',
  swap: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6V3L8 7l4 4V8c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 17.03 20 15.57 20 14c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 9.74C4.46 10.97 4 12.43 4 14c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>',
  cart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18c-1.1 0-1.99.9-1.99 2S5.9 22 7 22s2-.9 2-2-.9-2-2-2zM1 2v2h2l3.6 7.59-1.35 2.45c-.16.28-.25.61-.25.96 0 1.1.9 2 2 2h12v-2H7.42c-.14 0-.25-.11-.25-.25l.03-.12.9-1.63h7.45c.75 0 1.41-.41 1.75-1.03l3.58-6.49c.08-.14.12-.31.12-.48 0-.55-.45-1-1-1H5.21l-.94-2H1z"/></svg>',
  link: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z"/></svg>',
  retake: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>',
  shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3zm-1.06 13.54L7.4 12l1.41-1.41 2.12 2.12 4.24-4.24 1.42 1.41-5.65 5.66z"/></svg>',
  sun: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>',
};

let H = null;   // components.h, set on first use
const hh = (ctx) => (H ||= ctx.components.h);

export function icon(ctx, name, cls = 'c-ico') {
  return hh(ctx)('span', { class: cls, 'aria-hidden': 'true', html: ICONS[name] || '' });
}

/** The white site header: back to the store · the OOO logo · a spacer (hidden inside the store's iframe, as before). */
export function siteHeader(ctx) {
  const h = hh(ctx);
  const store = ctx.params.store || STORE_URL;
  const logo = h('img', { src: LOGO, alt: 'ooo', width: 500, height: 500, decoding: 'async' });
  if (ctx.flags.embed && ctx.services.bridge?.embedded) {
    // inside the store's iframe (embed/loader.js): the corner button closes the room and the customer is back on the
    // very store page they came from — nothing navigates away
    const close = () => { ctx.services.stage.stopCamera('exit'); ctx.services.bridge.close(); };
    return h('header', { class: 'c-site' },
      h('div', { class: 'c-site__in' },
        h('button', { class: 'c-site__back', type: 'button', i18nAria: 'c.close', html: ICONS.close, on: { click: close } }),
        h('div', { class: 'c-site__logo', 'aria-label': "Triple O's" }, logo),
        h('div', { class: 'c-site__spacer', 'aria-hidden': 'true' })));
  }
  return h('header', { class: 'c-site' },
    h('div', { class: 'c-site__in' },
      h('a', { class: 'c-site__back', href: store, target: '_top', rel: 'noopener', i18nAria: 'c.store', html: ICONS.store }),
      h('a', { class: 'c-site__logo', href: store, target: '_top', rel: 'noopener', 'aria-label': "Triple O's" }, logo),
      h('div', { class: 'c-site__spacer', 'aria-hidden': 'true' })));
}

/** The screen header: a round back button · the title · a spacer. */
export function screenHeader(ctx, { title, onBack = null }) {
  const h = hh(ctx);
  const back = onBack
    ? h('button', { class: 'c-back', type: 'button', i18nAria: 'c.back', html: ICONS.back, on: { click: onBack } })
    : h('div', { class: 'c-head__spacer', 'aria-hidden': 'true' });
  return h('div', { class: 'c-head' }, back, h('h1', { class: 'c-head__title', i18n: title }), h('div', { class: 'c-head__spacer', 'aria-hidden': 'true' }));
}

export function footer(ctx) {
  const h = hh(ctx);
  return h('footer', { class: 'c-foot' },
    h('div', { class: 'c-foot__ver', lang: 'en', dir: 'ltr', text: UI_VERSION }),
    h('p', { class: 'c-foot__text' }, h('span', { i18n: 'c.rights' }), h('span', { class: 'c-foot__sep', text: '|', 'aria-hidden': 'true' }),
      h('span', {}, h('bdi', { text: '2026' }), ' ', h('span', { i18n: 'c.brand' }))));
}

/**
 * Lay the ONE live stage (#stage: video, try-on canvas, instruments) exactly over `slot`, a box in the screen's own
 * flow. The screen is transparent around it, so the stage shows through; the stage keeps its own ResizeObserver, so a
 * new box size re-fits the video and re-sizes every overlay. Follows scrolling and screen transitions frame by frame.
 */
export function dockStage(ctx, slot) {
  const el = ctx.regions.stage, app = ctx.regions.app;
  el.classList.add('is-docked');
  let raf = 0, last = '', alive = true;
  const sync = () => {
    if (!alive) return;
    raf = requestAnimationFrame(sync);
    if (!slot.isConnected) return;
    const r = slot.getBoundingClientRect(), A = app.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const key = `${Math.round(r.left - A.left)}|${Math.round(r.top - A.top)}|${Math.round(r.width)}|${Math.round(r.height)}`;
    if (key === last) return;
    last = key;
    el.style.left = `${Math.round(r.left - A.left)}px`; el.style.top = `${Math.round(r.top - A.top)}px`;
    el.style.width = `${Math.round(r.width)}px`; el.style.height = `${Math.round(r.height)}px`;
    el.style.setProperty('--dock-w', `${Math.round(r.width)}px`);
  };
  sync();
  return function undock() {
    alive = false; cancelAnimationFrame(raf);
    el.classList.remove('is-docked');
    for (const k of ['left', 'top', 'width', 'height']) el.style[k] = '';
    el.style.removeProperty('--dock-w');
  };
}

/** The shape word for the banner («وجهك بيضاوي»). A beard never reads as "triangle" (01b D6.4): then the engine's title. */
export function shapeText(ctx, analysis) {
  const s = analysis?.shape;
  if (!s || s.unknown) return null;
  if (s.primary === 'triangle' && analysis.face?.title?.[ctx.lang]) return analysis.face.title[ctx.lang];
  const key = `c.shape.${s.primary}`;
  return ctx.i18n.has(key) ? ctx.t(key) : (analysis.face?.title?.[ctx.lang] || null);
}

/**
 * The classic match words, from the ENGINE's own decisions (never a UI score):
 *  perfect = the engine's first pick · high = its other picks · neutral = frames that pass every engine gate but were
 *  not picked · avoid = frames the engine rejects for this face (size or another gate).
 */
export function matchClass(rec, frameId, scored) {
  // a colour twin (the same model and size in another colour, its own product: Gold O's / Otto Lens) shares the verdict
  const twin = (x, size) => !!scored?.modelId && x.modelId === scored.modelId && !!size && size === scored.fit?.sizeLabel;
  const pick = (rec?.picks || []).find((p) => p.frameId === frameId) || (rec?.picks || []).find((p) => twin(p, p.fit?.sizeLabel));
  if (pick) return pick.slot === 1 ? 'perfect' : 'high';
  if ((rec?.closest || []).some((c) => c.frameId === frameId || twin(c, c.sizeLabel))) return 'neutral';
  if (scored && scored.passes === false) return 'avoid';
  if ((rec?.notRecommended || []).some((n) => n.frameId === frameId)) return 'avoid';
  return scored?.passes ? 'neutral' : 'avoid';
}
export const MATCH_BAR = Object.freeze({ perfect: 100, high: 75, neutral: 50, avoid: 25 });

/** Every catalogue frame (one per model), the engine's order first: picks by slot → more → closest → the rest by score. */
export function rankAll(analysis, engine, prefs = {}) {
  const rec = analysis?.recommendation;
  const cat = (engine.CATALOG || []).filter((f) => !f.demo || engine.CATALOG.every((x) => x.demo));
  const seen = new Set(), out = [];
  const push = (id, colorwayId = null) => {
    const f = engine.catalog.frameById(id); if (!f || seen.has(f.modelId || f.id)) return;
    seen.add(f.modelId || f.id);
    const cw = colorwayId || colourwayOf(f, null)?.id;
    const sc = scoredFor(analysis, f.id, cw, engine, prefs);
    out.push({ frame: f, colorwayId: cw, scored: sc, match: matchClass(rec, f.id, sc) });
  };
  for (const p of [...(rec?.picks || [])].sort((a, b) => a.slot - b.slot)) push(p.frameId, p.colorwayId);
  for (const m of rec?.moreDetail || []) push(m.frameId, m.colorwayId);
  for (const id of rec?.more || []) push(id);
  for (const c of rec?.closest || []) push(c.frameId, c.colorwayId);
  // the frames the engine did not list: a colour twin of the product the customer came from stands for its model
  const came = prefs?.cameFor != null && prefs.cameFor !== '' ? String(engine.catalog.frameIdForProduct?.(prefs.cameFor, cat) ?? prefs.cameFor) : null;
  const notCame = new Set(came && cat.some((f) => f.id === came) ? (engine.catalog.colourTwins?.(came, cat) ?? []).map((f) => f.id) : []);
  const rest = cat.filter((f) => !seen.has(f.modelId || f.id) && !notCame.has(f.id)).map((f) => {
    const cw = colourwayOf(f, null)?.id;
    return { f, cw, sc: scoredFor(analysis, f.id, cw, engine, prefs) };
  }).sort((a, b) => (b.sc?.passes ? 1 : 0) - (a.sc?.passes ? 1 : 0) || (b.sc?.score ?? b.sc?.fit?.pFit ?? 0) - (a.sc?.score ?? a.sc?.fit?.pFit ?? 0));
  for (const r of rest) push(r.f.id, r.cw);
  return out;
}

/** The product photo of a real frame (its transparent front), or null for a parametric demo frame. */
export function productImage(frame) {
  return frame?.geometry?.kind === 'image' ? frame.geometry.front : null;
}
