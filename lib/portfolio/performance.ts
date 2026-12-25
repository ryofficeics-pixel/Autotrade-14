import type { Db } from "../store/db";
import { all, one } from "../store/db";
import { fromUnits } from "../units";

export interface Performance {
  profile: string; trades: number; wins: number; losses: number;
  /** null when it cannot be computed from the trades so far. */
  winRate: number | null; profitFactor: number | null; averageR: number | null;
  net: number; fees: number; funding: number; maxDrawdown: number;
  /** Trades whose fills were reconstructed after downtime. */
  recovered: number;
}

/** Net results of closed trades: after fees, slippage and funding. The backtest report uses the same function. */
export function performance(db: Db, profile: string): Performance {
  const trades = all<{ net: number; risk: number; fees: number; funding: number; recovered: number }>(db,
    "SELECT pnl - fees + funding AS net, actual_risk AS risk, fees, funding, recovered FROM positions WHERE profile = ? AND status IN ('CLOSED','LIQUIDATED')", profile);
  const sum = (pick: (trade: (typeof trades)[number]) => number) => trades.reduce((total, trade) => total + pick(trade), 0);
  const won = sum((trade) => Math.max(0, trade.net)), lost = -sum((trade) => Math.min(0, trade.net));
  const wins = trades.filter((trade) => trade.net > 0).length;
  const worst = one<{ ratio: number | null }>(db, `SELECT MIN(1.0 * equity / peak) AS ratio FROM
    (SELECT equity, MAX(equity) OVER (ORDER BY time ROWS UNBOUNDED PRECEDING) AS peak FROM equity WHERE profile = ?)`, profile)!.ratio;
  return {
    profile, trades: trades.length, wins, losses: trades.filter((trade) => trade.net < 0).length,
    winRate: trades.length ? wins / trades.length : null, profitFactor: lost > 0 ? won / lost : null,
    averageR: trades.length ? sum((trade) => trade.net / trade.risk) / trades.length : null,
    net: fromUnits(won - lost), fees: fromUnits(sum((trade) => trade.fees)), funding: fromUnits(sum((trade) => trade.funding)),
    maxDrawdown: worst === null ? 0 : 1 - worst, recovered: trades.filter((trade) => trade.recovered).length,
  };
}

/** At most `points` equity values per profile: the last one in each equal slice of time. */
export function equityCurve(db: Db, profile: string, points = 200): Array<[time: number, equity: number]> {
  const span = one<{ first: number | null; last: number | null }>(db, "SELECT MIN(time) AS first, MAX(time) AS last FROM equity WHERE profile = ?", profile)!;
  if (span.first === null) return [];
  const slice = Math.max(1, Math.ceil((span.last! - span.first + 1) / points));
  return all<{ time: number; equity: number }>(db, "SELECT MAX(time) AS time, equity FROM equity WHERE profile = ? GROUP BY (time - ?) / ? ORDER BY time", profile, span.first, slice)
    .map(({ time, equity }) => [time, fromUnits(equity)]);
}
