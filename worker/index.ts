import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { errorMessage } from "@/lib/market/http";
import { dailyReview } from "@/lib/paper/review";
import { utcDay } from "@/lib/portfolio/engine";
import { dbPath, getMeta, logEvent, openDb, setMeta, type Db } from "@/lib/store/db";
import { boot, checkFutures, decide, minute, MINUTE, refreshUniverse, runCommands, SLOT } from "./cycle";
import { emaVwap } from "./ema-vwap";
import { liveMarket } from "./market";
import { sniper } from "./sniper";
import { carry, dips, donchian, ethBtc, hold, pairs, rotation, scalp, trend } from "./strategies";

/**
 * The paper-trading process and the only writer besides the web's command inserts. One sequential loop: nothing here runs
 * concurrently with a position update. An unexpected error exits; the supervisor restarts and the cursors resume.
 */
const KEEP_BACKUPS = 14;

/** A second worker would double every decision: hold a lock row that a live process refreshes. */
function acquireLock(db: Db): void {
  const [pid, time] = (getMeta(db, "lock") ?? "0:0").split(":").map(Number);
  let alive = false;
  try { alive = pid > 0 && pid !== process.pid && process.kill(pid, 0); } catch { /* gone */ }
  if (alive && Date.now() - time < 5 * MINUTE) throw new Error(`Another worker is running (pid ${pid})`);
  setMeta(db, "lock", `${process.pid}:${Date.now()}`);
}

function backup(db: Db): void {
  const folder = join(dirname(dbPath()), "backup");
  const day = utcDay(Date.now());
  if (getMeta(db, "backup_day") === day) return;
  mkdirSync(folder, { recursive: true });
  const name = basename(dbPath(), ".db"), file = join(folder, `${name}-${day}.db`);
  rmSync(file, { force: true });
  db.prepare("VACUUM INTO ?").run(file);
  setMeta(db, "backup_day", day);
  readdirSync(folder).filter((item) => item.startsWith(`${name}-2`) && item.endsWith(".db")).sort().slice(0, -KEEP_BACKUPS).forEach((item) => rmSync(join(folder, item)));
}

async function main() {
  const db = openDb();
  acquireLock(db);
  boot(db, Date.now());
  let running = true;
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => { running = false; });
  console.log(`AT14 paper worker started, database ${dbPath()}`);
  const once = process.argv.includes("--once");
  let lastMinute = 0;
  while (running) {
    await runCommands(db, liveMarket);
    const now = Date.now();
    // Three seconds past the minute, so the exchange has finalised the bar.
    if (Math.floor((now - 3_000) / MINUTE) !== lastMinute) {
      lastMinute = Math.floor((now - 3_000) / MINUTE);
      await minute(db, liveMarket);
      setMeta(db, "lock", `${process.pid}:${Date.now()}`);
      await refreshUniverse(db, liveMarket);
      await checkFutures(db, liveMarket);
      await scalp(db, liveMarket);
      await emaVwap(db, liveMarket);
      await pairs(db, liveMarket);
      await sniper(db, liveMarket);
      for (const strategy of [trend, donchian, carry, hold, rotation, dips, ethBtc]) await strategy(db, liveMarket);
      const slot = Math.floor(Date.now() / SLOT) * SLOT;
      const age = Date.now() - slot;
      if (once || (age >= 3_000 && age < SLOT / 3)) await decide(db, liveMarket, slot);
      dailyReview(db, Date.now());
      backup(db);
    }
    if (once) break;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  logEvent(db, Date.now(), "info", "STOP");
  setMeta(db, "lock", "0:0");
  db.close();
}

main().catch((error) => { console.error(`Worker stopped: ${errorMessage(error)}`); process.exit(1); });
