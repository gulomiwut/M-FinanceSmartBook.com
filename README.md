# M-Finance SmartBook 2.3 · Vercel + GitHub
**By Miwut | Pencatatan Keuangan UMKM**

Aplikasi menggunakan animasi 3D dan interface responsif versi sebelumnya, Vercel Functions, dan database PostgreSQL (misalnya Neon). Login di dalam SmartBook kini menggunakan username dan kata sandi. GitHub dan Vercel hanya digunakan untuk publikasi. Tidak diperlukan Google, Apple, maupun akun GitHub oleh pengguna UMKM.

## PERBAIKAN DEPLOYMENT WEBSITE ANDA (PENTING)
Pada 22 Desember 2026, website https://m-finance-smartbookcom.vercel.app/ menampilkan HTML, tetapi endpoint API versi lama mengembalikan 404. Repository https://github.com/gulomiwut/M-Finance-SmartBook.com memperlihatkan file handler.mjs, app.mjs, db.mjs dan index.html di root, sementara folder api/, lib/, public/, package.json, dan vercel.json tidak terlihat. Aplikasi server tidak bisa berjalan jika struktur ini hilang.

Versi 2.3 menggunakan satu endpoint langsung `/api/smartbook`, tanpa rewrite wildcard. Setelah ekstrak ZIP, buka folder proyek di File Explorer dan drag **seluruh isi folder (termasuk folder api, lib, public, tests)** ke halaman **Add file → Upload files** di GitHub. Jangan buka setiap folder lalu upload file di dalamnya sebagai file root. Struktur repo yang benar:

```
M-Finance-SmartBook.com/
├── api/
│   └── smartbook.js
├── lib/
│   ├── app.mjs
│   └── db.mjs
├── public/
│   └── index.html
├── tests/
│   └── api-smoke.mjs
├── package.json
├── vercel.json
├── README.md
├── .gitignore
├── .env.example
├── local.mjs
└── rotate-admin.mjs
```

File lama yang terlanjur berada di root tidak perlu dihapus untuk memperbaiki deploy ini; vercel.json membuat Vercel menayangkan folder public dan menjalankan fungsi api. Buka link Vercel, bukan GitHub Pages. Jika memakai GitHub Desktop, clone repo, salin isi folder ini ke dalam repo (pertahankan struktur), commit lalu push.

Di Vercel, Root Directory harus root repository, Framework Preset Other, Output Directory public, Node.js 24.x, dan DATABASE_URL harus tersedia dari Neon. Set PUBLIC_ORIGIN=https://m-finance-smartbookcom.vercel.app. Deploy commit versi 2.3.

### Verifikasi dua langkah
1. Buka https://m-finance-smartbookcom.vercel.app/api/smartbook?probe=function — jika tampil JSON dengan ok:true, function:smartbook, version:2.3, fungsi API sudah ter-deploy. Respons 404 berarti file api/smartbook.js masih belum dipublikasikan.
2. Buka https://m-finance-smartbookcom.vercel.app/api/smartbook — jika JSON berisi database:connected, login sudah siap. Jika tampil pesan konfigurasi, isi Environment Variables sesuai pesannya dan redeploy.

## 1. Login administrator atau pendaftaran UMKM
- Pilih **Akses Administrator** atau jenis akun Administrator pada halaman masuk. Gunakan username dan sandi admin yang telah dikonfigurasi pemilik deployment.
- Pengguna UMKM wajib pilih **Buat Akun**, lengkapi data usaha, username dan sandi pribadi, lalu masuk dengan akun UMKM. Lisensi aktif tetap menjadi syarat akses ruang kerja. Admin dapat menerbitkan lisensi.
- Setelah berhasil masuk sebagai admin, buka **Pengaturan → Akun & keamanan**. Masukkan sandi saat ini, sandi baru dan konfirmasi. Sandi baru langsung berlaku; sesi lama pada perangkat lain dicabut. Username dapat diubah bila diperlukan.
- Tidak ada kata sandi admin bawaan di HTML atau JavaScript publik. Jangan sertakan kredensial pada GitHub.

## 2. Lupa sandi admin? Pulihkan melalui Vercel
Cara ini hanya dapat dilakukan pemilik proyek Vercel yang memiliki hak untuk mengatur Environment Variables. Tidak perlu menghapus database atau akun UMKM.

1. Pastikan Anda mengunggah **versi 2.3** ini ke repository GitHub yang terhubung ke Vercel. Pastikan file `public/index.html`, `lib/app.mjs`, `lib/db.mjs`, `api/smartbook.js` dan `vercel.json` diperbarui dari ZIP yang sama.
2. Buka Project Vercel → Settings → Environment Variables → Production. Pertahankan DATABASE_URL lama. Pastikan PUBLIC_ORIGIN sesuai domain produksi.
3. Buat atau edit variabel berikut:

| Nama | Nilai |
| --- | --- |
| ADMIN_USERNAME | Miwut (atau username admin yang ingin dipakai) |
| ADMIN_PASSWORD | Sandi baru pilihan Anda (minimal 12 karakter, harus ada huruf dan angka) |
| ADMIN_RESET_VERSION | 1 untuk pemulihan pertama; naikkan menjadi 2, 3, dan seterusnya pada pemulihan berikutnya |

4. Buat deployment produksi baru berdasarkan kode versi terbaru. Perubahan Environment Variables Vercel hanya berlaku pada deployment baru.
5. Buka alamat website produksi. Warna hijau pada status server menandakan API dan database dapat dihubungi. Pada permintaan API pertama, server akan mengatur sandi berdasarkan nilai recovery dan mencabut seluruh sesi lama admin; akun, transaksi, lisensi, dan ruang kerja tidak dihapus.
6. Pilih Administrator dan masuk dengan username dan sandi yang baru Anda pasang. Jika menampilkan pesan username sudah digunakan akun UMKM lain, gunakan username admin unik. Jika ingin pemulihan lagi, naikkan ADMIN_RESET_VERSION melebihi versi reset tertinggi yang sudah dipakai. Nomor reset yang sama atau lebih lama tidak akan menimpa sandi yang sudah diganti di website.
7. Setelah berhasil, ganti sandi dari Pengaturan → Akun & keamanan, terutama jika sandi awal pernah dibagikan melalui chat. Jangan menaikkan nomor reset kecuali memang memulihkan lagi.

## 3. Jika belum deploy: unggah GitHub
1. Ekstrak ZIP dan buka folder `M-Finance-SmartBook-Vercel`.
2. Buat repository di https://github.com/new (disarankan Private).
3. Unggah **isi folder** ke root repository, jangan unggah ZIP sebagai satu-satunya file. Pastikan `package.json`, `vercel.json`, folder `api/`, `lib/`, dan `public/` tersedia.
4. Jangan unggah file `.env.local`, kredensial database atau kata sandi. Gunakan `.gitignore` yang disediakan.

## 4. Deploy melalui Vercel
1. Masuk ke https://vercel.com/new/import dengan akun GitHub dan import repository.
2. Framework Preset **Other**, Node.js **24.x**, Root Directory lokasi package.json, output **public**, install command default `npm install`. Tidak perlu build frontend.
3. Hubungkan database Neon melalui Marketplace/Storage Vercel. Gunakan database persisten dengan koneksi pooled PostgreSQL dan TLS. Jika integrasi memberi variabel lain, atur DATABASE_URL ke nilai string koneksi tersebut secara rahasia.
4. Di project Settings → Environment Variables → Production, atur:

| Variabel | Isi |
| --- | --- |
| DATABASE_URL | String koneksi PostgreSQL pooled (rahasia) |
| PUBLIC_ORIGIN | https://m-finance-smartbookcom.vercel.app (atau domain produksi asli jika diganti) |
| ADMIN_USERNAME | Miwut |
| ADMIN_PASSWORD | Kata sandi yang dipilih, hanya di Vercel |
| ADMIN_RESET_VERSION | 0 pada database baru; 1 atau lebih tinggi saat pemulihan admin |

5. Deploy/redeploy produksi. Buka domain produksi, bukan URL preview. Jangan menggunakan database yang sama untuk pengujian preview dan production.
6. Bila database masih kosong, aplikasi membuat tabel dan admin awal otomatis lewat API pertama.
7. Variabel GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET dan kredensial Apple tidak diperlukan lagi; hapus variabel lama bila tidak digunakan oleh proyek lain.

## 5. Pemecahan masalah
- **Server belum siap**: periksa DATABASE_URL, koneksi database dan konfigurasi ADMIN_PASSWORD saat inisialisasi. Periksa function logs pada Vercel.
- **Alamat aplikasi berbeda dari PUBLIC_ORIGIN**: pastikan domain yang Anda buka persis sama dengan nilai PUBLIC_ORIGIN (contoh `https://nama-proyek.vercel.app`), kemudian redeploy.
- **Username, jenis akun, atau sandi tidak sesuai**: pilih Administrator serta masukkan username yang benar. Jika sandi tidak diketahui, ikuti reset di bagian 2.
- **API Vercel belum ter-deploy (404)**: periksa folder api/ beserta file smartbook.js, lib/, public/, package.json dan vercel.json. Ikuti pemeriksaan endpoint langsung di awal dokumen.
- Jangan menghapus database saat mengganti password admin. Data UMKM lama tetap disimpan. Akun sosial lama yang belum pernah memiliki sandi lokal tidak bisa otomatis masuk dengan metode baru; perlu pemulihan akun terpisah oleh pengelola.

## 6. Data lama dan pengujian lokal
Untuk memindahkan transaksi offline, ekspor backup JSON dari SmartBook offline lalu impor pada ruang kerja akun online yang sudah aktif. Aplikasi tidak memigrasi akun/lisensi offline secara otomatis.
- Pasang Node.js 24, jalankan npm install.
- Salin .env.example ke .env.local, isi DATABASE_URL dari **database uji**, PUBLIC_ORIGIN=http://localhost:8080, ADMIN_PASSWORD dalam tanda kutip, dan ADMIN_RESET_VERSION.
- Jalankan npm start dan buka http://localhost:8080.
- npm run check memeriksa sintaks. `node tests/api-smoke.mjs` menguji logika API dengan test double database in-memory.
- Pemilik database juga dapat menggunakan npm run rotate-admin untuk memulihkan sandi melalui koneksi database lokal. Simpan kredensial database di .env.local dan pastikan database target benar.

## 7. Status pengujian
Pengujian lokal melalui entry point api/smartbook.js dan URL query langsung berhasil: login admin, penggantian sandi, revokasi sesi, reset satu kali dari konfigurasi server, pencegahan reset versi lama, data tetap tersimpan, registrasi UMKM, kontrol akses dan lisensi, isolasi data, konflik versi, CSRF, dan logout.
Database PostgreSQL cloud, build/deploy produksi Vercel, dan pemeriksaan visual browser lintas perangkat belum diuji karena akses deployment/database asli belum tersedia. Sebelum menerima data usaha sungguhan, lakukan pengujian penuh, review keamanan, persiapan backup dan kebijakan privasi. Reset akun pengguna berbasis email, verifikasi email, pembayaran dan pemulihan akun sosial lama belum disediakan. Batas data workspace sekitar 4 MB. Vercel Hobby untuk penggunaan personal/nonkomersial; pilih paket yang sesuai jika dipakai secara komersial.

Referensi: https://vercel.com/docs/environment-variables/managing-environment-variables · https://vercel.com/docs/postgres · https://vercel.com/docs/git
