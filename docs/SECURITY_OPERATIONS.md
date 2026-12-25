# Security & Operations

## Batas keras
Tidak ada API key exchange, order sungguhan, endpoint akun, atau withdraw. Dicek oleh test dan review.

## Secret
| Secret | Lokasi |
|---|---|
| API key AI gateway | env server (`.env`, tidak di-commit) |
| Password/token operator | env server |
Tidak pernah ke browser, log, DB, atau prompt. Ada secret scan sebelum commit. Bocor → revoke.

## Akses
- Default bind `127.0.0.1`. Akses ponsel lewat jaringan privat (D-06), bukan port publik.
- Endpoint yang mengubah state: autentikasi + proteksi CSRF.
- Header keamanan dan CSP dari scanner dipertahankan.

## LLM
Hanya data pasar publik dan fitur. Tanpa identitas, path, atau secret. Respons = data tak terpercaya; tidak ada tool/aksi yang bisa dipanggil LLM.

## Operasi
- VPS: SSH key saja, firewall tutup semua port publik, backup disalin ke luar VPS.
- Host: tidak tidur, waktu tersinkron (NTP), autostart service.
- Sebelum Fase 1 cek dari host: `data-api.binance.vision` dan `fapi.binance.com` terjangkau.
- Log terstruktur, rotasi 14 hari.
- Health: heartbeat, umur data, lag scan, status WS, error rate, disk, budget LLM.
- Alarm: HALTED, data basi > 5 menit, disk < 10% (kanal = D-09).
- Backup SQLite harian (online backup), simpan 14; uji restore tiap bulan.
- Migrasi skema berversi; backup sebelum migrasi.
- Rollback: tag rilis + restore DB.

## Runbook singkat
| Gejala | Tindakan |
|---|---|
| HALTED invariant | jangan lanjut; ekspor ledger; cari entri pertama yang salah |
| 451 | cek region/jaringan host; jangan akali dengan proxy tanpa keputusan operator |
| 418 | hentikan panggilan sampai ban lewat; turunkan frekuensi |
| Restart setelah mati lama | tunggu RECOVERING selesai; review posisi `NEEDS_REVIEW` |
| Biaya LLM naik | matikan LLM; sistem tetap jalan |
