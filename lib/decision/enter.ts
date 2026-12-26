import { depthNotional, spreadBps, takePrice, type Book } from "../market/book";
import type { Instrument } from "../market/types";
import { accountEquity, livePositions, MAX_PARTICIPATION, submit, walletEquity, type Position } from "../portfolio/engine";
import { activeBreakers } from "../portfolio/monitor";
import type { RiskConfig } from "../risk/config";
import type { Relation } from "../risk/correlation";
import { evaluateEntry, type Check, type Exposure } from "../risk/evaluate";
import { DEFAULT_SLIPPAGE } from "../signals/costs";
import { one, run, transaction, type Db } from "../store/db";
import { fromUnits } from "../units";
import type { SignalPlan } from "./gates";

export interface EntryInput {
  profile: string; signalId: number; key: string; instrument: Instrument; plan: SignalPlan; config: RiskConfig; configId: number; now: number;
  /** Live: the book fetched after the decision. Backtest: the next bar's open, the last finished bar's volume and an assumed slippage. */
  quote: { book: Book } | { open: number; volume: number; slippage: number };
  fees: { taker: number; maker: number };
  relationTo: (key: string) => Relation | null;
  btc: (key: string) => Relation | null;
  /** Entry blocks that are not stored breakers, e.g. unhealthy data. */
  blocks: string[];
  /** Largest notional the strategy wants, e.g. to match the other leg. */
  maxNotional?: number;
  cursor: number;
}

const MAX_BOOK_AGE = 5_000;

/** Risk check, sizing and submission for one profile. The decision and its order are one transaction, so a signal acts at most once. */
export function enter(db: Db, input: EntryInput): { action: "ENTER" | "REJECT" | "DUPLICATE"; checks: Check[] } {
  const { profile, plan, instrument, config, now, quote } = input;
  const attempt = () => transaction(db, () => {
    if (one(db, "SELECT id FROM decisions WHERE signal_id = ? AND profile = ?", input.signalId, profile)) return { action: "DUPLICATE" as const, checks: [] };
    const long = plan.side === "LONG";
    const book = "book" in quote ? quote.book : null;
    const touch = "book" in quote ? (long ? quote.book.asks[0][0] : quote.book.bids[0][0]) : quote.open;
    const slippage = "book" in quote ? Math.max(DEFAULT_SLIPPAGE, spreadBps(quote.book) / 20_000) : quote.slippage;
    const futures = instrument.marketType === "USDT_PERPETUAL";
    const funding = futures ? plan.funding : 0;
    const exposures = livePositions(db, profile).map((position): Exposure => {
      const working = position.order_status === "WORKING";
      const held = JSON.parse(position.instrument) as Instrument;
      return {
        key: position.key, symbol: held.symbol, market: position.market, side: position.side, risk: fromUnits(position.actual_risk),
        notional: working ? Number(position.order_qty) * position.limit_price : Number(position.qty) * position.mark,
        beta: input.btc(position.key)?.beta ?? null, correlation: input.relationTo(position.key)?.correlation ?? null,
      };
    });
    const lastStop = one<Pick<Position, "closed_at">>(db, "SELECT closed_at FROM positions WHERE profile = ? AND key = ? AND exit_reason IN ('STOP','LIQUIDATION') ORDER BY closed_at DESC LIMIT 1", profile, input.key);
    const risk = evaluateEntry({
      instrument, key: input.key, side: plan.side, type: plan.type, entry: plan.type === "LIMIT" ? plan.entry : touch, stop: plan.stop, target: plan.target,
      costs: { entryFee: input.fees.taker, exitFee: input.fees.taker, slippage, funding },
      liquidityCap: Math.min(input.maxNotional ?? Infinity, MAX_PARTICIPATION * ("book" in quote ? depthNotional(quote.book, long ? "asks" : "bids") : quote.open * quote.volume)),
      beta: input.btc(input.key)?.beta ?? null, equity: accountEquity(db, profile), wallet: walletEquity(db, profile, futures ? "futures" : "spot"),
      exposures, breakers: [...activeBreakers(db, profile, now).map((breaker) => breaker.kind), ...input.blocks], lastStopAt: lastStop?.closed_at ?? null, now,
    }, config, profile);
    if (book) risk.checks.push({ rule: "QUOTE_AGE", ok: now - book.time <= MAX_BOOK_AGE, observed: now - book.time, limit: MAX_BOOK_AGE });
    let price: number | undefined;
    if (plan.type === "MARKET") {
      const taken = book && risk.qty > 0 ? takePrice(book, long ? "BUY" : "SELL", risk.qty) : touch * (1 + (long ? 1 : -1) * slippage);
      risk.checks.push({ rule: "DEPTH", ok: taken !== null, observed: taken, limit: "book fills the order" });
      price = taken ?? undefined;
    }
    risk.ok = risk.checks.every((item) => item.ok);
    const action = risk.ok ? "ENTER" as const : "REJECT" as const;
    const decisionId = record(db, input, action, risk.checks);
    if (risk.ok) submit(db, { profile, decisionId, key: input.key, instrument, side: plan.side, setup: plan.setup, type: plan.type, risk, feeRate: input.fees.taker, makerRate: input.fees.maker, slippage, config, now, price, cursor: input.cursor });
    return { action, checks: risk.checks };
  });
  try {
    return attempt();
  } catch (error) {
    // The engine refused (price moved past a level, cash short): nothing was stored, so record why.
    const checks: Check[] = [{ rule: "ENGINE", ok: false, observed: error instanceof Error ? error.message : "refused", limit: "accepted" }];
    transaction(db, () => record(db, input, "REJECT", checks));
    return { action: "REJECT", checks };
  }
}

const record = (db: Db, input: EntryInput, action: "ENTER" | "REJECT", checks: Check[]): number =>
  Number(run(db, "INSERT INTO decisions (signal_id, profile, action, checks, config_id, created_at) VALUES (?, ?, ?, ?, ?, ?)", input.signalId, input.profile, action, JSON.stringify(checks), input.configId, input.now).lastInsertRowid);
