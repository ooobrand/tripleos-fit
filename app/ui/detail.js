/**
 * app/ui/detail.js — S7 · «ليش تناسبك؟ / Why it suits you» (docs/03 S7 + 03a §4.6): the S6 sheet at the FULL detent.
 * Owns state: detail (overlay on tryon).
 *
 * Every line here is ENGINE output rendered verbatim: pick.reasons[].text (top 3, engine order), pick.caveats[].text,
 * recommendation.notRecommended[].text, pick.fit.claim (badge), the sizeNear caveat params (out-of-range delta), the
 * catalogue dims / price / colourways. A frame the engine did not return (more rail, deep link) is scored with the
 * engine's scoreFrame (02 §8.2). Nothing is invented; a missing field hides its row.
 */
import { ensureStyles, colourwayOf, productIdOf, scoredFor, rangeFor, outOfRange, saneReasons, caveatText } from './results.js';
import { faceBox, smoothBox, drawFaceCrop, drawFrameArt, swatchItems } from './tryon.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Mini diagram per reason code (03 S7: size · shape · bridge · PD · brow). Decorative, 40 × 40 viewBox. */
export function reasonArt(code, svg, personaGlyph, personaId) {
  const S = (d, extra = {}) => svg('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1, 'stroke-linecap': 'round', ...extra });
  const end = (x, y) => svg('circle', { cx: x, cy: y, r: 2, fill: 'none', stroke: 'var(--measure)', 'stroke-width': 1 });
  const cal = (x1, y1, x2, y2) => [svg('line', { x1, y1, x2, y2, stroke: 'var(--measure)', 'stroke-width': 1 }), end(x1, y1), end(x2, y2)];
  const box = () => svg('svg', { viewBox: '0 0 40 40', width: 40, height: 40, 'aria-hidden': 'true' });
  if ((code === 'shape') && personaId && personaGlyph) return personaGlyph({ id: personaId, size: 40, stroke: 1 });
  const el = box();
  if (code === 'sizeIn' || code === 'sizeExact') el.append(S('M20 5C11 5 7 12 7 20s5 15 13 15 13-7 13-15S29 5 20 5Z'), ...cal(5, 20, 35, 20));
  else if (code === 'bridge' || code === 'bridgePads' || code === 'lowBridgeFit') el.append(S('M12 9c4 5 5 13 4 21M28 9c-4 5-5 13-4 21'), ...cal(15, 19, 25, 19));
  else if (code === 'pd' || code === 'pdOk') el.append(svg('circle', { cx: 11, cy: 18, r: 3.5, fill: 'currentColor' }), svg('circle', { cx: 29, cy: 18, r: 3.5, fill: 'currentColor' }), ...cal(11, 27, 29, 27));
  else if (code === 'brow') el.append(S('M6 15c5-5 10-5 13-3M21 12c3-2 8-2 13 3'), S('M6 21h28', { stroke: 'var(--measure)' }));
  else if (code === 'closeSetBridge' || code === 'wideSetBridge') el.append(S('M6 20a6 6 0 0 1 12 0M22 20a6 6 0 0 1 12 0'), S('M18 19q2-2 4 0'));
  else if (code === 'progressiveHeight' || code === 'depth') el.append(S('M8 12h24v16H8z'), ...cal(34, 12, 34, 28));
  else return null;
  return el;
}

export async function mount(root, ctx) {
  await ensureStyles();
  const C = ctx.components, { h, svg } = C;
  const { stage, engine, bridge } = ctx.services;
  const RM = () => ctx.flags.reducedMotion;
  const F = await ctx.services.render.frames();
  const analysis = ctx.store.get('analysis'), rec = analysis.recommendation, size = rec.size;
  let sel = { ...(ctx.payload.selected || ctx.store.get('selected')) };
  let frame = engine.catalog.frameById(sel.frameId);
  /** The sizes of THIS model the engine offers (pick.sizeOptions, X-02); a toggle only when the size is to confirm. */
  const sizeOptions = () => {
    const own = (rec.picks || []).find((x) => x.modelId === frame?.modelId) || (rec.alternatives || []).find((x) => x.modelId === frame?.modelId);
    return (own?.sizeOptions || []).filter((o) => o.frameId && o.sizeLabel);
  };
  const FIT_RULES = engine.index.FIT_RULES;
  const prefs = ctx.store.get('prefs') || {};
  root.classList.add('detail');

  const sheet = C.createSheet({ host: ctx.regions.sheetHost, detents: ['full'], surface: 'surface', labelKey: 's7.why', modal: true, dismissible: true,
    onDetent: (d) => { if (d === 'closed' && ctx.fsm.state === 'detail') ctx.back(); } });
  sheet.el.classList.add('detail-sheet');
  ctx.chrome.set({ start: 'tally', center: 'progress', end: 'collapse' });

  // ── the portal: the live (or still) face wearing THIS frame, in its slot's O ────────────────
  const axis = sel.slot === 1 ? 'v' : 'h';
  const portalCanvas = h('canvas', { class: 'detail-portal__cv', 'aria-hidden': 'true' });
  const portal = h('div', { class: `detail-portal${frame ? '' : ' is-empty'}` }, portalCanvas, C.oEl({ D: 'var(--portal-d)', axis, cls: 'detail-portal__ring' }));
  const TRYON_OFF = true;                         // the face try-on is off until the 3D frames (see tryon.js)
  const liveSeg = !TRYON_OFF && (stage.live || ctx.store.get('camera')?.status === 'stopped')
    ? C.segmented({ options: [{ value: 'live', label: 's7.live' }, { value: 'still', label: 's7.still' }], value: stage.live ? 'live' : 'still', labelKey: 's7.live', onChange: (v) => setLive(v === 'live') })
    : null;
  const portalWrap = h('div', { class: 'detail-portalwrap' }, portal, liveSeg ? h('div', { class: 'detail-live' }, liveSeg.el) : null);

  const content = h('div', { class: 'detail-content stack' });
  const ctaWrap = h('div', { class: 'sticky-cta detail-cta' });
  sheet.body.append(h('div', { class: 'detail-body' }, portalWrap, content, ctaWrap,
    h('div', { class: 'pair detail-collapse' }, C.textLink({ label: 's7.collapse', onClick: () => ctx.back() }))));

  let scored = null;
  function render() {
    content.replaceChildren();
    if (!frame) return;
    const cw = colourwayOf(frame, sel.colorwayId);
    scored = scoredFor(analysis, frame.id, cw?.id, engine, prefs);
    const lang = ctx.lang;
    // name · price
    content.append(h('div', { class: 'detail-title' },
      h('h2', { class: 'detail-name' }, C.frameName(frame.name, { lang })),
      h('span', { class: 'detail-price', html: ctx.fmt.priceHTML(frame.price?.amount) })));
    // badge · swatches · colour name
    const colourName = h('span', { class: 'detail-colour', text: cw?.name?.[lang] || '' });
    const sw = C.swatches({ items: swatchItems(frame, lang), value: cw?.id, onChange: (id) => {
      sel = { ...sel, colorwayId: id }; ctx.store.set({ selected: sel });
      ctx.bus.emit('tryon:colour', { frameId: frame.id, colorwayId: id });   // S6 re-dresses the stage
      if (!stage.live) { const f0 = ctx.store.get('still')?.frame || stage.lastFrame; for (const ms of [60, 260, 520]) ctx.timeout(() => drawPortal(f0), ms); }
      render(); renderCta();
    } });
    const badge = scored?.fit ? C.fitBadge(scored.fit.claim) : null;
    content.append(h('div', { class: 'detail-dress' }, badge, sw.el, colourName));
    content.append(h('hr', { class: 'divider' }));
    // size strip 52 □ 18 — 140 (catalogue dims)
    const d = frame.dims || {};
    if (isNum(d.lensWidth) && isNum(d.bridge)) {
      content.append(h('div', { class: 'detail-size' },
        h('p', { class: 'detail-size__strip' }, h('bdi', { dir: 'ltr', text: `${d.lensWidth} □ ${d.bridge}${isNum(d.templeLength) ? ` — ${d.templeLength}` : ''}` })),
        h('p', { class: 'detail-size__labels' }, h('span', { i18n: 's7.size.lens' }), ' · ', h('span', { i18n: 's7.size.bridge' }), isNum(d.templeLength) ? ' · ' : null,
          isNum(d.templeLength) ? h('span', { i18n: 's7.size.temple' }) : null, ' ', h('span', { class: 't-3', i18n: 's7.size.unit' }))));
    }
    const opts = sizeOptions();
    if (size?.confirmSize && opts.length) {
      const labels = opts.map((o) => o.sizeLabel);
      const confirm = h('p', { class: 'detail-sizeconfirm', i18n: labels.length > 1 ? ['s6.size.confirm', { a: labels[0], b: labels[1] }] : ['s6.size.one', { a: labels[0] }] });
      const toggle = opts.length > 1 ? C.segmented({ options: opts.map((o) => ({ value: o.frameId, text: o.sizeLabel, lang: 'en' })), value: frame.id, labelKey: 's7.size.pick',
        onChange: (id) => setSize(id) }) : null;
      toggle?.el.classList.add('detail-sizeseg');
      content.append(h('div', { class: 'detail-sizepick' }, confirm, toggle ? toggle.el : null));
    }
    // fit caliper: the brass band is the range THIS frame is judged against (engine), the tick its catalogue width;
    // the tick turns amber ONLY when the engine says the frame is out of range (X-12: no amber on a passing frame)
    if (size?.available && isNum(d.totalWidth)) {
      const range = rangeFor(scored, size, FIT_RULES);
      const out = scored?.fit && !scored.fit.inPlateau ? outOfRange(scored) : null;
      const nr = !scored?.passes ? (rec.notRecommended || []).find((n) => n.frameId === frame.id && (n.reason?.code === 'wide' || n.reason?.code === 'narrow')) : null;
      const o = out || (nr ? { dir: nr.reason.code === 'wide' ? 'wider' : 'narrower', d: isNum(nr.reason.params?.d) ? nr.reason.params.d : null } : null);
      content.append(C.fitCaliper({ rangeMm: range, fw: d.totalWidth, zones: size.zones, out: o ? o.dir : null, d: o?.d ?? null }));
    }
    content.append(h('hr', { class: 'divider' }));
    // why it suits you — top 3 engine reasons, engine order
    const reasons = saneReasons(scored?.reasons).slice(0, 3);
    const pid = analysis.shape?.persona?.id;
    if (reasons.length) {
      content.append(h('h3', { class: 'detail-h', i18n: 's7.why' }));
      for (const r of reasons) {
        const row = C.reasonRow({ body: r.text });
        const art = reasonArt(r.code, svg, C.personaGlyph, pid);
        if (art) row.querySelector('.reason-row__art').append(art);
        content.append(row);
      }
    }
    // honest limits on this pick (engine caveats), e.g. size accuracy ±σ
    const cav = (scored?.caveats || []).filter((c) => c?.text || ctx.i18n.has(`c.${c?.code}`));
    if (cav.length) {
      content.append(h('div', { class: 'detail-caveats' }, ...cav.map((c) => h('p', { class: 'detail-caveat' }, C.oEl({ D: 12 }), h('span', { html: C.numbersToHTML(caveatText(c, ctx)) })))));
      if ((rec.prompts || []).includes('reference-frame') && cav.some((c) => c.code === 'sizeUncertain')) {
        content.append(C.textLink({ label: 's5.refOffer', cls: 'detail-ref', onClick: () => ctx.go('quiz', { step: 'reference', from: 'detail' }) }));
      }
    }
    // not for you, and why (accordion; engine list, ≤ 3)
    const nrs = (rec.notRecommended || []).filter((n) => n?.text).slice(0, 3);
    if (nrs.length) {
      const id = `detail-nr-${Math.random().toString(36).slice(2, 7)}`;
      const list = h('div', { class: 'detail-nr', id, hidden: true });
      for (const n of nrs) {
        const nf = engine.catalog.frameById(n.frameId);
        const art = h('canvas', { 'aria-hidden': 'true' });
        list.append(h('div', { class: 'reason-row detail-nr__row' },
          h('span', { class: 'reason-row__art', 'aria-hidden': 'true' }, C.oEl({ D: 56, cls: 'o--w1' }), art),
          h('div', {}, nf ? h('p', { class: 'reason-row__title' }, C.frameName(nf.name, { lang }),
            (n.reason?.params?.sizeLabel || nf.sizeLabel) ? h('span', { class: 'detail-nr__size', i18n: ['s7.nr.size', { s: n.reason?.params?.sizeLabel || nf.sizeLabel }] }) : null) : null,
            h('p', { class: 'reason-row__body', html: C.numbersToHTML(n.text[lang] ?? n.text.en) }))));
        if (nf) requestAnimationFrame(() => drawFrameArt(art, F, nf, colourwayOf(nf, n.colorwayId), { w: 44, h: 22 }));
      }
      const btn = h('button', { class: 'detail-acc', type: 'button', 'aria-expanded': 'false', 'aria-controls': id },
        h('span', { i18n: 's7.nr.title' }), C.icon('chevron', { size: 16 }));
      btn.addEventListener('click', () => { const open = btn.getAttribute('aria-expanded') !== 'true'; btn.setAttribute('aria-expanded', String(open)); list.hidden = !open; });
      content.append(btn, list);
    }
    // prescription lenses: the product's own Salla lens options (only when the catalogue maps a product)
    const productId = productIdOf(frame, cw);
    if (frame.type === 'optical' && productId) {
      content.append(h('button', { class: 'detail-acc detail-optical', type: 'button', on: { click: () => bridge.openProduct(productId) } },
        h('span', { i18n: 's7.optical' }), C.icon('chevron', { size: 16 })));
    }
  }

  function setSize(frameId) {
    const f = engine.catalog.frameById(frameId); if (!f || f.id === frame.id) return;
    const from = frame.id;
    frame = f;
    const cw = (f.colorways || []).find((c) => c.id === sel.colorwayId) || f.colorways?.[0];
    sel = { ...sel, frameId: f.id, colorwayId: cw?.id };
    ctx.store.set({ selected: sel });
    ctx.bus.emit('tryon:size', { from, to: f.id, colorwayId: cw?.id });
    render(); renderCta();
  }
  let addBtn = null;
  const bagHas = () => (ctx.store.get('bag')?.items || []).some((i) => i.frameId === sel.frameId && i.colorwayId === sel.colorwayId);
  function renderCta() {
    ctaWrap.replaceChildren();
    if (!frame) return;
    if (bagHas()) { ctaWrap.append(C.oPill({ label: 's8.inBag', onClick: () => ctx.back() })); return; }
    addBtn = C.oPill({ label: 's7.add', vars: { price: { html: ctx.fmt.priceHTML(frame.price?.amount) } }, onClick: async (_e, btn) => {
      C.setBusy(btn, true);
      ctx.go('bag', { selected: { ...sel }, from: 'detail' });
    } });
    ctaWrap.append(addBtn);
  }
  render(); renderCta();

  // ── Portal Morph (03 §6.2.16): the stage closes to a circle on the face while the sheet rises ─────
  const stageEl = ctx.regions.stage;
  const face0 = !TRYON_OFF && stage.lastFrame ? faceBox(stage.lastFrame, stage, engine.landmarks.FACE_OVAL, 1.1) : null;
  if (face0 && !RM()) {
    const fx = stage.size.viewW - face0.cx, fy = face0.cy;
    stageEl.animate([{ clipPath: `circle(150% at ${fx}px ${fy}px)` }, { clipPath: `circle(${Math.round(face0.s / 2)}px at ${fx}px ${fy}px)` }],
      { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' });
  }

  // ── live portal: crop of the stage (face) + the S6 try-on overlay (which wears this frame) ───────
  let box = null, raf = 0;
  const sizePortal = () => { const w = portal.getBoundingClientRect().width * 0.88 || 206; const dpr = Math.min(devicePixelRatio || 1, 2); portalCanvas.width = portalCanvas.height = Math.round(w * dpr); };
  C.afterPaint(sizePortal);
  function drawProduct() {
    if (!frame) return;
    portal.classList.add('is-product');
    const w = portal.getBoundingClientRect().width * 0.7 || 164;
    drawFrameArt(portalCanvas, F, frame, colourwayOf(frame, sel.colorwayId), { w, h: w * 0.5 });
  }
  function drawPortal(frameNow) {
    if (TRYON_OFF) { drawProduct(); return; }
    if (!frameNow) return;
    box = smoothBox(box, faceBox(frameNow, stage, engine.landmarks.FACE_OVAL, 1.3), box ? 0.3 : 1);
    const g = portalCanvas.getContext('2d'), P = portalCanvas.width; if (!P) return;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#15130F'; g.fillRect(0, 0, P, P);
    const face = stage.live && !ctx.flags.demo ? { src: stage.video, kind: 'video' } : { src: stage.canvas, kind: 'view' };
    drawFaceCrop(g, P, box, [face, { src: stage.overlay, kind: 'view' }], stage);
  }
  ctx.onFrame(({ frame: f }) => { if (f) drawPortal(f); });
  if (TRYON_OFF) C.afterPaint(drawProduct);
  else if (!stage.live) {
    // still / sigil: draw once from what the stage holds, or the product shot
    C.afterPaint(() => {
      if (stage.lastFrame && ctx.store.get('still')?.canvas) { drawPortal(ctx.store.get('still').frame || stage.lastFrame); ctx.timeout(() => drawPortal(ctx.store.get('still')?.frame || stage.lastFrame), 600); }
      else if (frame) { portal.classList.add('is-product'); const w = portal.getBoundingClientRect().width * 0.7 || 164; drawFrameArt(portalCanvas, F, frame, colourwayOf(frame, sel.colorwayId), { w, h: w * 0.5 }); }
    });
  }

  // ── Live / Still (03 S7): Still freezes the current picture (colour) and stops the camera ────────
  function setLive(on) {
    if (on) {
      const s = stage.startCamera();                  // inside the tap
      s.then(() => { stage.setMode('live'); stage.run(); }).catch(() => { liveSeg?.set('still'); ctx.toast({ key: 't.error', kind: 'warn' }); });
    } else {
      if (!stage.live) return;
      const still = stage.freeze(); ctx.store.set({ still });
      stage.stopCamera('still'); stage.showStill(still.canvas);
      drawPortal(still.frame);
    }
  }

  ctx.auto('tryon', { back: true }, 1800);
  return {
    on(type) { if (type === 'lang' || type === 'gender') { render(); renderCta(); } },
    unmount() {
      cancelAnimationFrame(raf);
      if (sheet.el.isConnected) sheet.close();
      ctx.chrome.set({ start: 'tally', center: 'progress', end: 'close' });
      stageEl.getAnimations?.().forEach((a) => a.cancel());
      if (face0 && !RM()) {
        const fx = stage.size.viewW - face0.cx, fy = face0.cy;
        stageEl.animate([{ clipPath: `circle(${Math.round(face0.s / 2)}px at ${fx}px ${fy}px)` }, { clipPath: `circle(150% at ${fx}px ${fy}px)` }],
          { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)' });
      }
      void addBtn;
    },
  };
}
