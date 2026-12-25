# Riset strategi harian: trend ensemble Donchian

Kandidat pengganti v6.1.2, yang gagal G1 ([PORTFOLIO_BACKTEST.md](PORTFOLIO_BACKTEST.md)).

## Pre-registration (ditulis 2026-12-25, sebelum hasil)
**Sumber aturan:** Zarattini, Pagani, Barbon, *Catching Crypto Trends* (2025), bagian 4, 5, 7 dan lampiran long-short. Dipakai apa adanya, **tanpa tuning**. Sampel makalah berakhir 2025-03-19, jadi periode sesudahnya tidak pernah dilihat penulis.

**Aturan**
- Channel dari harga tutup harian; lookback 5, 10, 20, 30, 60, 90, 150, 250, 360 hari.
- Masuk long bila tutup = maksimum n hari. Stop awal = tengah channel, hanya boleh naik. Keluar bila tutup ≤ stop. Long-short: cermin untuk short.
- Bobot tiap model: min(25% / volatilitas tahunan 90 hari, 200%); rata-rata 9 model; dibagi jumlah aset.
- Universe tiap akhir bulan: riwayat ≥ 365 hari, median volume 30 hari ≥ $2 juta, ambil N teratas. Keluar bila median volume < $1 juta atau median gerak harian < 0,5%.
- Perubahan sinyal dieksekusi segera; penyesuaian volatilitas hanya bila selisih > 20%.

**Perbedaan dari makalah:** data Binance Spot saja, bukan gabungan exchange · eksekusi di harga buka hari berikut · modal per aset dihitung ulang harian, bukan per bulan · spot tanpa leverage (total ≤ 100%).

**Biaya:** spot 0,15% per sisi; perp 0,10% per sisi + funding 0,03%/hari untuk long, short tidak dikredit. Stress 2×.

**Varian (hanya 4)**
| ID | Isi |
|---|---|
| LO20 | **utama**: spot long-only, 20 aset, tanpa batas order minimum |
| LO5-200 | bisa dijalankan akun ini: 5 aset, modal 200 USDT, order < 5 USDT tidak dieksekusi |
| LS20 | long-short perp, 20 aset (harga spot sebagai proksi) |
| LS5-200 | long-short, 5 aset, modal 200 USDT, order minimum 5 USDT |

**Periode:** 2019-01-01 → 2025-03-19 (replikasi, bukan bukti) · **2025-03-20 → 2026-12-24 (uji)**.

**Aturan keputusan, periode uji**
- **LOLOS G1:** batas bawah CI 95% rata-rata return harian > 0 (block bootstrap 20 hari), ≥ 200 trade, PF harian > 1,2, drawdown ≤ 10%, return ≥ 0 pada 2× biaya, tetap positif tanpa aset terbaik, Sharpe di atas semua pembanding.
- **KANDIDAT SHADOW** (dicatat berdampingan, tidak menggantikan): return > 0 pada 1× dan 2× biaya, drawdown ≤ 10%, Sharpe di atas BTC tahan dan BTC SMA100.
- Selain itu: **TOLAK**. Varian selain LO20 tidak boleh menyelamatkan LO20; varian 200 USDT menentukan apakah bisa dijalankan.
- Kekuatan uji: ± 21 bulan. Sharpe sejati 1 pun kemungkinan besar tidak lolos syarat CI; gagal CI berarti belum terbukti, bukan terbukti rugi.
