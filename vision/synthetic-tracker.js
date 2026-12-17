/**
 * vision/synthetic-tracker.js — the Tracker interface (vision/tracker.js) driven by engine/synthetic.js (02 §8.4/§8.5).
 * DEMO / headless mode: no camera, no model download. Every frame is a real synthetic FaceLandmarker output with
 * ground truth, so the whole pipeline (quality gates → measure → classify → recommend → try-on) runs for real.
 *
 *   const tr = await createSyntheticTracker({ persona: 'square-m', seed: 7, speed: 1 });
 *   tr.detectVideo(null, tMs) → FaceFrame | null     · tr.detectImage() → FaceFrame (source 'photo')
 *   tr.setMotion('idle'|'hold'|'scan'|'turn'|'nod'|'blink'|'still')   motion clock restarts at the call
 *   tr.set({ rollDeg: 6, yawDeg: 8, distanceMm: 600, present: false, light: { faceLuma: 40 } })   adversarial overrides
 *   tr.truth → TruthMetrics of the current persona (demo assertions only; never shown in the UI)
 */
import { synthFace, motionAt, mulberry32, resolveParams, PERSONAS, truthFor } from '../engine/synthetic.js';

export const SYNTH_MOTIONS = Object.freeze(['idle', 'hold', 'scan', 'turn', 'nod', 'blink', 'still']);

export async function createSyntheticTracker({ persona = 'oval-m', seed = 7, speed = 1, params = {}, motion = 'idle', onProgress = () => {} } = {}) {
  let base = { ...(PERSONAS[persona] ? { persona } : { persona: 'oval-m' }), seed: seed >>> 0, ...params };
  let overrides = {};
  let present = true;
  let kind = SYNTH_MOTIONS.includes(motion) ? motion : 'idle';
  let rng = mulberry32((base.seed * 2654435761 + 17) >>> 0);
  let noiseState = { rho: 0.6, prev: [] };
  let t0 = null, motionT0 = 0, lastTs = 0;
  // Nothing is downloaded in demo mode: report completion honestly and at once (03 §6.3).
  try { onProgress({ part: 'synthetic', p: 1, total: 1 }); } catch { /* ignore */ }

  const frameAt = (tMs, source = 'synthetic') => {
    if (t0 === null) t0 = tMs;
    const t = (tMs - t0) * speed;
    const m = kind === 'still' ? { yaw: 0, pitch: 0, roll: 0, blink: 0 } : motionAt(kind, t - motionT0, base.seed);
    const p = resolveParams({ ...base, ...overrides });
    const { frame } = synthFace({ ...p, t: tMs, source,
      yawDeg: (p.yawDeg || 0) + m.yaw, pitchDeg: (p.pitchDeg || 0) + m.pitch, rollDeg: (p.rollDeg || 0) + m.roll,
      blink: Math.max(p.blink || 0, m.blink), _rng: rng, _noiseState: noiseState });
    frame.faces = 1;
    return frame;
  };

  return {
    delegate: 'synthetic', kind: 'synthetic', mode: 'VIDEO',
    get persona() { return base.persona; },
    get motion() { return kind; },
    get truth() { return truthFor(resolveParams({ ...base, ...overrides })); },
    setLumaOk() {},
    detectVideo(_video, tMs) {
      const now = Number.isFinite(tMs) ? tMs : (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const ts = Math.max(lastTs + 1, now); lastTs = ts;
      if (!present) { if (t0 === null) t0 = ts; return null; }
      return frameAt(ts);
    },
    detectImage() {
      const ts = Math.max(lastTs + 1, typeof performance !== 'undefined' ? performance.now() : Date.now()); lastTs = ts;
      if (!present) return null;
      const prevKind = kind; kind = 'still';
      const f = frameAt(ts, 'photo'); kind = prevKind;
      return f;
    },
    setMotion(k) {
      if (!SYNTH_MOTIONS.includes(k)) return false;
      kind = k; motionT0 = t0 === null ? 0 : (lastTs - t0) * speed; return true;
    },
    set(o = {}) {
      if ('present' in o) present = !!o.present;
      const { present: _p, persona: per, seed: sd, ...rest } = o;
      if (per && PERSONAS[per]) base = { ...base, persona: per };
      if (Number.isFinite(sd)) { base = { ...base, seed: sd >>> 0 }; rng = mulberry32((base.seed * 2654435761 + 17) >>> 0); noiseState = { rho: 0.6, prev: [] }; }
      overrides = { ...overrides, ...rest };
      return { ...overrides, present };
    },
    reset() { overrides = {}; present = true; },
    close() {},
  };
}

export const SYNTH_PERSONAS = Object.freeze(Object.keys(PERSONAS));
