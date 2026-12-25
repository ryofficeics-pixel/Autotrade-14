import type { Candle } from "../market/types";

/** The single bar-based fill model used by the backtest, paper trading and downtime recovery. Prices exclude slippage. */
export type Side = "LONG" | "SHORT";
export interface Levels { side: Side; stop: number; target: number }
type Bar = Pick<Candle, "open" | "high" | "low">;

export type EntryStep = { status: "WAIT" } | { status: "CANCEL"; reason: string } | { status: "FILL"; price: number; maker: boolean };

/** True when `price` is at or past `level` in the losing direction. */
const beyondStop = (side: Side, price: number, level: number) => (side === "LONG" ? price <= level : price >= level);
const beyondTarget = (side: Side, price: number, level: number) => (side === "LONG" ? price >= level : price <= level);

export function stepEntry(order: Levels & { type: "MARKET" | "LIMIT"; price: number }, bar: Bar): EntryStep {
  if (beyondStop(order.side, bar.open, order.stop)) return { status: "CANCEL", reason: "opened beyond the stop" };
  if (beyondTarget(order.side, bar.open, order.target)) return { status: "CANCEL", reason: "opened beyond the target" };
  if (order.type === "MARKET") return { status: "FILL", price: bar.open, maker: false };
  const long = order.side === "LONG";
  // Queue position is unknown, so a touch is not a fill.
  if (long ? bar.low >= order.price : bar.high <= order.price) return { status: "WAIT" };
  // Already crossed at the open: conservatively keep the (worse) limit price and charge taker.
  return { status: "FILL", price: order.price, maker: long ? bar.open > order.price : bar.open < order.price };
}

export interface ExitStep { reason: "STOP" | "TARGET" | "LIQUIDATION"; price: number; gap: boolean; collision: boolean }

/**
 * Stop is checked before target. For perps the stop triggers on last OR mark price, liquidation on mark only.
 * `limitFillBar`: the bar that filled a limit order. Its open and favourable extreme may predate the fill.
 */
export function stepExit(position: Levels, bar: Bar, options: { limitFillBar?: boolean; mark?: Bar | null; liquidation?: number | null } = {}): ExitStep | null {
  const { side, stop, target } = position;
  const { mark, liquidation, limitFillBar = false } = options;
  const worst = (item: Bar) => (side === "LONG" ? item.low : item.high);
  const targetHit = !limitFillBar && beyondTarget(side, side === "LONG" ? bar.high : bar.low, target);
  if (mark && liquidation != null && beyondStop(side, mark.open, liquidation)) return { reason: "LIQUIDATION", price: liquidation, gap: true, collision: false };
  if (!limitFillBar && beyondStop(side, bar.open, stop)) return { reason: "STOP", price: bar.open, gap: true, collision: false };
  if (beyondStop(side, worst(bar), stop) || (mark && beyondStop(side, worst(mark), stop))) return { reason: "STOP", price: stop, gap: false, collision: targetHit };
  return targetHit ? { reason: "TARGET", price: target, gap: false, collision: false } : null;
}
