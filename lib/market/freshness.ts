import { countGaps, INTERVAL_MS } from "./binance";
import { MarketDataError } from "./http";
import type { Candle, KlineInterval } from "./types";

const GRACE_MS = 60_000;

/** Why a completed-candle window must not be used for a decision at `now`, or null. Limits: docs/DATA_DICTIONARY.md §3. */
export function candleProblem(candles: Candle[], interval: KlineInterval, now: number): string | null {
  const last = candles.at(-1);
  if (!last) return `no ${interval} candles`;
  const age = now - last.closeTime;
  if (age > INTERVAL_MS[interval] + GRACE_MS) return `${interval} candles are stale: last close ${Math.round(age / 60_000)} min ago`;
  const gaps = countGaps(candles, interval);
  return gaps ? `${interval} history has ${gaps} missing candles` : null;
}

export function assertUsable(symbol: string, sets: { m15: Candle[]; h1: Candle[]; h4: Candle[] }, now: number): void {
  const problem = candleProblem(sets.m15, "15m", now) ?? candleProblem(sets.h1, "1h", now) ?? candleProblem(sets.h4, "4h", now);
  if (problem) throw new MarketDataError(`${symbol} ${problem}`, "validation", "validation");
}
