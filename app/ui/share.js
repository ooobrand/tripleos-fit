/**
 * app/ui/share.js — S9 · Share composer «شارك بروفتك» + the 1080 × 1920 share card (docs/03 S9, §11 as replaced by 03a §5).
 * Owns state: share (base).
 *
 * The card is drawn on device with Canvas 2D; the triad is the REAL mark (oHalves → Path2D, D 280, O¹ = the middle
 * V-slit O) and the signature carries the ®. Nothing is uploaded: the PNG goes to the Web Share API (files) chosen by the
 * customer, or to a download / long-press image. Photo capture happens only on a tap («التقط») or a held smile, with the
 * camera stopped again as soon as the single frame is taken (docs/04 §8.8).
 */
import { ensureStyles, personaTitle, trayPicks, colourwayOf } from './results.js';
import { faceBox, drawFaceCrop } from './tryon.js';
import { markPaths, markLayout, regMark, oHalves, yourOPoints, OOO } from './ooo.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Card geometry (03a §5) — pure, tested in tests/ui-results.test.js
// ═════════════════════════════════════════════════════════════════════════════════════════════
export const CARD = Object.freeze({
  W: 1080, H: 1920, safeTop: 220, safeBottom: 1540, sideMin: 140, sideMax: 940, sideFrom: 880,
  mark: Object.freeze({ D: 64, x0: 540 - (OOO.aspect * 64) / 2, y0: 244 }),        // centred (430.88 with the measured master)
  edition: 346, i: 392, persona: 504, personaMaxW: 900, personaMin: 96, sur: 570,
  triad: Object.freeze({ D: 280, x0: 540 - (OOO.aspect * 280) / 2, y0: 600 }),
  counterR: 123.2, halo: Object.freeze({ x: 540, y: 740, r: 240 }),
  eyeLine: Object.freeze({ y: 740 + OOO.slitOffset * 280, x0: 60, x1: 1020 }),   // through the eye O's SLIT centre (03a §1.2)
  midline: Object.freeze({ x: 540, y0: 588, y1: 900 }),
  labels: 940, names: 980, yourO: Object.freeze({ cy: 1100, h: 150 }), compliment: Object.freeze([1250, 1294]), complimentMaxW: 800,
  size: 1360, hook: 1440, link: 1500,
});
/** The three counters: O¹ is always the middle V-slit O; O² sits at the inline-start (AR: the right). */
export function triadSlots(lang) {
  const m = markLayout(CARD.triad.D, CARD.triad.x0, CARD.triad.y0);
  const [L, M, R] = m.centres;
  const start = lang === 'ar' ? R : L, end = lang === 'ar' ? L : R;
  return [{ slot: 1, cx: M[0], cy: M[1], axis: 'v' }, { slot: 2, cx: start[0], cy: start[1], axis: 'h' }, { slot: 3, cx: end[0], cy: end[1], axis: 'h' }];
}
/** Below y 880 every label stays inside x 140–940 (TikTok rail): clamp a centred label of width w. */
export function clampLabelX(cx, w) { return Math.max(CARD.sideMin + w / 2, Math.min(CARD.sideMax - w / 2, cx)); }
/** Share URL (friend link ?from=<persona id>, main.js parseParams). */
export function shareLink(origin, pathname, personaId) {
  const u = new URL(pathname || '/', origin);
  if (personaId) u.searchParams.set('from', personaId);
  return u.href;
}
/** The store's product page, when the store and the product are known (docs/05 X-14): a link that can still buy. */
export function storeProductLink(storeBase, productId) {
  if (!storeBase || productId == null || !/^[A-Za-z0-9_-]{1,32}$/.test(String(productId))) return null;
  try { return new URL(`/redirect/products/${encodeURIComponent(productId)}`, storeBase).href; } catch { return null; }
}
/**
 * Canvas text in an RTL context (docs/05 X-10): every numeric run is wrapped in U+2066 … U+2069 (LRI … PDI) so «139–143»
 * never reorders; Arabic display text widens each word space with a U+2009 thin space (Reem Kufi's space is 0.13 em).
 */
export const isolateNumbers = (text) => String(text ?? '').replace(/[±+⌀−]?\d[\d.,]*(?:\s?[–\-/×□]\s?[±+⌀−]?\d[\d.,]*)*/g, (m) => `\u2066${m}\u2069`);
export const widenSpaces = (text) => String(text ?? '').replace(/ /g, ' \u2009');

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Card renderer (Canvas 2D). data is fully resolved (text in the card language, images ready).
// ═════════════════════════════════════════════════════════════════════════════════════════════
const BONE = '#F5F1E9', KOHL = '#0B0A09', KOHL8 = '#15130F', BRASS = '#C9A96E', ASH3 = '#A39B8F';
const bone = (a) => `rgba(245,241,233,${a})`;
const FONT = {
  display: (lang, w, px) => (lang === 'ar' ? `${w} ${px}px "Reem Kufi", "Readex Pro", sans-serif` : `${px}px "Instrument Serif", Georgia, serif`),
  ui: (w, px) => `${w} ${px}px "Readex Pro", system-ui, sans-serif`,
  serif: (px, italic = true) => `${italic ? 'italic ' : ''}${px}px "Instrument Serif", Georgia, serif`,
  mono: (px) => `${px}px "DM Mono", ui-monospace, monospace`,
};

export function drawCard(g, d) {
  const { W, H } = CARD, lang = d.lang;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.direction = lang === 'ar' ? 'rtl' : 'ltr';
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  // background · grain 6 %
  g.fillStyle = KOHL; g.fillRect(0, 0, W, H);
  if (d.grain) { g.globalAlpha = 0.06; g.fillStyle = g.createPattern(d.grain, 'repeat'); g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
  // O¹ halo (under the counters)
  const hl = CARD.halo, rg = g.createRadialGradient(hl.x, hl.y, 0, hl.x, hl.y, hl.r);
  rg.addColorStop(0, bone(0.10)); rg.addColorStop(1, bone(0));
  g.fillStyle = rg; g.fillRect(hl.x - hl.r, hl.y - hl.r, 2 * hl.r, 2 * hl.r);

  // signature mark D 64 + ® (03a §1.4)
  g.fillStyle = BONE;
  for (const p of markPaths(CARD.mark.D, CARD.mark.x0, CARD.mark.y0)) g.fill(new Path2D(p));
  drawReg(g, regMark(CARD.mark.D, CARD.mark.x0, CARD.mark.y0), CARD.mark.D);

  // edition · «أنا» · persona · surtitle
  drawEdition(g, d.edition, lang);
  if (d.title) {
    g.fillStyle = ASH3; g.font = FONT.ui(400, 34); g.fillText(d.iLabel, W / 2, CARD.i);
    g.fillStyle = BONE;
    let px = lang === 'ar' ? 128 : 120;
    const title = lang === 'ar' ? widenSpaces(d.title) : d.title;
    for (;;) { g.font = FONT.display(lang, 600, px); if (g.measureText(title).width <= CARD.personaMaxW || px <= CARD.personaMin) break; px -= 4; }
    g.fillText(title, W / 2, CARD.persona);
    if (d.sur) {
      g.fillStyle = bone(0.7);
      g.font = lang === 'ar' ? FONT.serif(42) : FONT.display('ar', 500, 40);
      g.direction = lang === 'ar' ? 'ltr' : 'rtl';
      g.fillText(fitText(g, d.sur, CARD.personaMaxW), W / 2, CARD.sur);
      g.direction = lang === 'ar' ? 'rtl' : 'ltr';
    }
  }

  // axis hairlines (drawn before the counters: they show in the gaps and through the slits)
  g.strokeStyle = bone(0.10); g.lineWidth = 1;
  g.beginPath(); g.moveTo(CARD.eyeLine.x0, CARD.eyeLine.y + 0.5); g.lineTo(CARD.eyeLine.x1, CARD.eyeLine.y + 0.5); g.stroke();
  g.setLineDash([6, 10]); g.beginPath(); g.moveTo(CARD.midline.x + 0.5, CARD.midline.y0); g.lineTo(CARD.midline.x + 0.5, CARD.midline.y1); g.stroke(); g.setLineDash([]);

  // the triad: counters first, then the real mark rings on top
  for (const s of triadSlots(lang)) {
    const content = d.counters?.get(s.slot);
    g.save(); g.beginPath(); g.arc(s.cx, s.cy, CARD.counterR, 0, Math.PI * 2); g.clip();
    g.fillStyle = KOHL8; g.fillRect(s.cx - CARD.counterR, s.cy - CARD.counterR, 2 * CARD.counterR, 2 * CARD.counterR);
    if (content?.image) g.drawImage(content.image, s.cx - CARD.counterR, s.cy - CARD.counterR, 2 * CARD.counterR, 2 * CARD.counterR);
    else if (content?.sigil) drawSigil(g, content.sigil, s.cx, s.cy, s.slot === 1 ? BONE : bone(0.7));
    g.restore();
  }
  g.fillStyle = BONE;
  for (const s of triadSlots(lang)) for (const p of oHalves(s.cx, s.cy, CARD.triad.D, { axis: s.axis })) g.fill(new Path2D(p));

  // labels «O¹ الأنسب» and frame names, clamped to x 140–940
  for (const s of triadSlots(lang)) {
    const lab = d.labels?.get(s.slot); if (!lab) continue;
    const col = s.slot === 1 ? BONE : bone(0.7);
    drawSlotLabel(g, s.cx, CARD.labels, s.slot, lab.role, lang, col);
    if (lab.name) {
      g.fillStyle = bone(0.7);
      g.font = lang === 'ar' ? FONT.display('ar', 500, 26) : FONT.serif(26);
      // «أبها N°3»: an en space keeps the Latin number from touching the Arabic name in the RTL run
      const txt = fitText(g, lab.name.replace(/\s+(N°)/,' $1'), 260), w = g.measureText(txt).width;
      g.fillText(txt, clampLabelX(s.cx, w), CARD.names);
    }
  }

  // Your O (brass, 3 px, V slit |x| < 0.12 h)
  if (d.contour?.length) {
    const hh = CARD.yourO.h, cx = W / 2, cy = CARD.yourO.cy, band = 0.12 * hh;
    g.save();
    g.beginPath(); g.rect(0, cy - hh, cx - band, 2 * hh); g.rect(cx + band, cy - hh, W, 2 * hh); g.clip();
    g.strokeStyle = BRASS; g.lineWidth = 3; g.lineJoin = 'round';
    g.beginPath();
    d.contour.forEach(([x, y], i) => { const X = cx + x * hh, Y = cy + y * hh; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); });
    g.closePath(); g.stroke(); g.restore();
  }
  // compliment (2 lines max, 800 wide)
  if (d.compliment) {
    g.fillStyle = bone(0.8); g.font = FONT.ui(400, 30);
    wrap(g, d.compliment, CARD.complimentMaxW, 2).forEach((line, i) => g.fillText(lang === 'ar' ? isolateNumbers(line) : line, W / 2, CARD.compliment[i]));
  }
  if (d.size) { g.fillStyle = BRASS; g.font = lang === 'ar' ? FONT.ui(400, 26) : FONT.mono(26); g.fillText(lang === 'ar' ? isolateNumbers(d.size) : d.size, W / 2, CARD.size); }
  g.fillStyle = BONE; g.font = FONT.display(lang, 600, 64); g.fillText(fitText(g, lang === 'ar' ? widenSpaces(d.hook) : d.hook, CARD.sideMax - CARD.sideMin), W / 2, CARD.hook);
  if (d.link) { g.fillStyle = ASH3; g.font = FONT.mono(26); g.direction = 'ltr'; g.fillText(fitText(g, d.link, CARD.sideMax - CARD.sideMin), W / 2, CARD.link); }
  g.restore();
}
function drawReg(g, r, D) {
  // the ® of assets/brand/ooo-mark-r.svg, drawn in master units around its centre (ring r 6, stroke 1 at D 100)
  const k = D / 100;
  g.save(); g.translate(r.cx, r.cy); g.scale(k, k);
  g.strokeStyle = BONE; g.lineWidth = 1;
  g.beginPath(); g.arc(0, 0, 6, 0, Math.PI * 2); g.stroke();
  g.translate(-332.6, 24.4);
  g.stroke(new Path2D('M330.60 -21.20V-27.50H332.95A1.525 1.525 0 0 1 332.95 -24.45H330.60M332.50 -24.45L334.80 -21.20'));
  g.restore();
}
function drawEdition(g, text, lang) {
  const m = /^(.*?)(Look.*)$/.exec(text || '');
  g.fillStyle = bone(0.6);
  if (!m) { g.font = FONT.ui(500, 26); g.fillText(text || '', CARD.W / 2, CARD.edition); return; }
  const [, a, b] = m;
  g.font = FONT.ui(500, 26); const wa = g.measureText(a).width;
  g.font = FONT.mono(26); const wb = g.measureText(b).width;
  const x0 = CARD.W / 2 - (wa + wb) / 2;
  g.save(); g.textAlign = 'left'; g.direction = 'ltr';
  if (lang === 'ar') { g.font = FONT.mono(26); g.fillText(b, x0, CARD.edition); g.font = FONT.ui(500, 26); g.direction = 'rtl'; g.textAlign = 'right'; g.fillText(a, x0 + wa + wb, CARD.edition); }
  else { g.font = FONT.ui(500, 26); g.fillText(a, x0, CARD.edition); g.font = FONT.mono(26); g.fillText(b, x0 + wa, CARD.edition); }
  g.restore();
}
function drawSlotLabel(g, cx, y, slot, role, lang, col) {
  g.save(); g.fillStyle = col; g.textAlign = 'left'; g.direction = 'ltr';
  const D = 24, wO = D;
  g.font = FONT.mono(17); const wS = g.measureText(String(slot)).width;
  g.font = FONT.ui(500, 28); const wN = g.measureText(role).width;
  const gap = 10, w = wO + wS + 2 + gap + wN, x = clampLabelX(cx, w) - w / 2;
  const oX = lang === 'ar' ? x + wN + gap : x, nX = lang === 'ar' ? x : x + wO + wS + 2 + gap;
  for (const d of oHalves(oX + D / 2, y - 9, D, { axis: slot === 1 ? 'v' : 'h' })) g.fill(new Path2D(d));
  g.font = FONT.mono(17); g.fillText(String(slot), oX + wO + 2, y - 15);
  g.font = FONT.ui(500, 28); g.direction = lang === 'ar' ? 'rtl' : 'ltr'; g.textAlign = lang === 'ar' ? 'right' : 'left';
  g.fillText(role, lang === 'ar' ? nX + wN : nX, y);
  g.restore();
}
function drawSigil(g, s, cx, cy, colour) {
  const k = Math.min(200 / s.w, 120 / s.h);
  g.save(); g.translate(cx - (s.w * k) / 2, cy - (s.h * k) / 2); g.scale(k, k);
  g.strokeStyle = colour; g.lineWidth = 2 / k; g.lineJoin = 'round'; g.lineCap = 'round';
  for (const p of s.paths) { g.globalAlpha = p.opacity; g.stroke(p.path); }
  g.restore();
}
function fitText(g, text, maxW) {
  if (g.measureText(text).width <= maxW) return text;
  let s = text; while (s.length > 1 && g.measureText(`${s}…`).width > maxW) s = s.slice(0, -1);
  return `${s}…`;
}
function wrap(g, text, maxW, maxLines) {
  const words = String(text).split(/\s+/), lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (g.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { const keep = lines.slice(0, maxLines); keep[maxLines - 1] = fitText(g, `${keep[maxLines - 1]} ${lines.slice(maxLines).join(' ')}`, maxW); return keep; }
  return lines;
}
/** Silhouette paths of a frame (render/frames.js frameToSVG strokeOnly) → Path2D list. */
export function sigilOf(F, frame, cw) {
  const svgText = F.frameToSVG(frame, cw, { strokeOnly: true, strokeWidth: 2 });
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svgText);
  const paths = [...svgText.matchAll(/<path d="([^"]+)"(?: opacity="([\d.]+)")?/g)].map((m) => ({ path: new Path2D(m[1]), opacity: m[2] ? +m[2] : 1 }));
  return { w: vb ? +vb[1] : 200, h: vb ? +vb[2] : 80, paths };
}
function grainTile(size = 192) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), img = g.createImageData(size, size);
  let s = 11; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < img.data.length; i += 4) { const v = rnd() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  g.putImageData(img, 0, 0); return c;
}
async function fontsReady() {
  if (typeof document === 'undefined' || !document.fonts?.load) return;
  const loads = ['600 128px "Reem Kufi"', '500 26px "Reem Kufi"', '400 120px "Instrument Serif"', 'italic 42px "Instrument Serif"',
    '500 28px "Readex Pro"', '400 30px "Readex Pro"', '26px "DM Mono"'].map((f) => document.fonts.load(f).catch(() => null));
  await Promise.race([Promise.all(loads).then(() => document.fonts.ready), new Promise((r) => setTimeout(r, 2500))]);
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// S9 screen
// ═════════════════════════════════════════════════════════════════════════════════════════════
export async function mount(root, ctx) {
  await ensureStyles();
  const C = ctx.components, { h } = C;
  const { stage, engine, tracker, env } = ctx.services;
  const RM = () => ctx.flags.reducedMotion;
  const F = await ctx.services.render.frames();
  const analysis = ctx.store.get('analysis'), rec = analysis.recommendation;
  const picks = trayPicks(rec);
  const edition = ctx.fmt.edition();
  root.classList.add('screen--kohl', 'share');
  stage.stopCamera('share');
  ctx.chrome.set({ start: 'back', center: null, end: null });

  const title = () => personaTitle(analysis, ctx.lang, ctx.t);
  const bridge = ctx.services.bridge;
  const storeBase = bridge?.embedded ? bridge.parentOrigin : bridge?.storeUrl;
  const productId = bridge?.init?.productId || ctx.store.get('pid') || null;
  const link = () => storeProductLink(storeBase, productId) || shareLink(location.origin, location.pathname, analysis.shape?.persona?.id || null);

  // composer
  const cardCanvas = h('canvas', { class: 'share-card', width: CARD.W, height: CARD.H, role: 'img' });
  const spinner = C.spinnerEl({ D: 24 });
  const preview = h('div', { class: 'share-preview is-busy' }, cardCanvas, h('div', { class: 'share-preview__busy' }, spinner));
  let withFace = false, showSize = false, captured = null;
  const faceChips = C.choiceChips({ options: [{ value: 'no', label: 's9.noface' }, { value: 'yes', label: 's9.face' }], value: 'no', allowNone: false,
    onChange: (v) => { withFace = v === 'yes'; renderControls(); rerender(); } });
  const size = rec.size;
  const sizeSw = size?.available ? C.switchEl({ label: 's9.size', checked: false, onChange: (on) => { showSize = on; rerender(); } }) : null;
  const primaryHost = h('div', { class: 'share-primary' });
  const retakeHost = h('div', { class: 'pair share-retake' });
  root.append(h('div', { class: 'col share-col' },
    h('h1', { class: 'share-title', i18n: 's9.title' }),
    preview,
    h('div', { class: 'share-controls stack' }, h('div', { class: 'cluster cluster--center' }, faceChips.el), sizeSw ? sizeSw.el : null, primaryHost, retakeHost)));

  // share support (files)
  let canShareFiles = false;
  try { canShareFiles = !!navigator.canShare && navigator.canShare({ files: [new File([new Uint8Array(1)], 'x.png', { type: 'image/png' })] }); } catch { canShareFiles = false; }
  const desktop = env.platform === 'desktop';

  function renderControls() {
    primaryHost.replaceChildren(); retakeHost.replaceChildren();
    if (withFace && !captured) primaryHost.append(C.oPill({ label: 's9.snap', onClick: (e) => openCapture(e) }));
    else primaryHost.append(C.oPill({ label: canShareFiles ? 's9.share' : desktop ? 's9.download' : 's9.share', onClick: (_e, btn) => doShare(btn) }));
    if (withFace && captured) retakeHost.append(C.textLink({ label: 's9.retake', onClick: (e) => openCapture(e) }));
  }

  // ── card data ─────────────────────────────────────────────────────────────────────────────────
  const sigils = new Map();
  for (const p of picks) { const f = engine.catalog.frameById(p.frameId); if (f) { try { sigils.set(p.slot, sigilOf(F, f, colourwayOf(f, p.colorwayId))); } catch { /* skip */ } } }
  let faceCounters = null;
  const grain = grainTile();
  const contourPts = (() => {
    const fr = ctx.store.get('still')?.frame; if (!fr) return null;
    try { return yourOPoints(engine.measure.faceContour(fr)); } catch { return null; }
  })();
  function cardData() {
    const lang = ctx.lang, t = (k, v) => ctx.t(k, v, { lang });
    const tt = title();
    const other = lang === 'ar' ? 'en' : 'ar';
    const labels = new Map(picks.map((p) => [p.slot, { role: t(`card.o${p.slot}`), name: engine.catalog.frameById(p.frameId)?.name?.[lang] || '' }]));
    const counters = new Map();
    for (const p of picks) counters.set(p.slot, withFace && faceCounters?.get(p.slot) ? { image: faceCounters.get(p.slot) } : sigils.has(p.slot) ? { sigil: sigils.get(p.slot) } : null);
    const u = new URL(link());
    return {
      lang, grain, edition: t('card.edition', { nnnn: edition }), iLabel: t('card.i'),
      title: tt?.text || null,
      sur: tt?.alt ? `${ctx.t('card.i', null, { lang: other })} ${tt.alt}` : null,
      labels, counters,
      contour: contourPts,
      compliment: tt?.id && ctx.i18n.has(`persona.${tt.id}.line`) ? t(`persona.${tt.id}.line`) : null,
      size: showSize && size?.available ? (size.classes?.label ? t('card.sizeClass', { c: size.classes.label }) : t('card.size', { min: size.rangeMm.min, max: size.rangeMm.max })) : null,
      hook: t('card.hook'),
      link: `${u.host}${u.pathname.replace(/index\.html$/, '')}${u.search}`,
    };
  }
  let rendering = 0;
  async function rerender() {
    const my = ++rendering;
    preview.classList.add('is-busy');
    await fontsReady();
    if (my !== rendering) return;
    drawCard(cardCanvas.getContext('2d'), cardData());
    const tt = title();
    cardCanvas.setAttribute('aria-label', ctx.t('card.alt', { persona: tt?.text || ctx.t('s6.title') }));
    preview.classList.remove('is-busy');
  }

  // ── share / download / long-press image ─────────────────────────────────────────────────────
  async function doShare(btn) {
    await rerender();
    C.setBusy(btn, true);
    const blob = await new Promise((r) => cardCanvas.toBlob(r, 'image/png'));
    C.setBusy(btn, false);
    if (!blob) { ctx.toast({ key: 't.error', kind: 'warn' }); return; }
    const file = new File([blob], `triple-os-fitting-${edition}.png`, { type: 'image/png' });
    const tt = title();
    const text = tt ? ctx.t('s9.shareText', { persona: tt.text, url: link() }) : `${ctx.t('card.hook')} ${link()}`;
    if (canShareFiles && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], text }); ctx.toast({ key: 's9.tip' }); return; }
      catch (e) { if (e?.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(blob);
    ctx.onCleanup(() => URL.revokeObjectURL(url));
    if (desktop) {
      const a = h('a', { href: url, download: file.name }); document.body.append(a); a.click(); a.remove();
      ctx.toast({ key: 's9.tip' });
    } else openViewer(url);
  }
  function openViewer(url) {
    const img = h('img', { class: 'share-viewer__img', src: url, alt: ctx.t('card.alt', { persona: title()?.text || ctx.t('s6.title') }) });
    const close = C.iconBtn({ iconName: 'close', label: 'chrome.back', smoked: true, cls: 'share-viewer__close', onClick: () => viewer.remove() });
    const viewer = h('div', { class: 'share-viewer', role: 'dialog', 'aria-modal': 'true' }, close, img, h('p', { class: 'share-viewer__hint', i18n: 's9.save' }));
    root.append(viewer);
    C.afterPaint(() => close.focus());
  }

  // ── capture: «التقط» or a held smile; single frame; camera off again ──────────────────────────
  let cap = null;
  async function openCapture(e) {
    if (cap) return;
    const cameraStart = stage.startCamera();              // inside the tap (docs/04 §2.1)
    cameraStart.catch(() => {});
    const snapBtn = h('button', { class: 'share-snap', type: 'button', i18nAria: 's9.snap' }, C.markEl({ D: 12, label: false, ordered: true, solid: true, cls: 'share-count' }), h('span', { class: 'share-count__n', 'aria-hidden': 'true' }));
    const cancelBtn = C.ringBtn({ label: 'chrome.back', compact: true, smoked: true, cls: 'share-cancel', onClick: () => closeCapture() });
    const hint = h('p', { class: 'share-hint smoked', i18n: 's9.smile' });
    const flash = h('div', { class: 'share-flash', 'aria-hidden': 'true' });
    const view = h('div', { class: 'share-capture' }, cancelBtn, hint, h('div', { class: 'share-snapwrap' }, snapBtn), flash);
    cap = { view, snapBtn, flash, tr: null, off: null, counting: false, smileSince: null };
    root.classList.add('is-capturing'); root.append(view);
    ctx.chrome.set({ visible: false });
    snapBtn.addEventListener('click', () => countdown());
    try { await cameraStart; } catch { ctx.toast({ key: 't.error', kind: 'warn' }); closeCapture(); return; }
    if (!cap) return;
    stage.setMode('live'); stage.run(); tracker.current?.setMotion?.('idle');
    // O¹ on the face while framing the shot
    const o1 = picks.find((p) => p.slot === 1) || picks[0];
    const tr = await ctx.services.tryon(stage.overlay, {});
    if (!cap) { tr.destroy(); return; }
    cap.tr = tr;
    const { viewW, viewH, videoW, videoH } = stage.size;
    tr.resize(viewW, viewH, videoW, videoH); tr.setMetrics(ctx.store.get('metrics'));
    const f1 = o1 && engine.catalog.frameById(o1.frameId); if (f1) tr.setFrame(f1, o1.colorwayId);
    cap.off = ctx.onFrame(({ frame, pose, t }) => {
      if (!cap?.tr) return;
      cap.tr.update(frame, pose); cap.tr.render();
      // smile-to-snap (G11): mean mouthSmile > 0.6 held 300 ms, pose inside the S3 gates
      const b = frame?.blendshapes, gt = engine.CALIBRATION.gates;
      const smile = b ? ((b.mouthSmileLeft ?? 0) + (b.mouthSmileRight ?? 0)) / 2 : 0;
      const poseOk = pose && Math.abs(pose.yaw) <= gt.yawMax && Math.abs(pose.pitch) <= gt.pitchMax && Math.abs(pose.roll) <= gt.rollMax;
      if (!cap.counting && smile > 0.6 && poseOk) { cap.smileSince ??= t; if (t - cap.smileSince >= 300) countdown(); }
      else cap.smileSince = null;
    });
  }
  function closeCapture() {
    if (!cap) return;
    cap.off?.(); cap.tr?.destroy(); clearOverlay();
    cap.view.remove(); cap = null;
    root.classList.remove('is-capturing');
    stage.stopCamera('share');
    ctx.chrome.set({ start: 'back', center: null, end: null, visible: true });
  }
  const clearOverlay = () => { const c = stage.overlay; c.getContext('2d').clearRect(0, 0, c.width, c.height); };
  async function countdown() {
    if (!cap || cap.counting) return;
    cap.counting = true;
    const os = [...cap.snapBtn.querySelectorAll('.o')];
    const order = ctx.lang === 'ar' ? [...os].reverse() : os;
    const num = cap.snapBtn.querySelector('.share-count__n');
    for (let i = 3; i > 0; i--) {
      if (!cap) return;
      if (RM()) num.textContent = String(i);
      else order[3 - i].classList.add('is-draining');
      ctx.sound.play('tink', { n: 3 - i });
      await new Promise((r) => ctx.timeout(r, 1000));
    }
    if (!cap) return;
    if (!RM()) C.pulseClass(cap.flash, 'is-on', 260);
    await capture();
  }
  async function capture() {
    const shot = stage.freeze();                           // one frame, memory only
    const frame = shot.frame;
    stage.stopCamera('share');
    if (!frame) { ctx.toast({ key: 'f2.selfie.bad', kind: 'warn' }); closeCapture(); return; }
    faceCounters = await renderFaceCounters(shot, frame);
    captured = true;
    closeCapture();
    renderControls(); await rerender();
    ctx.announce(ctx.t('card.alt', { persona: title()?.text || ctx.t('s6.title') }));
  }
  /** Each counter: the captured face as a duotone, wearing its pick in TRUE colour (the same landmarks for all three). */
  async function renderFaceCounters(shot, frame) {
    const out = new Map();
    const box = faceBox(frame, stage, engine.landmarks.FACE_OVAL, 1.2); if (!box) return out;
    const P = 320;
    const pose = engine.geometry.poseForFrame(frame);
    const faceLayer = shot.coords === 'video' ? { src: shot.canvas, kind: 'video' } : { src: shot.canvas, kind: 'view' };
    const faceCv = h('canvas', { width: P, height: P });
    const fg = faceCv.getContext('2d');
    drawFaceCrop(fg, P, box, [faceLayer], stage);
    const { duotone } = await import('./results.js');
    duotone(fg, P, P);
    const { viewW, viewH, videoW, videoH } = stage.size;
    for (const p of picks) {
      const f = engine.catalog.frameById(p.frameId); if (!f) continue;
      const off = h('canvas');
      const tr = await ctx.services.tryon(off, { dpr: 1 });
      tr.resize(viewW, viewH, videoW, videoH); tr.setMetrics(ctx.store.get('metrics'));
      tr.setFrame(f, p.colorwayId, { animate: false });
      tr.update(frame, pose); tr.render();
      const cv = h('canvas', { width: P, height: P }), g = cv.getContext('2d');
      g.drawImage(faceCv, 0, 0);
      drawFaceCrop(g, P, box, [{ src: off, kind: 'view' }], stage);
      tr.destroy();
      out.set(p.slot, cv);
    }
    return out;
  }

  // header «رجوع» → S6: start the camera INSIDE that tap and hand the promise over (docs/04 §2.1)
  ctx.on('chrome:back', () => {
    const m = ctx.store.get('metrics');
    const h0 = ctx.fsm.history.filter((x) => !['detail', 'bag', 'paused', 'prime', 'share'].includes(x));
    if (h0[h0.length - 1] !== 'tryon') return;                    // only when «رجوع» lands on the live try-on
    if (cap || stage.live || !m || m.source === 'photo' || m.source === 'manual') return;
    const p = stage.startCamera(); p.catch(() => {}); ctx.store.set({ _cameraStart: p });
  });

  renderControls();
  await rerender();
  ctx.announce(ctx.t('s9.title'));

  return {
    on(type) { if (type === 'lang' || type === 'gender') { renderControls(); rerender(); } },
    unmount() { rendering++; closeCapture(); clearOverlay(); },
  };
}
