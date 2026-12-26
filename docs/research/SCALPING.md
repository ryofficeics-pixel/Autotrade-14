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
