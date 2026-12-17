/**
 * vision/net.js — pinned asset URLs (02 §1.1) and fetchWithProgress (streamed bytes → real progress, 02 §10.2).
 * The app's network use is downloads only: these assets and the fonts. It uploads nothing (02 §7).
 *
 * MediaPipe is pinned to 0.10.35 (docs/05 X-04): tasks-vision 1.0.x ships a usage logger that POSTs to
 * odml.pa.googleapis.com every 60 s and on close; 0.10.35 has none (checked 2026-09-28: vision_bundle.mjs and
 * wasm/vision_wasm_internal.js name no odml / googleapis endpoint). The SRI was recomputed from the CDN
 * (curl … | openssl dgst -sha384 -binary | openssl base64 -A) and equals the verifier's value. The CSP in _headers
 * (connect-src without odml.pa.googleapis.com) stays as defence in depth.
 */
export const MP_VERSION = '0.10.35';
export const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
export const MP_BUNDLE = `${MP_BASE}/vision_bundle.mjs`;
export const MP_BUNDLE_SRI = 'sha384-Ll1OFMb+0geb9fpvYvxFbnpB/UjqBeQ2iVta6EtAGmIW2s0Oed/AhFDe+32PXnKs';
/** wasm/vision_wasm_internal.wasm @0.10.35 as served (11,153,617 B, measured 2026-09-28): the progress denominator. */
export const WASM_RAW_BYTES = 11153617;
export const MP_WASM = `${MP_BASE}/wasm`;
/** Self-hosted mirror (immutable cache); resolved against the app root so versioned paths keep working. */
export const MODEL_URL = new URL('../models/face_landmarker/float16/1/face_landmarker.task', import.meta.url).href;
export const MODEL_FALLBACK = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
export const MODEL_BYTES = 3758596;
/**
 * Deploy switch: set true once face_landmarker.task is mirrored under models/ (README → Deployment). While false the app
 * fetches Google's copy directly, so a dev checkout never logs a 404 for the missing mirror.
 */
export const MODEL_MIRRORED = false;
/** Model URLs in the order they are tried. */
export const MODEL_SOURCES = Object.freeze(MODEL_MIRRORED ? [MODEL_URL, MODEL_FALLBACK] : [MODEL_FALLBACK]);

/**
 * GET a URL as an ArrayBuffer, reporting progress 0…1 from the streamed body.
 * Falls back to Content-Length-less streams using `expectedBytes`. Rejects on HTTP errors.
 * @param {string} url
 * @param {(p:number)=>void} [onProgress]
 * @param {{ expectedBytes?: number, signal?: AbortSignal }} [opts]
 */
export async function fetchWithProgress(url, onProgress = () => {}, { expectedBytes = 0, signal } = {}) {
  const res = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'force-cache', signal });
  if (!res.ok) throw Object.assign(new Error(`http-${res.status}`), { url, status: res.status });
  const total = Number(res.headers.get('content-length')) || expectedBytes || 0;
  if (!res.body || !res.body.getReader) { const buf = await res.arrayBuffer(); onProgress(1); return buf; }
  const reader = res.body.getReader();
  const chunks = []; let got = 0, lastP = -1;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.byteLength;
    if (total) { const p = Math.min(0.999, got / total); if (p - lastP >= 0.01) { lastP = p; onProgress(p); } }
  }
  const out = new Uint8Array(got); let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.byteLength; }
  onProgress(1);
  return out.buffer;
}

/**
 * Stream a URL only to REPORT its download progress: chunks are counted and dropped, never assembled, so the 11 MB
 * wasm is never held a second time in JS memory (docs/05 X-15). The HTTP cache keeps the body for MediaPipe's own load.
 */
export async function prefetchWithProgress(url, onProgress = () => {}, { expectedBytes = 0, signal } = {}) {
  const res = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'force-cache', signal });
  if (!res.ok) throw Object.assign(new Error(`http-${res.status}`), { url, status: res.status });
  const total = Number(res.headers.get('content-length')) || expectedBytes || 0;
  if (!res.body || !res.body.getReader) { onProgress(1); return; }
  const reader = res.body.getReader();
  let got = 0, lastP = -1;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.byteLength;
    if (total) { const p = Math.min(0.999, got / total); if (p - lastP >= 0.01) { lastP = p; onProgress(p); } }
  }
  onProgress(1);
}

/** Add a <link rel=modulepreload> for the MediaPipe bundle (with SRI), once per URL. Resolves when it loaded. */
export function preloadModule(href, integrity = MP_BUNDLE_SRI) {
  if (typeof document === 'undefined') return Promise.resolve();
  let l = [...document.head.querySelectorAll('link[rel="modulepreload"]')].find((x) => x.href === href);
  if (l && l.dataset.state === 'ok') return Promise.resolve();
  if (l && l.dataset.state === 'failed') { l.remove(); l = null; }
  if (!l) {
    l = document.createElement('link'); l.rel = 'modulepreload'; l.href = href; l.integrity = integrity; l.crossOrigin = 'anonymous';
    l.addEventListener('load', () => { l.dataset.state = 'ok'; }, { once: true });
    l.addEventListener('error', () => { l.dataset.state = 'failed'; }, { once: true });
    document.head.append(l);
  }
  return new Promise((res, rej) => {
    if (l.dataset.state === 'ok') { res(); return; }
    l.addEventListener('load', () => res(), { once: true });
    l.addEventListener('error', () => rej(Object.assign(new Error('bundle-preload-failed'), { code: 'load-failed' })), { once: true });
  });
}

/** Add a <link rel=preconnect> once (idempotent, browser only). */
export function preconnect(href) {
  if (typeof document === 'undefined') return;
  if (document.head.querySelector(`link[rel="preconnect"][href="${href}"]`)) return;
  const l = document.createElement('link'); l.rel = 'preconnect'; l.href = href; l.crossOrigin = 'anonymous';
  document.head.append(l);
}
