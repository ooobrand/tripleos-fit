/**
 * vision/tracker.js — MediaPipe FaceLandmarker wrapper (02 §1) → FaceFrame (02 §8.3).
 *
 *   const tracker = await createTracker({ onProgress, onEvent, mode: 'VIDEO' });
 *   tracker.delegate            'GPU' | 'CPU'
 *   tracker.detectVideo(video, tMs) → FaceFrame | null          (sync; strictly increasing timestamps handled here)
 *   await tracker.detectImage(src)  → FaceFrame | null          (photo mode; ALWAYS await it — the synthetic one is sync)
 *   tracker.setLumaOk(bool)     lets the GPU health check know the scene is lit (02 §1.3)
 *   tracker.close()
 *
 * Landmarks are ALWAYS unmirrored (mirroring is CSS only). Browser-only module.
 */
import { MP_BUNDLE, MP_BUNDLE_SRI, MP_WASM, MODEL_SOURCES, MODEL_BYTES, WASM_RAW_BYTES, fetchWithProgress, prefetchWithProgress, preloadModule } from './net.js';

export const FACE_OPTIONS = Object.freeze({
  runningMode: 'VIDEO',                 // 'IMAGE' for photo mode
  numFaces: 1,                          // also required for MediaPipe's built-in smoothing
  minFaceDetectionConfidence: 0.5,      // permissive (hijab/niqab/beards); quality is gated by engine/quality.js
  minFacePresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
  outputFaceBlendshapes: true,
  outputFacialTransformationMatrixes: true,
});
const HEALTH_MS = 4000;                 // the GPU has returned NO face for 4 s while the scene is lit → probe the CPU on that frame

/** MediaPipe result → FaceFrame (pure; exported for tests and the photo path). */
export function toFaceFrame(result, t, source, width, height) {
  const lms = result && result.faceLandmarks && result.faceLandmarks[0];
  if (!lms || lms.length < 468) return null;
  const n = Math.min(lms.length, 478);
  const landmarks = new Float32Array(478 * 3);
  for (let i = 0; i < n; i++) { const p = lms[i]; landmarks[3 * i] = p.x; landmarks[3 * i + 1] = p.y; landmarks[3 * i + 2] = p.z; }
  if (n < 478) landmarks.fill(NaN, n * 3);
  const m = result.facialTransformationMatrixes && result.facialTransformationMatrixes[0];
  const cats = result.faceBlendshapes && result.faceBlendshapes[0] && result.faceBlendshapes[0].categories;
  let blendshapes = null;
  if (cats) { blendshapes = {}; for (const c of cats) blendshapes[c.categoryName] = c.score; }
  return { t, source, image: { width, height }, landmarks, matrix: m && m.data ? Float32Array.from(m.data) : null, blendshapes,
    faces: result.faceLandmarks.length };
}

function dims(src) {
  return { width: src.videoWidth || src.naturalWidth || src.displayWidth || src.width || 0,
    height: src.videoHeight || src.naturalHeight || src.displayHeight || src.height || 0 };
}

function warmUp(lm, mode, ts) {
  try {
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(256, 256) : Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
    const ctx = c.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 256, 256);
    if (mode === 'VIDEO') lm.detectForVideo(c, ts); else lm.detect(c);
  } catch { /* warm-up is best-effort */ }
}

/**
 * @param {{ onProgress?: (e:{part:string,p:number,total:number})=>void, onEvent?: (name:string)=>void,
 *           mode?: 'VIDEO'|'IMAGE', delegates?: string[], attempt?: number }} opts
 *   attempt > 0 (a retry after a failed load, docs/05 X-05): the bundle, the wasm loader and the wasm binary are requested
 *   under a cache-busting query (?retry=n) so neither the module map nor a cached failure can replay the old error.
 *   The bundle stays verified: it is fetched through <link rel=modulepreload integrity=…> first (net.preloadModule), then
 *   imported from the module map. No blob: import (the CSP forbids script-src blob:).
 */
/**
 * MediaPipe's WASM prints TFLite's informational line «INFO: Created TensorFlow Lite XNNPACK delegate for CPU.» through
 * stderr, which the Emscripten runtime maps to console.error. It is not an error; reclassify exactly that kind of line
 * (a string starting with "INFO: ") as console.info so real errors stay visible and the console stays clean. Idempotent.
 */
function quietMediaPipeInfo() {
  if (typeof console === 'undefined' || console.error.__oooQuiet) return;
  const orig = console.error.bind(console);
  const wrapped = (...args) => { if (typeof args[0] === 'string' && args[0].startsWith('INFO: ')) { console.info(...args); return; } orig(...args); };
  wrapped.__oooQuiet = true;
  console.error = wrapped;
}

const bust = (url, attempt) => (attempt > 0 ? `${url}${url.includes('?') ? '&' : '?'}retry=${attempt}` : url);

export async function createTracker({ onProgress = () => {}, onEvent = () => {}, mode = 'VIDEO', delegates = ['GPU', 'CPU'], attempt = 0 } = {}) {
  quietMediaPipeInfo();
  const parts = { bundle: 0, wasm: 0, model: 0 };
  const W = { bundle: 0.02, wasm: 0.44, model: 0.54 };
  const report = (part, p) => {
    parts[part] = Math.max(parts[part], Math.min(1, p));
    const total = Object.keys(W).reduce((s, k) => s + W[k] * parts[k], 0);
    try { onProgress({ part, p: parts[part], total }); } catch { /* ignore */ }
  };
  let mod;
  const bundleUrl = bust(MP_BUNDLE, attempt);
  try { await preloadModule(bundleUrl, MP_BUNDLE_SRI); mod = await import(/* @vite-ignore */ bundleUrl); }
  catch (e) { throw Object.assign(new Error('bundle-load-failed'), { cause: e, code: 'load-failed', part: 'bundle' }); }
  report('bundle', 1);
  const { FaceLandmarker, FilesetResolver } = mod;
  let fileset;
  try {
    const fs0 = await FilesetResolver.forVisionTasks(MP_WASM);
    fileset = { ...fs0, wasmLoaderPath: bust(String(fs0.wasmLoaderPath), attempt), wasmBinaryPath: bust(String(fs0.wasmBinaryPath), attempt) };
  } catch (e) { throw Object.assign(new Error('wasm-resolve-failed'), { cause: e, code: 'load-failed', part: 'wasm' }); }
  const [, modelBuf] = await Promise.all([
    // progress only: counted and dropped; MediaPipe then loads the wasm from the HTTP cache (X-15)
    prefetchWithProgress(fileset.wasmBinaryPath, (p) => report('wasm', p), { expectedBytes: WASM_RAW_BYTES }).catch(() => null),
    // self-hosted mirror first when deployed (net.js MODEL_MIRRORED), then Google's copy
    MODEL_SOURCES.slice(1).reduce((pr, url) => pr.catch(() => fetchWithProgress(url, (p) => report('model', p), { expectedBytes: MODEL_BYTES })),
      fetchWithProgress(MODEL_SOURCES[0], (p) => report('model', p), { expectedBytes: MODEL_BYTES })),
  ]).catch((e) => { throw Object.assign(new Error('model-load-failed'), { cause: e, code: 'load-failed', part: 'model' }); });

  async function build(delegate) {
    const lm = await FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: new Uint8Array(modelBuf.slice(0)), delegate },
      ...FACE_OPTIONS, runningMode: mode,
    });
    return lm;
  }
  let lm = null, delegate = null, lastErr;
  for (const d of delegates) {
    try { lm = await build(d); delegate = d; break; } catch (e) { lastErr = e; }
  }
  if (!lm) throw Object.assign(new Error('landmarker-init-failed'), { cause: lastErr, code: 'unsupported', part: 'wasm' });

  // GPU health (02 §1.3 as amended by docs/05 X-05): the GPU is dropped for the CPU ONLY when it has produced no face
  // since it was built AND one CPU detect on the very same frame finds a face. A GPU that has tracked a face once is
  // never abandoned because the user looked away. One GPU rebuild is allowed after a lost context (detect throws).
  let lastTs = 0, curMode = mode, lumaOk = false, firstAt = null, rebuilding = false;
  let gpuFace = false, probe = null, gpuRetried = false, errs = 0;
  const nextTs = (tMs) => { const ts = Math.max(lastTs + 1, Math.round(Number.isFinite(tMs) ? tMs : performance.now())); lastTs = ts; return ts; };
  warmUp(lm, mode, nextTs());

  async function prepareProbe() {
    if (probe || rebuilding || delegate !== 'GPU' || !delegates.includes('CPU')) return;
    rebuilding = true;
    try { probe = await build('CPU'); warmUp(probe, curMode, nextTs()); } catch { probe = null; } finally { rebuilding = false; }
  }
  function adopt(next, d, why) {
    const old = lm; lm = next; delegate = d;
    try { if (old && old !== next) old.close(); } catch { /* ignore */ }
    onEvent(why);
  }
  async function rebuildGpu() {
    if (rebuilding || gpuRetried) return false;
    rebuilding = true; gpuRetried = true;
    try { const g = await build('GPU'); adopt(g, 'GPU', 'gpu-rebuilt'); warmUp(lm, curMode, nextTs()); return true; }
    catch { return false; } finally { rebuilding = false; }
  }
  async function contextLost() {
    if (await rebuildGpu()) return;
    await prepareProbe();
    if (probe) { adopt(probe, 'CPU', 'delegate-fallback'); probe = null; }
  }

  return {
    get delegate() { return delegate; },
    get mode() { return curMode; },
    kind: 'mediapipe',
    setLumaOk(v) { lumaOk = !!v; },
    detectVideo(video, tMs) {
      if (!video || rebuilding || (video.readyState !== undefined && video.readyState < 2)) return null;
      const { width, height } = dims(video);
      if (!width || !height) return null;
      if (curMode !== 'VIDEO') return null;
      const ts = nextTs(tMs);
      let r;
      try { r = lm.detectForVideo(video, ts); errs = 0; }
      catch {
        if (delegate === 'GPU' && ++errs === 3) contextLost();   // a lost WebGL context throws on every call
        return null;
      }
      const frame = toFaceFrame(r, ts, 'camera', width, height);
      if (firstAt === null) firstAt = ts;
      if (frame) { if (delegate === 'GPU') gpuFace = true; return frame; }
      if (delegate === 'GPU' && !gpuFace && lumaOk && ts - firstAt > HEALTH_MS) {
        if (!probe) { prepareProbe(); return null; }
        // the same frame through the CPU: switch only if it really sees the face the GPU missed
        let pr = null; const ts2 = nextTs(ts + 1);
        try { pr = toFaceFrame(probe.detectForVideo(video, ts2), ts2, 'camera', width, height); } catch { pr = null; }
        if (pr) { adopt(probe, 'CPU', 'delegate-fallback'); probe = null; return pr; }
        // the scene simply has no face: keep the GPU and check again later
        try { probe.close(); } catch { /* ignore */ }
        probe = null; firstAt = ts;
      }
      return null;
    },
    async detectImage(src) {
      const { width, height } = dims(src);
      if (!width || !height) return null;
      try {
        if (curMode !== 'IMAGE') { await lm.setOptions({ runningMode: 'IMAGE' }); curMode = 'IMAGE'; }
        const r = lm.detect(src);
        return toFaceFrame(r, performance.now(), 'photo', width, height);
      } catch { return null; }
      finally { if (mode === 'VIDEO' && curMode !== 'VIDEO') { try { await lm.setOptions({ runningMode: 'VIDEO' }); curMode = 'VIDEO'; } catch { /* ignore */ } } }
    },
    close() { try { lm.close(); } catch { /* ignore */ } try { probe?.close(); } catch { /* ignore */ } probe = null; },
  };
}
