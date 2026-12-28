import type { RiskConfig } from "../risk/config";

/** One strategy per profile (docs/TRADING_SPEC.md §11). No server imports: the browser shows these texts. */
export type Profile = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J" | "K";
interface Strategy {
  name: string; rule: string; evidence: string;
  /** Wins over the shared risk settings: the rule was defined with these values. */
  fixed: Partial<RiskConfig>;
  /** Wins over the profile's own risk settings. */
  risk?: RiskConfig["profiles"][string];
}

/** No practical time limit: the rule itself ends the trade. */
const UNTIL_SIGNAL = 87_600;

export const STRATEGIES: Record<Profile, Strategy> = {
  A: {
    name: "Safe spot",
    rule: "Holds BTC on spot while its daily close is above the 100-day average, otherwise cash. Checked once a day.",
    evidence: "Backtest Mar 2025 – Dec 2026, fully invested: +8%, drawdown 25%. Not proven.",
    fixed: { futuresEnabled: false, maxSpotPositions: 1, maxStop: 0.15, maxHoldHours: UNTIL_SIGNAL },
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
  D: {
    name: "Trend long/short",
    rule: "Futures on the five most traded coins. Long at a 20-day closing high, short at a 20-day closing low, out at the middle of that range. Checked once a day.",
    evidence: "Backtest Mar 2025 – Dec 2026: +36%, drawdown 25%, above this account's 10% limit, so entries would have stopped. Not proven.",
    // Five coins may move together, so the shared-direction limit is five trades of 1%.
    fixed: { spotEnabled: false, maxPositions: 5, maxFuturesPositions: 5, maxStop: 0.2, maxClusterRisk: 0.05, maxHoldHours: UNTIL_SIGNAL },
  },
  E: {
    name: "Funding carry",
    rule: "Buys a coin on spot and shorts the same amount on futures while shorts are paid at least 0.09% funding a day. Up to two coins. Checked once a day.",
    evidence: "Backtest Jul 2024 – Nov 2026 with four coins: +0.4% a year. Small, and often idle.",
    fixed: { maxPositions: 4, maxSpotPositions: 2, maxFuturesPositions: 2, maxWalletShare: 0.225, leverage: 1, maxStop: 0.21, maxClusterRisk: 0.05, maxHoldHours: UNTIL_SIGNAL },
  },
  F: {
    name: "Hold BTC",
    rule: "Buys BTC on spot once and keeps it. A benchmark for the others, without a working stop.",
    evidence: "Mar 2025 – Dec 2026, fully invested: −46%, drawdown 65%.",
    // The wallet share gives the same position size as profile A, so the two can be compared.
    fixed: { futuresEnabled: false, maxSpotPositions: 1, maxWalletShare: 0.325, maxStop: 0.96, maxHoldHours: UNTIL_SIGNAL },
    risk: { riskPerTrade: 0.17, maxOpenRisk: 0.17 },
  },
  G: {
    name: "Strongest coins",
    rule: "Each Monday buys the two of ten large spot coins that rose most in 28 days, if they rose at all. Stop 20%.",
    evidence: "Backtest Mar 2025 – Dec 2026: +5%, drawdown 31%, above this account's 10% limit. One trade made all of the profit. Not proven.",
    fixed: { futuresEnabled: false, maxSpotPositions: 2, maxWalletShare: 0.45, maxStop: 0.21, maxClusterRisk: 0.06, maxHoldHours: UNTIL_SIGNAL },
  },
  H: {
    name: "Buy the dip",
    rule: "Buys a sharp two-day drop in a large spot coin that is above its 200-day average. Out above the 5-day average, at a 10% stop, or after 10 days.",
    evidence: "Backtest Mar 2025 – Dec 2026: −21%. It lost in 2019 – 2025 too.",
    fixed: { futuresEnabled: false, maxSpotPositions: 2, maxWalletShare: 0.45, maxStop: 0.11, maxClusterRisk: 0.04, maxHoldHours: 240 },
  },
  I: {
    name: "ETH/BTC pair",
    rule: "When ETH is unusually dear or cheap against BTC, shorts the dear one and buys the cheap one on futures. Out when the ratio is normal again or after 30 days.",
    evidence: "Backtest Mar 2025 – Dec 2026: −8%. It lost in 2019 – 2025 too.",
    fixed: { spotEnabled: false, maxPositions: 2, maxFuturesPositions: 2, maxWalletShare: 0.3, leverage: 1, maxStop: 0.21, maxHoldHours: UNTIL_SIGNAL },
  },
  J: {
    name: "Sniper",
    rule: "Every 10 minutes looks through all liquid spot coins for heavy net buying while the price is still flat. About 10 USDT per shot, up to eight. Out at half of the highest price since entry, or after 90 days without a 50% rise.",
    evidence: "Backtest Mar 2025 – Dec 2026: −11% per shot on average, 400 became 310 USDT. 4 of 608 shots reached 10×, too few to pay for the rest.",
    fixed: { futuresEnabled: false, maxPositions: 8, maxSpotPositions: 8, maxWalletShare: 0.06, maxStop: 0.51, maxClusterRisk: 0.1, maxHoldHours: UNTIL_SIGNAL },
  },
  K: {
    name: "EMA/VWAP",
    rule: "Two chart rules from social media, on futures. Gold: 5-minute 21 EMA above or below the 50 and 200 EMA, 07:00–17:00 Jakarta. Nasdaq ETF (QQQ): 15-minute close beyond the 9 EMA and VWAP, New York hours. Stop 1%.",
    evidence: "Backtest on gold Dec 2025 – Nov 2026: 400 became 205 USDT after costs. On Nasdaq Apr – Nov 2026: 121. The moves are smaller than the fees.",
    fixed: { spotEnabled: false, maxPositions: 2, maxFuturesPositions: 2, maxWalletShare: 0.36, maxClusterRisk: 0.009, stopCooldownHours: 0, streakCooldownHours: 1, maxHoldHours: UNTIL_SIGNAL },
  },
};

export function configFor(config: RiskConfig, profile: string): RiskConfig {
  const strategy = STRATEGIES[profile as Profile];
  return { ...config, ...strategy?.fixed, ...(strategy?.risk && { profiles: { ...config.profiles, [profile]: strategy.risk } }) };
}
