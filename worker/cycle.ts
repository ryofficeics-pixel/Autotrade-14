import { enter } from "@/lib/decision/enter";
import { evaluateSignal, type GateResult } from "@/lib/decision/gates";
import { configFor } from "@/lib/decision/strategies";
import { systemRegime } from "@/lib/decision/regime";
import { errorMessage } from "@/lib/market/http";
import type { Command } from "@/lib/paper/commands";
import { instrumentKey, type Candle, type Instrument } from "@/lib/market/types";
import { advance, cancelOrder, closeNow, livePositions, openAccount, utcDay, type Position } from "@/lib/portfolio/engine";
import { clearBreakers, entryBlocks, markAccount, resetDrawdown, trip } from "@/lib/portfolio/monitor";
import { relation, type Relation } from "@/lib/risk/correlation";
import type { RiskConfig } from "@/lib/risk/config";
import type { ScanResult } from "@/lib/scoring";
import { activeConfig, saveConfig } from "@/lib/store/config";
import { all, getMeta, logEvent, one, run, setMeta, transaction, type Db } from "@/lib/store/db";
import type { UniverseRow } from "@/lib/universe/select";
import type { MarketPort } from "./market";

export const MINUTE = 60_000, SLOT = 15 * MINUTE, DAY = 86_400_000;
const MAX_CLOCK_SKEW = 1_000, GAP_PATIENCE = 10 * MINUTE, LIVE_LAG = 5 * MINUTE;
const BTC_KEY = "BINANCE:SPOT:BTCUSDT";

export const profiles = (config: RiskConfig) => Object.keys(config.profiles);

function unhealthy(db: Db, now: number, code: string, detail: string): void {
  setMeta(db, "unhealthy_at", String(now));
  logEvent(db, now, "error", code, detail);
}

/** Called once per process start. Breakers persist; frequent restarts trip their own. */
export function boot(db: Db, now: number): void {
  const { config } = activeConfig(db, now);
  for (const profile of profiles(config)) openAccount(db, profile, config, now);
  logEvent(db, now, "info", "START");
  const starts = one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM events WHERE code = 'START' AND time > ?", now - SLOT)!.n;
  if (starts >= 3) trip(db, "*", "RESTART_LOOP", `${starts} starts in 15 minutes`, now);
}

/** Every minute: apply finished 1m bars to live trades, then funding, stops, equity and breakers follow. Also the recovery path. */
export async function minute(db: Db, market: MarketPort): Promise<void> {
  const { config } = activeConfig(db, market.now());
  try {
    const before = market.now();
    const server = await market.serverTime();
    const after = market.now();
    const skew = server < before ? before - server : server > after ? server - after : 0;
    if (skew > MAX_CLOCK_SKEW) unhealthy(db, after, "CLOCK_SKEW", `${skew} ms from the exchange`);
  } catch (error) { unhealthy(db, market.now(), "TIME_UNAVAILABLE", errorMessage(error)); }

  // Three profiles usually hold the same instrument from the same minute: fetch each window once.
  const windows = new Map<string, Promise<Awaited<ReturnType<MarketPort["minuteBars"]>>>>();
  for (const position of livePositions(db).filter((item) => item.status !== "NEEDS_REVIEW")) {
    const id = `${position.key}@${position.cursor}`;
    try {
      if (!windows.has(id)) windows.set(id, market.minuteBars(JSON.parse(position.instrument) as Instrument, position.cursor));
      const bars = await windows.get(id)!;
      const now = market.now();
      const updated = advance(db, position.id, bars, { barMs: MINUTE, maintenance: config.maintenanceMargin, recovered: (time) => now - time > LIVE_LAG });
      if (updated.status !== position.status) logEvent(db, now, "info", `POSITION_${updated.status}`, `${updated.profile} ${updated.key} ${updated.exit_reason ?? ""}`.trim());
      if ((updated.status === "OPEN" || updated.status === "PENDING") && now - updated.cursor > GAP_PATIENCE) missingBars(db, updated, now);
    } catch (error) { unhealthy(db, market.now(), "PRICE_FAILED", `${position.key}: ${errorMessage(error)}`); }
  }
  const now = market.now();
  for (const profile of profiles(config)) markAccount(db, profile, configFor(config, profile), now);
  setMeta(db, "heartbeat", String(now));
}

/** The source answers but has no bar for a past minute: the path of the price is unknown. */
function missingBars(db: Db, position: Position, now: number): void {
  const detail = `${position.profile} ${position.key}: no 1m bar at ${new Date(position.cursor).toISOString()}`;
  if (position.status === "PENDING") cancelOrder(db, position.id, "price history missing", now);
  else run(db, "UPDATE positions SET status = 'NEEDS_REVIEW' WHERE id = ?", position.id);
  logEvent(db, now, "error", "MISSING_BARS", detail);
}

/** Once per UTC day. A failed market keeps yesterday's list, which `todaysUniverse` accepts for one more day. */
export async function refreshUniverse(db: Db, market: MarketPort): Promise<void> {
  const { config } = activeConfig(db, market.now());
  const day = utcDay(market.now());
  for (const [name, notional] of [["spot", config.capital.spot * config.maxWalletShare], ["futures", config.capital.futures * config.maxWalletShare * config.leverage]] as const) {
    if (one(db, "SELECT key FROM universe WHERE day = ? AND market = ? LIMIT 1", day, name)) continue;
    try {
      const rows = await market.universe(name, notional, onGate(db, market.now()) ? "gate" : "auto");
      if (!rows.some((row) => row.rank !== null)) throw new Error("no eligible instrument");
      transaction(db, () => rows.forEach((row) => insertUniverse(db, day, name, row)));
      logEvent(db, market.now(), "info", "UNIVERSE", `${name}: ${rows.filter((row) => row.rank !== null).length} of ${rows.length} eligible`);
    } catch (error) { logEvent(db, market.now(), "error", "UNIVERSE_FAILED", `${name}: ${errorMessage(error)}`); }
  }
}

const GATE_UNTIL = "futures_gate_until", GATE_FOR = 7 * DAY, FAILURES = 3;
const onGate = (db: Db, now: number) => now < Number(getMeta(db, GATE_UNTIL) ?? 0);

/**
 * Every minute while today's futures come from Binance. After three failures in a row they are replaced by Gate's, for a week:
 * otherwise every futures strategy would miss its data until tomorrow. Open positions stay on their own exchange.
 */
export async function checkFutures(db: Db, market: MarketPort): Promise<void> {
  const latest = one<{ day: string }>(db, "SELECT MAX(day) AS day FROM universe WHERE market = 'futures' AND key LIKE 'BINANCE:%' AND day = (SELECT MAX(day) FROM universe WHERE market = 'futures')");
  if (!latest?.day) return;
  let reason: string;
  try { await market.binanceFutures(); setMeta(db, "futures_failures", "0"); return; }
  catch (error) { reason = errorMessage(error); }
  const failures = Number(getMeta(db, "futures_failures") ?? 0) + 1;
  setMeta(db, "futures_failures", String(failures % FAILURES));
  if (failures < FAILURES) return;
  try {
    const { config } = activeConfig(db, market.now());
    const rows = await market.universe("futures", config.capital.futures * config.maxWalletShare * config.leverage, "gate");
    const eligible = rows.filter((row) => row.rank !== null).length;
    if (eligible === 0) throw new Error("no eligible instrument on Gate");
    const now = market.now(), day = utcDay(now);
    transaction(db, () => {
      run(db, "DELETE FROM universe WHERE market = 'futures' AND day = ?", day);
      rows.forEach((row) => insertUniverse(db, day, "futures", row));
      setMeta(db, GATE_UNTIL, String(now + GATE_FOR));
    });
    logEvent(db, now, "warn", "FUTURES_SOURCE", `Binance futures unreachable (${reason}); using Gate for 7 days, ${eligible} eligible`);
  } catch (error) { logEvent(db, market.now(), "error", "FUTURES_SOURCE_FAILED", `Binance: ${reason}; Gate: ${errorMessage(error)}`); }
}

const insertUniverse = (db: Db, day: string, market: string, row: UniverseRow) =>
  run(db, "INSERT OR IGNORE INTO universe VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", day, instrumentKey(row.instrument), market, row.rank, row.quoteVolume, row.spreadBps, row.depth, row.reason, JSON.stringify(row.instrument));

export function todaysUniverse(db: Db, now: number): Set<string> {
  const rows = all<{ key: string }>(db, `SELECT u.key FROM universe u JOIN (SELECT market, MAX(day) AS day FROM universe WHERE day >= ? GROUP BY market) latest
    ON u.market = latest.market AND u.day = latest.day WHERE u.rank IS NOT NULL`, utcDay(now - DAY));
  return new Set(rows.map((row) => row.key));
}

/** Profile C's decision cycle for the 15m candle that closed at `slot`. Stored under that candle, so it runs at most once. */
export async function decide(db: Db, market: MarketPort, slot: number, sleep: (ms: number) => Promise<unknown> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))): Promise<void> {
  if (one(db, "SELECT candle_close FROM scans WHERE candle_close = ?", slot)) return;
  const started = market.now();
  const active = activeConfig(db, started), configId = active.id, config = configFor(active.config, "C");
  const universe = todaysUniverse(db, started);
  if (universe.size === 0) return unhealthy(db, started, "NO_UNIVERSE", "no universe from today or yesterday");

  let scan, btcH1: Candle[] | null;
  try {
    [scan, btcH1] = await Promise.all([
      market.scan(universe, (key, { m15 }, openInterest) => transaction(db, () => {
        for (const c of m15) run(db, "INSERT OR IGNORE INTO candles VALUES (?, '15m', ?, ?, ?, ?, ?, ?, ?, ?)", key, c.openTime, c.open, c.high, c.low, c.close, c.volume, c.quoteVolume ?? null, c.takerBuyVolume ?? null);
        for (const point of openInterest ?? []) run(db, "INSERT OR IGNORE INTO open_interest VALUES (?, ?, ?)", key, point.time, point.openInterestValue);
      })),
      market.btcHourly().catch(() => null),
    ]);
  } catch (error) { return unhealthy(db, market.now(), "SCAN_FAILED", errorMessage(error)); }
  if (scan.results.length < scan.deepScanCount / 2) unhealthy(db, market.now(), "SCAN_DEGRADED", `${scan.failedScanCount} of ${scan.deepScanCount} instruments failed`);

  const { regime, reason } = systemRegime({ btcRegime: scan.btcRegime ?? null, pctAboveEma50: scan.breadth?.sample.pctAboveEma50 ?? null, btcH1 });
  const outcome: Record<string, number> = {};
  const signals: Array<{ id: number; result: ScanResult; gate: GateResult }> = [];
  const now = market.now();
  transaction(db, () => {
    for (const result of scan.results) {
      const gate = evaluateSignal(result, { regime, eligible: !!result.instrument && universe.has(instrumentKey(result.instrument)), prediction: null, config });
      if (gate.plan) {
        const futures = result.marketType === "USDT_PERPETUAL";
        gate.checks.push({ rule: "FUTURES_ONLY", ok: futures, observed: futures ? "futures" : "spot", limit: "profile C trades futures" });
        gate.passed &&= futures;
      }
      const first = gate.checks.find((item) => !item.ok)?.rule ?? "PASSED";
      outcome[first] = (outcome[first] ?? 0) + 1;
      if (!gate.plan) continue; // counted above; most instruments have no setup
      const id = Number(run(db, "INSERT INTO signals (key, candle_close, signal_version, side, passed, gates, plan, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        instrumentKey(result.instrument!), slot, result.signalVersion!, gate.plan.side, gate.passed ? 1 : 0, JSON.stringify(gate.checks), JSON.stringify(gate.plan), now).lastInsertRowid);
      if (gate.passed) signals.push({ id, result, gate });
    }
    run(db, "INSERT INTO scans VALUES (?, ?, ?, ?, ?, ?, ?)", slot, now, now - started, regime, scan.results.length, scan.failedScanCount,
      JSON.stringify({ reason, outcome, provider: scan.futuresProvider, failures: scan.failures.slice(0, 50), sources: Object.fromEntries(Object.entries(scan.sourceHealth).map(([name, status]) => [name, status?.state])) }));
  });

  // Without calibrated probabilities there is no EV to rank by; the spec's tie-break is liquidity.
  signals.sort((a, b) => b.result.quoteVolume - a.result.quoteVolume);
  const hourly = new Map<string, Promise<Candle[] | null>>();
  const hours = (instrument: Instrument) => {
    const key = instrumentKey(instrument);
    if (!hourly.has(key)) hourly.set(key, market.hourly(instrument).catch(() => null));
    return hourly.get(key)!;
  };
  for (const { id, result, gate } of signals) {
    const instrument = result.instrument!, key = instrumentKey(instrument);
    const held = livePositions(db).map((position) => ({ key: position.key, instrument: JSON.parse(position.instrument) as Instrument }));
    const own = await hours(instrument);
    const series = new Map<string, Candle[] | null>([[key, own], [BTC_KEY, btcH1]]);
    for (const item of held) if (!series.has(item.key)) series.set(item.key, await hours(item.instrument));
    const between = (a: string, b: string): Relation | null => { const x = series.get(a), y = series.get(b); return x && y ? relation(x, y) : null; };
    try {
      // Fills happen at the earliest one second after the decision, at the price seen then.
      await sleep(Math.max(0, now + 1_000 - market.now()));
      const book = await market.book(instrument);
      const at = market.now();
      const blocks = [...entryBlocks(db, at), ...(at - slot > SLOT / 3 ? ["DECISION_TOO_OLD"] : [])];
      const cursor = Math.floor(at / MINUTE) * MINUTE + (gate.plan!.type === "LIMIT" ? MINUTE : 0);
      const fee = result.costs!.feeRatePerSide;
      const { action } = enter(db, { profile: "C", signalId: id, key, instrument, plan: gate.plan!, config, configId, now: at, quote: { book }, fees: { taker: fee, maker: instrument.marketType === "SPOT" ? fee : Math.min(fee, 0.0002) }, relationTo: (other) => between(key, other), btc: (other) => between(other, BTC_KEY), blocks, cursor });
      if (action === "ENTER") logEvent(db, at, "info", "ENTRY", `C ${gate.plan!.side} ${key} ${gate.plan!.type}`);
    } catch (error) { logEvent(db, market.now(), "warn", "QUOTE_FAILED", `${key}: ${errorMessage(error)}`); }
  }
}

/** Operator commands written by the web process. Each runs once and stores its result. */
export async function runCommands(db: Db, market: MarketPort): Promise<void> {
  for (const row of all<{ id: number; command: Command; params: string }>(db, "SELECT id, command, params FROM commands WHERE done_at IS NULL ORDER BY id")) {
    let result: string;
    try { result = await execute(db, market, row.command, JSON.parse(row.params)); } catch (error) { result = `failed: ${errorMessage(error)}`; }
    const now = market.now();
    transaction(db, () => { run(db, "UPDATE commands SET done_at = ?, result = ? WHERE id = ?", now, result, row.id); logEvent(db, now, "warn", `COMMAND_${row.command}`, result); });
  }
}

async function execute(db: Db, market: MarketPort, command: Command, params: Record<string, unknown>): Promise<string> {
  const now = market.now();
  switch (command) {
    case "KILL": trip(db, "*", "KILL_SWITCH", "operator", now); return "entries blocked";
    case "CLOSE_ALL": {
      trip(db, "*", "KILL_SWITCH", "operator closed all", now);
      const failures: string[] = [];
      let closed = 0;
      for (const position of livePositions(db)) {
        try {
          const book = await market.book(JSON.parse(position.instrument) as Instrument);
          closeNow(db, position.id, position.side === "LONG" ? book.bids[0][0] : book.asks[0][0], market.now());
          closed++;
        } catch (error) { failures.push(`${position.profile} ${position.key}: ${errorMessage(error)}`); }
      }
      return `closed ${closed}${failures.length ? `; NOT closed: ${failures.join("; ")}` : ""}`;
    }
    // An invariant that is still broken trips again on the next minute.
    case "RESUME": return `cleared ${clearBreakers(db, ["KILL_SWITCH", "RESTART_LOOP", "INVARIANT"], now)} blocks`;
    case "RESET_DRAWDOWN": return `cleared ${resetDrawdown(db, now)} drawdown halts`;
    case "SET_CONFIG": return `config version ${saveConfig(db, params.config, now)} applies to new entries`;
    case "SKIP_GAP": {
      const cursor = Math.floor(now / MINUTE) * MINUTE;
      const changes = run(db, "UPDATE positions SET status = 'OPEN', cursor = ?, recovered = 1 WHERE id = ? AND status = 'NEEDS_REVIEW'", cursor, Number(params.id)).changes;
      if (!changes) throw new Error("no such position under review");
      return `position ${params.id} continues from ${new Date(cursor).toISOString()}`;
    }
    default: throw new Error(`unknown command ${String(command)}`);
  }
}

