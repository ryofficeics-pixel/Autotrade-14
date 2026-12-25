import { beforeEach, describe, expect, it } from "vitest";
import type { Book } from "@/lib/market/book";
import type { MinuteBar } from "@/lib/market/minute-bars";
import type { Candle, Instrument } from "@/lib/market/types";
import { livePositions, type Position } from "@/lib/portfolio/engine";
import { invariantProblems } from "@/lib/portfolio/ledger";
import { activeBreakers, entryBlocks } from "@/lib/portfolio/monitor";
import type { ScanResponseBody } from "@/lib/scan/run-scan";
import { buildCostModel } from "@/lib/signals/costs";
import { all, one, openDb, run, type Db } from "@/lib/store/db";
import { DEFAULT_CONFIG } from "@/lib/risk/config";
import { boot, decide, minute, MINUTE, refreshUniverse, runCommands, SLOT, todaysUniverse } from "@/worker/cycle";
import type { MarketPort } from "@/worker/market";

const HOUR = 3_600_000;
const SLOT_TIME = Date.UTC(2026, 0, 5, 12, 0);
const X: Instrument = { exchange: "BINANCE", marketType: "SPOT", symbol: "XUSDT", nativeSymbol: "XUSDT", baseAsset: "X", quoteAsset: "USDT", settleAsset: null, status: "TRADING", contractType: null, tickSize: 0.01, stepSize: 0.001, minQty: 0.001, minNotional: 5, contractSize: null, listingTime: null, deliveryTime: null };
const wave = (seed: number, bars = 2161): Candle[] => Array.from({ length: bars }, (_, i) => {
  const close = 100 * (1 + 0.004 * Math.sin(i / seed));
  const spread = 0.002 * (1 + 0.5 * Math.sin(i / 50));
  return { openTime: SLOT_TIME - (bars - i) * HOUR, open: close, high: close * (1 + spread), low: close * (1 - spread), close, volume: 1, closeTime: SLOT_TIME - (bars - i - 1) * HOUR - 1 };
});

class FakeMarket implements MarketPort {
  time = SLOT_TIME + 5_000;
  price = 100;
  skew = 0;
  fail = new Set<string>();
  bars: (open: number) => MinuteBar | null = (openTime) => ({ bar: { openTime, open: this.price, high: this.price, low: this.price, close: this.price, volume: 1e5, closeTime: openTime + MINUTE - 1 }, mark: null, funding: null });
  calls: string[] = [];
  call(name: string) { this.calls.push(name); if (this.fail.has(name)) throw new Error(`${name} down`); }
  now = () => this.time;
  async serverTime() { this.call("time"); return this.time + this.skew; }
  async universe(market: "spot" | "futures") { this.call("universe"); return [{ instrument: market === "spot" ? X : { ...X, marketType: "USDT_PERPETUAL" as const }, rank: 1, quoteVolume: 1e7, spreadBps: 1, depth: 1e6, reason: null }]; }
  async scan(_: ReadonlySet<string>, onCandles?: Parameters<MarketPort["scan"]>[1]) {
    this.call("scan");
    onCandles?.("BINANCE:SPOT:XUSDT", { m15: [{ openTime: SLOT_TIME - SLOT, open: 100, high: 100, low: 100, close: 100, volume: 1, closeTime: SLOT_TIME - 1 }] }, null);
    const result = { symbol: "XUSDT", signalVersion: "v", tier: "A", status: "READY", direction: "LONG", marketType: "SPOT", entryType: "MARKET", entry: 100, stopLoss: 95, takeProfit1: 110, riskRewardT1: 2, quoteVolume: 1e7, instrument: X, setup: { type: "BREAKOUT_CONTINUATION", qualityScore: 80, blockers: [] }, costs: buildCostModel({ marketType: "SPOT", side: "LONG" }) };
    return { results: [result], deepScanCount: 1, failedScanCount: 0, failures: [], sourceHealth: {}, futuresProvider: null, btcRegime: { aboveSma100: true, close: 1, sma100: 1, asOf: 0 }, breadth: { sample: { pctAboveEma50: 60 } } } as unknown as ScanResponseBody;
  }
  async btcHourly() { this.call("btc"); return wave(7); }
  async hourly() { this.call("hourly"); return wave(5, 721); }
  async book(): Promise<Book> { this.call("book"); return { bids: [[this.price - 0.01, 1e5]], asks: [[this.price + 0.01, 1e5]], time: this.time }; }
  async minuteBars(_: Instrument, since: number) {
    this.call("bars");
    const out: MinuteBar[] = [];
    for (let open = since; open + MINUTE <= this.time; open += MINUTE) { const bar = this.bars(open); if (!bar) break; out.push(bar); }
    return out;
  }
}

let db: Db, market: FakeMarket;
const sleep = async (ms: number) => { market.time += ms; };
const cycle = (slot = SLOT_TIME) => decide(db, market, slot, sleep);
const positions = () => all<Position>(db, "SELECT * FROM positions ORDER BY id");
const sound = () => { for (const profile of ["A", "B", "C"]) expect(invariantProblems(db, profile)).toEqual([]); };
const command = (name: string, params = {}) => { run(db, "INSERT INTO commands (command, params, note, created_at) VALUES (?, ?, '', ?)", name, JSON.stringify(params), market.time); return runCommands(db, market); };

beforeEach(async () => { db = openDb(":memory:"); market = new FakeMarket(); boot(db, market.time - HOUR); await refreshUniverse(db, market); });

describe("decision cycle", () => {
  it("enters once per profile, sized by its risk, and stores signal, decisions and candles", async () => {
    await cycle();
    expect(positions().map((p) => [p.profile, p.status])).toEqual([["A", "OPEN"], ["B", "OPEN"], ["C", "OPEN"]]);
    const [a, b, c] = positions().map((p) => p.actual_risk);
    expect(b / a).toBeCloseTo(1.5, 1);
    expect(c).toBeGreaterThan(b); // 2% is cut by the 50% wallet cap
    expect(positions()[0].opened_at).toBeGreaterThanOrEqual(SLOT_TIME + 6_000);
    expect(one(db, "SELECT COUNT(*) AS n FROM candles")).toEqual({ n: 1 });
    sound();
  });
  it("is idempotent: the same candle never trades twice, even after a restart", async () => {
    await cycle();
    boot(db, market.time);
    await cycle();
    expect(positions()).toHaveLength(3);
    expect(market.calls.filter((name) => name === "scan")).toHaveLength(1);
  });
  it("rejects the next candle's repeat signal and records why", async () => {
    await cycle();
    market.time = SLOT_TIME + SLOT + 5_000;
    await cycle(SLOT_TIME + SLOT);
    expect(positions()).toHaveLength(3);
    const last = one<{ action: string; checks: string }>(db, "SELECT action, checks FROM decisions ORDER BY id DESC LIMIT 1")!;
    expect(last.action).toBe("REJECT");
    expect(JSON.parse(last.checks).filter((c: { ok: boolean }) => !c.ok).map((c: { rule: string }) => c.rule)).toContain("DUPLICATE");
  });
  it("does not enter when the price has already passed the stop", async () => {
    market.price = 94;
    await cycle();
    expect(positions()).toEqual([]);
    expect(one(db, "SELECT COUNT(*) AS n FROM decisions WHERE action = 'REJECT'")).toEqual({ n: 3 });
  });
  it.each(["scan", "book", "btc"])("%s failure: no entry", async (name) => {
    market.fail.add(name);
    await cycle();
    expect(positions()).toEqual([]);
  });
  it("missing correlation history counts as correlated: only one position per profile's cluster budget", async () => {
    market.fail.add("hourly");
    await cycle();
    expect(positions()).toHaveLength(3); // first position is fine, unknown beta is assumed high
  });
  it("no universe, or one older than yesterday, blocks trading", async () => {
    expect(todaysUniverse(db, market.time).size).toBe(2);
    expect(todaysUniverse(db, market.time + 24 * HOUR).size).toBe(2);
    expect(todaysUniverse(db, market.time + 48 * HOUR).size).toBe(0);
    market.time += 48 * HOUR;
    await cycle(SLOT_TIME + 48 * HOUR);
    expect(market.calls).not.toContain("scan");
    expect(entryBlocks(db, market.time)).toContain("DATA_UNHEALTHY");
  });
  it("a late decision is not traded", async () => {
    market.time = SLOT_TIME + 6 * MINUTE;
    await cycle();
    expect(positions()).toEqual([]);
  });
});

describe("minute loop", () => {
  it("stops out from 1m bars, then the instrument cools down", async () => {
    await cycle();
    market.time += 2 * MINUTE;
    market.price = 94;
    await minute(db, market);
    expect(positions().every((p) => p.status === "CLOSED" && p.exit_reason === "STOP" && p.recovered === 0)).toBe(true);
    sound();
    market.price = 100;
    market.time = SLOT_TIME + SLOT + 5_000;
    await cycle(SLOT_TIME + SLOT);
    expect(livePositions(db)).toEqual([]);
  });
  it("replays downtime from the cursor and marks the exits as recovered", async () => {
    await cycle();
    const flat = market.bars;
    market.bars = (open) => { const item = flat(open)!; return open === SLOT_TIME + 30 * MINUTE ? { ...item, bar: { ...item.bar, low: 94 } } : item; };
    market.time += 5 * HOUR;
    await minute(db, market);
    expect(positions().map((p) => [p.exit_reason, p.recovered, p.closed_at])).toEqual(Array(3).fill(["STOP", 1, SLOT_TIME + 31 * MINUTE - 1]));
    sound();
  });
  it("an unexplained hole in the price history needs review and blocks entries until the operator accepts it", async () => {
    await cycle();
    market.bars = () => null;
    market.time += 5 * MINUTE;
    await minute(db, market);
    expect(positions()[0].status).toBe("OPEN"); // may only be late
    market.time += 6 * MINUTE;
    await minute(db, market);
    expect(positions().map((p) => p.status)).toEqual(Array(3).fill("NEEDS_REVIEW"));
    expect(entryBlocks(db, market.time)).toContain("NEEDS_REVIEW");
    await command("SKIP_GAP", { id: positions()[0].id });
    expect(positions()[0]).toMatchObject({ status: "OPEN", recovered: 1 });
  });
  it("a failed price source or a skewed clock blocks entries for five healthy minutes", async () => {
    for (const break_ of [() => market.fail.add("time"), () => { market.fail.clear(); market.skew = 5_000; }]) {
      break_();
      await minute(db, market);
      expect(entryBlocks(db, market.time)).toEqual(["DATA_UNHEALTHY"]);
      expect(entryBlocks(db, market.time + 5 * MINUTE)).toEqual([]);
      market.time += 10 * MINUTE;
    }
  });
});

describe("operator", () => {
  it("kill blocks, resume unblocks, close all exits every trade at the bid", async () => {
    await command("KILL");
    await cycle();
    expect(positions()).toEqual([]);
    await command("RESUME");
    market.time = SLOT_TIME + SLOT + 5_000;
    await cycle(SLOT_TIME + SLOT);
    expect(livePositions(db)).toHaveLength(3);
    await command("CLOSE_ALL");
    expect(positions().map((p) => p.exit_reason)).toEqual(Array(3).fill("OPERATOR"));
    expect(activeBreakers(db, "A", market.time).map((b) => b.kind)).toEqual(["KILL_SWITCH"]);
    sound();
  });
  it("close all says what it could not close", async () => {
    await cycle();
    market.fail.add("book");
    await command("CLOSE_ALL");
    expect(one<{ result: string }>(db, "SELECT result FROM commands")!.result).toMatch(/closed 0; NOT closed: A BINANCE/);
    expect(livePositions(db)).toHaveLength(3);
  });
  it("invalid config is refused and the old one stays", async () => {
    await command("SET_CONFIG", { config: { ...DEFAULT_CONFIG, leverage: 20 } });
    expect(one<{ result: string }>(db, "SELECT result FROM commands")!.result).toMatch(/failed: leverage/);
    expect(one(db, "SELECT COUNT(*) AS n FROM config_versions")).toEqual({ n: 1 });
  });
  it("three starts in 15 minutes disable entries", () => {
    for (let i = 0; i < 3; i++) boot(db, market.time + i);
    expect(activeBreakers(db, "B", market.time + 5).map((b) => b.kind)).toEqual(["RESTART_LOOP"]);
  });
});
