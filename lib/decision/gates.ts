import type { Side } from "../execution/fill";
import type { RiskConfig } from "../risk/config";
import type { Check } from "../risk/evaluate";
import type { ScanResult } from "../scoring";
import { netRiskReward } from "../signals/costs";
import type { SystemRegime } from "./regime";

/** Calibrated probability that the target is reached before the stop. Quality scores must never be passed here. */
export interface Prediction { modelId: string; pTarget: number }

export interface SignalPlan { side: Side; type: "MARKET" | "LIMIT"; entry: number; stop: number; target: number; setup: string; quality: number; /** Expected funding over the holding period as a fraction of notional, never negative. */ funding: number; grossRR: number; netRR: number }
export interface GateResult { passed: boolean; checks: Check[]; plan: SignalPlan | null }

/**
 * Profile-independent gates (docs/TRADING_SPEC.md §8). Risk limits come after, per profile. Without a calibrated model the EV
 * gate is recorded as NOT_EVALUATED: it neither blocks nor counts as support.
 */
export function evaluateSignal(result: ScanResult, context: { regime: SystemRegime; eligible: boolean; prediction: Prediction | null; config: RiskConfig }): GateResult {
  const checks: Check[] = [];
  const check = (rule: string, ok: boolean, observed: Check["observed"], limit: Check["limit"]) => { checks.push({ rule, ok, observed, limit }); return ok; };
  // INVALID means the setup has blockers, reported by SETUP below; bad candles never get this far.
  check("DATA", result.status !== "DEGRADED_DATA", result.priceValidationStatus ?? result.status, "price confirmed by a second source");
  check("UNIVERSE", context.eligible, context.eligible ? "eligible" : "not in today's universe", "eligible");
  check("REGIME", context.regime !== "ABNORMAL", context.regime, "not ABNORMAL");
  const directional = result.direction === "LONG" || (result.direction === "SHORT" && result.marketType === "USDT_PERPETUAL");
  const ready = check("SETUP", result.tier !== "NONE" && directional && result.entryType !== "WAIT_FOR_CONFIRMATION" && result.setup.blockers.length === 0 && !!result.costs,
    result.setup.blockers[0] ?? `${result.setup.type} tier ${result.tier} ${result.entryType}`, "tier B or better with an entry");
  if (!ready) return { passed: false, checks, plan: null };

  const costs = result.costs!;
  const risk = Math.abs(result.entry - result.stopLoss) / result.entry;
  const cost = costs.roundTripCostPct / 100;
  const grossRR = result.riskRewardT1;
  const netRR = netRiskReward(result.entry, result.stopLoss, result.takeProfit1, costs);
  check("GROSS_RR", grossRR >= context.config.minGrossRR, grossRR, context.config.minGrossRR);
  check("NET_RR", netRR >= context.config.minNetRR, netRR, context.config.minNetRR);
  if (context.prediction) {
    const p = context.prediction.pTarget;
    const ev = p * grossRR - (1 - p) - cost / risk;
    check("EV", p >= 0 && p <= 1 && ev > context.config.minEvR, ev, context.config.minEvR);
  } else checks.push({ rule: "EV", ok: true, observed: "NOT_EVALUATED", limit: "no calibrated model" });
  return {
    passed: checks.every((item) => item.ok), checks,
    plan: { side: result.direction as Side, type: result.entryType as "MARKET" | "LIMIT", entry: result.entry, stop: result.stopLoss, target: result.takeProfit1, setup: result.setup.type, quality: result.setup.qualityScore, funding: Math.max(0, costs.estimatedFundingCostPct ?? 0) / 100, grossRR, netRR },
  };
}
