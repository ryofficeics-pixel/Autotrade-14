import { configFor } from "../decision/strategies";
import type { Position } from "../portfolio/engine";
import { livePositions } from "../portfolio/engine";
import { activeBreakers, entryBlocks, type AccountRow, type Breaker } from "../portfolio/monitor";
import { balances } from "../portfolio/ledger";
import { equityCurve, performance, type Performance } from "../portfolio/performance";
import type { RiskConfig } from "../risk/config";
import type { Check } from "../risk/evaluate";
import { all, getMeta, one, type Db } from "../store/db";
import { fromUnits } from "../units";

/** What the UI shows. All numbers are computed here; the browser only formats them. */
export interface PaperPosition {
  id: number; profile: string; key: string; symbol: string; market: string; side: string; setup: string; status: string; orderStatus: string; orderType: string;
  qty: number; orderQty: number; entry: number | null; limit: number; mark: number; stop: number; target: number; liquidation: number | null; leverage: number;
  notional: number; margin: number; risk: number; unrealized: number | null; fees: number; funding: number; openedAt: number | null; markAt: number; recovered: boolean;
}
export interface PaperAccount {
  profile: string; equity: number; deposit: number; realized: number; unrealized: number; dailyLoss: number; drawdown: number; riskPerTrade: number;
  openRisk: number; cash: { spot: number; futures: number }; positions: number; breakers: Array<Pick<Breaker, "kind" | "detail" | "until">>;
}
export interface PaperState {
  now: number; heartbeat: number | null; blocks: string[]; config: RiskConfig; configVersion: number; accounts: PaperAccount[]; positions: PaperPosition[];
  universe: Array<{ market: string; day: string; eligible: number; checked: number }>;
  scan: { candleClose: number; finishedAt: number; durationMs: number; regime: string; reason: string; scanned: number; failed: number; outcome: Record<string, number> } | null;
  commands: Array<{ id: number; command: string; createdAt: number; doneAt: number | null; result: string | null }>;
  events: Array<{ id: number; time: number; level: string; code: string; detail: string }>;
}

function toView(row: Position): PaperPosition {
  const qty = Number(row.qty), long = row.side === "LONG" ? 1 : -1;
  return {
    id: row.id, profile: row.profile, key: row.key, symbol: (JSON.parse(row.instrument) as { symbol: string }).symbol, market: row.market, side: row.side, setup: row.setup, status: row.status,
    orderStatus: row.order_status, orderType: row.order_type, qty, orderQty: Number(row.order_qty), entry: row.entry, limit: row.limit_price, mark: row.mark, stop: row.stop, target: row.target,
    liquidation: row.liquidation, leverage: row.leverage, notional: qty * row.mark, margin: fromUnits(row.cost), risk: fromUnits(row.actual_risk),
    unrealized: row.entry === null ? null : long * (row.mark - row.entry) * qty - fromUnits(row.fees) + fromUnits(row.funding),
    fees: fromUnits(row.fees), funding: fromUnits(row.funding), openedAt: row.opened_at, markAt: row.cursor, recovered: row.recovered === 1,
  };
}

export function paperState(db: Db, now: number): PaperState | null {
  const stored = one<{ id: number; json: string }>(db, "SELECT id, json FROM config_versions ORDER BY id DESC LIMIT 1");
  if (!stored) return null;
  const config = JSON.parse(stored.json) as RiskConfig;
  const live = livePositions(db);
  const scan = one<{ candle_close: number; finished_at: number; duration_ms: number; regime: string; scanned: number; failed: number; detail: string }>(db, "SELECT * FROM scans ORDER BY candle_close DESC LIMIT 1");
  const detail = scan ? JSON.parse(scan.detail) as { reason: string; outcome: Record<string, number> } : null;
  return {
    now, heartbeat: Number(getMeta(db, "heartbeat")) || null, blocks: entryBlocks(db, now), config, configVersion: stored.id,
    accounts: all<AccountRow>(db, "SELECT * FROM accounts ORDER BY profile").map((account) => {
      const balance = balances(db, account.profile);
      const closed = one<{ net: number | null }>(db, "SELECT SUM(pnl - fees + funding) AS net FROM positions WHERE profile = ? AND status IN ('CLOSED','LIQUIDATED')", account.profile)!.net ?? 0;
      const own = live.filter((position) => position.profile === account.profile);
      return {
        profile: account.profile, equity: fromUnits(account.equity), deposit: fromUnits(-balance.capital), realized: fromUnits(closed), unrealized: fromUnits(account.equity + balance.capital - closed),
        dailyLoss: Math.max(0, (account.day_start - account.equity) / account.day_start), drawdown: (account.peak - account.equity) / account.peak, riskPerTrade: configFor(config, account.profile).profiles[account.profile].riskPerTrade,
        openRisk: own.reduce((sum, position) => sum + fromUnits(position.actual_risk), 0) / fromUnits(account.equity), cash: { spot: fromUnits(balance["spot:cash"]), futures: fromUnits(balance["futures:cash"]) },
        positions: own.length, breakers: activeBreakers(db, account.profile, now).map(({ kind, detail: text, until }) => ({ kind, detail: text, until })),
      };
    }),
    positions: live.map(toView),
    universe: all(db, `SELECT u.market, u.day, COUNT(u.rank) AS eligible, COUNT(*) AS checked FROM universe u JOIN (SELECT market, MAX(day) AS day FROM universe GROUP BY market) latest
      ON u.market = latest.market AND u.day = latest.day GROUP BY u.market ORDER BY u.market DESC`),
    scan: scan && detail ? { candleClose: scan.candle_close, finishedAt: scan.finished_at, durationMs: scan.duration_ms, regime: scan.regime, scanned: scan.scanned, failed: scan.failed, reason: detail.reason, outcome: detail.outcome } : null,
    commands: all(db, "SELECT id, command, created_at AS createdAt, done_at AS doneAt, result FROM commands ORDER BY id DESC LIMIT 10"),
    events: all(db, "SELECT id, time, level, code, detail FROM events ORDER BY id DESC LIMIT 30"),
  };
}

export interface PaperPerformance { profiles: Array<Performance & { curve: Array<[number, number]> }> }
export const paperPerformance = (db: Db): PaperPerformance => ({
  profiles: all<{ profile: string }>(db, "SELECT profile FROM accounts ORDER BY profile").map(({ profile }) => ({ ...performance(db, profile), curve: equityCurve(db, profile) })),
});

export interface JournalRow {
  signalId: number; candleClose: number; key: string; side: string; setup: string; signalVersion: string; profile: string | null; action: string; failed: string[];
  positionId: number | null; status: string | null; entry: number | null; exit: number | null; exitReason: string | null; net: number | null; r: number | null; recovered: boolean;
}

/** Every signal with a trade plan, newest first: one row per profile decision, or one row when no profile was asked. */
export function journal(db: Db, limit: number): JournalRow[] {
  const names = (json: string | null) => (json ? (JSON.parse(json) as Check[]).filter((check) => !check.ok).map((check) => check.rule) : []);
  return all<Record<string, never> & { id: number; candle_close: number; key: string; side: string; signal_version: string; passed: number; gates: string; plan: string; profile: string | null; action: string | null; checks: string | null; position_id: number | null; status: string | null; entry: number | null; exit_price: number | null; exit_reason: string | null; net: number | null; risk: number | null; recovered: number | null }>(db, `
    SELECT s.id, s.candle_close, s.key, s.side, s.signal_version, s.passed, s.gates, s.plan, d.profile, d.action, d.checks, p.id AS position_id, p.status, p.entry, p.exit_price, p.exit_reason,
      p.pnl - p.fees + p.funding AS net, p.actual_risk AS risk, p.recovered
    FROM signals s LEFT JOIN decisions d ON d.signal_id = s.id LEFT JOIN positions p ON p.decision_id = d.id ORDER BY s.id DESC, d.profile LIMIT ?`, limit).map((row) => {
    const done = row.status === "CLOSED" || row.status === "LIQUIDATED";
    return {
      signalId: row.id, candleClose: row.candle_close, key: row.key, side: row.side, setup: (JSON.parse(row.plan) as { setup: string }).setup, signalVersion: row.signal_version, profile: row.profile,
      action: row.action ?? (row.passed ? "NO_QUOTE" : "NO_TRADE"), failed: row.action ? names(row.checks) : names(row.gates), positionId: row.position_id, status: row.status, entry: row.entry, exit: row.exit_price,
      exitReason: row.exit_reason, net: done ? fromUnits(row.net!) : null, r: done ? row.net! / row.risk! : null, recovered: row.recovered === 1,
    };
  });
}

export function journalCsv(rows: JournalRow[]): string {
  const cell = (value: unknown) => {
    const text = value === null ? "" : Array.isArray(value) ? value.join(" ") : String(value);
    return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const columns = ["signalId", "candleClose", "key", "side", "setup", "signalVersion", "profile", "action", "failed", "positionId", "status", "entry", "exit", "exitReason", "net", "r", "recovered"] as const;
  return [columns.join(), ...rows.map((row) => columns.map((column) => cell(column === "candleClose" ? new Date(row.candleClose).toISOString() : row[column])).join())].join("\r\n") + "\r\n";
}
