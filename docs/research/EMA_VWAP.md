# Riset profil K · EMA/VWAP (dua aturan dari media sosial)

## Pre-registration (ditulis 2026-12-28, sebelum hasil)
Operator mengirim dua postingan dan meminta satu strategi. Tidak ada strategi lama yang memakai aturan ini: skor scanner (C) memuat EMA20/50 dan VWAP di 1h/4h hanya sebagai sebagian kecil bukti. Dibangun apa pun hasilnya. Satu set parameter dari postingan, **tanpa tuning**.

| | Emas (`XAU_USDT` di Gate) | Nasdaq (`QQQ_USDT` di Gate, pengganti MNQ) |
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

## Penyimpangan dari pre-registration
Kontrak Nasdaq diganti dari `NAS100_USDT` ke `QQQ_USDT` setelah backtest berjalan: volume NAS100 di Gate hanya ± $0,5 juta/hari (QQQ ± $19 juta), sehingga VWAP-nya tidak bermakna. Backtest sejak awal memakai QQQ. Aturan dan parameter tidak diubah.

## Hasil (2026-12-28): **kedua aturan RUGI setelah biaya**
Basis poin (0,01%) per trade sebelum biaya; ± 140 USDT per trade, mulai 400 USDT, tanpa rem kerugian.

| Data | Trade | Kotor per trade | Menang (biaya 0,25%) | Akhir, biaya 0,25% | Akhir, biaya 0,15% | Akhir, biaya 0,02% |
|---|---|---|---|---|---|---|
| Emas, perp XAU, Des 2025 – Nov 2026 | 619 | +2,5 ± 5,0 | 21% | **205** | 292 | 404 |
| Emas, PAXG spot, 2021 – Nov 2026 | 4.451 | −3,1 ± 1,0 | 12% | habis | habis | 85 |
| Nasdaq, perp QQQ, Apr – Nov 2026 | 768 | −0,9 ± 3,3 | 15% | **121** | 229 | 368 |

- Gerakan kotor terbaik 2,5 bps dan tidak bisa dibedakan dari nol; biaya di app 25 bps.
- PAXG tipis dan sering tidak bergerak di 5 menit, jadi hasilnya lebih buruk dari emas sungguhan. Dipakai hanya karena sejarahnya panjang.

**Versi martingale dari postingan** (1 oz = 0,01 lot, jarak 3, target 2, tanpa stop, emas Des 2025 – Nov 2026, sebelum biaya; harga 3.434 – 5.625): 41.543 kali profit 2 USD, tetapi kerugian terbuka terdalam −293.963 USD dengan sampai 450 posisi. Akun 1.000 USD dimulai tiap minggu: **49 dari 50 habis, median 1,8 hari**. Candle: gerakan melawan dianggap terjadi dulu, dan hanya harga tutup yang bisa mengambil profit; ini konservatif untuk target 2 poin.

Kesetaraan kode live dan riset: 4.538 candle, 0 beda. Hari libur bursa AS dihitung sebagai hari biasa.

Ulangi: `python3 research/strategies/ema-vwap.py <cacheDir>` (butuh numpy, ± 15 detik).
