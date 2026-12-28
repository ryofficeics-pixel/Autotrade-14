# Trading Specification

Angka = default usulan, dapat dikonfigurasi, belum terbukti.

## 1. Universe
Per market, harian:
1. Kandidat: pair USDT `TRADING` (perp: perpetual, USDT margin).
2. Buang: stablecoin/fiat, leveraged token, saham ter-tokenisasi/non-kripto, non-ASCII.
3. Eligibility: umur ≥ 30 hari; quote volume 24h ≥ USD 5 juta; spread median ≤ 10 bps; depth ±0.5% ≥ 20× notional maksimum kita; candle tanpa gap; filter exchange lengkap.
4. Ranking: quote volume (median 7 hari) → ambil 100 teratas. Kurang dari 100 → pakai yang ada.
5. Simpan snapshot + alasan eksklusi.

Posisi terbuka tetap dikelola walau instrumen keluar dari universe.

## 2. Timeframe dan horizon
Keputusan pada close 15m; konteks 1h dan 4h. Horizon maks default 24 jam (usulan; diuji juga lebih panjang karena biaya — lihat audit).

## 3. Fitur (`feature_version`)
Return multi-window, volatilitas realisasi, ATR, RSI, MACD, struktur EMA, VWAP distance, Bollinger, volume relatif, OBV, struktur (pivot, BOS/CHoCH, sweep), relative strength vs BTC, spread. Futures: funding, perubahan OI, basis, mark-last. Semua hanya dari data ≤ waktu keputusan.

## 4. Regime
| Regime | Definisi awal (diuji di backtest) |
|---|---|
| BULL | BTC daily close > SMA100 dan breadth EMA50 4h ≥ 55% |
| BEAR | BTC daily close ≤ SMA100 dan breadth ≤ 45% |
| RANGE | selain di atas |
| HIGH_VOL | ATR% BTC 1h > persentil 90 (90 hari) — menimpa |
| ABNORMAL | gerak BTC 1h > 5%, atau data massal gagal — tidak ada entry |

## 5. Baseline deterministik
Mulai dari engine scanner `v6.1.1` apa adanya (7 keluarga evidence, setup, plan struktur, gate BTC SMA100 untuk spot, LSR recency untuk perp). Spot LONG saja. Konflik long/short → NO TRADE.
Pembanding wajib: cash, buy-and-hold BTC, EMA-trend, BTC SMA100 long/cash.

## 6. ML
| Model | Output | Label |
|---|---|---|
| Classifier arah | p(up/down/neutral) | return horizon H vs ambang = biaya round-trip |
| Classifier trade | p(TP sebelum SL) | triple barrier dengan plan baseline, setelah biaya |
| Regressor | expected return, kuantil 10/50/90 | net return horizon H |

- LightGBM dulu (D-03); XGBoost sebagai pembanding.
- Kalibrasi isotonic/Platt pada data validasi; lapor Brier + reliability.
- Model tanpa kalibrasi tidak boleh ditampilkan sebagai probabilitas.
- Tiga output di atas tidak boleh disamakan satu sama lain.
- Retrain terjadwal offline; model baru masuk sebagai challenger shadow; promosi manual.
- Drift: distribusi fitur dan Brier rolling; lewat ambang → model dinonaktifkan.

## 7. LLM (opsional)
- Hanya shortlist (maks 5 kandidat per siklus, sudah lolos semua gate deterministik).
- Peran: risiko event, kontradiksi, penjelasan. **Hanya bisa veto atau memberi catatan**; tidak bisa membuat sinyal, menaikkan skor, atau mengubah ukuran.
- Tanpa sumber berita, LLM dilarang mengklaim berita; feed berita = D-07.
- Output:
```json
{"verdict":"PASS|VETO|UNSURE","event_risk":"none|low|high|unknown","contradictions":["..."],"reason":"...","sources":["id"]}
```
- Invalid/timeout (8 dtk)/budget habis → dianggap tidak ada; dicatat. `UNSURE` = tidak mengubah keputusan.
- Teks eksternal diperlakukan sebagai data (anti prompt injection).

## 8. Keputusan
Urutan gate; gagal satu → NO TRADE + kode alasan:
1. `DATA` valid dan segar
2. `UNIVERSE` eligible
3. `REGIME` bukan ABNORMAL; arah diizinkan
4. `SETUP` baseline tier ≥ B
5. `MODEL` p(TP) terkalibrasi ≥ ambang (bila profil memakai ML)
6. `EV` > margin: `EV_R = p·R_win − (1−p)·1 − cost_R > 0.10` (timeout dimodelkan dari distribusi bila signifikan)
7. `RR` net ≥ 1.0 dan gross ≥ 1.5
8. `LLM` bukan VETO (bila aktif)
9. `RISK` lolos

Ranking bila slot terbatas: EV_R, lalu likuiditas. Bobot 40/30/15/10/5 dari diskusi awal **tidak dipakai** (tidak tervalidasi).

## 9. Order dan fill (satu model untuk backtest dan paper)
| Hal | Aturan |
|---|---|
| Latensi | fill paling cepat 1 dtk setelah keputusan (backtest: bar berikut) |
| Market | ask (beli)/bid (jual) + slippage dari depth; tanpa depth: max(0.05%, ½ spread) |
| Limit | terisi hanya bila harga **menembus** level; maker fee; kedaluwarsa 4 jam |
| Partial | qty ≤ 10% volume bar/depth terlihat; sisa menunggu/kedaluwarsa |
| Entry melewati stop | batalkan |
| SL/TP futures | SL dipicu mark atau last (D-08); TP last |
| Gap | keluar di harga tersedia pertama, bukan di stop |
| SL dan TP satu bar | SL dulu |
| Bar fill LIMIT | TP tidak dihitung |
| Fee | spot 0.10%/sisi; futures taker 0.05%, maker 0.02% (cek berkala) |
| Funding | pada tiap settlement: qty × mark × rate, bertanda |
| Pembulatan | tick/step/minNotional exchange; qty dibulatkan turun |
| Likuidasi | isolated; mark price vs maintenance margin konservatif; fee likuidasi |
| Skenario | optimistic, base (default), stressed (2× biaya + delay 2 bar) |

## 10. Exit
Stop, target, time-stop (horizon), invalidasi data berkepanjangan, likuidasi, perintah operator. Tidak ada pelebaran stop. Tidak ada averaging down.

## 11. Strategi per profil (operator, 2026-12-26)
Sebelumnya A/B/C = satu strategi dengan tiga tingkat risiko. Sekarang tiga strategi terpisah; akun, ledger, dan breaker tetap terpisah. Kode: `lib/decision/strategies.ts`.

| | A · Safe spot | B · Scalping | C · Futures |
|---|---|---|---|
| Aturan | BTC spot selama tutup harian > SMA100, selain itu kas | breakout 60 menit di candle 1 menit, volume > 3× | sinyal scanner 15 menit, futures saja |
| Arah | long | long di spot, short di futures | long/short |
| Aset | BTC | BTC ETH SOL XRP DOGE BNB | universe futures |
| Keluar | tutup harian di bawah SMA100; stop darurat 12% | target 0,5%, stop 0,3%, maks 1 jam | stop, target, 24 jam |
| Risiko per trade | 2% | 0,75% | 2% |
| Versi sinyal | `trend-1.0.0` | `scalp-1.0.0` | `SIGNAL_VERSION` (tidak berubah) |
| Bukti | [EXTREME_STRATEGY](scanner/research/EXTREME_STRATEGY.md): belum terbukti | [SCALPING](research/SCALPING.md): **rugi sebesar biaya** | [PORTFOLIO_BACKTEST](research/PORTFOLIO_BACKTEST.md): **rugi** |

- A dicek sekali per hari UTC. Hari yang terlewat dikejar saat start berikutnya. Setelah stop darurat, A menunggu persilangan baru.
- B tidak punya data korelasi: pasangan dianggap berkorelasi dan beta tinggi.
- Daily loss 3% dan drawdown 10% berlaku sama untuk ketiganya. Pengaturan yang dikunci tiap strategi tidak bisa diubah dari Settings.

### Profil D, E, F (operator, 2026-12-26)
| | D · Trend long/short | E · Funding carry | F · Hold BTC |
|---|---|---|---|
| Aturan | tutup harian = tertinggi/terendah 20 hari | funding ≥ 0,09%/hari: spot long + futures short jumlah sama | beli BTC spot sekali |
| Aset | 5 terbesar menurut median volume 30 hari, ada di universe spot dan futures | 25 koin di `carry-live.ts`, maks 2 pasang | BTC |
| Keluar | tengah channel: stop keras saat masuk, lalu trailing di tutup harian | funding harian negatif; stop 20% per kaki, kaki lain ikut ditutup dalam 1 menit | tidak ada |
| Risiko per trade | 1%, searah maks 5% | 2,4% per kaki, dihitung seolah tanpa hedge | tanpa stop praktis; ukuran sama dengan A |
| Leverage | 2 | 1 | 1 |
| Versi sinyal | `donchian-1.0.0` | `carry-1.0.1` | `hold-1.0.0` |
| Bukti | [DONCHIAN_20](research/DONCHIAN_20.md): belum terbukti, drawdown 25% | [NOVEL_STRATEGIES](scanner/research/NOVEL_STRATEGIES.md): +0,4%/tahun | pembanding |

- A, D, E, F dicek sekali per hari UTC, mulai 00:05. Data gagal atau entry diblokir: dicoba lagi tiap 15 menit.
- D: satu koin tanpa data membatalkan entry hari itu, karena urutan lima terbesar bisa berubah.
- E: kedua kaki dibuka dalam satu transaksi atau tidak sama sekali. Funding harus dari exchange yang sama dengan kontraknya. Funding tidak diketahui: posisi dibiarkan.
- F adalah pembanding: dikecualikan dari batas risiko 3% per trade (D-13).

### Profil G, H, I (operator, 2026-12-26)
Aturan lengkap, hasil, dan syarat memilih satu strategi: [THREE_MORE](research/THREE_MORE.md).

| | G · Strongest coins | H · Buy the dip | I · ETH/BTC pair |
|---|---|---|---|
| Pasar | spot, 2 dari 10 terbesar | spot, maks 2 dari 10 terbesar | futures Gate, 2 kaki, leverage 1 |
| Dicek | tiap minggu (Senin 00:05 UTC, dikejar bila terlewat) | harian | harian |
| Risiko | 3% per posisi | 2% per posisi | 3% per kaki |
| Versi sinyal | `rotation-1.0.0` | `dip-1.0.0` | `pair-1.0.0` |
| Bukti | belum terbukti (+4,9%, drawdown 31%) | **rugi** (−21%) | **rugi** (−8%) |

- I hanya masuk pada sinyal berumur ≤ 2 hari dan sekali per sinyal; kaki yang tersisa setelah stop ditutup dalam 1 menit.

### Profil J · Sniper (operator, 2026-12-28)
Aturan lengkap dan hasil: [SNIPER](research/SNIPER.md). **Rugi di periode uji.**

- Masuk: beli taker bersih 72 jam ≥ 0,6 × volume harian normal, perubahan 7 hari di dalam ±10%, rentang 14 hari 1,05–1,35×. Versi sinyal `sniper-1.0.0`.
- Semua pasangan spot USDT dengan volume 24 jam ≥ $1 juta, bukan universe harian. Spread maks 30 bps.
- Keluar: stop di separuh harga tertinggi sejak masuk, diperbarui tiap jam; atau setelah 90 hari tanpa kenaikan 50%.
- Dipindai tiap 10 menit di samping loop utama. Hasil lebih tua dari 5 menit dibuang. Satu keputusan per koin per hari.

### Profil K · EMA/VWAP (operator, 2026-12-28)
Aturan lengkap dan hasil: [EMA_VWAP](research/EMA_VWAP.md). **Rugi di backtest.** Versi sinyal `ema-vwap-1.0.0`.

- Emas `XAU_USDT`, 5 menit, Senin–Jumat 07.00–17.00 WIB: long bila EMA21 di atas EMA50 dan EMA200, short bila di bawah keduanya. Keluar bila syarat hilang atau 17.00.
- Nasdaq `QQQ_USDT`, 15 menit, 09.30–16.00 New York: long bila tutup di atas EMA9 dan VWAP sesi, short bila di bawah keduanya. Keluar bila tutup melewati EMA9 atau sesi habis.
- Stop 1%. Setelah stop: tunggu arah berubah. ± 140 USDT per posisi, maks satu per aset, leverage 2.
- Selalu data Gate. Entry hanya dalam 2 menit setelah candle tutup; candle hilang = tidak ada entry.
