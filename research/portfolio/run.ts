/**
 * Step 2: replay stored signals through the worker's own gates, risk engine, paper engine, ledger and breakers.
 * Usage: tsx research/portfolio/run.ts <rawDir> <base|cost2x|hold72|random|ema> <strict|reset> [until YYYY-MM-DD, for a quick look at the code, not for results]
 * Assumptions and adoption rules are fixed in docs/research/PORTFOLIO_BACKTEST.md.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { btcRegimeFromDaily, dailyFromIntraday } from "@/lib/analytics/btc-regime";
import { atrSeries } from "@/lib/analytics/volatility";
import { enter } from "@/lib/decision/enter";
import { evaluateSignal } from "@/lib/decision/gates";
import { REGIME_BARS, systemRegime } from "@/lib/decision/regime";
import { emaSeries } from "@/lib/indicators";
import { getSpotInstruments } from "@/lib/market/binance";
import { gateUsdtProvider } from "@/lib/market/futures";
import { instrumentKey, type Candle, type Instrument } from "@/lib/market/types";
import { advance, livePositions, openAccount, utcDay } from "@/lib/portfolio/engine";
import { invariantProblems } from "@/lib/portfolio/ledger";
import { markAccount, resetDrawdown } from "@/lib/portfolio/monitor";
import { performance } from "@/lib/portfolio/performance";
import { DEFAULT_CONFIG, type RiskConfig } from "@/lib/risk/config";
import { CORRELATION_BARS, relation } from "@/lib/risk/correlation";
import type { ScanResult } from "@/lib/scoring";
import { buildCostModel, DEFAULT_SLIPPAGE } from "@/lib/signals/costs";
import { saveConfig } from "@/lib/store/config";
import { all, one, openDb, run } from "@/lib/store/db";
import { fromUnits } from "@/lib/units";
import { endIndex, windowAt, type SymbolSeries } from "../backtest/data";
import { bootstrapMeanCI, seededRandom } from "../backtest/metrics";
import { load, SYMBOLS } from "../signals/bulk-data";
import { summary, type TradeRow } from "./summary";

type Kind = "spot" | "perp";
interface Signal { time: number; symbol: string; result: ScanResult }
interface Market { series: SymbolSeries; bars: Map<number, Candle>; funding: Map<number, number>; instrument: Instrument; key: string; aboveEma50: boolean[] }

const M15 = 900_000, DAY = 86_400_000;
const [rawDir, variant, mode, until] = process.argv.slice(2);
/** Published results used one strategy at three risk levels; the live profiles have since become three strategies. */
const BASE: RiskConfig = { ...DEFAULT_CONFIG, profiles: { ...DEFAULT_CONFIG.profiles, A: { riskPerTrade: 0.005, maxOpenRisk: 0.0225 } } };
const config: RiskConfig = variant === "hold72" ? { ...BASE, maxHoldHours: 72 } : BASE;
const costFactor = variant === "cost2x" ? 2 : 1;

async function instruments(): Promise<Record<Kind, Record<string, Instrument>>> {
  const file = `${rawDir}/instruments.json`;
  if (!existsSync(file)) {
    const spot = (await getSpotInstruments(SYMBOLS)).instruments;
    const perp = await gateUsdtProvider.loadUniverse();
    writeFileSync(file, JSON.stringify({ spot: Object.fromEntries(spot), perp: Object.fromEntries(perp.tickers.filter((item) => SYMBOLS.includes(item.instrument.symbol)).map((item) => [item.instrument.symbol, item.instrument])) }));
  }
  return JSON.parse(readFileSync(file, "utf8"));
}

function loadMarkets(filters: Record<Kind, Record<string, Instrument>>) {
  const markets = new Map<string, Market>();
  let start = 0, end = Infinity;
  for (const kind of ["spot", "perp"] as const) {
    const dataset = load(rawDir, kind);
    start = Math.max(start, dataset.start); end = Math.min(end, dataset.end);
    for (const [symbol, series] of dataset.series) {
      const instrument = filters[kind][symbol];
      if (!instrument?.stepSize || !instrument.tickSize) throw new Error(`No filters for ${kind} ${symbol}`);
      const closes = series.h4.map((candle) => candle.close), ema = emaSeries(closes, 50);
      markets.set(`${kind}:${symbol}`, { series, instrument, key: instrumentKey(instrument), bars: new Map(series.m15.map((bar) => [bar.openTime, bar])),
        // Settlement stamps carry a few milliseconds of jitter.
        funding: new Map(series.funding.map((event) => [Math.round(event.time / M15) * M15, event.rate])), aboveEma50: closes.map((close, i) => close > (ema[i - (closes.length - ema.length)] ?? Infinity)) });
    }
  }
  return { markets, start, end };
}

const kindOf = (signal: Signal): Kind => (signal.result.marketType === "SPOT" ? "spot" : "perp");

/** Same count, market, side, distances and order type; random asset and time inside the same tenth of the period. */
function randomize(signals: Signal[], markets: Map<string, Market>, from: number, end: number): Signal[] {
  const random = seededRandom(14), width = (end - from) / 10;
  return signals.flatMap((signal) => {
    const kind = kindOf(signal), symbol = SYMBOLS[Math.floor(random() * SYMBOLS.length)];
    const time = Math.floor((from + (Math.floor((signal.time - from) / width) + random()) * width) / M15) * M15;
    const was = markets.get(`${kind}:${signal.symbol}`)!.bars.get(signal.time - M15), now = markets.get(`${kind}:${symbol}`)!.bars.get(time - M15);
    if (!was || !now) return [];
    const scale = now.close / was.close, r = signal.result;
    return [{ time, symbol, result: { ...r, symbol, entry: r.entry * scale, stopLoss: r.stopLoss * scale, takeProfit1: r.takeProfit1 * scale } }];
  }).sort((a, b) => a.time - b.time);
}

/** Trend baseline: 4h EMA20 against EMA50, 2 ATR stop, 3 ATR target, offered every 4 hours; longs on spot, shorts on perps. */
function emaSignals(markets: Map<string, Market>, from: number, end: number): Signal[] {
  const out: Signal[] = [];
  for (let time = from; time < end; time += 16 * M15) for (const [id, { series }] of markets) {
    const short = id.startsWith("perp");
    const closes = windowAt(series.h4, time, 200).map((candle) => candle.close), h1 = windowAt(series.h1, time, 60);
    const fast = emaSeries(closes, 20).at(-1), slow = emaSeries(closes, 50).at(-1), atr = h1.length > 30 ? atrSeries(h1).at(-1) : null;
    if (!fast || !slow || !atr || fast > slow === short) continue;
    const entry = h1.at(-1)!.close, sign = short ? -1 : 1, marketType = short ? "USDT_PERPETUAL" as const : "SPOT" as const;
    out.push({ time, symbol: series.symbol, result: { symbol: series.symbol, tier: "B", status: "READY", direction: short ? "SHORT" : "LONG", marketType, entryType: "MARKET", entry, stopLoss: entry - sign * 2 * atr, takeProfit1: entry + sign * 3.01 * atr, riskRewardT1: 1.505, quoteVolume: 1, costs: buildCostModel({ marketType, side: short ? "SHORT" : "LONG" }), setup: { type: "TREND_PULLBACK", qualityScore: 0, blockers: [] } } as unknown as ScanResult });
  }
  return out;
}

async function main() {
  const { markets, start, end: last } = loadMarkets(await instruments());
  const end = until ? Date.parse(until) : last;
  const from = start + 120 * DAY;
  let signals: Signal[] = (["spot", "perp"] as const).flatMap((kind) => Array.from({ length: 8 }, (_, i) => JSON.parse(readFileSync(`${rawDir}/decisions-${kind}-${i}.json`, "utf8")) as Signal[]).flat());
  if (variant === "random") signals = randomize(signals, markets, from, end);
  if (variant === "ema") signals = emaSignals(markets, from, end);
  signals.sort((a, b) => a.time - b.time || b.result.quoteVolume - a.result.quoteVolume);

  const btc = markets.get("spot:BTCUSDT")!.series, btcDaily = dailyFromIntraday(btc.h1, 3_600_000);
  const btcKey = markets.get("spot:BTCUSDT")!.key;
  const byKey = new Map([...markets.values()].map((market) => [market.key, market]));
  const all20 = [...markets.values()];
  const db = openDb(":memory:"), profiles = Object.keys(config.profiles);
  const configId = saveConfig(db, config, from);
  for (const profile of profiles) openAccount(db, profile, config, from);
  const counts: Record<string, number> = {}, regimes = new Map<number, string>();
  let missingBars = 0, resets = 0, next = 0, day = utcDay(from);

  for (let time = from; time <= end; time += M15) {
    const live = livePositions(db);
    for (const position of live) {
      const { bars, funding } = byKey.get(position.key)!;
      const bar = bars.get(time - M15);
      if (!bar) { missingBars++; run(db, "UPDATE positions SET cursor = ? WHERE id = ?", time, position.id); continue; }
      if (position.cursor === bar.openTime) advance(db, position.id, [{ bar, mark: position.market === "futures" ? bar : null, funding: funding.get(bar.openTime) ?? null }], { barMs: M15, maintenance: config.maintenanceMargin });
    }
    const newDay = utcDay(time) !== day;
    if (live.length || newDay) for (const profile of profiles) markAccount(db, profile, config, time, { audit: newDay });
    if (newDay) { day = utcDay(time); if (mode === "reset") resets += resetDrawdown(db, time); }

    if (signals[next]?.time !== time) { while (signals[next]?.time < time) next++; if (signals[next]?.time !== time) continue; }
    const above = all20.map(({ series, aboveEma50 }) => aboveEma50[endIndex(series.h4, time)]).filter((value) => value !== undefined);
    const { regime } = systemRegime({ btcRegime: btcRegimeFromDaily(btcDaily, time), pctAboveEma50: above.length >= 5 ? above.filter(Boolean).length / above.length * 100 : null, btcH1: windowAt(btc.h1, time, REGIME_BARS + 1) });
    for (; signals[next]?.time === time; next++) {
      const signal = signals[next], market = markets.get(`${kindOf(signal)}:${signal.symbol}`)!;
      // Live, a second exchange confirms the price; history has one source, so this gate is assumed to pass.
      const gate = evaluateSignal({ ...signal.result, status: "READY" }, { regime, eligible: true, prediction: null, config });
      const first = gate.checks.find((check) => !check.ok)?.rule;
      if (first) { counts[first] = (counts[first] ?? 0) + 1; continue; }
      const bar = market.bars.get(time), before = market.bars.get(time - M15);
      if (!bar || !before) { counts.NO_PRICE = (counts.NO_PRICE ?? 0) + 1; continue; }
      const inserted = run(db, "INSERT OR IGNORE INTO signals (key, candle_close, signal_version, side, passed, gates, plan, created_at) VALUES (?, ?, 'backtest', ?, 1, '[]', '{}', ?)", market.key, time, gate.plan!.side, time);
      if (inserted.changes === 0) continue; // two random draws on one candle
      const id = Number(inserted.lastInsertRowid);
      regimes.set(id, regime);
      const history = (key: string) => windowAt(byKey.get(key)!.series.h1, time, CORRELATION_BARS + 1);
      const fee = signal.result.costs!.feeRatePerSide;
      // The three profiles usually ask about the same pairs.
      const known = new Map<string, ReturnType<typeof relation>>();
      const related = (a: string, b: string) => { const id = `${a} ${b}`; if (!known.has(id)) known.set(id, relation(history(a), history(b))); return known.get(id)!; };
      for (const profile of profiles) {
        const { action, checks } = enter(db, { profile, signalId: id, key: market.key, instrument: market.instrument, plan: gate.plan!, config, configId, now: time, quote: { open: bar.open, volume: before.volume, slippage: DEFAULT_SLIPPAGE * costFactor },
          fees: { taker: fee * costFactor, maker: (market.instrument.marketType === "SPOT" ? fee : Math.min(fee, 0.0002)) * costFactor }, relationTo: (key) => related(market.key, key), btc: (key) => related(key, btcKey), blocks: [], cursor: time });
        if (profile === "B") { const rule = action === "ENTER" ? "ENTERED" : checks.find((check) => !check.ok)?.rule ?? action; counts[rule] = (counts[rule] ?? 0) + 1; }
      }
    }
  }

  const span = end - from, split = (time: number) => (time < from + 0.6 * span ? "train" : time < from + 0.8 * span ? "validation" : "test");
  const report: Record<string, unknown> = { variant, mode, from: new Date(from).toISOString(), end: new Date(end).toISOString(), signals: signals.length, firstFailedRuleB: counts, missingBars, drawdownResets: resets };
  for (const profile of profiles) {
    const problems = invariantProblems(db, profile);
    if (problems.length) throw new Error(`${profile}: ${problems.join("; ")}`);
    const rows = all<{ signal_id: number; key: string; market: string; side: string; setup: string; exit_reason: string; opened_at: number; closed_at: number; net: number; risk: number; value: number }>(db, `SELECT d.signal_id, p.key, p.market, p.side, p.setup, p.exit_reason, p.opened_at, p.closed_at, p.pnl - p.fees + p.funding AS net, p.actual_risk AS risk, p.entry * p.order_qty AS value
      FROM positions p JOIN decisions d ON d.id = p.decision_id WHERE p.profile = ? AND p.status IN ('CLOSED','LIQUIDATED') ORDER BY p.closed_at`, profile);
    const trades: TradeRow[] = rows.map((row) => ({ r: row.net / row.risk, net: fromUnits(row.net), pct: fromUnits(row.net) / row.value * 100, openedAt: row.opened_at, holdHours: (row.closed_at - row.opened_at) / 3_600_000, split: split(row.opened_at), market: row.market, side: row.side, setup: row.setup, exit: row.exit_reason, symbol: row.key.split(":").at(-1)!, regime: regimes.get(row.signal_id)!, year: new Date(row.opened_at).getUTCFullYear().toString(), month: new Date(row.opened_at).toISOString().slice(0, 7) }));
    const equity = all<{ equity: number }>(db, "SELECT equity FROM (SELECT MAX(time) AS time, equity FROM equity WHERE profile = ? GROUP BY time / 86400000) ORDER BY time", profile).map((row) => row.equity);
    const returns = equity.slice(1).map((value, i) => value / equity[i] - 1), mean = returns.reduce((a, b) => a + b, 0) / returns.length;
    const deviation = Math.sqrt(returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / returns.length);
    const halted = one<{ since: number }>(db, "SELECT since FROM breakers WHERE profile = ? AND kind = 'DRAWDOWN' ORDER BY id LIMIT 1", profile);
    report[profile] = { ...performance(db, profile), returnPct: (equity.at(-1)! / equity[0] - 1) * 100, sharpe: deviation > 0 ? mean / deviation * Math.sqrt(365) : null, firstDrawdownHalt: halted ? new Date(halted.since).toISOString().slice(0, 10) : null, ...summary(trades, bootstrapMeanCI) };
    if (profile === "B") writeFileSync(`${rawDir}/trades-${variant}-${mode}.json`, JSON.stringify(trades));
  }
  mkdirSync("research/artifacts", { recursive: true });
  writeFileSync(`research/artifacts/portfolio-${variant}-${mode}.json`, `${JSON.stringify(report, null, 1)}\n`);
  const b = report.B as ReturnType<typeof performance> & ReturnType<typeof summary> & { returnPct: number; firstDrawdownHalt: string | null };
  console.log(`${variant} ${mode}: B n=${b.trades} avgR=${b.averageR?.toFixed(3)} CI=[${b.ciR?.low.toFixed(3)}, ${b.ciR?.high.toFixed(3)}] PF=${b.profitFactor?.toFixed(2)} ret=${b.returnPct.toFixed(1)}% DD=${(b.maxDrawdown * 100).toFixed(1)}% halt=${b.firstDrawdownHalt}`);
}
main().catch((error) => { console.error(error); process.exit(1); });
