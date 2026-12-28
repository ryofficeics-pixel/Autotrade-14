import { REGIME_BARS } from "@/lib/decision/regime";
import { getBook, type Book } from "@/lib/market/book";
import { getSpotHistoricalKlines, INTERVAL_MS } from "@/lib/market/binance";
import { binanceUsdmProvider, gateUsdtProvider, loadFuturesUniverse } from "@/lib/market/futures";
import { parseGateContract } from "@/lib/market/futures/gate-usdt";
import { toGatePair } from "@/lib/market/gate-spot";
import { fetchJson, MarketDataError } from "@/lib/market/http";
import { getMinuteBars, type MinuteBar } from "@/lib/market/minute-bars";
import type { Candle, Instrument, KlineInterval } from "@/lib/market/types";
import { CORRELATION_BARS } from "@/lib/risk/correlation";
import { runScan, type ScanResponseBody } from "@/lib/scan/run-scan";
import { getCarrySignal, type CarrySignal } from "@/lib/strategies/carry-live";
import type { DailyBar } from "@/lib/strategies/extreme";
import type { Flow } from "@/lib/strategies/sniper";
import { loadUniverse } from "@/lib/universe/load";
import type { UniverseRow } from "@/lib/universe/select";
import { loadFlows, spotInstrument } from "./flows";

type ScanDeps = NonNullable<Parameters<typeof runScan>[1]>;

/** Everything the worker reads from the outside world. Tests replace it. */
export interface MarketPort {
  now(): number;
  serverTime(): Promise<number>;
  universe(market: "spot" | "futures", maxNotional: number, provider?: "auto" | "gate"): Promise<UniverseRow[]>;
  /** Throws when Binance futures cannot be reached. */
  binanceFutures(): Promise<unknown>;
  scan(universe: ReadonlySet<string>, onCandles: ScanDeps["onCandles"]): Promise<ScanResponseBody>;
  btcHourly(): Promise<Candle[]>;
  /** The last `days` finished daily spot candles. */
  daily(symbol: string, days: number): Promise<DailyBar[]>;
  carry(gateOnly: boolean): Promise<CarrySignal>;
  /** Gate contract whatever the main futures source is: its small BTC and ETH contracts fit a small account. */
  gatePerp(symbol: string): Promise<Instrument>;
  /** Finished candles of one named Gate contract, also when it is not a crypto coin. For profile K. */
  gateBars(symbol: string, interval: KlineInterval, count: number): Promise<{ instrument: Instrument; bars: Candle[] }>;
  hourly(instrument: Instrument): Promise<Candle[]>;
  /** Net buying of every liquid spot coin, for profile J. */
  flows(): Promise<{ rows: Flow[]; failed: number }>;
  spotInstrument(symbol: string): Promise<Instrument>;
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
  universe: (market, maxNotional, provider) => loadUniverse(market, { maxNotional, provider }),
  binanceFutures: () => fetchJson("https://fapi.binance.com/fapi/v1/time", { source: "Binance futures", timeoutMs: 5_000, retries: 1 }),
  async scan(universe, onCandles) {
    // The scan must read the exchange the universe came from, or none of its futures match.
    const futuresProvider = [...universe].some((key) => key.startsWith("GATE:")) ? "gate" : "auto";
    const { status, body } = await runScan({ market: "combined", limit: 100, futuresProvider }, { universe, onCandles, holdings: [] });
    if (status !== 200) throw new MarketDataError(String((body as { error?: string }).error ?? "scan failed"), "Scan");
    return body as ScanResponseBody;
  },
  btcHourly: () => spotHours("BTCUSDT", REGIME_BARS + 1),
  async daily(symbol, days) {
    const today = Math.floor(Date.now() / DAY) * DAY;
    return (await getSpotHistoricalKlines(symbol, "1d", today - days * DAY, today - 1)).map((bar) => ({ ...bar, quoteVolume: bar.quoteVolume ?? 0 }));
  },
  carry: (gateOnly) => getCarrySignal(fetch, Date.now(), gateOnly),
  async gatePerp(symbol) {
    const { universe, attempts } = await loadFuturesUniverse("gate");
    const ticker = universe?.tickers.find((item) => item.instrument.symbol === symbol && item.instrument.exchange === "GATE");
    if (!ticker) throw new MarketDataError(`Gate ${symbol} unavailable: ${Object.values(attempts).map((status) => status.detail).join("; ")}`, "Gate");
    return ticker.instrument;
  },
  async gateBars(symbol, interval, count) {
    const contract = await fetchJson(`https://api.gateio.ws/api/v4/futures/usdt/contracts/${toGatePair(symbol)}`, { source: "Gate contract", timeoutMs: 5_000, retries: 1 });
    // Gold and ETFs are kept out of the coin universe on purpose; here the contract was chosen by name.
    const { instrument, reason } = parseGateContract({ ...contract as object, contract_type: "" });
    if (instrument?.symbol !== symbol) throw new MarketDataError(`Gate ${symbol} unavailable: ${reason ?? "wrong contract"}`, "Gate", "validation");
    return { instrument, bars: await gateUsdtProvider.getKlines(instrument, interval, count) };
  },
  hourly(instrument) {
    const bars = CORRELATION_BARS + 1;
    if (instrument.marketType === "SPOT") return spotHours(instrument.nativeSymbol, bars);
    return (instrument.exchange === "BINANCE" ? binanceUsdmProvider : gateUsdtProvider).getHistoricalKlines(instrument, "1h", lastHour() + 1 - bars * HOUR, lastHour());
  },
  flows: () => loadFlows(),
  spotInstrument,
  book: (instrument) => getBook(instrument),
  minuteBars: (instrument, since) => getMinuteBars(instrument, since, Date.now()),
};
