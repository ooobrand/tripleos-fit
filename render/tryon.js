/**
 * render/tryon.js — Triple O's FaceFit · Canvas-2D live try-on (02 §5, contract §8.2)
 *
 *   const t = createTryOn({ canvas, dpr, fit: 'cover', effects, mirror: false });
 *   t.resize(viewW, viewH, videoW, videoH);  t.setMetrics(metrics);  t.setFrame(frame, colorwayId);
 *   per video frame: t.update(faceFrame, pose); t.render();
 *   t.snapshot({ video, branding }) → Promise<Blob>;  t.destroy();
 *
 * Pipeline per frame: frame model (mm) → canonical cm (true size via k_u = 63 / eyeCentreDist)
 * → pose matrix (One-Euro-smoothed yaw/pitch/roll/translation, render only) → MediaPipe virtual
 * camera (vFOV 63°) → similarity residual onto the detected 168/6/33/133/362/263 (smoothed)
 * → object-fit view mapping → DPR. Landmarks stay unmirrored; mirroring is CSS scaleX(-1) on
 * video + canvas (default) or, with { mirror: true }, done inside this canvas.
 */
import { buildFrameModel, drawFrameModel, finishProjector } from './frames.js';
import {
  projectCanonical, fitSimilarity, applySimilarity, videoToView, poseFromMatrix, eulerToR, composeMatrix,
  matrixFrom2D, placementFor, frameToCanonical, canonicalToFrame, ALIGN_IDX, ALIGN_CANON, cameraZ,
} from './project.js';
import { createEffects, EASE, sceneLight, smoothstep, clamp, makeCanvas, drawMark } from './effects.js';

export const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
  152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

const FILTERS = { // 02 §5.6 / §11 CALIBRATION.filters
  anchor: { minCutoff: 1.5, beta: 0.6, dCutoff: 1 },
  angle: { minCutoff: 1.0, beta: 0.05, dCutoff: 1 },
  logScale: { minCutoff: 0.5, beta: 1.0, dCutoff: 1 },
};

/** One-Euro filter (Casiez 2012) — render parameters only, never measurements. */
export class OneEuro {
  constructor({ minCutoff = 1, beta = 0, dCutoff = 1 } = {}) { this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff; this.t = null; }
  static a(cutoff, dt) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  reset() { this.t = null; }
  filter(x, tSec) {
    if (this.t === null || !Number.isFinite(this.x)) { this.t = tSec; this.x = x; this.dx = 0; return x; }
    const dt = Math.max(1e-3, tSec - this.t); this.t = tSec;
    if (dt > 0.5) { this.x = x; this.dx = 0; return x; }   // long gap: re-seed instead of gliding
    const dx = (x - this.x) / dt;
    this.dx += OneEuro.a(this.dCutoff, dt) * (dx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.a(cutoff, dt) * (x - this.x);
    return this.x;
  }
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function createTryOn(opts = {}) {
  const canvas = opts.canvas;
  if (!canvas) throw new Error('createTryOn: canvas required');
  const ctx = canvas.getContext('2d');
  let effects = opts.effects || createEffects(opts.effectsOptions || {});
  let fit = opts.fit || 'cover';
  let mirror = !!opts.mirror;
  // 'overlay' (default): this canvas is a transparent layer over the <video>; 'multiply': the caller paints
  // the video (or demo face) into this same canvas first, so real blend modes are available
  const liveLensMode = opts.lensMode === 'multiply' ? 'multiply' : 'overlay';
  const calibration = opts.calibration || null;
  let dpr = Math.min(opts.dpr ?? (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1), (calibration && calibration.perf && calibration.perf.dprCap) || 2);

  const S = {
    viewW: canvas.clientWidth || canvas.width / dpr || 360, viewH: canvas.clientHeight || canvas.height / dpr || 640,
    videoW: 0, videoH: 0, map: null,
    frame: null, model: null, prev: null, swapT0: -1e9, prevAlpha: 0,
    metrics: null, placement: placementFor(null, null, calibration),
    r: null, lostAt: null, lastT: null,
    visible: true, visT0: -1e9, visFrom: 1,
    stats: { drawMs: 0, updates: 0 },
    scratch: { cm: null, uv: null, P: null },
  };
  const F = {
    yaw: new OneEuro(FILTERS.angle), pitch: new OneEuro(FILTERS.angle), roll: new OneEuro(FILTERS.angle),
    ax: new OneEuro(FILTERS.anchor), ay: new OneEuro(FILTERS.anchor), lnD: new OneEuro(FILTERS.logScale),
    dx: new OneEuro(FILTERS.anchor), dy: new OneEuro(FILTERS.anchor), th: new OneEuro(FILTERS.angle), lnS: new OneEuro(FILTERS.logScale),
  };
  const resetFilters = () => { for (const f of Object.values(F)) f.reset(); };
  // allocation-free per frame: one reusable buffer per (kind, length); each is consumed before the next call of that size
  const bufs = new Map();
  const scratchBuf = (kind, len) => {
    const key = kind + len;
    let b = bufs.get(key);
    if (!b) { b = new Float32Array(len); bufs.set(key, b); if (bufs.size > 64) bufs.delete(bufs.keys().next().value); }
    return b;
  };

  function remap() {
    if (S.videoW && S.videoH) S.map = videoToView(fit, S.videoW, S.videoH, S.viewW, S.viewH);
  }

  /** 'cover' | 'contain' — follows the stage (app/stage.js fit; docs/05 X-16 desktop demo cap). */
  function setFit(f) { if ((f === 'cover' || f === 'contain') && f !== fit) { fit = f; remap(); } }
  function resize(viewW, viewH, videoW, videoH) {
    if (viewW > 0) S.viewW = viewW;
    if (viewH > 0) S.viewH = viewH;
    if (videoW > 0) S.videoW = videoW;
    if (videoH > 0) S.videoH = videoH;
    const w = Math.max(1, Math.round(S.viewW * dpr)), h = Math.max(1, Math.round(S.viewH * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    remap();
  }

  function setFrame(frame, colorwayId, { animate = true } = {}) {
    if (!frame) { S.prev = S.model; S.model = null; S.frame = null; S.swapT0 = now(); return; }
    const model = buildFrameModel(frame, colorwayId);
    if (S.model && model === S.model) return;
    // same frame, new colourway: a 160 ms cross-fade; a different frame: Lens Drop (03 §6.2.14)
    S.swapKind = S.model && S.model.id === model.id ? 'colour' : 'frame';
    S.prev = animate ? S.model : null;
    S.model = model; S.frame = frame;
    S.placement = placementFor(S.metrics, frame, calibration);
    S.swapT0 = animate ? now() : -1e9;
  }

  function setMetrics(metrics) {
    S.metrics = metrics || null;
    S.placement = placementFor(S.metrics, S.frame, calibration);
  }

  /** Compare (long-press): hide with a 160 ms fade; show again with a Lens Drop. */
  function setVisible(v) {
    v = !!v;
    if (v === S.visible) return;
    S.visFrom = visAlpha(now());
    S.visible = v; S.visT0 = now();
    if (v) S.swapT0 = now();
  }
  function visAlpha(t) {
    const d = t - S.visT0;
    if (S.visible) return 1;
    return clamp(S.visFrom * (1 - d / 160), 0, 1);
  }

  function update(faceFrame, pose) {
    const t = now();
    if (!faceFrame || !faceFrame.landmarks || faceFrame.landmarks.length < 468 * 3) {
      if (S.r && S.lostAt == null) S.lostAt = t;
      return;
    }
    S.lostAt = null;
    const W = (faceFrame.image && faceFrame.image.width) || S.videoW, H = (faceFrame.image && faceFrame.image.height) || S.videoH;
    if (!W || !H) return;
    if (W !== S.videoW || H !== S.videoH) { S.videoW = W; S.videoH = H; remap(); }
    if (!S.map) remap();
    const lm = faceFrame.landmarks;
    let m = faceFrame.matrix && faceFrame.matrix.length >= 16 ? faceFrame.matrix : null;
    if (!m && pose && pose.R && pose.t) m = composeMatrix(pose.R, pose.t, pose.scale || 1);
    if (!m) m = matrixFrom2D(lm, W, H);
    const pz = poseFromMatrix(m);
    const tSec = (Number.isFinite(faceFrame.t) ? faceFrame.t : t) / 1000;
    if (S.lastT != null && tSec + 1e-6 < S.lastT) resetFilters();   // time went backwards (new sequence)
    S.lastT = tSec;

    // 1 · smoothed pose (render only)
    const yaw = F.yaw.filter(pz.yaw, tSec), pitch = F.pitch.filter(pz.pitch, tSec), roll = F.roll.filter(pz.roll, tSec);
    const tz = Math.min(-1, pz.t[2]);
    const ax = F.ax.filter(pz.t[0] / -tz, tSec), ay = F.ay.filter(pz.t[1] / -tz, tSec);
    const D = Math.exp(F.lnD.filter(Math.log(-tz), tSec));
    const R = eulerToR(yaw, pitch, roll);
    const Ms = composeMatrix(R, [ax * D, ay * D, -D], pz.scale || 1, S.r ? S.r.M : undefined);

    // 2 · alignment residual onto the detected anchors, parameterised about the anchor centroid
    const src = projectCanonical(ALIGN_CANON, Ms, W, H, S.r ? S.r.src : undefined);
    const dst = S.r ? S.r.dst : new Float32Array(ALIGN_IDX.length * 2);
    for (let i = 0; i < ALIGN_IDX.length; i++) { const k = ALIGN_IDX[i]; dst[2 * i] = lm[3 * k] * W; dst[2 * i + 1] = lm[3 * k + 1] * H; }
    const sim = fitSimilarity(src, dst);
    let cx = 0, cy = 0;
    for (let i = 0; i < ALIGN_IDX.length; i++) { cx += src[2 * i]; cy += src[2 * i + 1]; }
    cx /= ALIGN_IDX.length; cy /= ALIGN_IDX.length;
    const c = Math.cos(sim.theta) * sim.s, s = Math.sin(sim.theta) * sim.s;
    const dX = c * cx - s * cy + sim.tx - cx, dY = s * cx + c * cy + sim.ty - cy;   // displacement of the centroid
    const ipd = Math.hypot(dst[2 * 5] - dst[2 * 2], dst[2 * 5 + 1] - dst[2 * 2 + 1]) || 1;
    const fdX = F.dx.filter(dX / ipd, tSec) * ipd, fdY = F.dy.filter(dY / ipd, tSec) * ipd;
    const fth = F.th.filter(sim.theta * 180 / Math.PI, tSec) * Math.PI / 180;
    const fs = Math.exp(F.lnS.filter(Math.log(Math.max(1e-3, sim.s)), tSec));
    const fc = Math.cos(fth) * fs, fsn = Math.sin(fth) * fs;
    const simF = { s: fs, theta: fth, tx: cx + fdX - (fc * cx - fsn * cy), ty: cy + fdY - (fsn * cx + fc * cy) };

    // 3 · face silhouette in view px (clip for the far temple)
    const clip = S.r && S.r.clip ? S.r.clip : new Float32Array(FACE_OVAL.length * 2);
    const mp = S.map;
    for (let i = 0; i < FACE_OVAL.length; i++) {
      const k = FACE_OVAL[i];
      clip[2 * i] = mp.ox + lm[3 * k] * W * mp.scale; clip[2 * i + 1] = mp.oy + lm[3 * k + 1] * H * mp.scale;
    }
    S.r = {
      M: Ms, src, dst, sim: simF, clip, W, H, yaw, pitch, roll, D,
      light: sceneLight(faceFrame.pixels), headX: (cx - W / 2) / W, t,
      rawPose: pz,
    };
    S.stats.updates++;
  }

  /** Projector for the current pose + placement (frame mm → view px). */
  function projector(r, placement) {
    const mp = S.map;
    const project = (buf3, out) => {
      const n = (buf3.length / 3) | 0;
      const cm = frameToCanonical(buf3, placement, scratchBuf('cm', 3 * n));
      const uv = projectCanonical(cm, r.M, r.W, r.H, out && out.length === 2 * n ? out : scratchBuf('uv', 2 * n));
      applySimilarity(r.sim, uv, uv);
      for (let i = 0; i < n; i++) { uv[2 * i] = mp.ox + uv[2 * i] * mp.scale; uv[2 * i + 1] = mp.oy + uv[2 * i + 1] * mp.scale; }
      return uv;
    };
    const depth = (x, y, z) => cameraZ(r.M, placement.origin[0] + x * placement.k, placement.origin[1] + y * placement.k, placement.origin[2] + z * placement.k);
    return { project, depth, yawDeg: r.yaw, temples: null };
  }

  function drawModel(g, model, alpha, t, extra = {}) {
    const r = S.r;
    const pl = placementFor(S.metrics, model.frame, calibration);
    const proj = finishProjector(projector(r, pl), model.geom);
    const ya = Math.abs(r.yaw);
    const armA = smoothstep(3, 12, ya);
    const ear = pl.ear;
    const earL = canonicalToFrame([ear.x, ear.y, ear.z], pl), earR = canonicalToFrame([-ear.x, ear.y, ear.z], pl);
    const hl = model.geom.hinge.L, hr = model.geom.hinge.R;
    const near = proj.depth(hl[0], hl[1], hl[2]) >= proj.depth(hr[0], hr[1], hr[2]) ? 'L' : 'R';
    S.near = near; S.armA = armA;
    let sweep = null;
    if (effects.sweep) {
      const st = (t - S.swapT0 - 120) / 700;
      if (st >= 0 && st <= 1) sweep = EASE.couture(st);
    }
    const env = {
      alpha, lensMode: S.lensMode, shadow: effects.shadow, shadowAlpha: effects.shadowAlpha,
      reflections: effects.reflections, reflectionAlpha: effects.reflectionAlpha, patterns: effects.patterns, bevel: effects.bevel,
      light: r.light, faceClip: r.clip, nearSide: near, templeFade: true,
      templeAlpha: { [near]: armA, [near === 'L' ? 'R' : 'L']: armA },
      templeTargets: { L: earL, R: earR },
      reflectShift: clamp(r.yaw / 45 + r.headX * 0.3, -0.5, 0.5), sweep,
      ...extra,
    };
    drawFrameModel(g, model, proj, env);
    return proj;
  }

  function frameAlpha(t) {
    let a = visAlpha(t);
    if (S.lostAt != null) a *= t - S.lostAt < 1000 ? 0.4 : 0;
    return a;
  }

  /** Draw the current state into any 2D context whose transform maps view px → device px. */
  function drawInto(g, t, lensMode = 'overlay') {
    if (!S.r || !S.map) return;
    S.lensMode = lensMode;
    const base = frameAlpha(t);
    if (base <= 0.001) return;
    const since = t - S.swapT0;
    if (S.swapKind === 'colour' && S.model && S.prev && since >= 0 && since < 160) {
      drawModel(g, S.model, base, t, { sweep: null });
      drawModel(g, S.prev, base * (1 - since / 160), t, { sweep: null, shadow: false });
      return;
    }
    // old frame fades out in 120 ms (linear)
    if (S.prev && since < 120) drawModel(g, S.prev, base * (1 - since / 120), t, { sweep: null });
    if (!S.model) return;
    if (S.swapKind !== 'colour' && since >= 0 && since < 260) {
      const e = EASE.drop(clamp(since / 260, 0, 1));
      const pl = placementFor(S.metrics, S.model.frame, calibration);
      const c = projector(S.r, pl).project(Float32Array.from([0, 0, 0]));
      const dy = -12 * (1 - e), sc = 1.04 - 0.04 * e;
      g.save();
      g.translate(c[0], c[1] + dy); g.scale(sc, sc); g.translate(-c[0], -c[1]);
      drawModel(g, S.model, base * clamp(e, 0, 1), t);
      g.restore();
    } else {
      drawModel(g, S.model, base, t);
    }
  }

  function render(tArg) {
    const t0 = now();
    const t = Number.isFinite(tArg) ? tArg : t0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!S.r || !S.map) return;
    if (mirror) ctx.setTransform(-dpr, 0, 0, dpr, canvas.width, 0);
    else ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawInto(ctx, t, liveLensMode);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const dt = now() - t0;
    S.stats.drawMs = S.stats.drawMs ? S.stats.drawMs * 0.9 + dt * 0.1 : dt;
  }

  /**
   * Compose the share/snapshot image: video frame (object-fit mapped) + frame overlay, mirrored as the
   * customer saw it (selfie view), branding drawn un-mirrored on top. Nothing leaves the device.
   * @param {{ video?: CanvasImageSource, branding?: boolean|{ text?: string }, mirror?: boolean, scale?: number, type?: string }} o
   */
  async function snapshot(o = {}) {
    const scale = o.scale || Math.max(2, dpr);
    const W = Math.round(S.viewW * scale), H = Math.round(S.viewH * scale);
    let cv = null;
    if (typeof document !== 'undefined' && document.createElement) { cv = document.createElement('canvas'); cv.width = W; cv.height = H; }
    else cv = makeCanvas(W, H);
    if (!cv) throw new Error('snapshot: no canvas');
    const g = cv.getContext('2d');
    const mir = o.mirror ?? true;
    g.fillStyle = '#0B0A09'; g.fillRect(0, 0, W, H);
    if (mir) g.setTransform(-scale, 0, 0, scale, W, 0); else g.setTransform(scale, 0, 0, scale, 0, 0);
    const v = o.video;
    if (v && S.map) {
      const vw = v.videoWidth || v.width || S.videoW, vh = v.videoHeight || v.height || S.videoH;
      const mp = videoToView(fit, vw, vh, S.viewW, S.viewH);
      try { g.drawImage(v, mp.ox, mp.oy, vw * mp.scale, vh * mp.scale); } catch { /* tainted or not ready */ }
    }
    drawInto(g, now() + 1e6, v ? 'multiply' : 'overlay'); // settled state; the video is in this canvas, so real multiply
    g.setTransform(scale, 0, 0, scale, 0, 0);
    if (o.branding !== false) {
      const text = o.branding && typeof o.branding === 'object' ? o.branding.text : null;
      const markH = Math.max(10, Math.min(18, S.viewW * 0.04));
      g.save();
      g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 6;
      drawMark(g, S.viewW / 2, S.viewH - markH * 2.4, markH, 'rgba(245,241,233,0.92)');
      if (text) {
        g.font = `500 ${Math.round(markH * 0.8)}px "Readex Pro", system-ui, sans-serif`;
        g.fillStyle = 'rgba(245,241,233,0.8)'; g.textAlign = 'center'; g.textBaseline = 'top';
        g.fillText(text, S.viewW / 2, S.viewH - markH * 1.55);
      }
      g.restore();
    }
    const type = o.type || 'image/png';
    if (typeof cv.convertToBlob === 'function') return cv.convertToBlob({ type });
    return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), type, 0.92));
  }

  function destroy() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    S.model = S.prev = S.r = null;
  }

  resize(S.viewW, S.viewH, opts.videoW || 0, opts.videoH || 0);

  return {
    setFrame, setMetrics, update, render, resize, setFit, snapshot, destroy, setVisible,
    setMirror(v) { mirror = !!v; },
    setEffects(e) { effects = e && e.quality ? e : createEffects(e || {}); },
    setDpr(v) { dpr = Math.min(Math.max(1, v || 1), 2); resize(S.viewW, S.viewH); },
    /** true while a Lens Drop / sweep / fade is running (the UI keeps rendering even without new video frames) */
    get animating() { const d = now() - S.swapT0; return d < 900 || (!S.visible && now() - S.visT0 < 200) || (S.lostAt != null && now() - S.lostAt < 1100); },
    get state() {
      const r = S.r;
      return {
        frameId: S.model ? S.model.id : null, colorwayId: S.model ? S.model.colorwayId : null,
        tracking: !!r && S.lostAt == null, visible: S.visible,
        pose: r ? { yaw: r.yaw, pitch: r.pitch, roll: r.roll, distanceCm: r.D } : null,
        residual: r ? { s: r.sim.s, thetaDeg: r.sim.theta * 180 / Math.PI } : null,
        ku: S.placement.ku, drawMs: S.stats.drawMs, nearSide: S.near || null, armAlpha: S.armA ?? null,
      };
    },
    /** Frame mm → view px with the current pose (tests / UI anchors such as a fit badge). */
    projectFramePoints(buf3) { if (!S.r || !S.model || !S.map) return null; return projector(S.r, placementFor(S.metrics, S.model.frame, calibration)).project(buf3); },
    get model() { return S.model; },
  };
}
