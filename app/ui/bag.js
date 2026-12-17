/**
 * app/ui/bag.js — S8 · Added to bag (docs/03 S8 + 03a §4.2 Bag Roll). Owns state: bag (overlay on tryon).
 *
 * The cart goes ONLY through ctx.services.bridge.addToCart({ productId, options, frameId, colorwayId }); the product id
 * comes from the catalogue's salla mapping, never from anything measured (02 §7.3). The trigger button (S6 / S7) shows the
 * Loading cap; S6 plays the Bag Roll when store.bag turns 'added'.
 *
 * Opt-in PD attach (03 G15, S8): offered only for an OPTICAL frame, only when the engine reports a camera PD
 * (recommendation.pd.valueMm) that it allows for an order (pd.cameraPDAllowedForOrder !== false), and only on an explicit
 * «إيه، أرفقها». The value then rides in the cart options under the catalogue's own lens-order field
 * (colorway.salla.pdOptionKey / frame.salla.pdOptionKey). No mapping → nothing is sent (the consent is kept on the local
 * bag item only). The demo catalogue has no Salla mapping, so ?demo=1 records a local demo-cart entry.
 *
 * Added («غلاف», app/ui/cover.js): the frame's colour opens from the tapped button over the room — its photo on its tint,
 * «ADDED», «انضافت للسلة», and «شكرًا» running through the world's languages in Arabic letters — and inside the store the
 * room then closes itself (about 1.9 s); standalone it fades back.
 */
import { ensureStyles, colourwayOf, productIdOf } from './results.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Should S8 ask to attach the PD? Pure over engine + catalogue output (tested in tests/ui-results.test.js). */
export function pdOffer(rec, frame) {
  const pd = rec?.pd;
  return !!frame && frame.type === 'optical' && !!pd && isNum(pd.valueMm)
    && (pd.source === 'camera' || pd.source === 'user') && pd.cameraPDAllowedForOrder !== false;
}
/** Cart options: the catalogue's options plus (only with consent AND a catalogue field) the PD. */
export function cartOptions(frame, cw, { attachPd = false, pdMm = null, fmtNum = String } = {}) {
  const options = { ...(frame?.salla?.options || {}), ...(cw?.salla?.options || {}) };
  const key = cw?.salla?.pdOptionKey ?? frame?.salla?.pdOptionKey ?? null;
  const attached = !!(attachPd && key && isNum(pdMm));
  if (attached) options[key] = fmtNum(pdMm, 1);
  return { options, attached };
}

export async function mount(root, ctx) {
  await ensureStyles();
  const C = ctx.components, { h } = C;
  const { engine, bridge, stage } = ctx.services;
  const V = await import('./cover.js');
  const rec = ctx.store.get('analysis')?.recommendation;
  const sel = ctx.payload.selected || ctx.store.get('selected');
  const frame = engine.catalog.frameById(sel?.frameId);
  const cw = colourwayOf(frame, sel?.colorwayId);
  const productId = productIdOf(frame, cw);
  root.classList.add('screen--passthrough', 'bag');
  let alive = true, sheet = null, finished = false;

  const bag0 = ctx.store.get('bag') || { status: 'idle', items: [], error: null };
  ctx.store.set({ bag: { ...bag0, status: 'adding', error: null } });

  const finish = (ms = 260) => { if (finished) return; finished = true; ctx.timeout(() => { if (ctx.fsm.state === 'bag') ctx.back(); }, ms); };
  // «ADDED» stays until the thank-you has run through its languages and rested on «شكرًا» (owner, 2026-12-17)
  // (guarded: a room left open across a deploy can pair this file with an older cover.js that has no THANKS)
  const THANKS_STEP = 140, ADDED_MS = THANKS_STEP * Math.max(0, (V.THANKS?.length ?? 1) - 1) + 450;
  /** «ADDED»: lives on #app (this overlay unmounts at finish()), opening as a circle from the button that was tapped. */
  const from = document.activeElement?.getBoundingClientRect?.();
  function showAdded(closing) {
    const iss = V.issueFor(frame);
    const img = frame?.geometry?.kind === 'image' ? frame.geometry.front : null;
    const el = h('div', { class: 'v-added', role: 'status', style: { '--deep': iss.deep, '--tint': iss.tint, '--on-deep': iss.on, '--added-ms': `${ADDED_MS}ms`,
      '--ox': from?.width ? `${Math.round(from.left + from.width / 2)}px` : '50%', '--oy': from?.height ? `${Math.round(from.top + from.height / 2)}px` : '70%' } },
      h('div', { class: 'v-added__photo' }, img ? h('img', { src: img, alt: '' }) : null),
      h('div', { class: 'v-added__word', lang: 'en', dir: 'ltr', text: 'ADDED' }),
      h('div', { class: 'v-added__ok' }, h('span', { class: 'v-added__check', html: V.coverIcon('check') }), h('span', { i18n: 't.added' })),
      closing ? h('p', { class: 'v-added__sub', i18n: 'v.a.closing' }) : null,
      h('div', { class: 'v-added__bar', 'aria-hidden': 'true' }, h('i')),
      h('p', { class: 'v-added__thanks', lang: 'ar', dir: 'rtl', 'aria-hidden': 'true' }));
    ctx.regions.app.append(el);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('is-less-motion');
    el.stopThanks = V.playThanks?.(el.querySelector('.v-added__thanks'), { stepMs: THANKS_STEP, still });
    return el;
  }
  const cancel = () => { ctx.store.set({ bag: { ...ctx.store.get('bag'), status: 'idle' } }); finish(0); };

  async function run(attachPd) {
    if (!alive && finished) return;
    // X-02: the PD the engine calls honest (displayMm: 1 mm camera · 0.5 mm typed), never the 0.1 mm internal value
    const pdMm = Number.isFinite(rec?.pd?.displayMm) ? rec.pd.displayMm : rec?.pd?.valueMm;
    const { options, attached } = cartOptions(frame, cw, { attachPd, pdMm, fmtNum: ctx.fmt.num });
    let r;
    if (!frame) r = { ok: false, error: 'no-frame', via: 'none' };
    else if (!productId && ctx.flags.demo) r = { ok: true, via: 'demo' };
    else r = await bridge.addToCart({ productId, options, frameId: frame.id, colorwayId: cw?.id || null });
    const bag = ctx.store.get('bag') || bag0;
    if (r.ok) {
      const item = { frameId: frame.id, colorwayId: cw?.id || null, via: r.via, pd: attachPd ? (attached ? 'attached' : 'consented-no-field') : null };
      ctx.store.set({ bag: { status: 'added', items: [...(bag.items || []).filter((i) => !(i.frameId === item.frameId && i.colorwayId === item.colorwayId)), item], error: null } });
      ctx.announce(ctx.t('t.added'));
      bridge.event('facefit_add_to_cart');
      // in the store: the product is in the cart (Salla shows its own notice), so the room closes (owner, 2026-12-17)
      // (plain timers: this overlay unmounts at finish(), which clears its own ctx timers)
      const closing = r.via === 'bridge' && bridge.embedded;
      const added = showAdded(closing);
      finish(200);
      if (closing) setTimeout(() => { added.stopThanks?.(); stage?.stopCamera?.('exit'); bridge.close(); added.remove(); }, ADDED_MS);
      else setTimeout(() => { added.stopThanks?.(); added.classList.add('is-leaving'); setTimeout(() => added.remove(), 260); }, ADDED_MS + 100);
    } else {
      ctx.store.set({ bag: { ...bag, status: 'failed', error: r.error } });
      ctx.toast({ key: navigator.onLine === false ? 'f7.cartOffline' : 't.addFail', kind: 'warn',
        action: { key: 't.retry', onClick: () => { if (ctx.can('bag', { selected: sel })) ctx.go('bag', { selected: sel }); } } });
      finish(120);
    }
  }

  // the PD question only when the catalogue has a field to carry it (otherwise it would only slow the add)
  if (pdOffer(rec, frame) && (cw?.salla?.pdOptionKey ?? frame?.salla?.pdOptionKey)) {
    // auto-height sheet: primary at inline-start, ring at inline-end (03 §13.1)
    sheet = C.createSheet({ host: ctx.regions.sheetHost, detents: 'auto', modal: true, dismissible: true, labelKey: 's6.add', dialog: true,
      onDetent: (d) => { if (d === 'closed' && !answered) cancel(); } });
    sheet.el.classList.add('bag-sheet');
    let answered = false;
    const answer = (yes) => { if (answered) return; answered = true; sheet.close(); run(yes); };
    const pd = `≈ ${ctx.fmt.num(Number.isFinite(rec.pd.displayMm) ? rec.pd.displayMm : rec.pd.valueMm, 1)}`;
    sheet.body.append(h('div', { class: 'stack bag-pd' },
      h('div', { class: 'bag-pd__art', 'aria-hidden': 'true' }, C.oEl({ D: 28 }), h('span', { class: 'bag-pd__cal' }), C.oEl({ D: 28 })),
      h('h2', { class: 'dialog__title', i18n: ['s8.pd.q', { pd }] }),
      h('p', { class: 'dialog__body', i18n: 's8.pd.note' }),
      h('div', { class: 'dialog__actions' },
        C.oPill({ label: 's8.pd.yes', compact: true, onClick: () => answer(true) }),
        C.ringBtn({ label: 's8.pd.no', compact: true, onClick: () => answer(false) }))));
    C.afterPaint(() => sheet?.body.querySelector('button')?.focus());
    if (ctx.params.auto) ctx.timeout(() => answer(false), 1500);        // screenshot runs never consent on the user's behalf
  } else {
    run(false);
  }

  return {
    unmount() { alive = false; if (sheet?.el.isConnected) sheet.destroy(); if (ctx.store.get('bag')?.status === 'adding') ctx.store.set({ bag: { ...ctx.store.get('bag'), status: 'idle' } }); },
  };
}
