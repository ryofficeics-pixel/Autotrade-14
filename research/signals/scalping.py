"""Do simple 1-minute scalping rules move further than they cost? Rules: docs/research/SCALPING.md. Needs numpy.

Usage: python3 research/signals/scalping.py <cacheDir>
"""
import importlib.util, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

spec = importlib.util.spec_from_file_location("fetch_bulk", Path(__file__).with_name("fetch-bulk.py"))
bulk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bulk)

SYMBOLS = "BTCUSDT ETHUSDT SOLUSDT XRPUSDT DOGEUSDT BNBUSDT".split()
MONTHS = list(bulk.months("2025-12", "2026-11"))
SPLIT = 1785542400000  # 2026-08-01 UTC
COSTS = {"app 0.25%": 25, "taker 0.15%": 15, "maker 0.04%": 4}  # basis points, round trip


def load(folder, symbol):
    file = Path(folder) / f"{symbol}-1m.npy"
    if not file.exists():
        with ThreadPoolExecutor(8) as pool:
            parts = list(pool.map(bulk.rows, [f"futures/um/monthly/klines/{symbol}/1m/{symbol}-1m-{m}.zip" for m in MONTHS]))
        if any(part is None for part in parts):
            raise SystemExit(f"{symbol}: a month is missing")
        np.save(file, np.array([[bulk.ms(r[0]), *map(float, r[1:6])] for part in parts for r in part]))
    return np.load(file)


def rolling(x, n):
    c = np.concatenate([[0], np.cumsum(x)])
    return np.concatenate([np.full(n - 1, np.nan), (c[n:] - c[:-n]) / n])


def signals(bars):
    """+1 / -1 / 0 at each close, from bars up to and including it."""
    high, low, close, volume = bars[:, 2], bars[:, 3], bars[:, 4], bars[:, 5]
    window = np.lib.stride_tricks.sliding_window_view
    top, bottom, usual = (np.full(len(close), np.nan) for _ in range(3))
    top[60:], bottom[60:], usual[60:] = window(high, 60)[:-1].max(1), window(low, 60)[:-1].min(1), window(volume, 60)[:-1].mean(1)
    busy = volume > 3 * usual
    move = np.full(len(close), np.nan)
    move[5:] = np.log(close[5:] / close[:-5])
    clean = np.nan_to_num(move)
    # The day before the burst, so the burst does not hide itself.
    sd = np.sqrt(np.maximum(rolling(clean**2, 1440) - rolling(clean, 1440) ** 2, 0))
    sd = np.concatenate([np.full(5, np.nan), sd[:-5]])
    sd[:1446] = np.nan
    return {"BREAKOUT": (busy & (close > top)).astype(int) - (busy & (close < bottom)).astype(int), "BURST": (move > 3 * sd).astype(int) - (move < -3 * sd).astype(int)}


def trades(bars, signal, side, exit_rule):
    """(entry time, gross basis points) of non-overlapping trades."""
    time, open_, high, low = bars[:, 0], bars[:, 1], bars[:, 2], bars[:, 3]
    hold = exit_rule or 60
    out, free = [], 0
    for t in np.flatnonzero(signal):
        i, end = t + 1, t + 1 + hold
        if i < free or end >= len(time) or time[end] - time[t] != (hold + 1) * 60_000:
            continue
        d, entry, price, last = side * signal[t], open_[i], open_[end], end
        if exit_rule is None:
            stop, target = entry * (1 - d * 0.003), entry * (1 + d * 0.005)
            for j in range(i, end):
                if (low[j] <= stop) if d == 1 else (high[j] >= stop):
                    price, last = (min if d == 1 else max)(stop, open_[j]), j + 1
                    break
                if (high[j] >= target) if d == 1 else (low[j] <= target):
                    price, last = target, j + 1
                    break
        out.append((time[i], d * (price / entry - 1) * 10_000))
        free = last
    return out


def interval(values, times, level=0.9969, rounds=4000):
    days, group = np.unique(times // 86_400_000, return_inverse=True)
    total, count = np.bincount(group, values), np.bincount(group)
    pick = np.random.default_rng(14).integers(0, len(days), (rounds, len(days)))
    return np.percentile(total[pick].sum(1) / count[pick].sum(1), [50 * (1 - level), 50 * (1 + level)])


def main():
    data = {s: load(sys.argv[1], s) for s in SYMBOLS}
    found = {s: signals(b) for s, b in data.items()}
    for s, b in data.items():
        print(s, len(b), "bars, gaps:", int((np.diff(b[:, 0]) != 60_000).sum()))
    print("basis points per trade; interval corrected for 16 variants")
    for rule in ("BREAKOUT", "BURST"):
        for side, name in ((1, "follow"), (-1, "fade")):
            for exit_rule in (5, 15, 60, None):
                every = np.array([t for s in SYMBOLS for t in trades(data[s], found[s][rule], side, exit_rule)])
                text, passed = "", []
                for part, mask in (("A", every[:, 0] < SPLIT), ("B", every[:, 0] >= SPLIT)):
                    times, gross = every[mask].T
                    low, high = interval(gross, times)
                    passed.append({c: low - bps > 0 for c, bps in COSTS.items()})
                    text += f" | {part} n={len(gross)} gross {gross.mean():+.1f} [{low:+.1f}, {high:+.1f}] net " + " / ".join(f"{gross.mean() - bps:+.1f}" for bps in COSTS.values())
                ok = [c for c in COSTS if all(p[c] for p in passed)]
                print(f"{rule} {name} {str(exit_rule) + 'm' if exit_rule else 'bracket':8}{text} -> {ok or 'FAIL'}")


if __name__ == "__main__":
    main()
