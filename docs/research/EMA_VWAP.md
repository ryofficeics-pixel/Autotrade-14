# Riset profil K · EMA/VWAP (dua aturan dari media sosial)

## Pre-registration (ditulis 2026-12-28, sebelum hasil)
Operator mengirim dua postingan dan meminta satu strategi. Tidak ada strategi lama yang memakai aturan ini: skor scanner (C) memuat EMA20/50 dan VWAP di 1h/4h hanya sebagai sebagian kecil bukti. Dibangun apa pun hasilnya. Satu set parameter dari postingan, **tanpa tuning**.

| | Emas (`XAU_USDT` di Gate) | Nasdaq (`NAS100_USDT` di Gate, pengganti MNQ) |
|---|---|---|
| Postingan | "xauusd tf 5 menit, EMA 21/50/200. Buy: 21 di atas 50 dan 200. Sell: di bawah. Hanya sesi Asia dan Eropa, maksimal jam 17.00" | "9 EMA + VWAP, MNQ or MES. 15 minutes.. done" |
| Candle | 5 menit | 15 menit |
| Long | EMA21 > EMA50 dan EMA21 > EMA200 | tutup > EMA9 dan tutup > VWAP sesi |
| Short | EMA21 < keduanya | tutup di bawah keduanya |
| Keluar | syarat arah tidak lagi terpenuhi, atau 17.00 WIB | tutup kembali melewati EMA9, atau 16.00 New York |
| Jam | Senin–Jumat 07.00–17.00 WIB | Senin–Jumat 09.30–16.00 New York; VWAP mulai 09.30 |

Yang tidak disebut postingan dan saya tentukan: cara keluar, jam mulai 07.00, zona waktu WIB, "15 minutes" = timeframe, stop darurat 1%. Setelah kena stop: tunggu arah berubah. Masuk di harga buka candle berikut.

**Martingale tidak dibangun.** Menambah posisi saat rugi tanpa stop melanggar batas risiko (risiko per trade harus diketahui di awal). Target 2 poin juga tidak dipakai: itu ± 0,05% dari harga, biaya pulang-pergi di Gate 0,25%. Keduanya dihitung di backtest sebagai informasi.

Ukuran: ± 140 USDT per posisi, risiko ± 0,45% akun, maks 1 posisi per aset, leverage 2.

Data: perp Binance `XAUUSDT` 5m (2025-12 → 2026-11), `PAXGUSDT` spot 5m (2021 → 2026-11, emas ter-tokenisasi, lebih panjang tapi tipis), `QQQUSDT` 15m (2026-04 → 2026-11, ETF Nasdaq). Biaya pulang-pergi: 0,25% (app) · 0,15% · 0,02% (broker emas/futures murah).
