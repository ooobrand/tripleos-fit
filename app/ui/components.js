/**
 * app/ui/components.js — DOM / SVG builders shared by every screen (docs/03 §5 as updated by docs/03a).
 * Every brand O is a slit O (.o with exactly two <i>, 03a §2.1). Copy always comes from app/i18n.js keys,
 * bound with data-i18n so a language / له-لها switch re-translates in place (refreshI18n).
 * Contract and examples: docs/04-ui-contract.md §6.
 */
import { OOO, oStroke, markPaths, signatureGeometry, regMark, oHalves, personaPoints, circlePoints, morphPoints, closedPath,
  yourOPoints, reticleFromEyes, reticleView, reticleTarget, bezelTickHidden, PERSONA_SHAPES } from './ooo.js';
import { t, bind, fmt, getLang, esc, num, has } from '../i18n.js';

export { OOO, oStroke, markPaths, oHalves, personaPoints, circlePoints, morphPoints, closedPath, yourOPoints,
  reticleFromEyes, reticleView, reticleTarget, bezelTickHidden, PERSONA_SHAPES };

const SVGNS = 'http://www.w3.org/2000/svg';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const reducedMotion = () => (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  || (typeof document !== 'undefined' && document.documentElement.classList.contains('is-less-motion'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Next paint (double rAF) with a timer fallback where rAF is throttled (hidden panes, some headless runners). */
export function afterPaint(fn, fallbackMs = 60) {
  let done = false; const go = () => { if (done) return; done = true; clearTimeout(tm); fn(); };
  const tm = setTimeout(go, fallbackMs);
  requestAnimationFrame(() => requestAnimationFrame(go));
}
const raf = () => new Promise((r) => afterPaint(r, 34));

// ═════════════════════════════════════════════════════════════════════════════════════════════
// DOM helpers
// ═════════════════════════════════════════════════════════════════════════════════════════════
/**
 * h(tag, props, ...children)
 * props: class · style (string|object; '--x' custom props ok) · dataset · on:{event:fn} · i18n:'key'|[key,vars]
 *        i18nAria:'key'|[key,vars] · text · html · ref(fn) · any other key → attribute (false/null skip, true → "")
 */
export function h(tag, props = {}, ...children) {
  const el = typeof tag === 'string' ? document.createElement(tag) : tag;
  applyProps(el, props);
  append(el, children);
  return el;
}
export function svg(tag, props = {}, ...children) {
  const el = document.createElementNS(SVGNS, tag);
  applyProps(el, props, true);
  append(el, children);
  return el;
}
function applyProps(el, props, isSvg = false) {
  if (!props) return;
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class' || k === 'className') { if (isSvg) el.setAttribute('class', v); else el.className = v; }
    else if (k === 'style') {
      if (typeof v === 'string') el.style.cssText = v;
      else for (const [sk, sv] of Object.entries(v)) { if (sv == null) continue; if (sk.startsWith('--')) el.style.setProperty(sk, String(sv)); else el.style[sk] = sv; }
    } else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (k === 'i18n') { const [key, vars] = Array.isArray(v) ? v : [v]; if (key) bind(el, key, vars); }
    else if (k === 'i18nAria') { const [key, vars] = Array.isArray(v) ? v : [v]; if (key) bind(el, key, vars, { attr: 'aria' }); }
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'ref') v(el);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
/** Restart a CSS animation class on an element; resolves after `ms`. */
export async function pulseClass(el, cls, ms) {
  if (!el) return;
  el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  await wait(ms); el.classList.remove(cls);
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// The O (03a §1.7 A) · the mark · the signature · loaders · attention
// ═════════════════════════════════════════════════════════════════════════════════════════════
/** One slit O. axis 'h' = eye O (default), 'v' = midline O. */
export function oEl({ D = 20, axis = 'h', solid = false, off = false, p = null, q = null, cls = '', tag = 'span', style = {} } = {}) {
  const el = h(tag, { class: `o${axis === 'v' ? ' o--v' : ''}${solid ? ' is-solid' : ''}${off ? ' is-off' : ''}${cls ? ` ${cls}` : ''}`,
    style: { '--D': typeof D === 'number' ? `${D}px` : D, ...(p != null ? { '--p': p } : {}), ...(q != null ? { '--q': q } : {}), ...style },
    'aria-hidden': 'true' });
  el.append(document.createElement('i'), document.createElement('i'));
  return el;
}
/** The mark (UI instance, H V H). ordered:true follows reading direction (header progress). */
export function markEl({ D = 20, cls = '', label = true, ordered = false, solid = false } = {}) {
  const el = h('span', { class: `ooo${ordered ? ' ooo--ordered' : ''}${cls ? ` ${cls}` : ''}`, style: { '--D': typeof D === 'number' ? `${D}px` : D } });
  if (label) { el.setAttribute('role', 'img'); bind(el, 'a11y.brand', null, { attr: 'aria' }); } else el.setAttribute('aria-hidden', 'true');
  el.append(oEl({ D, solid }), oEl({ D, axis: 'v', solid }), oEl({ D, solid }));
  for (const o of el.children) o.style.removeProperty('--D');       // inherit --D from the mark
  return el;
}
/** The mark as filled SVG paths (no ids; safe to inline any number of times). reg adds the ® (signature, D ≥ 40). */
export function markSVG({ D = 100, reg = false, cls = '', label = true } = {}) {
  const g = signatureGeometry(100);
  const box = reg ? g.viewBox : `0 0 ${num(g.width, 3)} 100`;
  const el = svg('svg', { class: `ooo-svg${cls ? ` ${cls}` : ''}`, viewBox: box, width: num(OOO.aspect * D, 2), height: num((reg ? 1.31 : 1) * D, 2),
    ...(label ? { role: 'img', 'aria-label': t('a11y.brand') } : { 'aria-hidden': 'true' }) });
  for (const d of g.paths) el.append(svg('path', { d }));
  if (reg) el.append(regGlyph(100));
  return el;
}
/** The ® of assets/brand/ooo-mark-r.svg in master units (D 100): ring r 6, stroke 1, centred at regMark(100). */
const REG100 = regMark(100);
function regGlyph() {
  const gg = svg('g', { fill: 'none', stroke: 'currentColor', 'stroke-width': 1, transform: `translate(${num(REG100.cx, 3)} ${num(REG100.cy, 3)})` });
  gg.append(svg('circle', { cx: 0, cy: 0, r: 6 }),
    svg('path', { d: 'M-2 3.2V-3.1H0.35A1.525 1.525 0 0 1 0.35 -0.05H-2M-0.1 -0.05L2.2 3.2', 'stroke-linejoin': 'miter' }));
  return gg;
}
/**
 * The signature (DOM O's so it can draw + blink, plus the ® as a tiny SVG that fades in; 03a §1.4 / §4.4).
 * Never below D 40 (use markEl without ® there).
 */
export function signatureEl({ D = 70, cls = '' } = {}) {
  const mark = markEl({ D, label: false });
  const r = OOO.reg, size = r.d * D;                  // ® outer Ø 0.13 D (ring r 6 + stroke 1, master units)
  const regSvg = svg('svg', { class: 'ooo-sig__reg', viewBox: `${num(REG100.cx - 6.5, 3)} ${num(REG100.cy - 6.5, 3)} 13 13`, width: num(size, 2), height: num(size, 2), 'aria-hidden': 'true' });
  regSvg.append(regGlyph());
  regSvg.style.left = `${num(2 * OOO.pitch * D + D / 2 + r.dx * D - size / 2, 2)}px`;
  regSvg.style.top = `${num(D / 2 + r.dy * D - size / 2, 2)}px`;
  const el = h('span', { class: `ooo-sig${cls ? ` ${cls}` : ''}`, role: 'img', style: { '--D': `${D}px` } }, mark, regSvg);
  bind(el, 'a11y.brand', null, { attr: 'aria' });
  el.mark = mark; el.reg = regSvg;
  return el;
}
/** First Look (03a §4.4): conic draw per O, 140 ms stagger in reading order, ® at 640 ms, Blink at 700 ms. */
export async function firstLook(sigOrMark, { returning = false } = {}) {
  const mark = sigOrMark.mark || sigOrMark;
  const os = [...mark.querySelectorAll('.o')];
  const reg = sigOrMark.reg;
  const houdini = typeof CSS !== 'undefined' && CSS.registerProperty !== undefined;
  if (returning || reducedMotion() || !houdini) {
    mark.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: returning ? 400 : 200, easing: 'ease-out', fill: 'both' });
    reg?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: returning ? 400 : 200, fill: 'both' });
    if (returning && !reducedMotion()) { await wait(400); blink(mark); }
    return;
  }
  const order = getLang() === 'ar' ? [...os].reverse() : os;         // the mark is LTR; reading order flips in AR
  order.forEach((o, i) => { o.style.animationDelay = `${i * 140}ms`; o.classList.add('is-drawing'); });
  if (reg) { reg.style.opacity = '0'; reg.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 640, fill: 'forwards' }); }
  await wait(820);
  os.forEach((o) => { o.classList.remove('is-drawing'); o.style.animationDelay = ''; });
  if (reg) reg.style.opacity = '1';
  blink(mark);
}
/** Blink (03a §4.4): eye O's close and reopen once, 270 ms. O2 never blinks. */
export function blink(el) { if (!el || reducedMotion()) return Promise.resolve(); return pulseClass(el, 'is-blinking', 300); }
/** Glint (03a §3.4) on each O of a mark (reading order, 90 ms stagger) or on a single O. */
export async function glint(el, { stagger = 90 } = {}) {
  if (!el || reducedMotion()) return;
  const os = el.classList.contains('o') ? [el] : [...el.querySelectorAll('.o')];
  const order = getLang() === 'ar' ? os.reverse() : os;
  order.forEach((o, i) => setTimeout(() => pulseClass(o, 'is-glint', 620), i * stagger));
  await wait(order.length * stagger + 620);
}
/** Off-Register attention O (03a §2.3). slip:true animates the Slip in (360 ms) with the [30,80,30] haptic. */
export function offRegisterEl({ D = 48, slip: doSlip = true, cls = '' } = {}) {
  const el = oEl({ D, cls });
  if (doSlip && !reducedMotion()) afterPaint(() => { el.classList.add('is-off'); haptic([30, 80, 30]); });
  else { el.classList.add('is-off'); haptic([30, 80, 30]); }
  return el;
}
export function slip(o) { o.classList.remove('is-reregister'); o.classList.add('is-off'); haptic([30, 80, 30]); }
export async function reregister(o) { o.classList.add('is-reregister'); o.classList.remove('is-off'); await wait(reducedMotion() ? 0 : 520); o.classList.remove('is-reregister'); }
/** Tri-Turn loader (03a §4.3), bone, role=status. */
export function triTurn({ D = 16, cls = '' } = {}) {
  const el = markEl({ D, label: false, cls: `tri-turn${cls ? ` ${cls}` : ''}` });
  el.removeAttribute('aria-hidden'); el.setAttribute('role', 'status'); bind(el, 'a11y.loading', null, { attr: 'aria' });
  return el;
}
/** Spinner: one H O turning 360° / 1200 ms (cap loading, portal placeholders, S9 card render). */
export function spinnerEl({ D = 20 } = {}) { const el = oEl({ D, cls: 'is-spinning' }); el.setAttribute('role', 'status'); el.removeAttribute('aria-hidden'); bind(el, 'a11y.loading', null, { attr: 'aria' }); return el; }

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Icons (03 §3.8.6 wrapper + 03a §4.8 slit keys; butt caps on slit arcs)
// ═════════════════════════════════════════════════════════════════════════════════════════════
const KEY_H = '<path stroke-linecap="butt" d="M2.32 9.5A10 10 0 0 1 21.68 9.5M2.32 14.5A10 10 0 0 0 21.68 14.5"/>';
const KEY_V = '<path stroke-linecap="butt" d="M9.5 2.32A10 10 0 0 0 9.5 21.68M14.5 2.32A10 10 0 0 1 14.5 21.68"/>';
export const ICONS = Object.freeze({
  close: `${KEY_H}<path d="M8.5 8.5l7 7M15.5 8.5l-7 7"/>`,
  stop: `${KEY_H}<rect x="8.5" y="8.5" width="7" height="7" rx="1.5" fill="currentColor" stroke="none"/>`,
  compare: `${KEY_V}<path d="M9.5 3.09A9.25 9.25 0 0 0 9.5 20.91Z" fill="currentColor" stroke="none"/>`,
  snap: `${KEY_H}<circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none"/>`,
  bag: '<path stroke-linecap="butt" d="M4.77 12A7.5 7.5 0 0 1 19.23 12M4.77 16A7.5 7.5 0 0 0 19.23 16"/><path d="M8.5 7.4a3.5 3.5 0 0 1 7 0"/>',
  share: '<circle cx="6" cy="12" r="3"/><circle cx="17" cy="6.5" r="3"/><circle cx="17" cy="17.5" r="3"/><path d="M8.7 10.6l5.6-2.8M8.7 13.4l5.6 2.8"/>',
  soundOn: '<circle cx="9" cy="12" r="5"/><path d="M16 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  soundOff: '<circle cx="9" cy="12" r="5"/><path d="M16 9l5 6M21 9l-5 6"/>',
  sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  optical: '<circle cx="6.5" cy="13" r="4.5"/><circle cx="17.5" cy="13" r="4.5"/><path d="M11 12.6q1-1.2 2 0"/>',
  why: `${KEY_H}<path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7"/><circle cx="12" cy="17" r=".9" fill="currentColor" stroke="none"/>`,
  caliper: '<circle cx="4" cy="12" r="2.5"/><circle cx="20" cy="12" r="2.5"/><path d="M6.5 12h11"/>',
  back: `${KEY_H}<path d="M13.5 8l-4 4 4 4"/>`,          // directional: mirrored in RTL (.icon--dir)
  collapse: `${KEY_H}<path d="M8 10.5l4 4 4-4"/>`,
  chevron: '<path d="M10 7l5 5-5 5"/>',                  // directional
  check: `${KEY_H}<path d="M8 12.2l2.6 2.6L16 9.4"/>`,
});
const DIRECTIONAL = new Set(['back', 'chevron', 'why']);
export function icon(name, { size = 24, cls = '' } = {}) {
  const el = svg('svg', { class: `icon${size !== 24 ? ` icon--${size}` : ''}${DIRECTIONAL.has(name) ? ' icon--dir' : ''}${cls ? ` ${cls}` : ''}`,
    viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true', focusable: 'false' });
  el.innerHTML = ICONS[name] || '';
  return el;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Buttons (03 §5.1–5.4 + 03a §4.2)
// ═════════════════════════════════════════════════════════════════════════════════════════════
/**
 * Primary O-Pill with the Rolling Cap. label = copy key (or [key, vars] / { html }). At most ONE per viewport (03a §7).
 * Taps are single-flight (docs/05 X-05): the pill turns busy SYNCHRONOUSLY in the click, before the handler awaits
 * anything, and a second tap while busy does nothing. A handler that keeps it busy calls setBusy(btn, true) itself.
 * inert:true → aria-disabled (it stays focusable and announced); a tap then calls onDisabled (e.g. show why).
 */
export function oPill({ label, vars, compact = false, onClick, onDisabled = null, inert = false, cls = '', disabled = false, type = 'button' } = {}) {
  const cap = h('span', { class: 'o-btn__cap', 'aria-hidden': 'true' }, oEl({ D: compact ? 14 : 18 }));
  const handle = svg('svg', { class: 'o-btn__handle', viewBox: '-20 -20 40 40', 'aria-hidden': 'true' });
  handle.append(svg('path', { d: 'M-4.5 -6.6a4.5 4.5 0 0 1 9 0' }));
  cap.append(handle);
  const lab = h('span', { class: 'o-btn__label' });
  if (label && typeof label === 'object' && 'html' in label) lab.innerHTML = label.html; else if (label) bind(lab, Array.isArray(label) ? label[0] : label, Array.isArray(label) ? label[1] : vars);
  const btn = h('button', { class: `o-btn${compact ? ' o-btn--compact' : ''}${cls ? ` ${cls}` : ''}`, type, disabled }, cap, lab);
  btn.addEventListener('click', (e) => {
    if (btn.getAttribute('aria-disabled') === 'true') { e.preventDefault(); onDisabled?.(e, btn); return; }
    if (btn._inflight || btn.getAttribute('aria-busy') === 'true') { e.preventDefault(); return; }
    if (!onClick) return;
    btn._inflight = true; btn.setAttribute('aria-busy', 'true');
    let r;
    try { r = onClick(e, btn); } catch (err) { btn._inflight = false; if (!btn._held) btn.removeAttribute('aria-busy'); throw err; }
    Promise.resolve(r).catch(() => {}).then(() => { btn._inflight = false; if (!btn._held) btn.removeAttribute('aria-busy'); });
  });
  btn.cap = cap; btn.label = lab;
  btn.setInert = (on) => { if (on) btn.setAttribute('aria-disabled', 'true'); else btn.removeAttribute('aria-disabled'); };
  if (inert) btn.setInert(true);
  return btn;
}
/** Rolling O (03 §6.2.17 + 03a half-turn snap). Resolves with the cap's final centre (viewport px) for the next Iris. */
export async function rollPill(btn) {
  const cap = btn.cap || btn.querySelector('.o-btn__cap');
  const r = cap.getBoundingClientRect();
  const capW = r.width;
  const travel = Math.max(0, btn.clientWidth - capW - 16);
  const dirSign = getLang() === 'ar' ? -1 : 1;
  const end = { x: r.left + r.width / 2 + dirSign * travel, y: r.top + r.height / 2 };
  if (reducedMotion()) { btn.classList.add('is-rolling'); await wait(120); btn.classList.remove('is-rolling'); return end; }
  const turn = dirSign * Math.round((travel / (Math.PI * capW)) * 2) * 180;
  btn.style.setProperty('--travel', `${travel}px`); btn.style.setProperty('--turn', `${turn}deg`);
  btn.classList.add('is-rolling');
  await wait(300);                      // the next Iris starts at 300 ms from the cap's final centre
  return end;
}
export function resetPill(btn) { btn.classList.remove('is-rolling', 'is-bag'); btn.style.removeProperty('--travel'); btn.style.removeProperty('--turn'); setBusy(btn, false); }
/** Loading state: the cap becomes the Spinner, the label dims to 60 %, aria-busy. An explicit busy is HELD until cleared. */
export function setBusy(btn, busy) {
  if (!btn) return;
  btn._held = !!busy;
  if (busy) btn.setAttribute('aria-busy', 'true'); else { btn._inflight = false; btn.removeAttribute('aria-busy'); }
}
/** Bag Roll (03 §6.2.25 + 03a §4.2): cap rolls, scales .8, the handle arc draws → the bag icon; label → s8.inBag. */
export async function bagRoll(btn, { labelKey = 's8.inBag' } = {}) {
  setBusy(btn, false);
  await rollPill(btn);
  btn.classList.add('is-bag');
  haptic([8]); sound.play('bag');
  await wait(reducedMotion() ? 0 : 260);
  btn.classList.remove('is-rolling');
  bind(btn.label, labelKey);
}
export function ringBtn({ label, vars, compact = false, onClick, smoked = false, cls = '', iconName = null } = {}) {
  const btn = h('button', { class: `ring-btn${compact ? ' ring-btn--compact' : ''}${smoked ? ' smoked' : ''}${cls ? ` ${cls}` : ''}`, type: 'button' },
    iconName ? icon(iconName, { size: 20 }) : null, h('span', { i18n: [label, vars] }));
  if (onClick) btn.addEventListener('click', (e) => onClick(e, btn));
  return btn;
}
export function textLink({ label, vars, onClick, href = null, cls = '' } = {}) {
  const el = href ? h('a', { class: `text-link${cls ? ` ${cls}` : ''}`, href, target: '_blank', rel: 'noopener', i18n: [label, vars] })
    : h('button', { class: `text-link${cls ? ` ${cls}` : ''}`, type: 'button', i18n: [label, vars] });
  if (onClick) el.addEventListener('click', (e) => onClick(e, el));
  return el;
}
/** Icon O-button: 44 visual in a 48 hit area; label = a11y copy key. */
export function iconBtn({ iconName, label, vars, onClick, smoked = false, hero = false, pressed = null, cls = '' } = {}) {
  const btn = h('button', { class: `icon-btn${smoked ? ' smoked' : ''}${hero ? ' icon-btn--hero' : ''}${cls ? ` ${cls}` : ''}`, type: 'button', i18nAria: [label, vars],
    ...(pressed != null ? { 'aria-pressed': String(!!pressed) } : {}) }, iconName ? icon(iconName) : null);
  if (onClick) btn.addEventListener('click', (e) => onClick(e, btn));
  return btn;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Chips (03 §5.5 + 03a §4.7)
// ═════════════════════════════════════════════════════════════════════════════════════════════
/**
 * Guidance chip (over video): ONE visible; a condition must hold 400 ms before it shows; minimum dwell 1200 ms;
 * swap motion; polite live announcements at most one per 2000 ms (03 §5.5).
 * set(key|null, vars) is cheap to call every frame.
 */
export function guidanceChip({ announce: say = announce, holdMs = 400, dwellMs = 1200, throttleMs = 2000, iconFor = null } = {}) {
  const host = h('div', { class: 'g-chip-host' });
  let shown = null, shownAt = -1e9, pend = { key: null }, pendSig = 'null', pendAt = 0, timer = 0, lastSaid = -1e9, destroyed = false;
  const sig = (key, vars) => `${key}|${vars ? JSON.stringify(vars) : ''}`;
  const now = () => performance.now();
  async function apply() {
    if (destroyed) return;
    const next = pend;
    if (shown && next.key === shown.key) {           // same chip, new vars (e.g. a live cm value): update in place
      if (next.vars) bind(shown.el.querySelector('.g-chip__text'), next.key, next.vars);
      shown.vars = next.vars; return;
    }
    const old = shown;
    if (old) { old.el.classList.remove('is-in'); old.el.classList.add('is-out'); setTimeout(() => old.el.remove(), 120); shown = null; }
    if (!next.key) { shown = null; shownAt = now(); return; }
    const el = h('div', { class: 'g-chip smoked is-in' }, iconFor ? iconFor(next.key) : oEl({ D: 20 }), h('span', { class: 'g-chip__text', i18n: [next.key, next.vars] }));
    await wait(old ? 120 : 0);
    if (destroyed || pend !== next) return;
    host.append(el);
    shown = { key: next.key, vars: next.vars, el }; shownAt = now();
    if (now() - lastSaid >= throttleMs) { lastSaid = now(); say(t(next.key, next.vars)); }
  }
  function schedule() {
    clearTimeout(timer);
    const due = Math.max(pendAt + holdMs, shownAt + dwellMs);
    timer = setTimeout(apply, Math.max(0, due - now()));
  }
  return {
    el: host,
    set(key, vars) {
      const s = sig(key, vars);
      if (s === pendSig) return;
      const sameKey = pend.key === key;
      pend = { key: key || null, vars }; pendSig = s;
      if (!sameKey) pendAt = now();
      if (shown && key === shown.key) { apply(); return; }
      schedule();
    },
    get current() { return shown ? shown.key : null; },
    clear() { this.set(null); },
    destroy() { destroyed = true; clearTimeout(timer); host.remove(); },
  };
}
/** Tally / stop chip with the rec pip (03a §2.4): the only chromatic colour in the chrome. */
export function tallyChip({ onStop, onStart } = {}) {
  const pip = h('span', { class: 'tally__pip', 'aria-hidden': 'true' });
  const label = h('span', { class: 'tally__label', i18n: 'chrome.tally.off' });
  const chip = h('span', { class: 'tally__chip smoked' }, pip, label, icon('stop', { size: 14 }));
  const el = h('button', { class: 'tally', type: 'button', i18nAria: 'a11y.tally.off' }, chip);
  let live = false;
  el.addEventListener('click', () => (live ? onStop?.() : onStart?.()));
  const api = { el, get live() { return live; },
    set(v) { live = !!v; el.classList.toggle('is-live', live); bind(label, live ? 'chrome.tally' : 'chrome.tally.off'); bind(el, live ? 'a11y.tally.on' : 'a11y.tally.off', null, { attr: 'aria' }); } };
  api.set(false);
  return api;
}
/** Exclusive toggle chips (له / لها, filters). Tapping the selected chip again deselects it (allowNone). */
export function choiceChips({ options, value = null, onChange, allowNone = true, labelKey = null } = {}) {
  const el = h('div', { class: 'cluster', role: 'group', ...(labelKey ? { i18nAria: labelKey } : {}) });
  let cur = value;
  const btns = options.map((o) => {
    const b = h('button', { class: 'choice-chip', type: 'button', 'aria-pressed': String(o.value === cur), i18n: o.label });
    b.addEventListener('click', () => { const next = cur === o.value && allowNone ? null : o.value; api.set(next); onChange?.(next); });
    el.append(b); return b;
  });
  const api = { el, get value() { return cur; },
    set(v) { cur = v; options.forEach((o, i) => btns[i].setAttribute('aria-pressed', String(o.value === cur))); } };
  return api;
}
/** Fit badge from the ENGINE's claim (01b D14): 'fits' → «على مقاسك», 'likely' → «غالبًا على مقاسك» dashed, else none. */
export function fitBadge(claim) {
  if (claim !== 'fits' && claim !== 'likely') return null;
  return h('span', { class: `fit-badge${claim === 'likely' ? ' fit-badge--likely' : ''}` }, icon('caliper', { size: 16 }), h('span', { i18n: claim === 'fits' ? 's6.fit' : 's6.fitLikely' }));
}
/** S3 check row item: 16 px H O — failing hollow text-2, passing Solid text-1 (03a §4.7). */
export function checkItem({ label, pass = false, value = null } = {}) {
  const o = oEl({ D: 16 });
  const val = h('span', { class: 'check-item__val' });
  const el = h('span', { class: 'check-item' }, o, h('span', { i18n: label }), val);
  const api = { el, set({ pass: p = pass, value: v } = {}) {
    el.classList.toggle('is-pass', !!p); o.classList.toggle('is-solid', !!p);
    if (v == null) { val.textContent = ''; val.hidden = true; } else { val.hidden = false; val.innerHTML = typeof v === 'object' ? v.html : esc(v); }
  } };
  api.set({ pass, value });
  return api;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Persona glyphs (03 §3.5) and "Your O" (03 §3.6) — with the V-slit band (03a §2.2)
// ═════════════════════════════════════════════════════════════════════════════════════════════
const bandMask = (halfFrac) => `linear-gradient(90deg, #000 calc(50% - ${halfFrac}%), #0000 0 calc(50% + ${halfFrac}%), #000 0)`;
/** Persona glyph in a `size` px box. The V band |x| < OOO.slit glyph units (height −1…1, band = slit ratio × height) is cut by a CSS mask. */
export function personaGlyph({ id, size = 56, stroke = 1.5, cls = '' } = {}) {
  const pad = 1.25, vb = `${-pad} ${-pad} ${2 * pad} ${2 * pad}`;
  const unit = size / (2 * pad);
  const el = svg('svg', { class: `glyph${cls ? ` ${cls}` : ''}`, viewBox: vb, width: size, height: size, 'aria-hidden': 'true',
    style: `--glyph-sw-sel:${num(2 / unit, 4)};` });
  el.append(svg('path', { d: closedPath(personaPoints(id), 1), 'stroke-width': num(stroke / unit, 4) }));
  if (id === 'moon') el.append(svg('circle', { r: 1.18, 'stroke-width': num((stroke * 0.5) / unit, 4), opacity: 0.5 }));
  const m = bandMask(num((OOO.slit / (2 * pad)) * 100, 3));
  el.style.webkitMask = m; el.style.mask = m;
  return el;
}
/**
 * "Your O": the personal contour (engine measure.faceContour → contour64) drawn `height` px tall, brass, with the
 * V band |x| < (OOO.slit / 2) × height. morph(t) runs the Contour Morph from the 64-point circle (t 0 → 1).
 */
export function yourO({ contour, height = 150, stroke = 1.5, cls = '' } = {}) {
  const pts = yourOPoints(contour);
  if (!pts) return null;
  const pad = 0.62;
  const el = svg('svg', { class: `your-o${cls ? ` ${cls}` : ''}`, viewBox: `${-pad} ${-pad} ${2 * pad} ${2 * pad}`,
    width: num(height * 2 * pad, 1), height: num(height * 2 * pad, 1), 'aria-hidden': 'true' });
  const path = svg('path', { d: closedPath(pts), 'stroke-width': num(stroke / height, 5) });
  el.append(path);
  const m = bandMask(num((OOO.slit / 2 / (2 * pad)) * 100, 3));
  el.style.webkitMask = m; el.style.mask = m;
  const circle = circlePoints(64, 0.5);
  return { el, points: pts,
    morph(tt) { const k = Math.max(0, Math.min(1, tt)); path.setAttribute('d', closedPath(morphPoints(circle, pts, k))); },
    /** JS-driven Contour Morph (03 §6.2.12): 600 ms ease-couture (CSS `d` animation is not used: Safari). */
    async play(ms = 600) {
      if (reducedMotion()) { this.morph(1); return; }
      const ease = (x) => 1 - (1 - x) ** 4; const t0 = performance.now();
      for (;;) { const k = Math.min(1, (performance.now() - t0) / ms); this.morph(ease(k)); if (k >= 1) break; await raf(); }
    } };
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Cards (03 §5.6)
// ═════════════════════════════════════════════════════════════════════════════════════════════
/** Frame name: Arabic part in Reem Kufi + the Latin N° part in Instrument Serif italic inside <bdi> (03 S7). */
export function frameName(nameObj, { lang = getLang() } = {}) {
  const s = (nameObj && (nameObj[lang] || nameObj.en || nameObj.ar)) || '';
  const m = /^(.*?)(\s*N°\s*\d+.*)?$/.exec(s);
  return h('span', { class: 'frame-name' }, h('span', { class: lang === 'ar' ? 'frame-name__ar' : 'frame-name__lat' }, m[1].trim()),
    m[2] ? ' ' : null, m[2] ? h('bdi', { dir: 'ltr', class: 'frame-name__lat', text: m[2].trim() }) : null);
}
/** Rail frame card. art: an element (canvas/svg) drawn by the caller with render/frames.js. fitAt 0…1 = position of the mini tick. */
export function frameCard({ name, price = null, art = null, fitAt = null, onClick, pressed = false } = {}) {
  const b = h('button', { class: 'frame-card', type: 'button', 'aria-pressed': String(!!pressed) },
    h('span', { class: 'frame-card__art' }, oEl({ D: 'var(--card-w)' }), art),
    h('span', { class: 'frame-card__name' }, name instanceof Node ? name : frameName(name)),
    price != null ? h('span', { class: 'frame-card__price', html: fmt.priceHTML(price) }) : null,
    isNum(fitAt) ? h('span', { class: 'fit-tick', style: { '--at': `${num(Math.max(0, Math.min(1, fitAt)) * 100, 1)}%` }, 'aria-hidden': 'true' }) : null);
  if (onClick) b.addEventListener('click', (e) => onClick(e, b));
  return b;
}
/** Reason row («ليش تناسبك»): title key + body (copy key, engine text object {ar,en}, or {html}). */
export function reasonRow({ title = null, titleVars, body = null, bodyVars, art = null } = {}) {
  const bodyEl = h('p', { class: 'reason-row__body' });
  if (body && typeof body === 'object' && 'html' in body) bodyEl.innerHTML = body.html;
  else if (body && typeof body === 'object' && ('ar' in body || 'en' in body)) bodyEl.innerHTML = numbersToHTML(body[getLang()] ?? body.en);
  else if (body) bind(bodyEl, body, bodyVars);
  return h('div', { class: 'reason-row' }, h('span', { class: 'reason-row__art', 'aria-hidden': 'true' }, oEl({ D: 56, cls: 'o--w1' }), art),
    h('div', {}, title ? h('p', { class: 'reason-row__title', i18n: [title, titleVars] }) : null, bodyEl));
}
/** Engine-authored text (already localised) → HTML with numbers isolated and brass (03 §5.6 reason rows). */
export function numbersToHTML(text) {
  return esc(text ?? '').replace(/[±+⌀−]?\d[\d.,]*(?:(?:\s?[–\-/×□]\s?)[±+⌀−]?\d[\d.,]*)*/g, (m) => `<bdi dir="ltr" class="num">${m}</bdi>`);
}
/**
 * A one-tap question (docs/05 X-01 / X-12): the question, then 2–3 answer chips on one row (44 px targets).
 * onAnswer(value) fires on every choice; the chosen chip stays pressed. note: an optional line shown under it.
 */
export function questionRow({ q, qVars, options, value = null, onAnswer, cls = '', allowNone = false } = {}) {
  const note = h('p', { class: 'q-row__note', hidden: true });
  const chips = choiceChips({ options, value, allowNone, labelKey: q, onChange: (v) => onAnswer?.(v, api) });
  chips.el.classList.add('q-row__opts');
  const el = h('div', { class: `q-row${cls ? ` ${cls}` : ''}` }, h('p', { class: 'q-row__q', i18n: [q, qVars] }), chips.el, note);
  const api = { el, get value() { return chips.value; }, set: (v) => chips.set(v),
    note(key, vars) { if (!key) { note.hidden = true; note.textContent = ''; return; } note.hidden = false; bind(note, key, vars); } };
  return api;
}
/** The inside of a temple arm with its marking «52 □ 18 140» (03 F6 illustration). */
export function templeArm() {
  const s = svg('svg', { class: 'fb-arm', viewBox: '0 0 320 44', 'aria-hidden': 'true' });
  s.append(svg('path', { class: 'fb-arm__body', d: 'M6 14C6 9 10 6 16 6H262C282 6 296 12 306 22C312 28 314 34 314 38H300C298 30 290 24 276 22H16C10 22 6 19 6 14Z' }),
    svg('path', { class: 'fb-arm__hinge', d: 'M6 9V19' }));
  const txt = svg('text', { class: 'fb-arm__txt', x: 40, y: 18.5 }); txt.textContent = '52 □ 18 140';
  s.append(txt);
  return s;
}
/**
 * The three numbers printed inside a temple arm (A □ DBL – TL; 03 F6 ranges). parse: engine catalog.parseFrameMarking
 * (a pasted "52□18-140" is split). value() → { lensWidth, bridge, templeLength? } | null.
 */
export function markingFields({ parse = null, ranges = { lens: [40, 62], bridge: [12, 24], temple: [120, 155] }, initial = null } = {}) {
  const field = (labelKey, [min, max], ph, v0) => {
    const inp = h('input', { class: 'fb-num__in', inputmode: 'numeric', autocomplete: 'off', enterkeyhint: 'next', placeholder: ph, 'aria-label': t(labelKey), maxlength: 12 });
    if (v0 != null) inp.value = String(v0);
    const bad = h('p', { class: 'fb-num__bad', hidden: true }, oEl({ D: 14, off: true }), h('span', { i18n: 'f6.bad' }));
    const el = h('label', { class: 'fb-num' }, h('span', { class: 'fb-num__lab', i18n: labelKey }), inp, bad);
    const value = () => { const v = parseFloat(String(inp.value).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(',', '.')); return Number.isFinite(v) ? v : null; };
    const check = () => { const v = value(); const out = inp.value.trim() !== '' && !(v >= min && v <= max); bad.hidden = !out; inp.setAttribute('aria-invalid', String(out)); return out ? null : v; };
    inp.addEventListener('input', check);
    return { el, inp, check, get v() { const v = value(); return v != null && v >= min && v <= max ? v : null; } };
  };
  const lens = field('s7.size.lens', ranges.lens, '52', initial?.lensWidth), bridge = field('s7.size.bridge', ranges.bridge, '18', initial?.bridge),
    temple = field('s7.size.temple', ranges.temple, '140', initial?.templeLength);
  lens.inp.addEventListener('input', () => {
    const m = parse?.(lens.inp.value);
    if (m && /\D/.test(lens.inp.value.trim())) { lens.inp.value = String(m.lensWidth); bridge.inp.value = String(m.bridge); if (m.templeLength) temple.inp.value = String(m.templeLength); [lens, bridge, temple].forEach((x) => x.check()); }
  });
  const el = h('div', { class: 'fb-nums' }, lens.el, bridge.el, temple.el);
  return { el, inputs: [lens.inp, bridge.inp, temple.inp],
    value: () => (lens.v && bridge.v ? { lensWidth: lens.v, bridge: bridge.v, ...(temple.v ? { templeLength: temple.v } : {}) } : null),
    clear() { for (const x of [lens, bridge, temple]) { x.inp.value = ''; x.check(); } } };
}
export function keyCard({ labelKey = 's5.size', readout = null, meter = null, explainKey = 's5.size.explain', calLine = null, extra = null } = {}) {
  return h('section', { class: 'key-card' },
    h('div', { class: 'key-card__head' }, h('span', { class: 'key-card__label', i18n: labelKey }), meter),
    readout, explainKey ? h('p', { class: 'key-card__explain', i18n: explainKey }) : null, extra, calLine);
}
export function personaCard({ id, selected = false, onClick } = {}) {
  const b = h('button', { class: 'persona-card', type: 'button', 'aria-pressed': String(!!selected) },
    personaGlyph({ id, size: 56 }), h('span', { class: 'persona-card__name', text: t(`persona.${id}`, null, { lang: 'ar' }) }),
    h('span', { class: 'persona-card__en', lang: 'en', text: t(`persona.${id}`, null, { lang: 'en' }) }));
  if (onClick) b.addEventListener('click', () => onClick(id, b));
  return b;
}
/** 7-card persona grid (F6 / override). onChange(id). */
export function personaGrid({ value = null, onChange } = {}) {
  const el = h('div', { class: 'persona-grid', role: 'group' });
  let cur = value;
  const cards = PERSONA_SHAPES.map((id) => personaCard({ id, selected: id === cur, onClick: (pid) => { api.set(pid); onChange?.(pid); } }));
  el.append(...cards);
  const api = { el, get value() { return cur; }, set(v) { cur = v; PERSONA_SHAPES.forEach((id, i) => cards[i].setAttribute('aria-pressed', String(id === v))); } };
  return api;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Read-outs, calipers, confidence (03 §5.10–5.11, §3.7 + 03a §4.7, §10)
// ═════════════════════════════════════════════════════════════════════════════════════════════
/** Hero read-out: value (number or [min,max]) + unit + optional tolerance; spoken form via a11y.readout. */
export function readoutHero({ value, tol = null, labelKey = null, unit = 'mm', decimals = 0, text = null } = {}) {
  const v = text != null ? String(text) : Array.isArray(value) ? fmt.range(value[0], value[1]) : num(value, decimals);
  const el = h('span', { class: 'readout' }, h('bdi', { class: 'readout__v', dir: 'ltr', text: v }),
    unit ? h('span', { class: 'readout__u', i18n: `unit.${unit}` }) : null,
    isNum(tol) ? h('bdi', { class: 'readout__tol', dir: 'ltr', text: fmt.tol(tol) }) : null);
  if (labelKey) el.setAttribute('aria-label', t('a11y.readout', { label: t(labelKey).split(' · ')[0], value: v, tol: isNum(tol) ? num(tol, 1) : '–' }));
  return el;
}
/** "All measurements" as a real <dl> (03 §12.1). rows: [{ labelKey, value, unit='mm', decimals }] — value from the engine. */
export function readoutRows(rows = []) {
  const dl = h('dl', { class: 'readouts' });
  for (const r of rows) {
    if (!isNum(r.value)) continue;
    const [label, code] = t(r.labelKey).split(' · ');
    dl.append(h('div', { class: 'readout-row' },
      h('dt', {}, label, code ? h('span', { class: 'readout-row__code', lang: 'en', text: code }) : null),
      h('dd', {}, h('bdi', { dir: 'ltr', text: `${num(r.value, r.decimals ?? 1)}${r.unit === 'none' ? '' : ` ${t(`unit.${r.unit || 'mm'}`)}`}` }))));
  }
  return dl;
}
/** Calibration line (graft G2) from REAL engine values: frames used and σ. source 'photo' uses s5.ref.photo. */
export function calibrationLine({ frames = null, total = null, tol = null, source = 'live', irisMm = 11.7 } = {}) {
  const el = h('p', { class: 'cal-line' });
  const iris = isNum(irisMm) ? String(Math.round(irisMm * 100) / 100) : '11.7';
  if (source === 'photo') bind(el, 's5.ref.photo', { t: isNum(tol) ? num(tol, 1) : '–', iris });
  else bind(el, 's4.ref', { k: isNum(frames) ? frames : '–', n: isNum(total) ? total : '–', t: isNum(tol) ? num(tol, 1) : '–', iris });
  return el;
}
/**
 * Confidence meter = the ENGINE's SizeConfidence (01b D14: high 3 · medium 2 · low 1 · none → hidden).
 * All bone, including low (03a §10.2: low is honest, not an error). The UI never thresholds a tolerance itself.
 */
export function confidenceMeter({ level, tolMm = null } = {}) {
  const filled = { high: 3, medium: 2, low: 1 }[level];
  if (!filled) return null;
  const mark = markEl({ D: 16, label: false, ordered: true });
  [...mark.children].forEach((o, i) => o.classList.toggle('is-solid', i < filled));
  const key = { high: 's5.conf.high', medium: 's5.conf.med', low: 's5.conf.low' }[level];
  return h('span', { class: 'conf-meter' }, mark, h('span', { class: 'conf-meter__text', i18n: key }),
    isNum(tolMm) ? h('span', { class: 'conf-meter__tol', html: numbersToHTML(`${fmt.tol(tolMm)} ${t('unit.mm')}`) }) : null);
}
/** Persona blend bar: widths from the engine weights rounded to 10 %; caption in words only (no numbers). */
export function blendBar({ blend = [], captionKey = null, vars = null } = {}) {
  const segs = blend.slice(0, 2).map((b) => Math.round((b.w || 0) * 10) * 10);
  const bar = h('div', { class: 'blend__bar', 'aria-hidden': 'true' }, ...segs.map((w) => h('span', { class: 'blend__seg', style: { inlineSize: `calc(${w}% - 1px)` } })));
  return h('div', { class: 'blend' }, bar, captionKey ? h('p', { class: 'blend__cap', i18n: [captionKey, vars] }) : null);
}
/**
 * S7 fit caliper (03 §5.16): scale 120–160 mm mirrored in RTL (logical positions), brass band = the engine's size
 * range, the frame tick (bone in range; amber + s7.out.* when out), zone labels at the ENGINE's boundaries.
 */
export function fitCaliper({ rangeMm, fw, zones = null, scale = [120, 160], out = null, d = null } = {}) {
  const [lo, hi] = scale, pos = (v) => `${num(((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * 100, 2)}%`;
  const el = h('div', { class: 'fitcal', role: 'img' });
  el.append(h('span', { class: 'fitcal__scale' }));
  for (let v = lo; v <= hi; v += 5) {
    el.append(h('span', { class: 'fitcal__tick', style: { insetInlineStart: pos(v) } }));
    if ((v - lo) % 10 === 0) el.append(h('span', { class: 'fitcal__num', style: { insetInlineStart: pos(v) }, text: String(v) }));
  }
  if (rangeMm && isNum(rangeMm.min) && isNum(rangeMm.max)) {
    el.append(h('span', { class: 'fitcal__band', style: { insetInlineStart: pos(rangeMm.min), inlineSize: `calc(${pos(rangeMm.max)} - ${pos(rangeMm.min)})` } }),
      h('span', { class: 'fitcal__band-label', style: { insetInlineStart: `calc((${pos(rangeMm.min)} + ${pos(rangeMm.max)}) / 2)` }, i18n: 's7.cal.range' }));
  }
  // zone labels at the ENGINE's boundaries (only the S / M / L zones have copy; open-ended zones are clipped to the scale)
  if (zones) for (const [k, z] of Object.entries(zones)) {
    const key = `s7.cal.${k.toLowerCase()}`;
    if (!Array.isArray(z) || !has(key)) continue;
    const a = isNum(z[0]) ? z[0] : lo, b = isNum(z[1]) ? z[1] : hi;
    el.append(h('span', { class: 'fitcal__zone', style: { insetInlineStart: pos((a + b) / 2) }, i18n: key }));
  }
  if (isNum(fw)) {
    const isOut = out === 'wider' || out === 'narrower';
    el.append(h('span', { class: `fitcal__frame${isOut ? ' is-out' : ''}`, style: { insetInlineStart: pos(fw) } }),
      h('span', { class: `fitcal__frame-label${isOut ? ' is-out' : ''}`, style: { insetInlineStart: pos(fw) },
        i18n: isOut ? (isNum(d) && d >= 1 ? [`s7.out.${out}`, { d }] : `s7.out.${out}0`) : ['s7.cal.this', { fw: num(fw, 0) }] }));
  }
  el.setAttribute('aria-label', rangeMm ? `${t('s7.cal.range')} ${fmt.range(rangeMm.min, rangeMm.max)} ${t('unit.mm')}` : t('s7.cal.range'));
  return el;
}
/**
 * On-face caliper (03 §3.7) in a stage layer: brass 1 px line with Ø6 O terminals (data-bound, closed) and a mono label
 * on a Smoked micro-chip 8 px above. a/b in view px. update() per frame; grows from the midpoint on first show.
 */
export function caliper({ layer, a, b, label = '', vertical = false } = {}) {
  const el = h('div', { class: `caliper${vertical ? ' caliper--v' : ''}`, 'aria-hidden': 'true' });
  const s = svg('svg', { class: 'caliper__svg', width: 1, height: 1 });
  const line = svg('line', { class: 'caliper__line' });
  const e1 = svg('circle', { class: 'caliper__end', r: 3 }), e2 = svg('circle', { class: 'caliper__end', r: 3 });
  s.append(line, e1, e2);
  const lab = h('span', { class: 'caliper__label smoked' });
  el.append(s, lab);
  layer?.append(el);
  const api = { el,
    update(A, B, text) {
      if (!A || !B) { el.hidden = true; return; } el.hidden = false;
      line.setAttribute('x1', A.x); line.setAttribute('y1', A.y); line.setAttribute('x2', B.x); line.setAttribute('y2', B.y);
      e1.setAttribute('cx', A.x); e1.setAttribute('cy', A.y); e2.setAttribute('cx', B.x); e2.setAttribute('cy', B.y);
      if (vertical) { lab.style.left = `${Math.max(A.x, B.x)}px`; lab.style.top = `${(A.y + B.y) / 2}px`; }
      else { lab.style.left = `${(A.x + B.x) / 2}px`; lab.style.top = `${Math.min(A.y, B.y)}px`; }
      if (text != null && lab.textContent !== String(text)) lab.textContent = String(text);
    },
    remove() { el.remove(); } };
  api.update(a, b, label);
  return api;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Toggles, swatches, switch (03 §5.13 + 03a §4.7)
// ═════════════════════════════════════════════════════════════════════════════════════════════
/**
 * Sun / optical (or any 2–3 option) segmented radiogroup with the sliding slit-O knob.
 * value null = nothing chosen yet (no knob). size 'lg': 48 px options with a slit O that turns Solid when chosen (S1).
 * ← / → move to the PHYSICALLY left / right option in both languages.
 */
export function segmented({ options, value, onChange, labelKey = 'a11y.sunOptical', size = null, cls = '' } = {}) {
  const lg = size === 'lg';
  const knob = lg ? null : h('span', { class: 'seg__knob', 'aria-hidden': 'true' });
  const el = h('div', { class: `seg${lg ? ' seg--lg' : ''}${cls ? ` ${cls}` : ''}`, role: 'radiogroup', i18nAria: labelKey }, knob);
  let cur = value ?? null;
  const opts = options.map((o) => {
    const mark = lg ? oEl({ D: 14, cls: 'seg__o' }) : h('span', { class: 'seg__ind', 'aria-hidden': 'true' });
    const b = h('button', { class: 'seg__opt', type: 'button', role: 'radio', 'aria-checked': String(o.value === cur), dataset: { value: String(o.value) } },
      mark, o.text != null ? h('span', { class: 'seg__label', lang: o.lang || null, text: o.text }) : h('span', { class: 'seg__label', i18n: o.label }));
    b.addEventListener('click', () => { if (cur !== o.value) { api.set(o.value); onChange?.(o.value); } });
    b.addEventListener('keydown', (e) => {
      const phys = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!phys) return;
      // spatial: the option physically to the left / right of the focused one
      const row = opts.map((x, k) => ({ k, x: x.getBoundingClientRect().left })).sort((a, z) => a.x - z.x);
      const at = row.findIndex((r) => r.k === opts.indexOf(b));
      const next = row[(at + phys + row.length) % row.length].k;
      const n = options[next];
      api.set(n.value); onChange?.(n.value); opts[next].focus(); e.preventDefault();
    });
    el.append(b); return b;
  });
  const place = () => {
    if (!knob) return;
    const i = options.findIndex((x) => x.value === cur);
    knob.hidden = i < 0;
    const b = opts[i]; if (!b || !b.offsetParent) return;
    const ind = b.querySelector('.seg__ind');
    const ir = ind.getBoundingClientRect(), er = el.getBoundingClientRect();
    const x = getLang() === 'ar' ? er.right - (ir.left + ir.width / 2) - 10 : ir.left + ir.width / 2 - er.left - 10;
    knob.style.setProperty('--knob-x', `${x}px`);
  };
  const api = { el, get value() { return cur; },
    set(v) {
      cur = v ?? null;
      options.forEach((o, i) => { const on = o.value === cur; opts[i].setAttribute('aria-checked', String(on)); opts[i].querySelector('.seg__o')?.classList.toggle('is-solid', on); });
      // roving tab stop: the chosen option (or the first) is the one Tab lands on
      const ti = Math.max(0, options.findIndex((o) => o.value === cur));
      opts.forEach((b, i) => { b.tabIndex = i === ti ? 0 : -1; });
      afterPaint(place);
    } };
  api.set(cur);
  return api;
}
/** Colour / lens-tint swatches (28 px O in a 44 hit area; selected = H-slit ring at 3 px offset). */
export function swatches({ items, value, onChange, lens = false } = {}) {
  const el = h('div', { class: 'swatches', role: 'radiogroup' });
  let cur = value;
  const btns = items.map((it) => {
    const chip = h('span', { class: `swatch__chip${it.kind === 'tortoise' ? ' swatch__chip--tortoise' : ''}${lens ? ' swatch__chip--lens' : ''}`, style: { '--sw': it.color } });
    const b = h('button', { class: 'swatch', type: 'button', role: 'radio', 'aria-checked': String(it.id === cur), i18nAria: ['a11y.swatch', { colour: it.labelKey ? t(it.labelKey) : (it.label || it.id) }] }, chip);
    b.addEventListener('click', () => { api.set(it.id); onChange?.(it.id); });
    el.append(b); return b;
  });
  const api = { el, get value() { return cur; }, set(v) { cur = v; items.forEach((it, i) => btns[i].setAttribute('aria-checked', String(it.id === cur))); } };
  return api;
}
/** Switch (save my size, show size, show all). */
export function switchEl({ label, vars, checked = false, onChange } = {}) {
  const el = h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': String(!!checked) },
    h('span', { i18n: [label, vars] }), h('span', { class: 'switch__track', 'aria-hidden': 'true' }, h('span', { class: 'switch__thumb' })));
  let cur = !!checked;
  el.addEventListener('click', () => { api.set(!cur); onChange?.(cur); });
  const api = { el, get checked() { return cur; }, set(v) { cur = !!v; el.setAttribute('aria-checked', String(cur)); } };
  return api;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Header progress (03a §4.1) and the global chrome (03 §7.0)
// ═════════════════════════════════════════════════════════════════════════════════════════════
const ACT_NAMES = ['s4.act1', 's4.act2', 's4.act3'];
/**
 * The mark at D 20 = three acts. act(i) makes O i active; fill(i, p) sets its REAL progress (0…1); done(i) → Solid
 * (+ haptic [8] and the act tink). Fill order follows reading direction (first act = right-hand O in AR).
 */
export function headerProgress() {
  const el = markEl({ D: 'var(--o-header)', label: false, ordered: true, cls: 'hdr-progress' });
  el.removeAttribute('aria-hidden');
  el.setAttribute('role', 'progressbar'); el.setAttribute('aria-valuemin', '0'); el.setAttribute('aria-valuemax', '3');
  const os = [...el.children];
  let doneCount = 0, active = -1;
  const aria = () => {
    el.setAttribute('aria-valuenow', String(doneCount));
    const n = Math.min(3, Math.max(1, active + 1 || doneCount));
    el.setAttribute('aria-valuetext', t('a11y.progress', { n, name: t(ACT_NAMES[n - 1]) }));
  };
  const api = {
    el,
    act(i, p = 0) { active = i; os.forEach((o, k) => { o.classList.toggle('is-active', k === i && !o.classList.contains('is-done')); }); api.fill(i, p); aria(); },
    fill(i, p) { const o = os[i]; if (!o || o.classList.contains('is-done')) return; o.style.setProperty('--p', String(Math.max(0, Math.min(1, p || 0)))); },
    done(i) { const o = os[i]; if (!o || o.classList.contains('is-done')) return; o.classList.remove('is-active'); o.classList.add('is-done'); o.style.removeProperty('--p');
      doneCount = os.filter((x) => x.classList.contains('is-done')).length; haptic([8]); sound.play('tink', { n: i }); aria(); },
    allDone() { os.forEach((o, i) => { if (!o.classList.contains('is-done')) { o.classList.remove('is-active'); o.classList.add('is-done'); o.style.removeProperty('--p'); } }); doneCount = 3; aria(); },
    reset() { os.forEach((o) => { o.classList.remove('is-active', 'is-done'); o.style.removeProperty('--p'); }); doneCount = 0; active = -1; aria(); },
    blink() { return blink(el); }, glint() { return glint(el); },
    get doneCount() { return doneCount; },
  };
  aria();
  return api;
}
/**
 * The global chrome (header, 56 px under safe-t). set({ start, center, end, visible }):
 *   start: 'tally' | 'sound' | 'back' | null      center: 'progress' | 'lang' | 'mark' | null      end: 'close' | 'collapse' | null
 * handlers: onClose, onCollapse, onBack, onStop, onStart, onLang, onSound
 */
export function createChrome(root, handlers = {}) {
  const slot = (n) => h('div', { class: `chrome__slot chrome__slot--${n}` });
  const S = { start: slot('start'), center: slot('center'), end: slot('end') };
  root.classList.add('chrome');
  root.append(h('div', { class: 'chrome__bar' }, S.start, S.center, S.end));
  const progress = headerProgress();
  const tally = tallyChip({ onStop: () => handlers.onStop?.(), onStart: () => handlers.onStart?.() });
  const lang = h('button', { class: 'lang-btn', type: 'button', i18n: 'chrome.lang', on: { click: () => handlers.onLang?.() } });
  lang.setAttribute('lang', getLang() === 'ar' ? 'en' : 'ar');
  let soundOn = false;
  const soundBtn = iconBtn({ iconName: 'soundOff', label: 'a11y.sound', pressed: false, onClick: () => handlers.onSound?.() });
  const close = iconBtn({ iconName: 'close', label: 'a11y.close', onClick: () => handlers.onClose?.() });
  const collapse = iconBtn({ iconName: 'collapse', label: 's7.collapse', onClick: () => handlers.onCollapse?.() });
  const back = iconBtn({ iconName: 'back', label: 'chrome.back', onClick: () => handlers.onBack?.() });
  const mark = markEl({ D: 16 });
  const parts = { tally: tally.el, sound: soundBtn, back, progress: progress.el, lang, mark, close, collapse };
  let cur = {};
  const api = {
    el: root, progress, tally, parts,
    set({ start = null, center = null, end = null, visible = true, smoked = true } = {}) {
      cur = { start, center, end, visible };
      for (const [k, v] of Object.entries({ start, center, end })) {
        const want = v ? parts[v] : null;
        if (S[k].firstElementChild !== want) { S[k].replaceChildren(); if (want) S[k].append(want); }
      }
      for (const b of [soundBtn, close, collapse, back]) b.classList.toggle('smoked', !!smoked);
      root.dataset.visible = String(!!visible);
    },
    get state() { return { ...cur }; },
    /** The header's own surface while content scrolls beneath it (docs/05 X-06): kohl → transparent. */
    scrolled(on) { root.classList.toggle('is-scrolled', !!on); },
    setSound(on) {
      soundOn = !!on; soundBtn.setAttribute('aria-pressed', String(soundOn));
      soundBtn.replaceChildren(icon(soundOn ? 'soundOn' : 'soundOff'));
    },
    refresh() { lang.setAttribute('lang', getLang() === 'ar' ? 'en' : 'ar'); },
  };
  return api;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Toasts (03 §5.14 + 03a §4.7)
// ═════════════════════════════════════════════════════════════════════════════════════════════
/** show({ key, vars, kind: 'neutral'|'success'|'warn', action: { key, onClick }, duration }) → hide(). One at a time. */
export function createToaster(host) {
  let cur = null, timer = 0;
  const hide = (el = cur) => {
    if (!el) return; clearTimeout(timer);
    el.classList.add('is-out'); setTimeout(() => el.remove(), 170);
    if (el === cur) cur = null;
  };
  return {
    show({ key, vars, text = null, kind = 'neutral', action = null, duration = null } = {}) {
      if (cur) { cur.remove(); cur = null; }
      const ico = kind === 'warn' ? offRegisterEl({ D: 20, slip: false }) : oEl({ D: 20, solid: kind === 'success' });
      const msg = h('span', {}); if (text != null) msg.textContent = text; else bind(msg, key, vars);
      const el = h('div', { class: `toast smoked toast--${kind}`, role: 'status' }, ico, msg);
      if (action) {
        const a = h('button', { class: 'toast__action', type: 'button', i18n: action.key });
        a.addEventListener('click', (e) => { e.stopPropagation(); hide(el); action.onClick?.(); });
        el.append(a);
      }
      el.addEventListener('click', () => hide(el));
      host.append(el); cur = el;
      clearTimeout(timer);
      timer = setTimeout(() => hide(el), duration ?? (action ? 4000 : 2400));
      return () => hide(el);
    },
    hide: () => hide(),
  };
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// The lens-port sheet (03 §5.7 + 03a §4.7) and dialogs (03 §13.1)
// ═════════════════════════════════════════════════════════════════════════════════════════════
let SAFE = null;
export function safeInsets() {
  if (SAFE && SAFE.at === innerWidth * 10000 + innerHeight) return SAFE;
  const p = h('div', { style: 'position:fixed;inset:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)' });
  document.body.append(p);
  const cs = getComputedStyle(p);
  SAFE = { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0, at: innerWidth * 10000 + innerHeight };
  p.remove();
  return SAFE;
}
/** Detent heights in px at the current viewport (03 §5.7). */
export function detentPx(name) {
  const vh = innerHeight, s = safeInsets(), header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 56;
  switch (name) {
    case 'peek': return 275 + s.bottom;
    case 'half': return Math.round(vh * 0.5);
    case 'full': return vh - s.top - header;
    case 'closed': return 0;
    default: return 0;
  }
}
/**
 * createSheet({ host, detents: ['peek','half','full'] | 'auto', initial, surface: 'smoked'|'surface', labelKey, modal,
 *               onDetent(name), dismissible, sizes }) → { el, body, detent, setDetent(name), relayout(), close(), destroy() }
 * sizes: optional { [detent]: px | () => px } overriding detentPx (e.g. a peek that fits its content); relayout() re-reads them.
 * The grabber is a SIBLING of the masked sheet (a 22 px H O in the notch). Drag 1:1, rubber band 0.35 past full,
 * snap to nearest or next in the direction of travel if |v| > 0.5 px/ms. Focus is trapped only at full / modal.
 */
export function createSheet({ host, detents = ['peek', 'half', 'full'], initial = null, surface = 'surface', labelKey = null, modal = false,
  onDetent, dismissible = false, dialog = false, sizes = null } = {}) {
  const auto = detents === 'auto';
  const list = auto ? ['auto'] : [...detents];
  const scrim = h('div', { class: 'sheet-scrim' });
  const body = h('div', { class: 'sheet__body' });
  const sheet = h('div', { class: `sheet${surface === 'smoked' ? ' smoked' : ''}` }, body);
  const grab = h('button', { class: 'sheet__grabber', type: 'button', i18nAria: 'a11y.sheetExpand' }, oEl({ D: 22, cls: 'o--w2' }));
  const wrap = h('div', { class: `sheet-wrap${auto ? ' is-auto' : ''}${dialog ? ' is-dialog' : ''}${modal ? ' is-modal' : ''}`, role: modal || auto ? 'dialog' : 'region',
    ...(modal || auto ? { 'aria-modal': 'true' } : {}), ...(labelKey ? { i18nAria: labelKey } : {}) }, sheet, grab);
  host.append(scrim, wrap);
  let detent = null, fullH = 0;
  const px = (name) => { const v = sizes?.[name]; const n = typeof v === 'function' ? v() : v; return Number.isFinite(n) && n > 0 ? n : detentPx(name); };
  const layout = () => { if (!auto) { fullH = Math.max(...list.map(px)); wrap.style.setProperty('--sheet-h', `${fullH}px`); } };
  const yFor = (name) => (auto ? 0 : fullH - px(name));
  const setY = (y) => wrap.style.setProperty('--sheet-y', `${y}px`);
  function setDetent(name, { silent = false } = {}) {
    if (!auto && !list.includes(name)) return;
    detent = name; wrap.dataset.detent = name;
    setY(auto ? 0 : yFor(name));
    const isFull = name === 'full' || auto || modal;
    scrim.classList.toggle('is-on', !!(isFull && (modal || auto || name === 'full')));
    bind(grab, name === 'full' || auto ? 'a11y.sheetCollapse' : 'a11y.sheetExpand', null, { attr: 'aria' });
    if (!silent) onDetent?.(name);
  }
  layout();
  wrap.style.setProperty('--sheet-y', auto ? '100%' : `${fullH}px`);   // start off-screen, then rise (Sheet Snap)
  afterPaint(() => setDetent(initial || list[0]));
  const onResize = () => { layout(); if (detent) setY(yFor(detent)); };
  addEventListener('resize', onResize);

  // drag
  let drag = null, justDragged = -1e9;
  const onDown = (e) => {
    if (auto && !dismissible) return;
    const inBody = body.contains(e.target);
    if (inBody && (detent === 'full' || auto) && body.scrollTop > 0) return;
    if (inBody && e.target.closest('button, a, input, select, textarea, [role="slider"], .rail')) return;
    drag = { y0: e.clientY, t0: performance.now(), base: auto ? 0 : yFor(detent), last: e.clientY, lt: performance.now(), v: 0, moved: false, id: e.pointerId };
  };
  const onMove = (e) => {
    if (!drag) return;
    const dy = e.clientY - drag.y0;
    if (!drag.moved && Math.abs(dy) < 4) return;
    // capture only once a drag really starts, so taps keep their own click target
    if (!drag.moved) { try { wrap.setPointerCapture?.(drag.id); } catch { /* ignore */ } }
    drag.moved = true; wrap.classList.add('is-dragging');
    let y = drag.base + dy;
    if (y < 0) y *= 0.35;                              // rubber band past the full detent
    setY(y);
    const nt = performance.now(); drag.v = (e.clientY - drag.last) / Math.max(1, nt - drag.lt); drag.last = e.clientY; drag.lt = nt;
  };
  const onUp = () => {
    if (!drag) return;
    const d = drag; drag = null; wrap.classList.remove('is-dragging');
    if (!d.moved) return;
    justDragged = performance.now();
    const y = d.base + (d.last - d.y0);
    if (auto) { if (dismissible && (y > 80 || d.v > 0.5)) api.close(); else setDetent('auto'); return; }
    const ys = list.map((n) => ({ n, y: yFor(n) })).sort((a, b) => a.y - b.y);
    let target = ys.reduce((best, c) => (Math.abs(c.y - y) < Math.abs(best.y - y) ? c : best), ys[0]).n;
    if (Math.abs(d.v) > 0.5) {
      const cur = ys.findIndex((c) => c.n === detent);
      const nextI = d.v > 0 ? Math.min(ys.length - 1, cur + 1) : Math.max(0, cur - 1);
      target = ys[nextI].n;
      if (d.v > 0 && cur === ys.length - 1 && dismissible) { api.close(); return; }
    }
    setDetent(target);
  };
  wrap.addEventListener('pointerdown', onDown);
  wrap.addEventListener('pointermove', onMove);
  wrap.addEventListener('pointerup', onUp);
  wrap.addEventListener('pointercancel', onUp);
  grab.addEventListener('click', () => {
    if (auto || performance.now() - justDragged < 300) return;
    const i = list.indexOf(detent);
    setDetent(detent === 'full' ? list[0] : list[Math.min(list.length - 1, i + 1)]);
  });
  // focus trap at full / modal (03 §12.1)
  const onKey = (e) => {
    if (e.key === 'Escape') { if (auto || modal) { if (dismissible) api.close(); } else if (detent === 'full') setDetent(list[0]); return; }
    if (e.key !== 'Tab' || !(detent === 'full' || auto || modal)) return;
    const f = $$('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])', wrap).filter((x) => !x.disabled && x.offsetParent);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
  };
  wrap.addEventListener('keydown', onKey);
  scrim.addEventListener('click', () => { if (dismissible) api.close(); else if (!auto && detent === 'full') setDetent(list[0]); });

  const api = {
    el: wrap, body, sheet, grabber: grab,
    get detent() { return detent; },
    setDetent,
    /** Re-read the detent sizes (content changed) and keep the current detent. */
    relayout() { layout(); if (detent) setY(yFor(detent)); },
    async close() {
      scrim.classList.remove('is-on');
      wrap.style.setProperty('--sheet-y', auto ? '110%' : `${fullH + 40}px`);
      await wait(reducedMotion() ? 200 : 420);
      api.destroy(); onDetent?.('closed');
    },
    destroy() { removeEventListener('resize', onResize); wrap.remove(); scrim.remove(); },
  };
  return api;
}
/**
 * Dialog (auto-height sheet with the notch; primary at inline-start, ring at inline-end). Resolves true / false.
 * Example: await dialog({ host, title: 'dlg.leave.title', body: 'dlg.leave.body', yes: 'dlg.leave.yes', no: 'dlg.leave.no' })
 */
export function dialog({ host, title, body = null, yes, no, vars } = {}) {
  return new Promise((resolve) => {
    const sh = createSheet({ host, detents: 'auto', modal: true, dismissible: true, labelKey: title, dialog: true,
      onDetent: (d) => { if (d === 'closed') done(false); } });
    let settled = false;
    const done = (v) => { if (settled) return; settled = true; resolve(v); if (sh.el.isConnected) sh.close(); };
    sh.body.append(h('div', { class: 'stack' },
      h('h2', { class: 'dialog__title', i18n: [title, vars] }),
      body ? h('p', { class: 'dialog__body', i18n: [body, vars] }) : null,
      h('div', { class: 'dialog__actions' },
        oPill({ label: yes, compact: true, onClick: () => done(true) }),
        ringBtn({ label: no, compact: true, onClick: () => done(false) }))));
    afterPaint(() => sh.body.querySelector('button')?.focus());
  });
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Carousels (03 §5.8 + 03a §4.6): the tray IS the mark
// ═════════════════════════════════════════════════════════════════════════════════════════════
/**
 * portalTray({ slots: [{ slot: 1|2|3, labelKey, name }], active, onSelect }) → { el, portals: Map(slot → { el, win, canvas }), setActive, setName }
 * DOM order O² · O¹ · O³ (O² at inline-start); O¹ is always the middle, vertical-slit ring (03a §4.6).
 */
export function portalTray({ slots = [], active = 1, onSelect } = {}) {
  const el = h('div', { class: 'tray', role: 'group' });
  const portals = new Map();
  const order = [2, 1, 3];
  for (const n of order) {
    const s = slots.find((x) => x.slot === n) || { slot: n, labelKey: `s6.o${n}`, name: '' };
    const canvas = h('canvas', { 'aria-hidden': 'true' });
    const win = h('span', { class: 'portal__win' }, canvas, oEl({ D: 'var(--o-module)', axis: n === 1 ? 'v' : 'h' }));
    const lab = h('span', { class: 'portal__label' },
      h('span', { class: 'portal__o', 'aria-hidden': 'true' }, oEl({ D: 12, axis: n === 1 ? 'v' : 'h' }), h('sup', { text: String(n) })),
      h('span', { class: 'portal__role', i18n: s.labelKey }));
    const b = h('button', { class: 'portal', type: 'button', 'aria-pressed': String(n === active) }, win, lab);
    b.setAttribute('aria-label', t('a11y.portal', { n, label: t(s.labelKey), name: s.name || '' }));
    b.addEventListener('click', () => { api.setActive(n); onSelect?.(n); });
    el.append(b);
    portals.set(n, { el: b, win, canvas, labelKey: s.labelKey, name: s.name || '' });
  }
  const api = { el, portals, active,
    setActive(n) { api.active = n; for (const [k, p] of portals) p.el.setAttribute('aria-pressed', String(k === n)); },
    setName(n, name) { const p = portals.get(n); if (!p) return; p.name = name; p.el.setAttribute('aria-label', t('a11y.portal', { n, label: t(p.labelKey), name })); } };
  return api;
}
/**
 * Stage swipe (03 §5.8): SPATIAL in both languages — finger toward the physical left selects the portal to the
 * physical right. onSide('left'|'right') · long-press ≥ 350 ms → onHold(true/false) (compare).
 */
export function swipeSelect(el, { onSide, onHold, minPx = 40, flingPxMs = 0.4, holdMs = 350 } = {}) {
  let s = null, holdT = 0, holding = false;
  const down = (e) => { s = { x: e.clientX, y: e.clientY, t: performance.now() }; holdT = setTimeout(() => { holding = true; onHold?.(true); }, holdMs); };
  const move = (e) => { if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) clearTimeout(holdT); };
  const up = (e) => {
    clearTimeout(holdT);
    if (holding) { holding = false; onHold?.(false); s = null; return; }
    if (!s) return;
    const dx = e.clientX - s.x, dt = Math.max(1, performance.now() - s.t);
    if (Math.abs(dx) > minPx || Math.abs(dx) / dt > flingPxMs) onSide?.(dx < 0 ? 'right' : 'left');
    s = null;
  };
  el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  return () => { el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
}
export function rail(children = []) { return h('div', { class: 'rail' }, ...children); }

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Stage instruments: scrim, aperture (03 §3.4 + 03a §3.5), reticle (03a §3)
// ═════════════════════════════════════════════════════════════════════════════════════════════
export function scrimEl() { return h('div', { class: 'scrim', 'aria-hidden': 'true' }); }
/**
 * Aperture instruments (one layer, masked by the vertical slit band 0.24 D): ring, bezel (72 ticks minus the slit
 * windows), orbit arc, progress band. setChecks({ light, distance, level }) applies 03's hysteresis (300 ms to pass,
 * 500 ms to fail) and lights arcs tick by tick (12 ms; AR counter-clockwise). The checks come from the ENGINE only.
 */
export function apertureInstruments() {
  const el = h('div', { class: 'ap-instruments', 'aria-hidden': 'true' });
  const band = h('div', { class: 'ap-band' });
  const ring = h('div', { class: 'ap-ring' });
  const bezel = svg('svg', { class: 'ap-bezel' });
  const orbit = svg('svg', { class: 'ap-orbit' });
  el.append(band, ring, bezel, orbit);
  const arcs = { light: [], distance: [], level: [] };
  const state = { light: { on: false, want: false, since: 0 }, distance: { on: false, want: false, since: 0 }, level: { on: false, want: false, since: 0 } };
  let built = 0, timers = [];
  function build() {
    const S = el.getBoundingClientRect().width; if (!S) return false;
    const D = S - 80; if (Math.abs(D - built) < 0.5) return true; built = D;
    bezel.replaceChildren(); orbit.replaceChildren(); for (const k in arcs) arcs[k] = [];
    bezel.setAttribute('viewBox', `${-S / 2} ${-S / 2} ${S} ${S}`); orbit.setAttribute('viewBox', `${-S / 2} ${-S / 2} ${S} ${S}`);
    const R = D / 2;
    for (let i = 0; i < 72; i++) {
      if (bezelTickHidden(i, D)) continue;
      const major = i % 6 === 0, a = (i * 5 - 90) * Math.PI / 180, r1 = R + 6, r2 = R + (major ? 18 : 14);
      const l = svg('line', { class: 'tick', x1: num(r1 * Math.cos(a), 2), y1: num(r1 * Math.sin(a), 2), x2: num(r2 * Math.cos(a), 2), y2: num(r2 * Math.sin(a), 2), 'stroke-width': major ? 2 : 1.5 });
      const arc = (i >= 60 || i <= 11) ? 'light' : (i <= 35 ? 'distance' : 'level');
      l.dataset.arc = arc; l.dataset.i = i; bezel.append(l); arcs[arc].push({ i, l });
    }
    const ro = R + 24, a0 = (-90 - 30) * Math.PI / 180, a1 = (-90 + 30) * Math.PI / 180;
    orbit.append(svg('path', { d: `M${num(ro * Math.cos(a0), 2)} ${num(ro * Math.sin(a0), 2)}A${num(ro, 2)} ${num(ro, 2)} 0 0 1 ${num(ro * Math.cos(a1), 2)} ${num(ro * Math.sin(a1), 2)}` }));
    // light arc indices wrap (60…71, 0…11): order them clockwise from 10 o'clock
    arcs.light.sort((a, b) => ((a.i + 12) % 72) - ((b.i + 12) % 72));
    return true;
  }
  function light(name, on) {
    const ticks = arcs[name]; if (!ticks.length) return;
    timers.filter((x) => x.name === name).forEach((x) => clearTimeout(x.id)); timers = timers.filter((x) => x.name !== name);
    if (!on) { bezel.classList.add('is-unlighting'); ticks.forEach(({ l }) => l.classList.remove('is-lit')); setTimeout(() => bezel.classList.remove('is-unlighting'), 170); return; }
    const seq = getLang() === 'ar' ? [...ticks].reverse() : ticks;
    if (reducedMotion()) { seq.forEach(({ l }) => l.classList.add('is-lit')); return; }
    seq.forEach(({ l }, k) => timers.push({ name, id: setTimeout(() => l.classList.add('is-lit'), k * 12) }));
  }
  const ro = new ResizeObserver(() => { if (build()) for (const k in state) if (state[k].on) light(k, true); });
  ro.observe(el);
  return {
    el, ring,
    /** checks: { light: 'pass'|'fail'|'unknown', distance, level } straight from engine Quality.checks. */
    setChecks(checks = {}, now = performance.now()) {
      for (const k of ['light', 'distance', 'level']) {
        const want = checks[k] === 'pass', st = state[k];
        if (want !== st.want) { st.want = want; st.since = now; }
        const need = want ? 300 : 500;
        if (st.on !== st.want && now - st.since >= need) { st.on = st.want; light(k, st.on); }
      }
    },
    get lit() { return { light: state.light.on, distance: state.distance.on, level: state.level.on }; },
    setProgress(p) { el.style.setProperty('--band', String(Math.max(0, Math.min(1, p || 0)))); },
    setLocked(v) { el.classList.toggle('is-locked', !!v); },
    orbit(on) { orbit.classList.toggle('is-on', !!on); },
    destroy() { ro.disconnect(); timers.forEach((x) => clearTimeout(x.id)); el.remove(); },
  };
}
/**
 * The LOCK reticle (03a §3): a level ghost (target) + the live mark riding on the pupils.
 * Feed it view-px geometry (same mirroring as the video) from reticleFromEyes / reticleView / reticleTarget.
 * state: 'seeking' | 'tracking' | 'locked' | 'dim' | 'lost' | 'f3' | 'handover'
 */
export function reticle(layer) {
  const mk = (cls) => { const r = h('div', { class: `reticle ${cls}`, 'aria-hidden': 'true' }); r.append(oEl({ D: 40 }), oEl({ D: 40, axis: 'v' }), oEl({ D: 40 })); layer?.append(r); return r; };
  const target = mk('reticle--target'), live = mk('reticle--live');
  const q = (v) => Math.round(v * 2) / 2;
  const place = (root, g) => {
    if (!g) return;
    root.style.setProperty('--roll', `${num(g.axisDeg || 0, 2)}deg`);
    [...root.children].forEach((o, i) => { const c = g.centres[i]; o.style.setProperty('--D', `${q(g.D)}px`); o.style.setProperty('--tx', `${num(c.x, 1)}px`); o.style.setProperty('--ty', `${num(c.y, 1)}px`); });
  };
  let st = null;
  const api = {
    target, live,
    setTarget(g) { place(target, g); },
    setLive(view) { if (!view) { live.classList.add('is-hidden'); return; } live.classList.remove('is-hidden'); place(live, view); },
    setState(s) {
      if (s === st) return; st = s;
      target.classList.toggle('is-breathing', s === 'seeking' || s === 'lost');
      target.classList.toggle('is-absorbed', s === 'locked' || s === 'dim' || s === 'handover');
      target.classList.toggle('is-off-register', s === 'f3');
      live.classList.toggle('is-locked', s === 'locked');
      live.classList.toggle('is-dim', s === 'dim');
      live.classList.toggle('is-hidden', s === 'seeking' || s === 'lost' || s === 'f3' || s === 'handover');
      if (s === 'locked') { haptic([12, 40, 12]); setTimeout(() => sound.play('detent'), 60); setTimeout(() => glint(live), 200); }
    },
    get state() { return st; },
    destroy() { target.remove(); live.remove(); },
  };
  return api;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Feedback: ripple, haptics, sound (03 §6.2.18, §6.5, §6.6), live-region announcer
// ═════════════════════════════════════════════════════════════════════════════════════════════
export function ripple(x, y) {
  if (reducedMotion()) return;
  const r = h('span', { class: 'o-ripple', style: { left: `${x}px`, top: `${y}px` }, 'aria-hidden': 'true' });
  document.body.append(r); setTimeout(() => r.remove(), 400);
}
const FEEDBACK = { haptics: false, sound: false, ctx: null };
/** Haptics and sound are opt-in (03 §6.4): both follow the «صوت الصالون» toggle. */
export function setFeedback({ sound: s, haptics } = {}) { if (s != null) FEEDBACK.sound = !!s; if (haptics != null) FEEDBACK.haptics = !!haptics; }
export function haptic(pattern) { try { if (FEEDBACK.haptics && navigator.vibrate) navigator.vibrate(pattern); } catch { /* ignore */ } }
const NOTES = [523.25, 659.25, 783.99];
export const sound = {
  unlock() {
    if (FEEDBACK.ctx || typeof AudioContext === 'undefined') return;
    try { FEEDBACK.ctx = new AudioContext(); if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* ignore */ }
  },
  play(name, { n = 0 } = {}) {
    if (!FEEDBACK.sound) return;
    this.unlock();
    const ctx = FEEDBACK.ctx; if (!ctx) return;
    const t0 = ctx.currentTime + 0.01;
    const tink = (f, at = t0, decay = 0.9, gain = 0.18) => {
      for (const [mul, g] of [[1, gain], [2.76, gain * 0.25]]) {
        const o = ctx.createOscillator(), v = ctx.createGain();
        o.type = 'sine'; o.frequency.value = f * mul;
        v.gain.setValueAtTime(0, at); v.gain.linearRampToValueAtTime(g, at + 0.005); v.gain.exponentialRampToValueAtTime(0.0001, at + decay);
        o.connect(v).connect(ctx.destination); o.start(at); o.stop(at + decay + 0.05);
      }
    };
    const detent = (at = t0) => {
      const len = Math.round(ctx.sampleRate * 0.008), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), v = ctx.createGain();
      src.buffer = buf; bp.type = 'bandpass'; bp.frequency.value = 3200; v.gain.value = 0.35;
      src.connect(bp).connect(v).connect(ctx.destination); src.start(at);
    };
    if (name === 'tink') tink(NOTES[Math.max(0, Math.min(2, n))]);
    else if (name === 'detent') detent();
    else if (name === 'shutter') { detent(); detent(t0 + 0.03); }
    else if (name === 'chord') [523.25, 659.25, 783.99, 1046.5].forEach((f) => tink(f, t0, 1.6, 0.1));
    else if (name === 'bag') { tink(523.25, t0, 0.5); tink(783.99, t0 + 0.06, 0.6); }
  },
};
let LIVE = { polite: null, assertive: null };
export function setLiveRegions(polite, assertive) { LIVE = { polite, assertive }; }
/** Screen-reader announcement (the regions live in index.html). */
export function announce(text, { assertive = false } = {}) {
  const r = assertive ? LIVE.assertive : LIVE.polite;
  if (!r || !text) return;
  r.textContent = ''; setTimeout(() => { r.textContent = text; }, 30);
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Placeholder helper (used by the foundation's placeholder screens only)
// ═════════════════════════════════════════════════════════════════════════════════════════════
export function placeholderBlock({ name, state, lines = [], actions = [] } = {}) {
  return h('div', { class: 'col ph' },
    h('p', { class: 'ph__tag', lang: 'en', dir: 'ltr', text: `PLACEHOLDER · app/ui/${name}.js · state "${state}"` }),
    ...lines,
    h('div', { class: 'ph__actions' }, ...actions));
}
