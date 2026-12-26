import { enter } from "@/lib/decision/enter";
import { configFor, type Profile } from "@/lib/decision/strategies";
import type { Side } from "@/lib/execution/fill";
import type { Book } from "@/lib/market/book";
import { errorMessage } from "@/lib/market/http";
import type { Instrument } from "@/lib/market/types";
import { closeNow, livePositions, utcDay, type Position } from "@/lib/portfolio/engine";
import { activeBreakers, entryBlocks } from "@/lib/portfolio/monitor";
import type { Check } from "@/lib/risk/evaluate";
import { buildCostModel } from "@/lib/signals/costs";
import { activeConfig } from "@/lib/store/config";
import { all, getMeta, logEvent, one, run, setMeta, transaction, type Db } from "@/lib/store/db";
import { CARRY_VERSION } from "@/lib/strategies/carry-live";
import { DONCHIAN_ASSETS, DONCHIAN_DAYS, DONCHIAN_HISTORY, DONCHIAN_VERSION, donchianEntry, donchianExit, donchianVolume } from "@/lib/strategies/donchian";
import type { DailyBar } from "@/lib/strategies/extreme";
import { computeTrendState } from "@/lib/strategies/extreme-live";
import { breakout, SCALP_STOP, SCALP_SYMBOLS, SCALP_TARGET, SCALP_VERSION, SCALP_WINDOW } from "@/lib/strategies/scalp";
import type { MarketPort } from "./market";

const MINUTE = 60_000, DAY = 86_400_000;
/** Every profile but C (docs/TRADING_SPEC.md §11). Profile C trades the scanner's signals in cycle.ts. */
export const TREND_VERSION = "trend-1.0.0";
/** Never hit since 2019 in the daily backtest: a floor for a crash, not the exit rule. */
const TREND_STOP = 0.12;
const DAILY_RETRY = 15 * MINUTE, SETTLED = 5 * MINUTE;
/** Two coins, four legs of about 45 USDT: with this stop the legs' risk, counted as if unhedged, stays under the 10% open-risk ceiling. */
const CARRY_PAIRS = 2, CARRY_STOP = 0.2;
const BTC_KEY = "BINANCE:SPOT:BTCUSDT";
const MAX_SIGNAL_AGE = 30_000;
/** Gate's base taker rate, as its contract list reports it; the stored universe does not carry the fee. */
const GATE_TAKER = 0.00075;

/** Today's (or yesterday's) eligible instruments, best rank first. */
function eligible(db: Db, now: number): Array<{ key: string; market: string; instrument: Instrument }> {
  return all<{ key: string; market: string; instrument: string }>(db, `SELECT u.key, u.market, u.instrument FROM universe u JOIN (SELECT market, MAX(day) AS day FROM universe WHERE day >= ? GROUP BY market) latest
    ON u.market = latest.market AND u.day = latest.day WHERE u.rank IS NOT NULL ORDER BY u.rank`, utcDay(now - DAY)).map((row) => ({ ...row, instrument: JSON.parse(row.instrument) as Instrument }));
}

const blocked = (db: Db, profile: Profile, now: number) => entryBlocks(db, now).length > 0 || activeBreakers(db, profile, now).length > 0;

interface Idea { profile: Profile; key: string; instrument: Instrument; side: Side; candleClose: number; version: string; setup: string; stop: number; target: number; reason: Check; book: Book; maxNotional?: number }

/** Records the signal and lets the shared risk check, sizing and fill decide. Levels are fractions of the price seen now. */
function submitIdea(db: Db, idea: Idea, now: number): string {
  const { profile, key, instrument, side, book } = idea;
  const { id: configId, config } = activeConfig(db, now);
  const long = side === "LONG" ? 1 : -1, price = side === "LONG" ? book.asks[0][0] : book.bids[0][0];
  const fee = buildCostModel({ marketType: instrument.marketType, side, takerFeeRate: instrument.exchange === "GATE" ? GATE_TAKER : null }).feeRatePerSide;
  const plan = { side, type: "MARKET" as const, entry: price, stop: price * (1 - long * idea.stop), target: price * (1 + long * idea.target), setup: idea.setup, quality: 0, funding: 0, grossRR: idea.target / idea.stop, netRR: 0 };
  const signal = run(db, "INSERT OR IGNORE INTO signals (key, candle_close, signal_version, side, passed, gates, plan, created_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)", key, idea.candleClose, idea.version, side, JSON.stringify([idea.reason]), JSON.stringify(plan), now);
  if (signal.changes === 0) return "DUPLICATE";
  // No correlation data: unknown pairs count as correlated and high beta, so the cluster and beta limits stay conservative.
  const { action } = enter(db, { profile, signalId: Number(signal.lastInsertRowid), key, instrument, plan, config: configFor(config, profile), configId, now, quote: { book }, fees: { taker: fee, maker: fee }, relationTo: () => null, btc: () => null, blocks: entryBlocks(db, now), maxNotional: idea.maxNotional, cursor: Math.floor(now / MINUTE) * MINUTE });
  if (action === "ENTER") logEvent(db, now, "info", "ENTRY", `${profile} ${side} ${key} ${idea.setup}`);
  return action;
}

/** Runs `work` once per UTC day. A null result (blocked) or an error leaves the day open and tries again later; a missed day is caught up at the next start. */
async function daily(db: Db, market: MarketPort, code: string, work: (now: number, today: number) => Promise<string | null>): Promise<void> {
  const now = market.now(), today = Math.floor(now / DAY) * DAY, name = code.toLowerCase();
  // Funding of the last settlement and the daily candle need a moment to appear.
  if (now - today < SETTLED || getMeta(db, `${name}_day`) === utcDay(now) || now < Number(getMeta(db, `${name}_retry`) ?? 0)) return;
  setMeta(db, `${name}_retry`, String(now + DAILY_RETRY));
  try {
    const result = await work(now, today);
    if (result === null) return;
    logEvent(db, market.now(), "info", code, result);
    setMeta(db, `${name}_day`, utcDay(now));
  } catch (error) { logEvent(db, market.now(), "warn", `${code}_FAILED`, errorMessage(error)); }
}

/** All or none, at prices seen now. */
async function leave(db: Db, market: MarketPort, positions: Position[]): Promise<void> {
  const books = await Promise.all(positions.map((position) => market.book(JSON.parse(position.instrument) as Instrument)));
  transaction(db, () => positions.forEach((position, i) => { closeNow(db, position.id, position.side === "LONG" ? books[i].bids[0][0] : books[i].asks[0][0], market.now(), "SIGNAL"); }));
}

const BTC = (db: Db, now: number) => eligible(db, now).find((item) => item.key === BTC_KEY);

/** Profile A: BTC spot while the last daily close is above its 100-day average. */
export const trend = (db: Db, market: MarketPort) => daily(db, market, "TREND", async (now, today) => {
  // 250 days: the average needs 100, the start of the current state some more.
  const state = computeTrendState("BTCUSDT", await market.daily("BTCUSDT", 250), now);
  if (Date.parse(state.asOf) !== today) throw new Error(`daily close of ${state.asOf.slice(0, 10)} is not today's`);
  const held = livePositions(db, "A"), text = `BTC ${state.close} vs 100-day average ${state.sma100.toFixed(0)}`;
  if (state.spot.state !== "LONG") { await leave(db, market, held); return `cash: ${text}`; }
  if (held.length) return `long, holding: ${text}`;
  // The state is known one day after the opening time of its first bar. After a stop, wait for a new crossing.
  if (one(db, "SELECT id FROM positions WHERE profile = 'A' AND exit_reason = 'STOP' AND closed_at >= ?", Date.parse(state.spot.since) + DAY)) return `cash after a stop: ${text}`;
  const btc = BTC(db, now);
  if (blocked(db, "A", now) || !btc) return null;
  const book = await market.book(btc.instrument);
  const action = submitIdea(db, { profile: "A", ...btc, side: "LONG", candleClose: today, version: TREND_VERSION, setup: "BTC_TREND", stop: TREND_STOP, target: 9, reason: { rule: "TREND", ok: true, observed: state.close, limit: `above ${state.sma100}` }, book }, market.now());
  return `long, ${action}: ${text}`;
});

/** Profile D: 20-day closing highs and lows of the most traded coins, on futures. The signal comes from spot closes, as in the backtest. */
export const donchian = (db: Db, market: MarketPort) => daily(db, market, "DONCHIAN", async (now, today) => {
  const closesOf = (symbol: string, bars: DailyBar[]) => {
    if (bars.at(-1)?.openTime !== today - DAY) throw new Error(`${symbol}: yesterday's daily candle is missing`);
    let start = bars.length - 1;
    while (start > 0 && bars[start].openTime - bars[start - 1].openTime === DAY) start--;
    return bars.slice(start);
  };
  const notes: string[] = [];
  for (const position of livePositions(db, "D")) {
    const { symbol } = JSON.parse(position.instrument) as Instrument;
    // Entered on the day after its signal close.
    const held = Math.floor(now / DAY) - Math.floor(position.created_at / DAY);
    const bars = closesOf(symbol, await market.daily(symbol, DONCHIAN_DAYS + held));
    if (donchianExit(bars.map((bar) => bar.close), position.side, held)) { await leave(db, market, [position]); notes.push(`closed ${symbol}`); }
  }
  const all = eligible(db, now), spot = new Set(all.filter((item) => item.market === "spot").map((item) => item.instrument.symbol));
  const perps = all.filter((item, i) => item.market === "futures" && spot.has(item.instrument.symbol) && all.findIndex((other) => other.market === "futures" && other.instrument.symbol === item.instrument.symbol) === i);
  if (blocked(db, "D", now) || perps.length === 0) return null;
  const ranked: Array<{ item: typeof perps[number]; closes: number[]; volume: number }> = [];
  for (let i = 0; i < perps.length; i += 5) {
    // One coin without data could change which five are the largest, so any failure ends today's attempt.
    ranked.push(...(await Promise.all(perps.slice(i, i + 5).map(async (item) => {
      const { symbol } = item.instrument, bars = closesOf(symbol, await market.daily(symbol, DONCHIAN_HISTORY)), closes = bars.map((bar) => bar.close);
      const volume = donchianVolume(symbol, closes, bars.map((bar) => bar.quoteVolume));
      return volume === null ? [] : [{ item, closes, volume }];
    }))).flat());
  }
  const top = ranked.sort((a, b) => b.volume - a.volume).slice(0, DONCHIAN_ASSETS), open = new Set(livePositions(db, "D").map((position) => (JSON.parse(position.instrument) as Instrument).symbol));
  for (const { item, closes } of top) {
    const signal = donchianEntry(closes), { symbol } = item.instrument;
    if (!signal || open.has(symbol)) continue;
    const book = await market.book(item.instrument), long = signal.side === "LONG", price = long ? book.asks[0][0] : book.bids[0][0];
    const action = submitIdea(db, { profile: "D", ...item, side: signal.side, candleClose: today, version: DONCHIAN_VERSION, setup: "DONCHIAN_20", stop: (long ? 1 : -1) * (1 - signal.stop / price), target: long ? 9 : 0.9, reason: { rule: "DONCHIAN", ok: true, observed: closes.at(-1)!, limit: `20-day closing ${long ? "high" : "low"}` }, book }, market.now());
    notes.push(`${signal.side} ${symbol} ${action}`);
  }
  return `${top.map(({ item }) => item.instrument.symbol).join(" ")}: ${notes.join(", ") || "no change"}`;
});

/** Profile E: spot long and futures short of the same coin, opened together or not at all. */
export const carry = (db: Db, market: MarketPort) => daily(db, market, "CARRY", async (now, today) => {
  const { rows } = await market.carry(), notes: string[] = [];
  const held = new Map<string, Position[]>();
  for (const position of livePositions(db, "E")) { const { symbol } = JSON.parse(position.instrument) as Instrument; held.set(symbol, [...held.get(symbol) ?? [], position]); }
  for (const [symbol, legs] of held) {
    const row = rows.find((item) => item.symbol === symbol);
    // Unknown funding is no reason to act on either side: the pair is hedged.
    if (row?.ok && row.stateKnown && !row.on) { await leave(db, market, legs); held.delete(symbol); notes.push(`closed ${symbol}`); }
  }
  const all = eligible(db, now), fresh = utcDay(today - DAY);
  const wanted = rows.filter((row) => row.ok && row.on && row.lastDay === fresh && !held.has(row.symbol)).sort((a, b) => b.lastDayFunding! - a.lastDayFunding! || a.symbol.localeCompare(b.symbol)).flatMap((row) => {
    const spot = all.find((item) => item.market === "spot" && item.instrument.symbol === row.symbol);
    // The funding must be the one this contract pays.
    const perp = all.find((item) => item.market === "futures" && item.instrument.symbol === row.symbol && item.instrument.exchange === row.source);
    return spot && perp ? [{ row, spot, perp }] : [];
  }).slice(0, CARRY_PAIRS - held.size);
  if (wanted.length && blocked(db, "E", now)) return null;
  for (const { row, spot, perp } of wanted) {
    const [spotBook, perpBook] = await Promise.all([market.book(spot.instrument), market.book(perp.instrument)]), at = market.now();
    const shared = { profile: "E" as const, candleClose: today, version: CARRY_VERSION, setup: "FUNDING_CARRY", stop: CARRY_STOP, reason: { rule: "FUNDING", ok: true, observed: row.lastDayFunding!, limit: "on from 0.09% a day until negative" } };
    try {
      transaction(db, () => {
        const enterLeg = (idea: Idea) => { const action = submitIdea(db, idea, at); if (action !== "ENTER") throw new Error(`${idea.key} ${action}`); };
        enterLeg({ ...shared, ...perp, side: "SHORT", target: 0.9, book: perpBook });
        const short = livePositions(db, "E").at(-1)!, value = Number(short.qty) * short.entry!;
        enterLeg({ ...shared, ...spot, side: "LONG", target: 9, book: spotBook, maxNotional: value });
        const long = livePositions(db, "E").at(-1)!;
        if (Math.abs(Number(long.qty) / Number(short.qty) - 1) > 0.05) throw new Error("legs differ by more than 5%");
      });
      notes.push(`opened ${row.symbol}`);
    } catch (error) { notes.push(`skipped ${row.symbol}: ${errorMessage(error)}`); }
  }
  const on = rows.filter((row) => row.ok && row.on).map((row) => row.symbol);
  return `funding high on ${on.join(" ") || "no coin"}: ${notes.join(", ") || "no change"}`;
});

/** Every minute: when one leg of a pair was stopped out, the other is no longer hedged and closes too. */
export async function pairs(db: Db, market: MarketPort): Promise<void> {
  const legs = livePositions(db, "E"), symbol = (position: Position) => (JSON.parse(position.instrument) as Instrument).symbol;
  for (const leg of legs) {
    if (legs.some((other) => other.id !== leg.id && symbol(other) === symbol(leg))) continue;
    try { await leave(db, market, [leg]); logEvent(db, market.now(), "info", "CARRY", `closed the other half of ${symbol(leg)}`); }
    catch (error) { logEvent(db, market.now(), "warn", "CARRY_FAILED", `${leg.key}: ${errorMessage(error)}`); }
  }
}

/** Profile F: buys BTC spot once and never trades again. */
export const hold = (db: Db, market: MarketPort) => daily(db, market, "HOLD", async (now, today) => {
  if (one(db, "SELECT id FROM positions WHERE profile = 'F'")) return "holding";
  const btc = BTC(db, now);
  if (blocked(db, "F", now) || !btc) return null;
  const book = await market.book(btc.instrument);
  return submitIdea(db, { profile: "F", ...btc, side: "LONG", candleClose: today, version: "hold-1.0.0", setup: "BTC_HOLD", stop: 0.95, target: 99, reason: { rule: "HOLD", ok: true, observed: "first day", limit: "buys once" }, book }, market.now());
});

/** Profile B, every minute: longs from spot bars, shorts from futures bars. */
export async function scalp(db: Db, market: MarketPort): Promise<void> {
  const started = market.now(), close = Math.floor(started / MINUTE) * MINUTE;
  if (started - close > MAX_SIGNAL_AGE || blocked(db, "B", started)) return;
  const names = new Set(SCALP_SYMBOLS), taken = new Set<string>();
  const watch = eligible(db, started).filter(({ market: wallet, instrument }) => {
    const id = `${wallet}:${instrument.symbol}`;
    return names.has(instrument.symbol) && !taken.has(id) && !!taken.add(id);
  });
  const found = await Promise.all(watch.map(async (item) => {
    try {
      const bars = (await market.minuteBars(item.instrument, close - (SCALP_WINDOW + 1) * MINUTE)).map(({ bar }) => bar);
      // A missing or late last bar is no signal; the next minute looks again.
      const side = bars.at(-1)?.closeTime === close - 1 ? breakout(bars) : null;
      return side === (item.market === "spot" ? "LONG" : "SHORT") ? { ...item, side, price: bars.at(-1)!.close } : null;
    } catch (error) { logEvent(db, market.now(), "warn", "SCALP_DATA_FAILED", `${item.key}: ${errorMessage(error)}`); return null; }
  }));
  for (const item of found) {
    if (!item) continue;
    try {
      const book = await market.book(item.instrument), now = market.now();
      if (now - close > MAX_SIGNAL_AGE) return;
      submitIdea(db, { profile: "B", ...item, candleClose: close, version: SCALP_VERSION, setup: "SCALP_BREAKOUT", stop: SCALP_STOP, target: SCALP_TARGET, reason: { rule: "BREAKOUT", ok: true, observed: item.price, limit: "outside the last 60 minutes on 3x volume" }, book }, now);
    } catch (error) { logEvent(db, market.now(), "warn", "QUOTE_FAILED", `${item.key}: ${errorMessage(error)}`); }
  }
}
