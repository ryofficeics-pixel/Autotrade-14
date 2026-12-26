/**
 * Backtest of profiles G, H and I with the live rule functions. Rules were fixed in docs/research/THREE_MORE.md first.
 * Usage: tsx research/strategies/three-more.ts <all.json>   (from fetch-daily.py)
 */
import { readFileSync } from "node:fs";
import { dip, DIP_DAYS, DIP_SLOTS, DIP_STOP, PAIR_STOP, pairState, recovered, ROTATION_SLOTS, ROTATION_STOP, RULE_ASSETS, RULE_HISTORY, strongest } from "@/lib/strategies/daily-rules";
import { donchianVolume } from "@/lib/strategies/donchian";

type Row = [time: number, open: number, high: number, low: number, close: number, quoteVolume: number];
interface Trade { symbol: string; long: boolean; qty: number; entry: number; stop: number; days: number; costs: number }
interface Plan { exits: string[]; entries: Array<{ symbol: string; long: boolean }>; }
const DAY = 86_400_000;
const data = JSON.parse(readFileSync(process.argv[2], "utf8")) as Record<string, Row[]>;
const assets = new Map(Object.entries(data).map(([symbol, rows]) => {
  const at = new Map(rows.map((row, i) => [row[0], i])), start: number[] = [];
  rows.forEach((row, i) => start.push(i && row[0] - rows[i - 1][0] === DAY ? start[i - 1] : i));
  return [symbol, { rows, at, start }];
}));
const row = (symbol: string, day: number) => { const asset = assets.get(symbol)!; const i = asset.at.get(day); return i === undefined ? null : asset.rows[i]; };
/** A full year of closes ending at `day` without a gap, or null. */
function history(symbol: string, day: number): Row[] | null {
  const asset = assets.get(symbol)!, i = asset.at.get(day);
  return i === undefined || i - asset.start[i] < RULE_HISTORY - 1 ? null : asset.rows.slice(i - RULE_HISTORY + 1, i + 1);
}
const cache = new Map<number, Array<{ symbol: string; closes: number[] }>>();
function largest(day: number) {
  if (!cache.has(day)) cache.set(day, [...assets.keys()].flatMap((symbol) => {
    const rows = history(symbol, day);
    const closes = rows?.map((item) => item[4]), volume = rows && donchianVolume(symbol, closes!, rows.map((item) => item[5]));
    return volume ? [{ symbol, closes: closes!, volume }] : [];
  }).sort((a, b) => b.volume - a.volume).slice(0, RULE_ASSETS));
  return cache.get(day)!;
}

/** What each rule wants at the open after `close`, given what is held. */
const RULES: Record<string, { slots: number; stop: number; risk: number; share: number; cost: number; funding: number; pair?: boolean; plan(close: number, open: Map<string, Trade>): Plan }> = {
  G: { slots: ROTATION_SLOTS, stop: ROTATION_STOP, risk: 0.03, share: 0.45, cost: 0.0015, funding: 0, plan(close, open) {
    if (new Date(close).getUTCDay() !== 0) return { exits: [], entries: [] };
    const top = strongest(largest(close));
    return { exits: [...open.keys()].filter((symbol) => !top.includes(symbol)), entries: top.filter((symbol) => !open.has(symbol)).map((symbol) => ({ symbol, long: true })) };
  } },
  H: { slots: DIP_SLOTS, stop: DIP_STOP, risk: 0.02, share: 0.45, cost: 0.0015, funding: 0, plan(close, open) {
    const exits = [...open.values()].filter((trade) => { const rows = history(trade.symbol, close); return trade.days >= DIP_DAYS || !rows || recovered(rows.map((item) => item[4])); }).map((trade) => trade.symbol);
    const entries = largest(close).flatMap(({ symbol, closes }) => { const value = dip(closes); return value === null || open.has(symbol) ? [] : [{ symbol, long: true, value }]; }).sort((a, b) => a.value - b.value);
    return { exits, entries };
  } },
  I: { slots: 2, stop: PAIR_STOP, risk: 0.03, share: 0.3, cost: 0.001, funding: 0.0003, pair: true, plan(close, open) {
    const eth = history("ETHUSDT", close), btc = history("BTCUSDT", close);
    if (!eth || !btc) return { exits: [...open.keys()], entries: [] };
    const { side, days } = pairState(eth.map((item) => item[4]), btc.map((item) => item[4]));
    const held = open.get("ETHUSDT"), wrong = open.size > 0 && (side === 0 || (held && held.long !== (side === 1)));
    return { exits: wrong ? [...open.keys()] : [], entries: side !== 0 && days === 0 ? [{ symbol: "ETHUSDT", long: side === 1 }, { symbol: "BTCUSDT", long: side !== 1 }] : [] };
  } },
};

function run(name: string, from: number, to: number, factor: number) {
  const rule = RULES[name], cost = rule.cost * factor, open = new Map<string, Trade>(), nets: Array<{ symbol: string; net: number }> = [], returns: number[] = [];
  let cash = 400, before = 400, peak = 400, drawdown = 0, halts = 0, haltPeak = 400, invested = 0;
  const value = (trade: Trade, price: number) => (trade.long ? 1 : -1) * trade.qty * (price - trade.entry) - trade.costs;
  const close = (trade: Trade, price: number) => { const net = value(trade, price) - trade.qty * price * cost; cash += net; nets.push({ symbol: trade.symbol, net }); open.delete(trade.symbol); };
  for (let day = from; day <= to; day += DAY) {
    for (const trade of [...open.values()]) { trade.days++; if (!row(trade.symbol, day)) close(trade, row(trade.symbol, day - DAY)![4]); }
    const plan = rule.plan(day - DAY, open);
    for (const symbol of plan.exits) if (open.has(symbol)) close(open.get(symbol)!, row(symbol, day)![1]);
    const equity = cash + [...open.values()].reduce((sum, trade) => sum + value(trade, row(trade.symbol, day)![1]), 0);
    for (const { symbol, long } of plan.entries) {
      const price = row(symbol, day)?.[1];
      if (!price || open.has(symbol) || open.size >= rule.slots) continue;
      const notional = Math.min(equity * rule.risk / (rule.stop + 2 * cost), equity / 2 * rule.share);
      open.set(symbol, { symbol, long, qty: notional / price, entry: price, stop: price * (1 + (long ? -1 : 1) * rule.stop), days: 0, costs: notional * cost });
    }
    let marked = 0;
    for (const trade of [...open.values()]) {
      if (!open.has(trade.symbol)) continue;
      const [, first, high, low] = row(trade.symbol, day)!;
      if (trade.long) trade.costs += trade.qty * first * rule.funding * factor;
      if (trade.long ? low <= trade.stop : high >= trade.stop) {
        close(trade, trade.long ? Math.min(first, trade.stop) : Math.max(first, trade.stop));
        if (rule.pair) for (const other of [...open.values()]) close(other, row(other.symbol, day)![4]);
      }
    }
    for (const trade of open.values()) { const last = row(trade.symbol, day)![4]; marked += value(trade, last); invested += trade.qty * last; }
    marked += cash;
    returns.push(marked / before - 1); before = marked;
    peak = Math.max(peak, marked); drawdown = Math.max(drawdown, 1 - marked / peak);
    haltPeak = Math.max(haltPeak, marked); if (marked <= haltPeak * 0.9) { halts++; haltPeak = marked; }
  }
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length, sd = Math.sqrt(returns.reduce((a, b) => a + (b - mean) ** 2, 0) / returns.length);
  const wins = nets.filter((item) => item.net > 0), total = (list: typeof nets) => list.reduce((sum, item) => sum + item.net, 0), best = [...nets].sort((a, b) => b.net - a.net)[0];
  return `${((before / 400 - 1) * 100).toFixed(1)}% Sharpe ${(mean / sd * Math.sqrt(365)).toFixed(2)} DD ${(drawdown * 100).toFixed(1)}% PF ${(total(wins) / -(total(nets) - total(wins))).toFixed(2)} trades ${nets.length} win ${(wins.length / nets.length * 100).toFixed(0)}% realized ${total(nets).toFixed(1)} open ${(before - 400 - total(nets)).toFixed(1)} best ${best?.symbol} ${best?.net.toFixed(1)} invested ${(invested / returns.length / 4).toFixed(0)}% halts ${halts}`;
}

for (const name of ["G", "H", "I"]) for (const [period, from, to] of [["2019-01..2025-03-19", Date.UTC(2019, 0, 1), Date.UTC(2025, 2, 19)], ["2025-03-20..2026-12-24", Date.UTC(2025, 2, 20), Date.UTC(2026, 11, 24)]] as const)
  for (const factor of [1, 2]) console.log(name, period, `cost ${factor}x`, run(name, from, to, factor));
