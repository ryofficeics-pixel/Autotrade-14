# UI Specification

Basis: UI scanner (mobile-first, hash routing, bottom bar di ponsel, sidebar di desktop). Pertahankan; tambah, jangan bongkar.

## Aturan
- Label **PAPER** tetap terlihat di semua layar. Nilai uang simulasi tidak pernah tampil tanpa konteks paper.
- Setiap angka analisis menampilkan waktu data dan status segar/basi.
- "Score" ≠ "probabilitas". Probabilitas hanya dari model terkalibrasi; selain itu tampil "belum terkalibrasi".
- UI tidak menghitung ulang skor, risk, atau P&L.
- State wajib tiap layar: loading, kosong, degraded, error, offline, cache.
- 360 px tanpa scroll horizontal; target sentuh ≥ 44 px; fokus keyboard terlihat; reduced motion; warna bukan satu-satunya penanda.
- Teks singkat, tanpa jargon pemasaran (review anti-slop).

## Layar
| Layar | Isi | Status |
|---|---|---|
| Overview | equity, P&L realized/unrealized, daily loss vs limit, drawdown, posisi aktif, status sistem, breaker | ubah |
| Scanner | Spot/Futures Top-100, filter, rank, regime, status kandidat, alasan NO TRADE | ubah |
| Analysis (detail aset) | p(arah), expected return, p(TP), sepakat/tidak antar model, alasan, chart, level | ubah |
| Positions | entry, mark, qty, margin, leverage, SL/TP, likuidasi, fee, funding, P&L, risiko | baru |
| Journal | semua sinyal, diterima/ditolak, order, fill, hasil; filter + ekspor CSV | baru |
| Performance | A/B/C, varian model, metrik, kurva equity, kalibrasi, biaya API | baru |
| Settings | modal, alokasi, risk, posisi, leverage, fee, slippage, model, interval, kill switch | baru |
| Research, Holdings, More | tetap | ada |

Navigasi ponsel maks 5: Overview · Scanner · Positions · Performance · More (Journal, Settings, Research, Holdings).

## Aksi berbahaya
Kill switch, tutup semua, reset drawdown, ubah risk: konfirmasi dua langkah, butuh login, tercatat di `commands`. Kill switch bisa dijangkau dari Overview.
