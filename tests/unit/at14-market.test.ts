import { parseGateContract } from "@/lib/market/futures/gate-usdt";
import { describe, expect, it } from "vitest";
import { candleProblem } from "@/lib/market/freshness";
import { depthNotional, parseBook, spreadBps, takePrice } from "@/lib/market/book";
import { consecutive } from "@/lib/market/minute-bars";
import { makeCandles } from "../helpers";
import type { Candle } from "@/lib/market/types";

const MIN = 60_000, HOUR = 3_600_000;

describe("candle freshness and gaps", () => {
  const candles = makeCandles(60);
  const close = candles.at(-1)!.closeTime;
  it("accepts a fresh window and rejects it one interval + 60 s after the last close", () => {
    expect(candleProblem(candles, "1h", close + HOUR + MIN)).toBeNull();
    expect(candleProblem(candles, "1h", close + HOUR + MIN + 1)).toMatch(/stale/);
  });
  it("rejects a missing candle and an empty window", () => {
    expect(candleProblem(candles.filter((_, i) => i !== 30), "1h", close)).toMatch(/1 missing/);
    expect(candleProblem([], "1h", close)).toMatch(/no 1h/);
  });
});

describe("order book", () => {
  const book = parseBook({ bids: [["99.9", "10"], ["99", "50"]], asks: [["100.1", "10"], ["101", "50"]] }, 1, 5)!;
  it("measures spread, depth near mid and the average taking price", () => {
    expect(spreadBps(book)).toBeCloseTo(20);
    expect(depthNotional(book, "asks")).toBeCloseTo(1_001);
    expect(takePrice(book, "BUY", 20)).toBeCloseTo((10 * 100.1 + 10 * 101) / 20);
    expect(takePrice(book, "SELL", 61)).toBeNull();
  });
  it("scales Gate contracts to base units", () => {
    expect(parseBook({ bids: [{ p: "1", s: 5 }], asks: [{ p: "2", s: 7 }] }, 10, 0)!.asks[0]).toEqual([2, 70]);
  });
  it("rejects crossed, unsorted, empty and malformed books", () => {
    expect(parseBook({ bids: [["101", "1"]], asks: [["100", "1"]] }, 1, 0)).toBeNull();
    expect(parseBook({ bids: [["98", "1"], ["99", "1"]], asks: [["100", "1"]] }, 1, 0)).toBeNull();
    expect(parseBook({ bids: [], asks: [["100", "1"]] }, 1, 0)).toBeNull();
    expect(parseBook({ bids: [["x", "1"]], asks: [["100", "1"]] }, 1, 0)).toBeNull();
    expect(parseBook(null, 1, 0)).toBeNull();
  });
});

describe("minute bars", () => {
  const bar = (i: number): Candle => ({ openTime: i * MIN, open: 1, high: 1, low: 1, close: 1, volume: 1, closeTime: (i + 1) * MIN - 1 });
  it("stops before a missing minute or a missing mark instead of skipping it", () => {
    expect(consecutive([bar(1), bar(2), bar(4)], null, [], MIN, HOUR)).toHaveLength(2);
    expect(consecutive([bar(1), bar(2)], [bar(1)], [], MIN, HOUR)).toHaveLength(1);
    expect(consecutive([bar(2)], null, [], MIN, HOUR)).toHaveLength(0);
  });
  it("attaches a settlement stamped late, and waits for one that may not be published yet", () => {
    const at = 480;
    const rate = consecutive([bar(at)], [bar(at)], [{ time: at * MIN + 7, rate: 0.0001 }], at * MIN, at * MIN + MIN);
    expect(rate[0].funding).toBe(0.0001);
    expect(consecutive([bar(at)], [bar(at)], [], at * MIN, at * MIN + MIN)).toHaveLength(0);
    expect(consecutive([bar(at)], [bar(at)], [], at * MIN, at * MIN + 3 * MIN)).toHaveLength(1);
  });
});

describe("Gate contracts that trade in fractions", () => {
  it("skips book levels rounded to size 0; a side with only zeros or a negative size is no book", () => {
    const side = (sizes: number[], step: number) => sizes.map((s, i) => ({ s, p: String(100 + step * (i + 1)) }));
    expect(parseBook({ asks: side([0, 5], 1), bids: side([3, 0], -1) }, 0.01, 0)).toEqual({ asks: [[102, 0.05]], bids: [[99, 0.03]], time: 0 });
    expect(parseBook({ asks: side([0, 0], 1), bids: side([3], -1) }, 1, 0)).toBeNull();
    expect(parseBook({ asks: side([-1], 1), bids: side([3], -1) }, 1, 0)).toBeNull();
  });
  const contract = (over: object) => ({ name: "ETH_USDT", status: "trading", type: "direct", contract_type: "", quanto_multiplier: "0.01", order_price_round: "0.01", launch_time: 1, ...over });
  it("report minimum 0: one whole contract is used instead of dropping ETH, SOL and XRP", () => {
    expect(parseGateContract(contract({ order_size_min: 0, enable_decimal: true })).instrument).toMatchObject({ minQty: 0.01, stepSize: 0.01 });
  });
  it("a missing minimum stays unknown", () => {
    expect(parseGateContract(contract({ enable_decimal: true })).instrument!.minQty).toBeNull();
    expect(parseGateContract(contract({ order_size_min: null, enable_decimal: true })).instrument!.minQty).toBeNull();
    expect(parseGateContract(contract({ order_size_min: 0, enable_decimal: false })).instrument!.minQty).toBeNull();
  });
});
