import type { Side } from "./fill";

/** Isolated margin. Mark price at which margin plus unrealized P&L equals the maintenance margin; null = cannot liquidate. */
export function liquidationPrice(side: Side, entry: number, marginPerUnit: number, maintenance: number): number | null {
  const price = side === "LONG" ? (entry - marginPerUnit) / (1 - maintenance) : (entry + marginPerUnit) / (1 + maintenance);
  return price > 0 ? price : null;
}
