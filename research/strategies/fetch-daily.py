"""Daily Binance Spot bars for every USDT pair in the public archive, delisted ones included. Standard library only.

Usage: python3 research/strategies/fetch-daily.py <out.json>
"""
import json, re, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor

LIST = "https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?delimiter=/&prefix=data/spot/monthly/klines/"
API = "https://data-api.binance.vision/api/v3/klines?interval=1d&limit=1000&symbol="
TODAY = int(time.time() * 1000) // 86_400_000 * 86_400_000


def get(url):
    for attempt in range(5):
        try:
            with urllib.request.urlopen(url, timeout=30) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            if error.code == 400:
                return None  # unknown to the API
            if error.code in (418, 429):
                time.sleep(30)
            elif attempt == 4:
                raise
        except OSError:
            if attempt == 4:
                raise
        time.sleep(1 + attempt)
    raise SystemExit(f"rate limited: {url}")


def symbols():
    out, marker = [], ""
    while True:
        page = get(LIST + (f"&marker={marker}" if marker else "")).decode()
        found = re.findall(r"<Prefix>data/spot/monthly/klines/([A-Z0-9]+)/</Prefix>", page)
        out += found
        if "<IsTruncated>true" not in page or not found:
            pairs = {s for s in out if s.endswith("USDT")}
            # BTCUP is a leveraged token because BTC exists; SYRUP is not.
            return sorted(s for s in pairs if (m := re.sub(r"(UP|DOWN|BULL|BEAR)USDT$", "USDT", s)) == s or m not in pairs)
        marker = f"data/spot/monthly/klines/{found[-1]}/"


def bars(symbol):
    out, start = [], 0
    while True:
        page = get(f"{API}{symbol}&startTime={start}")
        if page is None:
            return symbol, None
        rows = json.loads(page)
        out += [[r[0], *map(float, r[1:5]), float(r[7])] for r in rows if r[0] < TODAY]
        if len(rows) < 1000:
            return symbol, out
        start = rows[-1][0] + 1


def main():
    with ThreadPoolExecutor(8) as pool:
        data = dict(pool.map(bars, symbols()))
    missing = sorted(s for s, rows in data.items() if not rows)
    json.dump({s: rows for s, rows in data.items() if rows}, open(sys.argv[1], "w"))
    print(f"{len(data) - len(missing)} pairs saved; no data for {len(missing)}: {missing}")


main()
