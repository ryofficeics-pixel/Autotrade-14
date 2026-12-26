import { enter } from "@/lib/decision/enter";
import { configFor, type Profile } from "@/lib/decision/strategies";
import type { Side } from "@/lib/execution/fill";
import type { Book } from "@/lib/market/book";
import { errorMessage } from "@/lib/market/http";
import type { Instrument } from "@/lib/market/types";
import { closeNow, livePositions, utcDay } from "@/lib/portfolio/engine";
import { activeBreakers, entryBlocks } from "@/lib/portfolio/monitor";
import type { Check } from "@/lib/risk/evaluate";
import { buildCostModel } from "@/lib/signals/costs";
import { activeConfig } from "@/lib/store/config";
import { all, getMeta, logEvent, one, run, setMeta, type Db } from "@/lib/store/db";
import { computeTrendState } from "@/lib/strategies/extreme-live";
import { breakout, SCALP_STOP, SCALP_SYMBOLS, SCALP_TARGET, SCALP_VERSION, SCALP_WINDOW } from "@/lib/strategies/scalp";
import type { MarketPort } from "./market";

const MINUTE = 60_000, DAY = 86_400_000;
/** Profiles A and B (docs/TRADING_SPEC.md §11). Profile C trades the scanner's signals in cycle.ts. */
export const TREND_VERSION = "trend-1.0.0";
/** Never hit since 2019 in the daily backtest: a floor for a crash, not the exit rule. */
const TREND_STOP = 0.12;
const TREND_RETRY = 15 * MINUTE;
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

interface Idea { profile: Profile; key: string; instrument: Instrument; side: Side; candleClose: number; version: string; setup: string; stop: number; target: number; reason: Check; book: Book }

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
  const { action } = enter(db, { profile, signalId: Number(signal.lastInsertRowid), key, instrument, plan, config: configFor(config, profile), configId, now, quote: { book }, fees: { taker: fee, maker: fee }, relationTo: () => null, btc: () => null, blocks: entryBlocks(db, now), cursor: Math.floor(now / MINUTE) * MINUTE });
  if (action === "ENTER") logEvent(db, now, "info", "ENTRY", `${profile} ${side} ${key} ${idea.setup}`);
  return action;
}

/** Profile A, once per UTC day: BTC spot while the last daily close is above its 100-day average. A missed day is caught up at the next start. */
export async function trend(db: Db, market: MarketPort): Promise<void> {
  const now = market.now(), today = utcDay(now);
  if (getMeta(db, "trend_day") === today || now < Number(getMeta(db, "trend_retry") ?? 0)) return;
  // Cleared by setting trend_day; until then a failed or blocked attempt repeats.
  setMeta(db, "trend_retry", String(now + TREND_RETRY));
  try {
    const state = computeTrendState("BTCUSDT", await market.btcDaily(), now);
    if (state.asOf.slice(0, 10) !== today) throw new Error(`daily close of ${state.asOf.slice(0, 10)} is not today's`);
    const held = livePositions(db, "A"), text = `BTC ${state.close} vs 100-day average ${state.sma100.toFixed(0)}`;
    if (state.spot.state !== "LONG") {
      for (const position of held) closeNow(db, position.id, (await market.book(JSON.parse(position.instrument) as Instrument)).bids[0][0], market.now(), "SIGNAL");
      logEvent(db, market.now(), "info", "TREND", `cash: ${text}`);
    } else if (held.length === 0) {
      // The state is known one day after the opening time of its first bar. After a stop, wait for a new crossing.
      if (one(db, "SELECT id FROM positions WHERE profile = 'A' AND exit_reason = 'STOP' AND closed_at >= ?", Date.parse(state.spot.since) + DAY)) logEvent(db, now, "info", "TREND", `cash after a stop: ${text}`);
      else {
        if (blocked(db, "A", now)) return;
        const btc = eligible(db, now).find((item) => item.key === BTC_KEY);
        if (!btc) return;
        const book = await market.book(btc.instrument);
        const action = submitIdea(db, { profile: "A", ...btc, side: "LONG", candleClose: Date.parse(today), version: TREND_VERSION, setup: "BTC_TREND", stop: TREND_STOP, target: 9, reason: { rule: "TREND", ok: true, observed: state.close, limit: `above ${state.sma100}` }, book }, market.now());
        logEvent(db, market.now(), "info", "TREND", `long, ${action}: ${text}`);
      }
    } else logEvent(db, now, "info", "TREND", `long, holding: ${text}`);
    setMeta(db, "trend_day", today);
  } catch (error) { logEvent(db, market.now(), "warn", "TREND_FAILED", errorMessage(error)); }
}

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
