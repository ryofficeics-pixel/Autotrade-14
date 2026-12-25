# Rencana build: scanner → paper trading

Operator menyetujui coding lintas fase tanpa berhenti (2026-12-25). Tiap tugas: test merah → kode → hijau → commit.

## Keputusan desain
- **Engine = fungsi di atas handle SQLite**; waktu dan data pasar masuk sebagai argumen. Backtest portfolio memakai engine yang sama dengan DB `:memory:`.
- **SL/TP dievaluasi dari candle 1m final**, bukan WebSocket. Live, recovery, dan backtest memakai satu fungsi bar; restart cukup melanjutkan `cursor`. Harga: reaksi sampai ±1 menit lebih lambat dari stream, tapi harga keluar tetap memakai level stop/gap, jadi hasil tidak berubah.
- Uang di ledger = integer 1e-8 USDT. Qty = string desimal.
- Tanpa dependency baru: `node:sqlite` bawaan Node 22.

## Tugas
1. `lib/execution/fill.ts` + simulator memakainya (A-01, A-02, limit harus tembus).
2. Freshness + gap di scan (A-03, A-04), `SIGNAL_VERSION` v6.1.2.
3. Interval 1m/1d, book ticker, depth, mark 1m.
4. `lib/universe` (A-05, A-06, A-08).
5. `lib/store` + `lib/portfolio/ledger`.
6. `lib/risk` (config, sizing, limit, korelasi).
7. `lib/decision` (regime, gate).
8. `lib/portfolio/engine` (order, posisi, funding, likuidasi, breaker).
9. `worker/` (scheduler, idempotensi, recovery, command).
10. API + UI paper.
11. Backtest portfolio dengan engine paper + laporan.
12. `ml/` + `lib/prediction`.
13. `lib/ai`.
