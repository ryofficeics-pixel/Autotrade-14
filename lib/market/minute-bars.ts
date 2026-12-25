import { getSpotHistoricalKlines, INTERVAL_MS, parseCandle, sanitizeCandles } from "./binance";
import { binanceUsdmProvider, gateUsdtProvider } from "./futures";
import { parseGateCandle } from "./futures/gate-usdt";
import type { FundingPoint } from "./futures/types";
import { fetchJson, MarketDataError, type Fetcher } from "./http";
import type { Candle, Instrument } from "./types";

const MINUTE = INTERVAL_MS["1m"];
/** Providers publish a settlement up to this long after it happened; a whole-hour bar waits for it. */
const FUNDING_WAIT = 3 * MINUTE;
/** `mark` is null on spot. Funding times are rounded to the minute: settlements are stamped a few ms late. */
export interface MinuteBar { bar: Candle; mark: Candle | null; funding: number | null }

async function markBars(instrument: Instrument, start: number, end: number, fetcher: Fetcher): Promise<Candle[]> {
  const out: Candle[] = [];
  for (let from = start; from <= end; from += 1_000 * MINUTE) {
    const to = Math.min(end, from + 1_000 * MINUTE - 1);
    const url = instrument.exchange === "BINANCE"
      ? `https://fapi.binance.com/fapi/v1/markPriceKlines?symbol=${instrument.nativeSymbol}&interval=1m&startTime=${from}&endTime=${to}&limit=1000`
      : `https://api.gateio.ws/api/v4/futures/usdt/candlesticks?contract=mark_${instrument.nativeSymbol}&interval=1m&from=${Math.floor(from / 1_000)}&to=${Math.floor(to / 1_000)}`;
    const payload = await fetchJson(url, { source: `Mark ${instrument.nativeSymbol}`, timeoutMs: 8_000, retries: 1, fetcher });
    if (!Array.isArray(payload)) throw new MarketDataError(`${instrument.nativeSymbol} mark payload was not an array`, "Mark", "malformed");
    for (const row of payload) {
      const candle = instrument.exchange === "BINANCE" ? parseCandle(row) : parseGateCandle(row, "1m", 1);
      if (!candle) throw new MarketDataError(`${instrument.nativeSymbol} mark candle was malformed`, "Mark", "malformed");
      out.push(candle);
    }
  }
  return sanitizeCandles(out.filter((candle) => candle.closeTime <= end), end + 1).candles;
}

/**
 * Consecutive final 1m bars opening at `since` (minute-aligned). Stops before the first minute that has no bar or, for
 * perps, no mark: the caller never skips a minute without knowing. The current open minute is never returned.
 */
export async function getMinuteBars(instrument: Instrument, since: number, now: number, fetcher: Fetcher = fetch): Promise<MinuteBar[]> {
  const end = Math.floor(now / MINUTE) * MINUTE - 1;
  if (since > end) return [];
  const perp = instrument.marketType === "USDT_PERPETUAL";
  if (!perp) {
    if (instrument.exchange !== "BINANCE") throw new MarketDataError("Only Binance spot is supported", "Minute bars", "validation");
    return consecutive(await getSpotHistoricalKlines(instrument.nativeSymbol, "1m", since, end, fetcher), null, [], since, now);
  }
  const provider = instrument.exchange === "BINANCE" ? binanceUsdmProvider : gateUsdtProvider;
  const [bars, marks, funding] = await Promise.all([
    provider.getHistoricalKlines(instrument, "1m", since, end, fetcher),
    markBars(instrument, since, end, fetcher),
    // Only ask when a settlement can fall in the window: every known interval settles on a whole UTC hour.
    Math.floor(end / 3_600_000) * 3_600_000 >= since ? provider.getFundingHistory(instrument, since - MINUTE, end, fetcher) : Promise.resolve([]),
  ]);
  return consecutive(bars, marks, funding, since, now);
}

export function consecutive(bars: Candle[], marks: Candle[] | null, funding: FundingPoint[], since: number, now: number): MinuteBar[] {
  const markAt = marks && new Map(marks.map((mark) => [mark.openTime, mark]));
  const fundingAt = new Map(funding.map((point) => [Math.round(point.time / MINUTE) * MINUTE, point.rate]));
  const out: MinuteBar[] = [];
  let expected = since;
  for (const bar of bars) {
    if (bar.openTime < expected) continue;
    const mark = markAt?.get(bar.openTime) ?? null;
    if (bar.openTime !== expected || (markAt && !mark)) break;
    const rate = fundingAt.get(bar.openTime) ?? null;
    if (marks && rate === null && bar.openTime % INTERVAL_MS["1h"] === 0 && now < bar.openTime + FUNDING_WAIT) break;
    out.push({ bar, mark, funding: rate });
    expected += MINUTE;
  }
  return out;
}
