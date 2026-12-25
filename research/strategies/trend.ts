/**
 * Donchian trend ensemble after Zarattini, Pagani & Barbon (2025). Rules were fixed in docs/research/DAILY_TREND.md first.
 * Usage: tsx research/strategies/trend.ts <all.json>   (from fetch-daily.py)
 */
import { backtest, PERP_COSTS, SPOT_COSTS, summarize, targetWeights, type BacktestResult, type CostAssumptions, type Panel, type StrategyParams, type WeightFn } from "../../lib/strategies/extreme";
import { loadPanel } from "./search";

const LOOKBACKS = [5, 10, 20, 30, 60, 90, 150, 250, 360];
const TARGET_VOL = 0.25, MAX_WEIGHT = 2, REBALANCE_BAND = 0.2;
/** Wrapped or staked copies of a coin that is already in the list. */
const WRAPPED = new Set(["WBTCUSDT", "WBETHUSDT", "BNSOLUSDT", "BETHUSDT"]);

/** Position (1, 0, -1) after each close for one lookback. A missing day flattens it and restarts the window. */
export function positions(close: ArrayLike<number>, n: number, longShort: boolean): Int8Array {
  const out = new Int8Array(close.length);
  let position = 0, stop = 0, run = 0;
  for (let t = 0; t < close.length; t++) {
    if (!Number.isFinite(close[t])) { run = 0; position = 0; continue; }
    if (++run < n) continue;
    let up = -Infinity, down = Infinity;
    for (let i = t - n + 1; i <= t; i++) { up = Math.max(up, close[i]); down = Math.min(down, close[i]); }
    const middle = (up + down) / 2;
    if ((position === 1 && close[t] <= stop) || (position === -1 && close[t] >= stop)) position = 0;
    if (position === 0 && up > down) {
      if (close[t] === up) { position = 1; stop = middle; }
      else if (longShort && close[t] === down) { position = -1; stop = middle; }
    }
    // The stop used tomorrow: it only ever tightens.
    if (position === 1) stop = Math.max(stop, middle);
    else if (position === -1) stop = Math.min(stop, middle);
    out[t] = position;
  }
  return out;
}

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];

interface Asset { net: Int8Array; annualVol: Float64Array; medianVolume: Float64Array; medianMove: Float64Array; age: Int32Array; entries: Int32Array }

function prepare(panel: Panel, longShort: boolean): Array<Asset | null> {
  return panel.symbols.map((symbol, s) => {
    if (WRAPPED.has(symbol)) return null;
    const close = panel.close[s], days = close.length;
    const make = () => new Float64Array(days).fill(NaN);
    const asset: Asset = { net: new Int8Array(days), annualVol: make(), medianVolume: make(), medianMove: make(), age: new Int32Array(days), entries: new Int32Array(days) };
    for (const n of LOOKBACKS) {
      const p = positions(close, n, longShort);
      for (let t = 0; t < days; t++) { asset.net[t] += p[t]; if (p[t] !== 0 && p[t] !== (t ? p[t - 1] : 0)) asset.entries[t]++; }
    }
    for (let t = 0; t < days; t++) {
      asset.age[t] = Number.isFinite(close[t]) ? (t ? asset.age[t - 1] : 0) + 1 : 0;
      if (asset.age[t] < 91) continue;
      const r: number[] = [];
      for (let i = t - 89; i <= t; i++) r.push(close[i] / close[i - 1] - 1);
      const m = r.reduce((a, b) => a + b, 0) / 90;
      asset.annualVol[t] = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / 89 * 365);
      asset.medianVolume[t] = median(Array.from(panel.quoteVolume[s].subarray(t - 29, t + 1)));
      asset.medianMove[t] = median(r.slice(-30).map(Math.abs));
    }
    return asset;
  });
}

interface Variant { name: string; size: number; longShort: boolean; costs: CostAssumptions; capital?: number; without?: string }
const MIN_ORDER = 5;

/** Weights for one run. `count` receives the ensemble entries taken, one per model and asset. */
function rule(panel: Panel, assets: Array<Asset | null>, variant: Variant, count: { trades: number; symbols: Set<string>; blocked: number }, equity: () => number): WeightFn {
  let members = new Set<number>(), month = -1;
  const signal = new Map<number, number>();
  return (_, d, current) => {
    const tomorrow = new Date(panel.dates[d] + 86_400_000).getUTCMonth();
    if (tomorrow !== month) {
      month = tomorrow;
      members = new Set(assets.flatMap((a, s) => a && panel.symbols[s] !== variant.without && a.age[d] >= 365 && a.medianVolume[d] >= 2_000_000 && a.medianMove[d] >= 0.005 ? [[s, a.medianVolume[d]]] : [])
        .sort((a, b) => b[1] - a[1]).slice(0, variant.size).map(([s]) => s));
      for (const s of members) count.symbols.add(panel.symbols[s]);
    }
    for (const s of members) { const a = assets[s]!; if (!(a.medianVolume[d] >= 1_000_000 && a.medianMove[d] >= 0.005)) members.delete(s); }
    const target = new Map<number, number>();
    for (const s of members) {
      const a = assets[s]!;
      let weight = Math.min(TARGET_VOL / a.annualVol[d], MAX_WEIGHT) * a.net[d] / LOOKBACKS.length / variant.size;
      const held = current.get(s) ?? 0;
      if (signal.get(s) === a.net[d] && held !== 0 && Math.abs(weight - held) <= REBALANCE_BAND * Math.abs(held)) weight = held;
      if (weight !== 0) target.set(s, weight);
      count.trades += a.entries[d];
    }
    signal.clear();
    for (const s of members) signal.set(s, assets[s]!.net[d]);
    if (!variant.longShort) {
      const total = [...target.values()].reduce((a, b) => a + b, 0);
      if (total > 1) for (const [s, w] of target) target.set(s, w / total);
    }
    if (variant.capital) {
      const value = variant.capital * equity();
      for (const s of new Set([...target.keys(), ...current.keys()])) {
        const held = current.get(s) ?? 0, change = Math.abs((target.get(s) ?? 0) - held) * value;
        if (change > 1e-6 && change < MIN_ORDER) { count.blocked++; if (held) target.set(s, held); else target.delete(s); }
      }
    }
    return target;
  };
}

const BASE: StrategyParams = { family: "BTC_TREND", universeSize: 1, minHistory: 60, lookback: 100, skip: 0, holdings: 1, rebalanceDays: 1, absoluteFilter: false, btcFilter: 0, inverseVol: false, longShort: false };

/** 95% interval of the mean daily return, resampling 20-day blocks. */
function blockCi(r: number[], block = 20, rounds = 4000): [number, number] {
  let seed = 14;
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const means = Array.from({ length: rounds }, () => {
    let sum = 0, n = 0;
    while (n < r.length) { const start = Math.floor(random() * r.length); for (let i = 0; i < block && n < r.length; i++, n++) sum += r[(start + i) % r.length]; }
    return sum / n;
  }).sort((a, b) => a - b);
  return [means[Math.floor(rounds * 0.025)], means[Math.floor(rounds * 0.975)]];
}

function report(name: string, result: BacktestResult, extra = "") {
  const s = summarize(result), r = result.dailyReturns, ci = blockCi(r);
  const gain = r.filter((x) => x > 0).reduce((a, b) => a + b, 0), loss = -r.filter((x) => x < 0).reduce((a, b) => a + b, 0);
  console.log(`${name.padEnd(30)} ret ${(s.totalReturn * 100).toFixed(1)}% CAGR ${(s.cagr * 100).toFixed(1)}% vol ${(s.volatility * 100).toFixed(1)}% Sharpe ${s.sharpe.toFixed(2)} DD ${(s.maxDrawdown * 100).toFixed(1)}% PF ${(gain / loss).toFixed(2)} exp ${s.avgExposure.toFixed(2)} meanCI/yr [${ci.map((x) => (x * 36500).toFixed(1)).join(", ")}]% ${extra}`);
}

if (process.argv[1]?.endsWith("trend.ts")) {
  const panel = loadPanel(process.argv[2]);
  const assets = { long: prepare(panel, false), both: prepare(panel, true) };
  const run = (variant: Variant, from: number, to: number) => {
    const count = { trades: 0, symbols: new Set<string>(), blocked: 0 };
    let result: BacktestResult | null = null;
    // The engine reports equity only at the end, so the 200 USDT account is sized from its starting capital.
    result = backtest(panel, BASE, variant.costs, from, to, rule(panel, variant.longShort ? assets.both : assets.long, variant, count, () => 1));
    return { result, count };
  };
  const twice = (c: CostAssumptions): CostAssumptions => ({ tradeCost: c.tradeCost * 2, longFundingPerDay: c.longFundingPerDay * 2 });
  const variants: Variant[] = [
    { name: "LO20", size: 20, longShort: false, costs: SPOT_COSTS },
    { name: "LO5-200", size: 5, longShort: false, costs: SPOT_COSTS, capital: 200 },
    { name: "LS20", size: 20, longShort: true, costs: PERP_COSTS },
    { name: "LS5-200", size: 5, longShort: true, costs: PERP_COSTS, capital: 200 },
  ];
  // The engine decides at the close of `from` and trades at the next open.
  for (const [period, from, to] of [["replication 2019-01 to 2025-03-19", Date.UTC(2018, 11, 31), Date.UTC(2025, 2, 20)], ["TEST 2025-03-20 to 2026-12-24", Date.UTC(2025, 2, 19), Date.UTC(2100, 0, 1)]] as const) {
    console.log(`\n== ${period}`);
    for (const variant of variants) {
      const { result, count } = run(variant, from, to);
      report(variant.name, result, `trades ${count.trades}, assets ${count.symbols.size}${variant.capital ? `, orders below $5: ${count.blocked}` : ""}`);
      report(`${variant.name} 2x cost`, run({ ...variant, costs: twice(variant.costs) }, from, to).result);
      if (period.startsWith("TEST")) {
        const without = [...count.symbols].map((symbol) => ({ symbol, result: run({ ...variant, without: symbol }, from, to).result })).sort((a, b) => a.result.equity.at(-1)! - b.result.equity.at(-1)!)[0];
        report(`${variant.name} without ${without.symbol}`, without.result);
        if (variant.name === "LO20") console.log("   universe:", [...count.symbols].join(" "));
      }
    }
    report("BTC hold", backtest(panel, { ...BASE, family: "BTC_HOLD" }, SPOT_COSTS, from, to, (p, d, now) => now.size ? now : targetWeights(p, d, { ...BASE, family: "BTC_HOLD" }, p.symbols.indexOf("BTCUSDT"))));
    report("BTC SMA100 long/cash", backtest(panel, BASE, SPOT_COSTS, from, to));
    report("Equal weight top 20, weekly", backtest(panel, { ...BASE, family: "EQUAL_WEIGHT", universeSize: 20, rebalanceDays: 7 }, SPOT_COSTS, from, to));
  }
}
