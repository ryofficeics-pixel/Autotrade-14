/** Risk parameters from docs/RISK_SPECIFICATION.md. Stored versioned; every decision references the version it used. */
export interface RiskConfig {
  capital: { spot: number; futures: number };
  /** Fractions of current equity. */
  profiles: Record<string, { riskPerTrade: number; maxOpenRisk: number }>;
  maxPositions: number;
  maxSpotPositions: number;
  maxFuturesPositions: number;
  /** Fraction of the wallet's equity per position: notional for spot, margin for futures. */
  maxWalletShare: number;
  leverage: number;
  dailyLoss: number;
  drawdown: number;
  lossStreak: number;
  streakCooldownHours: number;
  stopCooldownHours: number;
  minGrossRR: number;
  minNetRR: number;
  minStop: number;
  maxStop: number;
  /** Applied when a calibrated p(target) exists. */
  minEvR: number;
  correlation: number;
  maxNetBeta: number;
  /** Risk that correlated trades in one direction may share; the risk of one trade when absent. Set by a strategy, never by the operator. */
  maxClusterRisk?: number;
  orderExpiryHours: number;
  maxHoldHours: number;
  /** Conservative flat rate: Binance brackets need an API key. */
  maintenanceMargin: number;
  /** false = no new entries are generated (operator switch, not a breaker). */
  futuresEnabled: boolean;
  spotEnabled: boolean;
}

export const DEFAULT_CONFIG: RiskConfig = {
  capital: { spot: 200, futures: 200 },
  profiles: { A: { riskPerTrade: 0.02, maxOpenRisk: 0.0225 }, B: { riskPerTrade: 0.0075, maxOpenRisk: 0.0225 }, C: { riskPerTrade: 0.02, maxOpenRisk: 0.06 },
    D: { riskPerTrade: 0.01, maxOpenRisk: 0.05 }, E: { riskPerTrade: 0.024, maxOpenRisk: 0.1 }, F: { riskPerTrade: 0.03, maxOpenRisk: 0.03 },
    G: { riskPerTrade: 0.03, maxOpenRisk: 0.06 }, H: { riskPerTrade: 0.02, maxOpenRisk: 0.04 }, I: { riskPerTrade: 0.03, maxOpenRisk: 0.06 }, J: { riskPerTrade: 0.0125, maxOpenRisk: 0.1 }, K: { riskPerTrade: 0.0045, maxOpenRisk: 0.009 } },
  maxPositions: 3, maxSpotPositions: 2, maxFuturesPositions: 1, maxWalletShare: 0.5, leverage: 2,
  dailyLoss: 0.03, drawdown: 0.1, lossStreak: 3, streakCooldownHours: 4, stopCooldownHours: 4,
  minGrossRR: 1.5, minNetRR: 1, minStop: 0.005, maxStop: 0.08, minEvR: 0.1, correlation: 0.8, maxNetBeta: 1.5,
  orderExpiryHours: 4, maxHoldHours: 24, maintenanceMargin: 0.025, futuresEnabled: true, spotEnabled: true,
};

/** [min, max] an operator may set. The ceilings are part of the safety design, not preferences. */
const RANGE: Record<string, [number, number]> = {
  maxPositions: [0, 10], maxSpotPositions: [0, 10], maxFuturesPositions: [0, 10], maxWalletShare: [0.01, 1], leverage: [1, 2],
  dailyLoss: [0.001, 0.1], drawdown: [0.01, 0.3], lossStreak: [1, 20], streakCooldownHours: [0, 168], stopCooldownHours: [0, 168],
  minGrossRR: [1, 10], minNetRR: [0.5, 10], minStop: [0.001, 0.05], maxStop: [0.005, 0.2], minEvR: [0, 5], correlation: [0, 1], maxNetBeta: [0, 5],
  orderExpiryHours: [0.25, 48], maxHoldHours: [1, 720], maintenanceMargin: [0.004, 0.2],
};
const INTEGERS = new Set(["maxPositions", "maxSpotPositions", "maxFuturesPositions", "lossStreak"]);

/** Strict: unknown, missing, non-finite or out-of-range values are errors. Returns the problems found. */
export function configProblems(value: unknown): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return ["config must be an object"];
  const config = value as Record<string, unknown>;
  const problems: string[] = [];
  const number = (name: string, item: unknown, [min, max]: [number, number], integer = false) => {
    if (typeof item !== "number" || !Number.isFinite(item) || item < min || item > max || (integer && !Number.isInteger(item))) problems.push(`${name} must be ${integer ? "a whole number" : "a number"} from ${min} to ${max}`);
  };
  for (const name of Object.keys(config)) if (!(name in DEFAULT_CONFIG)) problems.push(`unknown setting ${name}`);
  for (const [name, range] of Object.entries(RANGE)) number(name, config[name], range, INTEGERS.has(name));
  for (const name of ["futuresEnabled", "spotEnabled"]) if (typeof config[name] !== "boolean") problems.push(`${name} must be true or false`);
  const capital = config.capital as Record<string, unknown> | undefined;
  for (const wallet of ["spot", "futures"]) number(`capital.${wallet}`, capital?.[wallet], [0, 1_000_000]);
  const profiles = config.profiles as Record<string, Record<string, unknown>> | undefined;
  if (Object.keys(profiles ?? {}).sort().join() !== Object.keys(DEFAULT_CONFIG.profiles).join()) problems.push(`profiles must be ${Object.keys(DEFAULT_CONFIG.profiles).join(", ")}`);
  else for (const [name, profile] of Object.entries(profiles!)) {
    number(`${name}.riskPerTrade`, profile?.riskPerTrade, [0.0001, 0.03]);
    number(`${name}.maxOpenRisk`, profile?.maxOpenRisk, [0.0001, 0.1]);
  }
  if (problems.length === 0 && (config.minStop as number) >= (config.maxStop as number)) problems.push("minStop must be below maxStop");
  return problems;
}
