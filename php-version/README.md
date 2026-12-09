# Laundry Management System — Versi PHP & MySQL Lokal

Folder `php-version/` ini berisi **versi PHP native (PHP 8.0+) + MySQL (PDO)** yang siap langsung dijalankan di laptop lokal Anda menggunakan **XAMPP** atau **Laragon** tanpa perlu instal Node.js maupun Composer.

---

## Cara Menjalankan di Laptop (XAMPP)

1. **Unduh Proyek**
   - Unduh / export proyek ini, lalu salin isi folder **`php-version/`** ke folder `htdocs` XAMPP Anda, misalnya:
     ```
     C:\xampp\htdocs\laundry-system\
     ```
     *(Untuk Laragon, salin ke `C:\laragon\www\laundry-system\`)*

2. **Jalankan Apache & MySQL**
   - Buka **XAMPP Control Panel** lalu klik **Start** pada **Apache** dan **MySQL**.

3. **Import Database MySQL**
   - Buka browser dan kunjungi `http://localhost/phpmyadmin`.
   - Klik tab **Import** (atau buat database baru bernama `laundry_management` terlebih dahulu).
   - Pilih file **`database.sql`** yang ada di dalam folder `laundry-system`.
   - Klik **Go / Import**.
   - File `database.sql` otomatis membuat 7 tabel berelasi (`users`, `customers`, `services`, `orders`, `payments`, `expenses`, `status_history`) beserta **data contoh realistis** (tanggal relatif terhadap hari saat Anda melakukan import).

4. **Konfigurasi Database (Opsional)**
   - Secara default aplikasi memakai pengaturan standar XAMPP (`host: 127.0.0.1`, `user: root`, `password: kosong`, `db: laundry_management`).
   - Jika password MySQL laptop Anda berbeda, salin `.env.example` menjadi `.env` lalu isi sesuai konfigurasi MySQL Anda.

5. **Buka Aplikasi & Setup Awal Akun**
   - Kunjungi di browser Chrome:
     ```
     http://localhost/laundry-system/
     ```
   - Pada kunjungan pertama, sistem otomatis menampilkan halaman **Setup Awal Akun** (hanya muncul sekali saat tabel `users` masih kosong).
   - Isi kata sandi pilihan Anda untuk **Kepala Toko** (wajib) dan **Tukang Gosok / Pegawai** (opsional), lalu klik **Simpan Akun & Masuk Dashboard**.
   - Kata sandi otomatis di-hash aman menggunakan `password_hash()`.

---

## Daftar File & Fitur

| File | Fungsi | Hak Akses |
| :--- | :--- | :--- |
| `login.php` | Setup awal akun (1x) & halaman login | Publik |
| `dashboard.php` | Statistik harian, grafik Chart.js 7 hari, pesanan terbaru | Kepala Toko & Pegawai |
| `customers.php` | Tambah, edit, hapus, & cari data pelanggan | Kepala Toko |
| `create_order.php` | Catat pesanan baru, nomor otomatis, hitung harga otomatis | Kepala Toko |
| `orders.php` | Cari pesanan, filter status & tanggal, ubah status cepat | Kepala Toko & Pegawai |
| `order_detail.php` | Detail pesanan, cetak nota, update status, timeline riwayat | Kepala Toko & Pegawai |
| `edit_order.php` | Edit layanan, berat, harga, pembayaran, & catatan | Kepala Toko |
| `order_status.php` | Pemantauan visual progres 3 tahap (`Cuci` → `Gosok` → `Selesai`) | Kepala Toko & Pegawai |
| `operational_report.php` | Laporan operasional (Harian/Mingguan/Bulanan/Kustom) + PDF/Excel | Kepala Toko |
| `financial_report.php` | Laporan keuangan (Pendapatan, Pengeluaran, Laba/Rugi) + form pengeluaran | Kepala Toko |
| `export_report.php` | Unduh rekap operasional & keuangan format Excel (`.csv` UTF-8) | Kepala Toko |
| `database.sql` | Skema 7 tabel MySQL berelasi + data contoh | Import phpMyAdmin |

---

## Catatan Keamanan
- Seluruh kueri SQL memakai **PDO Prepared Statements** (`ATTR_EMULATE_PREPARES => false`).
- Seluruh form `POST` dilindungi **CSRF token**.
- Output HTML di-escape melalui helper `e()` (`htmlspecialchars`).
- Kata sandi di-hash menggunakan `password_hash()` dan diverifikasi dengan `password_verify()`.
- Akses folder `config/`, `includes/`, file `.env`, dan `database.sql` diblokir dari browser via `.htaccess`.
- File `export_report.php` menyaring formula CSV agar aman dibuka di Excel.
