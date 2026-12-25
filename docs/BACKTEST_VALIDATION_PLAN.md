# Backtest & Validation Plan

## 1. Prasyarat
Perbaiki A-01 dan A-02 (`SCANNER_AUDIT.md`), lalu hitung ulang baseline. Angka lama tidak dipakai sebagai acuan.

## 2. Data
- Spot: ≥ 3 tahun 15m/1h/4h. Futures: ≥ 3 tahun + funding dan mark historis dari Binance (host harus bisa menjangkau).
- OI historis terbatas → fitur OI hanya diuji sepanjang data ada; kumpulkan sendiri mulai Fase 1.
- Universe point-in-time: sertakan simbol delisted dari arsip publik bila tersedia; bila tidak, **ungkap** survivorship bias di setiap laporan.
- Manifest dataset + SHA-256 per seri. Gap dicatat, tidak diisi.

## 3. Pembagian waktu
```
|---- train ----|embargo|- validation -|embargo|-- test --| HOLDOUT FINAL |
                     walk-forward berulang                   ≥ 6 bulan, dibuka sekali
```
- Tanpa random split. Purge label yang tumpang tindih; embargo ≥ horizon.
- Holdout final dikunci tanggalnya sebelum training pertama; dibuka sekali. Setelah dibuka, butuh data baru.
- Data yang sudah dilihat riset scanner (2019–2026-11) **bukan** holdout bersih; holdout bersih = data setelah 2026-12-25 (paper berjalan).

## 4. Disiplin eksperimen
- Pre-register: hipotesis, parameter, aturan adopsi — ditulis sebelum hasil.
- Catat setiap percobaan (registry) termasuk yang gagal; koreksi multiple testing (deflated Sharpe).
- Seed tetap; hasil bisa diulang dari manifest + commit.

## 5. Varian dan pembanding
| Varian | |
|---|---|
| V1 | Quant saja |
| V2 | Quant + ML |
| V3 | Quant + ML + LLM |

Pembanding: cash, BTC buy-and-hold, equal-weight, EMA-trend, BTC SMA100 long/cash, entry acak dengan exit sama.

LLM **tidak** bisa di-backtest historis secara jujur (pengetahuan model mencakup masa lalu). V3 dinilai **hanya forward** (paper shadow berpasangan dengan V2 pada kandidat identik).

## 6. Metrik wajib
Net P&L, expectancy (% dan R) + bootstrap 95% CI, profit factor, win rate + rata-rata menang/kalah, max drawdown + durasi, Sharpe/Sortino (harian, √365), exposure, turnover, MAE/MFE, Brier + reliability, rincian per simbol/market/regime/horizon/arah/profil, biaya API per kandidat dan per trade.

## 7. Stress
2× biaya · delay 2 bar · tanpa fill partial vs dengan · urutan intrabar dibalik · buang 3 simbol terbaik · buang bulan terbaik.

## 8. Gate
**G1 — backtest → boleh shadow/paper sebagai kandidat**
- expectancy net > 0 di validation **dan** test; batas bawah CI 95% > 0 pada gabungan out-of-sample
- ≥ 200 trade out-of-sample
- profit factor > 1.2
- max drawdown ≤ 10% (profil B)
- tetap ≥ 0 pada 2× biaya
- tidak bergantung pada satu simbol/bulan
- mengalahkan pembanding terbaik setelah biaya

**G2 — paper → boleh didiskusikan untuk live (proyek terpisah)**
- ≥ 8–12 minggu dan ≥ 100 trade, tanpa perubahan parameter
- expectancy > 0, PF > 1.2, drawdown dalam batas
- fill paper konsisten dengan asumsi backtest (selisih dilaporkan)
- review keamanan terpisah

Lolos kalender saja bukan alasan. Gagal G1 → sistem tetap jalan sebagai **shadow** (catat keputusan, label NOT VALIDATED).

## 9. Kapan ML/LLM dipertahankan
- ML: V2 > V1 pada expectancy atau drawdown out-of-sample, dan kalibrasi lebih baik dari base rate.
- LLM: V3 > V2 forward, ≥ 100 kandidat berpasangan, setelah biaya API. Selain itu dimatikan.

## 10. Laporan
`research/artifacts/<tanggal>_<versi>_<market>_<hash>.{json,md}`: commit, periode, parameter, seed, hash data, hasil, keterbatasan, verdict.
