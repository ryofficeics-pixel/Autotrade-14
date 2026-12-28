# Riset profil J · Sniper (koin yang bisa naik 5–10×)

## Pencarian (2019-01 → 2025-02, sebelum periode uji dibuka)
Data: semua pasangan USDT Binance Spot, termasuk yang sudah delisted, bar harian dengan taker buy. Satu "koin-hari" = satu koin pada satu hari dengan volume ≥ $1 juta.

| | 2019–2021 | 2022–2024 |
|---|---|---|
| Koin-hari yang diikuti kenaikan ≥ 5× dalam 90 hari | 6,9% | **0,7%** |
| Setelah arus beli bersih sehari ≥ 0,6× volume normal | 15,1% | 1,7% |
| Setelah tembus tertinggi 90 hari + volume ≥ 5× | 16,5% | 1,4% |

- Tidak ada parameter yang "menemukan" koin 5×. Yang terbaik kira-kira menggandakan peluang yang sangat kecil.
- Beli saat volume dan harga sudah meledak (36 varian, 4 slot): rugi 64–99% modal di 2022–2024. **Ditolak.**
- 13 ide lain dicoba dengan 3 cara keluar. Satu bertahan di kedua era, juga tanpa 3 trade terbaiknya dan pada 27 variasi parameter di sekitarnya: **akumulasi diam-diam**, pembelian bersih besar saat harga masih datar. Rata-rata per trade 2022–Feb 2025 +21% (tanpa 3 terbaik +11%); harga datar yang sama tanpa syarat arus beli: +2% (tanpa 3 terbaik −1%).
- Ide ini dipilih dari ± 50 varian, jadi angkanya di periode pencarian terlalu bagus. Hanya periode uji yang dihitung.

## Aturan (dikunci 2026-12-28, sebelum hasil uji dibuka)
Universe: semua pasangan spot USDT Binance, tanpa stablecoin, token emas, token ter-wrap, token leverage dan saham ter-tokenisasi; umur ≥ 30 hari; volume 24 jam ≥ $1 juta.

Masuk bila semua terpenuhi:
1. **Arus dana:** beli taker − jual taker selama 72 jam ≥ 0,6 × median volume harian 30 hari.
2. **Harga belum lari:** perubahan 7 hari di antara −10% dan +10%.
3. **Tenang:** tertinggi ÷ terendah 14 hari di antara 1,05 dan 1,35.

Keluar: stop 50% di bawah harga tertinggi sejak masuk (awalnya 50% di bawah harga masuk). Setelah 90 hari dijual bila belum pernah naik 50%.

Ukuran: risiko 1,25% akun per tembakan, kira-kira 10 USDT; maksimum 8 posisi; arus terbesar dulu. Kalau semua 8 kena stop awal, ruginya sekitar 10% akun.

Uji: 2025-03-01 → data terakhir, bar 4 jam yang bergulir (live memindai tiap 10 menit), masuk di harga buka bar berikut, biaya 0,30% per sisi. Pembanding: koin dengan harga setenang itu tanpa syarat arus dana. Posisi yang masih terbuka dinilai di harga terakhir. **Strategi dibangun apa pun hasilnya karena operator memintanya; hasil ditulis apa adanya dan aturan tidak diubah setelahnya.**

## Hasil (2026-12-28, periode uji dibuka satu kali)
| | Trade | Rata-rata | Tanpa 3 terbaik | Median | Menang | Sempat ≥ 5× | Sempat ≥ 10× |
|---|---|---|---|---|---|---|---|
| Pencarian 2022-01 → 2025-02 | 482 | +16,3% | +8,8% | −8% | 41% | 22 | 7 |
| **Uji 2025-03 → 2026-12** | 608 | **−11,4%** | −17,2% | −25% | 19% | 6 (1,0%) | 4 (0,7%) |
| Uji, biaya 2× | 608 | −12,0% | −17,7% | −26% | 18% | 6 | 4 |
| Uji, pembanding harga tenang tanpa syarat arus | 1.118 | −15,9% | −18,9% | −24% | 19% | 8 (0,7%) | 3 (0,3%) |

Akun 400 USDT dengan 8 posisi di periode uji: **309,81 USDT**, drawdown 26,8%, 74 trade, tidak satu pun mencapai 5×.

- **Rugi di periode uji.** Arus dana memang sedikit lebih baik dari pembanding (4,5 poin per trade, ≥ 10× lebih sering), tetapi tidak cukup untuk menutup tembakan yang gagal.
- Dengan hanya 8 posisi, di periode pencarian pun akunnya rugi (364,87 USDT): pemenang besar sering datang saat semua posisi terpakai.
- Koin yang delisted dinilai di harga terakhirnya; itu masih terlalu bagus.
- Live memakai bar 15 menit dan memindai tiap 10 menit; backtest bar 4 jam. Batas spread 30 bps hanya ada di live. Breaker drawdown 10% akan menghentikan entry lebih awal dari backtest.
- **Tidak layak dipilih sebagai strategi actual.** Nilainya sekarang: mengumpulkan data arus dana semua koin likuid tiap 4 jam (tabel `flows`), termasuk koin yang terlewat, untuk riset berikutnya.

Ulangi: `python3 research/strategies/sniper.py fetch bars.json`, lalu `python3 research/strategies/sniper.py test bars.json`
