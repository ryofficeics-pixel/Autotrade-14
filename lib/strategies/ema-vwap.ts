import { emaSeries } from "../indicators";
import type { Side } from "../execution/fill";
import type { Candle } from "../market/types";

/** Profile K (docs/research/EMA_VWAP.md): two chart rules from social media, on Gate's gold and Nasdaq-100 ETF futures. Same rules as research/strategies/ema-vwap.py. */
export const EMA_VERSION = "ema-vwap-1.0.0";
export const EMA_STOP = 0.01;

/** After one finished candle: the side to enter, and the side that may stay open. */
export interface EmaState { closeTime: number; enter: Side | null; hold: Side | null }
interface EmaRule {
  symbol: string; interval: "5m" | "15m"; bars: number; setup: string; limit: string;
  /** Whether a position may be open during the candle that starts at `time`. */
  open: (time: number) => boolean;
  states: (bars: Candle[]) => EmaState[];
}

const newYork = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** Minutes after midnight in New York, null at the weekend. */
function sessionMinute(time: number): number | null {
  const part = Object.fromEntries(newYork.formatToParts(time).map(({ type, value }) => [type, value]));
  return part.weekday === "Sat" || part.weekday === "Sun" ? null : Number(part.hour) * 60 + Number(part.minute);
}
const NY_OPEN = 9 * 60 + 30, NY_CLOSE = 16 * 60;
const inNewYork = (time: number) => { const minute = sessionMinute(time); return minute !== null && minute >= NY_OPEN && minute < NY_CLOSE; };

/** EMA values aligned to the bars; undefined before the first full period. */
function ema(closes: number[], period: number): (number | undefined)[] {
  const values = emaSeries(closes, period);
  return closes.map((_, i) => values[i - period + 1]);
}

function gold(bars: Candle[]): EmaState[] {
  const closes = bars.map((bar) => bar.close), fast = ema(closes, 21), middle = ema(closes, 50), slow = ema(closes, 200);
  return bars.map(({ closeTime }, i) => {
    const [a, b, c] = [fast[i], middle[i], slow[i]];
    const side = a === undefined || b === undefined || c === undefined ? null : a > b && a > c ? "LONG" : a < b && a < c ? "SHORT" : null;
    return { closeTime, enter: side, hold: side };
  });
}

function nasdaq(bars: Candle[]): EmaState[] {
  const average = ema(bars.map((bar) => bar.close), 9);
  let value = 0, volume = 0, started = false;
  return bars.map((bar, i) => {
    const line = average[i], hold = line === undefined ? null : bar.close > line ? "LONG" as const : "SHORT" as const;
    if (!inNewYork(bar.openTime)) { started = false; return { closeTime: bar.closeTime, enter: null, hold }; }
    // The average price starts at the opening bell; a session whose first candle is missing has none.
    if (sessionMinute(bar.openTime) === NY_OPEN) { value = volume = 0; started = true; }
    value += (bar.high + bar.low + bar.close) / 3 * bar.volume; volume += bar.volume;
    const vwap = value / volume;
    const enter = !started || !(volume > 0) || line === undefined ? null : bar.close > Math.max(vwap, line) ? "LONG" : bar.close < Math.min(vwap, line) ? "SHORT" : null;
    return { closeTime: bar.closeTime, enter, hold };
  });
}

export const EMA_RULES: EmaRule[] = [
  // 07:00 to 17:00 in Jakarta, Monday to Friday. The 200-candle average needs about 1,000 candles to forget its start.
  { symbol: "XAUUSDT", interval: "5m", bars: 1_000, setup: "GOLD_EMA_STACK", limit: "21 EMA beyond the 50 and 200 EMA", open: (time) => { const date = new Date(time); return date.getUTCDay() % 6 !== 0 && date.getUTCHours() < 10; }, states: gold },
  // shortcut: exchange holidays count as normal days, add a calendar if this profile is ever used for real.
  { symbol: "QQQUSDT", interval: "15m", bars: 200, setup: "NASDAQ_EMA9_VWAP", limit: "close beyond the 9 EMA and the session VWAP", open: inNewYork, states: nasdaq },
];
