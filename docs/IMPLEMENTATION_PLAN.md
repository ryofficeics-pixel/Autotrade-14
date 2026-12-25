# Implementation Plan

Tiap fase: rencana tugas rinci ditulis saat fase dimulai (`docs/superpowers/plans/`), TDD, PR kecil, laporan, persetujuan operator.

## Fase 0 — Audit dan dokumen ✅ menunggu review
Exit: operator menyetujui mulai Fase 1. D-01, D-02, D-04, D-05 sudah diputuskan.

## Fase 1 — Fondasi, data, universe
1. Cek VPS memenuhi syarat D-01 dan menjangkau Binance.
2. Impor scanner `2201762`; baseline hijau; CI.
3. `lib/store`: skema + migrasi.
4. Freshness + gap check (A-03, A-04).
5. Book ticker, depth, rate-weight.
6. Universe: eligibility, ranking, snapshot (A-05, A-06, A-08).
7. Kolektor harian + backfill; mulai simpan OI.
Exit: 7 hari koleksi tanpa gap tak terjelaskan; Top-100 dua market tersimpan tiap hari.

## Fase 2 — Baseline quant + backtest
1. Test + perbaikan A-01, A-02.
2. `lib/execution` fill model bersama (A-07, A-09).
3. Feature store berversi; regime.
4. Decision gates + alasan NO TRADE.
5. Backtest point-in-time; pembanding; laporan.
Exit: laporan baseline reproducible (hasil negatif pun sah).
**Titik keputusan:** bila semua varian jelas negatif, diskusikan horizon/setup sebelum ML.

## Fase 3 — ML
1. Dataset + label (triple barrier), purge/embargo, test leakage.
2. Kunci tanggal holdout.
3. Training, kalibrasi, walk-forward, registry.
4. Inferensi TS + test paritas.
Exit: ablation V1 vs V2 + keputusan pakai/tidak.

## Fase 4 — AI gateway
1. Uji penerimaan provider.
2. Adapter, skema, budget, cache, log.
3. Shadow V3 berpasangan.
Exit: mati/hidupnya LLM tidak memengaruhi keamanan; pengumpulan bukti V3 berjalan.

## Fase 5 — Paper engine
1. Ledger + invariant.
2. Risk engine + breaker.
3. Spot lalu futures (margin, funding, likuidasi).
4. Worker, scheduler, idempotensi, stream.
5. Recovery + kill switch.
6. Profil A/B/C; autentikasi.
Exit: test recovery/invariant hijau; soak 14 hari tanpa pelanggaran.

## Fase 6 — Dashboard + performance lab
Positions, Journal, Performance, Settings, Overview; audit mobile + anti-slop.
Exit: e2e hijau; setiap trade bisa ditelusuri dari UI.

## Fase 7 — Validasi berkelanjutan
≥ 8–12 minggu, parameter beku. Laporan mingguan. Tidak ada promosi otomatis ke live.

## Urutan ketergantungan
```
0 → 1 → 2 → 3 → 4
          └──→ 5 → 6 → 7
```
Fase 5 boleh mulai setelah Fase 2 (baseline shadow), agar data forward terkumpul sambil ML dikerjakan.

## Estimasi
Tidak diberikan: tergantung jam kerja operator. Yang pasti: Fase 7 minimal 8 minggu kalender.
