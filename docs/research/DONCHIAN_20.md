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

## Hasil (2026-12-26)
| | 2019-01 → 2025-03-19 | **2025-03-20 → 2026-12-24** | 2× biaya, periode kedua |
|---|---|---|---|
| **20 hari** | +618%, Sharpe 1,14, drawdown 31%, 496 trade | **+36,2%, Sharpe 0,77, drawdown 25,4%, PF 1,24, 142 trade** | +24,0% |
| 10 hari | +255%, drawdown 47% | +39,8%, drawdown 27,5% | +17,9% |
| 55 hari | +201%, drawdown 19% | +20,8%, drawdown 13,6% | +16,0% |

- Periode kedua: hanya 34% trade menang. Dari +145 USDT, 66 USDT berasal dari tiga short yang masih terbuka di akhir; 62 USDT dari ETH.
- **Drawdown 25% melewati batas akun 10%.** Backtest ini tidak berhenti di batas itu. Dengan batas aktif, entry berhenti pertama kali setelah 95 hari di periode kedua, dan enam kali bila selalu dilanjutkan operator.
- Harga spot sebagai proksi perp, funding tetap, ketersediaan perp tidak dicek. Live memilih aset dari universe app, bukan dari semua pair.
- Periode sudah terpakai dan short diuntungkan pasar turun 2026. **Belum terbukti**; ini alasan untuk diuji di paper, bukan bukti profit.
- Implementasi kedua (Python, terpisah) memberi hasil sama untuk periode kedua: 142 trade, +144,9 USDT.

Ulangi: `npx tsx research/strategies/donchian.ts all.json`
