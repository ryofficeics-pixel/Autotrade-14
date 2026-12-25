# Decisions

## LOCKED (dari handover + operator)
| ID | Keputusan |
|---|---|
| L-01 | Paper trading saja |
| L-02 | Binance dulu; Spot + USDⓈ-M |
| L-03 | Top-100 eligible per market |
| L-04 | Hybrid quant + ML + LLM selektif |
| L-05 | Modular monolith, gratis-dulu |
| L-06 | Upgrade scanner yang ada bila layak; audit: layak |
| L-07 | AUTOTRADE-14 proyek aktif; repo lain referensi |
| L-08 | Dokumentasi dulu, kode setelah disetujui |
| L-09 | LLM tidak bisa order, ubah limit, atau lewati NO TRADE |
| D-01 | Host: VPS dibeli lewat AppVerse (operator, 2026-12-25). Lihat catatan di bawah |
| D-02 | SQLite (operator, 2026-12-25) |
| D-04 | Scanner disalin ke AT14 (operator, 2026-12-25) |

### Catatan D-01: VPS di AppVerse
Dicek 2026-12-25: VPS di `appverse.id/marketplace` berupa listing penjual pihak ketiga (akun DigitalOcean/Alibaba/Tencent, garansi "replace akun"), semua tercatat habis; satu listing sudah lewat masa berlaku. `appverse.id/vps` tidak bisa dibuka (403), jadi produk VPS resmi **belum diketahui**.

Risiko akun resale: bisa disuspend kapan saja (ledger hilang), pemilik akun asli bisa mengakses mesin (API key AI bocor).

Syarat sebelum dipakai: akses root · region non-US (Singapore/Tokyo) · Binance Spot dan `fapi` terjangkau · ≥ 2 vCPU, 4 GB RAM, 40 GB (usulan) · password/SSH key diganti · backup SQLite **ke luar VPS** harian. Bila memakai akun resale, anggap mesin tidak tepercaya dan buat API key AI berbudget kecil.

## OPEN — butuh jawaban operator
| ID | Pertanyaan | Rekomendasi | Alternatif | Batas |
|---|---|---|---|---|
| D-03 | Training ML | Python + LightGBM offline, ekspor model, inferensi TS | service Python; model TS sederhana | Fase 3 |
| D-06 | Akses dari ponsel | jaringan privat (mis. Tailscale) | LAN saja; login publik | Fase 5 |
| D-07 | Sumber berita untuk LLM | tidak ada dulu (announcement Binance saja) | feed gratis | Fase 4 |
| D-08 | Pemicu SL futures | mark price | last price | Fase 5 |
| D-09 | Notifikasi | Telegram | tidak ada | Fase 6 |
| D-10 | Setujui angka di RISK_SPECIFICATION | pakai sebagai PROVISIONAL | ubah | sebelum Fase 5 |

## Penyimpangan dari handover
| Hal | Perubahan | Alasan |
|---|---|---|
| Ponytail | DietrichGebert, bukan steipete | 404 |
| Bobot ranking 40/30/15/10/5 | tidak dipakai | tidak tervalidasi |
| LLM | veto/catatan saja | tidak bisa di-backtest jujur |
| Gate tambahan G1 (CI > 0, ≥ 200 trade, 2× biaya) | diperketat | riwayat hasil negatif |
| Aturan scanner "tanpa DB/worker/WS" | tidak berlaku di AT14 | paper trading membutuhkannya |
