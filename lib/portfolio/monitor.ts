import type { RiskConfig } from "../risk/config";
import { all, getMeta, logEvent, one, run, transaction, type Db } from "../store/db";
import { toUnits } from "../units";
import { accountEquity, cancelOrder, livePositions, utcDay } from "./engine";
import { invariantProblems } from "./ledger";

export type BreakerKind = "DAILY_LOSS" | "DRAWDOWN" | "LOSS_STREAK" | "INVARIANT" | "KILL_SWITCH" | "RESTART_LOOP";
export interface Breaker { id: number; profile: string; kind: BreakerKind; since: number; until: number | null; detail: string; cleared_at: number | null }
export interface AccountRow { profile: string; opened_at: number; equity: number; peak: number; day: string; day_start: number; streak_from: number }

/** Profile `*` applies to every profile. */
export const activeBreakers = (db: Db, profile: string, now: number): Breaker[] =>
  all<Breaker>(db, "SELECT * FROM breakers WHERE profile IN (?, '*') AND cleared_at IS NULL AND (until IS NULL OR until > ?) ORDER BY id", profile, now);

export function trip(db: Db, profile: string, kind: BreakerKind, detail: string, now: number, until: number | null = null): void {
  transaction(db, () => {
    if (activeBreakers(db, profile, now).some((breaker) => breaker.kind === kind && breaker.profile === profile)) return;
    run(db, "INSERT INTO breakers (profile, kind, since, until, detail) VALUES (?, ?, ?, ?, ?)", profile, kind, now, until, detail);
    logEvent(db, now, "warn", `BREAKER_${kind}`, `${profile}: ${detail}`);
    // Working entry orders are entries too.
    for (const position of livePositions(db, profile === "*" ? undefined : profile)) if (position.order_status === "WORKING") cancelOrder(db, position.id, `breaker ${kind}`, now);
  });
}

export const clearBreakers = (db: Db, kinds: BreakerKind[], now: number): number =>
  Number(run(db, `UPDATE breakers SET cleared_at = ? WHERE cleared_at IS NULL AND kind IN (${kinds.map(() => "?").join()})`, now, ...kinds).changes);

const HEALTHY_FOR = 5 * 60_000;
/** Reasons outside the stored breakers that forbid entries now. */
export function entryBlocks(db: Db, now: number): string[] {
  const blocks: string[] = [];
  if (now - Number(getMeta(db, "unhealthy_at") ?? 0) < HEALTHY_FOR) blocks.push("DATA_UNHEALTHY");
  if (one(db, "SELECT id FROM positions WHERE status = 'NEEDS_REVIEW' LIMIT 1")) blocks.push("NEEDS_REVIEW");
  return blocks;
}

/** Record equity and trip loss breakers. Call after every price update. Equity includes unrealized P&L and exit costs. */
export function markAccount(db: Db, profile: string, config: RiskConfig, now: number, options: { audit?: boolean } = {}): AccountRow {
  return transaction(db, () => {
    const account = one<AccountRow>(db, "SELECT * FROM accounts WHERE profile = ?", profile)!;
    if (options.audit !== false) {
      const problems = invariantProblems(db, profile);
      if (problems.length) trip(db, profile, "INVARIANT", problems.join("; "), now);
    }
    const equity = toUnits(accountEquity(db, profile));
    const day = utcDay(now);
    if (day !== account.day) {
      // The last value seen before midnight, not the first one after it: a loss during downtime counts today.
      account.day = day;
      account.day_start = account.equity;
    }
    account.equity = equity;
    account.peak = Math.max(account.peak, equity);
    run(db, "INSERT INTO equity VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET equity = excluded.equity", profile, now, equity);

    const daily = (account.day_start - equity) / account.day_start;
    if (daily >= config.dailyLoss) trip(db, profile, "DAILY_LOSS", `down ${(daily * 100).toFixed(2)}% today, limit ${config.dailyLoss * 100}%`, now, Date.parse(day) + 86_400_000);
    const drawdown = (account.peak - equity) / account.peak;
    if (drawdown >= config.drawdown) trip(db, profile, "DRAWDOWN", `down ${(drawdown * 100).toFixed(2)}% from peak, limit ${config.drawdown * 100}%`, now);
    const recent = all<{ net: number }>(db, "SELECT pnl - fees + funding AS net FROM positions WHERE profile = ? AND status IN ('CLOSED','LIQUIDATED') AND closed_at > ? ORDER BY closed_at DESC, id DESC LIMIT ?", profile, account.streak_from, config.lossStreak);
    if (recent.length === config.lossStreak && recent.every((trade) => trade.net < 0)) {
      trip(db, profile, "LOSS_STREAK", `${config.lossStreak} losses in a row`, now, now + config.streakCooldownHours * 3_600_000);
      account.streak_from = now;
    }
    run(db, "UPDATE accounts SET equity = ?, peak = ?, day = ?, day_start = ?, streak_from = ? WHERE profile = ?", account.equity, account.peak, account.day, account.day_start, account.streak_from, profile);
    return account;
  });
}

/** Operator restart after a drawdown halt: the peak restarts at current equity, otherwise the breaker would trip again. */
export function resetDrawdown(db: Db, now: number): number {
  return transaction(db, () => {
    for (const { profile } of all<{ profile: string }>(db, "SELECT profile FROM breakers WHERE kind = 'DRAWDOWN' AND cleared_at IS NULL")) run(db, "UPDATE accounts SET peak = equity WHERE profile = ?", profile);
    return clearBreakers(db, ["DRAWDOWN"], now);
  });
}
