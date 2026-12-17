/**
 * vision/camera.js — getUserMedia lifecycle, error mapping and in-app browser detection (02 §6).
 *
 *   const cam = createCamera();                 // or createCamera({ synthetic: true }) in demo mode
 *   await cam.start(videoEl)  → { width, height, synthetic }     throws CameraError { code }
 *   cam.stop() · cam.live · cam.onEnded(fn) → off · cam.stream · cam.isMobile
 *   start() is single-flight (docs/05 X-05): a second call while one is pending returns the SAME promise; a stream that
 *   arrives after stop() (code 'cancelled'), or while another stream exists, has its tracks stopped at once.
 *   mapCameraError(err) → 'denied' | 'no-camera' | 'busy' | 'unsupported' | 'insecure' | 'play-blocked'
 *   detectInApp(ua) → { inApp, app, platform, menuCorner, browser }
 *   await permissionState() → 'granted' | 'denied' | 'prompt' | 'unknown'
 *
 * Rules: start() only from a user gesture (the caller's tap); the <video> stays rendered (opacity, never display:none);
 * tracks stop the moment the caller says so (the camera indicator turns off, 02 §7.4).
 */
export const CONSTRAINTS_LADDER = Object.freeze([
  { audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } } },
  { audio: false, video: { facingMode: 'user' } },
  { audio: false, video: true },
]);

export class CameraError extends Error {
  constructor(code, cause) { super(`camera:${code}`); this.name = 'CameraError'; this.code = code; this.cause = cause; }
}

/** DOMException name → UX code (02 §6.2). */
export function mapCameraError(e) {
  if (e instanceof CameraError) return e.code;
  const n = e && (e.name || e.code);
  switch (n) {
    case 'NotAllowedError': case 'PermissionDeniedError': case 'SecurityError': return 'denied';
    case 'NotFoundError': case 'DevicesNotFoundError': case 'OverconstrainedError': case 'ConstraintNotSatisfiedError': return 'no-camera';
    case 'NotReadableError': case 'TrackStartError': case 'AbortError': return 'busy';
    case 'TypeError': return 'unsupported';
    default: return 'unsupported';
  }
}

/** In-app webview detection (02 §6.3) — used only AFTER getUserMedia failed; never to UA-block. */
export function detectInApp(ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '')) {
  const platform = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)
    ? 'ios' : /Android/i.test(ua) ? 'android' : 'desktop';
  let app = null;
  if (/Instagram/i.test(ua)) app = 'instagram';
  else if (/FBAN|FBAV|FB_IAB|FBIOS/i.test(ua)) app = 'facebook';
  else if (/TikTok|musical_ly|Bytedance/i.test(ua)) app = 'tiktok';
  else if (/Snapchat/i.test(ua)) app = 'snapchat';
  else if (/\bLine\//.test(ua)) app = 'line';
  else if (/MicroMessenger/i.test(ua)) app = 'wechat';
  else if (/\bGSA\//.test(ua)) app = 'google';
  else if (/; wv\)/.test(ua)) app = 'webview';
  // generic iOS WKWebView: an iPhone UA without "Safari/" that is not Chrome / Firefox / Edge for iOS
  else if (/iPhone|iPod/.test(ua) && !/Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua)) app = 'webview';
  // Where the app's ⋯ menu sits (03 F1 config): TikTok / Instagram top-end, Snapchat top-start.
  const MENU = { tiktok: 'top-end', instagram: 'top-end', facebook: 'top-end', snapchat: 'top-start', line: 'top-end', wechat: 'top-end', google: 'top-end', webview: 'top-end' };
  return { inApp: !!app, app, platform, menuCorner: app ? MENU[app] : null, browser: platform === 'android' ? 'android' : 'ios' };
}

/** Android "open in Chrome" intent (user-initiated only, 02 §6.3). */
export function androidIntentUrl(url) {
  try { const u = new URL(url); return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(':', '')};package=com.android.chrome;end`; }
  catch { return null; }
}

export async function permissionState() {
  try {
    if (!navigator.permissions || !navigator.permissions.query) return 'unknown';
    const s = await navigator.permissions.query({ name: 'camera' });
    return s.state || 'unknown';
  } catch { return 'unknown'; }
}

export function cameraSupported() {
  return typeof navigator !== 'undefined' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}

/** A phone or tablet (not a laptop / desktop webcam): the FOV prior differs (docs/05 X-02, RT-15). */
export function isMobileDevice(nav = (typeof navigator !== 'undefined' ? navigator : null)) {
  if (!nav) return false;
  if (nav.userAgentData && nav.userAgentData.mobile === true) return true;
  const ua = nav.userAgent || '';
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
}

export function createCamera({ synthetic = false, synthSize = { width: 720, height: 1280 } } = {}) {
  let stream = null, video = null, live = false, starting = null, gen = 0;
  const ended = new Set();
  const fireEnded = (why) => { live = false; for (const fn of [...ended]) { try { fn(why); } catch { /* ignore */ } } };
  const kill = (s) => { if (s) for (const tr of s.getTracks()) { try { tr.stop(); } catch { /* ignore */ } } };

  function start(videoEl) {
    if (synthetic) { live = true; return Promise.resolve({ width: synthSize.width, height: synthSize.height, synthetic: true }); }
    if (live && stream) return Promise.resolve({ width: video.videoWidth, height: video.videoHeight, synthetic: false });
    if (starting) return starting;                 // single flight: a double tap never opens a second stream
    const my = ++gen;
    const p = (async () => {
      if (typeof window !== 'undefined' && window.isSecureContext === false) throw new CameraError('insecure');
      if (!cameraSupported()) throw new CameraError('unsupported');
      let lastErr = null, got = null;
      for (const c of CONSTRAINTS_LADDER) {
        try { got = await navigator.mediaDevices.getUserMedia(c); break; }
        catch (e) {            // only "no camera / overconstrained" walks down the ladder; denied / busy stop at once
          lastErr = e;
          const code = mapCameraError(e);
          if (code !== 'no-camera') throw new CameraError(code, e);
        }
      }
      if (!got) throw new CameraError(mapCameraError(lastErr), lastErr);
      if (my !== gen) { kill(got); throw new CameraError('cancelled'); }   // stop() was called while the OS was starting it
      if (stream && stream !== got) kill(stream);                           // never two live streams
      stream = got;
      video = videoEl;
      for (const tr of got.getVideoTracks()) tr.addEventListener('ended', () => { if (stream === got) fireEnded('track-ended'); }, { once: true });
      if (video) {
        video.muted = true; video.playsInline = true; video.setAttribute('playsinline', ''); video.autoplay = true;
        video.srcObject = got;
        await new Promise((res) => { if (video.readyState >= 1) res(); else video.addEventListener('loadedmetadata', res, { once: true }); });
        if (my !== gen) { if (stream === got) stopTracks(); else kill(got); throw new CameraError('cancelled'); }
        try { await video.play(); } catch (e) { stopTracks(); throw new CameraError('play-blocked', e); }
      }
      if (my !== gen) { if (stream === got) stopTracks(); else kill(got); throw new CameraError('cancelled'); }
      live = true;
      return { width: video ? video.videoWidth : 0, height: video ? video.videoHeight : 0, synthetic: false };
    })();
    starting = p;
    p.then(() => { if (starting === p) starting = null; }, () => { if (starting === p) starting = null; });
    return p;
  }
  function stopTracks() {
    kill(stream);
    stream = null;
    if (video) { try { video.pause(); } catch { /* ignore */ } video.srcObject = null; }
  }
  function stop() { const was = live; gen++; starting = null; stopTracks(); live = false; if (was) fireEnded('stopped'); }

  return {
    start, stop,
    get live() { return live; },
    get starting() { return !!starting; },
    get stream() { return stream; },
    get synthetic() { return synthetic; },
    get isMobile() { return isMobileDevice(); },
    get size() { return synthetic ? { ...synthSize } : { width: video?.videoWidth || 0, height: video?.videoHeight || 0 }; },
    onEnded(fn) { ended.add(fn); return () => ended.delete(fn); },
  };
}
