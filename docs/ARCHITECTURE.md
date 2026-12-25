# Architecture

Status: USULAN. Butir bertanda D-xx menunggu keputusan (`DECISIONS.md`).

## 1. Prinsip
- Modular monolith, satu repo, satu bahasa runtime (TypeScript).
- Core (sinyal, risk, fill, ledger) = fungsi murni: waktu, data, config masuk sebagai argumen. Tanpa I/O.
- Satu jalur kode untuk backtest, shadow, dan paper.
- Tanpa Kafka, Redis, Kubernetes, microservice, database kedua.

## 2. Proses (D-01, D-02)
```
Host selalu hidup (PC/mini PC/VPS)
├─ worker  : ingest, scheduler, keputusan, risk, paper engine  (SATU penulis DB)
├─ web     : next start — UI + API baca; perintah operator masuk tabel commands
└─ data/at14.db (SQLite, WAL)  + backup harian
Akses ponsel: jaringan privat (D-06)
```
Vercel tidak cocok sebagai host utama: tidak selalu hidup dan tidak bisa membaca DB lokal. Scanner lama tetap di Vercel, terpisah.

Trainer ML: skrip Python offline (D-03), membaca ekspor dataset, menghasilkan artefak model; **tidak** jalan di runtime.

## 3. Alur
```
Binance REST/WS ─► adapter ─► normalize/validate ─► store
                                                     │
        universe(harian) ◄───────────────────────────┤
                                                     ▼
 candle final ─► features ─► regime ─► baseline ─► ML ─► (LLM shortlist)
                                                     ▼
                                       decision (EV, R:R, eligibility)
                                                     ▼
                              risk engine  (per profil A/B/C)
                                                     ▼
                              paper engine (spot | futures) ─► ledger ─► UI
```

## 4. Modul
| Path (target) | Isi | Asal |
|---|---|---|
| `lib/market/` | Adapter, validasi, http, stream | scanner + baru |
| `lib/universe/` | Eligibility, ranking, snapshot | baru |
| `lib/indicators.ts`, `lib/analytics/` | Fitur, regime | scanner |
| `lib/scoring.ts`, `lib/signals/` | Baseline, biaya | scanner |
| `lib/prediction/` | Feature vector, inferensi, kalibrasi | baru |
| `lib/ai/` | Adapter provider, skema, budget, cache | baru |
| `lib/decision/` | EV, gate, alasan | baru |
| `lib/risk/` | Sizing, limit, breaker | baru |
| `lib/execution/` | Fill model, spot, futures | baru (dari simulator) |
| `lib/portfolio/` | Ledger, posisi, profil | baru |
| `lib/store/` | Skema, migrasi, query | baru |
| `worker/` | Loop, scheduler, recovery | baru |
| `research/`, `ml/` | Backtest, training | scanner + baru |
| `app/`, `components/` | UI + API | scanner + baru |

Aturan dependensi: core tidak mengimpor adapter, DB, atau UI. UI tidak menghitung ulang skor atau P&L.

## 5. Siklus worker
| Pemicu | Kerja |
|---|---|
| 00:05 UTC | Universe, filter exchange, snapshot, rekonsiliasi, backup |
| Candle 15m tutup (+ jeda 5 dtk) | Fetch, validasi, fitur, keputusan, order |
| Stream harga/mark | SL/TP, likuidasi, unrealized P&L |
| Waktu funding | Debit/kredit posisi futures |
| Tiap 1 menit | Heartbeat, health, breaker |

Semua pekerjaan berkunci idempoten: `(profile, instrument, signalVersion, candleCloseTime)`.

## 6. State
**Order:** `NEW → ACCEPTED → PARTIAL → FILLED | CANCELLED | EXPIRED | REJECTED`.
**Posisi:** `OPENING → OPEN → CLOSING → CLOSED | LIQUIDATED`.
**Sistem:** `STARTING → RECOVERING → ACTIVE ⇄ PAUSED → HALTED`. Entry hanya di ACTIVE.

## 7. Recovery
1. Muat ledger; verifikasi saldo = jumlah entri.
2. Untuk posisi terbuka, unduh candle 1m selama downtime; evaluasi SL/TP/likuidasi/funding berurutan dengan fill model konservatif; tandai `recovered`.
3. Data tidak bisa dipulihkan → posisi `NEEDS_REVIEW`, entry diblok.
4. Order entry tertunda yang kedaluwarsa dibatalkan.
Trade hasil recovery dipisah dari statistik strategi.

## 8. Kegagalan
| Kejadian | Perilaku |
|---|---|
| Sumber wajib gagal / basi | Tidak ada entry baru |
| WS putus | Reconnect + backoff; polling REST; isi gap |
| 429/418 | Patuhi Retry-After; 418 → berhenti memanggil |
| 451 | Tidak retry; status HALTED untuk market itu |
| ML artefak hilang/versi salah | Baseline saja bila profil mengizinkan, selain itu NO TRADE |
| LLM gagal | Lanjut tanpa LLM, dicatat |
| Tulis DB gagal / invariant ledger | HALTED |
| Jam meleset > 1 dtk dari server exchange | PAUSED |
