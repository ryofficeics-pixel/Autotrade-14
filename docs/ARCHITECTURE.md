# Architecture

Status: sesuai kode per 2026-12-25; butir bertanda *belum ada* masih rencana. Keputusan: `DECISIONS.md`.

## 1. Prinsip
- Modular monolith, satu repo, satu bahasa runtime (TypeScript).
- Sinyal, risk, fill = fungsi murni. Engine dan ledger = fungsi di atas handle SQLite. Waktu, harga, dan config selalu masuk sebagai argumen; tidak ada panggilan jaringan di core.
- Satu jalur kode untuk backtest, shadow, dan paper.
- Tanpa Kafka, Redis, Kubernetes, microservice, database kedua.

## 2. Proses (D-01, D-02)
```
VPS non-US (D-01)
├─ worker  : scan, keputusan, risk, paper engine  (SATU penulis DB, selain antrean commands)
├─ web     : next start — UI + API baca; perintah operator masuk tabel commands
└─ data/at14-abc.db (SQLite, WAL)  + backup harian
Akses ponsel: jaringan privat (D-06)
```
Vercel tidak cocok sebagai host utama: tidak selalu hidup dan tidak bisa membaca DB lokal. Scanner lama tetap di Vercel, terpisah.

Trainer ML: skrip Python offline (D-03), membaca ekspor dataset, menghasilkan artefak model; **tidak** jalan di runtime.

## 3. Alur
```
Binance/Gate REST ─► adapter ─► normalize/validate ─► store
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
| `lib/market/` | Adapter, validasi, freshness, book, bar 1m | scanner + baru |
| `lib/universe/` | Eligibility, ranking, snapshot | baru |
| `lib/indicators.ts`, `lib/analytics/` | Fitur, regime | scanner |
| `lib/scoring.ts`, `lib/signals/` | Baseline, biaya | scanner |
| `lib/prediction/`, `lib/ai/`, `ml/` | *belum ada*, lihat `PROGRESS.md` | — |
| `lib/paper/` | Snapshot untuk UI, validasi command, token | baru |
| `lib/decision/` | EV, gate, alasan | baru |
| `lib/risk/` | Sizing, limit, breaker | baru |
| `lib/execution/` | Fill model, spot, futures | baru (dari simulator) |
| `lib/portfolio/` | Ledger, posisi, profil | baru |
| `lib/store/` | Skema, migrasi, query | baru |
| `worker/` | Loop, scheduler, recovery | baru |
| `research/` | Backtest sinyal dan portfolio | scanner + baru |
| `app/`, `components/` | UI + API | scanner + baru |

Aturan dependensi: sinyal/risk/fill tidak mengimpor adapter jaringan, DB, atau UI. UI tidak menghitung ulang skor atau P&L.

## 5. Siklus worker
Satu loop berurutan (`worker/index.ts`); tidak ada pekerjaan paralel yang menyentuh posisi.

| Pemicu | Kerja |
|---|---|
| Tiap detik | Jalankan command operator |
| Tiap menit + 3 dtk | Cek jam exchange; bar 1m final → limit fill, funding, SL/TP/likuidasi/time stop; equity; breaker; audit ledger; heartbeat |
| Siklus menit pertama tiap hari UTC | Universe baru, backup DB (simpan 14) |
| Candle 15m tutup + 3 dtk | Scan universe, gate sinyal, risk per profil, book baru, fill |

Idempotensi dijaga DB: `scans.candle_close`, `signals (key, candle_close, signal_version)`, `decisions (signal_id, profile)` unik.

## 6. State
**Order:** `WORKING → FILLED | CANCELLED | EXPIRED` (fill parsial tetap `WORKING`).
**Trade (satu baris `positions`):** `PENDING → OPEN → CLOSED | LIQUIDATED`, `PENDING → CANCELLED`, `OPEN → NEEDS_REVIEW → OPEN`.
**Entry diblok bila:** breaker aktif, data tidak sehat < 5 menit terakhir, ada `NEEDS_REVIEW`, keputusan > 5 menit setelah candle tutup, atau universe lebih tua dari kemarin.

## 7. Recovery
1. Tiap trade menyimpan `cursor` = bar 1m berikutnya yang belum diproses. Setelah mati, loop biasa melanjutkan dari situ dengan bar historis; tidak ada jalur kode khusus.
2. Fill dari bar > 5 menit lalu ditandai `recovered`.
3. Bar tidak tersedia > 10 menit → posisi `NEEDS_REVIEW`, order tertunda batal, entry diblok sampai operator menerima gap.
4. Audit ledger tiap menit; pelanggaran → breaker `INVARIANT`.
5. 3 start dalam 15 menit → breaker `RESTART_LOOP`.

## 8. Kegagalan
| Kejadian | Perilaku |
|---|---|
| Sumber wajib gagal / basi | Tidak ada entry baru |
| 429/418 | Patuhi Retry-After; 418 → berhenti memanggil |
| 451 | Binance futures → provider Gate, berlabel |
| Tulis DB gagal | Proses keluar; supervisor menyalakan lagi |
| Jam meleset > 1 dtk dari server exchange | Entry diblok sampai 5 menit sehat |
