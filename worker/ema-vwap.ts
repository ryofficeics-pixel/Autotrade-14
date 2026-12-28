import { INTERVAL_MS } from "@/lib/market/binance";
import { errorMessage } from "@/lib/market/http";
import { instrumentKey } from "@/lib/market/types";
import { livePositions } from "@/lib/portfolio/engine";
import { getMeta, logEvent, one, setMeta, type Db } from "@/lib/store/db";
import { EMA_RULES, EMA_STOP, EMA_VERSION } from "@/lib/strategies/ema-vwap";
import type { MarketPort } from "./market";
import { blocked, leave, submitIdea, symbolOf } from "./strategies";

/** Later than this the price is no longer the next candle's open. One retry fits. */
const MAX_AGE = 2 * 60_000;

/** Profile K, every minute: acts once per finished candle. A failed exit is tried again every minute. */
export async function emaVwap(db: Db, market: MarketPort): Promise<void> {
  for (const rule of EMA_RULES) {
    const step = INTERVAL_MS[rule.interval], close = Math.floor(market.now() / step) * step, done = `ema_${rule.symbol}`;
    if (getMeta(db, done) === String(close)) continue;
    const held = livePositions(db, "K").filter((position) => symbolOf(position) === rule.symbol);
    try {
      if (!rule.open(close)) {
        if (held.length) await leave(db, market, held);
        setMeta(db, done, String(close));
        continue;
      }
      const { instrument, bars } = await market.gateBars(rule.symbol, rule.interval, rule.bars);
      if (bars.length < rule.bars || bars.at(-1)!.closeTime !== close - 1 || bars.some((bar, i) => i > 0 && bar.openTime - bars[i - 1].openTime !== step)) throw new Error(`${rule.interval} candles are late or have a gap`);
      const states = rule.states(bars), { enter, hold } = states.at(-1)!;
      const wrong = held.filter((position) => position.side !== hold);
      if (wrong.length) await leave(db, market, wrong);
      setMeta(db, done, String(close));
      if (wrong.length < held.length || !enter || market.now() - close > MAX_AGE || blocked(db, "K", market.now())) continue;
      const key = instrumentKey(instrument);
      // After a stop, the direction must have changed once before the same side is taken again.
      const last = one<{ side: string; exit_reason: string; closed_at: number }>(db, "SELECT side, exit_reason, closed_at FROM positions WHERE profile = 'K' AND key = ? AND closed_at IS NOT NULL ORDER BY closed_at DESC, id DESC LIMIT 1", key);
      if (last?.exit_reason === "STOP" && last.side === enter && !states.some((state) => state.closeTime >= last.closed_at && state.enter !== enter)) continue;
      const book = await market.book(instrument);
      submitIdea(db, { profile: "K", key, instrument, side: enter, candleClose: close, version: EMA_VERSION, setup: rule.setup, stop: EMA_STOP, target: enter === "LONG" ? 9 : 0.9, reason: { rule: "EMA", ok: true, observed: bars.at(-1)!.close, limit: rule.limit }, book }, market.now());
    } catch (error) { logEvent(db, market.now(), "warn", "EMA_FAILED", `${rule.symbol}: ${errorMessage(error)}`); }
  }
}
