import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as paper from "@/app/api/paper/route";
import * as journalRoute from "@/app/api/paper/journal/route";
import * as performanceRoute from "@/app/api/paper/performance/route";
import type { PaperPerformance, PaperState } from "@/lib/paper/snapshot";
import { closeNow, submit } from "@/lib/portfolio/engine";
import { markAccount } from "@/lib/portfolio/monitor";
import { DEFAULT_CONFIG } from "@/lib/risk/config";
import { one, openDb, run } from "@/lib/store/db";
import { boot } from "@/worker/cycle";

const folder = mkdtempSync(join(tmpdir(), "at14-"));
const TOKEN = "test-token-0123456789";
let client = 0;
const post = (body: unknown, token: string | null = TOKEN) => paper.POST(new Request("http://x/api/paper", { method: "POST", headers: { "x-forwarded-for": `c${client++}`, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: typeof body === "string" ? body : JSON.stringify(body) }));

beforeAll(async () => {
  process.env.AT14_DB = join(folder, "at14.db");
  process.env.OPERATOR_TOKEN = TOKEN;
  expect((await paper.GET()).status).toBe(503); // before the worker ran
  expect((await post({ command: "KILL" })).status).toBe(503);
  const now = Date.now(), db = openDb();
  boot(db, now - 60_000);
  const instrument = { symbol: "XUSDT", marketType: "SPOT", stepSize: 0.001 } as never;
  const trade = () => submit(db, { profile: "B", decisionId: null, key: "BINANCE:SPOT:XUSDT", instrument, side: "LONG", setup: "S", type: "MARKET", price: 100, feeRate: 0.001, makerRate: 0.001, slippage: 0, config: DEFAULT_CONFIG, now, cursor: 0, risk: { ok: true, checks: [], qty: 0.5, entry: 100, stop: 95, target: 110, leverage: 1, plannedRisk: 3, actualRisk: 2.5 } as never });
  closeNow(db, trade().id, 110, now);
  trade();
  markAccount(db, "B", DEFAULT_CONFIG, now);
  run(db, "INSERT INTO signals VALUES (1, 'BINANCE:SPOT:XUSDT', 0, 'v', 'LONG', 0, ?, ?, 0)", JSON.stringify([{ rule: "REGIME", ok: false }]), JSON.stringify({ setup: 'A,"B"' }));
  db.close();
});
afterAll(() => { delete process.env.AT14_DB; delete process.env.OPERATOR_TOKEN; rmSync(folder, { recursive: true }); });

describe("paper API", () => {
  it("reports accounts and positions with consistent money", async () => {
    const state = await (await paper.GET()).json() as PaperState;
    const b = state.accounts.find((account) => account.profile === "B")!;
    expect(b).toMatchObject({ deposit: 400, positions: 1 });
    expect(b.realized).toBeCloseTo(5 - 0.05 - 0.055);
    expect(b.deposit + b.realized + b.unrealized).toBeCloseTo(b.equity);
    expect(state.positions[0]).toMatchObject({ profile: "B", symbol: "XUSDT", qty: 0.5, entry: 100, notional: 50 });
    expect(JSON.stringify(state)).not.toContain(TOKEN);
  });
  it("performance and journal, CSV quoted", async () => {
    const result = await (await performanceRoute.GET()).json() as PaperPerformance;
    expect(result.profiles.map((p) => [p.profile, p.trades, p.profitFactor])).toEqual([["A", 0, null], ["B", 1, null], ["C", 0, null], ["D", 0, null], ["E", 0, null], ["F", 0, null], ["G", 0, null], ["H", 0, null], ["I", 0, null], ["J", 0, null], ["K", 0, null]]);
    expect((await (await journalRoute.GET(new Request("http://x/"))).json()).rows).toMatchObject([{ action: "NO_TRADE", failed: ["REGIME"], profile: null }]);
    const csv = await (await journalRoute.GET(new Request("http://x/?format=csv"))).text();
    expect(csv.split("\r\n")[1]).toContain('LONG,"A,""B""",v,,NO_TRADE,REGIME');
  });
  it("commands need the operator token", async () => {
    expect((await post({ command: "KILL" }, null)).status).toBe(401);
    expect((await post({ command: "KILL" }, "wrong-token-0123456789")).status).toBe(401);
    process.env.OPERATOR_TOKEN = "short";
    expect((await post({ command: "KILL" }, "short")).status).toBe(503);
    process.env.OPERATOR_TOKEN = TOKEN;
  });
  it.each([["{"], [{}], [{ command: "BUY" }], [{ command: "KILL", params: { x: 1 } }], [{ command: "SKIP_GAP", params: { id: "1; DROP" } }], [{ command: "SET_CONFIG", params: { config: { ...DEFAULT_CONFIG, leverage: 20 } } }], [{ command: "KILL", extra: 1 }]])("rejects %j", async (body) => {
    expect((await post(body)).status).toBe(400);
  });
  it("queues a valid command for the worker and changes nothing itself", async () => {
    expect((await post({ command: "CLOSE_ALL" })).status).toBe(202);
    const db = openDb();
    expect(one(db, "SELECT command, done_at FROM commands")).toEqual({ command: "CLOSE_ALL", done_at: null });
    expect(one(db, "SELECT COUNT(*) AS n FROM positions WHERE status = 'OPEN'")).toEqual({ n: 1 });
    db.close();
  });
});
