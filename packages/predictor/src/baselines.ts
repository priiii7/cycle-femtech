/**
 * Baselines the model is evaluated against. Each returns a point prediction and an
 * 80% interval for the next cycle length, from past cycle lengths only.
 */
export interface IntervalPrediction {
  point: number;
  low: number;
  high: number;
}

const Z80 = 1.2816; // standard normal 90th percentile

/** "Every cycle is 28 days": what calendar-style apps assume before learning anything. */
export function calendar28(): IntervalPrediction {
  return { point: 28, low: 28, high: 28 };
}

/**
 * Mean of the last 3 cycles: roughly what many apps do. Interval = mean ± 1.28 × the
 * sample standard deviation of all past cycles (±3 days until there are two cycles).
 */
export function recentMean(lengths: readonly number[], window = 3): IntervalPrediction {
  if (lengths.length === 0) return { point: 28, low: 25, high: 31 };
  const recent = lengths.slice(-window);
  const point = recent.reduce((a, b) => a + b, 0) / recent.length;
  let half = 3;
  if (lengths.length >= 2) {
    const m = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    const sd = Math.sqrt(lengths.reduce((a, x) => a + (x - m) ** 2, 0) / (lengths.length - 1));
    half = Z80 * sd;
  }
  return { point, low: point - half, high: point + half };
}
