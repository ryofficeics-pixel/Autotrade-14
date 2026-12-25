import { describe, expect, it } from "vitest";
import type { Candle } from "@/lib/market/types";
import { stepEntry, stepExit } from "@/lib/execution/fill";
import { DEFAULT_SIMULATION_CONFIG, simulateTrade, type SignalPlan } from "@/research/backtest/simulator";

const HOUR = 3_600_000;
const bar = (i: number, open: number, high: number, low: number, close: number): Candle => ({ openTime: i * HOUR, open, high, low, close, volume: 1_000, closeTime: (i + 1) * HOUR - 1 });
const plan = (over: Partial<SignalPlan> = {}): SignalPlan => ({
  symbol: "X", signalIndex: 0, signalTime: HOUR - 1, entryType: "MARKET", entry: 100, stopLoss: 95, target: 110, setupType: "TREND_PULLBACK", regime: "r", tier: "B", qualityScore: 60,
  marketContext: { riskMode: "NEUTRAL", btcTrend1h: "range", btcTrend4h: "range", btcVolatility: "normal", reason: "" }, ...over,
});
const LONG = { side: "LONG", stop: 95, target: 110 } as const;
const SHORT = { side: "SHORT", stop: 105, target: 90 } as const;

describe("simulator defects from the audit", () => {
  it("A-01: a market entry that opens beyond the stop is never filled", () => {
    const long = simulateTrade(plan(), [bar(0, 100, 100, 100, 100), bar(1, 90, 96, 89, 95), bar(2, 95, 96, 94, 95)], DEFAULT_SIMULATION_CONFIG);
    expect(long).toMatchObject({ outcome: "INVALIDATED_BEFORE_FILL", netReturnPct: 0 });
    const short = simulateTrade(plan({ direction: "SHORT", marketType: "USDT_PERPETUAL", stopLoss: 105, target: 90 }), [bar(0, 100, 100, 100, 100), bar(1, 106, 107, 104, 105)]);
    expect(short.outcome).toBe("INVALIDATED_BEFORE_FILL");
  });
  it("A-02: the bar that fills a limit order cannot also take profit", () => {
    const result = simulateTrade(plan({ entryType: "LIMIT" }), [bar(0, 105, 105, 105, 105), bar(1, 105, 111, 99, 104), bar(2, 104, 105, 94, 95)]);
    expect(result).toMatchObject({ outcome: "FILLED_LOSS", exitIndex: 2 });
  });
});

describe("stepEntry", () => {
  const limit = { type: "LIMIT", price: 100, ...LONG } as const;
  it("needs the price to trade through a limit, not only touch it", () => {
    expect(stepEntry(limit, bar(1, 102, 103, 100, 101)).status).toBe("WAIT");
    expect(stepEntry(limit, bar(1, 102, 103, 99.9, 101))).toEqual({ status: "FILL", price: 100, maker: true });
    expect(stepEntry({ type: "LIMIT", price: 100, ...SHORT }, bar(1, 98, 100, 97, 99)).status).toBe("WAIT");
    expect(stepEntry({ type: "LIMIT", price: 100, ...SHORT }, bar(1, 98, 100.1, 97, 99)).status).toBe("FILL");
  });
  it("a limit already crossed at the open fills as taker at the limit price", () => {
    expect(stepEntry(limit, bar(1, 98, 99, 97, 98))).toEqual({ status: "FILL", price: 100, maker: false });
  });
  it("cancels when the bar opens at or beyond the stop or the target", () => {
    for (const type of ["LIMIT", "MARKET"] as const) {
      expect(stepEntry({ type, price: 100, ...LONG }, bar(1, 95, 101, 94, 100)).status).toBe("CANCEL");
      expect(stepEntry({ type, price: 100, ...SHORT }, bar(1, 105, 106, 99, 100)).status).toBe("CANCEL");
      expect(stepEntry({ type, price: 100, ...LONG }, bar(1, 111, 112, 99, 100)).status).toBe("CANCEL");
    }
  });
});

describe("stepExit", () => {
  it("stop wins when one bar touches both levels", () => {
    expect(stepExit(LONG, bar(1, 100, 111, 94, 100))).toEqual({ reason: "STOP", price: 95, gap: false, collision: true });
    expect(stepExit(SHORT, bar(1, 100, 106, 89, 100))).toEqual({ reason: "STOP", price: 105, gap: false, collision: true });
  });
  it("a gap beyond the stop exits at the open", () => {
    expect(stepExit(LONG, bar(1, 92, 96, 91, 95))).toMatchObject({ reason: "STOP", price: 92, gap: true });
    expect(stepExit(SHORT, bar(1, 108, 109, 104, 105))).toMatchObject({ reason: "STOP", price: 108, gap: true });
  });
  it("target is ignored on a limit fill bar, the stop is not", () => {
    expect(stepExit(LONG, bar(1, 105, 111, 99, 104), { limitFillBar: true })).toBeNull();
    expect(stepExit(LONG, bar(1, 105, 111, 94, 104), { limitFillBar: true })).toMatchObject({ reason: "STOP", price: 95 });
    // Opened beyond the stop is impossible for a filled limit; the fill bar's open predates the position.
    expect(stepExit(SHORT, bar(1, 99, 106, 89, 100), { limitFillBar: true })).toMatchObject({ reason: "STOP", price: 105 });
  });
  it("the mark price also triggers the stop, and liquidation when the bar gaps past it", () => {
    const mark = { open: 100, high: 101, low: 94.9 };
    expect(stepExit(LONG, bar(1, 100, 101, 96, 100), { mark })).toMatchObject({ reason: "STOP", price: 95 });
    expect(stepExit(LONG, bar(1, 60, 61, 50, 55), { mark: { open: 50, high: 55, low: 49 }, liquidation: 51 })).toMatchObject({ reason: "LIQUIDATION", price: 51 });
    expect(stepExit(SHORT, bar(1, 150, 151, 149, 150), { mark: { open: 150, high: 151, low: 149 }, liquidation: 148 })).toMatchObject({ reason: "LIQUIDATION" });
    // The stop sits before the liquidation price: an orderly move stops out first.
    expect(stepExit(LONG, bar(1, 100, 101, 50, 55), { mark: { open: 100, high: 101, low: 50 }, liquidation: 51 })).toMatchObject({ reason: "STOP", price: 95 });
  });
});
