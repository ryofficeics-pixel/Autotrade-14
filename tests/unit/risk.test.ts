import { describe, expect, it } from "vitest";
import type { Candle, Instrument } from "@/lib/market/types";
import { DEFAULT_CONFIG, configProblems } from "@/lib/risk/config";
import { relation } from "@/lib/risk/correlation";
import { evaluateEntry, type EntryRequest, type Exposure } from "@/lib/risk/evaluate";

const spot: Instrument = { exchange: "BINANCE", marketType: "SPOT", symbol: "XUSDT", nativeSymbol: "XUSDT", baseAsset: "X", quoteAsset: "USDT", settleAsset: null, status: "TRADING", contractType: null, tickSize: 0.01, stepSize: 0.001, minQty: 0.001, minNotional: 5, contractSize: null, listingTime: null, deliveryTime: null };
const perp: Instrument = { ...spot, marketType: "USDT_PERPETUAL" };
const request = (over: Partial<EntryRequest> = {}): EntryRequest => ({
  instrument: spot, key: "K", side: "LONG", type: "MARKET", entry: 100, stop: 95, target: 110, costs: { entryFee: 0.001, exitFee: 0.001, slippage: 0.0005, funding: 0 },
  liquidityCap: 1e6, beta: 1, equity: 400, wallet: { equity: 200, cash: 200 }, exposures: [], breakers: [], lastStopAt: null, now: 1e12, ...over,
});
const held = (over: Partial<Exposure> = {}): Exposure => ({ key: "H", symbol: "HUSDT", market: "spot", side: "LONG", risk: 1, notional: 50, beta: 1, correlation: 0.1, ...over });
const failed = (over: Partial<EntryRequest>, profile = "B", config = DEFAULT_CONFIG) => evaluateEntry(request(over), config, profile).checks.filter((c) => !c.ok).map((c) => c.rule);

describe("sizing", () => {
  it("N = risk / (stop distance + round-trip cost), floored to the step", () => {
    const result = evaluateEntry(request(), DEFAULT_CONFIG, "B");
    expect(result.ok).toBe(true);
    expect(result.qty).toBe(Math.floor(3 / 0.053 / 100 * 1000) / 1000);
    expect(result.plannedRisk).toBe(3);
    expect(result.actualRisk).toBeLessThanOrEqual(3);
    expect(result.actualRisk).toBeGreaterThan(2.9);
  });
  it("caps spot at half the wallet and reports the smaller real risk (spec example)", () => {
    const result = evaluateEntry(request({ stop: 98.74, target: 103 }), DEFAULT_CONFIG, "B");
    expect(result.qty).toBe(1);
    expect(result.actualRisk).toBeCloseTo(1.56, 2);
  });
  it("leverage lowers margin, never raises the risk", () => {
    const one = evaluateEntry(request({ instrument: perp }), { ...DEFAULT_CONFIG, leverage: 1 }, "B");
    const two = evaluateEntry(request({ instrument: perp }), DEFAULT_CONFIG, "B");
    expect(two.qty).toBe(one.qty);
    expect(two.leverage).toBe(2);
  });
  it("respects cash, book liquidity and the exchange minimum", () => {
    expect(evaluateEntry(request({ wallet: { equity: 200, cash: 20 } }), DEFAULT_CONFIG, "B").qty).toBeLessThan(0.2);
    expect(evaluateEntry(request({ liquidityCap: 10 }), DEFAULT_CONFIG, "B").qty).toBe(0.1);
    expect(failed({ liquidityCap: 4 })).toEqual(["MIN_ORDER"]);
  });
  it("rounds the stop away and the target nearer", () => {
    expect(evaluateEntry(request({ stop: 95.009, target: 110.009 }), DEFAULT_CONFIG, "B")).toMatchObject({ stop: 95, target: 110 });
    expect(evaluateEntry(request({ instrument: perp, side: "SHORT", stop: 105.001, target: 89.991 }), DEFAULT_CONFIG, "B")).toMatchObject({ ok: true, stop: 105.01, target: 90 });
  });
});

describe("every rule can reject", () => {
  it.each<[string, Partial<EntryRequest>]>([
    ["INSTRUMENT", { instrument: { ...spot, stepSize: null } }],
    ["INSTRUMENT", { instrument: { ...spot, status: "BREAK" } }],
    ["LEVELS", { side: "SHORT", stop: 105, target: 90 }],
    ["LEVELS", { stop: 101 }],
    ["LEVELS", { entry: NaN }],
    ["BREAKER", { breakers: ["DAILY_LOSS"] }],
    ["DUPLICATE", { exposures: [held({ key: "K" })] }],
    ["COOLDOWN", { lastStopAt: 1e12 - 3 * 3_600_000 }],
    ["CLUSTER_RISK", { exposures: [held({ correlation: 0.8, risk: 3 })] }],
    ["CLUSTER_RISK", { exposures: [held({ correlation: null, risk: 3 })] }],
    ["CLUSTER_RISK", { exposures: [held({ symbol: "XUSDT", market: "futures", risk: 3 })] }],
    ["OPEN_RISK", { exposures: [held({ risk: 9 })] }],
    ["MARKET_POSITIONS", { exposures: [held(), held({ key: "H2" })] }],
    ["NET_BETA", { exposures: [held({ notional: 590 })] }],
  ])("%s %#", (rule, over) => expect(failed(over)).toContain(rule));
  it("stop distance and reward limits", () => {
    expect(failed({ stop: 99.6 })).toContain("STOP_DISTANCE");
    expect(failed({ stop: 91, target: 130 })).toEqual(["STOP_DISTANCE"]);
    expect(failed({ target: 107 })).toContain("GROSS_RR");
    expect(failed({ stop: 99.4, target: 100.95 })).toContain("NET_RR");
  });
  it("accepts exactly at the cooldown end and an uncorrelated second position", () => {
    expect(failed({ lastStopAt: 1e12 - 4 * 3_600_000 })).toEqual([]);
    expect(failed({ exposures: [held()] })).toEqual([]);
    expect(failed({ exposures: [held({ correlation: 0.9, side: "SHORT", market: "futures", risk: 3 })] })).toEqual([]);
  });
  it("a correlated position leaves only the remaining cluster budget", () => {
    const result = evaluateEntry(request({ exposures: [held({ correlation: 0.9, risk: 2 })] }), DEFAULT_CONFIG, "B");
    expect(result.ok).toBe(true);
    expect(result.actualRisk).toBeLessThanOrEqual(1);
  });
  it("liquidation must stay two stop distances away", () => {
    expect(failed({ instrument: perp })).toEqual([]);
    expect(failed({ instrument: perp, stop: 75, target: 160 }, "B", { ...DEFAULT_CONFIG, maxStop: 0.2 })).toContain("LIQUIDATION");
  });
});

describe("config", () => {
  it("accepts the defaults and rejects anything unknown, missing or outside the ceilings", () => {
    expect(configProblems(DEFAULT_CONFIG)).toEqual([]);
    for (const bad of [null, [], {}, { ...DEFAULT_CONFIG, leverage: 3 }, { ...DEFAULT_CONFIG, extra: 1 }, { ...DEFAULT_CONFIG, dailyLoss: NaN }, { ...DEFAULT_CONFIG, maxPositions: 1.5 }, { ...DEFAULT_CONFIG, spotEnabled: "yes" },
      { ...DEFAULT_CONFIG, profiles: { ...DEFAULT_CONFIG.profiles, B: { riskPerTrade: 0.5, maxOpenRisk: 0.02 } } }, { ...DEFAULT_CONFIG, profiles: { B: DEFAULT_CONFIG.profiles.B } }, { ...DEFAULT_CONFIG, minStop: 0.05, maxStop: 0.04 }]) expect(configProblems(bad)).not.toEqual([]);
  });
});

describe("correlation", () => {
  const series = (f: (i: number) => number, n = 721): Candle[] => Array.from({ length: n }, (_, i) => ({ openTime: i * 3_600_000, open: 1, high: 1, low: 1, close: f(i), volume: 1, closeTime: 0 }));
  const base = series((i) => 100 * Math.exp(0.02 * Math.sin(i)));
  it("recovers a known beta and an inverse move", () => {
    expect(relation(series((i) => 5 * Math.exp(0.04 * Math.sin(i))), base)).toMatchObject({ correlation: expect.closeTo(1), beta: expect.closeTo(2) });
    expect(relation(series((i) => Math.exp(-0.02 * Math.sin(i))), base)!.correlation).toBeCloseTo(-1);
  });
  it("is unknown without 90% overlap or without variance", () => {
    expect(relation(base.slice(0, 600), base)).toBeNull();
    expect(relation(series(() => 1), base)).toBeNull();
  });
});
