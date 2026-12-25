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
