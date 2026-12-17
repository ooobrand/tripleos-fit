/**
 * app/ui/scan.js — the capture salon: F5 load + Shutter Bloom (camera) · S3 guide & live quality (align) ·
 * S4 acts I–II (scan) · S4 act III + Freeze (analyze) · F3 no face · F4 Ring-Light.  docs/03 S3–S4, 03a §3–§4.
 *
 * ONE mount for camera → align → scan → analyze (docs/04 §2): the router calls enter(state, payload) again.
 *
 * Honesty (docs/04 §8, 03 §6.3, 03a §3.3): nothing on this screen implies computation that is not happening.
 *  · bezel arcs + check row  ← engine Quality.checks (hysteresis inside components.apertureInstruments)
 *  · chip                    ← engine Quality.hints (i18n.chipFor)
 *  · LOCK                    ← engine quality.ok held continuously for T.lockHoldMs (the reticle only DRAWS)
 *  · reticle                 ← iris centres 468/473 + bridge 6 (One-Euro smoothed, render only); O2 pinned only
 *                              while the engine's yaw gate passes; the axis is quantised only inside the ±2.5° detent
 *  · Act I dots              ← the tracked landmarks (engine SCAN_DOTS); the reveal clock runs only while a face is seen
 *  · Act II band / header O2 ← session.push().progress (accepted ÷ target); calipers + odometers ← session live medians
 *  · calibration line        ← live accepted count + live σ
 *  · Act III zoetrope        ← recommendation.candidatesTop8 (real, reverse rank, ending on O¹), drawn at the user's
 *                              measured mm scale (PD); header O3 ← zoetrope step ÷ steps
 *  · Freeze                  ← the sharpest ACCEPTED frame (lowest engine anchor speed), memory only
 * Timings below are UX timings from the spec, never thresholds on measurements.
 * Test hooks: the screen carries [data-mode] (camera|align|lock|act1|act2|act2-done|act3|freeze); the reticle host
 * carries [data-exact] (the canonical mark is on the face).
 */
import { OneEuro } from '../../engine/filters.js';
import * as K from './classic.js';
import * as V from './cover.js';

// ── UX timings (docs/03 S3/S4, 03a §3.3–§3.6) ───────────────────────────────────────────────────────
export const T = Object.freeze({
  lockHoldMs: 800,          // 03a §3.3: quality.ok continuously
  lockSeqMs: 900,           // 03a §3.4
  tipMs: 2400,              // s3.tip.glasses at S3 entry
  lostMs: 300,              // face missing ≥ 300 ms → Lost
  f3Ms: 8000,               // F3 tips
  manualMs: 6000,           // one check failing for 6 s → s3.manual
  darkMs: 1500,             // F4 trigger
  silentMs: 4000,           // X-05: checks green, nothing accepted for 4 s, silent iris rejects → «طالع في الشاشة»
  brightToastMs: 2000,      // f4.bright after f4.on
  stillDarkMs: 4000,        // f4.still
  ringToggleMinMs: 2000,    // never toggle the ring light more than once per 2 s
  act1MinMs: 1200,
  dotStaggerMs: 30,
  scanLostRestartMs: 10000, // S4: valid frames kept for 10 s
  act3Ms: 1300,
  landMs: 240,              // O¹ landing outline
  freezeMs: 80,
  loadCopyMs: 1500, loadSlowMs: 8000,
  bloomMs: 900,
});

/** Camera error code → { to, payload } (docs/04 §2.1). Pure. */
export function cameraErrorRoute(code, { inApp = false } = {}) {
  const c = code || 'unsupported';
  if (inApp && (c === 'denied' || c === 'unsupported')) return { to: 'inapp', payload: { code: c } };
  if (c === 'unsupported' || c === 'insecure' || c === 'load-failed') return { to: 'unsupported', payload: { code: c } };
  return { to: 'denied', payload: { code: c } };     // denied · busy · no-camera
}

/**
 * Zoetrope plan (03 §6.2.10): intervals 80 ms × 1.35ⁿ; as many of the engine's candidates as fit so that the landing
 * outline (landMs + fade) still ends inside the act. candidates: best first (recommendation.candidatesTop8);
 * o1: the slot-1 frame id. Returns { ids (reverse rank, ends on O¹), at: [ms offsets], landAt }. Pure.
 */
export function zoetropePlan(candidates = [], o1 = null, { first = 80, growth = 1.35, actMs = 1300, landMs = 240, fadeMs = 200 } = {}) {
  let list = [...new Set((candidates || []).filter(Boolean))];
  if (o1) list = [o1, ...list.filter((id) => id !== o1)];         // O¹ is always the landing
  if (!list.length) return { ids: [], at: [], landAt: null };
  const budget = actMs - landMs - fadeMs;
  let n = 1, sum = 0;
  while (n < list.length) { const next = first * growth ** (n - 1); if (sum + next > budget) break; sum += next; n++; }
  const ids = list.slice(0, n).reverse();                        // reverse rank: lowest shown first, O¹ last
  const at = []; let tt = 0;
  for (let k = 0; k < ids.length; k++) { at.push(Math.round(tt)); tt += first * growth ** k; }
  return { ids, at, landAt: at[at.length - 1] };
}

/** Act I regions over engine SCAN_DOTS (03 S4: jaw → contour → brows → eyes → nose → mouth). Pure. */
export function act1Regions(SCAN_DOTS, FACE_OVAL) {
  const oval = FACE_OVAL.filter((_, i) => i % 2 === 0);
  const jawSet = new Set([361, 397, 379, 400, 152, 176, 150, 172, 132]);
  const inDots = (ids) => ids.filter((i) => SCAN_DOTS.includes(i));
  const regions = [
    inDots(oval.filter((i) => jawSet.has(i))),
    inDots(oval.filter((i) => !jawSet.has(i))),
    inDots([70, 63, 105, 66, 107, 336, 296, 334, 293, 300]),
    inDots([33, 133, 362, 263, 468, 473]),
    inDots([168, 6, 1]),
    inDots([61, 291]),
  ];
  const used = new Set(regions.flat());
  const rest = SCAN_DOTS.filter((i) => !used.has(i));             // never drop an engine dot
  if (rest.length) regions[1] = [...regions[1], ...rest];
  return regions;
}

/** Reject codes the engine keeps hint-less per frame (iris ring / asymmetry / invalid; docs/05 E-03, X-05). */
export const SILENT_REJECTS = Object.freeze(['iris-ring', 'iris-asym', 'iris-invalid']);
/** Is this frame rejected ONLY for silent (hint-less) reasons? Uses the engine's res.silent when present. Pure. */
export function silentOnly(q) {
  if (!q || q.ok) return false;
  if (typeof q.silent === 'boolean') return q.silent;
  const r = q.reject || [];
  return r.length > 0 && r.every((c) => SILENT_REJECTS.includes(c));
}

/** Exactly one of the three engine checks fails and at least one passes (S3 manual start). Pure. */
export function oneCheckFailing(checks = {}) {
  const v = ['light', 'distance', 'level'].map((k) => checks[k]);
  return v.filter((x) => x === 'fail').length === 1 && v.filter((x) => x === 'pass').length >= 1;
}

const CSS_HREF = new URL('../../styles/screens-capture.css', import.meta.url).href;
function ensureCaptureCss() {
  if (typeof document === 'undefined') return Promise.resolve();
  let l = document.getElementById('css-capture');
  if (l && l.dataset.ready) return Promise.resolve();
  if (!l) { l = document.createElement('link'); l.id = 'css-capture'; l.rel = 'stylesheet'; l.href = CSS_HREF; document.head.append(l); }
  return new Promise((res) => { const done = () => { l.dataset.ready = '1'; res(); }; l.addEventListener('load', done, { once: true }); l.addEventListener('error', done, { once: true }); setTimeout(done, 1500); });
}

/** cubic-bézier solver for JS-driven tweens (the same curves as tokens.css). */
function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (t) => ((ax * t + bx) * t + cx) * t, Y = (t) => ((ay * t + by) * t + cy) * t, dX = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let t = x; for (let i = 0; i < 8; i++) { const d = dX(t); if (Math.abs(d) < 1e-6) break; t -= (X(t) - x) / d; t = Math.max(0, Math.min(1, t)); }
    return Y(t);
  };
}
const EASE_IRIS = bezier(0.7, 0, 0.2, 1);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export async function mount(root, ctx) {
  await ensureCaptureCss();
  const C = ctx.components, { h, svg } = C;
  const { stage, tracker, engine, env } = ctx.services;
  const i18n = ctx.i18n;
  const layer = ctx.regions.stageLayer;
  // the salon's progress (hidden chrome), mirrored on the cover shoot's 2 px line along the top of the box
  const P0 = ctx.chrome.progress;
  const shootLine = h('div', { class: 'v-shoot__line', 'aria-hidden': 'true' });
  const setShootP = (v) => shootLine.style.setProperty('--p', String(Math.max(0, Math.min(1, isNum(v) ? v : 0))));
  const progress = {
    reset() { P0.reset(); setShootP(0); },
    act(i, v = 0) { P0.act(i, v); setShootP((i + v) / 3); },
    fill(i, v) { P0.fill(i, v); setShootP((i + v) / 3); },
    done(i) { P0.done(i); setShootP((i + 1) / 3); },
    allDone() { P0.allDone(); setShootP(1); },
    blink() { P0.blink(); },
  };
  const LM = engine.landmarks;
  const CAL = engine.CALIBRATION;
  const REGIONS = act1Regions(LM.SCAN_DOTS, LM.FACE_OVAL);
  const DOT_ORDER = REGIONS.flat();
  const reduced = () => ctx.flags.reducedMotion;
  const sex = () => (ctx.gender === 'f' ? 'F' : ctx.gender === 'm' ? 'M' : undefined);

  root.classList.add('c-page', 'c-scan', 'scan');

  // ── stage instruments (stageLayer: view px, NOT mirrored; landmarks via stage.map) ────────────────────────
  const scrim = C.scrimEl();
  const ap = C.apertureInstruments();
  const retHost = h('div', { class: 'scan-ret', 'aria-hidden': 'true' });
  const ret = C.reticle(retHost);
  const meas = svg('svg', { class: 'scan-meas', 'aria-hidden': 'true' });
  const gDots = svg('g', { class: 'scan-dots' }), gIris = svg('g', { class: 'scan-iris' }), gCal = svg('g', { class: 'scan-cals' });
  meas.append(gDots, gIris, gCal);
  const labels = h('div', { class: 'scan-labels', 'aria-hidden': 'true' });
  const zoe = h('div', { class: 'scan-zoe', 'aria-hidden': 'true' });
  const axisLine = h('div', { class: 'scan-axis', 'aria-hidden': 'true' }, h('i', { class: 'scan-axis__top' }), h('i', { class: 'scan-axis__bot' }));
  const shutter = svg('svg', { class: 'scan-shutter', viewBox: '-1 -1 2 2', 'aria-hidden': 'true' });
  const blades = [];
  for (let k = 0; k < 6; k++) { const g = svg('g'); const r = svg('rect', { x: -1.2, y: -1.6, width: 2.4, height: 1.6 }); g.append(r); shutter.append(g); blades.push({ g, r }); }
  const tri = h('div', { class: 'scan-tri' }, C.triTurn({ D: 16 }));
  layer.append(scrim, ap.el, retHost, meas, labels, zoe, axisLine, shutter, tri);

  // ── screen (bottom block under the aperture) ─────────────────────────────────────────────────────────────
  const title = h('h1', { class: 'scan-title' });
  const sub = h('p', { class: 'scan-sub', hidden: true });
  const pct = h('p', { class: 'scan-pct', hidden: true });
  const loadNote = h('p', { class: 'scan-note', hidden: true });
  const checks = {
    light: C.checkItem({ label: 's3.check.light' }), distance: C.checkItem({ label: 's3.check.distance' }), level: C.checkItem({ label: 's3.check.level' }),
  };
  const checkRow = h('div', { class: 'scan-checks' }, checks.light.el, checks.distance.el, checks.level.el);
  const say = makeSay();
  const chip = C.guidanceChip({ announce: say });
  const f3 = h('div', { class: 'scan-f3 smoked', role: 'status', hidden: true },
    h('ul', { class: 'scan-f3__list', role: 'list' }, ...['f3.tip1', 'f3.tip2', 'f3.tip3'].map((k) => h('li', {}, C.oEl({ D: 16 }), h('span', { i18n: k })))),
    h('p', { class: 'scan-f3__wink', i18n: 'f3.wink' }));
  const slot = h('div', { class: 'scan-slot' });
  const cal = h('p', { class: 'cal-line scan-cal', hidden: true });
  const trust = h('p', { class: 'trust-line scan-trust', i18n: ['chrome.uploaded', { n: ctx.store.get('uploads') ?? 0 }] });
  const bottom = h('div', { class: 'scan-bottom' },
    h('div', { class: 'scan-head' }, title, sub, pct, loadNote), checkRow, chip.el, f3, h('div', { class: 'scan-spacer' }), slot, cal, trust);
  // ── «ISSUE 01 · COVER SHOOT» (app/ui/cover.js): the issue's deep page, the live 3:4 box with its 2 px progress line,
  // the engine's guidance as one line of text under it, and three cover lines that fill as the scan goes:
  // شكل وجهك / FACE SHAPE (act I) · مقاسك / SIZE (act II) · اللي يليق فيك / YOUR PICKS (act III). Their VALUES are the
  // engine's (the analysis), written in when it exists; until then a line only shows which act is on. The salon's own
  // instruments (the three-O reticle that lands on the eyes and the bridge) still draw on the docked stage.
  const stepText = h('span', { class: 'sr-only' });
  const coverLine = (key, en) => {
    const val = h('span', { class: 'v-line__val', 'aria-hidden': 'true' });
    return { val, el: h('div', { class: 'v-line' }, h('span', { class: 'v-line__k' }, h('span', { i18n: key }), V.kicker(ctx, en)), val) };
  };
  const lines = [coverLine('v.s.shape', 'FACE SHAPE'), coverLine('v.s.size', 'SIZE'), coverLine('v.s.picks', 'YOUR PICKS')];
  const camBox = h('div', { class: 'c-cam v-shoot__box' }, shootLine);
  const print = V.printLayer(ctx);
  const leave = () => { stage.stopCamera('user'); ctx.go('intro', { back: true }); };
  root.classList.add('v-page', 'v-shoot');
  root.append(h('div', { class: 'v-sheet' },
    V.topBar(ctx, { onBack: leave, kick: 'ISSUE 01 · COVER SHOOT' }),
    camBox,
    h('div', { class: 'v-shoot__guide' }, chip.el),
    h('div', { class: 'v-lines' }, ...lines.map((l) => l.el)),
    bottom), print.el);
  const undock = K.dockStage(ctx, camBox);
  /** act I → the face-shape line, act II → the size line, act III → the picks line; earlier lines are done. */
  function syncStep(m) {
    const k = { act1: 0, act2: 1, 'act2-done': 2, act3: 2, freeze: 3 }[m] ?? -1;
    lines.forEach((l, i) => { l.el.classList.toggle('is-active', i === k); l.el.classList.toggle('is-done', i < k); });
  }
  syncStep('camera');
  /** The engine's own words on the cover lines: its shape word, its size class, and how many frames it picked. */
  function fillLines(a) {
    const shape = K.shapeText(ctx, a);
    const rec = a?.recommendation, size = rec?.size?.available ? rec.size.classes?.label : null;
    const n = (rec?.picks || []).length;
    lines[0].val.textContent = shape || '';
    lines[1].val.textContent = size || ''; lines[1].val.lang = 'en'; lines[1].val.dir = 'ltr'; lines[1].val.classList.add('v-k');
    lines[2].val.textContent = n ? ctx.t('v.s.picksN', { n: ctx.fmt.num(n) }) : '';
    lines.forEach((l) => l.el.classList.toggle('has-val', !!l.val.textContent));
  }
  ctx.subscribe('uploads', (n) => i18n.bind(trust, 'chrome.uploaded', { n: n ?? 0 }));

  // ── state ─────────────────────────────────────────────────────────────────────────────────────────────
  let epoch = 0, mode = 'idle', state = null;
  let apRect = null, everFace = false, alignT0 = 0, okSince = null, history = [];
  let manualRun = false, session = null, pSmooth = 0, act1Clock = 0, lastT = null, dots = [], lostSince = null, stopped = false;
  let manualSince = null, manualShown = false, lastView = null, wasHidden = true;
  let best = null, lastFreezeAt = -1e9, act3 = null, analysis = null, framesMod = null, playBlocked = false, framesSkip = 0;
  let calStr = '', bladeD = 0, bladePhi = 0, bloomRaf = 0, silentSince = null, lastAcceptAt = null, silentShown = false;
  const dEMA = { v: null, t: null };
  const rl = { on: false, darkSince: null, onAt: 0, lastToggle: -1e9, offered: false, userOff: false, still: false };
  const smooth = { ref: null };
  const cals = new Map();
  const setMode = (m) => { mode = m; root.dataset.mode = m; syncStep(m); };

  const alive = (my) => my === epoch;
  const apGeom = () => {
    const r = ap.el.getBoundingClientRect(), L = layer.getBoundingClientRect();
    return { cx: r.left - L.left + r.width / 2, cy: r.top - L.top + r.height / 2, D: r.width - 80 };
  };
  const P = (L, i) => { const [x, y] = stage.map(L[3 * i], L[3 * i + 1]); return { x, y }; };
  const viewPerImagePx = (frame) => { const [x0] = stage.map(0, 0.5), [x1] = stage.map(1, 0.5); return Math.abs(x1 - x0) / (frame.image.width || 1); };

  function makeSay() {
    let lastVoice = -1e9;
    return (text) => {
      if (!text || text === ctx.t('s3.hold')) return;   // LOCK is announced assertively on its own
      C.announce(text);
      if (!ctx.store.get('voice') || typeof speechSynthesis === 'undefined') return;   // optional voice guidance (03 §12.1)
      const now = performance.now(); if (now - lastVoice < 2500) return; lastVoice = now;
      try { const u = new SpeechSynthesisUtterance(text); u.lang = ctx.lang === 'ar' ? 'ar-SA' : 'en-US'; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { /* optional */ }
    };
  }

  // ── view helpers ──────────────────────────────────────────────────────────────────────────────────────
  function setView(v) {                                    // 'load' | 's3' | 's4'
    root.dataset.view = v;
    retHost.classList.toggle('is-s4', v === 's4');
    checkRow.hidden = v !== 's3';
    cal.hidden = v !== 's4';
    loadNote.hidden = true;
    if (v !== 's3') f3.hidden = true;
    chip.el.hidden = false;
  }
  function setTitle(key, { visible = true } = {}) { i18n.bind(title, key); title.classList.toggle('sr-only', !visible); i18n.bind(stepText, key); }
  function setSub(key, vars) { if (!key) { sub.hidden = true; sub.textContent = ''; delete sub.dataset.i18n; return; } sub.hidden = false; i18n.bind(sub, key, vars); }

  function renderSlot() {
    let key = null;
    if (stopped) key = 'resume';
    else if (state === 'camera' && playBlocked) key = 'play';
    else if (state === 'align' && rl.offered) key = rl.on ? 'ring-off' : 'ring-on';
    else if (state === 'align' && manualShown) key = 'manual';
    else if (state === 'scan') key = 'cancel';
    if (slot.dataset.k === String(key)) return;
    slot.dataset.k = String(key);
    let el = null;
    if (key === 'resume') el = C.ringBtn({ label: 'f8.resume', cls: 'scan-ringbtn', onClick: resumeFromTap });
    else if (key === 'play') el = C.ringBtn({ label: 'f8.resume', cls: 'scan-ringbtn', onClick: () => { playBlocked = false; const s = stage.startCamera(); s.catch(() => {}); enterCamera({ cameraStart: s }, ++epoch); } });
    else if (key === 'ring-off' || key === 'ring-on') el = C.ringBtn({ label: rl.on ? 'f4.off' : 'f4.onBtn', cls: 'scan-ringbtn', iconName: 'sun', onClick: () => setRing(!rl.on, 'user') });
    else if (key === 'manual') el = C.ringBtn({ label: 's3.manual', cls: 'scan-ringbtn', onClick: () => ctx.go('scan', { manual: true }) });
    else if (key === 'cancel') el = C.textLink({ label: 's4.cancel', cls: 'scan-cancel', onClick: () => ctx.go('align', { back: true, cancelled: true }) });
    slot.replaceChildren(...(el ? [el] : []));
    if (el) el.classList.add('rise');
  }

  // ── reticle ───────────────────────────────────────────────────────────────────────────────────────────
  /** One-Euro in IPD units (02 §5.6 anchor preset), render only. */
  function smoothPt(key, x, y, t) {
    const fx = (smooth[`${key}x`] ||= new OneEuro(CAL.filters.anchor)), fy = (smooth[`${key}y`] ||= new OneEuro(CAL.filters.anchor));
    const s = t / 1000, ref = smooth.ref;
    return { x: fx.filter(x / ref, s) * ref, y: fy.filter(y / ref, s) * ref };
  }
  function resetSmooth() { for (const k of Object.keys(smooth)) smooth[k] = null; }

  /** Draws the ghost + the live mark for this frame. */
  function drawReticle(frame, q, t) {
    apRect ||= apGeom();
    if (q && isNum(q.metrics?.distanceMm)) {           // EMA τ = 1 s (03a §3.2)
      const dt = dEMA.t == null ? 1 : Math.max(0, (t - dEMA.t) / 1000);
      dEMA.v = dEMA.v == null ? q.metrics.distanceMm : dEMA.v + (q.metrics.distanceMm - dEMA.v) * (1 - Math.exp(-dt));
      dEMA.t = t;
    }
    if (!frame) { ret.setTarget(C.reticleTarget(apRect, lastView ? { liveD: lastView.D, liveDistMm: dEMA.v } : {})); return null; }
    const L = frame.landmarks;
    const a = P(L, 468), b = P(L, 473), p6 = P(L, 6);
    const ipd = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    smooth.ref = smooth.ref == null ? ipd : smooth.ref + (ipd - smooth.ref) * 0.1;
    const A = smoothPt('a', a.x, a.y, t), B = smoothPt('b', b.x, b.y, t), P6 = smoothPt('p', p6.x, p6.y, t);
    const r = C.reticleFromEyes(A, B, P6);
    if (!r) return null;
    const frontal = q ? !q.reject.includes('yaw') : (lastView ? lastView.frontal : false);   // the ENGINE's yaw gate (03a §3.2)
    const view = C.reticleView(r, { frontal });
    if (lastView) {                                      // settling detents (03a §3.3)
      if (view.axisDeg === 0 && lastView.axisDeg !== 0) pulse('is-settling', 240);
      if (frontal && !lastView.frontal) pulse('is-settling-o2', 300);
    }
    if (wasHidden) { retHost.classList.add('is-snap'); C.afterPaint(() => retHost.classList.remove('is-snap')); wasHidden = false; }
    ret.setLive(view);
    const tg = C.reticleTarget(apRect, { liveD: r.D, liveDistMm: dEMA.v });
    ret.setTarget(tg);
    const near = Math.hypot(view.centres[1].x - tg.centres[1].x, view.centres[1].y - tg.centres[1].y) < 0.5 * tg.D;
    retHost.classList.toggle('is-near', near);
    retHost.classList.toggle('is-o2-off', near && !frontal);
    lastView = { D: r.D, axisDeg: view.axisDeg, frontal };
    retHost.dataset.exact = String(!!view.exact);
    return { r, view };
  }
  const pulses = {};
  function pulse(cls, ms) { retHost.classList.add(cls); clearTimeout(pulses[cls]); pulses[cls] = setTimeout(() => retHost.classList.remove(cls), ms); }
  function retState(s) { if (s === 'seeking' || s === 'lost' || s === 'f3' || s === 'handover') wasHidden = true; ret.setState(s); }

  // ── S3 check row (mirrors the bezel's hysteresis state; the values are the engine's) ─────────────────────
  let checkSig = '';
  function updateChecks(q) {
    const lit = ap.lit, unknown = !q || q.checks.light === 'unknown';
    const cm = q && isNum(dEMA.v) ? Math.round(dEMA.v / 10) : null;
    const sig = [lit.light, lit.distance, lit.level, unknown, cm, ctx.lang].join('|');
    if (sig === checkSig) return;                            // DOM writes only when something visible changes
    checkSig = sig;
    checks.light.set({ pass: lit.light });
    checks.light.el.classList.toggle('is-unknown', unknown);
    checks.distance.set({ pass: lit.distance, value: cm != null ? { html: ctx.tHTML('s3.cm', { n: cm }) } : null });
    checks.level.set({ pass: lit.level });
  }

  // ── F4 Ring-Light (03 F4, §6.2.23) ─────────────────────────────────────────────────────────────────────
  function ringTick(q, t) {
    const dark = !!q && q.reject.includes('dark');      // the ENGINE's light gate (face luma < gates.luma[0])
    if (dark) rl.darkSince ??= t; else rl.darkSince = null;
    if (!rl.on && !rl.userOff && rl.darkSince != null && t - rl.darkSince >= T.darkMs) setRing(true, 'auto');
    rl.still = rl.on && dark && performance.now() - rl.onAt >= T.stillDarkMs;
  }
  function setRing(on, why) {
    const now = performance.now();
    if (on === rl.on || now - rl.lastToggle < T.ringToggleMinMs) return false;
    rl.lastToggle = now; rl.on = on; rl.offered = true; if (on) rl.onAt = now;
    if (why === 'user') rl.userOff = !on;
    ctx.regions.app.classList.toggle('is-ringlight', on);
    apRect = null;
    if (on && why === 'auto') {
      ctx.toast({ key: 'f4.on' });
      ctx.timeout(() => { if (rl.on && state === 'align') ctx.toast({ key: 'f4.bright' }); }, T.brightToastMs);
    }
    renderSlot();
    return true;
  }

  // ── Shutter Bloom (03 §6.2.4) ──────────────────────────────────────────────────────────────────────────
  function setBlades(d, phi) {
    bladeD = d; bladePhi = phi;
    blades.forEach(({ g, r }, k) => { g.setAttribute('transform', `rotate(${(k * 60 + phi).toFixed(2)})`); r.setAttribute('y', (-d - 1.6).toFixed(4)); });
  }
  function tweenBlades(toD, toPhi, ms) {
    cancelAnimationFrame(bloomRaf);
    const d0 = bladeD, p0 = bladePhi, t0 = performance.now();
    return new Promise((res) => {
      let done = false;
      const finish = () => { if (done) return; done = true; setBlades(toD, toPhi); res(); };
      const step = () => {
        if (done) return;
        const k = Math.min(1, (performance.now() - t0) / ms), e = EASE_IRIS(k);
        setBlades(d0 + (toD - d0) * e, p0 + (toPhi - p0) * e);
        if (k < 1) bloomRaf = requestAnimationFrame(step); else finish();
      };
      setTimeout(finish, ms + 300);                     // throttled rAF (hidden panes) never strands the blades
      bloomRaf = requestAnimationFrame(step);
    });
  }
  function fadeInPicture(ms, delay) {
    const el = stage.el.dataset.source === 'camera' ? ctx.regions.video : ctx.regions.stageCanvas;
    el.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: ms, delay, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'backwards' });
  }

  // ── camera (F5 load + Shutter Bloom) ───────────────────────────────────────────────────────────────────
  async function enterCamera(payload, my) {
    state = 'camera'; setMode('camera'); stopped = false; playBlocked = false;
    setView('load'); resetS4(); progress.reset();
    setTitle('f5.load', { visible: false }); setSub(null);
    chip.set(null); ret.setLive(null); retState('seeking');
    apRect = apGeom(); ret.setTarget(C.reticleTarget(apRect));
    ap.setLocked(false); ap.orbit(false);
    shutter.classList.toggle('is-on', !reduced()); setBlades(0, 0); tri.classList.remove('is-on');
    renderSlot();
    const loading = () => tracker.status !== 'ready';
    const firstLoad = !ctx.services.storage?.get?.('ooo.modelLoaded');
    // copy only when the wait is real (> 1.5 s); f5.once on a first load; f5.slow after 8 s
    const copyTimer = ctx.timeout(() => {
      if (!alive(my) || state !== 'camera') return;
      title.classList.remove('sr-only');
      if (firstLoad) { loadNote.hidden = false; i18n.bind(loadNote, 'f5.once'); }
    }, T.loadCopyMs);
    const slowTimer = ctx.timeout(() => { if (alive(my) && state === 'camera' && loading()) { loadNote.hidden = false; i18n.bind(loadNote, 'f5.slow'); } }, T.loadSlowMs);
    const offModel = ctx.subscribe('model', (m) => { if (alive(my) && state === 'camera' && isNum(m?.progress)) ap.setProgress(m.progress); });   // real bytes
    try {
      await (payload.cameraStart || stage.startCamera());
    } catch (e) {
      if (!alive(my)) return;
      const code = e?.code || 'unsupported';
      if (code === 'cancelled') return;                                             // stopped while starting (X-05)
      if (code === 'play-blocked') { playBlocked = true; renderSlot(); return; }   // 02 §6.1 "tap to start"
      const r = cameraErrorRoute(code, env); ctx.go(r.to, r.payload); return;
    }
    if (!alive(my)) return;
    if (loading()) { tri.classList.add('is-on'); if (!reduced()) tweenBlades(0.15, 0, 420); }   // blades held, Tri-Turn inside
    try { await tracker.ready(); } catch { if (alive(my)) { const r = cameraErrorRoute('load-failed', env); ctx.go(r.to, r.payload); } return; }
    if (!alive(my)) return;
    try { ctx.services.storage?.set?.('ooo.modelLoaded', true); } catch { /* optional */ }
    clearTimeout(copyTimer); clearTimeout(slowTimer); offModel();
    tri.classList.remove('is-on'); loadNote.hidden = true;
    stage.setMode('live'); stage.run();
    if (reduced()) { shutter.classList.remove('is-on'); fadeInPicture(200, 0); }
    else { fadeInPicture(600, 300); await tweenBlades(1.1, 30, T.bloomMs); shutter.classList.remove('is-on'); }
    if (!alive(my)) return;
    progress.blink();                                     // 03a §4.1: after the Bloom the salon opens its eyes
    ap.setProgress(0);
    ctx.go('align');
  }

  // ── S3 align ───────────────────────────────────────────────────────────────────────────────────────────
  function enterAlign(payload = {}) {
    state = 'align'; setMode('align');
    setView('s3'); resetS4(); progress.reset();
    setTitle('s3.align', { visible: false }); setSub(null);
    shutter.classList.remove('is-on'); tri.classList.remove('is-on');
    ap.setLocked(false); ap.orbit(false); ap.setProgress(0);
    okSince = null; history = []; manualSince = null; manualShown = false; everFace = false; silentSince = null; silentShown = false;
    alignT0 = performance.now(); lastView = null; resetSmooth(); dEMA.v = null; dEMA.t = null;
    apRect = apGeom(); ret.setLive(null); retState('seeking'); ret.setTarget(C.reticleTarget(apRect));
    f3.hidden = true; chip.set('s3.tip.glasses');
    if (!payload.cancelled) ctx.announce(ctx.t('a11y.reticle'));
    demoActor('align');
    ctx.auto('scan', { manual: true }, 12000);             // ?auto=1 only: a persona that can never pass still walks on
    if (!stage.running && stage.live) stage.run();
    renderSlot();
  }
  /** The ghost's middle O (the nasion target, 03a §3.2) in normalised IMAGE coords: the engine's centring reference. */
  function targetNorm() {
    const ap0 = apRect || apGeom(); if (!ap0) return null;
    const g = C.reticleTarget(ap0), c = g?.centres?.[1]; if (!c) return null;
    const [x0] = stage.map(0, 0.5), [x1] = stage.map(1, 0.5), [, y0] = stage.map(0.5, 0), [, y1] = stage.map(0.5, 1);
    if (!(Math.abs(x1 - x0) > 1 && Math.abs(y1 - y0) > 1)) return null;
    return [(c.x - x0) / (x1 - x0), (c.y - y0) / (y1 - y0)];
  }
  function assess(frame, pose) {
    if (!frame) return null;
    const q = engine.quality.assessFrame(frame, pose, { history, sex: sex(), target: targetNorm() });
    engine.quality.pushHistory(history, q.entry, 1000);
    return q;
  }
  function onAlign(ev) {
    const { frame, pose, t, noFaceMs } = ev;
    demoActorTick();
    const q = assess(frame, pose);
    drawReticle(frame, q, t);
    ap.setChecks(q ? q.checks : {}, t);
    updateChecks(q);
    ringTick(q, t);
    const tip = performance.now() - alignT0 < T.tipMs;
    if (!frame) {
      okSince = null; manualSince = null; setManual(false);
      if (noFaceMs >= T.f3Ms) {                          // F3: the ghost slips off-register, tips replace the chip
        if (f3.hidden) { f3.hidden = false; chip.el.hidden = true; say(ctx.t('f3.wink')); }
        retState('f3'); chip.set(null);
      } else if (!everFace || noFaceMs >= T.lostMs) { retState(everFace ? 'lost' : 'seeking'); chip.set(tip ? 's3.tip.glasses' : 's3.noface'); }
      return;
    }
    f3.hidden = true; chip.el.hidden = false;
    everFace = true;
    retState('tracking');
    chip.set(tip ? 's3.tip.glasses' : rl.still ? 'f4.still' : silentShown ? 's3.lookScreen' : i18n.chipFor(q.hints));
    // manual start (03 S3): exactly one engine check failing for 6 s
    // (the checks as the user sees them: the engine's checks through the bezel's 300 / 500 ms hysteresis)
    const seen = ap.lit, shown = { light: q.checks.light === 'unknown' ? 'unknown' : seen.light ? 'pass' : 'fail', distance: seen.distance ? 'pass' : 'fail', level: seen.level ? 'pass' : 'fail' };
    if (oneCheckFailing(shown)) { manualSince ??= t; if (t - manualSince >= T.manualMs) setManual(true); } else { manualSince = null; setManual(false); }
    // X-05: the three visible checks are green but the engine keeps rejecting for silent iris reasons → say so
    const green = seen.light && seen.distance && seen.level;
    if (green && silentOnly(q)) { silentSince ??= t; if (t - silentSince >= T.silentMs) showSilent(q); } else if (q.ok || !green) { silentSince = null; hideSilent(); }
    // LOCK = the engine's quality.ok held continuously (03a §3.3, docs/04 §8.6)
    if (q.ok) { okSince ??= t; if (t - okSince >= T.lockHoldMs) startLock(); } else okSince = null;
  }
  function showSilent(q) {
    chip.set('s3.lookScreen');
    if (silentShown) return;
    silentShown = true;
    const code = (q?.reject || []).find((c) => SILENT_REJECTS.includes(c)) || 'silent';
    ctx.bus.emit('scan:silent', { code, state });                  // logged (bus log), never an error
    if (typeof console !== 'undefined') console.info('[facefit] silent rejects', code);
  }
  function hideSilent() { silentShown = false; }
  function setManual(on) { if (manualShown === on) return; manualShown = on; renderSlot(); }

  function startLock() {
    setMode('lock');
    const my = epoch;
    setManual(false); f3.hidden = true;
    retState('locked');                                    // ghost absorbed + Clamp; haptic @0, detent @60, Glint @200 (components)
    ctx.timeout(() => { if (alive(my)) ap.setLocked(true); }, 120);
    ctx.timeout(() => { if (alive(my)) { chip.set('s3.hold'); ctx.announce(ctx.t('s3.hold'), { assertive: true }); } }, 200);
    if (!reduced()) { axisLine.classList.remove('is-on'); void axisLine.offsetWidth; axisLine.classList.add('is-on'); }
    ctx.timeout(() => { if (alive(my) && mode === 'lock') ctx.go('scan'); }, T.lockSeqMs);
  }
  function onLock(ev) { const q = assess(ev.frame, ev.pose); drawReticle(ev.frame, q, ev.t); ap.setChecks(q ? q.checks : {}, ev.t); }

  // ── S4 Act I · نشوفك ──────────────────────────────────────────────────────────────────────────────────
  function enterScan(payload = {}) {
    state = 'scan'; setMode('act1'); manualRun = !!payload.manual;
    setView('s4'); f3.hidden = true; chip.set(null);
    setTitle('s4.act1'); setSub('s4.act1.sub');
    progress.reset(); progress.act(0, 0);
    ap.setLocked(true); ap.orbit(false); ap.setProgress(0);
    if (manualRun) retState('tracking');
    act1Clock = 0; lastT = null; lostSince = null; session = null; pSmooth = 0; best = null; lastFreezeAt = -1e9;
    buildDots();
    demoActor('scan');
    ctx.services.render?.frames?.().then((m) => { framesMod = m; }).catch(() => {});   // for the Act III zoetrope
    renderSlot();
  }
  function buildDots() {
    gDots.replaceChildren();
    dots = DOT_ORDER.map((i) => { const c = svg('circle', { class: 'lm-dot scan-dot', r: 1 }); gDots.append(c); return { i, c, on: false, clip: false }; });
  }
  function placeDots(frame) {
    const L = frame.landmarks;
    apRect ||= apGeom();
    const R = apRect.D / 2 - 2;
    for (const d of dots) {
      const p = P(L, d.i); d.c.setAttribute('cx', p.x.toFixed(1)); d.c.setAttribute('cy', p.y.toFixed(1));
      const out = Math.hypot(p.x - apRect.cx, p.y - apRect.cy) > R;
      if (out !== d.clip) { d.clip = out; d.c.classList.toggle('is-clip', out); }
    }
  }
  function onAct1(ev) {
    const { frame, pose, t, noFaceMs } = ev;
    const dt = lastT == null ? 0 : Math.min(100, t - lastT); lastT = t;
    const q = assess(frame, pose);
    drawReticle(frame, q, t);
    if (!frame) { if (noFaceMs >= T.lostMs) { retState('lost'); chip.set('s4.paused'); } return; }
    retState(q.ok ? 'locked' : 'tracking');                // a failing gate shows the true geometry (03a §3.3)
    chip.set(q.ok ? null : i18n.chipFor(q.hints));
    act1Clock += dt;                                       // the reveal runs only while a face is tracked
    if (!(ctx.flags.lite && (framesSkip = (framesSkip + 1) % 2))) placeDots(frame);
    const shown = Math.min(dots.length, Math.floor(act1Clock / T.dotStaggerMs) + 1);
    for (let k = 0; k < dots.length; k++) { const on = k < shown; if (on !== dots[k].on) { dots[k].on = on; dots[k].c.classList.toggle('is-on', on); } }
    let done = 0, idx = 0;
    for (const reg of REGIONS) { idx += reg.length; if (shown >= idx) done++; }
    progress.fill(0, done / REGIONS.length);               // 03a §3.6: revealed regions ÷ 6
    if (act1Clock >= T.act1MinMs && shown >= dots.length) startAct2();
  }

  // ── S4 Act II · نقيسك ─────────────────────────────────────────────────────────────────────────────────
  function startAct2() {
    setMode('act2');
    progress.done(0); progress.act(1, 0);
    const reports = ctx.store.get('userReports') || {};
    const userReports = {};
    if (reports.wearingGlasses === true || reports.wearingGlasses === false) userReports.wearingGlasses = reports.wearingGlasses;
    if (reports.coloredLenses === true || reports.coloredLenses === false) userReports.coloredLenses = reports.coloredLenses;
    const prefsNow = ctx.store.get('prefs') || {};
    if (prefsNow.fabricBounded === true) userReports.fabricBounded = true;
    // desktop / laptop webcams (landscape, not a phone) are narrower than the 74° phone prior: 62° ± 20 % (RT-15)
    const { videoW: vw, videoH: vh } = stage.size;
    const laptop = !ctx.flags.demo && ctx.services.camera?.isMobile === false && vw > vh;
    const calibration = laptop && engine.config.withCalibration ? engine.config.withCalibration({ hfovLongDeg: 62, hfovRelSd: 0.2 }) : undefined;
    session = engine.measure.createMeasureSession({ sex: sex(), target: targetNorm(), userReports, ...(calibration ? { calibration } : {}) });
    lastAcceptAt = performance.now(); silentSince = null; silentShown = false;
    setTitle('s4.act2'); setSub('s4.act2.sub', { iris: i18n.irisText(engine.config.irisMmFor(CAL, sex())) }); ctx.announce(ctx.t('s4.act2'));
    ap.orbit(!reduced()); retState('dim');
    pct.hidden = !reduced();
    gDots.classList.add('is-quiet');
    setCal(0, null);
  }
  function setCal(k, tol) {
    const vars = { k: Math.min(k, CAL.scan.targetAccepted), n: CAL.scan.targetAccepted, t: isNum(tol) ? i18n.num(tol, 1) : '–', iris: i18n.irisText(engine.config.irisMmFor(CAL, sex())) };
    const s = JSON.stringify(vars); if (s === calStr) return; calStr = s;
    i18n.bind(cal, 's4.ref', vars);
  }
  function onAct2(ev) {
    const { frame, t } = ev;
    if (!frame) {
      lostSince ??= t;
      retState('lost'); chip.set('s4.paused'); ap.orbit(false); ap.el.classList.add('is-paused');
      drawReticle(null, null, t); hideCalipers(true);
      if (t - lostSince >= T.scanLostRestartMs) { ctx.toast({ key: 't.restart' }); ctx.go('align'); }
      return;
    }
    if (lostSince != null) { lostSince = null; ap.el.classList.remove('is-paused'); ap.orbit(!reduced()); hideCalipers(false); }
    const r = session.push(frame);
    const q = r.quality;
    drawReticle(frame, q, t);
    retState(q.ok ? 'dim' : 'tracking');                   // a failing gate shows the true geometry again (03a §3.6)
    if (r.accepted) { lastAcceptAt = performance.now(); silentShown = false; }
    const quietFor = performance.now() - (lastAcceptAt ?? performance.now());
    const green = q.checks && q.checks.light !== 'fail' && q.checks.distance === 'pass' && q.checks.level === 'pass';
    if (!r.accepted && green && silentOnly(q) && quietFor >= T.silentMs) showSilent(q);
    chip.set(r.accepted ? null : silentShown ? 's3.lookScreen' : i18n.chipFor(r.hints));
    pSmooth += (r.progress - pSmooth) * 0.15;              // 03 §6.2.9: display lerp of the REAL progress
    ap.setProgress(pSmooth); progress.fill(1, pSmooth);
    if (!pct.hidden) pct.innerHTML = `<bdi dir="ltr">${Math.round(r.progress * 100)}%</bdi>`;
    setCal(r.acceptedCount, r.live?.tolMm);
    if (!(ctx.flags.lite && (framesSkip = (framesSkip + 1) % 2))) drawMeasure(frame, r.live);
    // the sharpest accepted frame (lowest engine anchor speed), frozen in memory only
    if (r.accepted) {
      const sp = isNum(q.metrics?.anchorSpeed) ? q.metrics.anchorSpeed : 1;
      if ((!best || sp < best.speed) && t - lastFreezeAt > 300) { try { best = { ...stage.freeze(), speed: sp }; lastFreezeAt = t; } catch { /* ignore */ } }
    }
    if (r.done) {
      setMode('act2-done');
      pSmooth = r.progress; ap.setProgress(r.progress); progress.fill(1, r.progress);
      settleOdometers();
      progress.done(1);
      ctx.timeout(() => { if (state === 'scan') ctx.go('analyze'); }, reduced() ? 0 : 200);
    }
  }

  // calipers: on-face dimension lines (03 §3.7), drawn like a pattern-cutter's under the eye line
  function caliperEl(key, delay) {
    const g = svg('g', { class: 'scan-cal-dim', style: `--delay:${delay}ms` });
    const e1 = svg('line', { class: 'scan-cal-ext' }), e2 = svg('line', { class: 'scan-cal-ext' }), line = svg('line', { class: 'scan-cal-line' });
    const t1 = svg('circle', { class: 'scan-cal-end', r: 3 }), t2 = svg('circle', { class: 'scan-cal-end', r: 3 });
    g.append(e1, e2, line, t1, t2); gCal.append(g);
    const lab = h('span', { class: 'scan-cal-lab', style: `--delay:${delay}ms` });
    labels.append(lab);
    const c = { g, e1, e2, line, t1, t2, lab, od: odometer(lab), lastSet: -1e9, value: null, decimals: 0 };
    cals.set(key, c); return c;
  }
  const setLine = (l, a, b) => { l.setAttribute('x1', a.x.toFixed(1)); l.setAttribute('y1', a.y.toFixed(1)); l.setAttribute('x2', b.x.toFixed(1)); l.setAttribute('y2', b.y.toFixed(1)); };
  const setDot = (c, p) => { c.setAttribute('cx', p.x.toFixed(1)); c.setAttribute('cy', p.y.toFixed(1)); };
  function drawMeasure(frame, live) {
    const L = frame.landmarks;
    // iris "ruler" circles: brass, data-bound (engine overlayPoints), concentric inside the eye O's (03a §3.5)
    const ov = engine.measure.overlayPoints(frame), k = viewPerImagePx(frame);
    if (!gIris.childElementCount) for (let i = 0; i < 2; i++) gIris.append(svg('circle', { class: 'iris-ruler scan-iris-c', r: 0 }));
    ov.iris.forEach((ir, i) => {
      const c = gIris.children[i]; if (!c) return;
      if (!ir || !ir.c || !isNum(ir.r)) { c.setAttribute('r', 0); return; }
      const [x, y] = stage.map(ir.c[0] / frame.image.width, ir.c[1] / frame.image.height);
      c.setAttribute('cx', x.toFixed(1)); c.setAttribute('cy', y.toFixed(1)); c.setAttribute('r', (ir.r * k).toFixed(2));
    });
    // dimension lines parallel to the eye axis, offset toward the chin; values = the session's live medians
    const A = P(L, 468), B = P(L, 473);
    const len = Math.hypot(B.x - A.x, B.y - A.y) || 1, u = { x: (B.x - A.x) / len, y: (B.y - A.y) / len };
    const n = u.x >= 0 ? { x: -u.y, y: u.x } : { x: u.y, y: -u.x };
    const Dr = len / 2.44;                                  // the reticle's O diameter (03a §3.2)
    const now = performance.now();
    // PD below the eye line (over the bridge), the face width above the brows (over the forehead): the overall
    // dimension sits outside the features, like a pattern-cutter's drawing. up = toward the forehead.
    const rows = [];
    // face width = the dispenser-scale W_cb S5 shows (engine live.faceWidthMm), drawn between the cheek silhouette points
    if (isNum(live?.faceWidthMm)) rows.push({ key: 'tw', a: P(L, LM.PAIRS.cheekWidth[0]), b: P(L, LM.PAIRS.cheekWidth[1]), o: 0.5 * Dr + 0.3 * len, up: true, v: live.faceWidthMm, d: 0 });
    if (isNum(live?.pd)) rows.push({ key: 'pd', a: A, b: B, o: 0.75 * Dr + 8, v: live.pd, d: 1 });
    if (isNum(live?.bridge)) rows.push({ key: 'br', a: P(L, LM.PAIRS.noseWidthPads[0]), b: P(L, LM.PAIRS.noseWidthPads[1]), o: 0.75 * Dr + 36, v: live.bridge, d: 1 });
    rows.forEach((row, i) => {
      const c = cals.get(row.key) || caliperEl(row.key, i * 200);
      const nn = row.up ? { x: -n.x, y: -n.y } : n;
      const da = row.a.x * nn.x + row.a.y * nn.y, db = row.b.x * nn.x + row.b.y * nn.y, dm = Math.max(da, db);
      const lv = (p, dp) => ({ x: p.x + nn.x * (dm - dp + row.o), y: p.y + nn.y * (dm - dp + row.o) });
      const a2 = lv(row.a, da), b2 = lv(row.b, db);
      setLine(c.e1, row.a, a2); setLine(c.e2, row.b, b2); setLine(c.line, a2, b2); setDot(c.t1, a2); setDot(c.t2, b2);
      c.lab.style.transform = `translate(${((a2.x + b2.x) / 2).toFixed(1)}px, ${((a2.y + b2.y) / 2).toFixed(1)}px) translate(-50%, -50%)`;
      // the odometer follows the running median, but only rolls when the shown value is really off by ≥ 0.6 of its last
      // digit, and never faster than the roll itself (600 ms): no flicker between two roundings
      const unit = 10 ** -row.d;
      if (c.value == null || (Math.abs(row.v - c.value) >= 0.6 * unit && now - c.lastSet > 650)) { c.lastSet = now; c.value = row.v; c.decimals = row.d; c.od.set(i18n.num(row.v, row.d)); }
      c.live = row.v;
    });
  }
  function hideCalipers(on) { gCal.classList.toggle('is-hidden', on); labels.classList.toggle('is-hidden', on); gIris.classList.toggle('is-hidden', on); }
  function settleOdometers() {                              // land on the final live median, then the settle flick
    for (const c of cals.values()) if (isNum(c.live)) { c.value = c.live; c.od.set(i18n.num(c.live, c.decimals)); if (!reduced()) ctx.timeout(() => c.od.settle(i18n.num(c.live, c.decimals)), 620); }
  }
  /** Odometer (03 §6.2.9): each digit column translates −digit × 1em, 600 ms, staggered 40 ms from the most significant. */
  function odometer(el) {
    let cur = null, cols = [];
    const isD = (ch) => ch >= '0' && ch <= '9';
    const build = (chars) => {
      el.replaceChildren(); cols = [];
      chars.forEach((ch, i) => {
        if (!isD(ch)) { el.append(h('span', { class: 'odo__ch', text: ch })); cols.push(null); return; }
        const col = h('span', { class: 'odo__col', style: `--k:${i}` }, ...'0123456789'.split('').map((d) => h('span', { text: d })));
        el.append(h('span', { class: 'odo__win' }, col)); cols.push(col);
      });
      el.classList.add('is-instant'); C.afterPaint(() => el.classList.remove('is-instant'));
    };
    return {
      set(text) {
        const chars = [...String(text)];
        if (!cur || chars.length !== cur.length || chars.some((ch, i) => isD(ch) !== isD(cur[i]) || (!isD(ch) && ch !== cur[i]))) build(chars);
        chars.forEach((ch, i) => { if (cols[i]) cols[i].style.setProperty('--d', ch); });
        el.dataset.v = String(text); cur = chars;
      },
      /** The last digit steps +1, −1, then the final value (60 ms each): the instrument settling. */
      settle(text) {
        const chars = [...String(text)], i = chars.length - 1; if (i < 0 || !isD(chars[i]) || !cols[i]) return;
        const d = +chars[i];
        [(d + 1) % 10, (d + 9) % 10, d].forEach((v, k) => ctx.timeout(() => cols[i]?.style.setProperty('--d', String(v)), 60 * (k + 1)));
      },
    };
  }

  // ── S4 Act III · نختار لك + Freeze ────────────────────────────────────────────────────────────────────
  async function enterAnalyze(payload = {}) {
    if (payload.resumed && act3) return;                   // Act III keeps running under a paused overlay
    state = 'analyze'; setMode('act3');
    const my = epoch;
    setView('s4'); setTitle('s4.act3'); setSub(null); chip.set(null); pct.hidden = true;
    progress.act(2, 0);
    ap.orbit(false);
    renderSlot();
    try {
      analysis = ctx.services.analyze(session ? session.result() : null);   // THE place analysis happens (docs/04 §4)
    } catch (e) {
      console.error('[facefit] analyze failed', e);
      ctx.toast({ key: 't.error', kind: 'warn' }); ctx.go('align'); return;
    }
    const rec = analysis.recommendation;
    fillLines(analysis);
    // «نطبع عددك…»: once the lines show the engine's values, the print page covers act III (the engine choosing) until
    // the contents page; it lasts exactly what act III already lasted, never longer
    ctx.timeout(() => { if (alive(my) && state === 'analyze') print.show(Math.max(300, T.act3Ms - 600 + T.freezeMs)); }, 600);
    const n = rec.counts?.considered;
    if (isNum(n) && n > 0) setSub('s4.act3.sub', { n });
    hideCalipers(true); gDots.classList.add('is-gone');
    retState('handover');                                  // the eye O's hand over to the lenses (03a §3.6)
    const o1 = rec.picks.find((p) => p.slot === 1)?.frameId || rec.picks[0]?.frameId || null;
    const plan = zoetropePlan(rec.candidatesTop8, o1, { actMs: T.act3Ms, landMs: T.landMs });
    act3 = { plan, nodes: [], pdMm: null };
    root.dataset.zoetrope = plan.ids.join(',');           // test hook: the real candidate ids, in display order
    if (!framesMod) { try { framesMod = await ctx.services.render.frames(); } catch { framesMod = null; } }
    if (!alive(my)) return;
    const m = ctx.store.get('metrics');
    const pdMm = isNum(m?.mm?.pdNear) ? m.mm.pdNear : m?.mm?.pd;
    act3.pdMm = isNum(pdMm) && m?.usable?.pd !== false ? pdMm : null;   // outlines only at a MEASURED scale
    if (framesMod && act3.pdMm) act3.nodes = (reduced() ? plan.ids.slice(-1) : plan.ids).map((id) => zoeNode(id)).filter(Boolean);   // reduced motion: O¹ only (03 §6.4)
    const steps = Math.max(1, act3.nodes.length);
    const t0 = performance.now();
    if (reduced() || !act3.nodes.length) {
      const last = act3.nodes[act3.nodes.length - 1];
      if (last) last.el.classList.add('is-on', 'is-final', 'is-fade-in');
      progress.fill(2, 1);
    } else {
      plan.at.forEach((ms, k) => ctx.timeout(() => {
        if (!alive(my) || !act3) return;
        act3.nodes.forEach((nd, j) => nd.el.classList.toggle('is-on', j === k));
        progress.fill(2, (k + 1) / steps);
        if (k === act3.nodes.length - 1) {
          const nd = act3.nodes[k]; nd.el.classList.add('is-final');
          ctx.timeout(() => nd.el.classList.add('is-out'), T.landMs);
        }
      }, Math.max(0, ms - (performance.now() - t0))));
    }
    ctx.timeout(() => { if (alive(my)) freeze(); }, T.act3Ms);
  }
  function zoeNode(id) {
    const frame = engine.catalog.frameById(id); if (!frame) return null;
    let s; try { s = framesMod.frameToSVG(frame, null, { strokeOnly: true, stroke: 'currentColor', strokeWidth: 1.5, pxPerMm: 2 }); } catch { return null; }
    const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(s); if (!m) return null;
    const W = +m[1], H = +m[2];
    let cyLens = H / 2;                                    // the lens-box centre line in SVG px
    try {
      const model = framesMod.buildFrameModel(frame, null), g = model.geom;
      const proj = framesMod.viewProjector(model, 'front', { x: 0, y: 0, w: W, h: H, pxPerMm: 2 });
      const Pp = proj.project(g.buf3); let sy = 0, cnt = 0;
      for (const p of model.parts) if (p.role === 'lens') for (let i = 0; i < p.n; i++) { sy += Pp[2 * (p.off + i) + 1]; cnt++; }
      if (cnt) cyLens = sy / cnt;
    } catch { /* keep the box centre */ }
    const el = h('div', { class: 'scan-zoe__f', html: s, style: `width:${W}px;height:${H}px`, dataset: { id } });
    zoe.append(el);
    return { id, el, W, H, cyLens };
  }
  function onAct3(ev) {
    const { frame } = ev;
    if (!frame || !act3 || !act3.nodes.length || !act3.pdMm) return;
    const L = frame.landmarks, A = P(L, 468), B = P(L, 473);
    const pdPx = Math.hypot(B.x - A.x, B.y - A.y); if (!(pdPx > 0)) return;
    const kView = pdPx / act3.pdMm;                        // view px per mm at the iris plane, from the MEASURED PD
    let ang = Math.atan2(B.y - A.y, B.x - A.x) * 180 / Math.PI;
    if (ang > 90) ang -= 180; else if (ang < -90) ang += 180;
    const rad = ang * Math.PI / 180, nx = -Math.sin(rad), ny = Math.cos(rad);
    const drop = (CAL.placement?.pupilAboveDatumMm ?? 3) * kView;   // pupils sit above the lens-box centre line
    const cx = (A.x + B.x) / 2 + nx * drop, cy = (A.y + B.y) / 2 + ny * drop;
    const s = kView / 2;
    const tr = `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px) rotate(${ang.toFixed(2)}deg) scale(${s.toFixed(4)})`;
    for (const nd of act3.nodes) nd.el.style.transform = `${tr} translate(${(-nd.W / 2).toFixed(1)}px, ${(-nd.cyLens).toFixed(1)}px)`;
  }
  function freeze() {
    if (state !== 'analyze') return;
    setMode('freeze');
    C.sound.play('shutter');
    let still = best;
    if (!still) { try { still = stage.freeze(); } catch { still = null; } }
    if (still) ctx.store.set({ still: { canvas: still.canvas, frame: still.frame, faceFrame: still.frame, coords: still.coords } });
    progress.allDone();
    ctx.announce(ctx.t('a11y.frozen'), { assertive: true });
    ctx.timeout(() => { if (state === 'analyze') ctx.go('results', { analysis }); }, T.freezeMs);
  }

  function resetS4() {
    print.hide();
    lines.forEach((l) => { l.val.textContent = ''; l.el.classList.remove('has-val'); });
    gDots.replaceChildren(); gDots.classList.remove('is-quiet', 'is-gone'); dots = [];
    gIris.replaceChildren(); gCal.replaceChildren(); labels.replaceChildren(); cals.clear(); hideCalipers(false);
    zoe.replaceChildren(); act3 = null; session = null; pSmooth = 0; calStr = ''; pct.hidden = true;
    delete root.dataset.zoetrope;
    ap.el.classList.remove('is-paused');
  }

  // ── demo actor: drives ONLY the synthetic PERSON in ?demo=1 (how they move, and their eyes finding the O's once).
  //    It never touches a gate, a check or a measurement: the engine still judges every frame. ────────────────────
  let actor = { from: null, to: null, t0: 0, done: false };
  function demoActor(phase) {
    const s = tracker.current;
    if (!ctx.flags.demo || !s || s.kind !== 'synthetic') return;
    if (phase === 'align') {
      s.setMotion?.('scan');                               // a sway that settles into a hold, like a person finding the O's
      if (!actor.done && !actor.to) {
        const own = s.set?.({}) || {};
        if ('center' in own || 'distanceMm' in own) { actor.done = true; return; }   // a tester placed the face: leave it
        const g = C.reticleTarget(apRect || apGeom());
        const [, y0] = stage.map(0.5, 0), [, y1] = stage.map(0.5, 1), [x0] = stage.map(0, 0.5), [x1] = stage.map(1, 0.5);
        const d0 = s.truth?.distanceMm;
        actor = { from: [0.5, 0.46], to: [(g.centres[1].x - x0) / (x1 - x0), (g.centres[1].y - y0) / (y1 - y0)],
          d0: isNum(d0) ? d0 : 350, d1: 425, t0: performance.now(), done: false };   // 425 mm = the ghost's own target distance (03a §3.2)
      }
    } else if (phase === 'scan') s.setMotion?.('hold');
  }
  function demoActorTick() {
    if (actor.done || !actor.to) return;
    const s = tracker.current; if (!s?.set) { actor.done = true; return; }
    const k = Math.min(1, (performance.now() - actor.t0) / 1600), e = 1 - (1 - k) ** 3;
    s.set({ center: [actor.from[0] + (actor.to[0] - actor.from[0]) * e, actor.from[1] + (actor.to[1] - actor.from[1]) * e],
      distanceMm: actor.d0 + (actor.d1 - actor.d0) * e });
    if (k >= 1) actor.done = true;
  }

  // ── camera stopped by the user (tally) / resume ─────────────────────────────────────────────────────────
  ctx.on('camera:stopped', ({ reason } = {}) => {
    if (reason !== 'user' || !['align', 'scan'].includes(state)) return;
    stopped = true; chip.set(null); ret.setLive(null); retState('seeking'); renderSlot();
    const now = performance.now(); ap.setChecks({}, now); ap.setChecks({}, now + 600);   // no camera → no checks pass
    updateChecks(null); lastView = null; dEMA.v = null;
  });
  ctx.on('camera:resume-request', () => { if (stopped && ['align', 'scan'].includes(state)) resumeFromTap(); });
  function resumeFromTap() {
    const s = stage.startCamera();                         // inside the tap (02 §6.1)
    s.catch(() => {});
    const my = ++epoch, was = state;
    s.then(() => {
      if (!alive(my)) return;
      stopped = false; stage.setMode('live'); stage.run();
      if (was === 'scan') { ctx.toast({ key: 't.restart' }); ctx.go('align'); } else enterAlign({ cancelled: true });
    }, (e) => { if (!alive(my)) return; const r = cameraErrorRoute(e?.code, env); ctx.go(r.to, r.payload); });
  }

  // ── the one frame loop ──────────────────────────────────────────────────────────────────────────────────
  ctx.onFrame((ev) => {
    if (stopped) return;
    try {
      if (mode === 'align') onAlign(ev);
      else if (mode === 'lock') onLock(ev);
      else if (mode === 'act1') onAct1(ev);
      else if (mode === 'act2') onAct2(ev);
      else if (mode === 'act2-done') drawReticle(ev.frame, null, ev.t);
      else if (mode === 'act3' || mode === 'freeze') onAct3(ev);
    } catch (e) { console.error('[facefit] scan frame', e); }
  });
  ctx.on('stage:resize', () => { apRect = null; });
  ctx.listen(window, 'resize', () => { apRect = null; });

  return {
    async enter(st, payload = {}) {
      const my = ++epoch;
      if (payload.resumed && payload.cameraStart && st !== 'analyze') {   // F8 resume (fallback.js starts the camera in the tap)
        try { await payload.cameraStart; } catch (e) { if (alive(my)) { const r = cameraErrorRoute(e?.code, env); ctx.go(r.to, r.payload); } return; }
        if (!alive(my)) return;
        stage.setMode('live'); stage.run();
        if (st === 'scan') { ctx.toast({ key: 't.restart' }); ctx.go('align'); return; }
      }
      if (st === 'camera') enterCamera(payload, my);
      else if (st === 'align') enterAlign(payload);
      else if (st === 'scan') enterScan(payload);
      else if (st === 'analyze') enterAnalyze(payload);
    },
    on(type, d) {
      if (type === 'overlay') { apRect = null; root.classList.toggle('is-under', !!(d?.open && d.state === 'paused')); }
      if (type === 'lang' || type === 'gender') { slot.dataset.k = ''; renderSlot(); calStr = ''; }
      if (type === 'reduced-motion') { ap.orbit(mode === 'act2' && !reduced()); pct.hidden = !(mode === 'act2' && reduced()); }
    },
    unmount() {
      epoch++;
      cancelAnimationFrame(bloomRaf);
      for (const k of Object.keys(pulses)) clearTimeout(pulses[k]);
      chip.destroy(); ret.destroy(); ap.destroy();
      for (const el of [scrim, retHost, meas, labels, zoe, axisLine, shutter, tri]) el.remove();
      ctx.regions.app.classList.remove('is-ringlight');
      stage.pause();
      undock();
    },
  };
}
