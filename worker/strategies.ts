import { enter } from "@/lib/decision/enter";
import { configFor, type Profile } from "@/lib/decision/strategies";
import type { Side } from "@/lib/execution/fill";
import type { Book } from "@/lib/market/book";
import { errorMessage } from "@/lib/market/http";
import { instrumentKey, type Instrument } from "@/lib/market/types";
import { closeNow, livePositions, utcDay, type Position } from "@/lib/portfolio/engine";
import { activeBreakers, entryBlocks } from "@/lib/portfolio/monitor";
import type { Check } from "@/lib/risk/evaluate";
import { buildCostModel } from "@/lib/signals/costs";
import { activeConfig } from "@/lib/store/config";
import { all, getMeta, logEvent, one, run, setMeta, transaction, type Db } from "@/lib/store/db";
import { CARRY_VERSION } from "@/lib/strategies/carry-live";
import { dip, DIP_SLOTS, DIP_STOP, DIP_VERSION, PAIR_STOP, PAIR_VERSION, pairState, recovered, ROTATION_STOP, ROTATION_VERSION, RULE_ASSETS, RULE_HISTORY, strongest } from "@/lib/strategies/daily-rules";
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
const PAIR_LATE = 2;
const BTC_KEY = "BINANCE:SPOT:BTCUSDT";
const MAX_SIGNAL_AGE = 30_000;
/** Gate's base taker rate, as its contract list reports it; the stored universe does not carry the fee. */
const GATE_TAKER = 0.00075;

/** Today's (or yesterday's) eligible instruments, best rank first. */
interface Listed { key: string; market: string; instrument: Instrument }
function eligible(db: Db, now: number): Listed[] {
  return all<{ key: string; market: string; instrument: string }>(db, `SELECT u.key, u.market, u.instrument FROM universe u JOIN (SELECT market, MAX(day) AS day FROM universe WHERE day >= ? GROUP BY market) latest
    ON u.market = latest.market AND u.day = latest.day WHERE u.rank IS NOT NULL ORDER BY u.rank`, utcDay(now - DAY)).map((row) => ({ ...row, instrument: JSON.parse(row.instrument) as Instrument }));
}

export const blocked = (db: Db, profile: Profile, now: number) => entryBlocks(db, now).length > 0 || activeBreakers(db, profile, now).length > 0;

interface Idea { profile: Profile; key: string; instrument: Instrument; side: Side; candleClose: number; version: string; setup: string; stop: number; target: number; reason: Check; book: Book; maxNotional?: number }

/** Records the signal and lets the shared risk check, sizing and fill decide. Levels are fractions of the price seen now. */
export function submitIdea(db: Db, idea: Idea, now: number): string {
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
export async function leave(db: Db, market: MarketPort, positions: Position[]): Promise<void> {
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

/** The unbroken run of finished daily candles that ends yesterday. */
async function days(market: MarketPort, symbol: string, count: number, today: number): Promise<DailyBar[]> {
  const bars = await market.daily(symbol, count);
  if (bars.at(-1)?.openTime !== today - DAY) throw new Error(`${symbol}: yesterday's daily candle is missing`);
  let start = bars.length - 1;
  while (start > 0 && bars[start].openTime - bars[start - 1].openTime === DAY) start--;
  return bars.slice(start);
}
const closes = async (market: MarketPort, symbol: string, count: number, today: number) => (await days(market, symbol, count, today)).map((bar) => bar.close);
export const symbolOf = (position: Position) => (JSON.parse(position.instrument) as Instrument).symbol;

/** The most traded of `items` by 30-day median volume, with a year of closes. One coin without data could change the order, so any failure ends the attempt. */
async function largest(market: MarketPort, items: Listed[], count: number, today: number) {
  const ranked: Array<{ item: Listed; symbol: string; closes: number[]; volume: number }> = [];
  for (let i = 0; i < items.length; i += 5) {
    ranked.push(...(await Promise.all(items.slice(i, i + 5).map(async (item) => {
      const { symbol } = item.instrument, bars = await days(market, symbol, DONCHIAN_HISTORY, today), prices = bars.map((bar) => bar.close);
      const volume = donchianVolume(symbol, prices, bars.map((bar) => bar.quoteVolume));
      return volume === null ? [] : [{ item, symbol, closes: prices, volume }];
    }))).flat());
  }
  return ranked.sort((a, b) => b.volume - a.volume).slice(0, count);
}

/** Profile D: 20-day closing highs and lows of the most traded coins, on futures. The signal comes from spot closes, as in the backtest. */
export const donchian = (db: Db, market: MarketPort) => daily(db, market, "DONCHIAN", async (now, today) => {
  const notes: string[] = [];
  for (const position of livePositions(db, "D")) {
    const symbol = symbolOf(position);
    // Entered on the day after its signal close.
    const held = Math.floor(now / DAY) - Math.floor(position.created_at / DAY);
    if (donchianExit(await closes(market, symbol, DONCHIAN_DAYS + held, today), position.side, held)) { await leave(db, market, [position]); notes.push(`closed ${symbol}`); }
  }
  const all = eligible(db, now), spot = new Set(all.filter((item) => item.market === "spot").map((item) => item.instrument.symbol));
  const perps = all.filter((item, i) => item.market === "futures" && spot.has(item.instrument.symbol) && all.findIndex((other) => other.market === "futures" && other.instrument.symbol === item.instrument.symbol) === i);
  if (blocked(db, "D", now) || perps.length === 0) return null;
  const top = await largest(market, perps, DONCHIAN_ASSETS, today), open = new Set(livePositions(db, "D").map(symbolOf));
  for (const { item, symbol, closes: prices } of top) {
    const signal = donchianEntry(prices);
    if (!signal || open.has(symbol)) continue;
    const book = await market.book(item.instrument), long = signal.side === "LONG", price = long ? book.asks[0][0] : book.bids[0][0];
    const action = submitIdea(db, { profile: "D", ...item, side: signal.side, candleClose: today, version: DONCHIAN_VERSION, setup: "DONCHIAN_20", stop: (long ? 1 : -1) * (1 - signal.stop / price), target: long ? 9 : 0.9, reason: { rule: "DONCHIAN", ok: true, observed: prices.at(-1)!, limit: `20-day closing ${long ? "high" : "low"}` }, book }, market.now());
    notes.push(`${signal.side} ${symbol} ${action}`);
  }
  return `${top.map((asset) => asset.symbol).join(" ")}: ${notes.join(", ") || "no change"}`;
});

/** Opens two legs of equal value in one transaction. The coarser contract goes first; the second leg is sized to it. */
function enterPair(db: Db, first: Idea, second: Idea, tolerance: number, now: number): void {
  transaction(db, () => {
    const values = [first, second].map((idea, i) => {
      const previous = livePositions(db, idea.profile).at(-1);
      const action = submitIdea(db, i ? { ...idea, maxNotional: Number(previous!.qty) * previous!.entry! } : idea, now);
      if (action !== "ENTER") throw new Error(`${idea.key} ${action}`);
      const opened = livePositions(db, idea.profile).at(-1)!;
      return Number(opened.qty) * opened.entry!;
    });
    if (Math.abs(values[1] / values[0] - 1) > tolerance) throw new Error(`legs differ by more than ${tolerance * 100}%`);
  });
}

/** Profile E: spot long and futures short of the same coin, opened together or not at all. */
export const carry = (db: Db, market: MarketPort) => daily(db, market, "CARRY", async (now, today) => {
  const { rows } = await market.carry(eligible(db, now).some((item) => item.instrument.exchange === "GATE")), notes: string[] = [];
  const held = new Map<string, Position[]>();
  for (const position of livePositions(db, "E")) { const symbol = symbolOf(position); held.set(symbol, [...held.get(symbol) ?? [], position]); }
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
      enterPair(db, { ...shared, ...perp, side: "SHORT", target: 0.9, book: perpBook }, { ...shared, ...spot, side: "LONG", target: 9, book: spotBook }, 0.05, at);
      notes.push(`opened ${row.symbol}`);
    } catch (error) { notes.push(`skipped ${row.symbol}: ${errorMessage(error)}`); }
  }
  const on = rows.filter((row) => row.ok && row.on).map((row) => row.symbol);
  return `funding high on ${on.join(" ") || "no coin"}: ${notes.join(", ") || "no change"}`;
});

/** Every minute: when one leg of a pair was stopped out, the other is no longer hedged and closes too. */
export async function pairs(db: Db, market: MarketPort): Promise<void> {
  const live = livePositions(db);
  const partner = (leg: Position, other: Position) => other.id !== leg.id && other.profile === leg.profile && (leg.profile === "I" || symbolOf(other) === symbolOf(leg));
  for (const leg of live) {
    if ((leg.profile !== "E" && leg.profile !== "I") || live.some((other) => partner(leg, other))) continue;
    try { await leave(db, market, [leg]); logEvent(db, market.now(), "info", "PAIR", `${leg.profile}: closed the other half, ${symbolOf(leg)}`); }
    catch (error) { logEvent(db, market.now(), "warn", "PAIR_FAILED", `${leg.key}: ${errorMessage(error)}`); }
  }
}

/** Profile G: once per week, from Monday 00:05 UTC, the two strongest of the ten largest spot coins. A missed Monday is caught up with the latest closes. */
export const rotation = (db: Db, market: MarketPort) => daily(db, market, "ROTATION", async (now, today) => {
  const monday = utcDay(today - (new Date(today).getUTCDay() + 6) % 7 * DAY);
  if (getMeta(db, "rotation_week") === monday) return "no change until Monday";
  const spot = eligible(db, now).filter((item) => item.market === "spot"), notes: string[] = [];
  if (spot.length === 0) return null;
  const assets = await largest(market, spot, RULE_ASSETS, today), top = strongest(assets);
  for (const position of livePositions(db, "G")) if (!top.includes(symbolOf(position))) { await leave(db, market, [position]); notes.push(`closed ${symbolOf(position)}`); }
  const held = new Set(livePositions(db, "G").map(symbolOf)), wanted = top.filter((symbol) => !held.has(symbol));
  if (wanted.length && blocked(db, "G", now)) return null;
  for (const symbol of wanted) {
    const { item, closes: prices } = assets.find((asset) => asset.symbol === symbol)!, book = await market.book(item.instrument);
    notes.push(`${symbol} ${submitIdea(db, { profile: "G", ...item, side: "LONG", candleClose: today, version: ROTATION_VERSION, setup: "STRONGEST_28D", stop: ROTATION_STOP, target: 9, reason: { rule: "ROTATION", ok: true, observed: prices.at(-1)! / prices.at(-29)! - 1, limit: "top 2 of 10 over 28 days, rising" }, book }, market.now())}`);
  }
  setMeta(db, "rotation_week", monday);
  return `strongest ${top.join(" ") || "none"}: ${notes.join(", ") || "no change"}`;
});

/** Profile H: a two-day drop in a coin above its 200-day average. */
export const dips = (db: Db, market: MarketPort) => daily(db, market, "DIP", async (now, today) => {
  const notes: string[] = [];
  for (const position of livePositions(db, "H")) if (recovered(await closes(market, symbolOf(position), 5, today))) { await leave(db, market, [position]); notes.push(`closed ${symbolOf(position)}`); }
  const spot = eligible(db, now).filter((item) => item.market === "spot"), held = new Set(livePositions(db, "H").map(symbolOf));
  if (spot.length === 0) return null;
  const found = (await largest(market, spot, RULE_ASSETS, today)).flatMap((asset) => { const value = dip(asset.closes); return value === null || held.has(asset.symbol) ? [] : [{ ...asset, value }]; }).sort((a, b) => a.value - b.value).slice(0, DIP_SLOTS - held.size);
  if (found.length && blocked(db, "H", now)) return null;
  for (const { item, symbol, value } of found) {
    const book = await market.book(item.instrument);
    notes.push(`${symbol} ${submitIdea(db, { profile: "H", ...item, side: "LONG", candleClose: today, version: DIP_VERSION, setup: "DIP_RSI2", stop: DIP_STOP, target: 9, reason: { rule: "DIP", ok: true, observed: value, limit: "RSI(2) below 10 above the 200-day average" }, book }, market.now())}`);
  }
  return notes.join(", ") || "no change";
});

/** Profile I: ETH against BTC on futures, both legs together. */
export const ethBtc = (db: Db, market: MarketPort) => daily(db, market, "ETH_BTC", async (now, today) => {
  const [eth, btc] = await Promise.all(["ETHUSDT", "BTCUSDT"].map((symbol) => closes(market, symbol, RULE_HISTORY, today)));
  const { side, days: age, z } = pairState(eth, btc), legs = livePositions(db, "I"), text = `z ${z.toFixed(2)}`;
  const wrong = legs.some((leg) => leg.side !== ((symbolOf(leg) === "ETHUSDT") === (side === 1) ? "LONG" : "SHORT"));
  if (legs.length && !wrong && side !== 0) return `holding: ${text}`;
  if (legs.length) await leave(db, market, legs);
  // Only a fresh signal: a day or two late after the computer was off, never in the middle of the move, and once per signal.
  const used = one(db, "SELECT id FROM positions WHERE profile = 'I' AND created_at >= ?", today - age * DAY);
  if (side === 0 || age > PAIR_LATE || used) return `${legs.length ? "closed" : "no pair"}: ${text}`;
  if (blocked(db, "I", now)) return null;
  const [ethPerp, btcPerp] = await Promise.all([market.gatePerp("ETHUSDT"), market.gatePerp("BTCUSDT")]);
  const [ethBook, btcBook] = await Promise.all([market.book(ethPerp), market.book(btcPerp)]);
  const leg = (instrument: Instrument, book: Book, long: boolean): Idea => ({ profile: "I", key: instrumentKey(instrument), instrument, side: long ? "LONG" : "SHORT", candleClose: today, version: PAIR_VERSION, setup: "ETH_BTC_PAIR", stop: PAIR_STOP, target: long ? 9 : 0.9, reason: { rule: "PAIR", ok: true, observed: z, limit: "2 or more from the 60-day average" }, book });
  try { enterPair(db, leg(ethPerp, ethBook, side === 1), leg(btcPerp, btcBook, side !== 1), 0.12, market.now()); }
  catch (error) { return `skipped: ${errorMessage(error)}, ${text}`; }
  return `${side === 1 ? "long ETH, short BTC" : "short ETH, long BTC"}: ${text}`;
});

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
  const failed: string[] = [];
  const found = await Promise.all(watch.map(async (item) => {
    try {
      const bars = (await market.minuteBars(item.instrument, close - (SCALP_WINDOW + 1) * MINUTE)).map(({ bar }) => bar);
      // A missing or late last bar is no signal; the next minute looks again.
      const side = bars.at(-1)?.closeTime === close - 1 ? breakout(bars) : null;
      return side === (item.market === "spot" ? "LONG" : "SHORT") ? { ...item, side, price: bars.at(-1)!.close } : null;
    } catch (error) { failed.push(`${item.key}: ${errorMessage(error)}`); return null; }
  }));
  // One line per minute, so a lost source does not push everything else out of the event list.
  if (failed.length) logEvent(db, market.now(), "warn", "SCALP_DATA_FAILED", `${failed.length} of ${watch.length}, first ${failed[0]}`);
  for (const item of found) {
    if (!item) continue;
    try {
      const book = await market.book(item.instrument), now = market.now();
      if (now - close > MAX_SIGNAL_AGE) return;
      submitIdea(db, { profile: "B", ...item, candleClose: close, version: SCALP_VERSION, setup: "SCALP_BREAKOUT", stop: SCALP_STOP, target: SCALP_TARGET, reason: { rule: "BREAKOUT", ok: true, observed: item.price, limit: "outside the last 60 minutes on 3x volume" }, book }, now);
    } catch (error) { logEvent(db, market.now(), "warn", "QUOTE_FAILED", `${item.key}: ${errorMessage(error)}`); }
  }
}
