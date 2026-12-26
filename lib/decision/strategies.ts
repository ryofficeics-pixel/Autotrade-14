import type { RiskConfig } from "../risk/config";

/** One strategy per profile (docs/TRADING_SPEC.md §11). No server imports: the browser shows these texts. */
export type Profile = "A" | "B" | "C";
interface Strategy { name: string; rule: string; evidence: string; /** Wins over the shared risk settings: the rule was defined with these values. */ fixed: Partial<RiskConfig> }

export const STRATEGIES: Record<Profile, Strategy> = {
  A: {
    name: "Safe spot",
    rule: "Holds BTC on spot while its daily close is above the 100-day average, otherwise cash. Checked once a day.",
    evidence: "Backtest Mar 2025 – Dec 2026, fully invested: +8%, drawdown 25%. Not proven.",
    fixed: { futuresEnabled: false, maxSpotPositions: 1, maxStop: 0.15, maxHoldHours: 87_600 },
  },
  B: {
    name: "Scalping",
    rule: "1-minute breakouts with 3× volume on six large coins. Long on spot, short on futures. Target 0.5%, stop 0.3%, at most 1 hour.",
    evidence: "Backtest Dec 2025 – Nov 2026: no edge, loses about its costs on every trade (0.25–0.3%).",
    fixed: { minStop: 0.002, minNetRR: 0, maxHoldHours: 1, stopCooldownHours: 0.25, streakCooldownHours: 1 },
  },
  C: {
    name: "Futures",
    rule: "The scanner's 15-minute setups, long or short, futures only.",
    evidence: "Backtest 2023 – 2026 on futures: −0.11R per trade after costs. Loses.",
    fixed: { spotEnabled: false },
  },
};

export const configFor = (config: RiskConfig, profile: string): RiskConfig => ({ ...config, ...STRATEGIES[profile as Profile]?.fixed });
