"""Profile K (docs/research/EMA_VWAP.md). Needs numpy. Usage: python3 research/strategies/ema-vwap.py <cacheDir>"""
import csv, datetime as d, io, os, sys, urllib.error, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo
import numpy as np

NY = ZoneInfo("America/New_York")


def month(args):
    market, symbol, interval, ym = args
    name = f"{symbol}-{interval}-{ym}.zip"
    path = os.path.join(sys.argv[1], f"{market.replace('/', '-')}-{name}")
    if not os.path.exists(path):
        try:
            body = urllib.request.urlopen(f"https://data.binance.vision/data/{market}/monthly/klines/{symbol}/{interval}/{name}", timeout=60).read()
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return []
            raise
        open(path, "wb").write(body)
    with zipfile.ZipFile(path) as z:
        rows = [r for r in csv.reader(io.TextIOWrapper(z.open(z.namelist()[0]))) if r[0].isdigit()]
    # Spot files switched to microseconds in 2025.
    return [[int(r[0]) // (1000 if len(r[0]) > 13 else 1), *map(float, r[1:6])] for r in rows]


def load(market, symbol, interval, first):
    months, day = [], d.date.fromisoformat(first + "-01")
    while day < d.date(2026, 12, 1):
        months.append((market, symbol, interval, day.strftime("%Y-%m")))
        day = (day + d.timedelta(32)).replace(day=1)
    with ThreadPoolExecutor(8) as pool:
        return np.array(sorted(row for part in pool.map(month, months) for row in part))


def ema(values, n):
    out, k = np.empty(len(values)), 2 / (n + 1)
    out[0] = values[0]
    for i in range(1, len(values)):
        out[i] = values[i] * k + out[i - 1] * (1 - k)
    return out


def gold(bars):
    """Wanted side after each close, and whether a position may be held over the next bar."""
    close = bars[:, 4]
    a, b, c = ema(close, 21), ema(close, 50), ema(close, 200)
    side = np.where((a > b) & (a > c), 1, np.where((a < b) & (a < c), -1, 0))
    side[:1000] = 0
    end = [d.datetime.fromtimestamp(t / 1000 + 300, d.UTC) for t in bars[:, 0]]
    return side, side, np.array([t.weekday() < 5 and t.hour < 10 for t in end]), 300_000


def nasdaq(bars):
    close, e9 = bars[:, 4], ema(bars[:, 4], 9)
    enter, hold, allowed = np.zeros(len(bars), int), np.where(close > e9, 1, -1), np.zeros(len(bars), bool)
    pv = v = 0.0
    for i, row in enumerate(bars):
        t = d.datetime.fromtimestamp(row[0] / 1000, NY)
        minute = t.hour * 60 + t.minute
        if t.weekday() > 4 or not 570 <= minute < 960:
            continue
        if minute == 570:
            pv = v = 0.0
        pv += (row[2] + row[3] + row[4]) / 3 * row[5]
        v += row[5]
        allowed[i] = minute + 15 < 960
        if v > 0 and i > 100:
            vwap = pv / v
            enter[i] = 1 if row[4] > max(vwap, e9[i]) else -1 if row[4] < min(vwap, e9[i]) else 0
    return enter, hold, allowed, 900_000


def trades(bars, rule, stop=0.01):
    enter, hold, allowed, step = rule(bars)
    out, side, entry, wait = [], 0, 0.0, 0
    for i in range(len(bars) - 1):
        t, o, h, l, c, _ = bars[i]
        if side:
            level = entry * (1 - side * stop)
            if (l <= level) if side == 1 else (h >= level):
                out.append((side * (min(o, level) if side == 1 else max(o, level)) / entry - side, opened, t))
                wait, side = side, 0
        if wait and enter[i] != wait:
            wait = 0
        gap = bars[i + 1, 0] - t != step
        if side and (hold[i] != side or not allowed[i] or gap):
            out.append((side * bars[i + 1, 1] / entry - side, opened, bars[i + 1, 0]))
            side = 0
        if not side and enter[i] and allowed[i] and enter[i] != wait and not gap:
            side, entry, opened = int(enter[i]), bars[i + 1, 1], bars[i + 1, 0]
    return out


def grid(bars, rule, step_points=3.0, take=2.0):
    """The post's optional martingale: equal lots every 3 points against the position, each closed 2 points up. No stop."""
    enter, _, allowed, _ = rule(bars)
    lots, side, cash, worst, most, wins = [], 0, 0.0, 0.0, 0, 0
    for i in range(len(bars) - 1):
        t, o, h, l, c, _ = bars[i]
        if lots:
            while (l if side == 1 else -h) <= side * lots[-1] - step_points:
                lots.append(lots[-1] - side * step_points)
            most = max(most, len(lots))
            worst = min(worst, cash + sum(side * ((l if side == 1 else h) - x) for x in lots))
            # Within one bar the adverse move is assumed first, and only its close can take profit.
            done = [x for x in lots if side * (c - x) >= take]
            cash += take * len(done); wins += len(done)
            lots = [x for x in lots if side * (c - x) < take]
        if not lots and enter[i] and allowed[i]:
            side, lots = int(enter[i]), [bars[i + 1, 1]]
    return cash, worst, most, wins, sum(side * (bars[-1, 4] - x) for x in lots), len(lots)


def report(name, out):
    x = np.array([row[0] for row in out])
    print(f"{name:26s} n={len(x):5d} gross {1e4 * x.mean():+5.1f} bps ± {1e4 * 1.96 * x.std() / len(x) ** .5:4.1f}", end="")
    for cost in (0.0025, 0.0015, 0.0002):
        pnl = 140 * (x - cost)
        curve = 400 + np.cumsum(pnl)
        print(f" | {cost * 100:.2f}%: win {100 * np.mean(x > cost):2.0f}% 400→{curve[-1]:7.1f}", end="")
    print()


if __name__ == "__main__":
    os.makedirs(sys.argv[1], exist_ok=True)
    xau, paxg, qqq = load("futures/um", "XAUUSDT", "5m", "2025-12"), load("spot", "PAXGUSDT", "5m", "2021-01"), load("futures/um", "QQQUSDT", "15m", "2026-04")
    print("bars", len(xau), len(paxg), len(qqq))
    report("gold XAU perp", trades(xau, gold))
    everyone = trades(paxg, gold)
    report("gold PAXG spot", everyone)
    for year in range(2021, 2027):
        report(f"  {year}", [row for row in everyone if d.datetime.fromtimestamp(row[1] / 1000, d.UTC).year == year])
    report("nasdaq QQQ perp", trades(qqq, nasdaq))
    cash, worst, most, wins, open_, lots = grid(xau, gold)
    print(f"martingale on XAU, 0.01 lot (1 oz), before costs: {wins} winners +{cash:.0f} USD, worst equity {worst:.0f} USD, up to {most} lots open; at the end {lots} lots open at {open_:.0f} USD")
