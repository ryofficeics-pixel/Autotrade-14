# Riset profil D: Donchian 20 hari, long/short

## Pre-registration (ditulis 2026-12-26, sebelum hasil)
Versi sederhana dari LS5-200 ([DAILY_TREND.md](DAILY_TREND.md)) yang bisa dijalankan engine: satu lookback, tanpa penyesuaian ukuran harian.

- **Lookback 20 hari**, dipilih karena klasik dan ada di tengah daftar riset sebelumnya, bukan karena hasil. 10 dan 55 hanya untuk melihat kepekaan; hasilnya tidak boleh dipilih.
- Masuk futures long bila tutup harian = tertinggi 20 hari, short bila terendah 20 hari. Eksekusi di harga buka hari berikut.
- Stop keras (intraday) = tengah channel saat masuk; jarak 0,5–20%, di luar itu dilewati.
- Keluar juga bila tutup melewati tengah channel terketat sejak masuk (trailing). Tidak pernah dilebarkan.
- Entry hanya untuk 5 aset dengan median volume 30 hari terbesar (riwayat ≥ 365 hari, median ≥ $2 juta, median gerak harian ≥ 0,5%, tanpa wrapped), dihitung dari data sampai hari itu.
- Risiko 1% ekuitas per trade, maks 5 posisi, leverage 2, modal 400 USDT (200 di futures).
- Biaya: 0,10% per sisi, funding 0,03%/hari dibayar long, short tidak dikredit. Stress 2×. Stop lebih dulu; gap keluar di harga buka.
- Periode: 2019-01-01 → 2025-03-19 dan **2025-03-20 → 2026-12-24**. Periode kedua **sudah terpakai** oleh riset sebelumnya, jadi ini bukan bukti baru.
- Dibangun sebagai PAPER apa pun hasilnya (permintaan operator); hasilnya ditulis di dashboard.
