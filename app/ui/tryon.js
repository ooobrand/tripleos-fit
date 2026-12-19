/**
 * app/ui/tryon.js — S6 · «التجربة الافتراضية», the classic studio (app/ui/classic.js). Before the classic look this was
 * «ثلاثيّتك / Your Triple O» (docs/03 S6 as updated by 03a §4.6): three live portals in a sheet.
 * Owns state: tryon (base for the detail / bag overlays).
 *
 * The docked stage wears the selected frame (render/tryon.js createTryOn on the overlay canvas). Every verdict, reason
 * and size shown here comes from engine/recommend.js output (store.analysis.recommendation) or engine scoreFrame — the
 * UI never ranks or scores anything itself.
 *
 * Exports the face-crop helpers S7 / S9 reuse (faceBox, drawFaceCrop, drawFrameArt).
 */
import { ensureStyles, trayPicks, colourwayOf, scoredFor, isSoldOut, saneReasons, outOfRange, productIdOf } from './results.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Face-crop helpers (shared with detail.js / share.js)
// ═════════════════════════════════════════════════════════════════════════════════════════════
/** Face box in UNMIRRORED view px (the canvases' own space): centre + square side = face size × pad. */
export function faceBox(frame, stage, ovalIdx, pad = 1.25) {
  if (!frame?.landmarks || !ovalIdx?.length) return null;
  const { viewW } = stage.size;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const i of ovalIdx) {
    const [xs, y] = stage.map(frame.landmarks[3 * i], frame.landmarks[3 * i + 1]);
    const x = viewW - xs;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (!isNum(x0) || !isNum(y1)) return null;
  const s = Math.max(x1 - x0, y1 - y0) * pad;
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 - s * 0.02, s };
}
/** Exponential smoothing of a face box (render only, never a measurement). */
export function smoothBox(prev, next, a = 0.3) {
  if (!next) return prev; if (!prev) return { ...next };
  return { cx: prev.cx + (next.cx - prev.cx) * a, cy: prev.cy + (next.cy - prev.cy) * a, s: prev.s + (next.s - prev.s) * a };
}
/**
 * Draw the face crop into a square target (mirrored, as the customer sees themself).
 * layers: [{ src, kind: 'view' | 'video' }] — 'view' = a canvas that spans the view (stage canvas, try-on overlays),
 * 'video' = the <video> element (object-fit cover).
 */
export function drawFaceCrop(g, P, box, layers, stage) {
  if (!box) return;
  const { viewW, viewH, videoW, videoH } = stage.size;
  const x0 = box.cx - box.s / 2, y0 = box.cy - box.s / 2, k = P / box.s;
  g.setTransform(-k, 0, 0, k, P + k * x0, -k * y0);
  for (const L of layers) {
    const src = L.src; if (!src) continue;
    try {
      if (L.kind === 'video') {
        const vw = src.videoWidth || videoW, vh = src.videoHeight || videoH; if (!vw || !vh) continue;
        const sc = Math.max(viewW / vw, viewH / vh), ox = (viewW - vw * sc) / 2, oy = (viewH - vh * sc) / 2;
        g.drawImage(src, (x0 - ox) / sc, (y0 - oy) / sc, box.s / sc, box.s / sc, x0, y0, box.s, box.s);
      } else {
        const f = src.width / viewW; if (!(f > 0)) continue;
        g.drawImage(src, x0 * f, y0 * f, box.s * f, box.s * f, x0, y0, box.s, box.s);
      }
    } catch { /* source not ready */ }
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
}
/** Product shot of a frame (render/frames.js drawThumbnail) into a canvas sized w × h CSS px. */
export function drawFrameArt(canvas, F, frame, cw, { w, h, dpr = Math.min(devicePixelRatio || 1, 2), backdrop = 'none', view = 'front' } = {}) {
  if (!canvas || !F || !frame) return;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  try { F.drawThumbnail(g, frame, cw, { x: 0, y: 0, w, h, view, backdrop }); } catch (e) { console.error('[facefit] thumbnail', e); }
  g.setTransform(1, 0, 0, 1, 0, 0);
  // a real product's photo front may still be loading: redraw once it is there (the parametric stand-in shows until then)
  const url = frame.geometry?.kind === 'image' && view !== 'three-quarter' ? frame.geometry.front : null;
  if (url && F.loadFront && !F.frontImage?.(url)) F.loadFront(url).then((img) => { if (img && canvas.isConnected) drawFrameArt(canvas, F, frame, cw, { w, h, dpr, backdrop, view }); });
}
/** Swatch items from the catalogue colourways (frame colour; sun colourways show their lens tint on the lower half). */
export function swatchItems(frame, lang) {
  return (frame?.colorways || []).map((cw) => {
    const f = cw.frame || {}, L = cw.lens || {};
    const base = f.pattern === 'crystal' ? `color-mix(in srgb, ${f.base || '#E9E5DC'} ${Math.round((f.opacity ?? 0.4) * 100)}%, #15130F)` : (f.base || '#141416');
    const color = L.clear === false && L.tint ? `linear-gradient(180deg, ${base} 0 52%, ${L.tint} 52% 100%)` : base;
    return { id: cw.id, color, kind: f.pattern === 'tortoise' ? 'tortoise' : '', label: cw.name?.[lang] || cw.id };
  });
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// S6 screen — «التجربة الافتراضية», the classic studio (app/ui/classic.js, styles/classic.css)
// ═════════════════════════════════════════════════════════════════════════════════════════════
/**
 * The camera box (the docked stage) wears the selected frame through render/tryon.js; «غيّر النظارة» goes back to the
 * grid; the round shutter takes a photo of the box (memory only — shared or saved by the customer's own tap). Under the
 * box: the honesty note, the product bar (photo · name · price · size), the match card (the ENGINE's verdict for this
 * frame and its own reasons) and the actions: add to the cart (the bag overlay → the store bridge), why it suits me
 * (S7 detail), copy the product link.
 */
export async function mount(root, ctx) {
  await ensureStyles();
  const C = ctx.components, { h } = C;
  const K = await import('./classic.js');
  const V = await import('./cover.js');
  const { stage, engine, tracker, bridge } = ctx.services;
  const RM = () => ctx.flags.reducedMotion;
  const F = await ctx.services.render.frames();
  const demoSold = ctx.flags.demo ? (new URLSearchParams(location.search).get('soldout') || '').split(',').filter(Boolean) : [];

  const analysis = ctx.payload.analysis || ctx.store.get('analysis');
  const rec = analysis.recommendation;
  const metrics = () => ctx.store.get('metrics');
  const prefs = () => ctx.store.get('prefs') || {};
  const frameById = (id) => engine.catalog.frameById(id);
  const soldOut = (id, cwId) => isSoldOut(frameById(id), cwId ?? null, demoSold);

  // mode: 'live' (camera / demo stream) · 'still' (photo, frozen portrait) · 'sigil' (no camera: the product alone).
  // The face try-on is off (owner, 2026-12-17: the flat frame on the face does not look good; it returns as 3D frames),
  // so the studio always shows the product itself and the camera is stopped here.
  let mode = 'sigil';
  root.classList.add('c-page', 'c-studio', 'tryon', 'v-page', 'v-frame');

  // selection: the tapped card, else the stored one, else the engine's first pick
  let sel = ctx.payload.selected || ctx.store.get('selected');
  if (!sel || !frameById(sel.frameId)) { const p = trayPicks(rec)[0]; sel = p ? { slot: p.slot, frameId: p.frameId, colorwayId: p.colorwayId } : null; }
  if (sel) ctx.store.set({ selected: sel });
  const current = () => ctx.store.get('selected') || sel;
  const currentFrame = () => frameById(current()?.frameId);
  const nameOf = (f) => f?.name?.[ctx.lang] || f?.name?.en || f?.id || '';

  // ── layout ──────────────────────────────────────────────────────────────────────────────────
  const statusText = h('span', { i18n: 'c.studio.live' });
  const status = h('div', { class: 'c-pill-w', role: 'status', hidden: true }, h('span', { class: 'c-pill-w__dot', 'aria-hidden': 'true' }), statusText);
  const change = h('button', { class: 'c-change', type: 'button' }, K.icon(ctx, 'swap'), h('span', { i18n: 'c.studio.change' }));
  const hint = h('div', { class: 'c-snaphint', i18n: 'c.studio.hint' });
  const snap = h('button', { class: 'c-snap', type: 'button', i18nAria: 'c.studio.snap' });
  const flash = h('div', { class: 'c-flash', 'aria-hidden': 'true' });
  const shotImg = h('img', { alt: '' });
  const retake = h('button', { class: 'c-pc', type: 'button' }, K.icon(ctx, 'retake'), h('span', { i18n: 'c.studio.retake' }));
  const shareShot = h('button', { class: 'c-pc c-pc--gold', type: 'button' }, K.icon(ctx, 'share'), h('span', { i18n: 'c.studio.share' }));
  const shot = h('div', { class: 'c-shot', hidden: true }, shotImg, h('div', { class: 'c-shot__actions' }, retake, shareShot));
  const loading = h('div', { class: 'c-loading' }, h('div', { class: 'c-spin', 'aria-hidden': 'true' }), h('p', { i18n: 'a11y.loading' }));
  // «غلاف» (app/ui/cover.js): the page takes the frame's colour. The deep block carries its number in the issue and the
  // ENGINE's verdict as a cover line (SUITS YOU · «تليق فيك مرّة» …); the photo sits on the frame's tint with the gold
  // guarantee seal; then its colour and price, the engine's first reason as a pull quote, and the two buttons.
  const camBox = h('div', { class: 'c-cam v-photo' }, status, hint, snap, flash, shot, loading);
  const head = h('div', { class: 'v-fhead v-deep' });
  const bar = h('div', { class: 'v-finfo' });
  const twins = h('div', { class: 'v-twins', role: 'group', i18nAria: 'v.f.colour', hidden: true });
  const matchCard = h('div', { class: 'v-why' });
  const actions = h('div', { class: 'v-duo v-factions' });
  const more = h('div', { class: 'v-fmore' });
  root.append(h('div', { class: 'v-sheet' },
    head,
    h('div', { class: 'v-photowrap' }, camBox, V.seal(ctx)),
    h('div', { class: 'v-fbody' }, bar, twins, matchCard, actions, more)));
  let undock = mode === 'sigil' ? () => {} : K.dockStage(ctx, camBox);
  change.addEventListener('click', () => toGrid());
  function toGrid() { ctx.go('results', { back: true }); }

  // ── the try-on on the docked stage ──────────────────────────────────────────────────────────
  let tr = null, alive = true, lastFrame = null, lastPose = null, lostSince = null, stillRaf = 0;
  function toSigil() {
    mode = 'sigil'; undock(); undock = () => {};
    stage.setMode('off');
    camBox.classList.add('is-sigil');
    for (const el of [status, hint, snap, loading]) el.hidden = true;
    drawSigil();
  }
  const sigilArt = h('div', { class: 'c-sigil' });
  function drawSigil() {
    if (mode !== 'sigil') return;
    const f = currentFrame(); if (!f) return;
    const img = K.productImage(f);
    sigilArt.replaceChildren(img ? h('img', { src: img, alt: '' }) : h('canvas', { 'aria-hidden': 'true' }));
    if (!sigilArt.isConnected) camBox.prepend(sigilArt);
    if (!img) requestAnimationFrame(() => { const w = camBox.getBoundingClientRect().width * 0.8 || 260; drawFrameArt(sigilArt.firstElementChild, F, f, colourwayOf(f, current().colorwayId), { w, h: w * 0.45 }); });
  }
  async function initStage() {
    // a camera start handed over from the previous screen's tap (docs/04 §2.1) — always consumed, never reused
    const handed = ctx.payload.cameraStart || ctx.store.get('_cameraStart');
    if (ctx.store.get('_cameraStart')) ctx.store.set({ _cameraStart: null });
    if (mode === 'live') {
      try {
        if (handed && !stage.live) await handed;
        if (!stage.live) await stage.startCamera();
      } catch { mode = ctx.store.get('still')?.canvas ? 'still' : 'sigil'; }
    }
    if (!alive) return;
    if (mode === 'still' && !ctx.store.get('still')?.canvas) mode = 'sigil';
    if (mode === 'sigil') {
      if (stage.live) stage.stopCamera('studio');
      else if (handed) handed.then(() => { if (stage.live) stage.stopCamera('studio'); }, () => {});
      toSigil(); return;
    }
    tr = await ctx.services.tryon(stage.overlay, {});
    if (!alive) { tr.destroy(); tr = null; return; }
    if (ctx.store.get('lite')) tr.setEffects({ quality: 'lite' });
    const { viewW, viewH, videoW, videoH } = stage.size;
    tr.resize(viewW, viewH, videoW, videoH);
    tr.setMetrics(metrics());
    putCurrent({ animate: false });
    if (mode === 'still') enterStill();
    else { stage.setMode('live'); stage.run(); tracker.current?.setMotion?.('idle'); status.hidden = false; }
    loading.hidden = true;
  }
  function enterStill() {
    const still = ctx.store.get('still');
    if (!still?.canvas) { toSigil(); return; }
    stage.showStill(still.canvas);
    lastFrame = still.frame; lastPose = engine.geometry.poseForFrame(still.frame);
    renderStillLoop();
  }
  function renderStillLoop() {
    cancelAnimationFrame(stillRaf);
    if (!tr || !lastFrame || stage.live) return;
    const step = () => { if (!alive || stage.live) return; tr.update(lastFrame, lastPose); tr.render(); if (tr.animating) stillRaf = requestAnimationFrame(step); };
    step();
    ctx.timeout(() => { if (alive && tr && !stage.live && lastFrame) tr.render(); }, 950);
  }
  function setLost(on) {
    status.classList.toggle('is-warn', on);
    ctx.bind(statusText, on ? 'c.studio.lost' : 'c.studio.live');
  }
  ctx.onFrame(({ frame, pose, t }) => {
    if (!tr) return;
    tr.update(frame, pose); tr.render();
    if (frame) { lastFrame = frame; lastPose = pose; if (lostSince != null) { lostSince = null; setLost(false); } }
    else { lostSince ??= t; if (t - lostSince > 300) setLost(true); }
  });
  ctx.on('stage:resize', ({ viewW, viewH, videoW, videoH }) => { tr?.setFit?.(stage.fit); tr?.resize(viewW, viewH, videoW, videoH); if (!stage.live) renderStillLoop(); });
  ctx.on('camera:resume-request', () => {
    if (mode !== 'live' || stage.live) return;
    const s = stage.startCamera();                  // inside the toast tap (docs/04 §2.1)
    s.then(() => { if (!alive) return; stage.setMode('live'); stage.run(); tr?.setVisible(true); }).catch(() => ctx.toast({ key: 't.error', kind: 'warn' }));
  });
  ctx.on('camera:live', () => cancelAnimationFrame(stillRaf));

  // ── selection → the stage, the bar, the match card, the actions ─────────────────────────────
  function putCurrent({ animate = true } = {}) {
    const s = current(); const f = frameById(s?.frameId);
    if (tr && f) tr.setFrame(f, s.colorwayId, { animate: animate && !RM() });
    if (!stage.live) renderStillLoop();
    drawSigil(); renderHead(); renderBar(); renderTwins(); renderMatch(); renderActions();
  }
  /** Colour twins: the same body in another colour, sold as its own product (Gold O's / Otto Lens). The engine shows the
   *  model once; here the customer picks the colour, and the page (photo, name, price, issue colour, cart) follows it. */
  const twinsOf = (f) => (engine.catalog.colourTwins?.(f) ?? []).filter((x) => !soldOut(x.id));
  function renderTwins() {
    const s = current(); const f = frameById(s?.frameId);
    twins.replaceChildren(); twins.hidden = true; if (!f) return;
    const all = [f, ...twinsOf(f)]; if (all.length < 2) return;
    all.sort((a, b) => (a.id < b.id ? -1 : 1));   // a steady order while switching
    for (const x of all) {
      const on = x.id === f.id, cw = colourwayOf(x, on ? s.colorwayId : null);
      twins.append(h('button', { class: 'v-twin', type: 'button', 'aria-pressed': String(on), on: { click: () => { if (!on) switchTwin(x); } } },
        h('span', { class: 'v-twin__dot', 'aria-hidden': 'true', style: { '--dot': cw?.frame?.base || 'currentColor' } }),
        h('span', { text: cw?.name?.[ctx.lang] || nameOf(x) })));
    }
    twins.hidden = false;
  }
  function switchTwin(x) {
    const s = current(); if (!s) return;
    sel = { ...s, frameId: x.id, colorwayId: colourwayOf(x, null)?.id ?? null }; ctx.store.set({ selected: sel });
    putCurrent({ animate: false });
    twins.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });   // the switch was re-drawn: keep the focus on it
  }
  function setColour(cwId) {
    const s = current(); if (!s) return;
    sel = { ...s, colorwayId: cwId }; ctx.store.set({ selected: sel });
    const f = frameById(s.frameId);
    if (tr && f) tr.setFrame(f, cwId);
    putCurrent({ animate: false });
  }
  const scoredNow = () => { const s = current(); return s ? scoredFor(analysis, s.frameId, s.colorwayId, engine, prefs()) : null; };

  /** The deep block: its place in the issue, and the engine's verdict as the cover line. */
  const KICK = Object.freeze({ perfect: 'SUITS YOU', high: 'SUITS YOU TOO', neutral: 'WORKS FOR YOU', avoid: 'NOT YOUR FIT' });
  function renderHead() {
    const s = current(); const f = frameById(s?.frameId);
    head.replaceChildren(); if (!f) return;
    V.setIssue(ctx.regions.app, V.issueFor(f));
    const cls = K.matchClass(rec, f.id, scoredNow());
    const order = K.rankAll(analysis, engine, prefs()).findIndex((it) => (it.frame.modelId || it.frame.id) === (f.modelId || f.id));
    const n = order >= 0 ? `${String(order + 1).padStart(2, '0')} · ` : '';
    head.append(V.topBar(ctx, { onBack: () => toGrid(), kick: `${n}${(f.name?.en || nameOf(f)).toUpperCase()}` }),
      V.kicker(ctx, KICK[cls], 'v-fhead__kick'),
      h('h1', { class: 'v-fhead__h', i18n: `v.f.${cls}` }));
  }
  function renderBar() {
    const s = current(); const f = frameById(s?.frameId);
    bar.replaceChildren(); if (!f) return;
    const cw = colourwayOf(f, s.colorwayId);
    const sc = scoredNow();
    const size = sc?.fit?.sizeLabel || f.sizeLabel || null;
    const colourWord = cw?.name?.[ctx.lang] && !twinsOf(f).length ? C.numbersToHTML(cw.name[ctx.lang]) : null;
    const bits = [colourWord, size ? `<bdi dir="ltr">${size}</bdi>` : null].filter(Boolean);
    bar.append(...[h('span', { class: 'v-finfo__c', html: bits.join(' · ') }),
      isNum(f.price?.amount) ? h('span', { class: 'v-finfo__p', html: ctx.fmt.priceHTML(f.price.amount) }) : null].filter(Boolean));
  }

  /** «WHY IT WORKS»: the engine's first reason, verbatim, as a pull quote (for a frame it rejects: why not). */
  function renderMatch() {
    const s = current(); const f = frameById(s?.frameId);
    matchCard.replaceChildren(); if (!f) return;
    const sc = scoredNow();
    const cls = K.matchClass(rec, f.id, sc);
    // the quote is said in words, no millimetres (the catalogue's sizes are still being re-measured, owner 2026-12-17):
    // the engine's reasons that carry no number, else a plain line for the verdict
    const plain = (x) => x && !/[0-9٠-٩]/.test(x);
    const lines = saneReasons(sc?.reasons).map((r) => r.text?.[ctx.lang] ?? r.text?.en).filter(plain).slice(0, 2);
    if (cls === 'avoid') {
      const nr = (rec.notRecommended || []).find((n) => n.frameId === f.id);
      const why = nr?.text ? (nr.text[ctx.lang] ?? nr.text.en) : null;
      if (plain(why)) lines.unshift(why);
      else if (outOfRange(sc)) lines.unshift(ctx.t(outOfRange(sc).dir === 'narrower' ? 'v.why.narrow' : 'v.why.wide'));
    }
    if (!lines.length) lines.push(ctx.t(cls === 'avoid' ? 'v.why.avoid' : 'v.why.fit'));
    // a colour twin of a pick reads the pick's size options (one body, one size)
    const twinPick = sc?.sizeOptions ? null : (rec.picks || []).find((p) => p.modelId === f.modelId && p.fit?.sizeLabel && p.fit.sizeLabel === sc?.fit?.sizeLabel);
    const opts = (sc?.sizeOptions || twinPick?.sizeOptions || []).map((o) => o.sizeLabel).filter(Boolean);
    const sizeChip = rec.size?.confirmSize && opts.length
      ? h('p', { class: 'v-why__size', i18n: opts.length > 1 ? ['s6.size.confirm', { a: opts[0], b: opts[1] }] : ['s6.size.one', { a: opts[0] }] }) : null;
    matchCard.classList.toggle('is-avoid', cls === 'avoid');
    matchCard.hidden = !lines.length && !sizeChip;
    matchCard.append(...[V.kicker(ctx, cls === 'avoid' ? 'WHY NOT' : 'WHY IT WORKS', 'v-why__kick'),
      lines[0] ? h('p', { class: 'v-why__q', html: C.numbersToHTML(lines[0]) }) : null,
      lines[1] ? h('p', { class: 'v-why__more', html: C.numbersToHTML(lines[1]) }) : null,
      sizeChip].filter(Boolean));
  }

  // ── actions: add to the cart · the product page · why · copy the link ───────────────────────
  let addBtn = null;
  const bagHas = (s) => (ctx.store.get('bag')?.items || []).some((i) => i.frameId === s?.frameId && i.colorwayId === s?.colorwayId);
  function renderActions() {
    const s = current(); const f = frameById(s?.frameId);
    actions.replaceChildren(); more.replaceChildren(); addBtn = null; if (!f) return;
    let primary;
    if (soldOut(f.id, s.colorwayId)) primary = h('button', { class: 'v-btn', type: 'button', disabled: true, i18n: 'c.studio.soldout' });
    else if (bagHas(s)) primary = h('button', { class: 'v-btn', type: 'button', i18n: 's8.cart', on: { click: goCart } });
    else {
      primary = h('button', { class: 'v-btn', type: 'button', i18n: 's6.add', on: { click: () => add(primary) } });
      addBtn = primary;
      if (ctx.store.get('bag')?.status === 'adding') primary.setAttribute('aria-busy', 'true');
    }
    const pid = productIdOf(f, colourwayOf(f, s.colorwayId));
    const page = pid || f.salla?.url ? h('button', { class: 'v-btn v-btn--line', type: 'button', i18n: 'c.studio.page', on: { click: () => openPage(pid, f) } }) : null;
    actions.classList.toggle('is-one', !page);
    actions.append(...[primary, page].filter(Boolean));
    more.append(h('button', { class: 'v-link', type: 'button', i18n: 'c.studio.why', on: { click: () => ctx.go('detail', { selected: current() }) } }));
  }
  /** The product's own store page. Already on it (the room was opened from this product)? Just close the room. */
  function openPage(pid, f) {
    if (bridge.embedded && pid && String(ctx.store.get('pid') || '') === String(pid)) { stage.stopCamera('exit'); bridge.close(); return; }
    if (pid && bridge.openProduct(pid)) return;
    if (f.salla?.url) { try { window.top.location.href = f.salla.url; } catch { location.href = f.salla.url; } }
  }
  function add(btn) {
    const s = current(); if (!s) return;
    if (bagHas(s)) { goCart(); return; }
    btn.setAttribute('aria-busy', 'true');
    ctx.go('bag', { selected: s, from: 'tryon' });
  }
  function goCart() {
    // embedded: the storefront loader navigates to /cart (bridge 'openCart'); standalone: <store>/cart (BRIDGE_CONFIG / ?store=)
    if (bridge.openCart?.()) return;
    ctx.toast({ key: 's8.inBag', kind: 'success' });
  }
  ctx.subscribe('bag', (b) => {
    if (!b) return;
    if (b.status === 'added' || b.status === 'failed' || b.status === 'idle') renderActions();
  });

  // ── the shutter: a photo of the box, memory only ────────────────────────────────────────────
  let shotUrl = null, shotBlob = null;
  function composite() {
    const { viewW, viewH, videoW, videoH } = stage.size;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const cv = document.createElement('canvas'); cv.width = Math.round(viewW * dpr); cv.height = Math.round(viewH * dpr);
    const g = cv.getContext('2d');
    g.setTransform(-dpr, 0, 0, dpr, cv.width, 0);                 // mirrored, as the customer sees themself
    const layers = stage.live && !ctx.flags.demo ? [{ src: stage.video, kind: 'video' }] : [{ src: stage.canvas, kind: 'view' }];
    layers.push({ src: stage.overlay, kind: 'view' });
    for (const L of layers) {
      try {
        if (L.kind === 'video') {
          const vw = L.src.videoWidth || videoW, vh = L.src.videoHeight || videoH; if (!vw || !vh) continue;
          const sc = Math.max(viewW / vw, viewH / vh);
          g.drawImage(L.src, (viewW - vw * sc) / 2, (viewH - vh * sc) / 2, vw * sc, vh * sc);
        } else g.drawImage(L.src, 0, 0, viewW, viewH);
      } catch { /* a source not ready */ }
    }
    return cv;
  }
  function takeShot() {
    if (mode === 'sigil' || !tr) return;
    flash.classList.add('is-on'); ctx.timeout(() => flash.classList.remove('is-on'), 160);
    ctx.haptic([12]);
    composite().toBlob((blob) => {
      if (!alive || !blob) return;
      if (shotUrl) URL.revokeObjectURL(shotUrl);
      shotBlob = blob; shotUrl = URL.createObjectURL(blob); shotImg.src = shotUrl;
      shot.hidden = false; hint.hidden = true; snap.hidden = true; change.hidden = true;
      C.afterPaint(() => shareShot.focus({ preventScroll: true }));
    }, 'image/jpeg', 0.92);
  }
  function closeShot() {
    shot.hidden = true; hint.hidden = false; snap.hidden = false; change.hidden = false;
    if (shotUrl) { URL.revokeObjectURL(shotUrl); shotUrl = null; shotBlob = null; }
  }
  async function share() {
    if (!shotBlob) return;
    const name = `tripleos-${(currentFrame()?.id || 'tryon')}.jpg`;
    const file = typeof File !== 'undefined' ? new File([shotBlob], name, { type: 'image/jpeg' }) : null;
    if (file && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: "Triple O's" }); } catch { /* cancelled */ } return; }
    const a = document.createElement('a'); a.href = shotUrl; a.download = name; document.body.append(a); a.click(); a.remove();
  }
  snap.addEventListener('click', takeShot);
  retake.addEventListener('click', closeShot);
  shareShot.addEventListener('click', share);

  // detail (S7) asks for another colourway / size of the same model
  ctx.on('tryon:colour', ({ frameId, colorwayId }) => { if (current()?.frameId === frameId) setColour(colorwayId); });
  ctx.on('tryon:size', ({ from, to, colorwayId }) => {
    const s0 = current(); if (!s0 || s0.frameId !== from || !frameById(to)) return;
    sel = { ...s0, frameId: to, colorwayId: colorwayId || s0.colorwayId }; ctx.store.set({ selected: sel });
    putCurrent({ animate: false });
  });

  putCurrent({ animate: false });
  await initStage();
  if (!alive) return { unmount() {} };

  // ?auto=1 tour (screenshot runs): detail → back → bag → back
  const TOUR = ['detail', 'bag'];
  const nextTour = (ms) => { const k = ctx.store.get('_tour') || 0; if (!ctx.params.auto || k >= TOUR.length) return; ctx.store.set({ _tour: k + 1 }); ctx.auto(TOUR[k], { selected: current() }, ms); };
  nextTour(2600);

  return {
    on(type, d) {
      if (type === 'overlay' && !d.open) { putCurrent({ animate: false }); nextTour(1400); }
      if (type === 'lang' || type === 'gender') { renderHead(); renderBar(); renderMatch(); renderActions(); }
      if (type === 'lite' && d.on) tr?.setEffects({ quality: 'lite' });
    },
    unmount() {
      alive = false; cancelAnimationFrame(stillRaf);
      tr?.destroy();
      const c = stage.overlay; c.getContext('2d').clearRect(0, 0, c.width, c.height);
      if (shotUrl) URL.revokeObjectURL(shotUrl);
      undock();
    },
  };
}
