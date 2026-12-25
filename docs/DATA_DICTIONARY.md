# Data Dictionary

## 1. Konvensi
- Waktu: epoch ms UTC. Hari trading = hari UTC.
- ID instrumen: `EXCHANGE:MARKET:SYMBOL`, mis. `BINANCE:USDT_PERPETUAL:BTCUSDT`. Simbol saja bukan identitas.
- Uang/qty: disimpan sebagai string desimal atau integer skala 1e-8; jangan float di ledger.
- Candle tanpa `closeTime < now` = belum final, tidak dipakai.
- Nilai hilang = `null`. Tidak diisi, tidak diinterpolasi.

## 2. Sumber
`✓` = sudah dipakai kode scanner. `baru` = ditambah; verifikasi ke dokumentasi Binance saat implementasi.

### Spot (`data-api.binance.vision`)
| Endpoint | Data | Status |
|---|---|---|
| `/api/v3/ticker/24hr` | last, quote volume, perubahan | ✓ |
| `/api/v3/ticker?windowSize=1h` | perubahan 1 jam | ✓ |
| `/api/v3/klines` | OHLCV 15m/1h/4h/1d, 1m (recovery) | ✓ |
| `/api/v3/exchangeInfo` | status, tick, step, minNotional | ✓ |
| `/api/v3/ticker/bookTicker` | bid/ask | baru |
| `/api/v3/depth` | depth kandidat | baru |

### USDⓈ-M (`fapi.binance.com`)
| Endpoint | Data | Status |
|---|---|---|
| `/fapi/v1/exchangeInfo`, `/ticker/24hr`, `/klines` | kontrak, ticker, candle | ✓ |
| `/fapi/v1/premiumIndex` | mark, index, funding | ✓ |
| `/fapi/v1/fundingInfo`, `/fundingRate` | interval, riwayat funding | ✓ |
| `/futures/data/openInterestHist` | OI (riwayat terbatas di sisi Binance) | ✓ |
| `/fapi/v1/ticker/bookTicker`, `/depth` | bid/ask, depth | baru |
| `/fapi/v1/markPriceKlines` | mark historis | baru |
| Leverage bracket | butuh API key → **tidak dipakai**; tabel maintenance margin konservatif manual | — |

### WebSocket (baru)
Kline, book ticker, mark price untuk posisi terbuka dan shortlist saja.

### Lain
Gate (fallback/cross-check, berlabel), Binance product tags (filter saham ter-tokenisasi), announcements (opsional).

## 3. Freshness dan validasi (usulan)
| Data | Maks umur | Gagal → |
|---|---|---|
| Candle final | 1 interval + 60 dtk | skip instrumen |
| Gap dalam window fitur | 0 | skip instrumen |
| Harga/book saat entry | 5 dtk | tolak entry |
| Mark posisi terbuka | 10 dtk | polling REST; > 60 dtk alarm |
| Funding | sampai settlement berikut | evidence MISSING |
| exchangeInfo | 24 jam | tolak entry |
| Selisih spot vs Gate | > 3% | tolak |
| Selisih last vs mark | > 2% | tolak |

## 4. Entitas
| Tabel | Kolom inti |
|---|---|
| `instruments` | key, filters, status, listed_at, updated_at |
| `universe_snapshots` | date, market, key, rank, quote_vol, spread_bps, depth, eligible, reason |
| `candles` | key, interval, open_time, OHLCV, quote_vol, taker_buy, source |
| `funding_rates` | key, time, rate, interval_h |
| `open_interest` | key, time, value |
| `features` | key, candle_close, feature_version, vector(JSON) |
| `models` | id, type, feature_version, train_range, metrics, sha256, status |
| `predictions` | id, key, candle_close, model_id, p_up, p_down, p_neutral, p_tp, exp_ret, uncertainty |
| `llm_calls` | id, provider, model, prompt_version, input_hash, response, valid, latency, tokens, cost |
| `decisions` | id, profile, key, candle_close, signal_version, action, reasons[], refs |
| `orders` | id, decision_id, side, type, qty, price, status, idempotency_key |
| `fills` | id, order_id, qty, price, fee, slippage_bps, time, recovered |
| `positions` | id, profile, key, side, qty, entry, stop, target, leverage, margin, status |
| `ledger_entries` | id, profile, wallet(spot/futures), account, amount, asset, ref, time |
| `equity_snapshots` | profile, time, equity, realized, unrealized, drawdown |
| `risk_events` | time, profile, rule, observed, limit, effect |
| `commands` | id, actor, command, params, time, result |
| `system_events` | time, level, source, code, detail |
| `config_versions` | id, json, sha256, activated_at |

`candles`, `decisions`, `fills`, `ledger_entries`: append-only; koreksi lewat entri baru.

## 5. Retensi
Ledger, keputusan, fill, universe: selamanya. Candle 15m/1h/4h: selamanya (basis backtest). Candle 1m: 30 hari. Depth/book mentah: tidak disimpan, hanya ringkasan saat keputusan.
