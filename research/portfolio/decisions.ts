/** Step 1: point-in-time signals every 15 minutes. Slow, so it is split by time slice: `decisions.ts <rawDir> <spot|perp> <slice> <slices>`. */
import { writeFileSync } from "node:fs";
import { generateDecisions } from "../backtest/runner";
import { load } from "../signals/bulk-data";

export const WARMUP_DAYS = 120;
const [rawDir, kind, slice, slices] = process.argv.slice(2);
const dataset = load(rawDir, kind as "spot" | "perp");
const DAY = 86_400_000;
const first = dataset.start + WARMUP_DAYS * DAY, span = Math.ceil((dataset.end - first) / Number(slices) / DAY) * DAY;
const from = first + Number(slice) * span;
// generateDecisions starts at start + warmup; the series themselves keep all earlier history.
const decisions = generateDecisions({ ...dataset, start: from - WARMUP_DAYS * DAY, end: Math.min(dataset.end, from + span - 1) }, {
  stepHours: 0.25, warmupDays: WARMUP_DAYS, deepScanCount: 25, seed: "portfolio", ablations: [], splits: { train: 0.6, validation: 0.8 }, folds: 4,
  portfolio: { initialEquity: 400, riskPerTrade: 0.01, maxConcurrentPositions: 3, maxNotionalFraction: 1 },
});
// Only what the gates and the engine read.
const rows = decisions.filter(({ result }) => result.entryType !== "WAIT_FOR_CONFIRMATION" && result.setup.blockers.length === 0).map(({ time, symbol, result }) => ({
  time, symbol, result: { symbol, tier: result.tier, status: result.status, direction: result.direction, marketType: result.marketType, entryType: result.entryType, entry: result.entry, stopLoss: result.stopLoss, takeProfit1: result.takeProfit1, riskRewardT1: result.riskRewardT1, quoteVolume: result.quoteVolume, costs: result.costs, setup: { type: result.setup.type, qualityScore: result.setup.qualityScore, blockers: [] } },
}));
writeFileSync(`${rawDir}/decisions-${kind}-${slice}.json`, JSON.stringify(rows));
console.log(`${kind} ${slice}: ${rows.length} signals from ${new Date(from).toISOString().slice(0, 10)}`);
