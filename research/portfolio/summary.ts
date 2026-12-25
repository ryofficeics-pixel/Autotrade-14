import type { bootstrapMeanCI } from "../backtest/metrics";

export interface TradeRow { r: number; net: number; /** Net result as % of entry notional. */ pct: number; openedAt: number; holdHours: number; split: string; market: string; side: string; setup: string; exit: string; symbol: string; regime: string; year: string; month: string }

const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);

function group(trades: TradeRow[], key: keyof TradeRow) {
  const groups = new Map<string, TradeRow[]>();
  for (const trade of trades) groups.set(String(trade[key]), [...(groups.get(String(trade[key])) ?? []), trade]);
  return Object.fromEntries([...groups].sort(([a], [b]) => a.localeCompare(b)).map(([name, items]) => [name, { n: items.length, avgR: mean(items.map((t) => t.r)), winRate: items.filter((t) => t.net > 0).length / items.length, net: items.reduce((sum, t) => sum + t.net, 0) }]));
}

/** Expectancy with its bootstrap interval, the breakdowns, and the robustness checks of the validation plan. */
export function summary(trades: TradeRow[], ci: typeof bootstrapMeanCI) {
  const without = (key: "symbol" | "month", drop: number) => {
    const best = Object.entries(group(trades, key)).sort((a, b) => b[1].net - a[1].net).slice(0, drop).map(([name]) => name);
    return { dropped: best, avgR: mean(trades.filter((trade) => !best.includes(trade[key])).map((trade) => trade.r)) };
  };
  const outOfSample = trades.filter((trade) => trade.split !== "train").map((trade) => trade.r);
  return {
    ciR: ci(trades.map((trade) => trade.r)), avgPct: mean(trades.map((trade) => trade.pct)), avgHoldHours: mean(trades.map((trade) => trade.holdHours)),
    outOfSample: { n: outOfSample.length, avgR: mean(outOfSample), ciR: ci(outOfSample) },
    withoutBestSymbols: without("symbol", 3), withoutBestMonth: without("month", 1),
    by: Object.fromEntries((["split", "market", "side", "setup", "exit", "symbol", "regime", "year"] as const).map((key) => [key, group(trades, key)])),
  };
}
