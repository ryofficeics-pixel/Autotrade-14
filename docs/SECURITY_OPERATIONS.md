# Security & Operations

## Batas keras
Tidak ada API key exchange, order sungguhan, endpoint akun, atau withdraw. Dicek oleh test dan review.

## Secret
| Secret | Lokasi |
|---|---|
| API key AI gateway | env server (`.env`, tidak di-commit) |
| `OPERATOR_TOKEN` (≥ 16 karakter) | `.env.local` di server; hanya dibaca proses web |
Tidak pernah ke browser, log, DB, atau prompt. Ada secret scan sebelum commit. Bocor → revoke.

## Akses
- Default bind `127.0.0.1`. Akses ponsel lewat jaringan privat (D-06), bukan port publik.
- Satu endpoint mengubah state: `POST /api/paper`. Token di header `Authorization`, bukan cookie (kebal CSRF); di browser hanya di memori. Tanpa token terpasang, semua perintah ditolak.
- Halaman baca tidak memakai login: siapa pun yang bisa menjangkau port melihat akun paper. Karena itu port tidak boleh publik.
- Header keamanan dan CSP dari scanner dipertahankan.

## LLM
Hanya data pasar publik dan fitur. Tanpa identitas, path, atau secret. Respons = data tak terpercaya; tidak ada tool/aksi yang bisa dipanggil LLM.

## Operasi
- VPS: SSH key saja, firewall tutup semua port publik, backup disalin ke luar VPS.
- Host: tidak tidur, waktu tersinkron (NTP), autostart service.
- Sebelum pasang: `npm run check-host` (Node, RAM, disk, jam, jangkauan exchange).
- Log terstruktur, rotasi 14 hari.
- Health: heartbeat, umur data, lag scan, error rate, disk.
- Alarm: HALTED, data basi > 5 menit, disk < 10% (kanal = D-09).
- Backup SQLite harian (online backup), simpan 14; uji restore tiap bulan.
- Migrasi skema berversi; backup sebelum migrasi.
- Rollback: tag rilis + restore DB.

## Pasang di VPS (Ubuntu, systemd)
```
sudo adduser --system --group at14
sudo git clone <repo> /opt/autotrade-14 && cd /opt/autotrade-14
sudo mkdir -p data && sudo npm ci && sudo npm run check-host
sudo cp .env.example .env.local          # isi OPERATOR_TOKEN: openssl rand -hex 24
sudo npm run build
sudo chown -R at14:at14 data .next .env.local && sudo chmod 600 .env.local
sudo cp deploy/*.service /etc/systemd/system/ && sudo systemctl daemon-reload
sudo systemctl enable --now at14-worker at14-web
journalctl -u at14-worker -f
```
Buka UI dari laptop: `ssh -L 3000:127.0.0.1:3000 user@vps`, lalu `http://127.0.0.1:3000`.
Pindah host: hentikan worker, salin `data/at14-abc.db` (atau file `data/backup/` terbaru), pasang di host baru.
Restore: hentikan worker, ganti `data/at14-abc.db` dengan backup, hapus `at14-abc.db-wal` dan `at14-abc.db-shm`, nyalakan.

## Runbook singkat
| Gejala | Tindakan |
|---|---|
| Breaker INVARIANT | jangan RESUME; salin DB; cari entri pertama yang salah |
| 451 Binance futures | normal di region tertentu; Gate dipakai otomatis. 451 spot: cek region host |
| 418 | hentikan panggilan sampai ban lewat; turunkan frekuensi |
| Restart setelah mati lama | tunggu satu siklus menit; periksa posisi `NEEDS_REVIEW` di Settings |
