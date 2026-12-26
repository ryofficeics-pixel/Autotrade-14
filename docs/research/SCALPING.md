# Uji scalping

## Pre-registration (ditulis 2026-12-26, sebelum hasil)
**Pertanyaan:** adakah aturan scalping sederhana yang gerakan kotornya lebih besar dari biaya?

- **Data:** perp Binance 1 menit, BTC ETH SOL XRP DOGE BNB, 2025-12 → 2026-11, checksum dicek. Bagian A = 2025-12 → 2026-07, bagian B = 2026-08 → 2026-11.
- **Sinyal** (candle tutup, masuk di harga buka menit berikut, long dan short):
  - BREAKOUT: tutup menembus high/low 60 menit sebelumnya dengan volume > 3× rata-rata 60 menit.
  - BURST: gerak 5 menit > 3 simpangan baku gerak 5 menit selama 24 jam terakhir.
  - Masing-masing diuji **ikut arah** dan **lawan arah**.
- **Keluar:** setelah 5, 15, atau 60 menit; atau target 0,5% / stop 0,3% maksimum 60 menit (stop menang bila keduanya di satu candle).
- Satu posisi per aset per aturan. Total 16 varian, semua dilaporkan.
- **Biaya pulang-pergi:** app 0,25% (Gate taker + slippage) · Binance taker 0,15% · maker ideal 0,04% (selalu terisi, tanpa antre; tidak realistis).
- **Lolos:** batas bawah CI (bootstrap per hari, dikoreksi 16 varian: 99,7%) rata-rata bersih > 0 pada biaya 0,15%, di bagian A **dan** B. Lolos hanya pada biaya maker = belum layak, karena pengisian order maker tidak bisa dibuktikan dari candle.

## Hasil (2026-12-26): **semua 16 varian GAGAL**
Basis poin (0,01%) per trade, sebelum biaya; 6 aset, 525.600 candle per aset, tanpa gap.

| Aturan (ikut arah; lawan arah = tanda dibalik) | A: n | A: kotor | B: n | B: kotor |
|---|---|---|---|---|
| BREAKOUT 5 menit | 32.278 | −0,6 | 15.362 | −0,3 |
| BREAKOUT 15 menit | 26.162 | −0,3 | 12.402 | −0,0 |
| BREAKOUT 60 menit | 17.399 | −0,2 | 8.423 | −1,6 |
| BREAKOUT target/stop | 27.158 | −0,5 | 12.573 | −0,0 |
| BURST 5 menit | 15.442 | −0,2 | 7.594 | +0,3 |
| BURST 15 menit | 11.640 | −0,8 | 5.515 | +1,6 |
| BURST 60 menit | 7.453 | +0,3 | 3.497 | +0,6 |
| BURST target/stop | 16.796 | −0,4 | 8.123 | +0,8 |

- Lawan arah dengan target/stop dihitung terpisah: +0,4 / +0,4 (BREAKOUT) dan +0,4 / −0,3 (BURST).
- Gerakan kotor terbesar 1,6 bps. Biaya: 25 bps di app, 15 bps taker Binance, 4 bps maker ideal. Tidak ada varian yang menutup biaya maker sekalipun.
- Semua interval kotor memuat nol: arah setelah sinyal tidak bisa dibedakan dari acak.
- Batas: hanya dua keluarga aturan dari candle. Order book, latency rendah, dan rebate maker tidak diuji; itu butuh infrastruktur lain.

Ulangi: `python3 research/signals/scalping.py <cacheDir>` (butuh numpy, ± 30 detik).
