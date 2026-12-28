import { STRATEGIES, type Profile } from "../decision/strategies";
import { all, getMeta, one, run, setMeta, type Db } from "../store/db";
import type { Flow } from "../strategies/sniper";
import { fromUnits } from "../units";

const DAY = 86_400_000, MINUTES = 1_440, LATE = 5 * 60_000;
const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);

/** One finished UTC day, 07:00 to 07:00 in Jakarta. Counted from stored records only. */
export interface Review {
  day: string;
  /** Share of the day in which the worker recorded prices. */
  uptime: number;
  attention: string[];
  profiles: Array<{ profile: string; name: string; equity: number; change: number; total: number; opened: number; closed: number; net: number; open: number; blocked: string[] }>;
  trades: Array<{ profile: string; symbol: string; net: number; reason: string }>;
  rejected: Array<{ profile: string; count: number; rule: string }>;
  problems: Array<{ code: string; count: number; last: string }>;
  sniper: { coins: number; targets: string[]; risers: Array<{ symbol: string; change: number; flow: number; target: boolean }> };
}

export function buildReview(db: Db, day: string, now = Infinity): Review {
  const from = Date.parse(day), to = from + DAY;
  const accounts = all<{ profile: string; opened_at: number }>(db, "SELECT profile, opened_at FROM accounts ORDER BY profile");
  const minutes = one<{ n: number; first: number | null }>(db, "SELECT COUNT(DISTINCT time / 60000) AS n, MIN(time) AS first FROM equity WHERE profile = 'A' AND time >= ? AND time < ?", from, to)!;
  // On its first day the app could not have run before the accounts existed.
  const started = Math.max(from, Math.min(...accounts.map((account) => account.opened_at)));
  const uptime = Math.min(1, minutes.n / Math.max(1, Math.floor((Math.min(to, now) - started) / DAY * MINUTES)));

  const profiles = accounts.filter((account) => account.opened_at < to).map(({ profile }) => {
    const at = (time: number) => one<{ equity: number }>(db, "SELECT equity FROM equity WHERE profile = ? AND time < ? ORDER BY time DESC LIMIT 1", profile, time)?.equity;
    const deposit = -one<{ amount: number }>(db, "SELECT amount FROM balances WHERE profile = ? AND account = 'capital'", profile)!.amount;
    const end = at(to) ?? deposit, begin = at(from) ?? deposit;
    const closed = one<{ n: number; net: number | null }>(db, "SELECT COUNT(*) AS n, SUM(pnl - fees + funding) AS net FROM positions WHERE profile = ? AND status IN ('CLOSED','LIQUIDATED') AND closed_at >= ? AND closed_at < ?", profile, from, to)!;
    return {
      profile, name: STRATEGIES[profile as Profile]?.name ?? profile, equity: fromUnits(end), change: end / begin - 1, total: end / deposit - 1,
      opened: one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM positions WHERE profile = ? AND opened_at >= ? AND opened_at < ?", profile, from, to)!.n, closed: closed.n, net: fromUnits(closed.net ?? 0),
      open: one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM positions WHERE profile = ? AND opened_at < ? AND (closed_at IS NULL OR closed_at >= ?)", profile, to, to)!.n,
      blocked: all<{ kind: string }>(db, "SELECT DISTINCT kind FROM breakers WHERE profile IN (?, '*') AND since < ? AND (cleared_at IS NULL OR cleared_at >= ?) AND (until IS NULL OR until > ?)", profile, to, to, to).map((row) => row.kind),
    };
  });
  const trades = all<{ profile: string; instrument: string; net: number; reason: string }>(db, "SELECT profile, instrument, pnl - fees + funding AS net, exit_reason AS reason FROM positions WHERE status IN ('CLOSED','LIQUIDATED') AND closed_at >= ? AND closed_at < ? ORDER BY ABS(net) DESC LIMIT 10", from, to)
    .map((row) => ({ profile: row.profile, symbol: (JSON.parse(row.instrument) as { symbol: string }).symbol, net: fromUnits(row.net), reason: row.reason }));
  const rejected = all<{ profile: string; rule: string; count: number }>(db, "SELECT d.profile, json_extract(c.value, '$.rule') AS rule, COUNT(*) AS count FROM decisions d, json_each(d.checks) c WHERE d.action = 'REJECT' AND d.created_at >= ? AND d.created_at < ? AND json_extract(c.value, '$.ok') = 0 GROUP BY d.profile, rule ORDER BY count DESC LIMIT 10", from, to);
  const problems = all<{ code: string; count: number; last: string }>(db, "SELECT code, COUNT(*) AS count, detail AS last, MAX(id) FROM events WHERE level IN ('warn','error') AND time >= ? AND time < ? GROUP BY code ORDER BY count DESC LIMIT 10", from, to).map(({ code, count, last }) => ({ code, count, last: last.slice(0, 200) }));

  // How the rule did against the day's biggest risers: a riser it never flagged is a miss.
  const seen = all<{ symbol: string; first: number; last: number; flow: number; target: number }>(db, `SELECT a.symbol, a.price AS first, b.price AS last, a.flow, m.target FROM
    (SELECT symbol, MIN(time) AS t0, MAX(time) AS t1, MAX(target) AS target FROM flows WHERE time >= ? AND time < ? GROUP BY symbol) m
    JOIN flows a ON a.symbol = m.symbol AND a.time = m.t0 JOIN flows b ON b.symbol = m.symbol AND b.time = m.t1`, from, to);
  const sniper = {
    coins: seen.length, targets: seen.filter((row) => row.target).map((row) => row.symbol),
    risers: seen.map((row) => ({ symbol: row.symbol, change: row.last / row.first - 1, flow: row.flow, target: row.target === 1 })).filter((row) => row.change >= 0.1).sort((a, b) => b.change - a.change).slice(0, 5),
  };

  const attention: string[] = [];
  if (uptime < 0.95) attention.push(`The app ran ${(uptime * 100).toFixed(0)}% of the day. Entries in the missing time were skipped; stops and targets were checked afterwards.`);
  for (const item of profiles) {
    if (item.blocked.length) attention.push(`${item.profile} (${item.name}) takes no new entries: ${item.blocked.join(", ").toLowerCase().replaceAll("_", " ")}.`);
    if (Math.abs(item.change) >= 0.02) attention.push(`${item.profile} (${item.name}) moved ${item.change > 0 ? "+" : "−"}${(Math.abs(item.change) * 100).toFixed(1)}% in one day.`);
  }
  for (const item of problems) if (item.count >= 30 || item.code === "MISSING_BARS" || item.code === "FUTURES_SOURCE" || item.code === "FUTURES_SOURCE_FAILED") attention.push(`${item.code} ${item.count}×: ${item.last}`);
  return { day, uptime, attention, profiles, trades, rejected, problems, sniper };
}

/** Every minute: once a day is over, store its review. Days while the computer was off are caught up, at most a week. */
export function dailyReview(db: Db, now: number): void {
  const today = dayOf(now), done = getMeta(db, "review_day");
  if (done === today || now - Date.parse(today) < LATE) return;
  const opened = one<{ time: number | null }>(db, "SELECT MIN(opened_at) AS time FROM accounts")!.time;
  if (opened === null) return;
  for (let day = Math.max(Date.parse(done ?? dayOf(opened)), Date.parse(today) - 7 * DAY); day < Date.parse(today); day += DAY) {
    run(db, "INSERT OR IGNORE INTO reviews VALUES (?, ?, ?)", dayOf(day), now, JSON.stringify(buildReview(db, dayOf(day))));
  }
  setMeta(db, "review_day", today);
}

export interface Reviews { reviews: Review[]; /** The running day so far. */ today: Review; sniper: { time: number; scanned: number; failed: number; targets: string[]; top: Flow[] } | null }
export const readReviews = (db: Db, now: number): Reviews => ({
  reviews: all<{ json: string }>(db, "SELECT json FROM reviews ORDER BY day DESC LIMIT 30").map((row) => JSON.parse(row.json) as Review),
  today: buildReview(db, dayOf(now), now), sniper: JSON.parse(getMeta(db, "sniper_last") ?? "null"),
});
