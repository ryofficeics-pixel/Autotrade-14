import { STRATEGIES, type Profile } from "../../../lib/decision/strategies";
import type { Review, Reviews } from "../../../lib/paper/review";
import type { JournalRow, PaperPerformance, PaperState } from "../../../lib/paper/snapshot";
import { DEFAULT_CONFIG } from "../../../lib/risk/config";

/** Synthetic paper account for UI tests. Not real results. */
export const paperState = (now = Date.now()): PaperState => ({
  now, heartbeat: now - 20_000, blocks: [], config: DEFAULT_CONFIG, configVersion: 1,
  accounts: ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"].map((profile, i) => ({ profile, equity: 401.2 - i, deposit: 400, realized: 2.1, unrealized: -0.9 - i, dailyLoss: 0.004 * i, drawdown: 0.006 * i, riskPerTrade: DEFAULT_CONFIG.profiles[profile].riskPerTrade, openRisk: 0.007, cash: { spot: 100, futures: 200 }, positions: i === 1 ? 2 : 0, breakers: i === 2 ? [{ kind: "LOSS_STREAK" as const, detail: "3 losses in a row", until: now + 3_600_000 }] : [] })),
  positions: [
    { id: 1, profile: "B", key: "BINANCE:SPOT:1000SATSUSDT", symbol: "1000SATSUSDT", market: "spot", side: "LONG", setup: "BREAKOUT_CONTINUATION", status: "OPEN", orderStatus: "FILLED", orderType: "MARKET", qty: 412345.6, orderQty: 412345.6, entry: 0.00024251, limit: 0.00024251, mark: 0.00023991, stop: 0.00023, target: 0.00027, liquidation: null, leverage: 1, notional: 98.93, margin: 100, risk: 2.98, unrealized: -1.17, fees: 0.1, funding: 0, openedAt: now - 7_200_000, markAt: now - 60_000, recovered: true },
    { id: 2, profile: "B", key: "GATE:USDT_PERPETUAL:SOLUSDT", symbol: "SOLUSDT", market: "futures", side: "SHORT", setup: "LIQUIDITY_SWEEP_REVERSAL", status: "NEEDS_REVIEW", orderStatus: "FILLED", orderType: "LIMIT", qty: 1.2, orderQty: 1.2, entry: 151.2, limit: 151.2, mark: 150.1, stop: 155, target: 143, liquidation: 224.1, leverage: 2, notional: 180.12, margin: 90.7, risk: 3, unrealized: 1.25, fees: 0.05, funding: -0.02, openedAt: now - 3_600_000, markAt: now - 60_000, recovered: false },
  ],
  universe: [{ market: "spot", day: "2026-12-25", eligible: 31, checked: 42 }, { market: "futures", day: "2026-12-25", eligible: 30, checked: 505 }],
  scan: { candleClose: now - 300_000, finishedAt: now - 290_000, durationMs: 6_600, regime: "RANGE", reason: "BTC below its 100-day average, 87% of instruments above 4h EMA50", scanned: 60, failed: 0, outcome: { SETUP: 58, GROSS_RR: 1, PASSED: 1 } },
  commands: [{ id: 1, command: "RESUME", createdAt: now - 60_000, doneAt: now - 59_000, result: "cleared 1 blocks" }],
  events: [{ id: 1, time: now - 60_000, level: "info", code: "UNIVERSE", detail: "spot: 31 of 42 eligible" }],
});

const start = Date.UTC(2026, 11, 1);
export const paperPerformance: PaperPerformance = {
  profiles: ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"].map((profile, i) => ({ profile, trades: 12, wins: 5, losses: 7, winRate: 5 / 12, profitFactor: 0.92, averageR: -0.05, net: -1.1 * (i + 1), fees: 2.2, funding: -0.1, maxDrawdown: 0.012 * (i + 1), recovered: 1, curve: Array.from({ length: 60 }, (_, n) => [start + n * 3_600_000, 400 - n * 0.02 * (i + 1) + Math.sin(n / 5)] as [number, number]) })),
};
const row = { signalId: 1, candleClose: start, key: "BINANCE:SPOT:1000SATSUSDT", side: "LONG", setup: "BREAKOUT_CONTINUATION", signalVersion: "v6.1.2", positionId: null, status: null, entry: null, exit: null, exitReason: null, net: null, r: null, recovered: false };
export const paperJournal: { rows: JournalRow[] } = { rows: [
  { ...row, signalId: 3, profile: "A", action: "ENTER", failed: [], positionId: 1, status: "CLOSED", entry: 1, exit: 0.95, exitReason: "STOP", net: -2.05, r: -1.02 },
  { ...row, signalId: 2, profile: "B", action: "REJECT", failed: ["CLUSTER_RISK", "MARKET_POSITIONS"] },
  { ...row, profile: null, action: "NO_TRADE", failed: ["REGIME", "GROSS_RR"] },
] };

const review = (day: string, attention: string[]): Review => ({
  day, uptime: attention.length ? 0.81 : 1, attention,
  profiles: paperPerformance.profiles.map((item, i) => ({ profile: item.profile, name: STRATEGIES[item.profile as Profile].name, equity: 400 - i, change: -0.001 * i, total: -0.0025 * i, opened: 1, closed: i % 2, net: -0.4 * i, open: 2, blocked: [] })),
  trades: [{ profile: "B", symbol: "BTCUSDT", net: -0.41, reason: "STOP" }], rejected: [{ profile: "B", count: 7, rule: "MARKET_POSITIONS" }], problems: [{ code: "SCALP_DATA_FAILED", count: 44, last: "6 of 12" }],
  sniper: { coins: 104, targets: ["ENAUSDT"], risers: [{ symbol: "ENAUSDT", change: 0.31, flow: 0.8, target: true }, { symbol: "ZECUSDT", change: 0.14, flow: 0.1, target: false }] },
});
export const paperReviews: Reviews = {
  today: review("2026-12-28", []), reviews: [review("2026-12-27", ["The app ran 81% of the day. Entries in the missing time were skipped; stops and targets were checked afterwards."])],
  sniper: { time: Date.now(), scanned: 104, failed: 1, targets: ["ENAUSDT"], top: [{ symbol: "ENAUSDT", price: 0.2412, volume: 4.1e7, flow: 0.82, move: 0.031, range: 1.22 }, { symbol: "ZECUSDT", price: 412.4, volume: 9e7, flow: 0.44, move: -0.02, range: 1.41 }] },
};
