/**
 * app/stage.js — the ONE live stage shared by the camera screens (S3–S7, S9): <video>, stage canvas (demo face /
 * still portrait), overlay canvas (try-on), DOM instrument layer, and a single frame loop that runs the tracker,
 * samples pixels and hands every FaceFrame (+ pose) to subscribers. Screens never call getUserMedia or the tracker
 * directly for the live path (docs/04 §4).
 *
 *   await stage.startCamera()        (from a user tap)  → { width, height }; throws CameraError { code }
 *   stage.stopCamera(reason)         tracks stop at once (indicator off, 02 §7.4)
 *   stage.run() / stage.pause()      the frame loop (rVFC on real video, rAF in demo)
 *   const off = stage.onFrame(({ frame, pose, t, noFaceMs }) => …)   frame is null when no face
 *   stage.map(nx, ny) → [x, y]       normalised landmark → view px, MIRRORED like the video (for DOM instruments)
 *   stage.freeze() → { canvas, frame }   a copy of the current picture, memory only (never uploaded)
 *   stage.setMode('live'|'still'|'off') · stage.showStill(canvas) · stage.size
 */
import { videoToView } from '../render/project.js';

export function createStage({ regions, camera, tracker, engine, pixels = null, demoFace = null, bus, store, demo = false, idleMs = 90000 }) {
  const { stage: el, video, stageCanvas: canvas, overlayCanvas: overlay, stageLayer: layer } = regions;
  const subs = new Set();
  let running = false, loopId = 0, rvfc = false, lastFrame = null, lastPose = null, lastFaceAt = 0, startedAt = 0;
  let viewW = el.clientWidth || innerWidth, viewH = el.clientHeight || innerHeight, videoW = 720, videoH = 1280;
  let demoLayer = null, mapFn = null, mode = 'off', lastInput = performance.now(), idleTimer = 0, stillSrc = null;
  function drawStill(src) {
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(viewW * dpr); canvas.height = Math.round(viewH * dpr);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const sc = Math.max(canvas.width / src.width, canvas.height / src.height);
    const w = src.width * sc, h = src.height * sc;
    ctx.drawImage(src, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  }

  // «غبّشه لاهنت»: on screen the picture is a tiny copy of the frame (24 px wide) scaled up twice, which is soft by
  // itself — no CSS filter, which drops frames on mid-range phones. It sits over the video (the video keeps playing and
  // the tracker keeps reading the sharp frames, so the measurements are the same). Drawn once per frame in tick().
  let blurTiny = null, blurCv = null;
  function drawBlur() {
    if (!blurCv) return;
    const src = !demo && camera.live && video.videoWidth ? video : canvas;
    const sw = src.videoWidth || src.width, sh = src.videoHeight || src.height;
    if (!sw || !sh) return;
    const tw = 24, th = Math.max(1, Math.round((tw * sh) / sw)), mw = 96, mh = Math.max(1, Math.round((mw * sh) / sw));
    if (blurTiny.width !== tw || blurTiny.height !== th) { blurTiny.width = tw; blurTiny.height = th; }
    if (blurCv.width !== mw || blurCv.height !== mh) { blurCv.width = mw; blurCv.height = mh; }
    try {
      blurTiny.getContext('2d').drawImage(src, 0, 0, tw, th);
      const g = blurCv.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.drawImage(blurTiny, 0, 0, mw, mh);
    } catch { /* a source not ready yet */ }
  }
  function setBlur(on) {
    el.classList.toggle('is-blurred', !!on);
    if (on && !blurCv) {
      blurTiny = document.createElement('canvas');
      blurCv = document.createElement('canvas'); blurCv.className = 'stage__blur'; blurCv.setAttribute('aria-hidden', 'true');
      canvas.after(blurCv);
      drawBlur();
    } else if (!on && blurCv) { blurCv.remove(); blurCv = blurTiny = null; }
  }

  let fit = 'cover';
  const fitFor = () => (demo && viewW > viewH * 0.8 && videoH > videoW ? 'contain' : 'cover');
  const resize = () => {
    viewW = el.clientWidth || innerWidth; viewH = el.clientHeight || innerHeight;
    fit = fitFor();
    mapFn = videoToView(fit, videoW, videoH, viewW, viewH);
    if (demoLayer) { demoLayer.setFit?.(fit); demoLayer.resize(viewW, viewH); }
    if (mode === 'still' && stillSrc) drawStill(stillSrc);          // a resize (split salon) clears the canvas: redraw
    bus.emit('stage:resize', { viewW, viewH, videoW, videoH });
  };
  addEventListener('resize', resize);
  // the desktop «split salon» (docs/05 X-08) resizes the stage without a window resize: follow the element itself
  if (typeof ResizeObserver !== 'undefined') {
    let lastW = 0, lastH = 0;
    new ResizeObserver(() => { const w = el.clientWidth, hh = el.clientHeight; if (w && hh && (w !== lastW || hh !== lastH)) { lastW = w; lastH = hh; resize(); } }).observe(el);
  }
  resize();

  async function ensureDemoLayer() {
    if (!demo || demoLayer) return demoLayer;
    const f = await demoFace();
    demoLayer = f.createDemoFaceLayer(canvas, { dpr: Math.min(devicePixelRatio || 1, 2), fit });
    demoLayer.resize(viewW, viewH);
    return demoLayer;
  }

  function setMode(m) {
    mode = m; el.dataset.mode = m;
    if (m !== 'still') stillSrc = null;
    el.dataset.source = m === 'live' && !demo ? 'camera' : 'canvas';
  }
  setMode('off');

  /** Single flight (docs/05 X-05): a second call while a start is pending returns the SAME promise. */
  let inflight = null;
  function startCamera() {
    if (inflight) return inflight;
    const p = (async () => {
      store.set({ camera: { ...store.get('camera'), status: 'starting', error: null } });
      try {
        const r = await camera.start(video);
        if (r.width && r.height) { videoW = r.width; videoH = r.height; }
        resize();
        await ensureDemoLayer();
        store.set({ camera: { status: 'live', error: null, width: videoW, height: videoH } });
        setMode('live');
        bus.emit('camera:live', { width: videoW, height: videoH, synthetic: !!r.synthetic });
        armIdle();
        return { width: videoW, height: videoH };
      } catch (e) {
        const code = e && e.code ? e.code : 'unsupported';
        if (code === 'cancelled') store.set({ camera: { ...store.get('camera'), status: 'stopped', error: null } });   // stopped while starting
        else { store.set({ camera: { status: 'error', error: code, width: 0, height: 0 } }); bus.emit('camera:error', { code }); }
        throw e;
      }
    })();
    inflight = p;
    p.then(() => { if (inflight === p) inflight = null; }, () => { if (inflight === p) inflight = null; });
    return p;
  }
  function stopCamera(reason = 'stopped') {
    const was = camera.live;
    camera.stop();
    pause();
    clearTimeout(idleTimer);
    if (store.get('camera').status !== 'idle') store.set({ camera: { ...store.get('camera'), status: 'stopped' } });
    if (was) bus.emit('camera:stopped', { reason });
  }
  camera.onEnded?.((why) => { if (why === 'track-ended') { pause(); store.set({ camera: { ...store.get('camera'), status: 'stopped' } }); bus.emit('camera:stopped', { reason: 'ended' }); } });

  function tick(now) {
    if (!running) return;
    const tr = tracker.current;
    let frame = null, pose = null;
    if (tr && (demo || camera.live)) {
      frame = tr.detectVideo(demo ? null : video, now);
      if (frame && !demo && pixels) {
        frame.pixels = pixels.sample(video, frame) || undefined;
        const L = frame.pixels && frame.pixels.frameLuma;
        tr.setLumaOk?.(L != null && L > 40 && L < 225);
      } else if (!frame && !demo && pixels) {
        const px = pixels.sample(video, null); const L = px && px.frameLuma; tr.setLumaOk?.(L != null && L > 40 && L < 225);
      }
      if (frame) { pose = engine.geometry.poseForFrame(frame); lastFaceAt = now; }
    }
    if (demo && demoLayer && mode === 'live') demoLayer.draw(frame);
    if (blurCv) drawBlur();
    lastFrame = frame; lastPose = pose;
    const ev = { frame, pose, t: now, noFaceMs: frame ? 0 : now - (lastFaceAt || startedAt), videoW, videoH, viewW, viewH };
    for (const fn of [...subs]) { try { fn(ev); } catch (e) { console.error('[facefit] frame subscriber failed', e); } }
    schedule();
  }
  // rVFC on real video; otherwise rAF with a 100 ms watchdog timer, so the loop keeps running where rAF is throttled
  // (hidden preview panes, some headless runners) — whichever fires first wins.
  let watchdog = 0;
  function schedule() {
    if (!running) return;
    if (!demo && video.requestVideoFrameCallback && camera.live) { rvfc = true; loopId = video.requestVideoFrameCallback((n) => tick(n)); return; }
    rvfc = false;
    let fired = false;
    const once = () => { if (fired) return; fired = true; cancelAnimationFrame(loopId); clearTimeout(watchdog); tick(performance.now()); };
    loopId = requestAnimationFrame(once);
    watchdog = setTimeout(once, 100);
  }
  function run() { if (running) return; running = true; startedAt = performance.now(); lastFaceAt = 0; schedule(); }
  function pause() {
    running = false;
    clearTimeout(watchdog);
    if (rvfc && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(loopId); else cancelAnimationFrame(loopId);
  }

  // ── lifecycle (03 §7.0): hidden tab → stop; 90 s idle → stop ──────────────────────────────────
  function armIdle() {
    clearTimeout(idleTimer);
    if (!camera.live) return;
    idleTimer = setTimeout(() => { if (camera.live) { stopCamera('idle'); bus.emit('stage:interrupted', { reason: 'idle' }); } }, idleMs);
  }
  const onInput = () => { lastInput = performance.now(); if (camera.live) armIdle(); };
  addEventListener('pointerdown', onInput, { passive: true }); addEventListener('keydown', onInput);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && camera.live) { stopCamera('away'); bus.emit('stage:interrupted', { reason: 'away' }); }
  });

  const api = {
    el, video, canvas, overlay, layer,
    get live() { return camera.live; },
    get running() { return running; },
    get mode() { return mode; },
    get size() { return { viewW, viewH, videoW, videoH }; },
    get fit() { return fit; },
    get lastFrame() { return lastFrame; }, get lastPose() { return lastPose; },
    get idleFor() { return performance.now() - lastInput; },
    startCamera, stopCamera, run, pause, setMode, resize,
    /** Blur the picture on screen only (the customer's choice before the camera): the tracker still reads the sharp
     *  video, so the measurements are the same. Instruments on the overlay stay sharp so the guides still read. */
    setBlur,
    get blurred() { return el.classList.contains('is-blurred'); },
    onFrame(fn) { subs.add(fn); return () => subs.delete(fn); },
    /** normalised landmark (unmirrored) → view px as SEEN (mirrored like the video). */
    map(nx, ny) { const [x, y] = mapFn(nx * videoW, ny * videoH); return [viewW - x, y]; },
    mapper() { const f = mapFn; return (nx, ny) => { const [x, y] = f(nx * videoW, ny * videoH); return [viewW - x, y]; }; },
    /** A copy of the current picture (the unmirrored video frame or demo render) — memory only. */
    freeze() {
      const c = document.createElement('canvas');
      if (!demo && camera.live && video.videoWidth) { c.width = video.videoWidth; c.height = video.videoHeight; c.getContext('2d').drawImage(video, 0, 0); }
      else { c.width = canvas.width; c.height = canvas.height; c.getContext('2d').drawImage(canvas, 0, 0); }
      return { canvas: c, frame: lastFrame, coords: !demo && camera.live ? 'video' : 'view' };
    },
    /** Show a frozen still on the stage canvas (S5 portrait, still mode). */
    showStill(src) {
      stillSrc = src;
      drawStill(src);
      setMode('still');
    },
  };
  return api;
}
