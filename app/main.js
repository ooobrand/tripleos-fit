/**
 * app/main.js — boot (02 §8.1, §8.5, §10.2).
 *  1. parse ?demo ?persona ?seed ?speed ?auto ?lang ?embed ?pid ?po ?from ?store ?for ?type
 *  2. store + bus + FSM; i18n; the chrome; toasts; live regions
 *  3. services: tracker (MediaPipe, or synthetic in demo) preloaded DURING the intro, camera, pixels, stage, engine,
 *     try-on factory, render helpers, bridge, memory (opt-in saved size), analyze()
 *  4. router (screens) → FSM 'intro'
 *  5. lifecycle: tab hidden / idle → F8 paused; offline → F7 toast; Lite mode (< 20 fps for 3 s)
 *  6. window.__FACEFIT__ ONLY in demo mode (02 §8.5)
 */
import { createBus, createStore, createFSM, initialState, CAMERA_STATES } from './state.js';
import * as i18n from './i18n.js';
import { createBridge, resolveParentOrigin, validStoreUrl, BRIDGE_CONFIG } from './bridge.js';
import * as C from './ui/components.js';
import { createRouter } from './ui/router.js';
import { createStage } from './stage.js';
import { installPull } from './ui/pull.js';
import { createCamera, detectInApp, permissionState } from '../vision/camera.js';
import { preconnect, preloadModule, prefetchWithProgress, MP_BUNDLE, MP_BUNDLE_SRI, MP_WASM, MODEL_SOURCES } from '../vision/net.js';

const VERSION = '0.1.0';

// ── 1. params ────────────────────────────────────────────────────────────────────────────────
export function parseParams(search = location.search) {
  const q = new URLSearchParams(search);
  const flag = (k) => q.has(k) && !['0', 'false', 'no'].includes(q.get(k));
  const int = (k, d) => { const v = parseInt(q.get(k), 10); return Number.isFinite(v) ? v : d; };
  const numv = (k, d) => { const v = parseFloat(q.get(k)); return Number.isFinite(v) && v > 0 ? v : d; };
  const str = (k, re) => { const v = q.get(k); return v && re.test(v) ? v : null; };
  return {
    demo: flag('demo'), auto: flag('auto'), embed: flag('embed'),
    persona: str('persona', /^[a-z-]{2,24}$/) || 'oval-m', seed: int('seed', 7), speed: numv('speed', 1),
    lang: q.get('lang') === 'en' ? 'en' : q.get('lang') === 'ar' ? 'ar' : null,
    pid: str('pid', /^[A-Za-z0-9_-]{1,32}$/) || str('fit', /^[A-Za-z0-9_-]{1,32}$/),
    // ?store= is untrusted input: only an https store origin listed in BRIDGE_CONFIG.storeOrigins survives (X-03)
    po: q.get('po'), from: str('from', /^(pearl|moon|tuwaiq|palm|sail|falcon|dune)$/), store: validStoreUrl(q.get('store')),
    gender: q.get('for') === 'f' ? 'f' : q.get('for') === 'm' ? 'm' : null,
    audience: q.get('for') === 'f' ? 'f' : q.get('for') === 'm' ? 'm' : q.get('for') === 'all' ? 'all' : null,
    // S1 «تدوّر على» طبية / شمسية / الاثنين (required, round 2): ?type=optical|sun|any pre-selects it ('both' = 'any')
    type: typeOf(q.get('type')),
  };
}

/** S1 type row value → prefs.type: 'optical' | 'sun' | 'any' («الاثنين»: both kinds may be shown; the engine picks the mix). */
export function typeOf(v) { return v === 'optical' || v === 'sun' ? v : v === 'any' || v === 'both' ? 'any' : null; }

/** له / لها / للكل (docs/05 X-01) → engine prefs. 'all' = unisex frames (engine A10) and no declared sex. */
export const AUDIENCE_OF = Object.freeze({ m: 'men', f: 'women', all: 'any' });
export function audiencePrefs(choice) {
  return { audience: AUDIENCE_OF[choice] ?? 'any', sex: choice === 'f' ? 'F' : choice === 'm' ? 'M' : null };
}
/** A returning customer's saved choice (opt-in «احفظ مقاسي» only). */
function choiceFromPrefs(p) { return p?.audience === 'women' ? 'f' : p?.audience === 'men' ? 'm' : p?.audience === 'any' && p?.asked ? 'all' : null; }

/** «احفظ مقاسي» stores derived numbers only (X-15, 03 §12.3): no skin / ITA, no declared sex, no camera distance, no image. */
const METRIC_KEYS = ['mm', 'sd', 'ratios', 'deg', 'unitless', 'flags', 'usable', 'confidence'];
export function savedMetrics(m) {
  if (!m || typeof m !== 'object') return null;
  const out = { schema: m.schema, source: m.source };
  for (const k of METRIC_KEYS) if (m[k] != null) out[k] = m[k];
  // what the engine needs to re-derive the same size honestly: the ruler used and its relative σ
  if (m.calibration) out.calibration = { scaleMethod: m.calibration.scaleMethod, irisMm: m.calibration.irisMm };
  if (m.scale && Number.isFinite(m.scale.relSd)) out.scale = { relSd: m.scale.relSd };
  if (m.samples) out.samples = { accepted: m.samples.accepted, total: m.samples.total };
  return JSON.parse(JSON.stringify(out));
}
const PREF_KEYS = ['audience', 'sex', 'type', 'asked', 'typeAsked', 'shapeOverride', 'refMarking', 'vibes', 'coloredLenses', 'templesOverFabric', 'fabricBounded', 'covering'];
export function savedPrefs(prefs) {
  const out = {};
  for (const k of PREF_KEYS) if (prefs?.[k] != null) out[k] = prefs[k];
  return out;
}

// ── storage (03 §12.3: opt-in, try/catch, derived metrics only — never images) ───────────────
const LS = {
  get(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

/** A ?store= that failed validStoreUrl is dropped from the address bar, so a copied / shared link never carries it on (X-03). */
function dropRejectedStore(params) {
  try {
    const u = new URL(location.href);
    if (!u.searchParams.has('store') || params.store) return;
    u.searchParams.delete('store');
    history.replaceState(history.state, '', u.pathname + (u.search || '') + u.hash);
  } catch { /* file:// or a sandboxed frame */ }
}

async function boot() {
  const params = parseParams();
  dropRejectedStore(params);
  const html = document.documentElement;
  const saved = LS.get('ooo.size');
  const savedPrefsObj = saved ? LS.get('ooo.prefs') : null;
  const lang = params.lang || LS.get('ooo.lang') || (html.lang === 'en' ? 'en' : 'ar');
  i18n.setLang(lang); i18n.setGender(params.gender);
  if (!CSS.registerProperty) html.classList.add('no-houdini');
  if (params.embed) html.classList.add('is-embed');                       // the classic site header hides inside the store's iframe

  // ── 2. core ────────────────────────────────────────────────────────────────────────────────
  const bus = createBus();
  const init0 = initialState({ ...params, lang });
  // له / لها / للكل is REQUIRED on S1 (X-01): pre-selected only from ?for= or a customer's opt-in saved size
  const choice0 = params.audience || choiceFromPrefs(savedPrefsObj);
  Object.assign(init0.prefs, audiencePrefs(choice0), choice0 ? { asked: true } : {});
  // «تدوّر على» is REQUIRED too: pre-selected from ?type=, a saved choice, or (demo ?auto=1 only, so the screenshot /
  // harness tours keep running) 'any'. A saved 'optical' / 'sun' / 'both' predates typeAsked and was a real answer.
  const savedType = savedPrefsObj && (savedPrefsObj.typeAsked || savedPrefsObj.type === 'optical' || savedPrefsObj.type === 'sun' || savedPrefsObj.type === 'both')
    ? typeOf(savedPrefsObj.type) : null;
  const type0 = params.type || savedType || (params.demo && params.auto ? 'any' : null);
  if (type0) Object.assign(init0.prefs, { type: type0, typeAsked: true });
  const gender0 = choice0 === 'f' || choice0 === 'm' ? choice0 : null;
  if (gender0 !== params.gender) i18n.setGender(gender0);
  const store = createStore({ ...init0, gender: gender0, audienceChoice: choice0, typeChoice: type0, returning: !!saved, saved,
    userReports: {}, sound: !!LS.get('ooo.sound'), lessMotion: !!LS.get('ooo.lessMotion') });
  const fsm = createFSM({ store, bus });
  if (store.get('lessMotion')) html.classList.add('is-less-motion');
  C.setFeedback({ sound: store.get('sound'), haptics: store.get('sound') });

  const $id = (id) => document.getElementById(id);
  const regions = {
    app: $id('app'), stage: $id('stage'), video: $id('video'), stageCanvas: $id('stage-canvas'), overlayCanvas: $id('overlay'),
    stageLayer: $id('stage-layer'), chrome: $id('chrome'), screens: $id('screen-root'), overlays: $id('overlay-root'),
    sheetHost: $id('sheet-host'), toastHost: $id('toast-host'), livePolite: $id('live-polite'), liveAssertive: $id('live-assertive'),
    rotate: $id('rotate'), boot: $id('boot'),
  };
  C.setLiveRegions(regions.livePolite, regions.liveAssertive);
  const toaster = C.createToaster(regions.toastHost);
  const toast = (o) => toaster.show(o);

  // ── 3. services ───────────────────────────────────────────────────────────────────────────
  const demo = params.demo;
  const env = { ...detectInApp(), demo, embed: params.embed };
  const camera = createCamera({ synthetic: demo });

  const tracker = {
    current: null, status: 'idle', error: null, _p: null, attempt: 0,
    /** Starts loading once (idempotent); resolves with the Tracker. */
    preload() {
      if (this._p) return this._p;
      this.status = 'loading';
      store.set({ model: { ...store.get('model'), status: 'loading' } });
      const onProgress = (e) => store.set({ model: { ...store.get('model'), status: 'loading', progress: e.total ?? e.p, parts: { ...store.get('model').parts, [e.part]: e.p } } });
      this._p = (demo
        ? import('../vision/synthetic-tracker.js').then((m) => m.createSyntheticTracker({ persona: params.persona, seed: params.seed, speed: params.speed, onProgress }))
        : import('../vision/tracker.js').then((m) => m.createTracker({ onProgress, attempt: this.attempt, onEvent: (name) => bus.emit('tracker:event', { name }) })))
        .then((tr) => { this.current = tr; this.status = 'ready'; store.set({ model: { ...store.get('model'), status: 'ready', progress: 1, delegate: tr.delegate } }); bus.emit('tracker:ready', { delegate: tr.delegate }); return tr; })
        .catch((e) => { this.status = 'failed'; this.error = e; store.set({ model: { ...store.get('model'), status: 'failed', error: e?.code || 'load-failed' } }); bus.emit('tracker:failed', { code: e?.code || 'load-failed' }); throw e; });
      return this._p;
    },
    ready() { return this.preload(); },
    /** After a failed load (X-05): a fresh attempt under cache-busting URLs (vision/tracker.js), never the cached failure. */
    retry() { if (this.status === 'ready' && this._p) return this._p; this._p = null; this.current = null; this.attempt++; return this.preload(); },
  };
  // back online after a failed load: the next intent loads afresh
  addEventListener('online', () => { if (tracker.status === 'failed') { tracker._p = null; tracker.attempt++; } });

  // engine: pure ESM, loaded in parallel with the intro; every screen but intro/prime waits for it (router loaders)
  const engine = {};
  const engineReady = Promise.all([
    import('../engine/index.js'), import('../engine/measure.js'), import('../engine/quality.js'), import('../engine/geometry.js'),
    import('../engine/landmarks.js'), import('../engine/config.js'), import('../engine/catalog.js'), import('../engine/explain.js'),
  ]).then(([index, measure, quality, geometry, landmarks, config, catalog, explain]) => {
    Object.assign(engine, { index, measure, quality, geometry, landmarks, config, catalog, explain,
      analyze: index.analyze, classify: { classifyFaceShape: index.classifyFaceShape, shapeFromOverride: index.shapeFromOverride, SHAPES: index.SHAPES },
      recommend: { recommend: index.recommend, scoreFrame: index.scoreFrame }, CATALOG: catalog.CATALOG, CALIBRATION: config.CALIBRATION });
    return engine;
  });

  // pixel statistics (real camera only; synthetic frames carry their own)
  const stageDeps = { pixels: null };
  if (!demo) import('../vision/pixels.js').then((m) => { stageDeps.pixels = m.createPixelSampler(); }).catch(() => { /* no pixel stats */ });
  const stage = createStage({ regions, camera, tracker, engine, pixels: { sample: (...a) => stageDeps.pixels?.sample(...a) },
    demoFace: () => import('../render/demo-face.js'), bus, store, demo });

  const tryon = async (canvas, opts = {}) => (await import('../render/tryon.js')).createTryOn({ canvas, calibration: engine.CALIBRATION, fit: stage.fit, ...opts });
  const render = { frames: () => import('../render/frames.js'), effects: () => import('../render/effects.js'), project: () => import('../render/project.js'),
    demoFace: () => import('../render/demo-face.js') };

  if (params.store) BRIDGE_CONFIG.storeUrl = params.store;                 // already validated (parseParams)
  // handshake: the app's bridge says nothing until the store's loader said 'hello' (X-03, embed/loader.js)
  const bridge = createBridge({ embed: params.embed, parentOrigin: resolveParentOrigin(window, params), handshake: true });

  const memory = {
    has: () => !!LS.get('ooo.size'),
    load: () => LS.get('ooo.size'),
    /** Only derived numbers (whitelist, X-15) + persona id + choices; never an image, skin tone, sex or distance (02 §7.5). */
    save({ metrics, analysis, prefs }) {
      const shape = analysis?.shape;
      const ok = LS.set('ooo.size', { v: 2, savedAt: new Date().toISOString(), metrics: savedMetrics(metrics), shapeOverride: prefs?.shapeOverride || null })
        && LS.set('ooo.persona', shape?.persona?.id || null) && LS.set('ooo.prefs', savedPrefs(prefs));
      if (ok) store.set({ returning: true, saved: LS.get('ooo.size') });
      return ok;
    },
    erase() { for (const k of ['ooo.size', 'ooo.persona', 'ooo.prefs']) LS.del(k); store.set({ returning: false, saved: null }); },
  };

  /**
   * THE place where analysis happens (UI never computes a recommendation itself, 03 §14).
   * Known spec conflict (flagged in docs/04 §10): 03 S1 says له / لها "is never used for analysis", but 01b D2/D6
   * (authoritative for numbers) use DECLARED sex for the iris constant K and the shape priors, and the له / لها chip is
   * the only place sex is declared. We follow 01b; flip DECLARED_SEX_FOR_ANALYSIS to follow 03 instead.
   */
  const DECLARED_SEX_FOR_ANALYSIS = true;
  function analyze(metrics, prefs = store.get('prefs')) {
    const g = store.get('gender');
    const p = { ...prefs, sex: DECLARED_SEX_FOR_ANALYSIS ? (g === 'f' ? 'F' : g === 'm' ? 'M' : undefined) : undefined };
    // ?pid= / bridge init carry the STORE's product id; the engine judges catalogue frame ids (unmapped ids stay as-is)
    if (p.cameFor) p.cameFor = engine.catalog.frameIdForProduct(p.cameFor) ?? p.cameFor;
    const analysis = engine.analyze(metrics, p);
    store.set({ metrics: metrics || null, analysis, prefs });
    bus.emit('analysis', { status: analysis.recommendation.status, picks: analysis.recommendation.picks.length });
    return analysis;
  }

  /** S1 «البروفة لـ» (X-01): له / لها / للكل → grammar (store.gender) + engine prefs (audience, sex). */
  function setAudience(choice) {
    const c = choice === 'm' || choice === 'f' || choice === 'all' ? choice : null;
    const g = c === 'm' || c === 'f' ? c : null;
    store.set({ audienceChoice: c, prefs: { ...store.get('prefs'), ...audiencePrefs(c), asked: !!c } });
    store.set({ gender: g });
  }
  /** S1 second row (required): طبية / شمسية / الاثنين → prefs.type 'optical' | 'sun' | 'any'. null = not chosen (CTA waits). */
  function setType(type) {
    const t = typeOf(type);
    store.set({ typeChoice: t, prefs: { ...store.get('prefs'), type: t || 'any', typeAsked: !!t } });
  }
  /** S2 answers → the measurement session (X-01: userReports reach createMeasureSession). */
  function setReports(patch) { store.set({ userReports: { ...store.get('userReports'), ...patch } }); }

  /** Model warm-up on the FIRST intent (X-15): nothing of MediaPipe is fetched before the customer taps (standalone). */
  let warmed = false;
  function warmup() {
    if (warmed) return;
    warmed = true;
    if (demo) { tracker.preload().catch(() => {}); return; }
    // the downloads start at once (network, off the main thread); the wasm compile waits until the S2 sheet has risen, so
    // the intent's own animation never stutters. The camera state calls tracker.ready() itself if it gets there first.
    preconnect('https://cdn.jsdelivr.net'); preloadModule(MP_BUNDLE, MP_BUNDLE_SRI).catch(() => {});
    setTimeout(() => { tracker.preload().catch(() => { /* surfaced by the camera/scan screens as F5 */ }); }, 900);
  }
  /**
   * Store popup only: download MediaPipe's bytes into the HTTP cache once the first screen has painted. Network only —
   * nothing is compiled, so the screen stays responsive; warmup() on the customer's first tap then builds from the cache.
   */
  function prefetchVision() {
    preconnect('https://cdn.jsdelivr.net'); preloadModule(MP_BUNDLE, MP_BUNDLE_SRI).catch(() => {});
    for (const u of [`${MP_WASM}/vision_wasm_internal.wasm`, MODEL_SOURCES[0]]) prefetchWithProgress(u).catch(() => {});
  }

  const services = { tracker, camera, stage, engine, engineReady, tryon, render, bridge, memory, analyze, env, pixels: () => stageDeps.pixels,
    permissionState, storage: LS, setAudience, setType, setReports, warmup };
  // ── chrome ──────────────────────────────────────────────────────────────────────────────────
  const LEAVE_STATES = ['scan', 'analyze', 'results', 'tryon', 'detail', 'bag'];
  const chrome = C.createChrome(regions.chrome, {
    onClose: async () => { if (await askLeave()) exit(); },
    onCollapse: () => { if (fsm.overlay === 'detail') fsm.back(); else bus.emit('chrome:collapse'); },
    onBack: () => { bus.emit('chrome:back'); fsm.back(); },
    onStop: () => {
      stage.stopCamera('user');
      toast({ key: 't.camStopped', action: { key: 't.camOn', onClick: () => bus.emit('camera:resume-request', {}) } });
    },
    onStart: () => bus.emit('camera:resume-request', {}),
    onLang: () => setLanguage(i18n.getLang() === 'ar' ? 'en' : 'ar'),
    onSound: () => { const on = !store.get('sound'); store.set({ sound: on }); LS.set('ooo.sound', on); C.setFeedback({ sound: on, haptics: on }); chrome.setSound(on);
      if (on) C.sound.unlock(); toast({ key: on ? 'chrome.sound.on' : 'chrome.sound.off' }); },
  });
  chrome.setSound(store.get('sound'));
  /** Past the scan, leaving loses the result: ✕ and the pull both ask first. */
  const leaveAsks = () => LEAVE_STATES.includes(fsm.base) || LEAVE_STATES.includes(fsm.state);
  async function askLeave() {
    if (!leaveAsks()) return true;
    return !!(await C.dialog({ host: regions.sheetHost, title: 'dlg.leave.title', body: 'dlg.leave.body', yes: 'dlg.leave.yes', no: 'dlg.leave.no' }));
  }
  // in the store: pull the room down to close it, like a phone's sheet (app/ui/pull.js · embed/loader.js). Never while
  // the camera works (a hand moving the phone must not close the room); past the scan the sheet settles back and the
  // room asks first, exactly like ✕.
  const NO_PULL = ['camera', 'align', 'scan', 'analyze', 'paused'];
  installPull({ el: regions.app, bridge,
    can: () => !NO_PULL.includes(fsm.base) && !NO_PULL.includes(fsm.state),
    mustAsk: leaveAsks,
    ask: async () => { if (await askLeave()) exit(); },
    beforeClose: () => stage.stopCamera?.('exit') });
  bus.on('camera:live', () => chrome.tally.set(true));
  bus.on('camera:stopped', () => chrome.tally.set(false));
  addEventListener('pointerdown', () => { if (store.get('sound')) C.sound.unlock(); }, { once: true, passive: true });

  function setLanguage(l) {
    i18n.setLang(l); LS.set('ooo.lang', l); store.set({ lang: l });
    i18n.refreshI18n(document); chrome.refresh(); renderRotate();
    router.broadcast('lang', { lang: l });
  }
  // له / لها → copy grammar + the DEFAULT catalogue filter (03 S1); "show all" (s6.showAll) lifts the filter
  store.on('gender', (g) => {
    i18n.setGender(g); i18n.refreshI18n(document);
    const c = store.get('audienceChoice');
    // keep prefs in step when grammar changes on its own (never overrides an explicit للكل)
    if (!(c === 'all' && !g)) store.set({ prefs: { ...store.get('prefs'), ...audiencePrefs(g || c) } });
    router.broadcast('gender', { gender: g });
  });

  function exit() {
    stage.stopCamera('exit');
    bridge.close();
    if (!bridge.embedded) fsm.go('intro', { back: true, exit: true });
  }

  // ── ctx factory (docs/04 §3) ──────────────────────────────────────────────────────────────
  function makeCtx({ state, payload, screen, root, overlay }) {
    const cleanups = [];
    const onCleanup = (fn) => { cleanups.push(fn); return fn; };
    const ctx = {
      state, payload, screen, root, overlay, params, version: VERSION,
      store, bus, fsm,
      t: i18n.t, tHTML: i18n.tHTML, tNode: i18n.tNode, bind: i18n.bind, fmt: i18n.fmt, i18n,
      get lang() { return i18n.getLang(); }, get gender() { return i18n.getGender(); }, get dir() { return i18n.dir(); },
      go: (to, p) => fsm.go(to, p), back: (p) => fsm.back(p), can: (to, p) => fsm.can(to, p) === true,
      services, components: C, regions, chrome,
      get flags() { return { reducedMotion: C.reducedMotion(), lite: store.get('lite'), demo, embed: params.embed, auto: params.auto }; },
      toast, announce: C.announce, haptic: C.haptic, sound: C.sound,
      onCleanup,
      listen(target, type, fn, opts) { target.addEventListener(type, fn, opts); return onCleanup(() => target.removeEventListener(type, fn, opts)); },
      subscribe(key, fn) { return onCleanup(store.on(key, fn)); },
      on(type, fn) { return onCleanup(bus.on(type, fn)); },
      onFrame(fn) { return onCleanup(stage.onFrame(fn)); },
      timeout(fn, ms) { const id = setTimeout(fn, ms); onCleanup(() => clearTimeout(id)); return id; },
      /** ?auto=1 only: advance to `to` after `ms` (screenshot tests, 02 §8.5). */
      auto(to, p, ms = 1200) { if (!params.auto) return null; return ctx.timeout(() => { if (fsm.can(to, p) === true) fsm.go(to, p); }, ms); },
      _cleanup() { while (cleanups.length) { try { cleanups.pop()(); } catch (e) { console.error('[facefit] cleanup failed', e); } } },
    };
    return ctx;
  }

  // ── 4. router ─────────────────────────────────────────────────────────────────────────────
  const withEngine = (f) => async () => { await engineReady; return f(); };
  const router = createRouter({ fsm, bus, screenRoot: regions.screens, overlayRoot: regions.overlays, makeCtx,
    loaders: {
      intro: () => import('./ui/intro.js'), prime: () => import('./ui/prime.js'),
      scan: withEngine(() => import('./ui/scan.js')), results: withEngine(() => import('./ui/results.js')),
      tryon: withEngine(() => import('./ui/tryon.js')), detail: withEngine(() => import('./ui/detail.js')),
      bag: withEngine(() => import('./ui/bag.js')), share: withEngine(() => import('./ui/share.js')),
      fallback: withEngine(() => import('./ui/fallback.js')),
    } });

  // chrome defaults per state (screens may override with ctx.chrome.set in enter())
  const CHROME = {
    intro: { start: 'sound', center: 'lang', end: bridge.embedded ? 'close' : null },
    prime: { start: 'sound', center: 'lang', end: bridge.embedded ? 'close' : null },
    camera: { start: 'tally', center: 'progress', end: 'close' }, align: { start: 'tally', center: 'progress', end: 'close' },
    scan: { start: 'tally', center: 'progress', end: 'close' }, analyze: { start: 'tally', center: 'progress', end: 'close' },
    results: { start: 'tally', center: 'progress', end: 'close' }, tryon: { start: 'tally', center: 'progress', end: 'close' },
    detail: { start: 'tally', center: 'progress', end: 'collapse' }, bag: { start: 'tally', center: 'progress', end: 'close' },
    share: { start: 'back', center: null, end: null },
    inapp: { start: null, center: 'mark', end: 'close' }, denied: { start: null, center: 'mark', end: 'close' },
    unsupported: { start: null, center: 'mark', end: 'close' }, photo: { start: null, center: 'progress', end: 'close' },
    quiz: { start: null, center: 'progress', end: 'close' }, paused: null,
  };
  const sentSteps = new Set();
  bus.on('state:change', ({ to }) => {
    if (CHROME[to]) chrome.set(CHROME[to]);
    regions.app.dataset.state = to;
    // an S6 gesture hint must not float over S7's portal / S9's composer (round 2 polish): the full-height screens start clean
    if (to === 'detail' || to === 'share') toaster.hide();
    // funnel steps for the store's own analytics (embed/loader.js → GTM dataLayer, TikTok, Snap), each once per room session
    const step = { scan: 'facefit_scan', results: 'facefit_results', tryon: 'facefit_complete' }[to];
    if (step && !sentSteps.has(step)) { sentSteps.add(step); bridge.event(step); }
  });

  // ── 5. lifecycle ──────────────────────────────────────────────────────────────────────────
  bus.on('stage:interrupted', ({ reason }) => { if (CAMERA_STATES.includes(fsm.base)) fsm.go('paused', { reason }); router.broadcast('interrupted', { reason }); });
  addEventListener('offline', () => toast({ key: 'f7.offline', kind: 'warn' }));
  // Lite mode (03 F5): < 20 fps for 3 s while the stage runs → fallback fills, no sweep, fewer updates
  { let win = [], lowSince = null;
    stage.onFrame(({ t }) => {
      if (store.get('lite')) return;
      win.push(t); while (win.length && t - win[0] > 1000) win.shift();
      const fps = win.length;
      if (fps && fps < 20 && win.length > 3) { lowSince ??= t; if (t - lowSince > 3000) { store.set({ lite: true }); regions.app.classList.add('is-lite'); toast({ key: 'f5.lite' }); router.broadcast('lite', { on: true }); } }
      else lowSince = null;
    }); }
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => router.broadcast('reduced-motion', { on: C.reducedMotion() }));
  store.on('lessMotion', (v) => { html.classList.toggle('is-less-motion', !!v); LS.set('ooo.lessMotion', !!v); router.broadcast('reduced-motion', { on: C.reducedMotion() }); });

  // F8 landscape panel (CSS media query shows it; content is copy + the signature, rotated)
  function renderRotate() {
    if (!regions.rotate) return;
    regions.rotate.replaceChildren(C.signatureEl({ D: 60 }), C.h('p', { class: 't-h2', i18n: 'f8.rotate' }), C.h('p', { class: 't-small', i18n: 'f8.rotate.sub' }));
  }
  renderRotate();

  // embed bridge (02 §9.4)
  bridge.onInit((init) => {
    if (init.lang && !params.lang && init.lang !== i18n.getLang()) setLanguage(init.lang);
    if (init.productId) store.set({ pid: init.productId, prefs: { ...store.get('prefs'), cameFor: store.get('prefs').cameFor || init.productId } });
  });
  bridge.ready(); bridge.event('facefit_open');

  // Warm-up (02 §10.2 as amended by docs/05 X-15): MediaPipe is built on the first intent (S1 CTA / S2). In the store
  // popup it used to start at boot, and compiling it there froze the first screen on phones (2026-12-17): now the
  // popup only downloads the bytes after the first paint (prefetchVision), and builds on the first tap like standalone.
  // Demo: the synthetic tracker at once.
  if (demo) warmup();

  // ── 6. demo hooks ─────────────────────────────────────────────────────────────────────────
  if (demo) {
    const api = {
      version: VERSION,
      get state() { return fsm.state; }, get base() { return fsm.base; }, get overlay() { return fsm.overlay; },
      get metrics() { return store.get('metrics'); },
      get shape() { return store.get('analysis')?.shape ?? null; },
      get picks() { return store.get('analysis')?.recommendation?.picks ?? []; },
      get recommendation() { return store.get('analysis')?.recommendation ?? null; },
      get events() { return bus.log; },
      get synth() { return tracker.current && tracker.current.kind === 'synthetic' ? tracker.current : null; },
      get uploads() { return store.get('uploads'); },
      go: (to, p) => fsm.go(to, p), can: (to, p) => fsm.can(to, p), store, bus, params, services: { setAudience, setType, setReports, analyze },
      get engine() { return engine; },                                   // demo-only test seam (verify/experience/checks.mjs spies on it)
      router: () => ({ base: router.base, overlay: router.overlay }),
    };
    Object.defineProperty(window, '__FACEFIT__', { value: api, configurable: false, enumerable: false, writable: false });
    i18n.onMissingKey((k) => console.warn(`[facefit] missing copy key "${k}"`));
  }

  // ── start ─────────────────────────────────────────────────────────────────────────────────
  bus.once('router:mounted', () => {
    regions.boot?.classList.add('is-gone'); setTimeout(() => regions.boot?.remove(), 400);
    loadEditorialFonts();
    if (params.embed && !demo) setTimeout(prefetchVision, 300);
  });
  fsm.go('intro', { first: true });
  return { fsm, store, bus, router, services };
}

function loadEditorialFonts() {
  if (document.getElementById('fonts-editorial')) return;
  const l = document.createElement('link');
  l.id = 'fonts-editorial'; l.rel = 'stylesheet';
  l.href = 'https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=Instrument+Serif:ital@0;1&display=swap';
  document.head.append(l);
}

boot().catch((e) => {
  console.error('[facefit] boot failed', e);
  const b = document.getElementById('boot-fail');
  if (b) { b.hidden = false; }
});
