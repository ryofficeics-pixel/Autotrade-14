# Riset profil G, H, I

## Pre-registration (ditulis 2026-12-26, sebelum hasil)
Operator meminta sembilan strategi berbeda berjalan di paper. Ketiganya dibangun apa pun hasilnya; hasil ditulis di dashboard. Satu set parameter per strategi, nilai klasik, **tanpa tuning**.

**Universe G dan H:** 10 aset spot dengan median volume 30 hari terbesar (syarat sama dengan [DONCHIAN_20](DONCHIAN_20.md)). Sinyal di tutup harian UTC, eksekusi di harga buka berikut.

| | G · Rotasi terkuat | H · Beli saat turun | I · Pasangan ETH/BTC |
|---|---|---|---|
| Ide | relative strength | mean reversion jangka pendek | mean reversion rasio, netral pasar |
| Masuk | tiap minggu (tutup hari Minggu): 2 aset dengan return 28 hari tertinggi, hanya bila positif | tutup > SMA200 dan RSI(2) < 10; RSI terendah dulu; maks 2 | z-score 60 hari dari ln(ETH/BTC) ≥ 2: short ETH + long BTC; ≤ −2: kebalikannya |
| Keluar | tidak lagi di 2 teratas saat rotasi | tutup > SMA5, atau 10 hari | z kembali ke dalam ±0,5, atau 30 hari; lalu tunggu z masuk ±0,5 sebelum entry baru |
| Stop keras | 20% | 10% | 20% per kaki, kaki lain ikut ditutup |
| Pasar | spot | spot | futures, leverage 1 |
| Risiko | 3% per posisi | 2% per posisi | 3% per kaki |

Modal 400 USDT (200 spot, 200 futures). Biaya spot 0,15% per sisi; perp 0,10% per sisi + funding 0,03%/hari dibayar kaki long, short tidak dikredit. Stress 2×. Periode 2019-01-01 → 2025-03-19 dan 2025-03-20 → 2026-12-24; periode kedua **sudah terpakai** riset lain.

## Memilih satu dari sembilan (ditulis sebelum ada hasil paper)
Pemenang dari sembilan hampir pasti sebagian kebetulan. Calon baru dianggap layak dipertimbangkan bila **semua** terpenuhi:
1. ≥ 90 hari paper dan ≥ 30 trade tertutup (strategi yang jarang trade butuh waktu lebih lama, bukan syarat lebih ringan).
2. Untung setelah biaya, dan tetap untung tanpa trade terbaiknya.
3. Mengalahkan F (tahan BTC) dan kas.
4. Drawdown < 10%, tidak pernah kena breaker drawdown.
5. Hasil paper sejalan dengan backtest-nya. B dan C rugi di backtest, jadi untung di paper saja tidak cukup.
6. Setelah dipilih, **30 hari lagi** berjalan tanpa perubahan dan tetap untung. Data sebelum pemilihan tidak dihitung.

## Hasil (2026-12-26)
Implementasi kedua (Python, terpisah) memberi angka yang sama untuk ketiganya di periode kedua.

| | 2019-01 → 2025-03-19 | **2025-03-20 → 2026-12-24** | 2× biaya, periode kedua |
|---|---|---|---|
| G · Rotasi | +353%, drawdown 36%, 280 trade | **+4,9%**, Sharpe 0,24, drawdown 30,8%, PF 1,08, 66 trade | +1,9% |
| H · Beli saat turun | −55%, 471 trade | **−21,3%**, PF 0,74, 117 trade | −25,8% |
| I · Pasangan ETH/BTC | −16%, 66 trade | **−7,5%**, PF 0,57, 18 trade | −8,7% |

- G: laba 2019–2025 sebagian besar dari gelembung 2020–2021 (satu trade DOGE = 489 dari 1.414 USDT). Di periode kedua satu trade ZEC (48 USDT) lebih besar dari seluruh laba. Drawdown jauh di atas batas akun 10%.
- H menang lebih dari separuh trade tetapi rugi total: ruginya lebih besar dari untungnya. Rugi di kedua periode.
- I rugi di kedua periode, juga sebelum stress biaya.
- **H dan I tidak layak dipilih**; dibangun sebagai pembanding karena operator meminta sembilan strategi. Aturannya tidak diganti setelah hasil terlihat.
- Drawdown backtest tidak dibatasi breaker; akun paper berhenti entry di 10%.
- I memakai kontrak Gate di paper: order minimum BTC di Binance terlalu besar untuk kaki ± 59 USDT. Biaya taker Gate 0,075% (backtest 0,05% + slippage), dan pembulatan kontrak membuat kaki bisa berbeda sampai 12%.

Ulangi: `npx tsx research/strategies/three-more.ts all.json`
