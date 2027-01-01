# Panduan Presentasi Offline — Wisata Riau

Panduan ini untuk menjalankan situs Wisata Riau dan Admin di laptop presentasi **tanpa internet**. Bahasa dibuat sederhana. Ikuti urutan dari atas ke bawah.

> **Jujur soal pengujian.** Semua perintah di bawah sudah dijalankan di **Linux** (lingkungan pengembangan). Perintahnya adalah skrip Node.js, bukan skrip khusus Linux, tetapi **belum pernah dijalankan di Windows**. Karena itu, lakukan **gladi bersih di laptop presentasi** minimal sehari sebelumnya (bagian H).
>
> Dua hal yang sudah terbukti di Linux tanpa jaringan sama sekali (ruang jaringan terisolasi): situs, Admin, login, dan logout jalan setelah `pnpm local:build` selesai. Dan **build pertama butuh internet satu kali** (lihat bagian C dan G).

Tempat file ini: folder utama proyek (`PANDUAN_PRESENTASI_OFFLINE.md`). Jangan menulis kata sandi asli di file ini. Di bawah, `<EMAIL-ANDA>` dan `<KATA-SANDI-ANDA>` hanya tanda tempat.

---

## A. Gambaran umum

| Hal | Penjelasan |
|---|---|
| Aplikasi | Situs publik (beranda, katalog destinasi, 10 minat "Things to do") dan Admin di `/admin`. |
| Database | Satu file SQLite: `data\wisata-riau.db`. Gambar ada di `data\media\`. Keduanya satu paket. |
| Isi awal | 41 destinasi di 10 wilayah, 10 minat, setiap minat punya minimal 5 destinasi (total 95 tautan minat). |
| Akun admin | Dibuat sendiri dengan `pnpm local:admin`. **Tidak ada akun bawaan.** |
| Internet | Hanya perlu untuk instalasi (`pnpm install`) dan build pertama. Saat presentasi tidak perlu. |
| Alamat | Situs: http://localhost:3000 — Admin: http://localhost:3000/admin |

Catatan isi: deskripsi destinasi di data contoh ditulis untuk demo dan **tidak berisi jam buka, harga tiket, atau kontak**. Foto adalah ilustrasi, bukan foto resmi tiap tempat. Periksa isinya sebelum dipakai untuk umum.

---

## B. Persiapan di PC pengembangan (checklist 15 langkah)

Lakukan **dengan internet**, beberapa hari sebelum presentasi.

- [ ] 1. Buka PowerShell di folder proyek: `cd C:\lokasi\proyek`
- [ ] 2. Cek Node: `node -v` → harus **24.15.0 atau lebih baru**. Cek pnpm: `pnpm -v` → 10.x. (Jika pnpm belum ada: `corepack enable`, lalu `corepack prepare pnpm@10.34.3 --activate`.)
- [ ] 3. Pasang paket: `pnpm install`
- [ ] 4. Isi database contoh: `pnpm local:seed` → harus berakhir dengan `Seed finished`.
- [ ] 5. Jalankan lagi `pnpm local:seed` → harus `0 created` (aman diulang, tidak menimpa data).
- [ ] 6. Buat akun admin: `pnpm local:admin` → ketik email, lalu kata sandi dua kali (kata sandi tidak tampil di layar saat diketik; itu normal). Catat di tempat pribadi, **bukan** di proyek.
- [ ] 7. Build produksi: `pnpm local:build`. Jika berhenti dengan pesan "Your version of Next.js is affected…", **jalankan perintah yang sama sekali lagi**.
- [ ] 8. Jalankan: `pnpm local:start`, buka http://localhost:3000.
- [ ] 9. Cek `/destinations` (cari nama, filter, halaman 2) dan `/things-to-do` (buka 3 minat).
- [ ] 10. Masuk di http://localhost:3000/admin. Cek tautan **Dashboard** di menu kiri.
- [ ] 11. Coba tambah satu destinasi uji, ubah namanya, lalu hapus. Hapus destinasi uji ini sebelum presentasi.
- [ ] 12. Keluar (menu akun kiri atas → Log out). Harus kembali ke halaman login.
- [ ] 13. Hentikan server (Ctrl+C), lalu cadangkan: `pnpm local:backup` → folder `backups\data-<waktu>`.
- [ ] 14. Salin folder backup itu juga ke USB atau tempat lain.
- [ ] 15. Buat paket pindahan (bagian C): `pnpm local:package`.

---

## C. Memindahkan ke laptop presentasi

Jangan salin folder `node_modules` begitu saja. Isinya tautan khusus (symlink/junction) dan program biner yang bergantung pada sistem operasi. Flashdisk exFAT/FAT32 tidak mendukung tautan itu, jadi hasil salinan bisa rusak diam-diam.

| Cara | Isi | Kelebihan | Kekurangan |
|---|---|---|---|
| **1. Paket siap pindah (DISARANKAN)** | Kode + `data\` (database dan gambar). Tanpa `node_modules`, tanpa `.next`. | Kecil (sekitar 5 MB), aman di semua flashdisk, tidak ada file rusak. Dibuat dengan perintah yang sudah diuji. | Di laptop perlu `pnpm install` dan `pnpm local:build` **dengan internet satu kali**. |
| 2. Seluruh folder proyek | Semua, termasuk `node_modules` dan `.next`. | Tidak perlu internet di laptop. | **Belum diuji.** Hanya masuk akal jika kedua PC sama-sama Windows 64-bit dengan versi Node yang sama, dan dipindahkan lewat ZIP atau drive NTFS. Ukuran besar. Bisa gagal karena tautan atau biner. |

**Saran:** pakai cara 1. Bawa laptop presentasi ke tempat ber-internet **sehari sebelumnya** untuk langkah D.4–D.5. Setelah build selesai, internet tidak diperlukan lagi.

### Membuat paket (di PC pengembangan)

Hentikan server dulu (supaya database dan gambar konsisten), lalu:

```powershell
pnpm local:package
```

Hasilnya folder baru **di luar** proyek: `..\wisata-riau-presentation-<tanggal>`. Folder asli tidak diubah. Isi paket: kode proyek dan `data\`. Tidak ikut: `node_modules`, `.next`, `.git`, file `.env*`, backup, dan file rahasia cookie (dibuat ulang otomatis di laptop). Pilihan lain:

```powershell
pnpm local:package --out D:\paket-presentasi     # folder tujuan sendiri (belum boleh ada)
pnpm local:package --no-data                       # tanpa data; isi data nanti dengan pnpm local:seed
```

Jadikan satu file ZIP (opsional, PowerShell):

```powershell
Compress-Archive -Path ..\wisata-riau-presentation-<tanggal>\* -DestinationPath ..\wisata-riau-presentation.zip
```

Salin ZIP/folder itu ke flashdisk. Simpan satu salinan lagi di tempat lain.

---

## D. Menyiapkan laptop presentasi (sekali saja, dengan internet)

1. Pasang **Node.js 24.15.0 atau lebih baru** (nodejs.org). Buka PowerShell baru, cek `node -v`.
2. Aktifkan pnpm: `corepack enable`, lalu `corepack prepare pnpm@10.34.3 --activate`. Cek `pnpm -v`.
3. Salin paket dari flashdisk ke disk laptop, mis. `C:\wisata-riau`. Jika ZIP: ekstrak dulu. Jangan menjalankan dari dalam flashdisk atau dari dalam ZIP.
4. Dengan internet: `cd C:\wisata-riau`, lalu `pnpm install`.
5. Dengan internet: `pnpm local:build`. Jika berhenti dengan pesan Next.js tentang kerentanan, jalankan sekali lagi.
6. Cek `data\wisata-riau.db` dan folder `data\media` ada.
7. Jika paket dibuat dengan `--no-data`: `pnpm local:seed`. Lalu `pnpm local:admin`.
8. Jika paket berisi data, akun admin dari PC pengembangan **ikut terbawa** (hash kata sandi ada di database). Kata sandi yang sama berlaku. Jika lupa: bagian F.
9. Sekarang matikan Wi-Fi dan lanjut ke bagian E untuk gladi.

---

## E. Hari presentasi

### Satu kali saja (sudah dilakukan di D, **jangan diulang** hari-H)

`pnpm install`, `pnpm local:build`, `pnpm local:seed`, `pnpm local:admin`.

**Jangan menjalankan `pnpm local:seed` lagi sebelum presentasi** kecuali Anda sengaja memulihkan data. Seed tidak menimpa data, tetapi tidak perlu.

### Hari-H: hanya ini

1. Colokkan laptop ke listrik. Matikan tidur otomatis dan screen saver.
2. Buka PowerShell di folder proyek: `cd C:\wisata-riau`
3. Jalankan **satu** server saja:

   ```powershell
   pnpm local:start
   ```

   Tunggu tulisan `Ready`. Peringatan `"next start" does not work with "output: standalone"` itu **normal**; situs tetap jalan.
4. Buka http://localhost:3000. Buka sekali semua halaman yang akan ditunjukkan (pemanasan).
5. Buka tab kedua: http://localhost:3000/admin, masuk dengan `<EMAIL-ANDA>` dan `<KATA-SANDI-ANDA>`.
6. Selesai presentasi: **Ctrl+C** di jendela PowerShell.

Jika port 3000 dipakai program lain: `$env:PORT="3100"` lalu `pnpm local:start`, dan pakai alamat `:3100`.

---

## F. Mengelola data dan akun

| Kebutuhan | Cara |
|---|---|
| Membuat admin pertama atau tambahan | `pnpm local:admin` (email, lalu kata sandi dua kali, tersembunyi). Akun yang sudah ada **tidak ditimpa**. |
| Lupa kata sandi / ganti kata sandi | Di Admin: masuk dengan akun admin lain, buka **Admins**, ubah. Jika tidak ada akun yang bisa masuk: buat akun admin **baru** dengan `pnpm local:admin` memakai email berbeda. (Reset kata sandi lewat email tidak tersedia karena tidak ada layanan email.) |
| Login | http://localhost:3000/admin |
| Logout | Menu akun (email Anda, kiri atas) → **Log out**; atau buka http://localhost:3000/admin/logout. Kembali ke halaman login. |
| Kembali ke beranda Admin | Tautan **Dashboard** paling atas di menu kiri, atau "Dashboard" di jejak halaman (breadcrumb) paling atas. Tombol Back browser tetap berfungsi. |
| Menambah/mengubah destinasi | Admin → **Destinations**. Wajib: nama, ringkasan, deskripsi, wilayah, kategori. Pilih minat di kolom **Activities**. |
| Mengunggah gambar | Admin → **Media**, atau langsung di isian Image pada destinasi. Hanya JPEG, PNG, WebP. File palsu atau SVG berbahaya ditolak. |
| Cadangan | Hentikan server, lalu `pnpm local:backup` → `backups\data-<waktu>`. Salin juga ke USB. |
| Pulihkan cadangan | Hentikan server. `pnpm local:restore backups\data-<waktu> --yes`. Data lama **dipindah**, bukan dihapus (`data-before-restore-<waktu>`). |
| Mengisi ulang data contoh yang hilang | `pnpm local:seed` (hanya menambah yang belum ada; tidak menimpa suntingan Anda). |
| Menautkan minat ke 7 destinasi lama (database versi lama) | `pnpm local:seed --link-existing` (hanya destinasi yang belum punya minat). |
| Melihat isi database | DB Browser for SQLite, buka `data\wisata-riau.db` dalam mode **Read Only**. Lihat `DATABASE_SCHEMA.md`. Jangan menulis dari alat lain saat server jalan. |
| Memulai dari nol (jarang) | `pnpm local:reset` memindahkan `data\` ke `data-backup-<waktu>` (tidak menghapus). Lalu `pnpm local:seed`. Backup dulu. |

---

## G. Pemecahan masalah

Urutan umum: baca 10 baris terakhir di PowerShell, coba perintah yang sama sekali lagi, lalu lihat tabel. **Jangan menghapus database sebagai langkah pertama.** Cadangkan dulu (`pnpm local:backup`).

| # | Gejala | Penyebab dan cara memperbaiki |
|---|---|---|
| 1 | `pnpm` atau `node` tidak dikenal | Buka PowerShell **baru** setelah memasang. Cek `node -v`, `pnpm -v`. Aktifkan pnpm: `corepack enable`. |
| 2 | Versi Node terlalu lama / `engines` error | Pasang Node 24.15.0 atau lebih baru. |
| 3 | `pnpm install` gagal tanpa internet | Instalasi butuh internet satu kali. Sambungkan internet, ulangi `pnpm install`. |
| 4 | `pnpm local:build` gagal: "Failed to fetch Roboto Mono from Google Fonts" | Build pertama butuh internet satu kali (font Admin diunduh lalu disimpan di `.next`). Sambungkan internet, ulangi build. Setelah berhasil, `pnpm local:start` tidak butuh internet. |
| 5 | Perintah berhenti dengan pesan "Your version of Next.js is affected by a known security vulnerability… retry" | Itu pemberitahuan sekali-sekali dari Next.js. **Jalankan perintah yang sama lagi**; akan lanjut. (Pembaruan Next.js belum dilakukan, itu keputusan terpisah.) |
| 6 | `Could not find a production build in the '.next' directory` | Belum build. Jalankan `pnpm local:build` (dengan internet jika build pertama), lalu `pnpm local:start`. |
| 7 | `EADDRINUSE` / port 3000 dipakai | Server lain masih jalan. Tutup jendelanya (Ctrl+C), atau pakai `$env:PORT="3100"`. |
| 8 | Halaman kosong / "No destinations" | Cek `data\wisata-riau.db` ada dan folder tepat. Jalankan `pnpm local:seed` (aman, hanya menambah). Pastikan menjalankan dari folder proyek yang benar. |
| 9 | Gambar tidak muncul | Database dan `data\media\` tidak sepasang (salah satunya disalin sendiri). Pulihkan keduanya dari backup yang sama dengan `pnpm local:restore`. |
| 10 | Admin hanya menampilkan "Log in with Figma" | Itu mode terkelola. Jalankan lewat `pnpm local:start` atau `pnpm local:dev`, bukan `pnpm dev`. |
| 11 | Tidak bisa login | Periksa email dan kata sandi (huruf besar/kecil). Buat admin baru dengan `pnpm local:admin` (email berbeda). Jangan hapus database. |
| 12 | Perubahan data tidak terlihat di situs publik | Muat ulang halaman (F5). Perubahan lewat Admin memperbarui halaman publik otomatis. Jika Anda menulis langsung ke SQLite lewat alat lain, itu tidak memperbarui cache; ubah lewat Admin saja. |

---

## H. Checklist hari presentasi

Gladi bersih di laptop presentasi, sehari sebelumnya, **dengan Wi-Fi mati**:

- [ ] Wi-Fi dan LAN mati. Cek: https://example.com tidak terbuka.
- [ ] `pnpm local:start` → http://localhost:3000 terbuka, foto dan huruf tampil.
- [ ] `/destinations`: cari nama, filter wilayah dan kategori, tombol Next ke halaman 2, Reset filters.
- [ ] `/things-to-do`: buka minimal 3 minat; tiap minat menampilkan minimal 5 destinasi.
- [ ] Buka dua halaman detail destinasi (gambar tampil).
- [ ] `/admin` → halaman login muncul jika belum masuk. Masuk berhasil.
- [ ] Tautan **Dashboard** ada di daftar menu pada halaman daftar, buat baru, dan edit. Klik → kembali ke dasbor. Back browser berfungsi.
- [ ] Tambah destinasi uji, ubah, tautkan ke minat, lalu hapus.
- [ ] Unggah satu JPEG. File `.txt` yang diganti nama `.jpg` harus ditolak.
- [ ] Log out → kembali ke login.
- [ ] Ctrl+C, jalankan lagi: data dan gambar masih ada.
- [ ] Backup `data\` ada di USB.

Sebelum tampil:

- [ ] Listrik tersambung, tidur otomatis mati, notifikasi mati.
- [ ] Hanya **satu** server jalan. Mulai 5 menit lebih awal dan buka semua halaman sekali.
- [ ] Zoom browser dan ukuran jendela sudah pas. Admin sudah masuk di tab kedua.
- [ ] Backup dan perintah `pnpm local:restore` siap.

### Verifikasi offline 10 langkah

1. Matikan Wi-Fi dan LAN. 2. Pastikan situs luar tidak terbuka. 3. `pnpm local:start`. 4. Beranda tampil dengan foto dan huruf. 5. Katalog: cari, filter, halaman 2. 6. Buka satu minat dan satu destinasi. 7. Login di `/admin`. 8. Buat, ubah, hapus destinasi uji. 9. Logout. 10. Ctrl+C, mulai lagi, data masih ada.

Yang sudah diuji tanpa jaringan di Linux: langkah 3–10 (22 tes API, tes browser di tiga lebar layar, login, logout). Windows belum diuji.

---

## I. Panduan cepat satu halaman

**Sekali, dengan internet (laptop presentasi):**

```powershell
node -v                      # harus 24.15.0 atau lebih baru
corepack enable
corepack prepare pnpm@10.34.3 --activate
cd C:\wisata-riau
pnpm install
pnpm local:build             # jika berhenti dengan pesan Next.js: jalankan lagi
```

Jika paket tanpa data: `pnpm local:seed` lalu `pnpm local:admin`.

**Hari presentasi (tanpa internet):**

```powershell
cd C:\wisata-riau
pnpm local:start             # tunggu "Ready"
```

Situs: http://localhost:3000 — Admin: http://localhost:3000/admin (`<EMAIL-ANDA>` / `<KATA-SANDI-ANDA>`)
Selesai: **Ctrl+C**.

**Jika bermasalah:** coba perintah yang sama sekali lagi → lihat tabel G → `pnpm local:restore backups\data-<waktu> --yes`. Jangan hapus database dulu.

**Di PC pengembangan:** `pnpm local:backup` (backup), `pnpm local:package` (paket pindahan), `pnpm local:admin` (admin baru).
