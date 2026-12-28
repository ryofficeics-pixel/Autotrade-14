import { describe, expect, it } from "vitest";
import { dip, pairState, recovered, rsi2, strongest } from "@/lib/strategies/daily-rules";
import type { Candle } from "@/lib/market/types";
import { isTarget, measureFlow } from "@/lib/strategies/sniper";
import { EMA_RULES } from "@/lib/strategies/ema-vwap";
import { donchianEntry, donchianExit } from "@/lib/strategies/donchian";

const H4 = 14_400_000;
/** 31 days of 4-hour bars, 1M a day; the last three days with this share of taker buys. */
const bars = (buy: number, edit: (i: number) => object = () => ({})) => Array.from({ length: 186 }, (_, i): Candle => ({ openTime: i * H4, closeTime: (i + 1) * H4 - 1, open: 1, high: 1.05, low: 0.95, close: 1, volume: 1e6 / 6, quoteVolume: 1e6 / 6, takerBuyVolume: 1e6 / 6 * (i >= 168 ? buy : 0.5), ...edit(i) }));

describe("sniper", () => {
  it("measures 72 hours of net buying against a normal day", () => {
    const row = measureFlow("XUSDT", bars(0.6), H4)!;
    expect(row.flow).toBeCloseTo(0.6, 9); expect(row.volume).toBeCloseTo(1e6, 3); expect(row.move).toBe(0); expect(row.range).toBeCloseTo(1.05 / 0.95, 9);
    expect(isTarget({ ...row, flow: 0.61, volume: 1e6 })).toBe(true);
    expect(isTarget({ ...row, flow: 0.59, volume: 1e6 })).toBe(false);
  });
  it("gives nothing on a gap, a short history or missing taker volumes", () => {
    expect(measureFlow("XUSDT", bars(0.6).slice(1), H4)).toBeNull();
    expect(measureFlow("XUSDT", bars(0.6, (i) => (i > 100 ? { openTime: (i + 1) * H4 } : {})), H4)).toBeNull();
    expect(measureFlow("XUSDT", bars(0.6, (i) => (i === 9 ? { takerBuyVolume: undefined } : {})), H4)).toBeNull();
  });
});

const flat = (length: number, level: number) => Array.from({ length }, (_, i) => level + (i % 2));

describe("daily rules", () => {
  it("donchian: extremes signal, the exit uses the tightest middle", () => {
    expect(donchianEntry([...flat(19, 95), 100])).toEqual({ side: "LONG", stop: 97.5 });
    expect(donchianEntry([...flat(19, 95), 90])).toEqual({ side: "SHORT", stop: 93 });
    expect(donchianEntry([...flat(18, 95), 100, 97])).toBeNull();
    expect(donchianEntry(flat(19, 95))).toBeNull();
    const up = [...flat(19, 95), 100, 110];
    expect(donchianExit([...up, 102.5], "LONG", 2)).toBe(true);
    expect(donchianExit([...up, 103], "LONG", 2)).toBe(false);
    expect(() => donchianExit(flat(20, 95), "LONG", 2)).toThrow();
  });
  it("strongest: at most two, only risers", () => {
    const rise = (by: number) => [...flat(28, 100), 100 + by];
    expect(strongest([{ symbol: "A", closes: rise(5) }, { symbol: "B", closes: rise(-5) }, { symbol: "C", closes: rise(9) }, { symbol: "D", closes: rise(7) }])).toEqual(["C", "D"]);
    expect(strongest([{ symbol: "B", closes: rise(-5) }])).toEqual([]);
  });
  it("dip: RSI(2) below 10 and above the 200-day average", () => {
    expect(rsi2([1, 2, 3, 4])).toBe(100);
    expect(rsi2([4, 3, 2, 1])).toBe(0);
    const rising = Array.from({ length: 210 }, (_, i) => 100 + i);
    expect(dip([...rising, 290, 270])).toBeLessThan(10);
    expect(dip(rising)).toBeNull();
    expect(dip([...rising, 200, 150])).toBeNull();
    expect(dip([...rising.slice(-150), 290, 270])).toBeNull();
    expect(recovered([1, 1, 1, 1, 2])).toBe(true);
  });
  it("pair: enters at 2, leaves inside 0.5 or after 30 days and then waits for the middle", () => {
    const btc = (n: number) => Array(n).fill(1000);
    const state = (tail: number[]) => { const eth = [...flat(100, 100), ...tail]; return pairState(eth, btc(eth.length)); };
    expect(state([])).toMatchObject({ side: 0 });
    expect(state([110])).toMatchObject({ side: -1, days: 0 });
    expect(state([90])).toMatchObject({ side: 1, days: 0 });
    expect(state([110, 111])).toMatchObject({ side: -1, days: 1 });
    expect(state([110, 100])).toMatchObject({ side: 0 });
    const climb = Array.from({ length: 31 }, (_, i) => 110 * 1.03 ** i);
    expect(state(climb.slice(0, 30))).toMatchObject({ side: -1, days: 29 });
    expect(state(climb)).toMatchObject({ side: 0 });
    expect(() => pairState([1, 2], [1, 2])).toThrow();
  });
});

describe("EMA/VWAP", () => {
  const [gold, nasdaq] = EMA_RULES;
  it("knows the sessions, also across the US clock change", () => {
    expect(["2026-12-28T00:00Z", "2026-12-28T09:55Z", "2026-12-28T10:00Z", "2026-12-26T03:00Z"].map((t) => gold.open(Date.parse(t)))).toEqual([true, true, false, false]);
    expect(["2026-12-28T14:15Z", "2026-12-28T14:30Z", "2026-12-28T20:45Z", "2026-12-28T21:00Z", "2026-07-06T13:30Z", "2026-07-06T20:00Z", "2026-07-05T15:00Z"].map((t) => nasdaq.open(Date.parse(t)))).toEqual([false, true, true, false, true, false, false]);
  });
  it("starts the VWAP at the opening bell and gives no signal when that candle is missing", () => {
    const open = Date.parse("2026-12-28T14:30Z"), step = 900_000;
    const make = (from: number, to: number) => Array.from({ length: to - from }, (_, k): Candle => { const i = from + k, close = i < 0 ? 200 : 100 + i; return { openTime: open + i * step, closeTime: open + (i + 1) * step - 1, open: close, high: close, low: close, close, volume: 5 }; });
    const states = nasdaq.states(make(-20, 24));
    expect(states[19].enter).toBeNull(); expect(states[20].enter).toBeNull();
    // Above the session VWAP long before the 9 EMA has come down from yesterday's 200.
    expect(states[22]).toMatchObject({ enter: null, hold: "SHORT" }); expect(states.at(-1)).toMatchObject({ enter: "LONG", hold: "LONG" });
    expect(nasdaq.states(make(1, 20)).every((state) => state.enter === null)).toBe(true);
  });
});
