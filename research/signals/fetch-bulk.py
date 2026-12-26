"""Download Binance public monthly archives into the files bulk-data.ts reads. Standard library only.

Usage: python3 research/signals/fetch-bulk.py <outDir> 2022-12 2026-11 [SYMBOL ...]
Every zip is checked against its published SHA-256. A month that does not exist (not listed yet) is skipped and reported.
"""
import csv, hashlib, io, json, sys, urllib.error, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

BASE = "https://data.binance.vision/data"
MAJORS = "BTCUSDT ETHUSDT SOLUSDT BNBUSDT XRPUSDT DOGEUSDT ADAUSDT LINKUSDT AVAXUSDT DOTUSDT".split()


def get(url):
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=60) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
            if attempt == 3:
                raise
        except OSError:
            if attempt == 3:
                raise


def rows(path):
    data = get(f"{BASE}/{path}")
    if data is None:
        return None
    expected = get(f"{BASE}/{path}.CHECKSUM").decode().split()[0]
    if hashlib.sha256(data).hexdigest() != expected:
        raise SystemExit(f"checksum mismatch: {path}")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        text = archive.read(archive.namelist()[0]).decode()
    return [row for row in csv.reader(io.StringIO(text)) if row and row[0].isdigit()]


def ms(value):
    value = int(value)
    return value // 1000 if value > 10**14 else value  # spot archives switched to microseconds in 2025


def months(first, last):
    year, month = map(int, first.split("-"))
    while f"{year}-{month:02}" <= last:
        yield f"{year}-{month:02}"
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)


def main():
    out, first, last, *symbols = sys.argv[1:]
    span = list(months(first, last))
    Path(out).mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(8) as pool:
        for symbol in symbols or MAJORS:
            for kind, root in (("spot", "spot"), ("perp", "futures/um")):
                klines = list(pool.map(rows, [f"{root}/monthly/klines/{symbol}/15m/{symbol}-15m-{m}.zip" for m in span]))
                funding = list(pool.map(rows, [f"{root}/monthly/fundingRate/{symbol}/{symbol}-fundingRate-{m}.zip" for m in span])) if kind == "perp" else []
                missing = [m for m, part in zip(span, klines) if part is None]
                m15 = [[ms(r[0]), *map(float, r[1:6]), ms(r[6]), float(r[7])] for part in klines if part for r in part]
                rates = [[ms(r[0]), float(r[2])] for part in funding if part for r in part]
                if not m15:
                    print(f"{kind} {symbol}: no data", flush=True)
                    continue
                (Path(out) / f"{kind}-{symbol}.json").write_text(json.dumps({"m15": m15, "funding": rates}))
                print(f"{kind} {symbol}: {len(m15)} bars, {len(rates)} fundings, missing {missing or 'none'}", flush=True)


if __name__ == "__main__":
    main()
