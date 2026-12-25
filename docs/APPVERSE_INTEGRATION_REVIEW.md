# AppVerse AI Gateway — Review

Dicek 2026-12-25 dari 3 halaman publik: `appverse.id/ai-gateway`, `/ai-gateway/integrasi`, `/ai-gateway/token-plan/info/mengenal-paket-coding-plan`. Semua klaim di bawah adalah **klaim vendor**, belum diuji. Konfirmasi ulang di checkout.

## Harga
| Paket | Harga |
|---|---|
| Saldo Standard USD 1 / 3 / 5 / 10 | Rp19.000 / 56.000 / 92.000 / 182.000 |
| Coding Plan 1 (13 model) | Rp69.000 |
| Uncensored | Rp95.000 |
| Mix / Mix Premium | Rp100.000 / Rp190.000 |
| DeepSeek V4.1 Flash 1017 | Rp90.900 |
| Coding Plan Speed | Rp115.000 |

Pembayaran QRIS. Sebagian paket ditandai habis stok di metadata halaman.

## Teknis
- OpenAI Chat Completions: `https://ai.appverse.id/v1`.
- Rate limit: diklaim tidak ada; diminta pemakaian "wajar". Batas konkurensi: tidak disebut.
- Token plan: tanpa batas waktu.
- Data: diklaim zero data retention (paket uncensored/mix: cache 1 jam).
- Refund: **tidak ditemukan**.
- Structured output/JSON mode, context limit, SLA: **tidak ditemukan**.

## Izin pemakaian custom app
| Paket | Temuan |
|---|---|
| Saldo | Tidak ditemukan larangan; dilarang scraping massal/resale |
| Coding Plan 1 | "bisa dipasangkan dengan agent apa pun"; backend custom tidak disebut eksplisit |
| DeepSeek 1017 | **Mengecualikan** agent/tool buatan sendiri → tidak cocok |

## Rekomendasi
1. Jangan beli apa pun sampai Fase 4.
2. Saat Fase 4: mulai **Saldo USD 1 (Rp19.000)** untuk uji konektivitas, latensi, JSON.
3. Coding Plan 1 baru setelah vendor konfirmasi tertulis pemakaian backend custom.
4. Hindari model "uncensored/abliterated": tidak relevan, risiko kualitas.

## Uji penerimaan (Fase 4)
Model ID sesuai · 100 panggilan: ≥ 99% sukses, p95 < 8 dtk, ≥ 98% JSON valid · konsumsi saldo sesuai harga · 5 panggilan paralel · perilaku saat saldo habis.

## Aturan integrasi
Adapter generik OpenAI-compatible (provider dan model = config) · key di env · timeout 8 dtk, 1 retry · budget harian keras · log pemakaian · skema divalidasi · fallback tanpa LLM.

## Pertanyaan ke vendor
> Halo, saya berencana menggunakan paket AI Gateway untuk custom AI trading application (crypto Spot dan Futures) dengan paper trading.
> 1. Apakah API key paket ini dapat digunakan langsung dari backend aplikasi custom menggunakan OpenAI-compatible API?
> 2. Apakah penggunaan untuk market analysis, AI prediction, dan automated paper trading diperbolehkan?
> 3. Apakah semua model dalam paket dapat diakses melalui satu API key?
> 4. Apakah tersedia dokumentasi model ID, endpoint, concurrency limit, rate limit, dan kuota masing-masing model?
> 5. Apakah kuota token setiap model terpisah atau shared quota?
> 6. Bagaimana kebijakan data retention, logging, dan penggunaan data request?
> 7. Apakah ada kebijakan refund?
