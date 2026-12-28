# Risk Specification

Deterministik. ML/LLM/UI tidak bisa melewati. Semua angka dapat dikonfigurasi (tersimpan berversi), PROVISIONAL sampai disetujui.

## 1. Parameter baseline (modal 400 USDT)
| ID | Parameter | Nilai |
|---|---|---|
| R-01 | Risk per trade | 0.75% equity berjalan (3 USDT awal) |
| R-02 | Posisi maks | 3 (≤ 2 spot, ≤ 1 futures) |
| R-03 | Open risk agregat | ≤ 2.25% |
| R-04 | Alokasi wallet | 200 spot / 200 futures, terpisah |
| R-05 | Notional maks per posisi spot | 50% wallet spot |
| R-06 | Leverage | ≤ 2x, isolated |
| R-07 | Margin futures maks per posisi | 50% wallet futures |
| R-08 | Daily loss stop | 3% |
| R-09 | Drawdown pause | 10% dari peak |
| R-10 | Loss beruntun | 3 → cooldown 4 jam |
| R-11 | Cooldown instrumen setelah stop | 4 jam |
| R-12 | Posisi searah berkorelasi | lihat §4 |
| R-13 | Min R:R gross | 1.5 |
| R-14 | Jarak stop sah | 0.5%–8% |

## 2. Profil
Sejak 2026-12-26 tiap profil adalah strategi sendiri: [TRADING_SPEC §11](TRADING_SPEC.md).

| Profil | Risk/trade | Nilai yang dikunci strategi |
|---|---|---|
| A Safe spot | 2.00% | spot saja, 1 posisi, stop maks 15%, tanpa batas waktu |
| B Scalping | 0.75% | stop min 0.2%, R:R net min 0, maks 1 jam, cooldown stop 15 menit, cooldown rugi beruntun 1 jam |
| C Futures | 2.00% | futures saja |
| D Trend | 1.00% | futures saja, 5 posisi, stop maks 20%, risiko searah maks 5%, tanpa batas waktu |
| E Carry | 2.40% per kaki | 2 spot + 2 futures, leverage 1, risiko searah maks 5%, tanpa batas waktu |
| G Strongest | 3.00% | 2 posisi spot, risiko searah maks 6%, tanpa batas waktu |
| H Dip | 2.00% | 2 posisi spot, risiko searah maks 4%, maks 10 hari |
| I Pair | 3.00% per kaki | 2 posisi futures, leverage 1, tanpa batas waktu |
| K EMA/VWAP | 0.45% | 2 posisi futures, stop 1%, keluar di akhir sesi |
| J Sniper | 1.25% | 8 posisi spot, risiko terbuka maks 10%, stop 50%, tanpa batas waktu |
| F Hold BTC | 17% (tanpa stop praktis) | 1 posisi spot, pembanding |

Fill model sama; modal, posisi, ledger, breaker terpisah. Untuk C, R-03 = 6%.

## 3. Sizing
```
risk_usdt = equity × R-01
d = |entry − stop| / entry
c = fee_in + fee_out + slippage×2 + max(0, funding ekspektasi)
N = risk_usdt / (d + c)
N = min(N, cap posisi, cash/margin tersedia, batas likuiditas)
qty = floor(N / entry, stepSize)
tolak bila qty < minQty, N < minNotional, atau sisa open risk tidak cukup
```
Leverage hanya mengurangi margin, **tidak** menambah risk_usdt. Alokasi futures bukan kewajiban dipakai.

**Konsekuensi yang harus diketahui:** median stop scanner 1.26% → N spot = 3/(0.0126+0.003) ≈ 192 USDT. Dengan cap R-05 = 100 USDT, risiko nyata ≈ 1.56 USDT (0.39%), bukan 0.75%. Profil C juga akan sering terpotong cap. Laporan wajib menampilkan risiko rencana **dan** risiko nyata. (D-05: diterima operator)

Futures: verifikasi harga likuidasi berada di luar stop dengan buffer ≥ 2× jarak stop; bila tidak, kurangi leverage atau tolak.

## 4. Korelasi dan konsentrasi
- Korelasi return 1h 30 hari antar kandidat dan posisi terbuka.
- ρ ≥ 0.8 dan searah = satu klaster; open risk klaster ≤ 1× R-01.
- Tiga altcoin long dihitung sebagai eksposur BTC: total net beta-BTC ≤ 1.5× equity.
- Simbol sama di spot dan futures searah = satu klaster.
- Data korelasi tidak cukup → anggap berkorelasi.

## 5. Daily loss dan drawdown
- Equity = cash + nilai aset spot (bid) + wallet futures + unrealized (mark), dikurangi estimasi biaya tutup.
- Basis harian: equity 00:00 UTC (07:00 WIB). Unrealized **dihitung**.
- R-08 kena: tidak ada entry sampai hari UTC berikutnya. Posisi terbuka tetap dikelola.
- R-09 kena: HALTED; lanjut hanya dengan perintah operator + catatan.
- Peringatan pada 50% limit.

## 6. Breaker
| Pemicu | Efek | Reset |
|---|---|---|
| Daily loss | blok entry | hari baru |
| Drawdown | halt | operator |
| Loss beruntun | cooldown | waktu |
| Data basi/gagal | blok entry | otomatis setelah sehat 5 menit |
| Invariant ledger / gagal tulis | halt total | operator + perbaikan |
| Restart loop (3× / 15 menit) | disable entry | operator |
| Kill switch | blok entry; opsi tutup semua di harga pasar simulasi | operator |

Breaker disimpan di DB; restart tidak meresetnya. Backtest tidak boleh menulis state breaker paper.

## 7. Akuntansi
- **Spot:** cash + inventory aset; cash dicadangkan untuk order terbuka; tanpa leverage.
- **Futures:** wallet, margin terpakai, realized, unrealized (mark), funding, fee.
- Ledger double-entry, append-only.
- Invariant tiap commit: jumlah entri = 0; saldo = turunan ledger; cash ≥ 0; margin ≤ wallet; posisi ↔ fill konsisten.

## 8. Tolak entry
Breaker aktif · data tidak valid/basi · instrumen tak eligible · R:R/EV gagal · stop di luar R-14 · di bawah min notional · limit posisi/risk/klaster · sudah ada posisi di instrumen · cooldown · config tidak valid.
Setiap penolakan dicatat: rule, nilai terukur, batas.

## 9. Perubahan parameter
Hanya operator, menjadi `config_version` baru, berlaku untuk entry berikutnya. Tidak boleh melonggarkan stop posisi terbuka. Perubahan selama masa validasi **mereset** hitungan periode.
