import { describe, expect, it } from "vitest";
import { positions } from "@/research/strategies/trend";

describe("Donchian position", () => {
  it("enters on a new high, holds above the ratcheting midpoint, exits at or below it", () => {
    // n=3: midpoints 11, 12, 13, then 13 again although the channel falls.
    expect([...positions([10, 11, 12, 13, 14, 13.5, 13, 12.5], 3, false)]).toEqual([0, 0, 1, 1, 1, 1, 0, 0]);
  });
  it("mirrors for shorts and only shorts when asked", () => {
    const close = [14, 13, 12, 11, 10, 10.5, 11, 11.5];
    expect([...positions(close, 3, true)]).toEqual([0, 0, -1, -1, -1, -1, 1, 1]);
    expect([...positions(close, 3, false)]).toEqual([0, 0, 0, 0, 0, 0, 1, 1]);
  });
  it("uses no future bar", () => {
    const close = Array.from({ length: 80 }, (_, i) => 100 + 10 * Math.sin(i / 5) + i / 7);
    const full = positions(close, 20, true);
    for (let t = 20; t < 80; t++) expect(positions(close.slice(0, t + 1), 20, true)[t]).toBe(full[t]);
  });
  it("flattens on a missing day and needs a full window again", () => {
    expect([...positions([1, 2, 3, NaN, 4, 5, 6], 3, false)]).toEqual([0, 0, 1, 0, 0, 0, 1]);
  });
});
