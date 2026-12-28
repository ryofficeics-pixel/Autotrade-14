import { beforeEach, describe, expect, it } from "vitest";
import type { Book } from "@/lib/market/book";
import type { MinuteBar } from "@/lib/market/minute-bars";
import type { Candle, Instrument } from "@/lib/market/types";
import { livePositions, type Position } from "@/lib/portfolio/engine";
import { invariantProblems } from "@/lib/portfolio/ledger";
import { activeBreakers, entryBlocks } from "@/lib/portfolio/monitor";
import type { ScanResponseBody } from "@/lib/scan/run-scan";
import { buildCostModel } from "@/lib/signals/costs";
import { dailyReview, readReviews } from "@/lib/paper/review";
import type { Flow } from "@/lib/strategies/sniper";
import { emaVwap } from "@/worker/ema-vwap";
import { sniper } from "@/worker/sniper";
import { all, logEvent, one, openDb, run, type Db } from "@/lib/store/db";
import { DEFAULT_CONFIG } from "@/lib/risk/config";
import { DAY, boot, checkFutures, decide, minute, MINUTE, refreshUniverse, runCommands, SLOT, todaysUniverse } from "@/worker/cycle";
import type { MarketPort } from "@/worker/market";
import type { CarryRow, CarrySignal } from "@/lib/strategies/carry-live";
import type { DailyBar } from "@/lib/strategies/extreme";
import { carry, dips, donchian, ethBtc, hold, pairs, rotation, scalp, trend } from "@/worker/strategies";

const HOUR = 3_600_000;
const SLOT_TIME = Date.UTC(2026, 0, 5, 12, 0);
const X: Instrument = { exchange: "BINANCE", marketType: "SPOT", symbol: "XUSDT", nativeSymbol: "XUSDT", baseAsset: "X", quoteAsset: "USDT", settleAsset: null, status: "TRADING", contractType: null, tickSize: 0.01, stepSize: 0.001, minQty: 0.001, minNotional: 5, contractSize: null, listingTime: null, deliveryTime: null };
const PERP: Instrument = { ...X, marketType: "USDT_PERPETUAL", settleAsset: "USDT" };
const named = (instrument: Instrument, base: string): Instrument => ({ ...instrument, symbol: `${base}USDT`, nativeSymbol: `${base}USDT`, baseAsset: base });
const wave = (seed: number, bars = 2161): Candle[] => Array.from({ length: bars }, (_, i) => {
  const close = 100 * (1 + 0.004 * Math.sin(i / seed));
  const spread = 0.002 * (1 + 0.5 * Math.sin(i / 50));
  return { openTime: SLOT_TIME - (bars - i) * HOUR, open: close, high: close * (1 + spread), low: close * (1 - spread), close, volume: 1, closeTime: SLOT_TIME - (bars - i - 1) * HOUR - 1 };
});

class FakeMarket implements MarketPort {
  time = SLOT_TIME + 5_000;
  price = 100;
  skew = 0;
  scanMarket: "SPOT" | "USDT_PERPETUAL" = "USDT_PERPETUAL";
  closes: number[] = [];
  funding: Array<Partial<CarryRow> & { symbol: string }> = [];
  fail = new Set<string>();
  bars: (open: number) => MinuteBar | null = (openTime) => ({ bar: { openTime, open: this.price, high: this.price, low: this.price, close: this.price, volume: 1e5, closeTime: openTime + MINUTE - 1 }, mark: null, funding: null });
  calls: string[] = [];
  call(name: string) { this.calls.push(name); if (this.fail.has(name)) throw new Error(`${name} down`); }
  now = () => this.time;
  async serverTime() { this.call("time"); return this.time + this.skew; }
  async binanceFutures() { this.call("fapi"); }
  async universe(market: "spot" | "futures", _: number, provider?: string) { this.call("universe"); if (provider === "gate") return [PERP, named(PERP, "BTC")].map((item, i) => ({ instrument: { ...item, exchange: "GATE" as const }, rank: i + 1, quoteVolume: 1e7, spreadBps: 1, depth: 1e6, reason: null })); return [X, named(X, "BTC")].map((item, i) => ({ instrument: market === "spot" ? item : { ...item, marketType: "USDT_PERPETUAL" as const, settleAsset: "USDT" }, rank: i + 1, quoteVolume: 1e7, spreadBps: 1, depth: 1e6, reason: null })); }
  async scan(_: ReadonlySet<string>, onCandles?: Parameters<MarketPort["scan"]>[1]) {
    this.call("scan");
    onCandles?.("BINANCE:USDT_PERPETUAL:XUSDT", { m15: [{ openTime: SLOT_TIME - SLOT, open: 100, high: 100, low: 100, close: 100, volume: 1, closeTime: SLOT_TIME - 1 }] }, null);
    const result = { symbol: "XUSDT", signalVersion: "v", tier: "A", status: "READY", direction: "LONG", marketType: this.scanMarket, entryType: "MARKET", entry: 100, stopLoss: 95, takeProfit1: 110, riskRewardT1: 2, quoteVolume: 1e7, instrument: this.scanMarket === "SPOT" ? X : PERP, setup: { type: "BREAKOUT_CONTINUATION", qualityScore: 80, blockers: [] }, costs: buildCostModel({ marketType: this.scanMarket, side: "LONG" }) };
    return { results: [result], deepScanCount: 1, failedScanCount: 0, failures: [], sourceHealth: {}, futuresProvider: null, btcRegime: { aboveSma100: true, close: 1, sma100: 1, asOf: 0 }, breadth: { sample: { pctAboveEma50: 60 } } } as unknown as ScanResponseBody;
  }
  async carry() { this.call("carry"); return { rows: this.funding.map((row) => ({ ok: true, source: "BINANCE", on: true, stateKnown: true, lastDay: new Date(this.time - DAY).toISOString().slice(0, 10), lastDayFunding: 0.001, ...row })) } as unknown as CarrySignal; }
  async gatePerp(symbol: string) { this.call("gatePerp"); return { ...named(PERP, symbol.replace("USDT", "")), exchange: "GATE" as const, minNotional: null }; }
  bySymbol: Record<string, number[]> = {};
  async daily(symbol: string, days: number): Promise<DailyBar[]> {
    this.call("daily");
    const today = Math.floor(this.time / DAY) * DAY;
    const closes = (this.bySymbol[symbol] ?? this.closes).slice(-days);
    return closes.map((close, i) => ({ openTime: today - (closes.length - i) * DAY, open: close, high: close, low: close, close, quoteVolume: 1e7 }));
  }
  async btcHourly() { this.call("btc"); return wave(7); }
  flowRows: Flow[] = [];
  async flows() { this.call("flows"); return { rows: this.flowRows, failed: 0 }; }
  async spotInstrument(symbol: string) { this.call("spotInstrument"); return named(X, symbol.replace("USDT", "")); }
  /** Closes of the last finished candles per symbol, newest last. */
  gate: Record<string, number[]> = {};
  async gateBars(symbol: string, interval: "5m" | "15m") {
    this.call("gateBars");
    const step = interval === "5m" ? 5 * MINUTE : 15 * MINUTE, end = Math.floor(this.time / step) * step, closes = this.gate[symbol] ?? [];
    return { instrument: { ...named(PERP, symbol.replace("USDT", "")), exchange: "GATE" as const, minNotional: null }, bars: closes.map((close, i): Candle => ({ openTime: end - (closes.length - i) * step, closeTime: end - (closes.length - i - 1) * step - 1, open: close, high: close, low: close, close, volume: 1 })) };
  }
  hours: Candle[] | null = null;
  async hourly() { this.call("hourly"); return this.hours ?? wave(5, 721); }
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
const sound = () => { for (const profile of ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"]) expect(invariantProblems(db, profile)).toEqual([]); };
const command = (name: string, params = {}) => { run(db, "INSERT INTO commands (command, params, note, created_at) VALUES (?, ?, '', ?)", name, JSON.stringify(params), market.time); return runCommands(db, market); };

beforeEach(async () => { db = openDb(":memory:"); market = new FakeMarket(); boot(db, market.time - HOUR); await refreshUniverse(db, market); });

describe("decision cycle", () => {
  it("trades scanner signals in profile C only and stores signal, decision and candles", async () => {
    await cycle();
    expect(positions().map((p) => [p.profile, p.market, p.status])).toEqual([["C", "futures", "OPEN"]]);
    expect(one(db, "SELECT COUNT(*) AS n FROM decisions")).toEqual({ n: 1 });
    expect(positions()[0].opened_at).toBeGreaterThanOrEqual(SLOT_TIME + 6_000);
    expect(one(db, "SELECT COUNT(*) AS n FROM candles")).toEqual({ n: 1 });
    sound();
  });
  it("records a spot signal without trading it", async () => {
    market.scanMarket = "SPOT";
    await cycle();
    expect(positions()).toEqual([]);
    expect(one<{ passed: number; gates: string }>(db, "SELECT passed, gates FROM signals")).toMatchObject({ passed: 0, gates: expect.stringContaining("FUTURES_ONLY") });
  });
  it("is idempotent: the same candle never trades twice, even after a restart", async () => {
    await cycle();
    boot(db, market.time);
    await cycle();
    expect(positions()).toHaveLength(1);
    expect(market.calls.filter((name) => name === "scan")).toHaveLength(1);
  });
  it("rejects the next candle's repeat signal and records why", async () => {
    await cycle();
    market.time = SLOT_TIME + SLOT + 5_000;
    await cycle(SLOT_TIME + SLOT);
    expect(positions()).toHaveLength(1);
    const last = one<{ action: string; checks: string }>(db, "SELECT action, checks FROM decisions ORDER BY id DESC LIMIT 1")!;
    expect(last.action).toBe("REJECT");
    expect(JSON.parse(last.checks).filter((c: { ok: boolean }) => !c.ok).map((c: { rule: string }) => c.rule)).toContain("DUPLICATE");
  });
  it("does not enter when the price has already passed the stop", async () => {
    market.price = 94;
    await cycle();
    expect(positions()).toEqual([]);
    expect(one(db, "SELECT COUNT(*) AS n FROM decisions WHERE action = 'REJECT'")).toEqual({ n: 1 });
  });
  it.each(["scan", "book", "btc"])("%s failure: no entry", async (name) => {
    market.fail.add(name);
    await cycle();
    expect(positions()).toEqual([]);
  });
  it("missing correlation history counts as correlated: only one position per profile's cluster budget", async () => {
    market.fail.add("hourly");
    await cycle();
    expect(positions()).toHaveLength(1); // a first position is fine, unknown beta is assumed high
  });
  it("no universe, or one older than yesterday, blocks trading", async () => {
    expect(todaysUniverse(db, market.time).size).toBe(4);
    expect(todaysUniverse(db, market.time + 24 * HOUR).size).toBe(4);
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
    expect(positions().map((p) => [p.exit_reason, p.recovered, p.closed_at])).toEqual(Array(1).fill(["STOP", 1, SLOT_TIME + 31 * MINUTE - 1]));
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
    expect(positions().map((p) => p.status)).toEqual(Array(1).fill("NEEDS_REVIEW"));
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
    expect(livePositions(db)).toHaveLength(1);
    await command("CLOSE_ALL");
    expect(positions().map((p) => p.exit_reason)).toEqual(Array(1).fill("OPERATOR"));
    expect(activeBreakers(db, "A", market.time).map((b) => b.kind)).toEqual(["KILL_SWITCH"]);
    sound();
  });
  it("close all says what it could not close", async () => {
    await cycle();
    market.fail.add("book");
    await command("CLOSE_ALL");
    expect(one<{ result: string }>(db, "SELECT result FROM commands")!.result).toMatch(/closed 0; NOT closed: C BINANCE/);
    expect(livePositions(db)).toHaveLength(1);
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

describe("profile A: BTC trend on spot", () => {
  const up = [...Array(120).fill(90), 100], down = [...Array(120).fill(110), 100];
  beforeEach(() => { market.closes = up; });
  const nextDay = (closes: number[]) => { market.time += DAY; market.closes = closes; };

  it("buys BTC spot above the average, once, keeps it for weeks, and sells on the first close below", async () => {
    await trend(db, market);
    await trend(db, market);
    expect(positions()).toMatchObject([{ profile: "A", key: "BINANCE:SPOT:BTCUSDT", market: "spot", status: "OPEN", setup: "BTC_TREND" }]);
    expect(positions()[0].actual_risk / 1e8).toBeLessThanOrEqual(8);
    expect(market.calls.filter((name) => name === "daily")).toHaveLength(1);
    for (let i = 0; i < 3; i++) { market.time += 10 * DAY - DAY; nextDay(up); await minute(db, market); await trend(db, market); }
    expect(positions()).toMatchObject([{ status: "OPEN" }]);
    nextDay(down);
    await trend(db, market);
    expect(positions()).toMatchObject([{ status: "CLOSED", exit_reason: "SIGNAL" }]);
    sound();
  });
  it("stays in cash below the average", async () => {
    market.closes = down;
    await trend(db, market);
    expect(positions()).toEqual([]);
  });
  it("after a stop it waits for a new crossing", async () => {
    await trend(db, market);
    market.price = 80;
    market.time += 2 * MINUTE;
    await minute(db, market);
    expect(positions()).toMatchObject([{ exit_reason: "STOP" }]);
    market.price = 100;
    nextDay([...up, 101]);
    await refreshUniverse(db, market);
    await trend(db, market);
    expect(positions()).toHaveLength(1);
    nextDay([...up, 101, 50]);
    await refreshUniverse(db, market);
    await trend(db, market);
    nextDay([...up, 101, 50, 102]);
    await refreshUniverse(db, market);
    await trend(db, market);
    expect(positions().map((p) => p.status)).toEqual(["CLOSED", "OPEN"]);
  });
  it("missing or stale daily data or a failed book: no trade, retried after 15 minutes", async () => {
    for (const break_ of [() => market.fail.add("daily"), () => { market.fail.clear(); market.closes = up.slice(0, 50); }, () => { market.closes = up; market.fail.add("book"); }]) {
      break_();
      await trend(db, market);
      expect(positions()).toEqual([]);
      market.time += 15 * MINUTE;
    }
    market.fail.clear();
    await trend(db, market);
    expect(positions()).toHaveLength(1);
  });
  it("a kill switch blocks the entry until it is cleared, but not the exit", async () => {
    await command("KILL");
    await trend(db, market);
    expect(positions()).toEqual([]);
    await command("RESUME");
    market.time += 15 * MINUTE;
    await trend(db, market);
    expect(positions()).toHaveLength(1);
    await command("KILL");
    nextDay(down);
    await trend(db, market);
    expect(positions()[0].exit_reason).toBe("SIGNAL");
  });
});

describe("profile B: scalping", () => {
  /** The minute that just closed breaks out by `move` on 10x volume; X is not on the scalping list. */
  const burst = (move: number) => {
    market.time = SLOT_TIME + 5_000;
    market.price = 100 + move;
    market.bars = (openTime) => {
      const last = openTime === SLOT_TIME - MINUTE, close = last ? 100 + move : 100;
      return { bar: { openTime, open: 100, high: Math.max(100, close), low: Math.min(100, close), close, volume: last ? 1e5 : 1e4, closeTime: openTime + MINUTE - 1 }, mark: null, funding: null };
    };
  };
  it.each([[1, "spot", "LONG"], [-1, "futures", "SHORT"]] as const)("a %i move trades %s %s in profile B only", async (move, wallet, side) => {
    burst(move);
    await scalp(db, market);
    await scalp(db, market);
    expect(positions()).toMatchObject([{ profile: "B", market: wallet, side, setup: "SCALP_BREAKOUT", status: "OPEN", max_hold_ms: HOUR }]);
    const { entry, stop, target } = positions()[0];
    expect(Math.abs(stop / entry! - 1)).toBeCloseTo(0.003, 2);
    expect(Math.abs(target / entry! - 1)).toBeCloseTo(0.005, 2);
    sound();
  });
  it("closes after one hour when neither level is hit", async () => {
    burst(1);
    await scalp(db, market);
    market.bars = (openTime) => ({ bar: { openTime, open: 101, high: 101, low: 101, close: 101, volume: 1, closeTime: openTime + MINUTE - 1 }, mark: null, funding: null });
    market.time += 62 * MINUTE;
    await minute(db, market);
    expect(positions()).toMatchObject([{ status: "CLOSED", exit_reason: "TIME" }]);
    sound();
  });
  it("no trade when late, blocked, on normal volume, or when the last bar is missing", async () => {
    burst(1);
    market.time += 40_000;
    await scalp(db, market);
    burst(1);
    const bars = market.bars;
    market.bars = (openTime) => (openTime === SLOT_TIME - MINUTE ? null : bars(openTime));
    await scalp(db, market);
    market.bars = (openTime) => { const item = bars(openTime)!; return { ...item, bar: { ...item.bar, volume: 1e4 } }; };
    await scalp(db, market);
    market.bars = bars;
    await command("KILL");
    await scalp(db, market);
    expect(positions()).toEqual([]);
  });
});

describe("profile D: 20-day trend on futures", () => {
  /** A year of 1% moves around 95; the price then closes at the edge of its range. */
  const year = Array.from({ length: 380 }, (_, i) => 95 + (i % 2));
  const days = async (closes: number[], price: number) => { market.time += DAY; market.closes = closes; market.price = price; await refreshUniverse(db, market); await donchian(db, market); };

  it("goes long at a closing high on futures and leaves at the tightened middle", async () => {
    market.closes = [...year, 100];
    await donchian(db, market);
    expect(positions().map((p) => [p.profile, p.market, p.side, p.setup])).toEqual([["D", "futures", "LONG", "DONCHIAN_20"], ["D", "futures", "LONG", "DONCHIAN_20"]]);
    expect(positions()[0].stop).toBeCloseTo(97.5, 1);
    expect(positions()[0].actual_risk / 1e8).toBeLessThanOrEqual(4);
    await days([...year, 100, 110], 110);
    expect(livePositions(db)).toHaveLength(2);
    // Above the first stop of 97.5 but below the middle of the later range, 102.5.
    await days([...year, 100, 110, 101], 101);
    expect(positions().map((p) => p.exit_reason)).toEqual(["SIGNAL", "SIGNAL"]);
    sound();
  });
  it("goes short at a closing low, and does nothing inside the range", async () => {
    market.closes = [...year, 95.5];
    await donchian(db, market);
    expect(positions()).toEqual([]);
    await days([...year, 95.5, 90], 90);
    expect(positions().map((p) => p.side)).toEqual(["SHORT", "SHORT"]);
    sound();
  });
  it("trades nothing on missing data or less than a year of history", async () => {
    market.fail.add("daily");
    market.closes = [...year, 100];
    await donchian(db, market);
    market.fail.clear();
    await days([...year.slice(-300), 100], 100);
    expect(positions()).toEqual([]);
  });
});

describe("profile E: funding carry", () => {
  const next = async () => { market.time += DAY; await refreshUniverse(db, market); await carry(db, market); };
  beforeEach(() => { market.funding = [{ symbol: "BTCUSDT" }]; });

  it("opens equal spot and futures legs, collects funding, and closes both when funding turns", async () => {
    await carry(db, market);
    const [short, long] = positions();
    expect([short, long].map((p) => [p.profile, p.market, p.side, p.leverage])).toEqual([["E", "futures", "SHORT", 1], ["E", "spot", "LONG", 1]]);
    expect(Number(long.qty) / Number(short.qty)).toBeCloseTo(1, 2);
    expect(short.mark * Number(short.qty)).toBeGreaterThan(40);
    const flat = market.bars;
    market.bars = (open) => ({ ...flat(open)!, funding: open % (8 * HOUR) === 0 ? 0.001 : null });
    market.time += 9 * HOUR;
    await minute(db, market);
    expect(positions()[0].funding).toBeGreaterThan(0);
    market.funding = [{ symbol: "BTCUSDT", on: false, stateKnown: false }];
    await next();
    expect(livePositions(db)).toHaveLength(2); // unknown state: stay hedged
    market.funding = [{ symbol: "BTCUSDT", on: false }];
    await next();
    expect(positions().map((p) => p.exit_reason)).toEqual(["SIGNAL", "SIGNAL"]);
    sound();
  });
  it("two coins fit, a third does not", async () => {
    market.funding = [{ symbol: "BTCUSDT" }, { symbol: "XUSDT", lastDayFunding: 0.002 }];
    await carry(db, market);
    expect(positions().map((p) => p.key.split(":")[2])).toEqual(["XUSDT", "XUSDT", "BTCUSDT", "BTCUSDT"]);
    sound();
  });
  it("leaves nothing behind when the second leg is refused", async () => {
    market.funding = [{ symbol: "XUSDT" }];
    const book = market.book.bind(market);
    market.book = async (instrument?: Instrument) => { const item = await book(); return instrument?.marketType === "SPOT" ? { ...item, asks: [[100, 0.001]] } : item; };
    await carry(db, market);
    expect(positions()).toEqual([]);
    expect(one(db, "SELECT detail FROM events WHERE code = 'CARRY'")).toMatchObject({ detail: expect.stringContaining("skipped XUSDT") });
    sound();
  });
  it("ignores stale funding, funding of another exchange, and closes a lone leg", async () => {
    market.funding = [{ symbol: "BTCUSDT", lastDay: "2026-01-01" }, { symbol: "XUSDT", source: "GATE" }];
    await carry(db, market);
    expect(positions()).toEqual([]);
    market.funding = [{ symbol: "BTCUSDT" }];
    await next();
    market.price = 125;
    market.time += 2 * MINUTE;
    await minute(db, market);
    expect(positions().map((p) => p.exit_reason)).toEqual(["STOP", null]);
    await pairs(db, market);
    expect(positions().map((p) => p.exit_reason)).toEqual(["STOP", "SIGNAL"]);
    sound();
  });
});

describe("profile F: hold BTC", () => {
  it("buys once, survives a crash and never trades again", async () => {
    await hold(db, market);
    expect(positions()).toMatchObject([{ profile: "F", key: "BINANCE:SPOT:BTCUSDT", status: "OPEN" }]);
    market.price = 40;
    market.time += 2 * MINUTE;
    await minute(db, market);
    expect(positions()[0].status).toBe("OPEN");
    await command("CLOSE_ALL");
    await command("RESUME");
    market.time += DAY;
    await refreshUniverse(db, market);
    await hold(db, market);
    expect(positions()).toHaveLength(1);
    sound();
  });
  it("A and F take the same size", async () => {
    market.closes = [...Array(120).fill(90), 100];
    await trend(db, market);
    await hold(db, market);
    const [a, f] = positions().map((p) => Number(p.qty));
    expect(f / a).toBeCloseTo(1, 1);
  });
});

it("a database from before D, E and F keeps its accounts and settings and gains the new ones", () => {
  const old = openDb(":memory:"), { A, B, C } = DEFAULT_CONFIG.profiles;
  run(old, "INSERT INTO config_versions (json, activated_at) VALUES (?, 1)", JSON.stringify({ ...DEFAULT_CONFIG, dailyLoss: 0.02, profiles: { A, B: { ...B, riskPerTrade: 0.005 }, C } }));
  boot(old, market.time);
  boot(old, market.time + 1);
  const stored = all<{ json: string }>(old, "SELECT json FROM config_versions ORDER BY id").map((row) => JSON.parse(row.json));
  expect(stored).toHaveLength(2);
  expect(stored[1]).toMatchObject({ dailyLoss: 0.02, profiles: { B: { riskPerTrade: 0.005 }, D: DEFAULT_CONFIG.profiles.D } });
  expect(all(old, "SELECT profile FROM accounts ORDER BY profile")).toHaveLength(11);
});

describe("profiles G, H and I", () => {
  const wiggle = (length: number, level: number) => Array.from({ length }, (_, i) => level + (i % 2));
  const next = async (count: number, price: number, run_: typeof rotation) => { market.time += count * DAY; market.price = price; await refreshUniverse(db, market); await run_(db, market); };

  it("G buys risers once a week and drops what falls out on the next Monday", async () => {
    market.bySymbol = { XUSDT: [...wiggle(379, 95), 120], BTCUSDT: [...wiggle(379, 95), 90] };
    await rotation(db, market); // Monday 2026-01-05
    expect(positions().map((p) => [p.profile, p.key, p.status])).toEqual([["G", "BINANCE:SPOT:XUSDT", "OPEN"]]);
    market.bySymbol = { XUSDT: [...wiggle(379, 95), 90], BTCUSDT: [...wiggle(379, 95), 120] };
    await next(3, 100, rotation);
    expect(livePositions(db).map((p) => p.key)).toEqual(["BINANCE:SPOT:XUSDT"]);
    await next(4, 100, rotation);
    expect(positions().map((p) => [p.key, p.exit_reason])).toEqual([["BINANCE:SPOT:XUSDT", "SIGNAL"], ["BINANCE:SPOT:BTCUSDT", null]]);
    sound();
  });
  it("H buys a dip above the 200-day average, not below it, and sells the recovery", async () => {
    const rising = Array.from({ length: 378 }, (_, i) => 60 + i * 0.12 + (i % 2));
    market.bySymbol = { XUSDT: [...rising, 102, 100], BTCUSDT: [...wiggle(377, 150), 110, 105, 100] };
    await dips(db, market);
    expect(positions().map((p) => [p.profile, p.key, p.max_hold_ms])).toEqual([["H", "BINANCE:SPOT:XUSDT", 10 * DAY]]);
    expect(positions()[0].stop).toBeCloseTo(90, 0);
    market.bySymbol.XUSDT = [...rising, 102, 100, 108];
    await next(1, 108, dips);
    expect(positions()[0].exit_reason).toBe("SIGNAL");
    sound();
  });
  it("I trades both legs on Gate, holds, closes them together and does not repeat a used signal", async () => {
    const btc = wiggle(380, 1000), eth = (last: number[]) => [...wiggle(380 - last.length, 100), ...last];
    market.bySymbol = { BTCUSDT: btc, ETHUSDT: eth([110]) };
    await ethBtc(db, market);
    expect(positions().map((p) => [p.key, p.side, p.leverage])).toEqual([["GATE:USDT_PERPETUAL:ETHUSDT", "SHORT", 1], ["GATE:USDT_PERPETUAL:BTCUSDT", "LONG", 1]]);
    market.bySymbol.ETHUSDT = eth([110, 111]);
    await next(1, 100, ethBtc);
    expect(livePositions(db)).toHaveLength(2);
    market.bySymbol.ETHUSDT = eth([110, 111, 100]);
    await next(1, 100, ethBtc);
    expect(positions().map((p) => p.exit_reason)).toEqual(["SIGNAL", "SIGNAL"]);
    sound();
  });
  it("I closes the other leg after a stop and waits for a new signal; missing data trades nothing", async () => {
    market.bySymbol = { BTCUSDT: wiggle(380, 1000), ETHUSDT: [...wiggle(379, 100), 110] };
    market.fail.add("gatePerp");
    await ethBtc(db, market);
    expect(positions()).toEqual([]);
    market.fail.clear();
    market.time += 15 * MINUTE;
    await ethBtc(db, market);
    market.price = 125;
    market.time += 2 * MINUTE;
    await minute(db, market);
    await pairs(db, market);
    expect(positions().map((p) => p.exit_reason)).toEqual(["STOP", "SIGNAL"]);
    market.bySymbol.ETHUSDT = [...wiggle(379, 100), 110, 112];
    await next(1, 125, ethBtc);
    expect(positions()).toHaveLength(2);
    sound();
  });
});

describe("Binance futures become unreachable", () => {
  const futures = () => [...todaysUniverse(db, market.time)].filter((key) => key.includes("PERPETUAL")).sort();
  it("three failures in a row switch today's and next days' futures to Gate; a shorter outage does not", async () => {
    market.fail.add("fapi");
    await checkFutures(db, market); await checkFutures(db, market);
    market.fail.clear();
    await checkFutures(db, market);
    market.fail.add("fapi");
    await checkFutures(db, market); await checkFutures(db, market);
    expect(futures()).toEqual(["BINANCE:USDT_PERPETUAL:BTCUSDT", "BINANCE:USDT_PERPETUAL:XUSDT"]);
    await checkFutures(db, market);
    expect(futures()).toEqual(["GATE:USDT_PERPETUAL:BTCUSDT", "GATE:USDT_PERPETUAL:XUSDT"]);
    expect(todaysUniverse(db, market.time).size).toBe(4);
    market.time += DAY;
    await refreshUniverse(db, market);
    expect(futures().every((key) => key.startsWith("GATE:"))).toBe(true);
    market.time += 7 * DAY;
    await refreshUniverse(db, market);
    expect(futures().every((key) => key.startsWith("BINANCE:"))).toBe(true);
  });
  it("keeps the old list when Gate fails too", async () => {
    market.fail.add("fapi"); market.fail.add("universe");
    for (let i = 0; i < 3; i++) await checkFutures(db, market);
    expect(futures()).toHaveLength(2);
    expect(one(db, "SELECT code FROM events ORDER BY id DESC LIMIT 1")).toEqual({ code: "FUTURES_SOURCE_FAILED" });
  });
});

describe("profile J, sniper", () => {
  const row = (base: string, flow: number, more: Partial<Flow> = {}): Flow => ({ symbol: `${base}USDT`, price: 100, volume: 5e6, flow, move: 0.02, range: 1.2, ...more });
  const held = () => positions().filter((p) => p.profile === "J");
  /** Starts a scan, lets it finish, and handles it one minute later. */
  const scan = async () => { market.time = (Math.floor(market.time / (10 * MINUTE)) + 1) * 10 * MINUTE; await sniper(db, market); await new Promise((done) => setTimeout(done, 0)); market.time += MINUTE; await sniper(db, market); };
  beforeEach(() => { market.price = 100; });

  it("buys the largest inflow first, about 10 USDT each, never more than eight, and records every coin", async () => {
    market.flowRows = [...Array.from({ length: 10 }, (_, i) => row(`C${i}`, 0.7 + i / 10)), row("LOW", 0.5), row("RAN", 3, { move: 0.3 }), row("WILD", 3, { range: 1.6 }), row("THIN", 3, { volume: 5e5 })];
    await scan();
    expect(held().map((p) => JSON.parse(p.instrument).symbol)).toEqual(["C9USDT", "C8USDT", "C7USDT", "C6USDT", "C5USDT", "C4USDT", "C3USDT", "C2USDT"]);
    for (const p of held()) { expect(Number(p.qty) * p.entry!).toBeGreaterThan(8); expect(Number(p.qty) * p.entry!).toBeLessThan(10.1); expect(p.stop).toBeCloseTo(50, 0); }
    expect(one(db, "SELECT COUNT(*) AS n, SUM(target) AS targets FROM flows")).toEqual({ n: 14, targets: 10 });
    await scan();
    expect(held()).toHaveLength(8);
    sound();
  });
  it("a failed or late scan buys nothing", async () => {
    market.flowRows = [row("A", 2)];
    market.fail.add("flows"); await scan(); market.fail.clear();
    expect(held()).toEqual([]);
    market.time = (Math.floor(market.time / (10 * MINUTE)) + 1) * 10 * MINUTE; await sniper(db, market); await new Promise((done) => setTimeout(done, 0));
    market.time += 6 * MINUTE; await sniper(db, market);
    expect(held()).toEqual([]);
  });
  it("the stop follows the highest price and never falls", async () => {
    market.flowRows = [row("A", 2)];
    await scan();
    const opened = held()[0].opened_at!, bar = (hours: number, high: number): Candle => ({ openTime: opened + hours * HOUR, closeTime: opened + (hours + 1) * HOUR - 1, open: high, high, low: high, close: high, volume: 1 });
    run(db, "UPDATE positions SET mark = 280 WHERE profile = 'J'");
    market.hours = [{ ...bar(-1, 900) }, bar(1, 300)]; market.time += HOUR; await sniper(db, market);
    expect(held()[0].stop).toBe(150);
    market.hours = [bar(2, 290)]; market.time += HOUR; await sniper(db, market);
    expect(held()[0].stop).toBe(150);
    market.hours = [bar(3, 700)]; market.time += HOUR; await sniper(db, market);
    expect(held()[0]).toMatchObject({ status: "CLOSED", exit_reason: "SIGNAL" });
    sound();
  });
  it("sells after 90 days only when the coin never rose 50%", async () => {
    market.flowRows = [row("A", 2), row("B", 1)];
    await scan();
    market.flowRows = []; market.hours = [];
    run(db, "UPDATE positions SET stop = 80, mark = 110 WHERE profile = 'J' AND key LIKE '%:A%'"); run(db, "UPDATE positions SET mark = 110 WHERE profile = 'J' AND key NOT LIKE '%:A%'");
    market.time += 89 * DAY; await sniper(db, market);
    expect(held().map((p) => p.status)).toEqual(["OPEN", "OPEN"]);
    market.time += 2 * DAY; await sniper(db, market);
    expect(held().map((p) => p.status)).toEqual(["OPEN", "CLOSED"]);
  });
});

describe("daily review", () => {
  it("is stored once per finished day, catches up, and counts trades, refusals and problems", async () => {
    const day = (time: number) => new Date(time).toISOString().slice(0, 10), first = day(market.time);
    await cycle(); await minute(db, market);
    await command("CLOSE_ALL");
    logEvent(db, market.time, "warn", "PRICE_FAILED", "x");
    dailyReview(db, market.time);
    expect(all(db, "SELECT day FROM reviews")).toEqual([]);
    market.time = Date.parse(first) + 3 * DAY + HOUR;
    dailyReview(db, market.time); dailyReview(db, market.time + HOUR);
    const { reviews, today } = readReviews(db, market.time);
    expect(reviews.map((review) => review.day)).toEqual([2, 1, 0].map((n) => day(Date.parse(first) + n * DAY)));
    expect(today.day).toBe(day(market.time));
    const c = reviews[2].profiles.find((item) => item.profile === "C")!, position = positions()[0];
    expect(c).toMatchObject({ opened: 1, closed: 1, open: 0 });
    expect(c.net).toBeCloseTo((position.pnl - position.fees + position.funding) / 1e8, 8);
    expect(reviews[2].trades).toHaveLength(1);
    expect(reviews[2].problems).toContainEqual({ code: "PRICE_FAILED", count: 1, last: "x" });
    expect(reviews[1]).toMatchObject({ uptime: 0, trades: [] });
    expect(reviews[1].attention[0]).toContain("ran 0%");
  });
});

describe("profile K, EMA/VWAP", () => {
  const held = () => positions().filter((p) => p.profile === "K"), live = () => livePositions(db, "K");
  const run5 = async (next: number) => { market.gate.XAUUSDT = [...market.gate.XAUUSDT, next].slice(-1_000); market.price = next; market.time = (Math.floor(market.time / (5 * MINUTE)) + 1) * 5 * MINUTE + 4_000; await emaVwap(db, market); };
  const trending = (to: number) => Array.from({ length: 1_000 }, (_, i) => to * (1 + (i - 999) * 1e-5));
  beforeEach(async () => { market.time = Date.UTC(2026, 0, 6, 3, 0, 4); market.price = 100; market.gate = { XAUUSDT: trending(100) }; await refreshUniverse(db, market); });

  it("buys gold once while the averages are stacked, about 140 USDT with a 1% stop", async () => {
    await emaVwap(db, market); await emaVwap(db, market); await run5(100.001);
    expect(held()).toHaveLength(1);
    expect(held()[0]).toMatchObject({ side: "LONG", setup: "GOLD_EMA_STACK", status: "OPEN" });
    expect(Number(held()[0].qty) * held()[0].entry!).toBeGreaterThan(130); expect(Number(held()[0].qty) * held()[0].entry!).toBeLessThan(145);
    expect(held()[0].stop).toBeCloseTo(99, 1);
    sound();
  });
  it("turns short when the averages turn, and is flat after 17:00 in Jakarta without needing candles", async () => {
    await emaVwap(db, market);
    market.gate.XAUUSDT = trending(100).map((close) => 200 - close); await run5(99.99);
    expect(held().map((p) => [p.side, p.exit_reason])).toEqual([["LONG", "SIGNAL"], ["SHORT", null]]);
    market.time = Date.UTC(2026, 0, 6, 10, 0, 4); market.fail.add("gateBars"); await emaVwap(db, market);
    expect(live()).toEqual([]);
    sound();
  });
  it("after a stop it waits until the direction changed", async () => {
    await emaVwap(db, market);
    run(db, "UPDATE positions SET stop = 99.5 WHERE profile = 'K'");
    market.price = 99.4; market.time += 2 * MINUTE; await minute(db, market);
    expect(held()[0].exit_reason).toBe("STOP");
    await run5(100.01); await run5(100.01);
    expect(held()).toHaveLength(1);
    const up = market.gate.XAUUSDT; market.gate.XAUUSDT = up.map((close) => 200 - close); await run5(99.98);
    expect(held().map((p) => p.side)).toEqual(["LONG", "SHORT"]);
    sound();
  });
  it("a gap, a short history, a late candle or a late run: no entry", async () => {
    const good = market.gate.XAUUSDT, original = market.gateBars.bind(market);
    market.gate.XAUUSDT = good.slice(1); await emaVwap(db, market);
    market.gate.XAUUSDT = good;
    market.gateBars = async (symbol, interval) => { const result = await original(symbol, interval); result.bars.forEach((bar, i) => { if (i < 500) { bar.openTime -= 5 * MINUTE; } }); return result; }; await emaVwap(db, market);
    market.gateBars = async (symbol, interval) => { const result = await original(symbol, interval); result.bars.forEach((bar) => { bar.openTime -= 5 * MINUTE; bar.closeTime -= 5 * MINUTE; }); return result; }; await emaVwap(db, market);
    market.gateBars = original; market.time += 3 * MINUTE; await emaVwap(db, market);
    expect(held()).toEqual([]);
  });
});
