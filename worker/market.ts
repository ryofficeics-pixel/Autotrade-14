import { REGIME_BARS } from "@/lib/decision/regime";
import { getBook, type Book } from "@/lib/market/book";
import { getSpotHistoricalKlines, INTERVAL_MS } from "@/lib/market/binance";
import { binanceUsdmProvider, gateUsdtProvider } from "@/lib/market/futures";
import { fetchJson, MarketDataError } from "@/lib/market/http";
import { getMinuteBars, type MinuteBar } from "@/lib/market/minute-bars";
import type { Candle, Instrument } from "@/lib/market/types";
import { CORRELATION_BARS } from "@/lib/risk/correlation";
import { runScan, type ScanResponseBody } from "@/lib/scan/run-scan";
import type { DailyBar } from "@/lib/strategies/extreme";
import { loadUniverse } from "@/lib/universe/load";
import type { UniverseRow } from "@/lib/universe/select";

type ScanDeps = NonNullable<Parameters<typeof runScan>[1]>;

/** Everything the worker reads from the outside world. Tests replace it. */
export interface MarketPort {
  now(): number;
  serverTime(): Promise<number>;
  universe(market: "spot" | "futures", maxNotional: number): Promise<UniverseRow[]>;
  scan(universe: ReadonlySet<string>, onCandles: ScanDeps["onCandles"]): Promise<ScanResponseBody>;
  btcHourly(): Promise<Candle[]>;
  btcDaily(): Promise<DailyBar[]>;
  hourly(instrument: Instrument): Promise<Candle[]>;
  book(instrument: Instrument): Promise<Book>;
  minuteBars(instrument: Instrument, since: number): Promise<MinuteBar[]>;
}

const HOUR = INTERVAL_MS["1h"], DAY = 86_400_000;
const lastHour = () => Math.floor(Date.now() / HOUR) * HOUR - 1;
const spotHours = (symbol: string, bars: number) => getSpotHistoricalKlines(symbol, "1h", lastHour() + 1 - bars * HOUR, lastHour());

export const liveMarket: MarketPort = {
  now: Date.now,
  async serverTime() {
    const payload = await fetchJson("https://data-api.binance.vision/api/v3/time", { source: "Binance time", timeoutMs: 3_000, retries: 0 }) as { serverTime?: unknown };
    if (typeof payload?.serverTime !== "number") throw new MarketDataError("server time was malformed", "Binance time", "malformed");
    return payload.serverTime;
  },
  universe: (market, maxNotional) => loadUniverse(market, { maxNotional }),
  async scan(universe, onCandles) {
    const { status, body } = await runScan({ market: "combined", limit: 100, futuresProvider: "auto" }, { universe, onCandles, holdings: [] });
    if (status !== 200) throw new MarketDataError(String((body as { error?: string }).error ?? "scan failed"), "Scan");
    return body as ScanResponseBody;
  },
  btcHourly: () => spotHours("BTCUSDT", REGIME_BARS + 1),
  async btcDaily() {
    const today = Math.floor(Date.now() / DAY) * DAY;
    // 250 days: the average needs 100, the start of the current state some more.
    return (await getSpotHistoricalKlines("BTCUSDT", "1d", today - 250 * DAY, today - 1)).map((bar) => ({ ...bar, quoteVolume: bar.quoteVolume ?? 0 }));
  },
  hourly(instrument) {
    const bars = CORRELATION_BARS + 1;
    if (instrument.marketType === "SPOT") return spotHours(instrument.nativeSymbol, bars);
    return (instrument.exchange === "BINANCE" ? binanceUsdmProvider : gateUsdtProvider).getHistoricalKlines(instrument, "1h", lastHour() + 1 - bars * HOUR, lastHour());
  },
  book: (instrument) => getBook(instrument),
  minuteBars: (instrument, since) => getMinuteBars(instrument, since, Date.now()),
};
