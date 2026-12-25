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

## Hasil (2026-12-25)
**Uji 2025-03-20 → 2026-12-24, setelah biaya**
| | Return | Return 2× biaya | Sharpe | Drawdown | PF | CI 95% rata-rata/tahun | Trade |
|---|---|---|---|---|---|---|---|
| **LO20 (utama)** | −0,0% | −1,3% | 0,03 | 7,7% | 1,01 | −7,4 … 8,9% | 2.365 |
| LO5-200 | −5,6% | −6,2% | −0,38 | 12,2% | 0,94 | −13,0 … 8,4% | 612 |
| LS20 | +4,4% | +1,5% | 0,29 | 8,4% | 1,05 | −9,5 … 16,8% | 4.783 |
| LS5-200 | +14,3% | +11,5% | 0,69 | 7,8% | 1,14 | −7,1 … 26,0% | 1.193 |
| BTC tahan | −45,9% | | −0,55 | 65,4% | | | |
| BTC SMA100 / kas | +8,3% | | 0,31 | 24,9% | | | |
| 20 aset rata, mingguan | −75,1% | | −0,83 | 83,7% | | | |

"Trade" = entry per model per aset; sembilan model pada satu aset sangat berkorelasi.

**Replikasi 2019-01 → 2025-03-19:** LO20 Sharpe 1,03, CAGR 7,8%, drawdown 12,5%. Makalah melaporkan 1,57 / 18% / 11% untuk 2015–2025. Arah sama, besarnya lebih kecil; periode, data, dan universe berbeda.

### Verdict: **TOLAK**
- LO20: return uji tidak positif, gagal pada 2× biaya. Bukan kandidat shadow.
- LO5-200, yang muat di akun spot 200 USDT, rugi dan drawdown > 10%.
- LS20: Sharpe di bawah BTC SMA100.
- LS5-200 memenuhi angka kandidat shadow, tetapi tidak dipakai: CI memuat nol, PF < 1,2, satu dari empat varian, dan versi 20 asetnya gagal. Aturan di atas melarang varian lain menyelamatkan yang utama.
- Yang terbukti: strategi menahan rugi saat pasar jatuh 46–75%, terutama karena eksposur rata-rata hanya 8–18%. Itu bukan profit.

### Catatan metode
- 744 pair USDT dari arsip Binance, 210 sudah delisted. Hari kosong tidak diisi.
- Implementasi kedua (Python, terpisah) memberi hasil sama untuk LO20 dan LS20 pada periode uji.
- Perp memakai harga spot dan funding tetap; ketersediaan perp per aset tidak dicek. LS5-200 karena itu lebih optimistis dari kenyataan.
- Periode uji ini sekarang **sudah terpakai**. Varian baru dari ide yang sama tidak bisa memakainya sebagai bukti.

### Ulangi
```
python3 research/strategies/fetch-daily.py all.json    # ± 3 menit
npx tsx research/strategies/trend.ts all.json
```
