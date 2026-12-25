# AGENTS.md — aturan kerja AI agent

## Baca dulu
`README.md` → `docs/PROGRESS.md` → `docs/DECISIONS.md` → dokumen yang relevan dengan tugas.

## Gate
- Operator menyetujui coding lintas fase tanpa berhenti (2026-12-25). Rencana: `docs/superpowers/plans/2026-12-25-core-build.md`.
- Exit criteria tiap fase tetap berlaku; yang belum terpenuhi ditulis di `docs/PROGRESS.md`, tidak dianggap lulus.

## Aturan keras
1. PAPER saja. Tidak ada order sungguhan, API key exchange, atau endpoint akun.
2. Fail closed: data hilang, basi, gap, atau tidak valid → NO TRADE. Jangan pernah mengarang atau mengisi data.
3. Bukti yang hilang tidak boleh bernilai positif. Quality score bukan probabilitas.
4. Risk engine deterministik; ML dan LLM tidak bisa mengubah atau melewati limit.
5. Output LLM adalah input tak terpercaya; validasi skema.
6. Produksi, paper, dan backtest memanggil fungsi sinyal, risk, dan fill yang sama.
7. Perubahan semantik sinyal/bobot/threshold → naikkan `SIGNAL_VERSION`, perbarui spec dan changelog.
8. Tidak ada look-ahead, survivorship, atau leakage tanpa pengungkapan.
9. Tidak ada secret di source, log, prompt, atau frontend.
10. Dependency/infra baru hanya dengan alasan terukur, dicatat di `docs/DECISIONS.md`.
11. Jangan tulis ulang modul yang berfungsi tanpa bukti. Jangan hapus file tanpa cek referensi.
12. Jangan klaim profit tanpa bukti yang bisa direproduksi.

## Workflow
- superpowers (brainstorm → plan → TDD → verifikasi), ponytail (perubahan minimal), anti-slop (review UI dan copy).
- Perubahan kecil, test dulu untuk perilaku, commit per tugas.
- Akhir tiap fase laporkan: apa yang berubah, alasan, test + hasil, risiko tersisa, dependency, biaya/latensi, langkah berikut.

## Repo
- `Autotrade-14`: proyek aktif.
- `crypto-scanner-3.0`: basis kode (lihat `docs/SCANNER_AUDIT.md`); read-only dari sisi proyek ini.
- Repo AUTOTRADE lain: referensi/pelajaran saja.
