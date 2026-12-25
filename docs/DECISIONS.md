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

## OPEN — butuh jawaban operator
| ID | Pertanyaan | Rekomendasi | Alternatif | Batas |
|---|---|---|---|---|
| D-01 | Host selalu hidup? | PC/mini PC di rumah bila menyala 24/7 | VPS berbayar (region non-US) | sebelum Fase 1 |
| D-02 | Penyimpanan | SQLite (`node:sqlite`, Node ≥ 22.13/24) | Supabase Postgres | sebelum Fase 1 |
| D-03 | Training ML | Python + LightGBM offline, ekspor model, inferensi TS | service Python; model TS sederhana | Fase 3 |
| D-04 | Kode di mana | Salin scanner ke AT14 | upgrade di repo scanner | sebelum Fase 1 |
| D-05 | Cap spot vs risk 0.75% | Terima risiko nyata lebih kecil | 1 posisi spot cap 100% wallet; alokasi lain | Fase 5 |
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
