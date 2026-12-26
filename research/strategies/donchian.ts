/**
 * Backtest of profile D with the live rule functions. Rules were fixed in docs/research/DONCHIAN_20.md first.
 * Usage: tsx research/strategies/donchian.ts <all.json>   (from fetch-daily.py)
 */
import { readFileSync } from "node:fs";
import { DONCHIAN_ASSETS, DONCHIAN_MAX_STOP, donchianEntry, donchianExit, donchianVolume } from "@/lib/strategies/donchian";

type Row = [time: number, open: number, high: number, low: number, close: number, quoteVolume: number];
interface Trade { symbol: string; long: boolean; qty: number; entry: number; stop: number; signal: number; costs: number }
const DAY = 86_400_000, RISK = 0.01, LEVERAGE = 2, WALLET = 0.5;
const data = JSON.parse(readFileSync(process.argv[2], "utf8")) as Record<string, Row[]>;

/** Rows of the unbroken run of days that contains each day, so a window never crosses a gap. */
const assets = Object.entries(data).map(([symbol, rows]) => {
  const at = new Map(rows.map((row, i) => [row[0], i])), start: number[] = [];
  rows.forEach((row, i) => start.push(i && row[0] - rows[i - 1][0] === DAY ? start[i - 1] : i));
  return { symbol, rows, at, start };
});
const top = new Map<number, typeof assets>();
function largest(day: number): typeof assets {
  let list = top.get(day);
  if (!list) {
    list = assets.flatMap((asset) => {
      const i = asset.at.get(day);
      if (i === undefined || i - asset.start[i] < 364) return [];
      const recent = asset.rows.slice(i - 364, i + 1);
      const volume = donchianVolume(asset.symbol, recent.map((row) => row[4]), recent.map((row) => row[5]));
      return volume === null ? [] : [{ asset, volume }];
    }).sort((a, b) => b.volume - a.volume).slice(0, DONCHIAN_ASSETS).map(({ asset }) => asset);
    top.set(day, list);
  }
  return list;
}

function run(from: number, to: number, days: number, factor: number) {
  const cost = 0.001 * factor, funding = 0.0003 * factor;
  let cash = 400, peak = 400, drawdown = 0, skipped = 0;
  const open = new Map<string, Trade>(), results: Array<{ symbol: string; long: boolean; net: number }> = [], returns: number[] = [];
  let before = 400;
  const close = (trade: Trade, price: number) => {
    const net = (trade.long ? 1 : -1) * trade.qty * (price - trade.entry) - trade.costs - trade.qty * price * cost;
    cash += net; results.push({ symbol: trade.symbol, long: trade.long, net }); open.delete(trade.symbol);
  };
  const by = new Map(assets.map((asset) => [asset.symbol, asset]));
  for (let day = from; day <= to; day += DAY) {
    const yesterday = day - DAY;
    for (const trade of [...open.values()]) {
      const asset = by.get(trade.symbol)!, i = asset.at.get(yesterday), today = asset.at.get(day);
      if (today === undefined) { if (i !== undefined) close(trade, asset.rows[i][4]); continue; } // delisted or gap: last known close
      const closes = asset.rows.slice(asset.start[i!], i! + 1).map((row) => row[4]);
      if (donchianExit(closes, trade.long ? "LONG" : "SHORT", (yesterday - trade.signal) / DAY, days)) close(trade, asset.rows[today][1]);
    }
    const equity = cash + [...open.values()].reduce((sum, t) => { const a = by.get(t.symbol)!; return sum + (t.long ? 1 : -1) * t.qty * (a.rows[a.at.get(day)!][1] - t.entry) - t.costs; }, 0);
    for (const asset of largest(yesterday)) {
      const i = asset.at.get(yesterday)!, today = asset.at.get(day);
      if (today === undefined || open.has(asset.symbol) || open.size >= DONCHIAN_ASSETS) continue;
      const signal = donchianEntry(asset.rows.slice(i - 364, i + 1).map((row) => row[4]), days);
      if (!signal) continue;
      const price = asset.rows[today][1], long = signal.side === "LONG", distance = (long ? 1 : -1) * (price - signal.stop) / price;
      if (distance < 0.005 || distance > DONCHIAN_MAX_STOP) { skipped++; continue; }
      const margin = [...open.values()].reduce((sum, t) => sum + t.qty * t.entry / LEVERAGE, 0);
      const notional = Math.min(equity * RISK / (distance + 2 * cost), (equity * WALLET - margin) * LEVERAGE * 0.95);
      if (notional < 5) { skipped++; continue; }
      open.set(asset.symbol, { symbol: asset.symbol, long, qty: notional / price, entry: price, stop: signal.stop, signal: yesterday, costs: notional * cost });
    }
    let marked = cash;
    for (const trade of [...open.values()]) {
      const row = by.get(trade.symbol)!.rows[by.get(trade.symbol)!.at.get(day)!];
      if (trade.long) trade.costs += trade.qty * row[1] * funding;
      if (trade.long ? row[3] <= trade.stop : row[2] >= trade.stop) { const was = cash; close(trade, trade.long ? Math.min(row[1], trade.stop) : Math.max(row[1], trade.stop)); marked += cash - was; }
      else marked += (trade.long ? 1 : -1) * trade.qty * (row[4] - trade.entry) - trade.costs;
    }
    returns.push(marked / before - 1); before = marked;
    peak = Math.max(peak, marked); drawdown = Math.max(drawdown, 1 - marked / peak);
  }
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length, sd = Math.sqrt(returns.reduce((a, b) => a + (b - mean) ** 2, 0) / returns.length);
  const gain = results.filter((t) => t.net > 0).reduce((s, t) => s + t.net, 0), loss = -results.filter((t) => t.net < 0).reduce((s, t) => s + t.net, 0);
  const side = (long: boolean) => results.filter((t) => t.long === long).reduce((s, t) => s + t.net, 0).toFixed(1);
  const best = Object.entries(results.reduce<Record<string, number>>((all, t) => { all[t.symbol] = (all[t.symbol] ?? 0) + t.net; return all; }, {})).sort((a, b) => b[1] - a[1])[0];
  return `${((before / 400 - 1) * 100).toFixed(1)}% Sharpe ${(mean / sd * Math.sqrt(365)).toFixed(2)} DD ${(drawdown * 100).toFixed(1)}% PF ${(gain / loss).toFixed(2)} trades ${results.length} win ${(results.filter((t) => t.net > 0).length / results.length * 100).toFixed(0)}% long ${side(true)} short ${side(false)} USDT, best ${best?.[0]} ${best?.[1].toFixed(1)}, skipped ${skipped}`;
}

for (const [name, from, to] of [["2019-01..2025-03-19", Date.UTC(2019, 0, 1), Date.UTC(2025, 2, 19)], ["2025-03-20..2026-12-24", Date.UTC(2025, 2, 20), Date.UTC(2026, 11, 24)]] as const)
  for (const days of [20, 10, 55]) for (const factor of [1, 2]) console.log(name, `N=${days} cost ${factor}x`, run(from, to, days, factor));
