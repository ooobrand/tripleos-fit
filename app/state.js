/**
 * app/state.js — FSM (02 §8.1 extended with 03's S0–S9 / F1–F8), a tiny event bus and a store.
 * PURE (no DOM): Node-testable (tests/state.test.js).
 *
 * States and the screen module that owns each (docs/04-ui-contract.md §2):
 *   boot → intro(S1) → prime(S2, overlay on intro) → camera(F5 load + Shutter) → align(S3) → scan(S4) → analyze(Freeze)
 *   → results(S5) → tryon(S6) ⇄ detail(S7, overlay) · bag(S8, overlay) → share(S9)
 *   fallbacks: inapp(F1) · denied(F2) · unsupported(F5 fail/unsupported) · photo(F2 selfie) · quiz(F6) · paused(F8, overlay)
 *   F3 (no face) and F4 (ring light) are modes INSIDE align/scan (scan.js), F7 is a toast, F8-landscape is a CSS panel.
 */

export const STATES = Object.freeze(['boot', 'intro', 'prime', 'camera', 'align', 'scan', 'analyze', 'results', 'tryon',
  'detail', 'bag', 'share', 'inapp', 'denied', 'unsupported', 'photo', 'quiz', 'paused']);

/** state → screen module file (app/ui/<name>.js). */
export const SCREEN_OF = Object.freeze({
  boot: null, intro: 'intro', prime: 'prime',
  camera: 'scan', align: 'scan', scan: 'scan', analyze: 'scan',
  results: 'results', tryon: 'tryon', detail: 'detail', bag: 'bag', share: 'share',
  inapp: 'fallback', denied: 'fallback', unsupported: 'fallback', photo: 'fallback', quiz: 'fallback', paused: 'fallback',
});

/** Overlay states mount ON TOP of the current base screen, which stays mounted (and keeps its camera/stage). */
export const OVERLAY = Object.freeze({
  prime: { over: ['intro'] },                     // S2 is an auto-height sheet over S1
  detail: { over: ['tryon'] },                    // S7 = the S6 sheet at the full detent
  bag: { over: ['tryon'] },                       // S8 = add-to-bag flow over S6 (from S6 or S7)
  paused: { over: null },                         // F8 over whatever base is live (null = any)
});
export const isOverlay = (s) => Object.prototype.hasOwnProperty.call(OVERLAY, s);

/** States that hold the camera (the lifecycle in 03 §7.0 applies). */
export const CAMERA_STATES = Object.freeze(['camera', 'align', 'scan', 'tryon', 'detail', 'bag']);

/** Allowed transitions (from → to). 'intro' is reachable from everywhere (close / restart). */
export const TRANSITIONS = Object.freeze({
  boot: ['intro', 'results', 'tryon', 'quiz', 'unsupported', 'inapp'],
  intro: ['prime', 'camera', 'quiz', 'results', 'tryon', 'photo'],
  prime: ['intro', 'camera', 'quiz', 'photo', 'denied', 'inapp', 'unsupported'],
  camera: ['align', 'denied', 'inapp', 'unsupported', 'photo', 'quiz'],
  align: ['scan', 'camera', 'quiz', 'photo', 'denied', 'unsupported'],
  scan: ['analyze', 'align', 'camera'],
  analyze: ['results', 'align'],
  results: ['tryon', 'align', 'camera', 'quiz', 'share'],
  tryon: ['detail', 'bag', 'share', 'results', 'align', 'camera', 'quiz'],
  detail: ['tryon', 'bag', 'share'],
  bag: ['tryon', 'detail', 'share'],
  share: ['tryon', 'results'],
  inapp: ['camera', 'quiz', 'photo'],
  denied: ['camera', 'photo', 'quiz'],
  unsupported: ['camera', 'photo', 'quiz'],
  photo: ['results', 'denied', 'quiz', 'camera', 'unsupported'],
  quiz: ['tryon', 'results', 'camera', 'prime'],
  paused: [],                                     // leaves only via back() (or to intro)
});
const GLOBAL_TARGETS = ['intro'];

/**
 * Guards read the store; return true to allow, or a short reason string.
 * The UI never invents engine output (03 §14), so result screens require a real analysis in the store.
 */
export const GUARDS = Object.freeze({
  results: (s, p) => (p?.analysis || s.analysis ? true : 'no-analysis'),
  // a real engine recommendation (schema ooo.recommendation/1) must have something to try: picks, or the closest
  // frames of a no-fit result (docs/05 X-16) — never an empty tray
  tryon: (s, p) => {
    const rec = (p?.analysis || s.analysis)?.recommendation;
    if (!rec) return 'no-recommendation';
    // the classic selection grid lets the customer try ANY frame they tap (payload.selected), as the first fitting room did
    if (rec.schema && !(rec.picks?.length || rec.closest?.length || p?.selected?.frameId)) return 'nothing-to-try';
    return true;
  },
  detail: (s, p) => ((p?.selected || s.selected) ? true : 'no-selection'),
  bag: (s, p) => ((p?.selected || s.selected) ? true : 'no-selection'),
  share: (s, p) => ((p?.analysis || s.analysis) ? true : 'no-analysis'),
  paused: (s, p, fsm) => (CAMERA_STATES.includes(fsm.base) ? true : 'no-camera-state'),
});

// ── Event bus ─────────────────────────────────────────────────────────────────────────────────
/** on(type, fn) → off · once · emit(type, detail) · '*' receives every event as (type, detail). Keeps the last `keep` events. */
export function createBus({ keep = 200, now = () => Date.now() } = {}) {
  const map = new Map();
  const log = [];
  const on = (type, fn) => { if (!map.has(type)) map.set(type, new Set()); map.get(type).add(fn); return () => map.get(type)?.delete(fn); };
  const once = (type, fn) => { const off = on(type, (d, ty) => { off(); fn(d, ty); }); return off; };
  const emit = (type, detail) => {
    log.push({ t: now(), type, detail: summarise(detail) }); if (log.length > keep) log.shift();
    for (const fn of [...(map.get(type) || [])]) { try { fn(detail, type); } catch (e) { reportError(e, type); } }
    if (type !== '*') for (const fn of [...(map.get('*') || [])]) { try { fn(type, detail); } catch (e) { reportError(e, type); } }
  };
  return { on, once, emit, off: (type, fn) => map.get(type)?.delete(fn), get log() { return log.slice(); } };
}
function reportError(e, type) {
  if (typeof console !== 'undefined') console.error(`[facefit] listener for "${type}" failed:`, e);
}
/** Event-log entries never carry measurements, frames or images: only a shallow, primitive summary. */
function summarise(d) {
  if (d == null || typeof d !== 'object') return d;
  const out = {};
  for (const [k, v] of Object.entries(d)) if (v == null || ['string', 'number', 'boolean'].includes(typeof v)) out[k] = v;
  return out;
}

// ── Store ─────────────────────────────────────────────────────────────────────────────────────
/** get() · get(key) · set(patch) (top-level merge) · update(key, fn) · on(key|'*', fn(value, key, state)) → off */
export function createStore(initial = {}) {
  let state = { ...initial };
  const subs = new Map();
  const notify = (keys) => {
    for (const k of keys) for (const fn of [...(subs.get(k) || [])]) { try { fn(state[k], k, state); } catch (e) { reportError(e, `store:${k}`); } }
    for (const fn of [...(subs.get('*') || [])]) { try { fn(keys, state); } catch (e) { reportError(e, 'store:*'); } }
  };
  return {
    get: (key) => (key === undefined ? state : state[key]),
    set(patch) {
      if (!patch || typeof patch !== 'object') return;
      const changed = Object.keys(patch).filter((k) => !Object.is(state[k], patch[k]));
      if (!changed.length) return;
      state = { ...state, ...patch };
      notify(changed);
    },
    update(key, fn) { this.set({ [key]: fn(state[key]) }); },
    on(key, fn) { if (!subs.has(key)) subs.set(key, new Set()); subs.get(key).add(fn); return () => subs.get(key)?.delete(fn); },
  };
}

/** Default store shape (docs/04 §5). */
export function initialState(params = {}) {
  return {
    lang: params.lang === 'en' ? 'en' : 'ar',
    gender: null,                         // 'm' (له) | 'f' (لها) | null — grammar + default catalogue filter only
    audienceChoice: null,                 // S1 «البروفة لـ» (X-01): 'm' | 'f' | 'all' | null (not chosen yet: the CTA waits)
    typeChoice: null,                     // S1 «تدوّر على» (required): 'optical' | 'sun' | 'any' | null (not chosen yet: the CTA waits)
    userReports: {},                      // S2 answers → createMeasureSession: { wearingGlasses, coloredLenses }
    demo: !!params.demo, embed: !!params.embed, pid: params.pid || null, auto: !!params.auto,
    camera: { status: 'idle', error: null, width: 0, height: 0 },      // idle|starting|live|stopped|error
    model: { status: 'idle', progress: 0, parts: {}, delegate: null, error: null },   // idle|loading|ready|failed
    // type: 'optical' | 'sun' | 'any' («الاثنين»). Before the S1 answer it is 'any' with typeAsked false (the CTA waits for it)
    prefs: { type: 'any', audience: 'any', sex: null, vibes: [], refMarking: null, shapeOverride: null, cameFor: params.pid || null, showAll: false },
    metrics: null,                        // 'ooo.metrics/1' (engine/measure.js)
    analysis: null,                       // engine/index.js analyze(): { shape, recommendation, profile, face, sizeText }
    still: null,                          // { canvas, faceFrame } frozen portrait (memory only, never uploaded)
    selected: null,                       // { slot: 1|2|3|'pick', frameId, colorwayId }
    bag: { status: 'idle', items: [], error: null },                  // idle|adding|added|failed
    sound: false, lessMotion: false, lite: false,
    uploads: 0,                           // the REAL upload counter shown in chrome.uploaded (there are none)
    returning: false,
  };
}

// ── FSM ───────────────────────────────────────────────────────────────────────────────────────
/**
 * createFSM({ store, bus }) → { state, base, overlay, prev, history, can(to, payload), go(to, payload), back(), on(fn) }
 * Emits bus 'state:change' { from, to, base, overlay, payload } and 'state:reject' { from, to, reason }.
 */
export function createFSM({ store, bus, initial = 'boot', transitions = TRANSITIONS, guards = GUARDS } = {}) {
  let state = initial, base = isOverlay(initial) ? null : initial, overlay = null, prev = null;
  const history = [initial];
  const subs = new Set();
  const api = {
    get state() { return state; }, get base() { return base; }, get overlay() { return overlay; },
    get prev() { return prev; }, get history() { return history.slice(); },
    can(to, payload) {
      if (!STATES.includes(to)) return 'unknown-state';
      if (to === state && !isOverlay(to)) return 'same-state';
      const from = state;
      const allowed = GLOBAL_TARGETS.includes(to) || (transitions[from] || []).includes(to)
        || (to === 'paused' && CAMERA_STATES.includes(base))
        || (from === 'paused' && to === base)                         // resume
        || (isOverlay(from) && to === base)                           // close an overlay
        || (isOverlay(from) && (transitions[base] || []).includes(to)); // act from an overlay as if from its base
      if (!allowed) return `not-allowed:${from}->${to}`;
      const ov = OVERLAY[to];
      if (ov && ov.over && !ov.over.includes(base)) return `overlay-needs:${ov.over.join('|')}`;
      const g = guards[to];
      if (g) { const r = g(store ? store.get() : {}, payload, api); if (r !== true) return r; }
      return true;
    },
    go(to, payload = {}) {
      const ok = api.can(to, payload);
      if (ok !== true) { bus?.emit('state:reject', { from: state, to, reason: ok }); return false; }
      prev = state; state = to;
      if (isOverlay(to)) overlay = to; else { overlay = null; base = to; }
      history.push(to); if (history.length > 100) history.shift();
      const ev = { from: prev, to, base, overlay, payload };
      for (const fn of [...subs]) { try { fn(ev); } catch (e) { reportError(e, 'fsm'); } }
      bus?.emit('state:change', ev);
      return true;
    },
    /** Close the overlay (back to its base) or, from a base, go to the previous base if allowed. */
    back(payload = {}) {
      if (overlay) return api.go(base, { ...payload, back: true });
      for (let i = history.length - 2; i >= 0; i--) {
        const s = history[i];
        if (!isOverlay(s) && s !== state && api.can(s, payload) === true) return api.go(s, { ...payload, back: true });
      }
      return false;
    },
    on(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
  return api;
}
