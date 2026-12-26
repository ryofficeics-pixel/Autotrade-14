/** Profiles G, H and I (docs/research/THREE_MORE.md). Closes are consecutive daily closes, newest last. */
export const RULE_ASSETS = 10;
export const ROTATION_VERSION = "rotation-1.0.0", DIP_VERSION = "dip-1.0.0", PAIR_VERSION = "pair-1.0.0";
export const ROTATION_STOP = 0.2, DIP_STOP = 0.1, PAIR_STOP = 0.2;
export const ROTATION_SLOTS = 2, DIP_SLOTS = 2, DIP_DAYS = 10;
/** Enough history for every rule: SMA200, and a pair state that no longer depends on where the window starts. */
export const RULE_HISTORY = 365;
const PAIR_WINDOW = 60, PAIR_DAYS = 30, PAIR_ENTER = 2, PAIR_EXIT = 0.5;

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** The strongest assets over 28 days, only those that rose. */
export function strongest(assets: Array<{ symbol: string; closes: number[] }>): string[] {
  return assets.map(({ symbol, closes }) => ({ symbol, change: closes[closes.length - 1] / closes[closes.length - 29] - 1 }))
    .filter((item) => item.change > 0).sort((a, b) => b.change - a.change).slice(0, ROTATION_SLOTS).map((item) => item.symbol);
}

/** Wilder's RSI over two days. */
export function rsi2(closes: number[]): number {
  let up = 0, down = 0;
  for (let i = 1; i < closes.length; i++) {
    const change = closes[i] - closes[i - 1];
    up = (up + Math.max(change, 0)) / 2;
    down = (down + Math.max(-change, 0)) / 2;
  }
  return up + down === 0 ? 50 : 100 * up / (up + down);
}

/** RSI(2) when the last close is a dip inside a long-term rise, else null. */
export function dip(closes: number[]): number | null {
  if (closes.length < 200 || closes[closes.length - 1] <= mean(closes.slice(-200))) return null;
  const value = rsi2(closes);
  return value < 10 ? value : null;
}
export const recovered = (closes: number[]) => closes[closes.length - 1] > mean(closes.slice(-5));

/** Replays the pair rule. `side` 1 = long ETH and short BTC, -1 the reverse; `days` since the signal close (0 = the last close). */
export function pairState(eth: number[], btc: number[]): { side: 1 | -1 | 0; days: number; z: number } {
  if (eth.length !== btc.length || eth.length <= PAIR_WINDOW) throw new Error("not enough pair history");
  const ratio = eth.map((price, i) => Math.log(price / btc[i]));
  let side: 1 | -1 | 0 = 0, days = 0, wait = false, z = 0;
  for (let end = PAIR_WINDOW; end <= ratio.length; end++) {
    const window = ratio.slice(end - PAIR_WINDOW, end), average = mean(window);
    const deviation = Math.sqrt(window.reduce((sum, value) => sum + (value - average) ** 2, 0) / (PAIR_WINDOW - 1));
    z = deviation > 0 ? (window[PAIR_WINDOW - 1] - average) / deviation : 0;
    // Crossing straight through the middle also counts as having returned.
    const back = side === 0 ? Math.abs(z) <= PAIR_EXIT : z * side >= -PAIR_EXIT;
    if (side !== 0) {
      days++;
      if (back || days >= PAIR_DAYS) { side = 0; wait = !back; }
    } else if (wait) wait = !back;
    if (side === 0 && !wait && Math.abs(z) >= PAIR_ENTER) { side = z > 0 ? -1 : 1; days = 0; }
  }
  return { side, days, z };
}
