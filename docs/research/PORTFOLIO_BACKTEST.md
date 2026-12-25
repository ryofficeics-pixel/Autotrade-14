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

## Pre-registration ML (ditulis 2026-12-25, sebelum training pertama)
**Pertanyaan:** bisakah model memilih sebagian sinyal v6.1.2 yang expectancy bersihnya positif?

- **Sampel:** sinyal pertama per aset × market × arah per 4 jam (sinyal 15m berurutan hampir identik).
- **Label:** target tersentuh sebelum stop, dalam 24 jam, entry di open bar berikut; stop menang bila keduanya di satu bar. Hasil R bersih memakai fee + slippage engine; funding diabaikan.
- **Fitur:** hanya data sampai waktu sinyal. Tanpa nama aset dan tanpa tanggal.
- **Model:** LightGBM, parameter tetap (tanpa tuning), kalibrasi isotonic pada 20% data latih terakhir. Pembanding: base rate dan regresi logistik.
- **Walk-forward:** latih dari awal sampai T dikurangi embargo 2 hari; uji 6 bulan; T = 2025-01, 2025-07, 2026-01, 2026-07.
- **Aturan pakai (semua wajib):** Brier < base rate di gabungan uji; sinyal dengan EV_R > 0,10 berjumlah ≥ 200 dan rata-rata R bersihnya punya batas bawah CI 95% (block bootstrap per hari) > 0.
- Gagal → `lib/prediction` tidak dibangun; gate EV tetap `NOT_EVALUATED`.

## Hasil (2026-12-25)
Mode `reset`, profil B, trade bersih 2023-07-02 → 2026-11-30. "Uji" = validation + test.

| Varian | Trade | Rata-rata R | Trade uji | R uji | CI 95% uji | PF |
|---|---|---|---|---|---|---|
| base | 3.415 | −0,134 | 1.269 | −0,179 | −0,242 … −0,115 | 0,83 |
| cost2x | 2.878 | −0,214 | 974 | −0,275 | −0,340 … −0,209 | 0,69 |
| hold72 | 2.945 | −0,114 | 1.059 | −0,179 | −0,253 … −0,107 | 0,87 |
| random (pembanding) | 5.192 | −0,167 | 1.480 | −0,147 | −0,207 … −0,084 | 0,74 |
| ema (pembanding) | 3.607 | −0,118 | 1.355 | −0,104 | −0,158 … −0,055 | 0,78 |

Mode `strict`: ketiga profil kena halt drawdown 10% dalam ± 2 minggu (A 2023-07-18, B 2023-07-17, C 2023-07-15).

Pembanding pasif, 2023-07-02 → 2026-11-30: BTC tahan +95% (drawdown 53%); 10 aset rata +41% (71%); BTC di atas SMA100 selain itu kas +119% (37%). Sejak 2025-03: −31%, −51%, +8%. Aturan SMA100 sudah dikenal dari riset scanner, jadi angka ini juga bukan holdout bersih.

### Verdict: G1 **GAGAL**
- Expectancy bersih negatif di train, validation, test, tiap tahun, kedua market, kedua arah, dan tiap aset.
- Di periode uji sinyal tidak lebih baik dari entry acak dengan jarak stop/target yang sama.
- Tanpa 3 aset terbaik dan tanpa bulan terbaik: tetap negatif.
- `hold72` tidak diadopsi: validation lebih buruk dari base.
- Breaker bekerja: kerugian akun terhenti di ± 10%.

### Verdict ML: **tidak dipakai**
15.555 sinyal; uji 7.728 sinyal, rata-rata −0,135R.
| Model | AUC | Brier (base rate 0,2050) | Lolos EV > 0,10 | R bersihnya | CI 95% |
|---|---|---|---|---|---|
| LightGBM | 0,637 | 0,1954 | 384 | −0,166 | −0,321 … −0,011 |
| Logistik | 0,669 | 0,1909 | 497 | −0,038 | −0,180 … 0,111 |

Model bisa menebak target mana yang lebih mudah tercapai (terutama dari jarak target), tapi tidak menemukan sinyal yang menutup biaya.

### Catatan metode
- Mulai efektif 2023-07-02, bukan 2023-03-31: arsip spot bolong pada 2023-03, dan regime butuh 100 hari penuh. Gap tidak diisi.
- Dua implementasi terpisah (engine TypeScript dan label Python) memberi expectancy yang sama, −0,13R.
- Run pertama menolak semua perp ETH/SOL/XRP karena filter Gate tidak terbaca. Bug diperbaiki, lalu semua varian diulang; aturan di atas tidak berubah.

### Ulangi
```
python3 research/signals/fetch-bulk.py <raw> 2022-12 2026-11
for k in spot perp; do for i in 0 1 2 3 4 5 6 7; do npx tsx research/portfolio/decisions.ts <raw> $k $i 8; done; done
npx tsx research/portfolio/run.ts <raw> base reset      # base|cost2x|hold72|random|ema, strict|reset
python3 research/portfolio/benchmarks.py <raw> 2023-07-02
pip install -r ml/requirements.txt && python3 ml/signal_filter.py <raw>
```
