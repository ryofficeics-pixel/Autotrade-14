# Backtest portfolio dengan engine paper

## Pre-registration (ditulis 2026-12-25, sebelum run pertama)
**Pertanyaan:** apakah sinyal v6.1.2 + gate + risk engine menghasilkan expectancy bersih positif pada akun 400 USDT?

**H0:** expectancy bersih (R) ≤ 0. **Aturan lulus:** gate G1 di `docs/BACKTEST_VALIDATION_PLAN.md` §8, dinilai pada profil B.

**Data:** arsip publik Binance, 15m, spot + USDT perp + funding, 2022-12 → 2026-11, 10 aset besar. Dihitung ulang dari arsip dengan checksum.

**Prosedur, tetap:**
- Keputusan tiap 15m, sama seperti worker. Entry di open bar berikutnya. Fungsi gate, risk, fill, ledger, dan breaker = fungsi worker.
- Split waktu 60/20/20 (train/validation/test). Tidak ada parameter yang di-fit; split hanya memeriksa stabilitas.
- Dua mode: `strict` (halt drawdown berlaku selamanya = apa yang benar-benar dialami operator) dan `reset` (halt drawdown dibuka hari UTC berikutnya, supaya sampel cukup untuk mengukur expectancy).
- Varian: `base` · `cost2x` (fee dan slippage 2×) · `hold72` (max hold 72 jam; hipotesis: 24 jam memotong pemenang) · `random` (jumlah, jarak stop/target, arah, dan market sinyal dipertahankan; aset dan waktu diacak, seed 14).
- `hold72` hanya diadopsi bila expectancy validation **dan** test > base dan CI selisih gabungan tidak melewati 0.

**Keterbatasan yang diketahui di depan:**
- Bukan holdout bersih: aset dan periode ini sudah dilihat riset scanner.
- Survivorship: 10 aset yang bertahan dan besar hari ini. Universe live ± 60 instrumen, termasuk aset lebih kecil.
- Filter kuantitas memakai aturan hari ini (Binance spot, Gate perp).
- Tidak ada order book historis: slippage tetap 0,05%, tanpa cek kedalaman. Mark = harga last. OI dan cross-check harga tidak tersedia, dianggap lolos.
- Bar 15m, bukan 1m: jika stop dan target tersentuh di bar yang sama, stop dihitung duluan.
- Breadth regime dari 20 seri, bukan seluruh universe.
