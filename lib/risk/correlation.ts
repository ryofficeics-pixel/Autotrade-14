import type { Candle } from "../market/types";

export const CORRELATION_BARS = 720; // 30 days of 1h candles
const MIN_SHARE = 0.9;

export interface Relation { correlation: number; beta: number }

/** Correlation of 1h log returns and beta of `a` on `b`, or null when fewer than 90% of 30 days overlap. */
export function relation(a: Candle[], b: Candle[]): Relation | null {
  const other = new Map(b.map((candle) => [candle.openTime, candle]));
  const xs: number[] = [], ys: number[] = [];
  const window = a.slice(-CORRELATION_BARS - 1);
  for (let i = 1; i < window.length; i++) {
    const now = other.get(window[i].openTime), before = other.get(window[i - 1].openTime);
    if (!now || !before || window[i].openTime - window[i - 1].openTime !== 3_600_000) continue;
    xs.push(Math.log(window[i].close / window[i - 1].close));
    ys.push(Math.log(now.close / before.close));
  }
  const n = xs.length;
  if (n < CORRELATION_BARS * MIN_SHARE) return null;
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / n;
  const mx = mean(xs), my = mean(ys);
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < n; i++) { xy += (xs[i] - mx) * (ys[i] - my); xx += (xs[i] - mx) ** 2; yy += (ys[i] - my) ** 2; }
  return xx > 0 && yy > 0 ? { correlation: xy / Math.sqrt(xx * yy), beta: xy / yy } : null;
}
