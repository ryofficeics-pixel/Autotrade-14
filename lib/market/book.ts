import { fetchJson, MarketDataError, type Fetcher } from "./http";
import type { Instrument } from "./types";
import { finiteNumber, positiveNumber } from "./futures/types";

/** Order-book snapshot in base units, best price first. `time` is when the response arrived: spot depth carries no timestamp. */
export interface Book { bids: Array<[price: number, qty: number]>; asks: Array<[price: number, qty: number]>; time: number }

const DEPTH_LIMIT = 100;

function levels(rows: unknown, scale: number): Array<[number, number]> | null {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const out: Array<[number, number]> = [];
  for (const row of rows) {
    const [p, q] = Array.isArray(row) ? row : [(row as Record<string, unknown>)?.p, (row as Record<string, unknown>)?.s];
    const price = positiveNumber(p), qty = finiteNumber(q);
    if (price === null || qty === null || qty < 0) return null;
    // Gate rounds sizes below one contract to 0: skip the level, so depth is understated, never overstated.
    if (qty === 0) continue;
    out.push([price, qty * scale]);
  }
  return out.length ? out : null;
}

export function parseBook(payload: unknown, scale: number, time: number): Book | null {
  const row = (payload ?? {}) as Record<string, unknown>;
  const bids = levels(row.bids, scale), asks = levels(row.asks, scale);
  if (!bids || !asks || bids[0][0] >= asks[0][0]) return null;
  for (let i = 1; i < bids.length; i++) if (bids[i][0] >= bids[i - 1][0]) return null;
  for (let i = 1; i < asks.length; i++) if (asks[i][0] <= asks[i - 1][0]) return null;
  return { bids, asks, time };
}

export async function getBook(instrument: Instrument, fetcher: Fetcher = fetch, now: () => number = Date.now): Promise<Book> {
  const { exchange, marketType, nativeSymbol } = instrument;
  const gatePerp = exchange === "GATE" && marketType === "USDT_PERPETUAL";
  if (exchange === "GATE" && !gatePerp) throw new MarketDataError("Gate spot book is not supported", "Book", "validation");
  const url = gatePerp ? `https://api.gateio.ws/api/v4/futures/usdt/order_book?contract=${nativeSymbol}&limit=${DEPTH_LIMIT}`
    : marketType === "SPOT" ? `https://data-api.binance.vision/api/v3/depth?symbol=${nativeSymbol}&limit=${DEPTH_LIMIT}`
      : `https://fapi.binance.com/fapi/v1/depth?symbol=${nativeSymbol}&limit=${DEPTH_LIMIT}`;
  if (gatePerp && !instrument.contractSize) throw new MarketDataError(`${nativeSymbol} has no contract size`, "Book", "validation");
  const payload = await fetchJson(url, { source: `Book ${nativeSymbol}`, timeoutMs: 4_000, retries: 1, fetcher });
  const book = parseBook(payload, gatePerp ? instrument.contractSize! : 1, now());
  if (!book) throw new MarketDataError(`${nativeSymbol} order book was empty, crossed or malformed`, "Book", "malformed");
  return book;
}

export const mid = (book: Book) => (book.bids[0][0] + book.asks[0][0]) / 2;
export const spreadBps = (book: Book) => (book.asks[0][0] - book.bids[0][0]) / mid(book) * 10_000;

/** Quote value resting within `band` of mid. A lower bound when the visible book ends inside the band. */
export function depthNotional(book: Book, side: "bids" | "asks", band = 0.005): number {
  const middle = mid(book);
  return book[side].filter(([price]) => Math.abs(price - middle) <= middle * band).reduce((sum, [price, qty]) => sum + price * qty, 0);
}

/** Average price for taking `qty`, or null when the visible book cannot fill it. */
export function takePrice(book: Book, side: "BUY" | "SELL", qty: number): number | null {
  let left = qty, cost = 0;
  for (const [price, size] of side === "BUY" ? book.asks : book.bids) {
    const take = Math.min(left, size);
    cost += take * price; left -= take;
    if (left <= 0) return cost / qty;
  }
  return null;
}
