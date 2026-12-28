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
| D-16 | Tambah J = sniper: beli koin dengan arus beli bersih besar saat harga masih datar, ± 10 USDT per tembakan, maks 8 (operator, 2026-12-28). Rugi di periode uji; dibangun karena diminta dan untuk mengumpulkan data arus dana ([SNIPER](research/SNIPER.md)) |
| D-18 | Tambah K = EMA/VWAP: dua aturan dari media sosial, di futures emas (XAU) dan ETF Nasdaq (QQQ) di Gate (operator, 2026-12-28). Rugi di backtest; dibangun karena diminta. Martingale tidak dibangun: tanpa stop, risiko per trade tidak diketahui ([EMA_VWAP](research/EMA_VWAP.md)) |
| D-17 | Review harian dibuat worker sendiri dari database, tanpa LLM dan tanpa mengirim data keluar komputer. Operator menyalin laporannya dari dashboard |
| D-15 | Bila Binance futures gagal 3 menit berturut-turut, daftar futures diganti Gate selama 7 hari. Alasan: di komputer operator (2026-12-26) koneksi putus setelah daftar harian dibuat; semua strategi futures diam tanpa peringatan. Posisi terbuka tetap di exchange asalnya |
| D-14 | Tambah G = rotasi koin terkuat, H = beli saat turun, I = pasangan ETH/BTC (operator meminta sembilan strategi berbeda, 2026-12-26). H dan I rugi di backtest dan tidak layak dipilih. Syarat memilih satu ditulis sebelum ada hasil paper: [THREE_MORE](research/THREE_MORE.md) |
| D-13 | Tambah D = Donchian 20 hari, E = funding carry, F = tahan BTC (operator, 2026-12-26). D/E boleh memakai `maxClusterRisk` 5% karena beberapa posisi searah adalah aturannya; F tanpa stop karena pembanding. Batas harian 3% dan drawdown 10% tetap. Enam strategi menaikkan peluang satu tampak untung karena kebetulan: pemenang satu bulan bukan bukti |
| D-12 | A = spot aman (BTC SMA100), B = scalping spot/futures, C = futures (operator, 2026-12-26). Hanya PAPER; B dibangun walau backtest-nya rugi. Database baru `data/at14-abc.db`, run lama tetap di `data/at14.db` |
| D-11 | Bulan 1 tetap memakai v6.1.2 berlabel NOT VALIDATED, khusus uji mesin; riset strategi harian jalan paralel (operator, 2026-12-25) |

### Catatan D-01: VPS di AppVerse
**2026-12-25, operator: tetap AppVerse, uji 1 bulan dulu.** Konsekuensi:
- Bulan pertama = uji host dan stabilitas (soak), bukan bukti strategi. Fase 7 tetap butuh ≥ 8–12 minggu dan ≥ 200 trade.
- Batas biaya bulan 1 (operator): **total < Rp100.000**. LLM mati selama bulan 1; data, DB, dan training gratis; seluruh batas untuk VPS.
- Host dianggap sementara: seluruh state di satu file SQLite, pindah host = salin backup lalu jalankan ulang. Ledger dan hitungan periode ikut pindah.

Dicek 2026-12-25: VPS di `appverse.id/marketplace` berupa listing penjual pihak ketiga (akun DigitalOcean/Alibaba/Tencent, garansi "replace akun"), semua tercatat habis; satu listing sudah lewat masa berlaku. `appverse.id/vps` tidak bisa dibuka (403), jadi produk VPS resmi **belum diketahui**.

Risiko akun resale: bisa disuspend kapan saja (ledger hilang), pemilik akun asli bisa mengakses mesin (API key AI bocor).

Syarat sebelum dipakai: akses root · region non-US (Singapore/Tokyo) · Binance Spot dan `fapi` terjangkau · ≥ 2 vCPU, 4 GB RAM, 40 GB (usulan) · password/SSH key diganti · backup SQLite **ke luar VPS** harian. Bila memakai akun resale, anggap mesin tidak tepercaya dan buat API key AI berbudget kecil.

## PROVISIONAL — diputuskan saat coding, bisa diubah operator
| ID | Keputusan | Alasan |
|---|---|---|
| P-01 | SL/TP dari candle 1m final, bukan WebSocket | live, recovery, dan backtest memakai fungsi yang sama; restart hanya melanjutkan cursor |
| P-02 | SL futures dipicu mark **atau** last (D-08) | lebih konservatif; backtest tanpa data mark tetap setara |
| P-03 | Tanpa model terkalibrasi, gate EV dicatat `NOT_EVALUATED` dan tidak memblokir | tanpa ini baseline tidak pernah trading; tidak dihitung sebagai bukti positif |
| P-04 | Order entry dan posisi satu baris di tabel `positions` | satu order entry per posisi; dua tabel hanya menambah sinkronisasi |
| P-05 | Beta tidak diketahui = 2 | konservatif |
| P-06 | Universe bisa < 100 | cek live 2026-12-25: 31 spot dan 35 perp Gate lolos batas $5M |
| P-07 | Kontrak Gate dengan ukuran desimal diperlakukan minimum dan kelipatan 1 kontrak | order pecahan < 1 kontrak tidak didukung endpoint data yang dipakai; selalu sah di exchange |
| P-08 | ML dan LLM tidak masuk runtime | ML gagal aturan pakai; LLM di luar batas biaya bulan 1. Menggantikan D-03 |

## OPEN — butuh jawaban operator
| ID | Pertanyaan | Rekomendasi | Alternatif | Batas |
|---|---|---|---|---|
| D-06 | Akses dari ponsel | jaringan privat (mis. Tailscale) | LAN saja; login publik | Fase 5 |
| D-07 | Sumber berita untuk LLM | tidak ada dulu (announcement Binance saja) | feed gratis | Fase 4 |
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
