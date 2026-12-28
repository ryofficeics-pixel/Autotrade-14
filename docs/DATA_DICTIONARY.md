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
| `/api/v3/depth` | bid/ask + depth: universe dan entry | ✓ |

### USDⓈ-M (`fapi.binance.com`)
| Endpoint | Data | Status |
|---|---|---|
| `/fapi/v1/exchangeInfo`, `/ticker/24hr`, `/klines` | kontrak, ticker, candle | ✓ |
| `/fapi/v1/premiumIndex` | mark, index, funding | ✓ |
| `/fapi/v1/fundingInfo`, `/fundingRate` | interval, riwayat funding | ✓ |
| `/futures/data/openInterestHist` | OI (riwayat terbatas di sisi Binance) | ✓ |
| `/fapi/v1/depth` | bid/ask, depth | ✓ |
| `/fapi/v1/markPriceKlines` | mark 1m | ✓ |
| Leverage bracket | butuh API key → **tidak dipakai**; tabel maintenance margin konservatif manual | — |

### WebSocket
Tidak dipakai (P-01).

### Lain
Gate (fallback/cross-check, berlabel), Binance product tags (filter saham ter-tokenisasi), announcements (opsional).

## 3. Freshness dan validasi
| Data | Maks umur | Gagal → |
|---|---|---|
| Candle final | 1 interval + 60 dtk | skip instrumen |
| Gap dalam window fitur | 0 | skip instrumen |
| Harga/book saat entry | 5 dtk | tolak entry |
| Bar 1m posisi terbuka | 10 menit | `NEEDS_REVIEW` |
| Funding | sampai settlement berikut | evidence MISSING |
| exchangeInfo | 24 jam | tolak entry |
| Selisih spot vs Gate | > 3% | tolak |
| Selisih last vs mark | > 2% | tolak |

## 4. Tabel (`lib/store/db.ts`)
| Tabel | Isi |
|---|---|
| `meta` | key/value: heartbeat, `unhealthy_at`, lock, hari backup |
| `config_versions` | config risk (JSON), waktu aktif |
| `universe` | hari, key, market, rank (null = tidak lolos), volume, spread bps, depth, alasan, instrumen (JSON) |
| `candles` | OHLCV 15m tiap instrumen yang discan |
| `open_interest` | key, waktu, nilai |
| `scans` | satu baris per candle 15m: durasi, regime, jumlah, gagal, rincian alasan |
| `signals` | tiap sinyal dengan trade plan: gate, plan, versi sinyal |
| `decisions` | per sinyal × profil: ENTER/REJECT, semua check, versi config |
| `accounts` | profil: equity, puncak, awal hari, awal hitungan loss streak |
| `positions` | satu baris = satu order entry + posisinya |
| `fills` | qty, harga, fee, maker, waktu, recovered |
| `ledger` | double-entry, integer 1e-8 USDT, tiap `tx` berjumlah nol |
| `equity` | equity per menit per profil |
| `breakers` | jenis, sejak, sampai, dibersihkan |
| `commands` | perintah operator + hasil |
| `events` | log terstruktur |
| `flows` | tiap 4 jam, semua koin spot likuid: harga, volume, arus beli bersih, perubahan 7 hari, rentang 14 hari, kena syarat sniper atau tidak |
| `reviews` | satu review JSON per hari UTC |

`ledger`, `fills`, `signals`, `decisions`, `candles`: append-only, dijaga trigger DB.
Akun ledger: `spot|futures : cash|reserved|position`, `capital`, `fees`, `funding`, `pnl`.

## 5. Retensi
Semua tabel disimpan selamanya. Candle 1m dan book tidak disimpan.
