# Test Plan

## Baseline
Setelah impor: 159 unit/integration + 48 e2e hijau sebelum perubahan apa pun.

## Lapisan
| Lapisan | Alat | Cakupan |
|---|---|---|
| Unit | Vitest | indikator, fitur, sizing, fee, funding, fill, breaker |
| Property/invariant | Vitest (loop acak berseed, tanpa dependency baru) | ledger seimbang, risk ≤ limit, qty sesuai step |
| Integration | Vitest + mock market | pipeline data → ledger; provider gagal/degraded |
| Replay | fixture pasar direkam | hasil identik antar run; backtest = paper pada data sama |
| Recovery | kill proses di tiap state | tanpa order ganda/hilang |
| E2E | Playwright | layar, state error, viewport, keyboard |
| ML | skrip | leakage (geser waktu), purge/embargo, paritas inferensi Python = TS |
| Soak | paper 14 hari | memori, reconnect, rekonsiliasi |

## Kasus wajib
- A-01, A-02 (test gagal dulu)
- candle basi, gap, duplikat, out-of-order, candle belum final
- harga beda > ambang; 429, 418, 451, timeout, JSON rusak
- min notional, pembulatan step/tick
- gap melewati stop; SL+TP satu bar; partial fill
- funding tepat di batas waktu; likuidasi mark vs last
- daily loss dengan unrealized; drawdown; kill switch; restart tidak mereset breaker
- klaster korelasi
- LLM: skema invalid, timeout, budget habis, prompt injection, percobaan menaikkan size
- tidak ada endpoint/fungsi order sungguhan (grep + e2e)

## Aturan
Test tidak boleh di-skip, dihapus, atau diubah otomatis agar hijau. Tidak ada test yang memanggil exchange/LLM sungguhan di CI. Self-healing test otomatis tidak dipakai.

## CI
typecheck → test → build → e2e pada tiap push/PR.

## Definition of Done per tugas
Test perilaku ada dan hijau · typecheck + build hijau · dokumen terkait diperbarui · tidak ada dependency tanpa catatan.
