import { getMarketOverview, getSpotHistoricalKlines, getSpotInstruments } from "@/lib/market/binance";
import { MarketDataError } from "@/lib/market/http";
import { loadTokenizedStocks } from "@/lib/market/tokenized";
import type { Candle, Instrument } from "@/lib/market/types";
import { mapWithConcurrency } from "@/lib/scan/concurrency";
import { measureFlow, SNIPER_HISTORY_DAYS, SNIPER_MIN_VOLUME, type Flow } from "@/lib/strategies/sniper";

const BAR = 15 * 60_000, DAY = 86_400_000;
/** Gold and wrapped coins follow another price: a calm chart with heavy buying means nothing there. */
const PEGGED = new Set(["PAXG", "XAUT", "WBTC", "WBETH", "BETH", "BNSOL"].map((base) => `${base}USDT`));

/** 31 days of 15-minute bars per coin, kept in memory so that a scan only asks for the newest ones. */
const cache = new Map<string, Candle[]>();

/** Every liquid USDT spot coin, measured from finished 15-minute candles. */
export async function loadFlows(now = Date.now()): Promise<{ rows: Flow[]; failed: number }> {
  const [overview, stocks] = await Promise.all([getMarketOverview(fetch, { rolling1h: false, now }), loadTokenizedStocks()]);
  const symbols = overview.tickers.filter((ticker) => ticker.quoteVolume >= SNIPER_MIN_VOLUME && !stocks.symbols.has(ticker.symbol) && !PEGGED.has(ticker.symbol)).map((ticker) => ticker.symbol);
  if (symbols.length === 0) throw new MarketDataError("no liquid coin", "Sniper");
  const end = Math.floor(now / BAR) * BAR, start = end - SNIPER_HISTORY_DAYS * DAY;
  for (const symbol of cache.keys()) if (!symbols.includes(symbol)) cache.delete(symbol);
  const results = await mapWithConcurrency(symbols, 6, async (symbol): Promise<Flow | null> => {
    const known = (cache.get(symbol) ?? []).filter((bar) => bar.openTime >= start), from = known.length ? known[known.length - 1].openTime + BAR : start;
    const bars = from < end ? [...known, ...await getSpotHistoricalKlines(symbol, "15m", from, end - 1)] : known;
    // A missing last bar is no signal; the next scan asks for it again.
    cache.set(symbol, bars);
    return bars.at(-1)?.openTime === end - BAR ? measureFlow(symbol, bars, BAR) : null;
  });
  return { rows: results.flatMap((result) => (result.status === "fulfilled" && result.value ? [result.value] : [])), failed: results.filter((result) => result.status === "rejected").length };
}

export async function spotInstrument(symbol: string): Promise<Instrument> {
  const instrument = (await getSpotInstruments([symbol])).instruments.get(symbol);
  if (!instrument) throw new MarketDataError(`${symbol}: exchange filters unavailable`, "Sniper");
  return instrument;
}
