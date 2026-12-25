import { describe, expect, it } from "vitest";
import { evaluateSignal } from "@/lib/decision/gates";
import { REGIME_BARS, systemRegime } from "@/lib/decision/regime";
import { DEFAULT_CONFIG } from "@/lib/risk/config";
import type { ScanResult } from "@/lib/scoring";
import { buildCostModel } from "@/lib/signals/costs";
import { cheapReason, selectUniverse, type UniverseCandidate } from "@/lib/universe/select";
import type { Candle, Instrument } from "@/lib/market/types";

const result = (over: Partial<ScanResult> = {}) => ({
  symbol: "XUSDT", tier: "A", status: "READY", direction: "LONG", marketType: "SPOT", entryType: "MARKET", entry: 100, stopLoss: 95, takeProfit1: 110, riskRewardT1: 2,
  setup: { type: "BREAKOUT_CONTINUATION", qualityScore: 80, blockers: [] }, costs: buildCostModel({ marketType: "SPOT", side: "LONG" }), ...over,
}) as unknown as ScanResult;
const context = { regime: "BULL" as const, eligible: true, prediction: null, config: DEFAULT_CONFIG };
const failed = (r: ScanResult, c = {}) => evaluateSignal(r, { ...context, ...c }).checks.filter((x) => !x.ok).map((x) => x.rule);

describe("signal gates", () => {
  it("passes a sound setup and says EV was not evaluated", () => {
    const gate = evaluateSignal(result(), context);
    expect(gate.passed).toBe(true);
    expect(gate.checks.find((c) => c.rule === "EV")).toMatchObject({ observed: "NOT_EVALUATED" });
  });
  it("rejects with the rule that failed", () => {
    expect(failed(result({ status: "DEGRADED_DATA" }))).toEqual(["DATA"]);
    expect(failed(result(), { eligible: false })).toEqual(["UNIVERSE"]);
    expect(failed(result(), { regime: "ABNORMAL" })).toEqual(["REGIME"]);
    expect(failed(result({ tier: "NONE" }))).toEqual(["SETUP"]);
    expect(failed(result({ direction: "SHORT" }))).toEqual(["SETUP"]);
    expect(failed(result({ entryType: "WAIT_FOR_CONFIRMATION" }))).toEqual(["SETUP"]);
    expect(failed(result({ costs: undefined }))).toEqual(["SETUP"]);
    expect(failed(result({ riskRewardT1: 1.4, takeProfit1: 107 }))).toEqual(["GROSS_RR"]);
  });
  it("EV uses only a calibrated probability: EV = p·R − (1−p) − cost in R", () => {
    const ev = (p: number) => evaluateSignal(result(), { ...context, prediction: { modelId: "m", pTarget: p } }).checks.find((c) => c.rule === "EV")!;
    expect(ev(0.5).observed).toBeCloseTo(0.5 * 2 - 0.5 - 0.003 / 0.05);
    expect(ev(0.38).ok).toBe(false);
    expect(ev(NaN).ok).toBe(false);
    expect(ev(80).ok).toBe(false); // a quality score is not a probability
  });
});

describe("system regime", () => {
  const hours = (n = REGIME_BARS, last: Partial<Candle> = {}, range = 0.002): Candle[] => Array.from({ length: n }, (_, i) => {
    const wide = range * (1 + 0.5 * Math.sin(i / 50));
    return { openTime: i * 3_600_000, open: 100, high: 100 * (1 + wide), low: 100 * (1 - wide), close: 100, volume: 1, closeTime: (i + 1) * 3_600_000 - 1, ...(i === n - 1 ? last : {}) };
  });
  const btc = (aboveSma100: boolean) => ({ aboveSma100, close: 1, sma100: 1, asOf: 0 });
  const label = (over = {}) => systemRegime({ btcRegime: btc(true), pctAboveEma50: 60, btcH1: hours(REGIME_BARS + 100), ...over }).regime;
  it("labels trend and range", () => {
    expect(label()).toBe("BULL");
    expect(label({ btcRegime: btc(false), pctAboveEma50: 40 })).toBe("BEAR");
    expect(label({ pctAboveEma50: 50 })).toBe("RANGE");
    expect(label({ btcRegime: btc(false) })).toBe("RANGE");
  });
  it("volatility and abnormal moves override", () => {
    const calm = hours(REGIME_BARS);
    expect(label({ btcH1: calm.map((c, i) => (i > calm.length - 20 ? { ...c, high: 102, low: 98 } : c)) })).toBe("HIGH_VOL");
    expect(label({ btcH1: hours(REGIME_BARS, { close: 94, low: 94 }) })).toBe("ABNORMAL");
  });
  it("missing input is never a tradable regime", () => {
    for (const over of [{ btcRegime: null }, { pctAboveEma50: null }, { btcH1: null }, { btcH1: hours(100) }]) expect(label(over)).toBe("ABNORMAL");
  });
});

describe("universe", () => {
  const DAY = 86_400_000, now = 100 * DAY + 60_000;
  const instrument = (symbol: string, over: Partial<Instrument> = {}): Instrument => ({ exchange: "BINANCE", marketType: "SPOT", symbol, nativeSymbol: symbol, baseAsset: symbol.slice(0, -4), quoteAsset: "USDT", settleAsset: null, status: "TRADING", contractType: null, tickSize: 0.01, stepSize: 0.1, minQty: 0.1, minNotional: 5, contractSize: null, listingTime: null, deliveryTime: null, ...over });
  const daily = (volume: number | ((i: number) => number), n = 35): Candle[] => Array.from({ length: n }, (_, i) => ({ openTime: (100 - n + i) * DAY, open: 1, high: 1, low: 1, close: 1, volume: 1, quoteVolume: typeof volume === "number" ? volume : volume(i), closeTime: (101 - n + i) * DAY - 1 }));
  const book = (spread = 0.05, qty = 1_000) => ({ bids: [[100 - spread / 2, qty]] as [number, number][], asks: [[100 + spread / 2, qty]] as [number, number][], time: now });
  const candidate = (symbol: string, over: Partial<UniverseCandidate> = {}): UniverseCandidate => ({ instrument: instrument(symbol), quoteVolume24h: 1e7, daily: daily(1e7), books: [book(), book(), book()], ...over });
  const pick = (items: UniverseCandidate[], size?: number) => selectUniverse(items, { now, maxNotional: 100, size });

  it("ranks by the 7-day median, so a one-day spike does not lead", () => {
    const rows = pick([candidate("SPIKEUSDT", { quoteVolume24h: 9e9, daily: daily((i) => (i === 34 ? 9e9 : 6e6)) }), candidate("STEADYUSDT")]);
    expect(rows.map((r) => [r.instrument.symbol, r.rank])).toEqual([["SPIKEUSDT", 2], ["STEADYUSDT", 1]]);
  });
  it("records one reason per exclusion", () => {
    const reasons = pick([
      candidate("AUSDT", { daily: null }), candidate("BUSDT", { daily: daily(1e7, 29) }), candidate("CUSDT", { daily: daily(1e7).filter((_, i) => i !== 9) }),
      candidate("DUSDT", { books: [] }), candidate("EUSDT", { books: [book(0.2)] }), candidate("FUSDT", { books: [book(0.05, 10)] }), candidate("GUSDT", { daily: daily(1e7).slice(0, -2) }),
    ]).map((r) => r.reason);
    ["unavailable", "listed 29", "gaps", "order book", "median spread", "depth", "stale"].forEach((text, i) => expect(reasons[i]).toContain(text));
  });
  it("uses fewer than 100 when fewer qualify, and cuts at the size", () => {
    expect(pick([candidate("AUSDT"), candidate("BUSDT"), candidate("CUSDT")], 2).filter((r) => r.rank !== null)).toHaveLength(2);
  });
  it("cheap checks: status, tokenized stocks, filters, volume", () => {
    expect(cheapReason(instrument("AUSDT"), 6e6, new Set())).toBeNull();
    expect(cheapReason(instrument("AUSDT", { status: "UNKNOWN" }), 6e6, new Set())).toMatch(/status/);
    expect(cheapReason(instrument("AUSDT"), 6e6, new Set(["AUSDT"]))).toMatch(/stock/);
    expect(cheapReason(instrument("AUSDT", { minNotional: null }), 6e6, new Set())).toMatch(/filters/);
    expect(cheapReason(instrument("AUSDT"), 4e6, new Set())).toMatch(/volume/);
  });
});
