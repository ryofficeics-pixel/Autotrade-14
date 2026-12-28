import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";

export type Db = DatabaseSync;
/** A new file since the profiles became three strategies: `data/at14.db` keeps the earlier run. Also in scripts/start-local.mjs. */
export const dbPath = (): string => resolve(process.env.AT14_DB ?? "data/at14-abc.db");

/** One entry per schema version. Never edit a released entry: append a new one. */
const MIGRATIONS: string[] = [`
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE config_versions (id INTEGER PRIMARY KEY, json TEXT NOT NULL, activated_at INTEGER NOT NULL) STRICT;
CREATE TABLE universe (
  day TEXT NOT NULL, key TEXT NOT NULL, market TEXT NOT NULL, rank INTEGER, quote_volume REAL, spread_bps REAL, depth REAL,
  reason TEXT, instrument TEXT NOT NULL, PRIMARY KEY (day, key)) STRICT;
CREATE TABLE candles (
  key TEXT NOT NULL, interval TEXT NOT NULL, open_time INTEGER NOT NULL, open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL,
  close REAL NOT NULL, volume REAL NOT NULL, quote_volume REAL, taker_buy REAL, PRIMARY KEY (key, interval, open_time)) STRICT, WITHOUT ROWID;
CREATE TABLE open_interest (key TEXT NOT NULL, time INTEGER NOT NULL, value REAL NOT NULL, PRIMARY KEY (key, time)) STRICT, WITHOUT ROWID;
CREATE TABLE scans (
  candle_close INTEGER PRIMARY KEY, finished_at INTEGER NOT NULL, duration_ms INTEGER NOT NULL, regime TEXT NOT NULL,
  scanned INTEGER NOT NULL, failed INTEGER NOT NULL, detail TEXT NOT NULL) STRICT;
CREATE TABLE signals (
  id INTEGER PRIMARY KEY, key TEXT NOT NULL, candle_close INTEGER NOT NULL, signal_version TEXT NOT NULL, side TEXT NOT NULL,
  passed INTEGER NOT NULL, gates TEXT NOT NULL, plan TEXT NOT NULL, created_at INTEGER NOT NULL,
  UNIQUE (key, candle_close, signal_version)) STRICT;
CREATE TABLE decisions (
  id INTEGER PRIMARY KEY, signal_id INTEGER NOT NULL REFERENCES signals(id), profile TEXT NOT NULL, action TEXT NOT NULL,
  checks TEXT NOT NULL, config_id INTEGER NOT NULL REFERENCES config_versions(id), created_at INTEGER NOT NULL, UNIQUE (signal_id, profile)) STRICT;
CREATE TABLE accounts (
  profile TEXT PRIMARY KEY, opened_at INTEGER NOT NULL, equity INTEGER NOT NULL, peak INTEGER NOT NULL, day TEXT NOT NULL,
  day_start INTEGER NOT NULL, streak_from INTEGER NOT NULL) STRICT;
-- One row is one trade: its entry order (order_status) and the position it opens (status).
CREATE TABLE positions (
  id INTEGER PRIMARY KEY, profile TEXT NOT NULL REFERENCES accounts(profile), decision_id INTEGER UNIQUE REFERENCES decisions(id),
  key TEXT NOT NULL, market TEXT NOT NULL, instrument TEXT NOT NULL, side TEXT NOT NULL, setup TEXT NOT NULL,
  order_type TEXT NOT NULL, order_status TEXT NOT NULL, order_qty TEXT NOT NULL, limit_price REAL NOT NULL, order_expires_at INTEGER NOT NULL,
  reserved INTEGER NOT NULL, status TEXT NOT NULL, qty TEXT NOT NULL, entry REAL, stop REAL NOT NULL, target REAL NOT NULL,
  leverage REAL NOT NULL, cost INTEGER NOT NULL, liquidation REAL, fee_rate REAL NOT NULL, maker_rate REAL NOT NULL, slippage REAL NOT NULL,
  planned_risk INTEGER NOT NULL, actual_risk INTEGER NOT NULL, max_hold_ms INTEGER NOT NULL, created_at INTEGER NOT NULL, opened_at INTEGER,
  closed_at INTEGER, cursor INTEGER NOT NULL, mark REAL NOT NULL, exit_price REAL, exit_reason TEXT,
  pnl INTEGER NOT NULL DEFAULT 0, fees INTEGER NOT NULL DEFAULT 0, funding INTEGER NOT NULL DEFAULT 0, recovered INTEGER NOT NULL DEFAULT 0) STRICT;
CREATE INDEX positions_live ON positions (status);
CREATE INDEX positions_closed ON positions (profile, closed_at);
CREATE TABLE fills (
  id INTEGER PRIMARY KEY, position_id INTEGER NOT NULL REFERENCES positions(id), kind TEXT NOT NULL, qty TEXT NOT NULL, price REAL NOT NULL,
  fee INTEGER NOT NULL, maker INTEGER NOT NULL, time INTEGER NOT NULL, recovered INTEGER NOT NULL) STRICT;
CREATE INDEX fills_position ON fills (position_id);
CREATE TABLE ledger (
  id INTEGER PRIMARY KEY, tx INTEGER NOT NULL, profile TEXT NOT NULL, account TEXT NOT NULL, amount INTEGER NOT NULL, kind TEXT NOT NULL,
  position_id INTEGER, time INTEGER NOT NULL) STRICT;
CREATE INDEX ledger_tx ON ledger (tx);
-- Running totals of ledger, written with it and audited against it.
CREATE TABLE balances (profile TEXT NOT NULL, account TEXT NOT NULL, amount INTEGER NOT NULL, PRIMARY KEY (profile, account)) STRICT, WITHOUT ROWID;
CREATE TABLE equity (profile TEXT NOT NULL, time INTEGER NOT NULL, equity INTEGER NOT NULL, PRIMARY KEY (profile, time)) STRICT, WITHOUT ROWID;
CREATE TABLE breakers (
  id INTEGER PRIMARY KEY, profile TEXT NOT NULL, kind TEXT NOT NULL, since INTEGER NOT NULL, until INTEGER, detail TEXT NOT NULL, cleared_at INTEGER) STRICT;
CREATE TABLE commands (
  id INTEGER PRIMARY KEY, command TEXT NOT NULL, params TEXT NOT NULL, note TEXT NOT NULL, created_at INTEGER NOT NULL, done_at INTEGER, result TEXT) STRICT;
CREATE TABLE events (id INTEGER PRIMARY KEY, time INTEGER NOT NULL, level TEXT NOT NULL, code TEXT NOT NULL, detail TEXT NOT NULL) STRICT;
${["ledger", "fills", "signals", "decisions", "candles"].map((table) => `
CREATE TRIGGER ${table}_no_update BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT, '${table} is append-only'); END;
CREATE TRIGGER ${table}_no_delete BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT, '${table} is append-only'); END;`).join("")}
`, `
-- Every liquid coin every four hours, measured by profile J: what the rule saw, and what it passed over.
CREATE TABLE flows (
  time INTEGER NOT NULL, symbol TEXT NOT NULL, price REAL NOT NULL, volume REAL NOT NULL, flow REAL NOT NULL, move REAL NOT NULL, range REAL NOT NULL,
  target INTEGER NOT NULL, PRIMARY KEY (time, symbol)) STRICT, WITHOUT ROWID;
CREATE TABLE reviews (day TEXT PRIMARY KEY, created_at INTEGER NOT NULL, json TEXT NOT NULL) STRICT, WITHOUT ROWID;
`];

/** Opens for writing and migrates. `:memory:` is used by tests and the portfolio backtest. */
export function openDb(path = dbPath()): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  const version = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  if (version > MIGRATIONS.length) throw new Error(`Database schema ${version} is newer than this build (${MIGRATIONS.length})`);
  for (let next = version; next < MIGRATIONS.length; next++) {
    transaction(db, () => { db.exec(MIGRATIONS[next]); db.exec(`PRAGMA user_version = ${next + 1}`); });
  }
  return db;
}

let depth = 0;
/** All-or-nothing. Nested calls join the outer transaction. */
export function transaction<T>(db: Db, run: () => T): T {
  if (depth > 0) return run();
  db.exec("BEGIN IMMEDIATE");
  depth++;
  try {
    const value = run();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  } finally {
    depth--;
  }
}

type Param = string | number | null;
const statements = new WeakMap<Db, Map<string, StatementSync>>();
/** Compiled once per handle. The SQL texts are constants, so the map stays small. */
function prepare(db: Db, sql: string): StatementSync {
  let cache = statements.get(db);
  if (!cache) statements.set(db, cache = new Map());
  let statement = cache.get(sql);
  if (!statement) cache.set(sql, statement = db.prepare(sql));
  return statement;
}
export const all = <T>(db: Db, sql: string, ...params: Param[]): T[] => prepare(db, sql).all(...params) as T[];
export const one = <T>(db: Db, sql: string, ...params: Param[]): T | undefined => prepare(db, sql).get(...params) as T | undefined;
export const run = (db: Db, sql: string, ...params: Param[]) => prepare(db, sql).run(...params);

export const getMeta = (db: Db, key: string): string | null => one<{ value: string }>(db, "SELECT value FROM meta WHERE key = ?", key)?.value ?? null;
export const setMeta = (db: Db, key: string, value: string) => run(db, "INSERT INTO meta VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
export const logEvent = (db: Db, time: number, level: "info" | "warn" | "error", code: string, detail = "") => run(db, "INSERT INTO events (time, level, code, detail) VALUES (?, ?, ?, ?)", time, level, code, detail.slice(0, 2_000));
