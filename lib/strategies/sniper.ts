import type { Candle } from "../market/types";

/** Profile J (docs/research/SNIPER.md): heavy net buying of a coin whose price has not moved yet. */
export const SNIPER_VERSION = "sniper-1.0.0";
export const SNIPER_SLOTS = 8, SNIPER_TRAIL = 0.5, SNIPER_DAYS = 90, SNIPER_MIN_VOLUME = 1_000_000;
/** The backtest charges 0.30% a side: the fee, half of a spread this wide, and some slippage. */
export const SNIPER_MAX_SPREAD_BPS = 30;
export const SNIPER_HISTORY_DAYS = 31;
const FLOW = 0.6, MOVE = 0.1, CALM: [number, number] = [1.05, 1.35];
const DAY = 86_400_000;

export interface Flow {
  symbol: string; price: number;
  /** Quote volume of the last 24 hours. */
  volume: number;
  /** Taker buys minus taker sells over 72 hours, in normal days of volume (30-day median). */
  flow: number;
  /** Price change over 7 days. */
  move: number;
  /** Highest over lowest price of the 14 days before the last one. */
  range: number;
}

/** `bars`: finished candles of one length, newest last. Null without 31 unbroken days or without taker volumes. */
export function measureFlow(symbol: string, bars: Candle[], barMs: number): Flow | null {
  const perDay = DAY / barMs, need = SNIPER_HISTORY_DAYS * perDay;
  if (bars.length < need) return null;
  const used = bars.slice(-need);
  if (used.some((bar, i) => bar.quoteVolume === undefined || bar.takerBuyVolume === undefined || (i > 0 && bar.openTime - used[i - 1].openTime !== barMs))) return null;
  /** The bars from `from` to `to` days ago. */
  const span = (from: number, to: number) => used.slice(need - from * perDay, need - to * perDay);
  const quote = (rows: Candle[]) => rows.reduce((sum, bar) => sum + bar.quoteVolume!, 0);
  const days = Array.from({ length: SNIPER_HISTORY_DAYS - 1 }, (_, i) => quote(span(i + 2, i + 1))).sort((a, b) => a - b);
  const normal = (days[14] + days[15]) / 2;
  if (!(normal > 0)) return null;
  const net = span(3, 0).reduce((sum, bar) => sum + (bar.volume > 0 ? bar.quoteVolume! * (2 * bar.takerBuyVolume! / bar.volume - 1) : 0), 0);
  const calm = span(15, 1), price = used[need - 1].close;
  return { symbol, price, volume: quote(span(1, 0)), flow: net / normal, move: price / used[need - 1 - 7 * perDay].close - 1, range: Math.max(...calm.map((bar) => bar.high)) / Math.min(...calm.map((bar) => bar.low)) };
}

export const isTarget = (row: Flow) => row.volume >= SNIPER_MIN_VOLUME && row.flow >= FLOW && Math.abs(row.move) < MOVE && row.range > CALM[0] && row.range < CALM[1];
