# Progress

Per 2026-12-28. Berjalan di komputer operator (Windows, `start.bat`); VPS ditunda.

| Fase | Status |
|---|---|
| 0 Audit + dokumen | Selesai |
| 1 Fondasi, data, universe | Kode selesai. **Exit belum:** 7 hari koleksi data butuh host |
| 2 Baseline + backtest | Selesai. **Hasil negatif**, gate G1 gagal: [research/PORTFOLIO_BACKTEST.md](research/PORTFOLIO_BACKTEST.md) |
| 3 ML | Diuji offline, **tidak dipakai** (aturan pakai ditulis sebelum hasil). Inferensi runtime tidak dibangun |
| 4 LLM | Tidak dibangun: mati di bulan 1 (batas biaya), tidak bisa di-backtest jujur, dan tidak memperbaiki baseline yang negatif |
| 5 Paper engine | Kode selesai: ledger, risk, spot + futures, breaker, recovery, kill switch, profil A/B/C. **Exit belum:** soak 14 hari |
| 6 UI | Selesai: Overview, Positions, Performance, Journal + CSV, kontrol operator |
| 7 Validasi 8–12 minggu | Belum mulai; butuh host dan strategi yang layak |

## Yang jalan
`npm run worker` + `npm start`. Data live nyata, uang simulasi. Pasang di VPS: [SECURITY_OPERATIONS.md](SECURITY_OPERATIONS.md).

## Batas yang diketahui
- K (EMA/VWAP di emas dan QQQ) ditambahkan (D-18). Sebelas strategi berjalan.
- J (sniper) dan review harian otomatis ditambahkan (D-16, D-17).
- G/H/I ditambahkan (D-14): rotasi, beli saat turun, pasangan ETH/BTC. Sembilan strategi berjalan.
- D/E/F ditambahkan (D-13): trend 20 hari, funding carry, tahan BTC sebagai pembanding.
- A/B/C kini tiga strategi (D-12). B (scalping) rugi sebesar biaya di backtest: [research/SCALPING.md](research/SCALPING.md).
- Strategi v6.1.2 (profil C) kalah setelah biaya, setara entry acak. Dalam backtest akun kena halt drawdown dalam ± 2 minggu. Bulan pertama = uji mesin, bukan uji profit.
- Universe nyata ± 31 spot + 35 perp, bukan 100: hanya itu yang lolos volume $5M, spread, dan depth.
- Tanpa notifikasi (D-09): status hanya dilihat dari UI.
- Reaksi stop ± 1 menit; harga keluar tetap memakai level stop atau gap.
- Backup hanya di mesin yang sama; salin ke luar secara manual.

## Berikutnya
1. Operator: beli VPS AppVerse 1 bulan, lalu `npm run check-host`.
2. Pasang, soak 14 hari.
3. Strategi harian: trend ensemble Donchian diuji 2026-12-25, **ditolak** ([research/DAILY_TREND.md](research/DAILY_TREND.md)). Strategi baru apa pun wajib lolos G1 dulu.
