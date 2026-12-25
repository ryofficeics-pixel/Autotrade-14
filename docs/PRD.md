# PRD — AUTOTRADE 14

Versi 0.1 · 2026-12-25 · Status: DRAFT menunggu persetujuan operator.

## 1. Masalah
Proyek sebelumnya gagal membuktikan edge, atau mengukurnya dengan cara yang salah (data sintetis, biaya terlalu ringan, restart tidak tertangani — lihat `LESSONS_LEARNED.md`). Operator butuh satu sistem yang bisa **membuktikan atau menolak** strategi secara jujur, tanpa risiko uang sungguhan.

## 2. Visi
Sistem paper trading otonom yang bisa menjelaskan, mengukur, dan mengaudit **mengapa ia trade — dan mengapa ia menolak trade**.

Sasaran: net expectancy positif setelah semua biaya, out-of-sample dan pada paper trading berkelanjutan. **Bukan** sasaran: jumlah trade, win rate, atau prediksi yang terlihat canggih.

## 3. Pengguna
Satu operator (pemilik). Akses utama dari ponsel Android; host berjalan di mesin yang selalu hidup. Tidak ada multi-user.

## 4. Ruang lingkup

### Masuk
- Binance Spot (long saja) dan USDⓈ-M Futures (long/short), pair USDT.
- Top-100 eligible per market, ranking terpisah.
- Prediksi hybrid: rule quant + ML + LLM selektif.
- Eksekusi paper otomatis, ledger, 3 shadow portfolio.
- Backtest, walk-forward, performance lab.
- Dashboard mobile-first + audit trail.

### Tidak masuk (non-goal)
- Live trading, API key exchange, withdraw/transfer.
- Exchange lain sebagai venue eksekusi (Gate hanya fallback/cross-check data).
- DEX/memecoin Solana (itu AUTOTRADE 11/12).
- HFT, scalping sub-menit, market making, DCA/martingale/grid averaging.
- Multi-user, billing, microservices.

### Anti-goal (gagal walau secara teknis jalan)
- Skor ditampilkan seolah probabilitas.
- Angka paper terlihat seperti saldo asli.
- Hasil backtest bagus karena asumsi fill/biaya optimistis.
- LLM bisa memengaruhi ukuran posisi atau melewati limit.
- Target return mengubah frekuensi trade, leverage, atau limit.

## 5. Alur utama
1. Universe di-refresh → Top-100 Spot dan Futures.
2. Candle 15m/1h/4h final ditutup → fitur + regime dihitung.
3. Engine rule menghasilkan kandidat; ML memberi probabilitas/expected return.
4. Shortlist kecil dikirim ke LLM (opsional) untuk konteks/risiko event.
5. Decision engine: EV bersih, reward/risk, eligibility → ENTER atau NO TRADE (dengan alasan).
6. Risk engine per profil: ukuran posisi atau tolak.
7. Paper engine mensimulasikan order, fill, fee, funding, SL/TP.
8. Ledger + audit trail; dashboard menampilkan.

## 6. Requirement fungsional
Prioritas: **M** wajib MVP · **S** sebaiknya · **C** nanti.

| ID | Requirement | P | Fase |
|---|---|---|---|
| F-01 | Ambil data publik Binance Spot dan USDⓈ-M, dengan validasi, rate limit, retry | M | 1 |
| F-02 | WebSocket untuk harga/mark posisi terbuka, dengan reconnect dan recovery gap | M | 5 |
| F-03 | Normalisasi: ID instrumen kanonik, UTC, status final candle, deteksi duplikat/gap/basi | M | 1 |
| F-04 | Top-100 eligible per market berdasarkan likuiditas, spread, depth, status, kualitas data | M | 1 |
| F-05 | Snapshot universe historis (point-in-time) | M | 1 |
| F-06 | Fitur teknikal, futures (funding, OI, mark, basis), regime terukur | M | 2 |
| F-07 | Baseline deterministik + NO TRADE dengan alasan | M | 2 |
| F-08 | Backtest reproducible berbiaya penuh | M | 2 |
| F-09 | ML classifier + regressor + kalibrasi, walk-forward | M | 3 |
| F-10 | Adapter LLM: shortlist saja, JSON tervalidasi, budget, fallback tanpa LLM | S | 4 |
| F-11 | Ablation: quant vs quant+ML vs quant+ML+LLM | M | 4 |
| F-12 | Paper engine Spot dan Futures terpisah, ledger terpadu | M | 5 |
| F-13 | Modal, alokasi, profil risiko, fee, slippage bisa dikonfigurasi | M | 5 |
| F-14 | Shadow portfolio A/B/C independen | M | 5 |
| F-15 | Restart recovery, idempoten, kill switch | M | 5 |
| F-16 | Dashboard: Overview, Scanner, Analysis, Positions, Journal, Performance, Settings | M | 6 |
| F-17 | Notifikasi (breaker, data mati) | C | 6 |

Detail perilaku: `TRADING_SPEC.md`, `RISK_SPECIFICATION.md`, `UI_SPEC.md`.

## 7. Requirement non-fungsional
| ID | Requirement |
|---|---|
| N-01 | Deterministik: input + versi sama → keputusan sama (kecuali LLM; respons disimpan dan diputar ulang) |
| N-02 | Setiap keputusan dan fill bisa diaudit dan direproduksi |
| N-03 | Scan penuh 200 instrumen selesai < 60 dtk setelah candle 15m tutup |
| N-04 | Posisi terbuka dievaluasi ≤ 5 dtk setelah data harga diterima |
| N-05 | Restart tidak menggandakan atau menghilangkan order/fill; posisi dipulihkan otomatis |
| N-06 | Biaya: hosting dan data gratis-dulu; budget LLM keras per hari (default USD 0.50, usulan) |
| N-07 | UI nyaman di 360 px; target sentuh ≥ 44 px; tanpa overflow horizontal |
| N-08 | Tidak ada secret di frontend, log, repo, atau prompt |
| N-09 | Tanpa LLM/ML sistem tetap aman: berjalan dengan baseline atau NO TRADE |

## 8. Parameter default (semua dapat diubah)
Modal 400 USDT · 50% Spot / 50% Futures · risk 0.75% equity · maks 3 posisi (2 Spot + 1 Futures) · leverage ≤ 2x · isolated · open risk ≤ 2.25% · daily loss 3% · drawdown pause 10% · min R:R 1.5.
Parameter rekayasa awal, **belum** terbukti optimal.

## 9. Kriteria sukses
**Produk (MVP selesai):** seluruh requirement M lulus test; 14 hari paper berjalan tanpa pelanggaran invariant ledger/risk; setiap trade bisa ditelusuri dari data sampai fill.

**Strategi:** gate di `BACKTEST_VALIDATION_PLAN.md`. Sistem yang benar tetapi strateginya ditolak tetap **produk sukses, strategi gagal** — keduanya dilaporkan terpisah.

## 10. Risiko utama
| Risiko | Mitigasi |
|---|---|
| Tidak ada edge (scanner sekarang negatif) | Gate keras, ablation, NO TRADE default, holdout tak disentuh |
| Biaya memakan edge (~0.25–0.3R/trade spot) | Biaya di EV gate; uji 2× biaya; pertimbangkan horizon lebih panjang (riset) |
| Binance tidak terjangkau dari host (HTTP 451 di region US) | Cek host sebelum Fase 1; Gate hanya fallback data berlabel |
| Overfitting ML | Walk-forward, purge/embargo, holdout final sekali pakai |
| LLM mahal/lambat/down/halusinasi | Opsional, shortlist, budget, skema, hanya bisa menurunkan (veto) |
| Modal kecil kena min notional/step size | Sizing memakai filter exchange; tolak bila tak muat |
| Host mati saat posisi terbuka | Recovery + replay candle yang terlewat |

## 11. Persetujuan
Keputusan yang masih menunggu operator ada di `DECISIONS.md` bagian OPEN.
