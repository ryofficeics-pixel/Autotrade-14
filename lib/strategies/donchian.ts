import type { Side } from "../execution/fill";

/** Profile D (docs/research/DONCHIAN_20.md). Closes are consecutive daily closes, newest last. */
export const DONCHIAN_VERSION = "donchian-1.0.0";
export const DONCHIAN_DAYS = 20, DONCHIAN_ASSETS = 5, DONCHIAN_HISTORY = 365, DONCHIAN_MAX_STOP = 0.2;
const MIN_MEDIAN_VOLUME = 2_000_000, MIN_MEDIAN_MOVE = 0.005;
/** Wrapped or staked copies of a coin that is already in the list. */
export const WRAPPED = new Set(["WBTCUSDT", "WBETHUSDT", "BNSOLUSDT", "BETHUSDT"]);

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];

function channel(closes: number[], end: number, days: number) {
  const window = closes.slice(end - days, end);
  const up = Math.max(...window), down = Math.min(...window);
  return { up, down, middle: (up + down) / 2 };
}

/** Direction and stop when the last close is the highest or lowest of the window. */
export function donchianEntry(closes: number[], days = DONCHIAN_DAYS): { side: Side; stop: number } | null {
  if (closes.length < days) return null;
  const { up, down, middle } = channel(closes, closes.length, days), last = closes[closes.length - 1];
  if (up === down) return null;
  return last === up ? { side: "LONG", stop: middle } : last === down ? { side: "SHORT", stop: middle } : null;
}

/** True when the last close is at or past the tightest channel middle since the signal close, `held` closes ago. */
export function donchianExit(closes: number[], side: Side, held: number, days = DONCHIAN_DAYS): boolean {
  if (held < 1) return false;
  if (closes.length < days + held) throw new Error("not enough daily history for the trailing exit");
  const middles = Array.from({ length: held }, (_, i) => channel(closes, closes.length - 1 - i, days).middle);
  const last = closes[closes.length - 1];
  return side === "LONG" ? last <= Math.max(...middles) : last >= Math.min(...middles);
}

/** Median daily quote volume of the last 30 days, or null when the asset does not qualify. */
export function donchianVolume(symbol: string, closes: number[], quoteVolumes: number[]): number | null {
  if (WRAPPED.has(symbol) || closes.length < DONCHIAN_HISTORY) return null;
  const volume = median(quoteVolumes.slice(-30));
  const recent = closes.slice(-31);
  const move = median(recent.slice(1).map((close, i) => Math.abs(close / recent[i] - 1)));
  return volume >= MIN_MEDIAN_VOLUME && move >= MIN_MEDIAN_MOVE ? volume : null;
}
