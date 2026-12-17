/**
 * engine/aggregate.js — robust statistics for multi-frame measurement (02 §3.5).
 * weighted median → MAD outlier rejection (3 · 1.4826 · MAD, floor 0.5 % of the median) → 20 %-trimmed
 * weighted mean. Sampling SE = 1.2533 · sd / √(n/κ), κ = 4, because MediaPipe's VIDEO-mode One-Euro filter
 * correlates consecutive frames. Pure module: no DOM, no globals. Non-finite inputs are dropped, never propagated.
 */

const finite = Number.isFinite;

/** Pairs of finite values with finite positive weights. */
export function cleanPairs(values, weights) {
  const out = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i], w = weights ? weights[i] : 1;
    if (finite(v) && finite(w) && w > 0) out.push([v, w]);
  }
  return out;
}

/** Weighted quantile q ∈ [0, 1] (lower-median convention at exact half-weight ties → midpoint). */
export function weightedQuantile(values, weights, q = 0.5) {
  const p = cleanPairs(values, weights).sort((a, b) => a[0] - b[0]);
  if (!p.length) return null;
  const total = p.reduce((s, x) => s + x[1], 0);
  const target = q * total;
  let acc = 0;
  for (let i = 0; i < p.length; i++) {
    acc += p[i][1];
    if (acc > target + 1e-12) return p[i][0];
    if (Math.abs(acc - target) <= 1e-12) return i + 1 < p.length ? (p[i][0] + p[i + 1][0]) / 2 : p[i][0];
  }
  return p[p.length - 1][0];
}
export const weightedMedian = (values, weights) => weightedQuantile(values, weights, 0.5);
export const median = values => weightedQuantile(values, null, 0.5);

/** Weighted median absolute deviation about `centre`. */
export function weightedMad(values, weights, centre) {
  const dev = values.map(v => (finite(v) ? Math.abs(v - centre) : NaN));
  return weightedMedian(dev, weights);
}

/** Weighted mean after trimming `trim` of the total weight from each tail. */
export function trimmedMean(values, weights, trim = 0.2) {
  const p = cleanPairs(values, weights).sort((a, b) => a[0] - b[0]);
  if (!p.length) return null;
  const total = p.reduce((s, x) => s + x[1], 0);
  const lo = trim * total, hi = (1 - trim) * total;
  let acc = 0, sw = 0, sv = 0;
  for (const [v, w] of p) {
    const a = acc, b = acc + w;
    const keep = Math.max(0, Math.min(b, hi) - Math.max(a, lo));
    sw += keep; sv += keep * v; acc = b;
  }
  return sw > 0 ? sv / sw : weightedMedian(p.map(x => x[0]), p.map(x => x[1]));
}

export function weightedMeanSd(values, weights) {
  const p = cleanPairs(values, weights);
  if (!p.length) return { mean: null, sd: null };
  const sw = p.reduce((s, x) => s + x[1], 0);
  const mean = p.reduce((s, x) => s + x[0] * x[1], 0) / sw;
  const vr = p.reduce((s, x) => s + x[1] * (x[0] - mean) ** 2, 0) / sw;
  const n = p.length;
  return { mean, sd: Math.sqrt(vr * (n > 1 ? n / (n - 1) : 1)) };
}

/**
 * Robust aggregate of one metric across frames.
 * @returns {{ value:number|null, median, mad, relMad, sd, se, n, nUsed, nEff, outliers }}
 */
export function robustAggregate(values, weights, opts = {}) {
  const { madK = 3, madFloorRel = 0.005, trim = 0.2, kappa = 4 } = opts;
  const p = cleanPairs(values, weights);
  const empty = { value: null, median: null, mad: null, relMad: null, sd: null, se: null, n: 0, nUsed: 0, nEff: 0, outliers: 0 };
  if (!p.length) return empty;
  const vs = p.map(x => x[0]), ws = p.map(x => x[1]);
  const med = weightedMedian(vs, ws);
  const mad = weightedMad(vs, ws, med);
  const thr = madK * 1.4826 * Math.max(mad, madFloorRel * Math.abs(med), 1e-12);
  const kv = [], kw = [];
  for (let i = 0; i < vs.length; i++) if (Math.abs(vs[i] - med) <= thr) { kv.push(vs[i]); kw.push(ws[i]); }
  const value = trimmedMean(kv, kw, trim);
  const { sd } = weightedMeanSd(kv, kw);
  const nUsed = kv.length;
  const nEff = Math.max(1, nUsed / kappa);
  const se = nUsed > 1 ? (1.2533 * sd) / Math.sqrt(nEff) : null;
  return { value, median: med, mad, relMad: med ? (1.4826 * mad) / Math.abs(med) : null, sd, se, n: p.length, nUsed, nEff,
    outliers: p.length - nUsed };
}

/** Root-sum-square of the finite terms (null if none). */
export function rss(...terms) {
  let s = 0, k = 0;
  for (const t of terms) if (finite(t)) { s += t * t; k++; }
  return k ? Math.sqrt(s) : null;
}

/** Standard normal CDF (Abramowitz–Stegun 7.1.26 on erf, |error| < 1.5e-7). */
export function normalCdf(x) {
  if (!finite(x)) return x > 0 ? 1 : 0;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** Fraction (by count) of `flags` that are true among the non-null entries; null if none observed. */
export function trueFraction(flags) {
  let t = 0, k = 0;
  for (const f of flags) if (f === true || f === false) { k++; if (f) t++; }
  return k ? t / k : null;
}
