# Pelajaran dari proyek sebelumnya

Diambil dari dokumen repo masing-masing (tidak diverifikasi ulang).

| Sumber | Kejadian | Aturan AT14 |
|---|---|---|
| Autotrade-3.0 `TRADE_REPORT_JULY_2026_REAL.md` | Laporan +49.48 USDT ternyata dari harga sintetis; data asli −5.39% | Laporan wajib hash data dan sumber; data sintetis hanya fixture test |
| Autotrade-3.0 | Backtest menimpa `risk_state.json` live | State riset dan paper terpisah total |
| Autotrade-3.0 | Strategi yang jalan berbeda dari yang diuji (path salah) | Catat versi + hash config pada tiap keputusan |
| Autotrade-3.0 | LLM kena 429 sebulan penuh, filter tidak pernah aktif | Kesehatan LLM terlihat; ablation berdasarkan panggilan nyata |
| autotrade-7.0 audit 2026-09-23 | 426 trade, −24.58 USDT, PF 0.51; fee ≈ menggandakan rugi | Gate EV setelah biaya; halt berbasis bukti; hindari frekuensi tinggi |
| autotrade-7.0 insiden 2026-09-15 | Posisi tak terkelola ~1j47m; "profit" recovery menyesatkan | Recovery otomatis; trade recovery dipisah dari statistik |
| crypto-scanner-3.0 | Funding di-hardcode 8 jam, biaya kurang hitung ≥ 2× | Baca interval dari exchange; tidak diketahui = MISSING |
| crypto-scanner-3.0 | Universe tercemar pair mati dan saham ter-tokenisasi | Eligibility eksplisit + alasan |
| crypto-scanner-3.0 | Eksperimen Rust: NO-GO | Optimasi setelah diukur |

## Dipakai sebagai referensi desain
- **Autotrade-12** `docs/` — risk policy, system invariants, paper broker, strategy governance.
- **Autotrade-11** `src/autotrade/{risk,paper,backtest}` — rule order risk, ledger rekonsiliasi, locked holdout, experiment registry (Python; disalin konsepnya, bukan kodenya).
- **autotrade-6.0** — runtime gate berumur 15 dtk: supervisor mati → entry otomatis terblok.
- **Autotrade-8.0** — default CASH, promosi manual, challenger offline.
- **Autotrade-10** — checklist go-live hanya laporan.
