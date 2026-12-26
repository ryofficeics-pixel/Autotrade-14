import type { Side } from "../execution/fill";
import type { Candle } from "../market/types";

/** Same rule as research/signals/scalping.py, variant "BREAKOUT follow bracket" (docs/research/SCALPING.md). */
export const SCALP_VERSION = "scalp-1.0.0";
export const SCALP_SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT", "DOGEUSDT", "BNBUSDT"];
export const SCALP_WINDOW = 60, SCALP_STOP = 0.003, SCALP_TARGET = 0.005;
const VOLUME_FACTOR = 3;

/** Direction when the last bar closes outside the range of the 60 bars before it on more than 3× their average volume. */
export function breakout(bars: Candle[]): Side | null {
  if (bars.length !== SCALP_WINDOW + 1) return null;
  const last = bars[SCALP_WINDOW], before = bars.slice(0, SCALP_WINDOW);
  if (last.volume <= VOLUME_FACTOR * before.reduce((sum, bar) => sum + bar.volume, 0) / SCALP_WINDOW) return null;
  if (last.close > Math.max(...before.map((bar) => bar.high))) return "LONG";
  return last.close < Math.min(...before.map((bar) => bar.low)) ? "SHORT" : null;
}
