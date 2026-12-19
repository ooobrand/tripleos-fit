/**
 * app/bridge.js — postMessage protocol v1 (02 §9.4) + the standalone deep-link fallback.
 *
 *   const bridge = createBridge({ embed, parentOrigin, storeUrl, handshake });
 *   bridge.ready()                         child → parent 'ready' (parent answers 'init')
 *   bridge.onInit(fn)                      fn({ productId, lang, currency, cartCount, pull })   pull: the loader moves its sheet
 *   await bridge.addToCart({ productId, options, frameId, colorwayId })  → { ok, error?, via: 'bridge'|'deeplink'|'none' }
 *   bridge.openProduct(productId) · bridge.openCart() · bridge.event(one of EVENTS) · bridge.close()
 *   bridge.drag(dy) · bridge.drop(close)   the room pulled down to close (app/ui/pull.js → embed/loader.js)
 *   await bridge.pageUrl()                 the store page's own URL (loader reply), for «Copy link» in in-app browsers
 *   bridge.storeUrl                        the validated store base for standalone deep links (or null)
 *
 * Privacy (02 §7.3): the parent page runs marketing pixels, so NOTHING about the face ever crosses this bridge.
 * Payloads are rebuilt from a whitelist here (never forwarded as-is): ids, cart options (short primitives) and the
 * five coarse funnel-step names (never a shape, a size or a score). Both directions check event.origin and send with an explicit targetOrigin.
 *
 * Security (docs/05 X-03):
 *  · validStoreUrl(v) is THE validator for every store URL the app may navigate to (?store=, ?po=, BRIDGE_CONFIG.storeUrl):
 *    https only (http only for a local dev host), and its origin must be listed in BRIDGE_CONFIG.storeOrigins. With an
 *    empty list (an unconfigured dev checkout) only a local store (localhost / 127.0.0.1 on another port) is accepted,
 *    and only while the app itself runs on a local host. Never a remote site without configuration.
 *  · resolveParentOrigin fails closed outside a local dev host when storeOrigins is empty.
 *  · handshake: true (the app's own bridge) sends nothing until the parent's loader said 'hello' (embed/loader.js), so a
 *    page that frames the app without the loader receives no message at all (real-device E04).
 * Pure module apart from the injected `win` (tests pass a fake window).
 */
export const NS = 'ooo-facefit';
export const V = 1;
// The funnel, in order (embed/loader.js maps them to Snap's CUSTOM_EVENT_1..5 by this position: keep the order).
// complete = a recommended frame opened from the results (S6), its name kept from the first embed.
export const EVENTS = Object.freeze(['facefit_open', 'facefit_scan', 'facefit_results', 'facefit_complete', 'facefit_add_to_cart']);

/** Deploy-time configuration: the store origins allowed to embed us, and the store URL for standalone deep links. */
export const BRIDGE_CONFIG = {
  storeOrigins: ['https://ooo.sa', 'https://www.ooo.sa'],   // Triple O's on Salla (www redirects to ooo.sa)
  storeUrl: 'https://ooo.sa',                                // standalone "add to cart" goes to /redirect/products/<id>
  privacyUrl: null,          // the store's published privacy policy (S2 shows its link only when set)
  rateLimitMs: 2000,         // 02 §9.4: addToCart ≤ 1 per 2 s
  timeoutMs: 10000,
};

const PRODUCT_ID = /^[A-Za-z0-9_-]{1,32}$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
/** localhost · 127.0.0.1 · [::1] · *.localhost */
export const isLocalHost = (h) => typeof h === 'string' && (LOCAL_HOSTS.has(h) || h.endsWith('.localhost'));
function pageHost(win) {
  try { return win?.location?.hostname ?? globalThis.location?.hostname ?? null; } catch { return null; }
}

function cleanOptions(o) {
  const out = {};
  if (!o || typeof o !== 'object') return out;
  for (const [k, v] of Object.entries(o).slice(0, 12)) {
    if (!/^[A-Za-z0-9_.-]{1,40}$/.test(k)) continue;
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'string' && v.length <= 80) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
  }
  return out;
}
function originOf(url) { try { return new URL(url).origin; } catch { return null; } }

/**
 * THE store-URL validator (X-03). Returns the URL's href, or null.
 * @param {string} v
 * @param {{ config?, host? }} [o]  host = the app page's hostname (defaults to location.hostname; null under Node)
 */
export function validStoreUrl(v, { config = BRIDGE_CONFIG, host = pageHost(null) } = {}) {
  if (v == null || v === '') return null;
  let u;
  try { u = new URL(String(v)); } catch { return null; }
  if (u.username || u.password) return null;
  const local = isLocalHost(u.hostname);
  if (!(u.protocol === 'https:' || (u.protocol === 'http:' && local))) return null;
  const listed = Array.isArray(config?.storeOrigins) ? config.storeOrigins : [];
  if (listed.includes(u.origin)) return u.href;
  if (local && isLocalHost(host)) return u.href;                         // dev: a local store, only while we run locally
  return null;
}

let warnedOpen = false;
/** Resolve the parent origin: ?po= (set by embed/loader.js) → location.ancestorOrigins → document.referrer. Fails closed. */
export function resolveParentOrigin(win, params = {}) {
  const allowed = BRIDGE_CONFIG.storeOrigins;
  if (!allowed.length && !isLocalHost(pageHost(win))) {
    if (!warnedOpen && typeof console !== 'undefined') { warnedOpen = true; console.error('[facefit] BRIDGE_CONFIG.storeOrigins is empty: the store bridge stays closed outside localhost (README → Deployment)'); }
    return null;
  }
  const cands = [];
  if (params.po) cands.push(originOf(params.po));
  try { if (win?.location?.ancestorOrigins?.length) cands.push(win.location.ancestorOrigins[0]); } catch { /* cross-origin */ }
  try { if (win?.document?.referrer) cands.push(originOf(win.document.referrer)); } catch { /* ignore */ }
  const devLocal = (o) => { try { return isLocalHost(pageHost(win)) && isLocalHost(new URL(o).hostname); } catch { return false; } };
  for (const o of cands) if (o && o !== 'null' && (!allowed.length || allowed.includes(o) || devLocal(o))) return o;
  return null;
}

export function createBridge({ embed = false, parentOrigin = null, storeUrl = BRIDGE_CONFIG.storeUrl, win = globalThis.window,
  now = () => Date.now(), config = BRIDGE_CONFIG, handshake = false } = {}) {
  const parent = embed && win && win.parent && win.parent !== win ? win.parent : null;
  const target = parent ? parentOrigin : null;
  const embedded = !!(parent && target);
  const pending = new Map();
  const initFns = new Set();
  let init = null, lastAdd = -Infinity, seq = 0, hello = !handshake, pageReq = null;
  const queue = [];
  const host = pageHost(win);
  // the standalone store base: the configured / passed store URL, else (the app opened outside its iframe, X-14) the
  // parent origin carried in ?po= — each through the one validator
  const base = validStoreUrl(storeUrl ?? config.storeUrl, { config, host })
    ?? (!embedded && parentOrigin ? validStoreUrl(parentOrigin, { config, host }) : null);

  const send = (msg) => { try { parent.postMessage(msg, target); return true; } catch { return false; } };
  /** Queued types may wait for the handshake; requests with a reply (addToCart…) are refused before it. */
  const post = (type, payload = {}, { queueable = false } = {}) => {
    if (!embedded) return false;
    const msg = { ns: NS, v: V, type, payload };
    if (hello) return send(msg);
    if (queueable) { queue.push(msg); return true; }
    return false;
  };

  const onMessage = (e) => {
    if (!embedded || e.origin !== target || e.source !== parent) return;
    const d = e.data;
    if (!d || d.ns !== NS || d.v !== V || typeof d.type !== 'string') return;
    const p = d.payload && typeof d.payload === 'object' ? d.payload : {};
    if (d.type === 'hello') {
      if (!hello) { hello = true; while (queue.length) send(queue.shift()); }
    } else if (d.type === 'init') {
      init = { productId: p.productId != null && PRODUCT_ID.test(String(p.productId)) ? String(p.productId) : null,
        lang: p.lang === 'en' ? 'en' : p.lang === 'ar' ? 'ar' : null, currency: typeof p.currency === 'string' ? p.currency.slice(0, 3) : 'SAR',
        cartCount: Number.isFinite(p.cartCount) ? p.cartCount : null, pull: p.pull === 1 };
      for (const fn of [...initFns]) { try { fn(init); } catch { /* ignore */ } }
    } else if (d.type === 'addToCartResult') {
      const r = pending.get(p.requestId);
      if (r) { pending.delete(p.requestId); clearTimeout(r.timer); r.resolve({ ok: !!p.ok, error: p.ok ? undefined : String(p.error || 'failed').slice(0, 200), via: 'bridge' }); }
    } else if (d.type === 'pageUrl' && pageReq) {
      // only the parent's OWN page (same origin as the verified parent) is ever used
      let url = null;
      try { const u = new URL(String(p.url || '')); if (u.origin === target && /^https?:$/.test(u.protocol)) url = u.href; } catch { url = null; }
      const r = pageReq; pageReq = null; clearTimeout(r.timer); r.resolve(url);
    }
  };
  if (embedded && win.addEventListener) win.addEventListener('message', onMessage);

  /** Standalone deep link (02 §9.4): the storefront loader preselects options from ?ooo=<frameId>.<colorwayId>. Never throws. */
  function deepLink(productId, frameId, colorwayId) {
    if (!base || !PRODUCT_ID.test(String(productId))) return null;
    try {
      const u = new URL(`/redirect/products/${encodeURIComponent(productId)}`, base);
      if (frameId) u.searchParams.set('ooo', `${frameId}${colorwayId ? `.${colorwayId}` : ''}`);
      return u.toString();
    } catch { return null; }
  }
  const go = (url) => { try { win.location.assign(url); return true; } catch { return false; } };

  return {
    get embedded() { return embedded; },
    get parentOrigin() { return target; },
    get init() { return init; },
    get connected() { return embedded && hello; },
    get storeUrl() { return base; },
    ready() { return post('ready', {}, { queueable: true }); },
    onInit(fn) { initFns.add(fn); if (init) { try { fn(init); } catch { /* ignore */ } } return () => initFns.delete(fn); },
    deepLink,
    /** Resolves { ok, error?, via }. Never rejects. Never carries face data. */
    addToCart({ productId, options = {}, frameId = null, colorwayId = null } = {}) {
      try {
        if (productId == null || !PRODUCT_ID.test(String(productId))) return Promise.resolve({ ok: false, error: 'no-product-mapping', via: 'none' });
        const t = now();
        if (t - lastAdd < config.rateLimitMs) return Promise.resolve({ ok: false, error: 'rate-limited', via: 'none' });
        lastAdd = t;
        if (!embedded) {
          const url = deepLink(productId, frameId, colorwayId);
          if (!url) return Promise.resolve({ ok: false, error: 'no-store', via: 'none' });
          if (!go(url)) return Promise.resolve({ ok: false, error: 'navigation-failed', via: 'deeplink' });
          return Promise.resolve({ ok: true, via: 'deeplink', url });
        }
        if (!hello) return Promise.resolve({ ok: false, error: 'not-connected', via: 'bridge' });
        const requestId = `r${t.toString(36)}${(++seq).toString(36)}`;
        return new Promise((resolve) => {
          const timer = setTimeout(() => { pending.delete(requestId); resolve({ ok: false, error: 'timeout', via: 'bridge' }); }, config.timeoutMs);
          pending.set(requestId, { resolve, timer });
          post('addToCart', { requestId, productId: String(productId), options: cleanOptions(options) });
        });
      } catch { return Promise.resolve({ ok: false, error: 'no-store', via: 'none' }); }
    },
    openProduct(productId) {
      if (productId == null || !PRODUCT_ID.test(String(productId))) return false;
      if (embedded) return post('openProduct', { productId: String(productId) });
      const url = deepLink(productId);
      return url ? go(url) : false;
    },
    /** Go to the store cart: embedded → the loader navigates the storefront to /cart; standalone → <store>/cart. */
    openCart() {
      if (embedded) return post('openCart', {});
      if (!base) return false;
      try { return go(new URL('/cart', base).toString()); } catch { return false; }
    },
    /** The store page URL (a link that can still buy, X-14). Resolves null when standalone, not connected or on timeout. */
    pageUrl({ timeoutMs = 1500 } = {}) {
      if (!embedded || !hello) return Promise.resolve(null);
      if (pageReq) return pageReq.promise;
      let resolve;
      const promise = new Promise((r) => { resolve = r; });
      const timer = setTimeout(() => { if (pageReq) { pageReq = null; resolve(null); } }, timeoutMs);
      pageReq = { resolve, timer, promise };
      post('pageUrl', {});
      return promise;
    },
    event(name) { return EVENTS.includes(name) ? post('event', { name }, { queueable: true }) : false; },
    close() { return post('close', {}); },
    /** The room pulled down like a phone's sheet (app/ui/pull.js): the store's loader moves its sheet, then closes it. */
    drag(dy) { return post('drag', { dy: Math.max(0, Math.round(+dy || 0)) }); },
    drop(close) { return post('drop', { close: !!close }); },
    destroy() { if (embedded && win.removeEventListener) win.removeEventListener('message', onMessage); for (const r of pending.values()) clearTimeout(r.timer); pending.clear(); initFns.clear(); queue.length = 0; },
  };
}
