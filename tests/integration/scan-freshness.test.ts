import { expect, it } from "vitest";
import { runScan, type ScanResponseBody } from "@/lib/scan/run-scan";
import { mockMarket } from "../mock-market";

/** A-03/A-04 at the scan level: a bad window is a visible failure, never a result. */
it("a gapped or stale instrument is reported as failed and produces no result", async () => {
  const { fetcher } = mockMarket();
  const broken = async (input: RequestInfo | URL) => {
    const response = await fetcher(input);
    const url = String(input);
    if (!url.includes("/api/v3/klines")) return response;
    const rows = await response.json() as unknown[];
    if (url.includes("C2XUSDT") && url.includes("interval=1h")) return Response.json(rows.filter((_, i) => i !== 100));
    if (url.includes("C3XUSDT") && url.includes("interval=15m")) return Response.json(rows.slice(0, -4));
    return Response.json(rows);
  };
  const scan = (await runScan({ market: "spot", limit: 25, futuresProvider: "auto" }, { fetcher: broken, holdings: [] })).body as ScanResponseBody;
  expect(scan.failures.filter((item) => /missing candles/.test(item))).toEqual([expect.stringContaining("C2XUSDT")]);
  expect(scan.failures.filter((item) => /stale/.test(item))).toEqual([expect.stringContaining("C3XUSDT")]);
  expect(scan.results.some((r) => r.symbol === "C2XUSDT" || r.symbol === "C3XUSDT")).toBe(false);
  expect(scan.results.length).toBeGreaterThan(5);
});
