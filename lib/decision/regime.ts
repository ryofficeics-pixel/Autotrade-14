import type { BtcRegime } from "../analytics/btc-regime";
import { atrSeries } from "../analytics/volatility";
import type { Candle } from "../market/types";

export type SystemRegime = "BULL" | "BEAR" | "RANGE" | "HIGH_VOL" | "ABNORMAL";
export const REGIME_BARS = 90 * 24;

/** docs/TRADING_SPEC.md §4. Missing inputs are ABNORMAL (no entries), never a guess. */
export function systemRegime(input: { btcRegime: BtcRegime | null; pctAboveEma50: number | null; btcH1: Candle[] | null }): { regime: SystemRegime; reason: string } {
  const { btcRegime, pctAboveEma50, btcH1 } = input;
  if (!btcRegime) return { regime: "ABNORMAL", reason: "BTC daily trend unavailable" };
  if (pctAboveEma50 === null) return { regime: "ABNORMAL", reason: "breadth unavailable: too few instruments scanned" };
  if (!btcH1 || btcH1.length < REGIME_BARS) return { regime: "ABNORMAL", reason: "BTC hourly history is shorter than 90 days" };
  const last = btcH1.at(-1)!;
  const move = Math.abs(last.close / last.open - 1) * 100;
  if (move > 5) return { regime: "ABNORMAL", reason: `BTC moved ${move.toFixed(1)}% in the last hour` };
  const window = btcH1.slice(-REGIME_BARS);
  const atrPct = atrSeries(window).map((atr, i) => (atr === null ? null : atr / window[i].close)).filter((value): value is number => value !== null);
  const current = atrPct.at(-1)!;
  if (atrPct.filter((value) => value < current).length / atrPct.length > 0.9) return { regime: "HIGH_VOL", reason: "BTC hourly ATR is above its 90-day 90th percentile" };
  const breadth = `${pctAboveEma50.toFixed(0)}% of instruments above 4h EMA50`;
  if (btcRegime.aboveSma100 && pctAboveEma50 >= 55) return { regime: "BULL", reason: `BTC above its 100-day average, ${breadth}` };
  if (!btcRegime.aboveSma100 && pctAboveEma50 <= 45) return { regime: "BEAR", reason: `BTC below its 100-day average, ${breadth}` };
  return { regime: "RANGE", reason: `BTC ${btcRegime.aboveSma100 ? "above" : "below"} its 100-day average, ${breadth}` };
}
