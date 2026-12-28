# AUTOTRADE 14

Sistem riset dan **paper trading** kripto otomatis berbantuan AI: Binance Spot + USDⓈ-M Futures, Top-100 per market, sinyal quant deterministik; ML dan LLM direncanakan, belum ada.

**Status: aplikasi paper trading jalan. Hasil dan yang belum selesai: [docs/PROGRESS.md](docs/PROGRESS.md).**

> Tidak ada order sungguhan. Tidak ada API key exchange. Profitabilitas **belum terbukti**: backtest scanner dasar masih negatif.

## Jalankan di komputer sendiri (1 klik)
Perlu Node 22.13 atau lebih baru. Klik dua kali `start.bat` (Windows) atau `start.command` (macOS); Linux: `npm run local`.
Komputer baru, mulai dari nol: klik dua kali `fresh-start.bat` (cukup satu file ini). Git dan Node dipasang bila belum ada, akun mulai baru; riwayat lama di folder itu dipindah ke `data-old-…`.
Ambil versi terbaru dengan riwayat tetap: klik dua kali `sync.bat` di foldernya (perlu Git), lalu `start.bat`. Perubahan lokal pada kode dibuang. Riwayat trading (`data/`) dan `.env.local` tidak ada di GitHub: salin sendiri.
- Menghentikan run sebelumnya, memasang paket dan build bila ada yang berubah, menyalakan worker + UI, lalu membuka browser. Data tetap ada di `data/`.
- Token operator dibuat otomatis di `.env.local`.
- Tiga kali start dalam 15 menit menyalakan breaker `RESTART_LOOP`: entry baru diblokir sampai Resume di Settings. Ini disengaja.

## Jalankan manual
```
npm ci && npm run build
npm run check-host        # apakah mesin ini memenuhi syarat
npm run worker            # proses paper trading, biarkan hidup
npm start                 # UI di http://127.0.0.1:3000
```
Tombol kontrol butuh `OPERATOR_TOKEN` di `.env.local` (lihat `.env.example`). Pasang di VPS: [docs/SECURITY_OPERATIONS.md](docs/SECURITY_OPERATIONS.md).
Test: `npm run typecheck`, `npm test`, `npm run e2e -- --trace off` (setelah build).

## Peta dokumen

Baca berurutan:

| # | Dokumen | Isi |
|---|---|---|
| 0 | [AI_Trading_System_Handover.md](AI_Trading_System_Handover.md) | Blueprint awal (sumber asal) |
| 1 | [docs/PRD.md](docs/PRD.md) | Produk, ruang lingkup, requirement, acceptance |
| 2 | [docs/SCANNER_AUDIT.md](docs/SCANNER_AUDIT.md) | Audit Crypto Scanner 3.0: pakai atau tidak |
| 3 | [docs/GAP_ANALYSIS.md](docs/GAP_ANALYSIS.md) | Selisih scanner vs target |
| 4 | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Arsitektur, modul, alur, deployment |
| 5 | [docs/DATA_DICTIONARY.md](docs/DATA_DICTIONARY.md) | Sumber data, entitas, skema |
| 6 | [docs/TRADING_SPEC.md](docs/TRADING_SPEC.md) | Universe, sinyal, ML, LLM, keputusan, simulasi fill |
| 7 | [docs/RISK_SPECIFICATION.md](docs/RISK_SPECIFICATION.md) | Sizing, limit, breaker, akuntansi |
| 8 | [docs/BACKTEST_VALIDATION_PLAN.md](docs/BACKTEST_VALIDATION_PLAN.md) | Metodologi dan gate kelulusan |
| 9 | [docs/UI_SPEC.md](docs/UI_SPEC.md) | Layar dan aturan UI |
| 10 | [docs/TEST_PLAN.md](docs/TEST_PLAN.md) | Strategi test |
| 11 | [docs/SECURITY_OPERATIONS.md](docs/SECURITY_OPERATIONS.md) | Secret, operasi, recovery |
| 12 | [docs/APPVERSE_INTEGRATION_REVIEW.md](docs/APPVERSE_INTEGRATION_REVIEW.md) | Kajian AI gateway |
| 13 | [docs/REPOSITORY_REFERENCE_REVIEW.md](docs/REPOSITORY_REFERENCE_REVIEW.md) | Referensi eksternal dan lisensi |
| 14 | [docs/LESSONS_LEARNED.md](docs/LESSONS_LEARNED.md) | Pelajaran dari AUTOTRADE 3–12 |
| 15 | [docs/DECISIONS.md](docs/DECISIONS.md) | Keputusan terkunci dan yang menunggu operator |
| 16 | [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | Fase, tugas, exit criteria |
| 17 | [docs/PROGRESS.md](docs/PROGRESS.md) | Status terkini |

Aturan untuk AI agent: [AGENTS.md](AGENTS.md).

## Urutan otoritas bila konflik

`DECISIONS.md` (LOCKED) → `RISK_SPECIFICATION.md` → `PRD.md` → dokumen spesifik → Handover.
