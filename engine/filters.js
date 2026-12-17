/**
 * engine/filters.js — One-Euro filter (Casiez, Roussel, Vogel, CHI 2012) for RENDER parameters only (02 §5.6).
 * Measurements are never One-Euro filtered; they use the robust aggregation in aggregate.js.
 * Units are normalised by the caller so the parameters are distance-independent (02 §5.6 table):
 *   alignment translation in IPD units, angles in degrees, scale as ln(px per mm). Presets: CALIBRATION.filters.
 * Pure module: no DOM, no globals.
 */

export class OneEuro {
  constructor({ minCutoff = 1, beta = 0, dCutoff = 1 } = {}) {
    this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff;
    this.t = null; this.x = 0; this.dx = 0;
  }
  static alpha(cutoff, dt) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  /** @param {number} x sample  @param {number} tSec timestamp in seconds (strictly increasing) */
  filter(x, tSec) {
    if (!Number.isFinite(x)) return this.t === null ? x : this.x;           // fail closed: hold the last value
    if (this.t === null || !Number.isFinite(tSec)) { this.t = tSec; this.x = x; this.dx = 0; return x; }
    const dt = Math.max(1e-3, tSec - this.t);
    this.t = tSec;
    const dx = (x - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (dx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(cutoff, dt) * (x - this.x);
    return this.x;
  }
  /** Latency-compensated estimate x̂ + v̂·lead (02 §5.6), lead clamped to [0, maxLead] seconds. */
  predict(leadSec, maxLead = 0.05) {
    if (this.t === null) return null;
    return this.x + this.dx * Math.min(Math.max(leadSec, 0), maxLead);
  }
  reset() { this.t = null; this.x = 0; this.dx = 0; }
}

/** Element-wise One-Euro over a fixed-length vector (e.g. [tx, ty] or [yaw, pitch, roll]). */
export class OneEuroVec {
  constructor(n, params) { this.f = Array.from({ length: n }, () => new OneEuro(params)); }
  filter(v, tSec) { return v.map((x, i) => this.f[i].filter(x, tSec)); }
  predict(leadSec, maxLead) { return this.f.map(f => f.predict(leadSec, maxLead)); }
  reset() { this.f.forEach(f => f.reset()); }
}
