# Gap Analysis — scanner → AUTOTRADE 14

Sumber bukti: `SCANNER_AUDIT.md`.

| Area | Sekarang | Target | Gap | Kerja | Fase |
|---|---|---|---|---|---|
| Data REST | Spot + USD-M + Gate, retry, telemetry | + book ticker, depth, rate-weight | Sedang | Extend | 1 |
| Data WS | Tidak ada | Harga/mark posisi terbuka | Besar | Baru | 5 |
| Validasi | Harga, format candle, duplikat | + freshness, gap, abnormal volume | Sedang | A-03, A-04 | 1 |
| Universe | Momentum + volume, 20–100 | Top-100 likuiditas + eligibility | Sedang | Ganti ranking | 1 |
| Riwayat universe | Tidak ada | Snapshot harian | Besar | Baru | 1 |
| Penyimpanan | Tidak ada | Database lokal | Besar | Baru (D-02) | 1 |
| Fitur | Indikator, struktur, funding, OI | + mark/basis historis, spread, feature store berversi | Sedang | Extend | 2 |
| Regime | Breadth + BTC SMA100 | Bull/bear/range/high-vol/abnormal terukur | Kecil | Extend | 2 |
| Baseline | Skor evidence v6.1.1 | + EV bersih, alasan NO TRADE tersimpan | Sedang | Extend | 2 |
| Backtest | 10 simbol, 2 bug | Fill realistis, universe point-in-time | Sedang | Fix + extend | 2 |
| ML | Tidak ada | Classifier, regressor, kalibrasi | Besar | Baru | 3 |
| LLM | Tidak ada | Gateway adapter selektif | Besar | Baru | 4 |
| Risk engine | Hanya di simulator riset | Deterministik penuh + breaker | Besar | Baru | 5 |
| Paper engine | Tidak ada | Spot + Futures | Besar | Baru | 5 |
| Ledger/audit | Tidak ada | Double-entry append-only | Besar | Baru | 5 |
| Runtime | Serverless stateless | Proses selalu hidup | Besar | Worker (D-01) | 5 |
| UI | Scanner, Research, Holdings | + Positions, Journal, Performance, Settings | Sedang | Extend | 6 |
| Auth | Tidak ada (read-only publik) | Wajib bila ada kontrol/settings | Sedang | Baru | 5 |

## Konflik aturan yang harus disadari
Scanner melarang DB, worker, WebSocket (`CLAUDE.md` scanner). AT14 **membutuhkannya** untuk paper trading berkelanjutan. Aturan itu tetap berlaku di repo scanner; AT14 menggantinya lewat `DECISIONS.md` (D-01, D-02).

## Kesimpulan
- Data, indikator, sinyal, UI: ~siap dipakai.
- Separuh produk (ledger, risk, paper engine, runtime, ML, LLM) harus dibangun baru.
- Risiko terbesar bukan rekayasa, melainkan **edge yang belum ada**.
