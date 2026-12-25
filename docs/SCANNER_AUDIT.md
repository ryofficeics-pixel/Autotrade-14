# Audit — Crypto Scanner 3.0

Tanggal 2026-12-25 · commit `2201762` (app 6.10.1, signal `v6.1.1`) · read-only, tidak ada perubahan pada repo scanner.

## Verdict
**PAKAI dan UPGRADE** sebagai basis data layer, engine sinyal, riset, dan UI.
**JANGAN anggap strateginya menghasilkan**: backtest-nya negatif.

## Baseline terukur (dijalankan saat audit)
| Cek | Hasil |
|---|---|
| `npm ci` | pass |
| `npm run typecheck` | pass |
| `npm test` | 159/159 (20 file) |
| `npm run build` | pass (6 route API) |
| `npm run e2e` | 48/48 (desktop + mobile, data di-mock) |
| `npm audit` | 0 vulnerability |

Tidak dijalankan: scan live dan backtest ulang. Angka kinerja di bawah **dikutip dari dokumen repo**, tidak direproduksi.

Branch: `master` adalah default. `claude/eager-clarke-xi0sc4` identik; `claude/bold-thompson-fnxhd0` tertinggal 5 commit; tidak ada kerja unik.

Stack: Next.js 16, React 19, TypeScript, Vercel region `hnd1`. Dependency runtime: 4.

## Yang bagus
- Fail closed pada harga, candle, simbol, kontrak; candle final saja.
- Spot LONG-only; perp LONG/SHORT lewat `invertCandles` tanpa duplikasi rule.
- Riset memanggil fungsi engine yang sama dengan produksi; no-look-ahead diuji.
- Fallback Binance → Gate tercatat, tidak diam-diam.
- Kernel indikator sendiri, bit-identik dengan oracle.
- Model biaya eksplisit + net R:R.
- Riset jujur: pre-registered, hasil negatif tidak disembunyikan.
- UI mobile-first dengan health sumber data.

## Temuan

### Bug terverifikasi (direproduksi saat audit)
| ID | Sev | Temuan | Bukti | Dampak |
|---|---|---|---|---|
| A-01 | **H** | `research/backtest/simulator.ts`: MARKET fill pada bar yang open-nya sudah melewati stop → keluar di harga stop yang lebih baik dari harga masuk | Stop 95, open 90: tercatat `FILLED_LOSS` dengan net **+5.24%** | Backtest optimistis; label loss berisi profit |
| A-02 | **M** | Sama: order LIMIT bisa menang di bar tempat ia terisi, walau urutan intrabar tidak diketahui | Bar O105 H111 L99, entry 100, target 110 → `FILLED_WIN` +9.68% | Bias optimistis |

Perbaikan di Fase 2: A-01 → batalkan entry (`INVALIDATED_BEFORE_FILL`); A-02 → di bar fill target LIMIT diabaikan (atau resolusi memakai candle lebih kecil). Test dulu. Semua angka backtest dihitung ulang sesudahnya.

### Celah terhadap standar AT14 (dari pembacaan kode)
| ID | Sev | Temuan |
|---|---|---|
| A-03 | H | Tidak ada cek **kesegaran candle** pada scan. Spot hanya membuang ticker basi (> 2 jam); perp tidak ada |
| A-04 | H | Gap candle tidak dicek saat scan (`countGaps` hanya dipakai chart) |
| A-05 | M | Universe diranking momentum + volume (`candidates.ts`), bukan likuiditas; tidak ada filter spread/depth; default deep scan 60, bukan 100 |
| A-06 | M | Spread tidak diukur untuk Binance spot dan USD-M (`bid/ask = null`) → slippage selalu asumsi 0.05% |
| A-07 | M | Filter exchange (tick, step, min notional) dimuat tetapi tidak diterapkan pada plan |
| A-08 | M | `exchangeInfo` spot gagal → instrumen tetap discan dengan status `UNKNOWN` |
| A-09 | M | Simulator: tidak ada partial fill, margin, likuidasi, mark price, pembulatan step; equity hanya di exit; sizing tidak memasukkan biaya |
| A-10 | M | Tidak ada persistensi, ledger, paper engine, WebSocket, ML, LLM |
| A-11 | L | Rate limit dan budget per instance serverless |

## Status riset (dari dokumen repo)
| Uji | Net/trade | Catatan |
|---|---|---|
| Spot 365 hari, v6.0.0 | −0.48% | CI tidak memuat 0 |
| Perp 100 hari, v6.0.0 | −0.13% | holdout −0.56% |
| Spot 4 tahun, v6.1.0 | −0.330% | masih negatif |
| Perp, v6.1.0 | −0.058% | CI memuat 0 |
| Baseline EMA-trend perp 100 hari | +0.28% | mengalahkan scanner pada window itu |
| Extreme: BTC > SMA100 long/cash | holdout Sharpe 0.55 | satu-satunya yang bertahan; tidak signifikan kuat |
| 7 varian spot + 1 konfirmasi | tidak ada yang lolos | biaya kendala utama |

## Keputusan per subsistem
| Subsistem | Keputusan | Alasan |
|---|---|---|
| `lib/market/*`, `http.ts` | **KEEP + extend** | Adapter teruji; tambah book, depth, freshness, rate-weight, WS |
| `lib/market/futures/*` | KEEP + extend | Tambah mark price history; Gate tetap fallback berlabel |
| `lib/indicators.ts`, `zigzag`, `smc`, `patterns`, `regime`, `analytics/*` | **KEEP** | Teruji, deterministik |
| `lib/scoring.ts` | KEEP sebagai baseline, pecah bertahap | 816 baris; semantik tidak diubah saat dipindah |
| `lib/signals/*` | KEEP + extend | Biaya memakai spread terukur |
| `lib/scan/run-scan.ts` | MODIFY | Pisahkan universe, fetch, evaluasi agar dipakai worker |
| `candidates.ts` | **REPLACE** untuk AT14 | Butuh ranking likuiditas + eligibility |
| `research/backtest/*` | **FIX lalu extend** | A-01, A-02, A-09; satu fill model dengan paper engine |
| `lib/strategies/extreme*`, `carry-live`, `novel` | KEEP sebagai pembanding | Benchmark, bukan sinyal entry |
| `components/scanner/*`, `app/*` | KEEP + extend | UI berfungsi |
| Pinned holdings | KEEP, di luar paper engine | Watchlist, tidak memengaruhi trade |
| `lib/binance.ts`, `futures.ts`, `price-validator.ts`, `announcements.ts` | Cek referensi dulu | Ditandai legacy |
| `rust-engine/`, `RUST-DECISION.md` | **TIDAK dibawa** | Keputusan NO-GO di repo |
| Screenshot/measure di `docs/ui/` | TIDAK dibawa | Aset riwayat |

## Cara membawa kode (Fase 1)
Salin dari commit `2201762` ke AT14, catat SHA asal, hijaukan 159 test + 48 e2e **sebelum** perubahan apa pun. Repo scanner tidak diubah dan tetap terdeploy sendiri.
