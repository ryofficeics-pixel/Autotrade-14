import { getKlines, getMarketOverview, getSpotInstruments } from "../market/binance";
import { getBook, type Book } from "../market/book";
import { loadFuturesUniverse, type FuturesProviderPreference } from "../market/futures";
import { MarketDataError, type Fetcher } from "../market/http";
import { loadTokenizedStocks } from "../market/tokenized";
import type { Candle, Instrument } from "../market/types";
import { mapWithConcurrency } from "../scan/concurrency";
import { cheapReason, MIN_QUOTE_VOLUME, selectUniverse, type UniverseCandidate, type UniverseRow } from "./select";

const DAYS = 35, BOOK_SAMPLES = 3, CONCURRENCY = 6;

/** Fetches what the eligibility rules need, only for instruments that pass the cheap ones. Throws when a required source fails. */
export async function loadUniverse(market: "spot" | "futures", options: { maxNotional: number; provider?: FuturesProviderPreference; fetcher?: Fetcher; now?: () => number }): Promise<UniverseRow[]> {
  const fetcher = options.fetcher ?? fetch, now = options.now ?? Date.now;
  let listed: Array<{ instrument: Instrument; quoteVolume24h: number }>;
  let excluded: ReadonlySet<string> = new Set();
  let daily: (instrument: Instrument) => Promise<Candle[]>;
  if (market === "spot") {
    const [overview, tokenized] = await Promise.all([getMarketOverview(fetcher, { rolling1h: false, now: now() }), loadTokenizedStocks(fetcher)]);
    excluded = tokenized.symbols;
    const liquid = overview.tickers.filter((ticker) => ticker.quoteVolume >= MIN_QUOTE_VOLUME);
    const { instruments, health } = await getSpotInstruments(liquid.map((ticker) => ticker.symbol), fetcher);
    if (health.state === "failed") throw new MarketDataError(`Spot filters unavailable: ${health.detail}`, "Universe", health.errorCategory);
    // An instrument without metadata cannot be traded: it is absent, not assumed.
    listed = liquid.flatMap((ticker) => { const instrument = instruments.get(ticker.symbol); return instrument ? [{ instrument, quoteVolume24h: ticker.quoteVolume }] : []; });
    daily = (instrument) => getKlines(instrument.symbol, "1d", DAYS, fetcher);
  } else {
    const { universe, provider, attempts } = await loadFuturesUniverse(options.provider ?? "auto", fetcher);
    if (!universe || !provider) throw new MarketDataError(`Perpetual universe unavailable: ${Object.values(attempts).map((status) => status.detail).join("; ")}`, "Universe");
    listed = universe.tickers.map((ticker) => ({ instrument: ticker.instrument, quoteVolume24h: ticker.quoteVolume24h }));
    daily = (instrument) => provider.getKlines(instrument, "1d", DAYS, fetcher);
  }
  const early: UniverseRow[] = [];
  const candidates: UniverseCandidate[] = [];
  for (const { instrument, quoteVolume24h } of listed) {
    const reason = cheapReason(instrument, quoteVolume24h, excluded);
    if (reason) early.push({ instrument, rank: null, quoteVolume: quoteVolume24h, spreadBps: null, depth: null, reason });
    else candidates.push({ instrument, quoteVolume24h, daily: null, books: [] });
  }
  await mapWithConcurrency(candidates, CONCURRENCY, async (candidate) => { candidate.daily = await daily(candidate.instrument); });
  // Whole passes, so samples of one instrument are seconds apart.
  for (let sample = 0; sample < BOOK_SAMPLES; sample++) {
    const books = await mapWithConcurrency(candidates, CONCURRENCY, (candidate): Promise<Book> => getBook(candidate.instrument, fetcher, now));
    books.forEach((book, index) => { if (book.status === "fulfilled") candidates[index].books.push(book.value); });
  }
  return [...selectUniverse(candidates, { now: now(), maxNotional: options.maxNotional }), ...early];
}
