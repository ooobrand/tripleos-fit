/**
 * app/ui/fallback.js — F1 in-app browser · F2 camera denied / missing / busy · F5 load failed / unsupported ·
 * F2 selfie (photo) · F6 the Fitting without camera (quiz) · F8 paused (overlay).  docs/03 §8 · 03a §4.9.
 * F3 / F4 are stage modes in scan.js, F7 is a toast (app/main.js), F8-landscape is the CSS rotate panel.
 *
 * Grammar (03a §2.3, §4.9): every error / blocked header is the Off-Register O (D 48, amber, Slip on enter) + words.
 * Humour: at most one wink per screen (03 §2.2). Light budget: at most one bone O-Pill per viewport (03a §7).
 * Every camera retry starts getUserMedia inside the tap (02 §6.1). The photo never leaves the device (uploads = 0).
 */
import { cameraErrorRoute } from './scan.js';

const CSS_HREF = new URL('../../styles/screens-capture.css', import.meta.url).href;
function ensureCaptureCss() {
  if (typeof document === 'undefined') return Promise.resolve();
  let l = document.getElementById('css-capture');
  if (l && l.dataset.ready) return Promise.resolve();
  if (!l) { l = document.createElement('link'); l.id = 'css-capture'; l.rel = 'stylesheet'; l.href = CSS_HREF; document.head.append(l); }
  return new Promise((res) => { const done = () => { l.dataset.ready = '1'; res(); }; l.addEventListener('load', done, { once: true }); l.addEventListener('error', done, { once: true }); setTimeout(done, 1500); });
}

/** F6 input ranges (03 F6): lens 40–62, bridge 12–24, temple 120–155 (the same as engine parseFrameMarking). */
export const MARKING_RANGE = Object.freeze({ lens: [40, 62], bridge: [12, 24], temple: [120, 155] });
/** Split a copy string with arrows into steps (the platform paths of F2). Pure. */
export function stepsOf(text) { return String(text || '').split(/\s*[←→]\s*/).map((s) => s.trim()).filter(Boolean); }
/** Photo downscale target (02 §4.4): 1280 px long side. Pure. */
export function fitLongSide(w, h, max = 1280) { const k = Math.min(1, max / Math.max(w, h)); return { w: Math.round(w * k), h: Math.round(h * k) }; }

/**
 * The lens that took a photo (docs/05 X-02, RT-16): EXIF FocalLengthIn35mmFilm (0xA405) from a JPEG's APP1 segment, plus
 * FocalLength (0x920A) and Make / Model for the record. Pure over a DataView; null when there is no EXIF. Never throws.
 */
export function parseExifFocal(dv) {
  try {
    if (!dv || dv.byteLength < 12 || dv.getUint16(0) !== 0xFFD8) return null;
    let o = 2;
    while (o + 4 <= dv.byteLength) {
      if (dv.getUint8(o) !== 0xFF) return null;
      const marker = dv.getUint8(o + 1), len = dv.getUint16(o + 2);
      if (marker === 0xE1 && o + 10 <= dv.byteLength && dv.getUint32(o + 4) === 0x45786966) return tiffFocal(dv, o + 10);
      if (marker === 0xDA || len < 2) return null;
      o += 2 + len;
    }
  } catch { /* truncated or malformed */ }
  return null;
}
function tiffFocal(dv, t) {
  const le = dv.getUint16(t) === 0x4949;
  const u16 = (q) => dv.getUint16(q, le), u32 = (q) => dv.getUint32(q, le);
  if (u16(t + 2) !== 42) return null;
  const out = {};
  const each = (q, fn) => { const n = u16(q); for (let i = 0; i < n && q + 2 + i * 12 + 12 <= dv.byteLength; i++) { const e = q + 2 + i * 12; fn(u16(e), u32(e + 4), e + 8); } };
  const str = (cnt, vo) => { const off = cnt > 4 ? t + u32(vo) : vo; let r = ''; for (let i = 0; i < cnt - 1 && off + i < dv.byteLength; i++) { const c = dv.getUint8(off + i); if (!c) break; r += String.fromCharCode(c); } return r.trim(); };
  let exif = null;
  each(t + u32(t + 4), (tag, cnt, vo) => {
    if (tag === 0x010F) out.make = str(cnt, vo);
    else if (tag === 0x0110) out.model = str(cnt, vo);
    else if (tag === 0x8769) exif = t + u32(vo);
  });
  if (exif && exif < dv.byteLength) each(exif, (tag, cnt, vo) => {
    if (tag === 0xA405) out.f35 = u16(vo);
    else if (tag === 0x920A) { const off = t + u32(vo); if (off + 8 <= dv.byteLength) out.focalMm = u32(off) / (u32(off + 4) || 1); }
  });
  return out;
}
/** Horizontal FOV of the long side from a 35 mm-equivalent focal length: 2·atan(18 / f35). Pure. */
export const hfovFromF35 = (f35) => (2 * Math.atan(18 / f35) * 180) / Math.PI;
/** A front camera is ≤ 30 mm equivalent; anything longer (portrait crops, rear telephoto) is not trusted for scale. */
export function photoScale(exif) {
  const f35 = exif?.f35;
  if (!Number.isFinite(f35) || f35 <= 0 || f35 > 30) return { reliable: false, why: 'photo-focal-unknown' };
  return { reliable: true, hfovLongDeg: +hfovFromF35(f35).toFixed(2), f35 };
}

export async function mount(root, ctx) {
  await ensureCaptureCss();
  const C = ctx.components, { h } = C;
  const { stage, engine, tracker, env } = ctx.services;
  const i18n = ctx.i18n;
  root.classList.add('fb');
  let body = null, cur = null, curPayload = {}, quizApi = null, busy = false;

  const head = (titleKey, vars) => h('div', { class: 'fb-head' }, C.offRegisterEl({ D: 48 }), h('h1', { class: 't-h1 fb-title', i18n: [titleKey, vars] }));
  const para = (key, vars, cls = '') => h('p', { class: `fb-body ${cls}`, i18n: [key, vars] });
  /** Start the camera INSIDE the tap and hand the promise to the camera state (02 §6.1, docs/04 §2.1). */
  const startCam = (extra = {}) => { const cameraStart = stage.startCamera(); cameraStart.catch(() => {}); ctx.go('camera', { cameraStart, ...extra }); };
  const retryPill = (label = 'f2.retry') => C.oPill({ label, onClick: (_e, btn) => startCam({ origin: capOf(btn) }) });
  const selfieBtn = (primary = false) => (primary ? C.oPill({ label: 'f2.selfie', onClick: () => ctx.go('photo') }) : C.ringBtn({ label: 'f2.selfie', onClick: () => ctx.go('photo') }));
  const nocam = (label = 'f2.nocam') => C.textLink({ label, onClick: () => ctx.go('quiz') });
  const capOf = (btn) => { const r = (btn.cap || btn).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  const pathList = (key) => {
    const steps = stepsOf(ctx.t(key));
    const ol = h('ol', { class: 'fb-path list-reset', role: 'list' });
    steps.forEach((s, i) => ol.append(h('li', { class: 'fb-path__step' }, h('span', { class: 'fb-path__n', 'aria-hidden': 'true' }, C.oEl({ D: 12, solid: i === steps.length - 1 })), h('span', { text: s }))));
    return ol;
  };

  // ── F1 · the in-app browser blocks the camera ────────────────────────────────────────────────────────────
  function f1() {
    const browser = ctx.t(env.platform === 'android' ? 'f1.browser.android' : 'f1.browser.ios');
    const corner = env.menuCorner === 'top-start' ? 'start' : 'end';
    const pointer = h('div', { class: `fb-pointer fb-pointer--${corner}`, 'aria-hidden': 'true' }, h('i', { class: 'fb-pointer__line' }), C.oEl({ D: 24 }));
    // the store page (it can still buy) when embedded, else this page; asked once, reused by both buttons
    const pageLink = (async () => { try { return (await ctx.services.bridge?.pageUrl?.()) || location.href; } catch { return location.href; } })();
    const copy = C.oPill({ label: 'f1.copy', onClick: async () => {
      const ok = await copyLink(await pageLink);
      if (ok) { ctx.toast({ key: 't.copied', kind: 'success' }); C.blink(ctx.chrome.parts.mark); }   // «the O's blink» (03a §4.9)
      else ctx.toast({ key: 't.error', kind: 'warn' });
    } });
    const intentOf = (u) => ctx.services.camera?.androidIntentUrl?.(u) || androidIntent(u);
    const intent = env.platform === 'android' ? intentOf(location.href) : null;
    return [pointer, head('f1.title'), para('f1.body', { browser }),
      h('p', { class: 'fb-wink', i18n: 'f1.steps' }),
      h('div', { class: 'fb-actions' }, copy,
        intent ? C.ringBtn({ label: 'f1.chrome', onClick: async () => { location.href = intentOf(await pageLink) || intent; } }) : null,
        selfieBtn()),
      h('div', { class: 'pair' }, C.textLink({ label: 'f1.anyway', onClick: () => startCam() }), h('span', { class: 'sep', text: '·', 'aria-hidden': 'true' }), nocam('f1.nocam'))];
  }
  async function copyLink(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* webviews: fall back */ }
    try {
      const ta = h('textarea', { class: 'fb-clip', readonly: true }); ta.value = text; document.body.append(ta);
      ta.select(); ta.setSelectionRange(0, text.length); const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch { return false; }
  }
  const androidIntent = (url) => { try { const u = new URL(url); return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(':', '')};package=com.android.chrome;end`; } catch { return null; } };

  // ── F2 · denied / missing / busy ─────────────────────────────────────────────────────────────────────────
  function f2(payload) {
    const code = payload.code || 'denied';
    const missing = code === 'no-camera';
    return [head(missing ? 'f2.missing' : 'f2.title'),
      para(code === 'busy' ? 'f2.busy' : 'f2.body'),
      code === 'denied' ? pathList(env.platform === 'ios' ? 'f2.ios' : 'f2.android') : null,
      h('div', { class: 'fb-actions' }, missing ? selfieBtn(true) : retryPill(), missing ? null : selfieBtn()),
      h('p', { class: 'fb-note' }, C.oEl({ D: 12 }), h('span', { i18n: 'f2.selfie.note' })),
      h('div', { class: 'pair' }, nocam())];
  }

  // ── F5 · load failed / unsupported ───────────────────────────────────────────────────────────────────────
  function f5(payload) {
    const failed = payload.code === 'load-failed';
    return [head(failed ? 'f5.fail' : 'f5.unsupported'),
      h('div', { class: 'fb-actions' },
        failed ? C.oPill({ label: 'f2.retry', onClick: (_e, btn) => { C.setBusy(btn, true); tracker.retry().catch(() => {}); startCam({ origin: capOf(btn) }); } }) : selfieBtn(true),
        failed ? selfieBtn() : null),
      h('p', { class: 'fb-note' }, C.oEl({ D: 12 }), h('span', { i18n: 'f2.selfie.note' })),
      h('div', { class: 'pair' }, nocam())];
  }

  // ── F2 selfie · photo mode (02 §4.4): decoded, landmarked and measured on the device, never uploaded ───────
  function photo() {
    const input = h('input', { type: 'file', accept: 'image/*', capture: 'user', class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true' });
    const win = h('div', { class: 'fb-portrait' }, C.oEl({ D: 'var(--fb-portrait-d)', axis: 'v', cls: 'fb-portrait__ring' }), h('span', { class: 'fb-portrait__img' }), h('span', { class: 'fb-portrait__spin', hidden: true }, C.triTurn({ D: 16 })));
    const pill = C.oPill({ label: 'f2.selfie', onClick: () => { if (busy) return; if (ctx.flags.demo) analysePhoto(null, pill, win); else input.click(); } });
    input.addEventListener('change', () => { const f = input.files && input.files[0]; input.value = ''; if (f) analysePhoto(f, pill, win); });
    return [h('div', { class: 'fb-photo-hero' }, win),
      h('h1', { class: 't-h1 fb-title', i18n: 'f2.selfie' }),
      h('p', { class: 'fb-note fb-note--center' }, C.oEl({ D: 12 }), h('span', { i18n: 'f2.selfie.note' })),
      input, h('div', { class: 'fb-actions' }, pill), h('div', { class: 'pair' }, nocam())];
  }
  async function decode(file) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall back to <img> */ }
    const url = URL.createObjectURL(file);
    try { const img = new Image(); img.decoding = 'async'; img.src = url; await img.decode(); return img; } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  function toCanvas(src, crop = null) {
    const sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight;
    const cx = crop ? crop.x : 0, cy = crop ? crop.y : 0, cw = crop ? crop.w : sw, ch = crop ? crop.h : sh;
    const { w, h: hh } = fitLongSide(cw, ch);
    const c = document.createElement('canvas'); c.width = w; c.height = hh;
    c.getContext('2d').drawImage(src, cx, cy, cw, ch, 0, 0, w, hh);
    return c;
  }
  /** Flipped copy → unflipped FaceFrame: the engine's one implementation (02 §4.4 step 3: MIRROR table, iris 468 ↔ 473,
   *  matrix S·M·S, blendshape / patch names swapped) — engine/geometry.js unflipFaceFrame. */
  const unflip = (frame) => engine.geometry.unflipFaceFrame(frame);
  /** Centre the portrait window on the detected face (bbox + 30 %), so the O frames the face, not the photo. */
  function framePortrait(el, canvas, frame) {
    const L = frame.landmarks; let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
    for (let i = 0; i < 468; i++) { x0 = Math.min(x0, L[3 * i]); x1 = Math.max(x1, L[3 * i]); y0 = Math.min(y0, L[3 * i + 1]); y1 = Math.max(y1, L[3 * i + 1]); }
    const d = el.getBoundingClientRect().width || 180, W = canvas.width, H = canvas.height;
    const s = d / (Math.max((x1 - x0) * W, (y1 - y0) * H) * 1.3);
    el.style.backgroundSize = `${(W * s).toFixed(1)}px ${(H * s).toFixed(1)}px`;
    el.style.backgroundPosition = `${(d / 2 - ((x0 + x1) / 2) * W * s).toFixed(1)}px ${(d / 2 - ((y0 + y1) / 2) * H * s).toFixed(1)}px`;
  }
  async function analysePhoto(file, pill, win) {
    busy = true; C.setBusy(pill, true);
    const spin = win.querySelector('.fb-portrait__spin'), img = win.querySelector('.fb-portrait__img');
    spin.hidden = false; win.classList.add('is-busy');
    const fail = (key = 'f2.selfie.bad') => { busy = false; C.setBusy(pill, false); spin.hidden = true; win.classList.remove('is-busy'); ctx.toast({ key, kind: 'warn' }); };
    try {
      const tr = await tracker.ready();
      const frames = []; let still = null, scale = null;
      const sex = ctx.gender === 'f' ? 'F' : ctx.gender === 'm' ? 'M' : undefined;
      if (file) {
        try { scale = photoScale(parseExifFocal(new DataView(await file.slice(0, 256 * 1024).arrayBuffer()))); } catch { scale = photoScale(null); }
        const src = await decode(file).catch(() => null);
        if (!src) return fail();
        const full = toCanvas(src);
        img.style.backgroundImage = `url(${full.toDataURL('image/jpeg', 0.8)})`; win.classList.add('has-img');   // local preview only (memory)
        const f0 = await tr.detectImage(full);
        if (!f0) return fail();
        framePortrait(img, full, f0);
        frames.push(f0); still = { canvas: full, frame: f0 };
        const W = src.width || src.naturalWidth, H = src.height || src.naturalHeight;
        const c90 = toCanvas(src, { x: W * 0.05, y: H * 0.05, w: W * 0.9, h: H * 0.9 });
        const f1r = await tr.detectImage(c90); if (f1r) frames.push(f1r);
        // 80 % face-centred crop around the first detection
        const L = f0.landmarks; let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
        for (let i = 0; i < 468; i++) { const x = L[3 * i], y = L[3 * i + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        const side = Math.min(Math.max((x1 - x0) * W, (y1 - y0) * H) / 0.8, W, H);
        const cxp = ((x0 + x1) / 2) * W, cyp = ((y0 + y1) / 2) * H;
        const c80 = toCanvas(src, { x: Math.max(0, Math.min(W - side, cxp - side / 2)), y: Math.max(0, Math.min(H - side, cyp - side / 2)), w: side, h: side });
        const f2r = await tr.detectImage(c80); if (f2r) frames.push(f2r);
        const flip = document.createElement('canvas'); flip.width = full.width; flip.height = full.height;
        const g = flip.getContext('2d'); g.translate(flip.width, 0); g.scale(-1, 1); g.drawImage(full, 0, 0);
        const f3r = await tr.detectImage(flip); if (f3r) frames.push(unflip(f3r));
        src.close?.();
      } else {                                                    // ?demo=1: the synthetic tracker's own photo frame
        const f0 = await tr.detectImage(null);
        if (!f0) return fail();
        frames.push(f0);
        try {
          const df = await ctx.services.render.demoFace();
          const c = document.createElement('canvas'); c.width = f0.image.width; c.height = f0.image.height;
          df.drawDemoFace(c.getContext('2d'), f0, { viewW: c.width, viewH: c.height });
          still = { canvas: c, frame: f0 };
          img.style.backgroundImage = `url(${c.toDataURL('image/jpeg', 0.8)})`; win.classList.add('has-img');
          framePortrait(img, c, f0);
        } catch { /* the portrait is optional */ }
      }
      const opts = { source: 'photo', sex };
      if (scale?.reliable && engine.config.withCalibration) opts.calibration = engine.config.withCalibration({ hfovLongDeg: scale.hfovLongDeg });
      else if (scale && !scale.reliable) opts.userReports = { scaleUnreliable: scale.why };
      const metrics = engine.measure.measureSession(frames, opts);
      const analysis = ctx.services.analyze(metrics);
      if (still) ctx.store.set({ still: { canvas: still.canvas, frame: still.frame, faceFrame: still.frame, coords: 'video' } });
      busy = false;
      ctx.go('results', { analysis, still: true });
    } catch (e) { console.error('[facefit] photo', e); fail('t.error'); }
  }

  // ── F6 · the Fitting without camera (three steps; the header mark is the progress) ──────────────────────────
  function quiz(payload) {
    const progress = ctx.chrome.progress;
    const prefs = { ...ctx.store.get('prefs') };
    const P2S = Object.fromEntries(Object.entries(i18n.SHAPE_TO_PERSONA).map(([s, p]) => [p, s]));
    const answers = { persona: prefs.shapeOverride ? i18n.SHAPE_TO_PERSONA[prefs.shapeOverride] : null, marking: null, style: (prefs.vibes || [])[0] || null };
    // from S5's s5.refOffer — go('quiz', { step: 'reference', from: 'results' }) (results.js) or the older
    // { step: 2, fromResults: true } — the arm marking is FUSED with the scan's metrics (01b D7), never replaces them
    const toReference = payload.step === 2 || payload.step === 'reference';
    const fromScan = !!((payload.fromResults || payload.from === 'results' || toReference) && ctx.store.get('metrics'));
    let step = toReference ? 1 : 0;

    const sigil = h('div', { class: 'fb-sigil', 'aria-hidden': 'true' });
    const setSigil = () => {
      sigil.replaceChildren(h('span', { class: 'fb-sigil__in rise' },
        answers.persona ? C.personaGlyph({ id: answers.persona, size: 96, stroke: 1.5, cls: 'fb-sigil__g' }) : C.oEl({ D: 96, axis: 'v', cls: 'fb-sigil__o' })));
    };
    const top = h('div', { class: 'fb-quiz-top' }, sigil, h('h1', { class: 't-h1 fb-title', i18n: 'f6.title' }), h('p', { class: 'fb-body', i18n: 'f6.intro' }));
    const panelBody = h('div', { class: 'fb-panel__body' });
    const panel = h('section', { class: 'fb-panel' }, panelBody);
    const view = [top, panel];

    // step 1 · shape
    const grid = C.personaGrid({ value: answers.persona, onChange: (id) => { answers.persona = id; setSigil(); progress.fill(0, 1); } });
    // step 2 · numbers (the marking printed inside the temple arm)
    const num = (labelKey, [min, max], ph) => {
      const inp = h('input', { class: 'fb-num__in', inputmode: 'numeric', autocomplete: 'off', enterkeyhint: 'next', placeholder: ph, 'aria-label': ctx.t(labelKey), maxlength: 12 });
      const bad = h('p', { class: 'fb-num__bad', hidden: true }, C.oEl({ D: 14, off: true }), h('span', { i18n: 'f6.bad' }));
      const el = h('label', { class: 'fb-num' }, h('span', { class: 'fb-num__lab', i18n: labelKey }), inp, bad);
      const value = () => { const v = parseFloat(String(inp.value).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(',', '.')); return Number.isFinite(v) ? v : null; };
      const check = () => { const v = value(); const out = inp.value.trim() !== '' && !(v >= min && v <= max); bad.hidden = !out; inp.setAttribute('aria-invalid', String(out)); return out ? null : v; };
      inp.addEventListener('input', check);
      return { el, inp, check, get v() { const v = value(); return v != null && v >= min && v <= max ? v : null; } };
    };
    const lens = num('s7.size.lens', MARKING_RANGE.lens, '52'), bridge = num('s7.size.bridge', MARKING_RANGE.bridge, '18'), temple = num('s7.size.temple', MARKING_RANGE.temple, '140');
    lens.inp.addEventListener('input', () => {                    // "52□18-140" typed or pasted in one go → split (engine parser)
      const m = engine.catalog.parseFrameMarking?.(lens.inp.value);
      if (m && /\D/.test(lens.inp.value.trim())) { lens.inp.value = String(m.lensWidth); bridge.inp.value = String(m.bridge); if (m.templeLength) temple.inp.value = String(m.templeLength); [lens, bridge, temple].forEach((x) => x.check()); }
    });
    const arm = templeArm();
    // step 3 · style (engine prefs.vibes)
    const styles = [{ v: 'classic', k: 'f6.s1' }, { v: 'bold', k: 'f6.s2' }, { v: 'minimal', k: 'f6.s3' }];
    const styleList = h('div', { class: 'fb-choices', role: 'radiogroup', i18nAria: 'f6.q3' });
    const styleBtns = styles.map((s) => {
      const o = C.oEl({ D: 20, solid: answers.style === s.v });
      const b = h('button', { class: 'fb-choice', type: 'button', role: 'radio', 'aria-checked': String(answers.style === s.v) }, o, h('span', { i18n: s.k }));
      b.addEventListener('click', () => { answers.style = s.v; styleBtns.forEach((x, i) => { const on = styles[i].v === s.v; x.b.setAttribute('aria-checked', String(on)); x.o.classList.toggle('is-solid', on); }); progress.fill(2, 1); });
      styleList.append(b); return { b, o };
    });

    const back = () => C.iconBtn({ iconName: 'back', label: 'chrome.back', cls: 'fb-panel__back', onClick: () => go(step - 1) });
    function go(k) {
      step = Math.max(0, Math.min(2, k));
      progress.reset();
      for (let i = 0; i < step; i++) progress.done(i);
      progress.act(step, step === 0 ? (answers.persona ? 1 : 0) : step === 2 ? (answers.style ? 1 : 0) : 0);
      let content;
      if (step === 0) {
        content = [h('h2', { class: 't-h2 fb-q', i18n: 'f6.q1' }), grid.el,
          C.oPill({ label: 'f6.next', onClick: () => go(1) })];
      } else if (step === 1) {
        content = [h('div', { class: 'fb-panel__row' }, back(), h('h2', { class: 't-h2 fb-q', i18n: 'f6.q2' })),
          arm, h('p', { class: 'fb-eg', i18n: 'f6.q2.eg' }),
          h('div', { class: 'fb-nums' }, lens.el, bridge.el, temple.el),
          C.oPill({ label: 'f6.next', onClick: () => { answers.marking = marking(); go(2); } }),
          h('div', { class: 'pair' }, C.textLink({ label: 'f6.noGlasses', onClick: () => { clearNums(); go(2); } }), h('span', { class: 'sep', text: '·', 'aria-hidden': 'true' }),
            C.textLink({ label: 'f6.notSure', onClick: () => { clearNums(); go(2); } }))];
      } else {
        content = [h('div', { class: 'fb-panel__row' }, back(), h('h2', { class: 't-h2 fb-q', i18n: 'f6.q3' })), styleList,
          C.oPill({ label: 'f6.done', onClick: (_e, btn) => done(btn) })];
      }
      panelBody.replaceChildren(h('div', { class: 'fb-step rise' }, ...content));
      C.afterPaint(() => panelBody.querySelector(step === 1 ? 'input' : 'button')?.focus({ preventScroll: true }));
    }
    const clearNums = () => { for (const x of [lens, bridge, temple]) { x.inp.value = ''; x.check(); } answers.marking = null; };
    const marking = () => (lens.v && bridge.v ? { lensWidth: lens.v, bridge: bridge.v, templeLength: temple.v || undefined } : null);
    function done(btn) {
      const refMarking = answers.marking || marking();
      const p = { ...prefs, shapeOverride: answers.persona ? P2S[answers.persona] || null : null, refMarking, vibes: answers.style ? [answers.style] : [] };
      let analysis;
      try { analysis = ctx.services.analyze(fromScan ? ctx.store.get('metrics') : null, p); } catch (e) { console.error('[facefit] quiz', e); ctx.toast({ key: 't.error', kind: 'warn' }); return; }
      progress.allDone();
      const origin = capOf(btn);
      if (fromScan) ctx.go('results', { analysis, origin });
      else if (!ctx.go('tryon', { analysis, sigil: true, origin })) ctx.go('results', { analysis, origin });
    }
    setSigil(); go(step);
    quizApi = {
      auto() {                                                    // ?auto=1 tour: shape → skip numbers → style → done
        ctx.timeout(() => { grid.el.querySelector('.persona-card')?.click(); }, 400);
        ctx.timeout(() => go(1), 900);
        ctx.timeout(() => { clearNums(); go(2); }, 1500);
        ctx.timeout(() => styleBtns[0].b.click(), 1900);
        ctx.timeout(() => panelBody.querySelector('.o-btn')?.click(), 2400);
      },
    };
    return view;
  }
  /** The inside of a temple arm with its marking «52 □ 18 140» (03 F6 illustration). */
  function templeArm() {
    const s = C.svg('svg', { class: 'fb-arm', viewBox: '0 0 320 44', 'aria-hidden': 'true' });
    s.append(C.svg('path', { class: 'fb-arm__body', d: 'M6 14C6 9 10 6 16 6H262C282 6 296 12 306 22C312 28 314 34 314 38H300C298 30 290 24 276 22H16C10 22 6 19 6 14Z' }),
      C.svg('path', { class: 'fb-arm__hinge', d: 'M6 9V19' }));
    const txt = C.svg('text', { class: 'fb-arm__txt', x: 40, y: 18.5 }); txt.textContent = '52 □ 18 140';
    s.append(txt);
    return s;
  }

  // ── F8 · paused (overlay over the live base) ─────────────────────────────────────────────────────────────
  function paused(payload) {
    root.classList.add('fb--paused');
    const resume = C.ringBtn({ label: 'f8.resume', cls: 'fb-resume', onClick: () => {
      const cameraStart = stage.startCamera(); cameraStart.catch(() => {});   // inside the tap
      ctx.back({ cameraStart, resumed: true });
    } });
    C.afterPaint(() => resume.focus({ preventScroll: true }));
    return [h('div', { class: 'fb-paused' }, C.markEl({ D: 40, cls: 'fb-paused__mark', label: false }),
      h('h2', { class: 'fb-paused__msg', i18n: payload.reason === 'idle' ? 'f8.idle' : 'f8.away' }), resume)];
  }

  function render(state, payload = {}) {
    cur = state; curPayload = payload; quizApi = null;
    root.classList.toggle('screen--kohl', state !== 'paused');
    root.dataset.fb = state;
    body?.remove();
    let content;
    if (state === 'inapp') content = f1();
    else if (state === 'denied') content = f2(payload);
    else if (state === 'unsupported') content = f5(payload);
    else if (state === 'photo') content = photo();
    else if (state === 'quiz') content = quiz(payload);
    else if (state === 'paused') content = paused(payload);
    else content = [];
    body = h('div', { class: `col fb-col fb-col--${state}` }, ...content);
    root.append(body);
    if (!['quiz', 'photo', 'paused'].includes(state)) ctx.chrome.progress.reset();
  }

  return {
    enter(state, payload = {}) {
      render(state, payload);
      if (state === 'quiz' && ctx.params.auto) quizApi?.auto();
      if (state === 'photo' && ctx.params.auto && ctx.flags.demo) ctx.timeout(() => root.querySelector('.o-btn')?.click(), 900);
    },
    on(type) {
      if ((type === 'lang' || type === 'gender') && cur && cur !== 'quiz' && !busy) render(cur, curPayload);
    },
    unmount() { root.classList.remove('fb--paused'); },
  };
}
export { cameraErrorRoute };
