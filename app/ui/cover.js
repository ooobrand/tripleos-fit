/**
 * app/ui/cover.js — «غلاف» (round 3, 2C+): the room reads as a magazine issue, and the issue takes the frame's colour.
 *
 * Owner-approved design board (2026-12-17): a deep block in the frame's own colour, Kiona caps for the English kickers
 * beside IBM Plex Sans Arabic Light, the three-O logo forming on the face, «نطبع عددك…», «في هذا العدد», a gold
 * guarantee seal, «ADDED», and «احفظ غلافك» (a share image with the face-shape OUTLINE only, never a photo).
 *
 *   ISSUE / HOUSE              the deep · tint · text colours of each catalogue model (the house colour without one)
 *   issueFor(id) · issueForPid(pid) · setIssue(el, issue)     setIssue paints --deep/--tint/--on-deep/--num on #app
 *   productImg(issue)          the model's transparent product photo (assets/products)
 *   logo(ctx) · kicker(ctx, text) · topBar(ctx, {...}) · trio(ctx, {...}) · seal(ctx)
 *   printLayer(ctx)            «GOING TO PRINT»: the three O's fill one by one while the engine chooses
 *   shapeOutline(key)          the face-shape outline (points), for the cover image
 *   drawCover(opts) → canvas   the 1080 × 1350 «احفظ غلافك» image. Text, colours, the product photo and an outline only.
 *
 * Nothing here measures, ranks or invents: every word on a screen is the engine's output or fixed copy (app/i18n.js).
 */

/** The three-O mark (the store's own pill in embed/loader.js uses the same paths). Static markup, no user data. */
const A = 'A50 50 0 0 ', B = 'A44.6 44.6 0 0 ';
const O_H = `M1 41${A}1 99 41H94${B}0 6 41ZM2 65${A}0 98 65H92${B}1 8 65Z`;
const O_V = `M159 1.4${A}0 159 98.6V93${B}1 159 7ZM182 1.4${A}1 182 98.6V93${B}0 182 7Z`;
export const LOGO_SVG = `<svg viewBox="0 0 341 100" aria-hidden="true" focusable="false"><path d="${O_H}"/><path d="${O_V}"/><path d="${O_H}" transform="translate(241)"/></svg>`;

const ICON = {
  close: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12l5 5 9-10"/></svg>',
};
export const coverIcon = (name) => ICON[name] || '';

/**
 * The issue colours of each model (board «EVERY FRAME, ITS OWN ISSUE COLOUR»). deep: the block · tint: the photo well ·
 * on: text on the deep block (ink on the light gold / silver / crystal blocks, for contrast) · num: the model's numeral on
 * white. pid: the store's (Salla) product id, so the welcome can take the colour of the page it was opened from without
 * waiting for the engine (tests/ui-cover.test.js keeps these ids in step with engine/products.js).
 */
export const ISSUE = Object.freeze({
  'como-os': Object.freeze({ id: 'como-os', deep: '#5a2d1a', tint: '#f0e4da', on: '#f4efe6', num: '#5a2d1a', name: "Como O's", img: 'como-os.png', pid: 1408039081 }),
  'gold-os': Object.freeze({ id: 'gold-os', deep: '#c9a45c', tint: '#f7f0e1', on: '#23211e', num: '#8a6a2c', name: "Gold O's", img: 'gold-os.png', pid: 1847781190 }),
  'o-twenty-two': Object.freeze({ id: 'o-twenty-two', deep: '#4a4d52', tint: '#e6e7ea', on: '#f4efe6', num: '#4a4d52', name: 'O Twenty-Two', img: 'o-twenty-two.png', pid: 1492962778 }),
  'otto-lens': Object.freeze({ id: 'otto-lens', deep: '#1c1c1e', tint: '#eceae6', on: '#f4efe6', num: '#1c1c1e', name: 'Otto Lens', img: 'otto-lens.png', pid: 1762356395 }),
  laoze: Object.freeze({ id: 'laoze', deep: '#1c1c1e', tint: '#eceae6', on: '#f4efe6', num: '#1c1c1e', name: 'Laoze', img: 'laoze.png', pid: 696485643 }),
  'one-os': Object.freeze({ id: 'one-os', deep: '#9a9ea5', tint: '#eff0f2', on: '#23211e', num: '#6b6e74', name: "One O's", img: 'os-one.png', pid: 367741828 }),
  'clear-grant': Object.freeze({ id: 'clear-grant', deep: '#dfe2e0', tint: '#f5f6f5', on: '#23211e', num: '#5f6462', name: 'Clear Grant', img: 'clear-grant.png', pid: 1958318280 }),
});
/** The house issue: the welcome opened from a page that is not a frame (home, a category). */
export const HOUSE = Object.freeze({ ...ISSUE.laoze, id: null });

/** A catalogue frame (or model) id → its issue: the frame's own colours first (colour twins such as Gold O's / Otto Lens
 *  share a model but not a colour), else its model's (size variants), else the house colour. */
export function issueFor(frameOrId) {
  if (typeof frameOrId === 'string') return ISSUE[frameOrId] || HOUSE;
  return (frameOrId?.id && ISSUE[frameOrId.id]) || (frameOrId?.modelId && ISSUE[frameOrId.modelId]) || HOUSE;
}
/** The store's product id → its issue (HOUSE when the page is not one of the frames). */
export function issueForPid(pid) {
  const n = Number(pid);
  if (!Number.isFinite(n)) return HOUSE;
  return Object.values(ISSUE).find((x) => x.pid === n) || HOUSE;
}
/** Paint the issue on an element (#app): every screen inherits it, and the blocks fade between frames (400 ms, css). */
export function setIssue(el, issue) {
  if (!el || !issue) return;
  el.style.setProperty('--deep', issue.deep); el.style.setProperty('--tint', issue.tint);
  el.style.setProperty('--on-deep', issue.on); el.style.setProperty('--num', issue.num);
  el.dataset.issue = issue.id || 'house';
}
export function productImg(issue) {
  return issue?.img ? new URL(`../../assets/products/${issue.img}`, import.meta.url).href : null;
}

let H = null;
const hh = (ctx) => (H ||= ctx.components.h);

export function logo(ctx, cls = 'v-logo') { return hh(ctx)('span', { class: cls, 'aria-label': "Triple O's", role: 'img', html: LOGO_SVG }); }
/** An English kicker in Kiona caps: always left-to-right, so «01 · LOOK» never reads backwards in RTL. */
export function kicker(ctx, text, cls = '') { return hh(ctx)('span', { class: `v-kick${cls ? ` ${cls}` : ''}`, lang: 'en', dir: 'ltr', text }); }

/** The way out of the room: inside the store's iframe it closes the popup; standalone it goes back to the store. */
export function closeControl(ctx, cls = 'v-round') {
  const h = hh(ctx), { bridge, stage } = ctx.services;
  if (ctx.flags.embed && bridge?.embedded) {
    return h('button', { class: cls, type: 'button', i18nAria: 'c.close', html: ICON.close,
      on: { click: () => { stage?.stopCamera?.('exit'); bridge.close(); } } });
  }
  return h('a', { class: cls, href: ctx.params.store || 'https://ooo.sa', target: '_top', rel: 'noopener', i18nAria: 'c.store', html: ICON.close });
}

/** The top row of every page: [logo | back] · kicker · close. */
export function topBar(ctx, { onBack = null, kick = '', start = 'logo', end = 'close' } = {}) {
  const h = hh(ctx);
  const first = onBack
    ? h('button', { class: 'v-round', type: 'button', i18nAria: 'c.back', html: ICON.back, on: { click: onBack } })
    : start === 'logo' ? logo(ctx) : h('span', { class: 'v-round v-round--blank', 'aria-hidden': 'true' });
  const last = end === 'close' ? closeControl(ctx) : h('span', { class: 'v-round v-round--blank', 'aria-hidden': 'true' });
  return h('div', { class: 'v-top' }, first, kick ? kicker(ctx, kick) : h('span'), last);
}

/** The three O's. frost: the middle one is frosted (the blur question). fill: how many are filled (the print loader). */
export function trio(ctx, { frost = false, cls = '' } = {}) {
  const h = hh(ctx);
  const o = (k) => h('span', { class: `v-trio__o v-trio__o--${k}` }, k === 1 && frost ? h('span', { class: 'v-trio__frost' }) : null);
  return h('div', { class: `v-trio${frost ? ' v-trio--frost' : ''}${cls ? ` ${cls}` : ''}`, dir: 'ltr', 'aria-hidden': 'true' }, o(0), o(1), o(2));
}

/**
 * «شكرًا» in the world's languages, all written in Arabic letters (the owner's idea: an airline's thank-you, 2026-12-17).
 * The first three and «متش غراسيس» are the owner's spellings; the list ends home, on «شكرًا».
 */
export const THANKS = Object.freeze(['اريقاتو', 'ثانكيو', 'ميرسي', 'متش غراسيس', 'دانكه', 'غراتسيه', 'أوبريغادو', 'سباسيبا', 'كامسامنيدا', 'تشكرلر', 'شكرًا']);
/** Plays THANKS into `el`, one word every `stepMs`, stopping on the last; returns a stop(). Reduced motion: the last word only. */
export function playThanks(el, { stepMs = 140, still = false } = {}) {
  if (still) { el.textContent = THANKS[THANKS.length - 1]; return () => {}; }
  let i = 0; el.textContent = THANKS[0];
  const t = setInterval(() => { i += 1; el.textContent = THANKS[i]; if (i >= THANKS.length - 1) clearInterval(t); }, stepMs);
  return () => clearInterval(t);
}

/** The gold guarantee seal: turns once every 20 s; a tap shows the promise (c.g.title / v.g.desc, the owner's words). */
let sealN = 0;
export function seal(ctx) {
  const h = hh(ctx);
  const id = `v-seal-arc-${++sealN}`;
  const art = `<svg viewBox="0 0 76 76" aria-hidden="true" focusable="false"><defs><path id="${id}" d="M38 38 m-28 0 a28 28 0 1 1 56 0 a28 28 0 1 1 -56 0"/></defs>`
    + '<circle cx="38" cy="38" r="37" class="v-seal__bg"/><circle cx="38" cy="38" r="36" class="v-seal__ring"/><circle cx="38" cy="38" r="19" class="v-seal__ring"/>'
    + `<g class="v-seal__turn"><text class="v-seal__text"><textPath href="#${id}">GOLDEN GUARANTEE · FULL REFUND ·</textPath></text></g></svg>`;
  const pop = h('div', { class: 'v-seal__pop', role: 'note', hidden: true },
    h('strong', { i18n: 'c.g.title' }), h('span', { i18n: 'v.g.desc' }));
  const btn = h('button', { class: 'v-seal', type: 'button', 'aria-expanded': 'false', i18nAria: 'c.g.title' },
    h('span', { class: 'v-seal__art', html: art }), h('span', { class: 'v-seal__word', i18n: 'v.seal' }));
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = btn.getAttribute('aria-expanded') !== 'true';
    btn.setAttribute('aria-expanded', String(open)); pop.hidden = !open;
  });
  return h('div', { class: 'v-sealwrap' }, btn, pop);
}

/**
 * «نطبع عددك…» over the camera screen while the engine chooses (scan act III). The O's fill one by one; the timing is the
 * scan's own (T.act3Ms), never an extra wait.
 */
export function printLayer(ctx) {
  const h = hh(ctx);
  const t = trio(ctx, { cls: 'v-trio--print' });
  const el = h('div', { class: 'v-print', hidden: true, role: 'status' },
    t, kicker(ctx, 'GOING TO PRINT', 'v-print__kick'),
    h('h2', { class: 'v-print__h', i18n: 'v.print.h' }),
    h('p', { class: 'v-print__d', i18n: 'v.print.d' }));
  const os = [...t.children];
  const timers = [];
  return {
    el,
    show(totalMs = 900) {
      el.hidden = false;
      const step = Math.max(120, Math.min(250, totalMs / 3));
      os.forEach((o, i) => timers.push(setTimeout(() => o.classList.add('is-full'), 60 + i * step)));
    },
    hide() { timers.splice(0).forEach(clearTimeout); el.hidden = true; os.forEach((o) => o.classList.remove('is-full')); },
  };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// «احفظ غلافك» — the cover image. No face pixels ever: the face is drawn as its SHAPE's outline only.
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** Face-shape proportions: top (forehead), cheek, jaw widths (× face width) and height / width. Decorative. */
export const SHAPES = Object.freeze({
  oval: { top: 0.80, cheek: 1, jaw: 0.76, aspect: 1.32 },
  round: { top: 0.86, cheek: 1, jaw: 0.88, aspect: 1.08 },
  square: { top: 0.94, cheek: 1, jaw: 0.96, aspect: 1.16 },
  oblong: { top: 0.84, cheek: 0.92, jaw: 0.8, aspect: 1.5 },
  heart: { top: 1, cheek: 0.96, jaw: 0.6, aspect: 1.26 },
  diamond: { top: 0.64, cheek: 1, jaw: 0.62, aspect: 1.3 },
  triangle: { top: 0.66, cheek: 0.9, jaw: 1, aspect: 1.22 },
});
/** The outline's points (closed, clockwise from the top) for a face `w` wide centred at (cx, cy). Pure. */
export function shapeOutline(key, cx, cy, w) {
  const s = SHAPES[key] || SHAPES.oval;
  const H2 = (w * s.aspect) / 2, W2 = w / 2;
  return [
    [cx, cy - H2], [cx + W2 * s.top, cy - H2 * 0.62], [cx + W2 * s.cheek, cy - H2 * 0.04], [cx + W2 * s.jaw, cy + H2 * 0.56],
    [cx, cy + H2], [cx - W2 * s.jaw, cy + H2 * 0.56], [cx - W2 * s.cheek, cy - H2 * 0.04], [cx - W2 * s.top, cy - H2 * 0.62],
  ];
}
/** A smooth closed curve through the points (Catmull–Rom → cubic Bézier). */
function smoothClosed(g, pts) {
  const n = pts.length, p = (i) => pts[(i + n) % n];
  g.moveTo(p(0)[0], p(0)[1]);
  for (let i = 0; i < n; i++) {
    const p0 = p(i - 1), p1 = p(i), p2 = p(i + 1), p3 = p(i + 2);
    g.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
  }
  g.closePath();
}
const loadImg = (src) => new Promise((res) => { if (!src) { res(null); return; } const im = new Image(); im.decoding = 'async'; im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

/**
 * The 1080 × 1350 cover. opts: { issue, shape (key), line (the Arabic / English line, e.g. «وجه بيضاوي · مقاس M»),
 * names: ['COMO O'S', …], lang, dir }. Waits for the fonts so the first share is never in a fallback face.
 */
export async function drawCover({ issue = HOUSE, shape = 'oval', line = '', names = [], lang = 'ar' } = {}) {
  const W = 1080, Hh = 1350;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
  const g = cv.getContext('2d');
  try { await Promise.all([document.fonts.load('80px "Kiona"', "YOUR O'S"), document.fonts.load('300 48px "IBM Plex Sans Arabic"', 'وجه بيضاوي')]); } catch { /* fallback faces */ }
  const ink = issue.on, KI = '"Kiona", "IBM Plex Sans Arabic", sans-serif', AR = '"IBM Plex Sans Arabic", system-ui, sans-serif';
  g.fillStyle = issue.deep; g.fillRect(0, 0, W, Hh);
  g.fillStyle = ink; g.strokeStyle = ink;
  // folio
  g.font = `28px ${KI}`; g.textBaseline = 'alphabetic'; g.direction = 'ltr';
  if ('letterSpacing' in g) g.letterSpacing = '5px';
  g.textAlign = 'left'; g.fillText("TRIPLE O'S", 70, 112);
  g.textAlign = 'right'; g.fillText('ISSUE 01', W - 70, 112);
  g.globalAlpha = 0.4; g.fillRect(70, 136, W - 140, 2); g.globalAlpha = 1;
  // headline
  if ('letterSpacing' in g) g.letterSpacing = '6px';
  g.textAlign = 'left'; g.font = `150px ${KI}`;
  g.fillText('YOUR', 64, 330); g.fillText("O'S", 64, 480);
  // the face shape, as a line
  const face = { cx: 720, cy: 760, w: 380 };
  g.lineWidth = 3.5; g.globalAlpha = 0.85; g.beginPath(); smoothClosed(g, shapeOutline(shape, face.cx, face.cy, face.w)); g.stroke(); g.globalAlpha = 1;
  // the frame on its tint, across the eyes
  const img = await loadImg(productImg(issue));
  const bw = 500, bh = 210, bx = face.cx - bw / 2 - 10, by = face.cy - 150;
  g.fillStyle = issue.tint; roundRect(g, bx, by, bw, bh, 34); g.fill();
  if (img) { const k = Math.min((bw - 40) / img.width, (bh - 30) / img.height); const iw = img.width * k, ih = img.height * k; g.drawImage(img, bx + (bw - iw) / 2, by + (bh - ih) / 2, iw, ih); }
  // cover lines
  g.fillStyle = ink;
  if ('letterSpacing' in g) g.letterSpacing = '0px';
  const rtl = lang === 'ar';
  g.direction = rtl ? 'rtl' : 'ltr'; g.textAlign = rtl ? 'right' : 'left';
  g.font = `300 54px ${AR}`;
  g.fillText(line, rtl ? W - 70 : 70, 1170);
  g.direction = 'ltr';
  if ('letterSpacing' in g) g.letterSpacing = '4px';
  g.font = `26px ${KI}`; g.textAlign = rtl ? 'right' : 'left';
  g.fillText(names.slice(0, 3).join(' · ').toUpperCase(), rtl ? W - 70 : 70, 1226);
  g.globalAlpha = 0.7; g.fillText('OOO.SA', rtl ? W - 70 : 70, 1276); g.globalAlpha = 1;
  return cv;
}
