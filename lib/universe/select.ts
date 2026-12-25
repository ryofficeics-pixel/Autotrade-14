import { countGaps } from "../market/binance";
import { depthNotional, spreadBps, type Book } from "../market/book";
import type { Candle, Instrument } from "../market/types";

const DAY = 86_400_000;
export const UNIVERSE_SIZE = 100;
export const MIN_QUOTE_VOLUME = 5_000_000;
const MIN_AGE_DAYS = 30, MAX_SPREAD_BPS = 10, DEPTH_MULTIPLE = 20;

export interface UniverseCandidate { instrument: Instrument; quoteVolume24h: number; daily: Candle[] | null; books: Book[] }
export interface UniverseRow { instrument: Instrument; rank: number | null; quoteVolume: number; spreadBps: number | null; depth: number | null; /** null = eligible and ranked. */ reason: string | null }

const median = (values: number[]) => { const s = [...values].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Checks that need no per-instrument request. */
export function cheapReason(instrument: Instrument, quoteVolume24h: number, excluded: ReadonlySet<string>): string | null {
  if (instrument.status !== "TRADING") return `status ${instrument.status}`;
  if (instrument.marketType === "SPOT" && excluded.has(instrument.symbol)) return "tokenized stock";
  if (!instrument.tickSize || !instrument.stepSize || !instrument.minQty || (instrument.minNotional === null && instrument.exchange !== "GATE")) return "exchange filters incomplete";
  return quoteVolume24h >= MIN_QUOTE_VOLUME ? null : "24h volume below $5M";
}

/** docs/TRADING_SPEC.md §1. Ranked by 7-day median quote volume, so one spike does not buy a slot. */
export function selectUniverse(candidates: UniverseCandidate[], options: { now: number; maxNotional: number; size?: number }): UniverseRow[] {
  const rows = candidates.map(({ instrument, quoteVolume24h, daily, books }): UniverseRow => {
    const row = { instrument, rank: null, quoteVolume: quoteVolume24h, spreadBps: books.length ? median(books.map(spreadBps)) : null, depth: books.length ? median(books.map((book) => Math.min(depthNotional(book, "bids"), depthNotional(book, "asks")))) : null };
    const fail = (reason: string) => ({ ...row, reason });
    if (!daily?.length) return fail("daily candles unavailable");
    if (daily.length < MIN_AGE_DAYS) return fail(`listed ${daily.length} full days, needs ${MIN_AGE_DAYS}`);
    if (options.now - daily.at(-1)!.closeTime > DAY + 60_000) return fail("daily candles are stale");
    if (countGaps(daily, "1d")) return fail("daily candles have gaps");
    const volumes = daily.slice(-7).map((candle) => candle.quoteVolume);
    if (volumes.some((value) => value === undefined)) return fail("quote volume history unavailable");
    row.quoteVolume = median(volumes as number[]);
    if (row.spreadBps === null || row.depth === null) return fail("order book unavailable");
    if (row.spreadBps > MAX_SPREAD_BPS) return fail(`median spread ${row.spreadBps.toFixed(1)} bps, limit ${MAX_SPREAD_BPS}`);
    if (row.depth < DEPTH_MULTIPLE * options.maxNotional) return fail(`depth $${row.depth.toFixed(0)}, needs $${DEPTH_MULTIPLE * options.maxNotional}`);
    return { ...row, reason: null };
  });
  const eligible = rows.filter((row) => row.reason === null).sort((a, b) => b.quoteVolume - a.quoteVolume || a.instrument.symbol.localeCompare(b.instrument.symbol));
  eligible.forEach((row, index) => { if (index < (options.size ?? UNIVERSE_SIZE)) row.rank = index + 1; else row.reason = "outside the top 100 by volume"; });
  return rows;
}
