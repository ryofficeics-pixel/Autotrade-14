import { beforeEach, describe, expect, it } from "vitest";
import type { MinuteBar } from "@/lib/market/minute-bars";
import type { Instrument } from "@/lib/market/types";
import { accountEquity, advance, closeNow, livePositions, openAccount, submit, walletEquity, type SubmitInput } from "@/lib/portfolio/engine";
import { balances, invariantProblems, post } from "@/lib/portfolio/ledger";
import { activeBreakers, markAccount, resetDrawdown, trip } from "@/lib/portfolio/monitor";
import { DEFAULT_CONFIG } from "@/lib/risk/config";
import { openDb, run, type Db } from "@/lib/store/db";
import { fromUnits, toStep, toUnits } from "@/lib/units";

const MIN = 60_000, HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 5, 0, 30);
const instrument = (perp = false): Instrument => ({
  exchange: "BINANCE", marketType: perp ? "USDT_PERPETUAL" : "SPOT", symbol: "XUSDT", nativeSymbol: "XUSDT", baseAsset: "X", quoteAsset: "USDT", settleAsset: null, status: "TRADING",
  contractType: null, tickSize: 0.01, stepSize: 0.001, minQty: 0.001, minNotional: 5, contractSize: 1, listingTime: 0, deliveryTime: null,
});
const bar = (time: number, open: number, high: number, low: number, close: number, extra: Partial<MinuteBar> & { volume?: number } = {}): MinuteBar => ({
  bar: { openTime: time, open, high, low, close, volume: extra.volume ?? 1e6, closeTime: time + MIN - 1 }, mark: extra.mark ?? null, funding: extra.funding ?? null,
});
const options = { barMs: MIN, maintenance: 0.025 };
let db: Db;

const enter = (over: Partial<SubmitInput> = {}, risk: Partial<SubmitInput["risk"]> = {}) => {
  const perp = (over.instrument?.marketType ?? "SPOT") !== "SPOT";
  return submit(db, {
    profile: "B", decisionId: null, key: "K", instrument: instrument(perp), side: "LONG", setup: "S", type: "MARKET", feeRate: perp ? 0.0005 : 0.001, makerRate: perp ? 0.0002 : 0.001, slippage: 0.0005, config: DEFAULT_CONFIG, now: T0, price: 100, cursor: T0,
    risk: { ok: true, checks: [], qty: 1, entry: 100, stop: 95, target: 110, leverage: perp ? 2 : 1, plannedRisk: 3, actualRisk: 3, ...risk }, ...over,
  });
};
const sound = () => expect(invariantProblems(db, "B")).toEqual([]);

beforeEach(() => { db = openDb(":memory:"); openAccount(db, "B", DEFAULT_CONFIG, T0); });

describe("ledger", () => {
  it("rejects unbalanced or fractional entries, and history cannot be edited", () => {
    expect(() => post(db, "B", "X", T0, { "spot:cash": 1 })).toThrow(/balance/);
    expect(() => post(db, "B", "X", T0, { "spot:cash": 0.5, capital: -0.5 })).toThrow(/whole/);
    expect(() => run(db, "UPDATE ledger SET amount = 0")).toThrow(/append-only/);
    expect(() => run(db, "DELETE FROM ledger")).toThrow(/append-only/);
  });
  it("detects a running balance that disagrees with the ledger", () => {
    run(db, "UPDATE balances SET amount = amount + 1 WHERE profile = 'B' AND account = 'spot:cash'");
    expect(invariantProblems(db, "B")).toContain("spot:cash balance differs from the ledger");
  });
  it("detects a position that disagrees with the books", () => {
    const { id } = enter();
    sound();
    run(db, "UPDATE positions SET cost = cost + 1 WHERE id = ?", id);
    expect(invariantProblems(db, "B")).toEqual(["spot position value differs from the ledger"]);
    markAccount(db, "B", DEFAULT_CONFIG, T0);
    expect(activeBreakers(db, "B", T0).map((b) => b.kind)).toEqual(["INVARIANT"]);
  });
});

describe("spot", () => {
  it("market entry, target exit: hand-computed cash", () => {
    const { id } = enter();
    expect(fromUnits(balances(db, "B")["spot:cash"])).toBeCloseTo(200 - 100 - 0.1, 8);
    sound();
    const position = advance(db, id, [bar(T0, 100, 101, 99, 100), bar(T0 + MIN, 100, 111, 99, 108)], options);
    expect(position).toMatchObject({ status: "CLOSED", exit_reason: "TARGET", recovered: 0 });
    const exit = 110 * 0.9995;
    expect(fromUnits(balances(db, "B")["spot:cash"])).toBeCloseTo(200 - 100.1 + exit * 0.999, 7);
    expect(fromUnits(position.pnl - position.fees)).toBeCloseTo(exit - 100 - 0.1 - exit * 0.001, 7);
    expect(accountEquity(db, "B")).toBeCloseTo(400 + fromUnits(position.pnl - position.fees), 7);
    sound();
  });
  it("a gap exits at the open, below the stop", () => {
    const { id } = enter();
    expect(advance(db, id, [bar(T0, 100, 100, 100, 100), bar(T0 + MIN, 90, 96, 89, 95)], options).exit_price).toBeCloseTo(90 * 0.9995);
    sound();
  });
  it("only the close of the bar already running at entry counts", () => {
    const { id } = enter({ now: T0 + 30_000 });
    expect(advance(db, id, [bar(T0, 100, 120, 80, 100)], options).status).toBe("OPEN");
  });
  it("refuses shorts, leverage, unapproved risk, too little cash and an entry beyond the stop, leaving no trace", () => {
    expect(() => enter({ side: "SHORT" }, { stop: 105, target: 90 })).toThrow(/long/);
    expect(() => enter({}, { leverage: 2 })).toThrow(/unleveraged/);
    expect(() => enter({}, { ok: false })).toThrow(/approve/);
    expect(() => enter({}, { qty: 2.1 })).toThrow(/cash/);
    expect(() => enter({ price: 94 })).toThrow(/beyond/);
    expect(livePositions(db)).toEqual([]);
    expect(balances(db, "B")["spot:cash"]).toBe(toUnits(200));
    sound();
  });
});

describe("limit orders", () => {
  const limit = () => enter({ type: "LIMIT", price: undefined, cursor: T0 + MIN });
  it("reserves cash, fills only when traded through, charges maker and releases the rest", () => {
    const { id } = limit();
    expect(balances(db, "B")["spot:reserved"]).toBeGreaterThan(toUnits(100));
    expect(advance(db, id, [bar(T0 + MIN, 102, 103, 100, 101)], options).status).toBe("PENDING");
    // Target and stop side of the fill bar: target ignored.
    expect(advance(db, id, [bar(T0 + 2 * MIN, 102, 111, 99.5, 101)], options)).toMatchObject({ status: "OPEN", order_status: "FILLED", entry: 100, reserved: 0 });
    expect(balances(db, "B")["spot:reserved"]).toBe(0);
    sound();
  });
  it("fills partially against 10% of the bar volume and keeps the average", () => {
    const { id } = limit();
    const first = advance(db, id, [bar(T0 + MIN, 102, 103, 99, 101, { volume: 4 })], options);
    expect(first).toMatchObject({ qty: "0.4", status: "OPEN", order_status: "WORKING" });
    sound();
    const second = advance(db, id, [bar(T0 + 2 * MIN, 101, 102, 99, 101, { volume: 100 })], options);
    expect(second).toMatchObject({ qty: "1", order_status: "FILLED", entry: 100, reserved: 0 });
    sound();
  });
  it("a stop after a partial fill also cancels the rest", () => {
    const { id } = limit();
    const position = advance(db, id, [bar(T0 + MIN, 102, 103, 99, 101, { volume: 4 }), bar(T0 + 2 * MIN, 99, 99, 94, 95, { volume: 1 })], options);
    expect(position).toMatchObject({ status: "CLOSED", exit_reason: "STOP", order_status: "CANCELLED", reserved: 0 });
    expect(balances(db, "B")["spot:reserved"]).toBe(0);
    sound();
  });
  it("expires after 4 h and cancels when price opens beyond the stop", () => {
    const { id } = limit();
    const bars = Array.from({ length: 241 }, (_, i) => bar(T0 + MIN * (i + 1), 102, 103, 101, 102));
    expect(advance(db, id, bars, options)).toMatchObject({ status: "CANCELLED", order_status: "EXPIRED" });
    const other = limit();
    expect(advance(db, other.id, [bar(T0 + MIN, 94, 96, 93, 95)], options)).toMatchObject({ status: "CANCELLED", exit_reason: "opened beyond the stop" });
    expect(balances(db, "B")["spot:cash"]).toBe(toUnits(200));
    sound();
  });
});

describe("futures", () => {
  const perp = instrument(true);
  const flat = (time: number, price: number, funding: number | null = null) => bar(time, price, price, price, price, { mark: bar(time, price, price, price, price).bar, funding });
  it("short: margin, profit and fees", () => {
    const { id } = enter({ instrument: perp, side: "SHORT" }, { stop: 105, target: 90 });
    expect(fromUnits(balances(db, "B")["futures:position"])).toBeCloseTo(50);
    const position = advance(db, id, [flat(T0, 100), bar(T0 + MIN, 99, 99, 89, 91, { mark: bar(T0 + MIN, 99, 99, 90, 91).bar })], options);
    expect(position.exit_reason).toBe("TARGET");
    expect(fromUnits(position.pnl)).toBeCloseTo(100 - 90 * 1.0005, 6);
    expect(fromUnits(balances(db, "B")["futures:cash"])).toBeCloseTo(200 + fromUnits(position.pnl - position.fees), 7);
    sound();
  });
  it("funding: longs pay a positive rate on mark notional, shorts receive it, never for the settlement before entry", () => {
    const long = enter({ instrument: perp }), short = enter({ instrument: perp, side: "SHORT", key: "K2" }, { stop: 105, target: 90 });
    for (const [id, expected] of [[long.id, -0.0102], [short.id, 0.0102]] as const) {
      const position = advance(db, id, [flat(T0, 100, 0.01), flat(T0 + MIN, 102, 0.0001)], options);
      expect(fromUnits(position.funding)).toBeCloseTo(expected, 8);
      expect(fromUnits(position.cost)).toBeCloseTo(50 + expected, 8);
    }
    sound();
  });
  it("liquidates on a mark gap and loses the margin, never more", () => {
    const { id } = enter({ instrument: perp });
    const position = advance(db, id, [flat(T0, 100), flat(T0 + MIN, 40)], options);
    expect(position).toMatchObject({ status: "LIQUIDATED", pnl: -toUnits(50) });
    expect(fromUnits(balances(db, "B")["futures:cash"])).toBeCloseTo(150 - 0.05, 8);
    sound();
  });
});

describe("time, operator and recovery", () => {
  it("closes at the first open after the holding limit", () => {
    const { id } = enter({ config: { ...DEFAULT_CONFIG, maxHoldHours: 1 } });
    const bars = Array.from({ length: 61 }, (_, i) => bar(T0 + i * MIN, 100 + i / 100, 101, 99, 100));
    expect(advance(db, id, bars, options)).toMatchObject({ exit_reason: "TIME", closed_at: T0 + HOUR });
  });
  it("refuses to skip a bar", () => {
    const { id } = enter();
    expect(() => advance(db, id, [bar(T0 + MIN, 100, 100, 100, 100)], options)).toThrow(/expected the bar/);
  });
  it("replay after downtime equals the uninterrupted run and is marked", () => {
    const bars = [bar(T0, 100, 101, 99, 100), bar(T0 + MIN, 100, 102, 98, 99), bar(T0 + 2 * MIN, 99, 100, 94, 96)];
    const live = enter({ key: "L" }, { qty: 0.5 }), late = enter({ key: "R" }, { qty: 0.5 });
    for (const item of bars) advance(db, live.id, [item], options);
    const replay = advance(db, late.id, bars, { ...options, recovered: () => true });
    const done = advance(db, live.id, [], options);
    expect({ ...replay, id: 0, key: "", recovered: 0 }).toEqual({ ...done, id: 0, key: "" });
    expect([done.recovered, replay.recovered]).toEqual([0, 1]);
  });
  it("operator close works on open and pending trades", () => {
    const open = enter({ key: "1" }, { qty: 0.5 }), pending = enter({ key: "2", type: "LIMIT", price: undefined }, { qty: 0.5 });
    expect(closeNow(db, open.id, 101, T0 + MIN)).toMatchObject({ status: "CLOSED", exit_reason: "OPERATOR" });
    expect(closeNow(db, pending.id, 101, T0 + MIN).status).toBe("CANCELLED");
    expect(livePositions(db)).toEqual([]);
    sound();
  });
});

describe("breakers", () => {
  const lose = (time: number, qty = 1) => { const { id } = enter({ now: time, cursor: time }, { qty }); return advance(db, id, [bar(time, 100, 100, 90, 94)], options); };
  it("three losses in a row pause entries for 4 h, then the count restarts", () => {
    for (let i = 0; i < 3; i++) lose(T0 + i * MIN, 0.1);
    const now = T0 + 5 * MIN;
    markAccount(db, "B", DEFAULT_CONFIG, now);
    expect(activeBreakers(db, "B", now).map((b) => b.kind)).toEqual(["LOSS_STREAK"]);
    markAccount(db, "B", DEFAULT_CONFIG, now + 4 * HOUR + 1);
    expect(activeBreakers(db, "B", now + 4 * HOUR + 1)).toEqual([]);
  });
  it("daily loss counts unrealized losses, cancels working orders and resets at UTC midnight", () => {
    const { id } = enter({}, { qty: 1.9, stop: 80 });
    const pending = enter({ key: "P", type: "LIMIT", price: undefined }, { qty: 0.05 });
    advance(db, id, [bar(T0, 100, 100, 93, 93)], options);
    markAccount(db, "B", DEFAULT_CONFIG, T0 + MIN);
    expect(activeBreakers(db, "B", T0 + MIN).map((b) => b.kind)).toEqual(["DAILY_LOSS"]);
    expect(livePositions(db, "B").map((p) => p.id)).toEqual([id]);
    expect(pending.id).not.toBe(id);
    const tomorrow = Date.UTC(2026, 0, 6, 0, 1);
    markAccount(db, "B", DEFAULT_CONFIG, tomorrow);
    expect(activeBreakers(db, "B", tomorrow)).toEqual([]);
  });
  it("a drawdown halt survives restarts and time; only the operator clears it", () => {
    const { id } = enter({}, { qty: 1.9, stop: 50 });
    advance(db, id, [bar(T0, 100, 100, 75, 76)], options);
    markAccount(db, "B", DEFAULT_CONFIG, T0 + MIN);
    const later = T0 + 72 * HOUR;
    expect(activeBreakers(db, "B", later).map((b) => b.kind)).toEqual(["DRAWDOWN"]);
    expect(resetDrawdown(db, later)).toBe(1);
    markAccount(db, "B", DEFAULT_CONFIG, later);
    expect(activeBreakers(db, "B", later)).toEqual([]);
  });
  it("a global breaker blocks every profile", () => {
    trip(db, "*", "KILL_SWITCH", "test", T0);
    expect(activeBreakers(db, "A", T0)).toHaveLength(1);
  });
});

it("units and exchange steps are exact", () => {
  expect(toUnits(0.1 + 0.2)).toBe(30_000_000);
  expect(() => toUnits(1e9)).toThrow();
  expect(toStep(0.3, 0.1, "down")).toBe(0.3);
  expect(toStep(0.39999, 0.1, "down")).toBe(0.3);
  expect(toStep(1.00001, 1e-5, "up")).toBe(1.00001);
  expect(toStep(123.4567, 1e-7, "down")).toBe(123.4567);
  expect(toStep(7, 5, "up")).toBe(10);
  expect(walletEquity(db, "B", "spot")).toEqual({ equity: 200, cash: 200 });
});
