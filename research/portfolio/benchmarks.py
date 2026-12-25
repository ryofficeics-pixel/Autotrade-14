"""Passive comparators for docs/research/PORTFOLIO_BACKTEST.md. Usage: python3 benchmarks.py <rawDir> <from YYYY-MM-DD>"""
import json, sys
from datetime import datetime, timezone

SYMBOLS = "BTCUSDT ETHUSDT SOLUSDT BNBUSDT XRPUSDT DOGEUSDT ADAUSDT LINKUSDT AVAXUSDT DOTUSDT".split()
folder, first = sys.argv[1], datetime.strptime(sys.argv[2], "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp() * 1000
daily = {s: {b[0] // 86_400_000: b[4] for b in json.load(open(f"{folder}/spot-{s}.json"))["m15"]} for s in SYMBOLS}  # last close of each UTC day
days = sorted(daily["BTCUSDT"])
start = next(i for i, d in enumerate(days) if d * 86_400_000 >= first)


def show(name, curve):
    peak, worst = curve[0], 0
    for value in curve:
        peak = max(peak, value); worst = max(worst, 1 - value / peak)
    print(f"{name}: {curve[-1] / curve[0] - 1:+.0%}, max drawdown {worst:.0%}")


btc = [daily["BTCUSDT"][d] for d in days]
show("BTC buy and hold", btc[start:])
show("Equal weight, 10 assets", [sum(daily[s][d] / daily[s][days[start]] for s in SYMBOLS) for d in days[start:]])
equity, inside, curve, switches = 1.0, False, [1.0], 0
for i in range(start + 1, len(btc)):
    want = btc[i - 1] > sum(btc[i - 100:i]) / 100  # decided on yesterday's close
    if want != inside:
        equity *= 1 - 0.0015; inside = want; switches += 1
    if inside:
        equity *= btc[i] / btc[i - 1]
    curve.append(equity)
show(f"BTC above SMA100, else cash ({switches} switches, 0.15% each)", curve)
