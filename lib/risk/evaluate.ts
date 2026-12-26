import type { Side } from "../execution/fill";
import { liquidationPrice } from "../execution/futures";
import type { Instrument } from "../market/types";
import { toStep } from "../units";
import type { RiskConfig } from "./config";

/** Assumed when 30 days of overlapping data are missing: correlated, and a high-beta coin. */
const UNKNOWN_BETA = 2;

export interface Check { rule: string; ok: boolean; observed: number | string | null; limit: number | string }

export interface Exposure {
  key: string;
  symbol: string;
  market: "spot" | "futures";
  side: Side;
  /** USDT lost at the stop including costs; working orders count in full. */
  risk: number;
  notional: number;
  beta: number | null;
  /** Correlation with the candidate, null when unknown. */
  correlation: number | null;
}

export interface EntryRequest {
  instrument: Instrument;
  key: string;
  side: Side;
  type: "MARKET" | "LIMIT";
  /** The limit price, or the current ask/bid for a market order. */
  entry: number;
  stop: number;
  target: number;
  costs: { entryFee: number; exitFee: number; slippage: number; /** Expected funding as a fraction of notional, never negative. */ funding: number };
  /** Largest notional the visible book supports. */
  liquidityCap: number;
  beta: number | null;
  equity: number;
  wallet: { equity: number; cash: number };
  exposures: Exposure[];
  breakers: string[];
  /** Last stop-out on this instrument, epoch ms. */
  lastStopAt: number | null;
  now: number;
}

export interface RiskResult { ok: boolean; checks: Check[]; qty: number; entry: number; stop: number; target: number; leverage: number; plannedRisk: number; actualRisk: number }

/** Deterministic and complete: every rule is evaluated, so a rejection lists all its reasons. */
export function evaluateEntry(request: EntryRequest, config: RiskConfig, profile: string): RiskResult {
  const { instrument, side, equity, wallet, exposures, now } = request;
  const { riskPerTrade, maxOpenRisk } = config.profiles[profile];
  const long = side === "LONG";
  const futures = instrument.marketType === "USDT_PERPETUAL";
  const market = futures ? "futures" : "spot";
  const checks: Check[] = [];
  const check = (rule: string, ok: boolean, observed: Check["observed"], limit: Check["limit"]) => { checks.push({ rule, ok, observed, limit }); return ok; };
  const rejected = (): RiskResult => ({ ok: false, checks, qty: 0, entry: request.entry, stop: request.stop, target: request.target, leverage: 1, plannedRisk: 0, actualRisk: 0 });

  const { tickSize, stepSize, minQty, minNotional } = instrument;
  const filters = check("INSTRUMENT", instrument.status === "TRADING" && !!tickSize && !!stepSize && !!minQty && (minNotional !== null || instrument.exchange === "GATE"), instrument.status, "TRADING with full filters");
  const levels = [request.entry, request.stop, request.target, equity, wallet.equity, wallet.cash, request.liquidityCap].every(Number.isFinite) && request.entry > 0 && request.stop > 0 && request.target > 0;
  if (!check("LEVELS", levels && (long ? request.stop < request.entry && request.entry < request.target : futures && request.stop > request.entry && request.entry > request.target), `${request.stop} / ${request.entry} / ${request.target}`, "stop and target on opposite sides of entry") || !filters) return rejected();

  // Round against ourselves: a wider stop, a nearer target.
  const entry = request.type === "LIMIT" ? toStep(request.entry, tickSize!, long ? "down" : "up") : request.entry;
  const stop = toStep(request.stop, tickSize!, long ? "down" : "up");
  const target = toStep(request.target, tickSize!, long ? "down" : "up");
  const d = Math.abs(entry - stop) / entry;
  const reward = Math.abs(target - entry) / entry;
  const { entryFee, exitFee, slippage, funding } = request.costs;
  const cost = entryFee + exitFee + 2 * slippage + Math.max(0, funding);

  check("MARKET_ENABLED", futures ? config.futuresEnabled : config.spotEnabled, market, "enabled");
  check("BREAKER", request.breakers.length === 0, request.breakers.join(", ") || "none", "none");
  check("STOP_DISTANCE", d >= config.minStop && d <= config.maxStop, d, `${config.minStop} to ${config.maxStop}`);
  check("GROSS_RR", reward / d >= config.minGrossRR, reward / d, config.minGrossRR);
  check("NET_RR", (reward - cost) / (d + cost) >= config.minNetRR, (reward - cost) / (d + cost), config.minNetRR);
  check("DUPLICATE", !exposures.some((item) => item.key === request.key), exposures.some((item) => item.key === request.key) ? "already open" : "none", "none");
  const cooldownEnds = request.lastStopAt === null ? 0 : request.lastStopAt + config.stopCooldownHours * 3_600_000;
  check("COOLDOWN", now >= cooldownEnds, Math.max(0, Math.ceil((cooldownEnds - now) / 60_000)), "0 minutes left");
  check("POSITIONS", exposures.length < config.maxPositions, exposures.length, `below ${config.maxPositions}`);
  const sameMarket = exposures.filter((item) => item.market === market).length;
  const marketLimit = futures ? config.maxFuturesPositions : config.maxSpotPositions;
  check("MARKET_POSITIONS", sameMarket < marketLimit, sameMarket, `below ${marketLimit}`);

  const planned = equity * riskPerTrade;
  const openRisk = exposures.reduce((sum, item) => sum + item.risk, 0);
  const cluster = exposures.filter((item) => item.side === side && (item.symbol === instrument.symbol || item.correlation === null || item.correlation >= config.correlation));
  const clusterRisk = cluster.reduce((sum, item) => sum + item.risk, 0);
  const openLeft = equity * maxOpenRisk - openRisk;
  const clusterLimit = config.maxClusterRisk ?? riskPerTrade;
  const clusterLeft = equity * clusterLimit - clusterRisk;
  check("OPEN_RISK", openLeft > 0, openRisk / equity, maxOpenRisk);
  check("CLUSTER_RISK", clusterLeft > 0, clusterRisk / equity, clusterLimit);

  const budget = Math.max(0, Math.min(planned, openLeft, clusterLeft));
  const leverage = futures ? config.leverage : 1;
  const notional = Math.min(
    budget / (d + cost),
    wallet.equity * config.maxWalletShare * leverage,
    // Slippage is part of what the order can cost in cash.
    wallet.cash / (1 / leverage + entryFee) / (1 + slippage),
    request.liquidityCap,
  );
  const qty = notional > 0 ? toStep(notional / entry, stepSize!, "down") : 0;
  const value = qty * entry;
  check("MIN_ORDER", qty > 0 && qty >= minQty! && value >= (minNotional ?? 0), value, `qty ${minQty}, notional ${minNotional ?? 0}`);

  const sign = long ? 1 : -1;
  const net = exposures.reduce((sum, item) => sum + (item.side === "LONG" ? 1 : -1) * item.notional * (item.beta ?? UNKNOWN_BETA), 0);
  const after = net + sign * value * (request.beta ?? UNKNOWN_BETA);
  // An entry that reduces net exposure is allowed even above the limit.
  check("NET_BETA", Math.abs(after) <= config.maxNetBeta * equity || Math.abs(after) < Math.abs(net), after / equity, config.maxNetBeta);
  if (futures) {
    const liquidation = liquidationPrice(side, entry, entry / leverage, config.maintenanceMargin);
    const distance = liquidation === null ? Infinity : Math.abs(entry - liquidation) / entry;
    check("LIQUIDATION", distance >= 2 * d, distance, 2 * d);
  }
  return { ok: checks.every((item) => item.ok), checks, qty, entry, stop, target, leverage, plannedRisk: planned, actualRisk: value * (d + cost) };
}
