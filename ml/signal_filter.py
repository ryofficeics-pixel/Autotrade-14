"""Can a model pick v6.1.2 signals with positive net expectancy? Rules: docs/research/PORTFOLIO_BACKTEST.md.

Usage: python3 ml/signal_filter.py <rawDir>   (rawDir: fetch-bulk.py output plus decisions-*.json from decisions.ts)
"""
import json
import sys
from datetime import datetime, timezone

import lightgbm as lgb
import numpy as np
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

M15, DAY, HOLD, SLIPPAGE = 900_000, 86_400_000, 96, 0.0005
SYMBOLS = "BTCUSDT ETHUSDT SOLUSDT BNBUSDT XRPUSDT DOGEUSDT ADAUSDT LINKUSDT AVAXUSDT DOTUSDT".split()
SETUPS = ["BREAKOUT_CONTINUATION", "LIQUIDITY_SWEEP_REVERSAL", "MEAN_REVERSION", "TREND_PULLBACK", "EARLY_MOMENTUM"]
FOLDS = ["2025-01", "2025-07", "2026-01", "2026-07", "2027-01"]
EMBARGO = 2 * DAY


def ms(month):
    return int(datetime.strptime(month, "%Y-%m").replace(tzinfo=timezone.utc).timestamp() * 1000)


def ema(values, period):
    out, alpha = np.empty_like(values), 2 / (period + 1)
    out[0] = values[0]
    for i in range(1, len(values)):
        out[i] = out[i - 1] + alpha * (values[i] - out[i - 1])
    return out


class Series:
    """15m bars. A feature at row i uses bars 0..i, all closed at the signal time."""

    def __init__(self, path):
        raw = json.load(open(path))
        self.time, self.open, self.high, self.low, self.close, volume = np.array([row[:6] for row in raw["m15"]], float).T
        self.index = {int(t): i for i, t in enumerate(self.time)}
        log = np.log(self.close)
        step = np.diff(log, prepend=log[0])
        self.ret = {n: log - np.concatenate([np.full(n, np.nan), log[:-n]]) for n in (4, 16, 96, 672)}
        roll = lambda x, n: (lambda c: np.concatenate([np.full(n - 1, np.nan), c[n:] - c[:-n]]) / n)(np.concatenate([[0], np.cumsum(x)]))
        self.vol = {n: np.sqrt(roll(step**2, n)) for n in (16, 96, 672)}
        turnover = volume * self.close
        self.activity = roll(turnover, 4) / roll(turnover, 672)
        self.trend = {n: self.close / ema(self.close, n) - 1 for n in (320, 800, 3200)}
        self.top = np.array([np.nan] * 96 + [self.high[i - 95:i + 1].max() for i in range(96, len(self.high))]) / self.close - 1
        self.bottom = np.array([np.nan] * 96 + [self.low[i - 95:i + 1].min() for i in range(96, len(self.low))]) / self.close - 1
        self.funding_time = np.array([event[0] for event in raw["funding"]] or [0], float)
        self.funding_rate = np.array([event[1] for event in raw["funding"]] or [0], float)


def outcome(series, i, side, kind, limit, stop, target, fee):
    """(hit target, net R) for an entry offered from bar i, or None when it never fills or the levels are already passed."""
    window = range(i, min(i + HOLD, len(series.time)))
    entry, first = None, i
    if kind == "MARKET":
        entry = series.open[i] * (1 + side * SLIPPAGE)
    else:
        for j in range(i, min(i + 16, len(series.time))):
            if side * (series.open[j] - stop) <= 0:
                return None
            if (series.low[j] < limit) if side == 1 else (series.high[j] > limit):
                entry, first = limit, j
                window = range(j, min(j + HOLD, len(series.time)))
                break
    if entry is None or side * (entry - stop) <= 0 or side * (target - entry) <= 0:
        return None
    risk, exit_price, hit = side * (entry - stop) / entry, None, False
    for j in window:
        stopped = series.low[j] <= stop if side == 1 else series.high[j] >= stop
        # On the bar of a limit fill the target may have traded before the entry did.
        reached = (series.high[j] >= target if side == 1 else series.low[j] <= target) and not (kind == "LIMIT" and j == first)
        if stopped:
            exit_price = min(stop, series.open[j]) if side == 1 else max(stop, series.open[j])
            break
        if reached:
            exit_price, hit = target, True
            break
    if exit_price is None:
        exit_price = series.close[window[-1]]
    cost = 2 * fee + SLIPPAGE
    return hit, (side * (exit_price * (1 - side * SLIPPAGE) - entry) / entry - (2 * fee)) / (risk + cost + SLIPPAGE)


def dataset(folder):
    series = {(kind, s): Series(f"{folder}/{kind}-{s}.json") for kind in ("spot", "perp") for s in SYMBOLS}
    btc = series["spot", "BTCUSDT"]
    names = ["perp", "side", "limit", "quality", "stop_pct", "reward_risk", "cost_r", "hour_sin", "hour_cos", "weekend", "activity", "to_high", "to_low", "funding", "breadth"]
    names += [f"setup_{s}" for s in SETUPS] + [f"ret_{n}" for n in (4, 16, 96, 672)] + [f"vol_{n}" for n in (16, 96, 672)] + [f"trend_{n}" for n in (320, 800, 3200)]
    names += [f"btc_ret_{n}" for n in (4, 16, 96, 672)] + [f"btc_vol_{n}" for n in (16, 96, 672)] + ["btc_trend_3200"]
    X, hit, net, reward, cost_r, times = [], [], [], [], [], []
    last = {}
    for kind in ("spot", "perp"):
        signals = sorted((x for i in range(8) for x in json.load(open(f"{folder}/decisions-{kind}-{i}.json"))), key=lambda x: x["time"])
        for signal in signals:
            r, now, s = signal["result"], signal["time"], series[kind, signal["symbol"]]
            side = 1 if r["direction"] == "LONG" else -1
            key = (kind, signal["symbol"], side)
            i, b = s.index.get(now), btc.index.get(now - M15)
            if now - last.get(key, 0) < 4 * 3_600_000 or i is None or b is None or s.time[i - 1] != now - M15:
                continue
            fee = r["costs"]["feeRatePerSide"]
            result = outcome(s, i, side, r["entryType"], r["entry"], r["stopLoss"], r["takeProfit1"], fee)
            if result is None:
                continue
            last[key] = now
            p, hour = i - 1, now / 3_600_000 % 24
            stop_pct = abs(r["entry"] - r["stopLoss"]) / r["entry"]
            rr = abs(r["takeProfit1"] - r["entry"]) / r["entry"] / stop_pct
            cost = (2 * fee + 2 * SLIPPAGE) / stop_pct
            f = np.searchsorted(s.funding_time, now, "right") - 1
            above = [other.trend[800][j] > 0 for other in series.values() if (j := other.index.get(now - M15)) is not None]
            X.append([kind == "perp", side, r["entryType"] == "LIMIT", r["setup"]["qualityScore"], stop_pct, rr, cost, np.sin(hour / 24 * 2 * np.pi), np.cos(hour / 24 * 2 * np.pi),
                      datetime.fromtimestamp(now / 1000, timezone.utc).weekday() >= 5, s.activity[p], s.top[p], s.bottom[p], side * s.funding_rate[f] if kind == "perp" and f >= 0 else 0, np.mean(above)]
                     + [r["setup"]["type"] == name for name in SETUPS] + [side * s.ret[n][p] for n in (4, 16, 96, 672)] + [s.vol[n][p] for n in (16, 96, 672)]
                     + [side * s.trend[n][p] for n in (320, 800, 3200)] + [side * btc.ret[n][b] for n in (4, 16, 96, 672)] + [btc.vol[n][b] for n in (16, 96, 672)] + [side * btc.trend[3200][b]])
            hit.append(result[0]); net.append(result[1]); reward.append(rr); cost_r.append(cost); times.append(now)
    order = np.argsort(times, kind="stable")
    return names, *(np.array(a, float)[order] for a in (X, hit, net, reward, cost_r, times))


def day_ci(values, times, rounds=2000):
    """95% interval of the mean, resampling whole days: signals of one day share the same market move."""
    days, groups = np.unique(times // DAY, return_inverse=True)
    totals, counts = np.bincount(groups, values), np.bincount(groups)
    pick = np.random.default_rng(14).integers(0, len(days), (rounds, len(days)))
    return [round(float(q), 3) for q in np.percentile(totals[pick].sum(1) / counts[pick].sum(1), [2.5, 97.5])]


def main():
    names, X, hit, net, reward, cost_r, times = dataset(sys.argv[1])
    print(f"{len(hit)} signals, target rate {hit.mean():.3f}, mean net R {net.mean():+.3f} CI {day_ci(net, times)}")
    pooled = {name: [] for name in ("lightgbm", "logistic", "base rate")}
    kept = []
    importance = np.zeros(len(names))
    for start, end in zip(FOLDS, FOLDS[1:]):
        train = np.flatnonzero(times < ms(start) - EMBARGO)
        test = np.flatnonzero((times >= ms(start)) & (times < ms(end)))
        cut = times[train[int(len(train) * 0.8)]]
        fit, cal = train[times[train] < cut - EMBARGO], train[times[train] >= cut]
        models = {
            "lightgbm": lgb.LGBMClassifier(n_estimators=300, learning_rate=0.03, num_leaves=15, min_child_samples=100, subsample=0.8, subsample_freq=1, colsample_bytree=0.8, reg_lambda=5, random_state=14, n_jobs=2, verbose=-1),
            "logistic": make_pipeline(StandardScaler(), LogisticRegression(C=0.1, max_iter=1000)),
        }
        for name, model in models.items():
            model.fit(np.nan_to_num(X[fit]), hit[fit])
            raw = lambda rows: model.predict_proba(np.nan_to_num(X[rows]))[:, 1]
            pooled[name].append(IsotonicRegression(out_of_bounds="clip").fit(raw(cal), hit[cal]).predict(raw(test)))
        importance += models["lightgbm"].booster_.feature_importance("gain")
        pooled["base rate"].append(np.full(len(test), hit[train].mean()))
        kept.append(test)
        print(f"{start}: train {len(fit)}, calibrate {len(cal)}, test {len(test)}, AUC {roc_auc_score(hit[test], pooled['lightgbm'][-1]):.3f}")
    rows = np.concatenate(kept)
    y, r = hit[rows], net[rows]
    print(f"\nout of sample: {len(rows)} signals, mean net R {r.mean():+.3f} CI {day_ci(r, times[rows])}")
    base = brier_score_loss(y, np.concatenate(pooled["base rate"]))
    for name in ("lightgbm", "logistic"):
        p = np.concatenate(pooled[name])
        ev = p * reward[rows] - (1 - p) - cost_r[rows]
        chosen = ev > 0.10
        brier = brier_score_loss(y, p)
        ci = day_ci(r[chosen], times[rows][chosen]) if chosen.sum() >= 10 else None
        top = p >= np.quantile(p, 0.9)
        verdict = brier < base and chosen.sum() >= 200 and ci is not None and ci[0] > 0
        print(f"{name}: AUC {roc_auc_score(y, p):.3f}, Brier {brier:.4f} vs base {base:.4f}; EV>0.10 keeps {chosen.sum()}, mean R {r[chosen].mean() if chosen.any() else float('nan'):+.3f} CI {ci}; top decile by p: mean R {r[top].mean():+.3f} -> {'USE' if verdict else 'DO NOT USE'}")
    print("importance:", ", ".join(f"{names[i]} {importance[i] / importance.sum():.0%}" for i in np.argsort(-importance)[:8]))


if __name__ == "__main__":
    main()
