import { spreadBps } from "@/lib/market/book";
import { errorMessage } from "@/lib/market/http";
import { instrumentKey, type Instrument } from "@/lib/market/types";
import { livePositions } from "@/lib/portfolio/engine";
import { getMeta, logEvent, run, setMeta, transaction, type Db } from "@/lib/store/db";
import { isTarget, SNIPER_DAYS, SNIPER_MAX_SPREAD_BPS, SNIPER_SLOTS, SNIPER_TRAIL, SNIPER_VERSION, type Flow } from "@/lib/strategies/sniper";
import { toStep } from "@/lib/units";
import type { MarketPort } from "./market";
import { blocked, leave, submitIdea, symbolOf } from "./strategies";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const EVERY = 10 * MINUTE, RECORD_EVERY = 4 * HOUR, MAX_AGE = 5 * MINUTE;
type Scan = { time: number; result?: Awaited<ReturnType<MarketPort["flows"]>>; error?: string };
const scans = new WeakMap<Db, Scan>();

/** Every minute. The scan of the whole market runs beside the loop, which must stay on time for the stops and for scalping. */
export async function sniper(db: Db, market: MarketPort): Promise<void> {
  await trail(db, market);
  const now = market.now(), slot = String(Math.floor(now / EVERY));
  const running = scans.get(db);
  if (running?.result || running?.error) {
    const { time, result, error } = running;
    scans.delete(db);
    if (error) logEvent(db, now, "warn", "SNIPER_FAILED", error);
    else if (now - time <= MAX_AGE) await shoot(db, market, result!, now);
  }
  if (scans.has(db) || getMeta(db, "sniper_slot") === slot) return;
  setMeta(db, "sniper_slot", slot);
  const current: Scan = { time: now };
  scans.set(db, current);
  market.flows().then((result) => { current.time = market.now(); current.result = result; }, (error) => { current.error = errorMessage(error); });
}

async function shoot(db: Db, market: MarketPort, { rows, failed }: NonNullable<Scan["result"]>, now: number): Promise<void> {
  const targets = rows.filter(isTarget).sort((a, b) => b.flow - a.flow), record = Math.floor(now / RECORD_EVERY) * RECORD_EVERY, today = Math.floor(now / DAY) * DAY;
  transaction(db, () => {
    setMeta(db, "sniper_last", JSON.stringify({ time: now, scanned: rows.length, failed, targets: targets.map((row) => row.symbol), top: [...rows].sort((a, b) => b.flow - a.flow).slice(0, 8) }));
    // All coins, not only the targets: later this shows what the rule missed.
    for (const row of rows) run(db, "INSERT OR IGNORE INTO flows VALUES (?, ?, ?, ?, ?, ?, ?, ?)", record, row.symbol, row.price, row.volume, row.flow, row.move, row.range, isTarget(row) ? 1 : 0);
  });
  const held = new Set(livePositions(db, "J").map(symbolOf));
  let free = SNIPER_SLOTS - held.size;
  for (const row of targets) {
    if (free <= 0 || blocked(db, "J", now)) return;
    if (held.has(row.symbol) || getMeta(db, `sniper_${row.symbol}`) === String(today)) continue;
    try {
      const instrument = await market.spotInstrument(row.symbol), book = await market.book(instrument), spread = spreadBps(book);
      // One decision per coin and day; a failed request above does not use it up.
      setMeta(db, `sniper_${row.symbol}`, String(today));
      if (spread > SNIPER_MAX_SPREAD_BPS) { logEvent(db, now, "info", "SNIPER", `skipped ${row.symbol}: spread ${spread.toFixed(0)} bps`); continue; }
      const action = submitIdea(db, { profile: "J", key: instrumentKey(instrument), instrument, side: "LONG", candleClose: today, version: SNIPER_VERSION, setup: "QUIET_INFLOW", stop: SNIPER_TRAIL, target: 99, reason: { rule: "INFLOW", ok: true, observed: row.flow, limit: "0.6 days of net buying in 72 hours, price still flat" }, book }, market.now());
      if (action === "ENTER") free--;
    } catch (error) { logEvent(db, market.now(), "warn", "SNIPER_FAILED", `${row.symbol}: ${errorMessage(error)}`); }
  }
}

/** Once an hour: the stop follows the highest price since entry, and a coin that went nowhere in 90 days is sold. */
async function trail(db: Db, market: MarketPort): Promise<void> {
  const now = market.now(), hour = String(Math.floor(now / HOUR)), held = livePositions(db, "J");
  if (held.length === 0 || getMeta(db, "sniper_trail") === hour) return;
  setMeta(db, "sniper_trail", hour);
  for (const position of held) {
    try {
      const instrument = JSON.parse(position.instrument) as Instrument;
      const high = Math.max(...(await market.hourly(instrument)).filter((bar) => bar.openTime >= position.opened_at!).map((bar) => bar.high), position.mark);
      const stop = toStep(high * (1 - SNIPER_TRAIL), instrument.tickSize!, "down");
      // Half of the peak is the stop, so a stop below 75% of the entry means the coin never rose 50%.
      const stale = now - position.opened_at! >= SNIPER_DAYS * DAY && Math.max(stop, position.stop) < position.entry! * 1.5 * (1 - SNIPER_TRAIL);
      if (stale || position.mark <= stop) { await leave(db, market, [position]); logEvent(db, now, "info", "SNIPER", `closed ${instrument.symbol}: ${stale ? "no move in 90 days" : "half of its peak"}`); }
      else if (stop > position.stop) run(db, "UPDATE positions SET stop = ? WHERE id = ?", stop, position.id);
    } catch (error) { logEvent(db, now, "warn", "SNIPER_FAILED", `${position.key}: ${errorMessage(error)}`); }
  }
}
