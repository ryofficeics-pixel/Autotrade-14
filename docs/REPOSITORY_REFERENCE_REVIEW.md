# Repository Reference Review

Dicek 2026-12-25 dari halaman GitHub. Tanggal rilis/commit terakhir **tidak terbaca** pada pengecekan ini; cek aktivitas + advisory sebelum benar-benar mengadopsi apa pun.

| Repo | Lisensi | Keputusan | Alasan |
|---|---|---|---|
| ccxt/ccxt | MIT | REFERENCE | Adapter Binance sendiri sudah ada dan teruji |
| freqtrade/freqtrade | tidak terbaca (periksa; diduga GPL) | REFERENCE | Pelajari dry-run, lifecycle, FreqAI; jangan salin kode |
| nautechsystems/nautilus_trader | LGPL-3.0 | REFERENCE | Model order/event; terlalu berat |
| hummingbot/hummingbot | Apache-2.0 | REFERENCE | Lifecycle connector |
| jesse-ai/jesse | MIT | REFERENCE | Pembanding desain backtest |
| polakowo/vectorbt | Apache 2.0 + Commons Clause | REFERENCE | Batasan komersial |
| kernc/backtesting.py | AGPL-3.0 | REFERENCE | Jangan disalin |
| mementum/backtrader | GPL-3.0 | REFERENCE | Jangan disalin; catatan terbaru di README 2018 |
| microsoft/qlib | MIT | REFERENCE | Manajemen eksperimen |
| lightgbm-org/LightGBM (eks microsoft) | MIT | **ADOPT Fase 3** (offline) | Model tabular |
| dmlc/xgboost | Apache-2.0 | CADANGAN | Pembanding |
| BerriAI/litellm | tidak terbaca | REJECT awal | Satu adapter kecil cukup |
| langchain, semantic-kernel | tidak dicek | REJECT awal | Tidak dibutuhkan |
| ranaroussi/yfinance | tidak dicek | REJECT | Bukan sumber eksekusi |
| hudson-and-thames/mlfinlab | tidak dicek | REFERENCE metodologi | Lisensi/akses harus dicek |

## Workflow (wajib)
| Repo | Lisensi | Catatan |
|---|---|---|
| obra/superpowers | MIT | Dipakai |
| **DietrichGebert/ponytail** | MIT | Ini yang benar. `steipete/ponytail` di handover = **404**. Sudah devDependency scanner (`@dietrichgebert/ponytail`) |
| miqdadbadjuber/anti-slop | MIT | Gate review UI/copy |

## Kebijakan adopsi
Repo kanonik → lisensi → advisory → cocok runtime → dampak → potongan terkecil → catat di `DECISIONS.md`. Populer bukan alasan.
