-- =====================================================================
-- Laundry Management System - Database Schema & Sample Data (MySQL)
-- Kompatibel dengan MySQL 5.7+ / MySQL 8.0+ / MariaDB 10.4+ (XAMPP/Laragon)
-- =====================================================================

CREATE DATABASE IF NOT EXISTS `laundry_management`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `laundry_management`;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS `status_history`;
DROP TABLE IF EXISTS `payments`;
DROP TABLE IF EXISTS `expenses`;
DROP TABLE IF EXISTS `orders`;
DROP TABLE IF EXISTS `services`;
DROP TABLE IF EXISTS `customers`;
DROP TABLE IF EXISTS `users`;
SET FOREIGN_KEY_CHECKS = 1;

-- 1. Tabel Pengguna (Kepala Toko & Tukang Gosok / Pegawai)
-- Catatan: Akun dibuat pada kunjungan pertama melalui formulir Setup Awal
-- di login.php agar kata sandi langsung di-hash aman dengan password_hash().
CREATE TABLE `users` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(120) NOT NULL,
  `username` VARCHAR(60) NOT NULL,
  `email` VARCHAR(150) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `role` ENUM('kepala_toko', 'pegawai') NOT NULL DEFAULT 'pegawai',
  `phone` VARCHAR(30) NOT NULL DEFAULT '',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_username` (`username`),
  UNIQUE KEY `uq_users_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Tabel Pelanggan
CREATE TABLE `customers` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `customer_code` VARCHAR(20) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `phone` VARCHAR(30) NOT NULL,
  `address` TEXT NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_customers_code` (`customer_code`),
  KEY `idx_customers_name` (`name`),
  KEY `idx_customers_phone` (`phone`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Tabel Layanan Laundry
CREATE TABLE `services` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(120) NOT NULL,
  `category` VARCHAR(60) NOT NULL DEFAULT 'Kiloan',
  `unit_type` ENUM('kg', 'pcs', 'pasang') NOT NULL DEFAULT 'kg',
  `price_per_kg` INT UNSIGNED NOT NULL,
  `estimated_hours` INT UNSIGNED NOT NULL DEFAULT 48,
  `description` VARCHAR(255) NOT NULL DEFAULT '',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_services_name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Tabel Pesanan Laundry
CREATE TABLE `orders` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `order_number` VARCHAR(30) NOT NULL,
  `customer_id` INT UNSIGNED NULL,
  `customer_code_snapshot` VARCHAR(20) NOT NULL DEFAULT '',
  `customer_name_snapshot` VARCHAR(120) NOT NULL DEFAULT '',
  `customer_phone_snapshot` VARCHAR(30) NOT NULL DEFAULT '',
  `customer_address_snapshot` TEXT NULL,
  `service_id` INT UNSIGNED NOT NULL,
  `created_by` INT UNSIGNED NULL,
  `entry_date` DATETIME NOT NULL,
  `estimated_finish_date` DATETIME NOT NULL,
  `weight_kg` DECIMAL(6,2) NOT NULL,
  `price_per_kg` INT UNSIGNED NOT NULL,
  `total_amount` INT UNSIGNED NOT NULL,
  `status` ENUM('Cuci', 'Gosok', 'Selesai', 'Dibatalkan') NOT NULL DEFAULT 'Cuci',
  `notes` TEXT NOT NULL,
  `cancel_request_status` ENUM('None', 'Pending', 'Approved', 'Rejected') NOT NULL DEFAULT 'None',
  `cancel_reason` TEXT NULL,
  `cancel_requested_by` INT UNSIGNED NULL,
  `cancel_requested_by_name` VARCHAR(120) NOT NULL DEFAULT '',
  `cancel_requested_at` DATETIME NULL,
  `cancel_reviewed_by_name` VARCHAR(120) NOT NULL DEFAULT '',
  `cancel_review_note` VARCHAR(255) NOT NULL DEFAULT '',
  `cancel_reviewed_at` DATETIME NULL,
  `customer_notified` TINYINT(1) NOT NULL DEFAULT 0,
  `customer_notified_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_orders_number` (`order_number`),
  KEY `idx_orders_entry_date` (`entry_date`),
  KEY `idx_orders_status` (`status`),
  KEY `idx_orders_customer` (`customer_id`),
  CONSTRAINT `fk_orders_customer` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_orders_service` FOREIGN KEY (`service_id`) REFERENCES `services` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_orders_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Tabel Pembayaran
CREATE TABLE `payments` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `order_id` INT UNSIGNED NOT NULL,
  `amount` INT UNSIGNED NOT NULL,
  `payment_method` ENUM('Tunai', 'QRIS', 'Transfer Bank') NOT NULL DEFAULT 'Tunai',
  `payment_status` ENUM('Lunas', 'Belum Lunas') NOT NULL DEFAULT 'Lunas',
  `paid_at` DATETIME NULL,
  `recorded_by` INT UNSIGNED NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_payments_order` (`order_id`),
  CONSTRAINT `fk_payments_order` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_payments_user` FOREIGN KEY (`recorded_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Tabel Pengeluaran Operasional
CREATE TABLE `expenses` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `title` VARCHAR(160) NOT NULL,
  `category` VARCHAR(80) NOT NULL,
  `amount` INT UNSIGNED NOT NULL,
  `expense_date` DATE NOT NULL,
  `notes` TEXT NOT NULL,
  `recorded_by` INT UNSIGNED NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_expenses_date` (`expense_date`),
  CONSTRAINT `fk_expenses_user` FOREIGN KEY (`recorded_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Tabel Riwayat Perubahan Status Pengerjaan
CREATE TABLE `status_history` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `order_id` INT UNSIGNED NOT NULL,
  `previous_status` ENUM('Cuci', 'Gosok', 'Selesai', 'Dibatalkan') NULL,
  `new_status` ENUM('Cuci', 'Gosok', 'Selesai', 'Dibatalkan') NOT NULL,
  `changed_by` INT UNSIGNED NULL,
  `changed_by_name` VARCHAR(120) NOT NULL,
  `notes` VARCHAR(255) NOT NULL DEFAULT '',
  `changed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_status_history_order` (`order_id`),
  KEY `idx_status_history_changed_at` (`changed_at`),
  CONSTRAINT `fk_status_history_order` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_status_history_user` FOREIGN KEY (`changed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- DATA CONTOH REALISTIS (Tanggal relatif terhadap tanggal import)
-- =====================================================================

INSERT INTO `services` (`id`, `name`, `category`, `unit_type`, `price_per_kg`, `estimated_hours`, `description`, `is_active`) VALUES
(1,  'Cuci Komplit Reguler',            'Kiloan',       'kg',     25000, 48, 'Cuci bersih, pengeringan, setrika uap rapi, dan parfum', 1),
(2,  'Cuci Komplit Ekspres',            'Kiloan',       'kg',     38000, 24, 'Layanan kilat 24 jam cuci bersih dan setrika uap', 1),
(3,  'Cuci Kering Lipat',               'Kiloan',       'kg',     18000, 24, 'Cuci bersih, pengeringan higienis, dan lipat rapi', 1),
(4,  'Setrika Saja',                    'Kiloan',       'kg',     16000, 24, 'Setrika uap halus dengan pelicin pakaian', 1),
(5,  'Bedcover & Selimut',              'Kiloan',       'kg',     50000, 48, 'Pencucian khusus ukuran besar dengan anti-tungau', 1),
(6,  'Karpet Kecil / Sajadah',          'Karpet',       'pcs',    35000, 72, 'Cuci bersih satuan karpet kecil, keset tebal, atau sajadah', 1),
(7,  'Karpet Standar (Ruang Tamu)',     'Karpet',       'pcs',    65000, 72, 'Cuci & vakum karpet ruang tamu ukuran standar', 1),
(8,  'Karpet Besar / Tebal',            'Karpet',       'pcs',    95000, 72, 'Cuci mendalam karpet bulu tebal atau ukuran jumbo anti-jamur', 1),
(9,  'Cuci Tas Harian / Ransel',        'Tas & Sepatu', 'pcs',    35000, 48, 'Cuci satuan tas ransel, tas sekolah, atau selempang', 1),
(10, 'Cuci Tas Besar / Koper Kain',     'Tas & Sepatu', 'pcs',    60000, 72, 'Cuci & perawatan tas gunung, travel bag, atau koper kain', 1),
(11, 'Cuci Sepatu Reguler / Sneakers',  'Tas & Sepatu', 'pasang', 35000, 48, 'Pembersihan menyeluruh sepatu kanvas, sneakers, dan olahraga', 1),
(12, 'Cuci Sepatu Deep Clean / Boots',  'Tas & Sepatu', 'pasang', 55000, 72, 'Perawatan detail sepatu kulit, suede, atau boots beserta deodorizer', 1),
(13, 'Gorden Kecil',                    'Gorden',       'pcs',    25000, 48, 'Cuci & setrika uap gorden jendela kecil / vitrase ringan', 1),
(14, 'Gorden Pendek',                   'Gorden',       'pcs',    30000, 48, 'Cuci & setrika uap gorden ukuran pendek', 1),
(15, 'Gorden Panjang',                  'Gorden',       'pcs',    45000, 48, 'Cuci & setrika uap gorden panjang sebatas lantai', 1),
(16, 'Gorden Besar',                    'Gorden',       'pcs',    55000, 72, 'Cuci gorden kain tebal / blackout ukuran lebar & besar', 1),
(17, 'Boneka Kecil',                    'Boneka',       'pcs',    15000, 48, 'Cuci higienis boneka ukuran kecil (< 30 cm) + pengeringan lembut', 1),
(18, 'Boneka Pendek',                   'Boneka',       'pcs',    25000, 48, 'Cuci higienis boneka ukuran sedang / pendek (30-50 cm)', 1),
(19, 'Boneka Panjang',                  'Boneka',       'pcs',    35000, 48, 'Cuci higienis boneka panjang / guling karakter (> 50 cm)', 1),
(20, 'Boneka Besar',                    'Boneka',       'pcs',    45000, 72, 'Cuci boneka ukuran jumbo (> 75 cm) dengan anti-tungau', 1);

INSERT INTO `customers` (`id`, `customer_code`, `name`, `phone`, `address`, `created_at`) VALUES
(1, 'PLG-001', 'Siti Aminah', '0812-3456-7890', 'Jl. Merdeka No. 14, Menteng', DATE_SUB(NOW(), INTERVAL 25 DAY)),
(2, 'PLG-002', 'Andi Wijaya', '0813-9876-5432', 'Jl. Sudirman Kav. 22, Kebayoran Baru', DATE_SUB(NOW(), INTERVAL 23 DAY)),
(3, 'PLG-003', 'Dewi Lestari', '0856-7712-3344', 'Perum Permata Hijau Blok C4 No. 8', DATE_SUB(NOW(), INTERVAL 20 DAY)),
(4, 'PLG-004', 'Rizky Pratama', '0819-2233-4455', 'Jl. Kemang Timur No. 45', DATE_SUB(NOW(), INTERVAL 18 DAY)),
(5, 'PLG-005', 'Nadia Kusuma', '0878-5566-1199', 'Apartemen Senopati Suite Tower B Lt. 12', DATE_SUB(NOW(), INTERVAL 15 DAY)),
(6, 'PLG-006', 'Hendra Gunawan', '0811-6677-8899', 'Jl. Dharmawangsa VIII No. 19', DATE_SUB(NOW(), INTERVAL 12 DAY)),
(7, 'PLG-007', 'Putri Maharani', '0821-3344-9900', 'Jl. Cipete Raya No. 72', DATE_SUB(NOW(), INTERVAL 9 DAY)),
(8, 'PLG-008', 'Fajar Nugroho', '0852-9011-2233', 'Komplek Taman Aries Blok E2 No. 5', DATE_SUB(NOW(), INTERVAL 6 DAY));

-- Pesanan hari ini & 60 hari terakhir
INSERT INTO `orders` (`id`, `order_number`, `customer_id`, `service_id`, `created_by`, `entry_date`, `estimated_finish_date`, `weight_kg`, `price_per_kg`, `total_amount`, `status`, `notes`, `created_at`, `updated_at`) VALUES
(1,  CONCAT('LND-', DATE_FORMAT(CURDATE(), '%Y%m%d'), '-001'), 1, 1, NULL, CONCAT(CURDATE(), ' 08:15:00'), DATE_ADD(CONCAT(CURDATE(), ' 08:15:00'), INTERVAL 48 HOUR), 5.50, 25000, 137500, 'Selesai', 'Pisahkan kemeja putih, pewangi lavender', CONCAT(CURDATE(), ' 08:15:00'), CONCAT(CURDATE(), ' 13:20:00')),
(2,  CONCAT('LND-', DATE_FORMAT(CURDATE(), '%Y%m%d'), '-002'), 2, 2, NULL, CONCAT(CURDATE(), ' 08:45:00'), DATE_ADD(CONCAT(CURDATE(), ' 08:45:00'), INTERVAL 24 HOUR), 4.00, 38000, 152000, 'Gosok', 'Ambil sore ini jam 17.00', CONCAT(CURDATE(), ' 08:45:00'), CONCAT(CURDATE(), ' 11:30:00')),
(3,  CONCAT('LND-', DATE_FORMAT(CURDATE(), '%Y%m%d'), '-003'), 3, 1, NULL, CONCAT(CURDATE(), ' 09:20:00'), DATE_ADD(CONCAT(CURDATE(), ' 09:20:00'), INTERVAL 48 HOUR), 7.20, 25000, 180000, 'Cuci', 'Banyak pakaian anak, gunakan deterjen lembut', CONCAT(CURDATE(), ' 09:20:00'), CONCAT(CURDATE(), ' 09:20:00')),
(4,  CONCAT('LND-', DATE_FORMAT(CURDATE(), '%Y%m%d'), '-004'), 4, 5, NULL, CONCAT(CURDATE(), ' 10:05:00'), DATE_ADD(CONCAT(CURDATE(), ' 10:05:00'), INTERVAL 48 HOUR), 3.50, 50000, 175000, 'Cuci', '2 bedcover king size', CONCAT(CURDATE(), ' 10:05:00'), CONCAT(CURDATE(), ' 10:05:00')),
(5,  CONCAT('LND-', DATE_FORMAT(CURDATE(), '%Y%m%d'), '-005'), 5, 4, NULL, CONCAT(CURDATE(), ' 11:10:00'), DATE_ADD(CONCAT(CURDATE(), ' 11:10:00'), INTERVAL 24 HOUR), 4.50, 16000, 72000, 'Gosok', 'Setrika lipat rapi untuk perjalanan dinas', CONCAT(CURDATE(), ' 11:10:00'), CONCAT(CURDATE(), ' 12:40:00')),

(6,  CONCAT('LND-', DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), '%Y%m%d'), '-001'), 6, 1, NULL, CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 09:30:00'), DATE_ADD(CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 09:30:00'), INTERVAL 48 HOUR), 6.00, 25000, 150000, 'Selesai', 'Pakaian kerja harian', CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 09:30:00'), CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 16:00:00')),
(7,  CONCAT('LND-', DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), '%Y%m%d'), '-002'), 7, 2, NULL, CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 13:15:00'), DATE_ADD(CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 13:15:00'), INTERVAL 24 HOUR), 3.00, 38000, 114000, 'Selesai', 'Ekspres selesai tepat waktu', CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 13:15:00'), CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 18:10:00')),
(8,  CONCAT('LND-', DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), '%Y%m%d'), '-003'), 8, 3, NULL, CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 16:00:00'), DATE_ADD(CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 16:00:00'), INTERVAL 24 HOUR), 8.50, 18000, 153000, 'Gosok', 'Sprei dan handuk', CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 16:00:00'), CONCAT(CURDATE(), ' 08:30:00')),

(9,  CONCAT('LND-', DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 2 DAY), '%Y%m%d'), '-001'), 1, 1, NULL, CONCAT(DATE_SUB(CURDATE(), INTERVAL 2 DAY), ' 10:20:00'), DATE_ADD(CONCAT(DATE_SUB(CURDATE(), INTERVAL 2 DAY), ' 10:20:00'), INTERVAL 48 HOUR), 4.80, 25000, 120000, 'Selesai', '', CONCAT(DATE_SUB(CURDATE(), INTERVAL 2 DAY), ' 10:20:00'), CONCAT(DATE_SUB(CURDATE(), INTERVAL 2 DAY), ' 16:40:00')),
(10, CONCAT('LND-', DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 2 DAY), '%Y%m%d'), '-002'), 3, 5, NULL, CONCAT(DATE_SUB(CURDATE(), INTERVAL 2 DAY), ' 14:40:00'), DATE_ADD(CONCAT(DATE_SUB(CURDATE(), INTERVAL 2 DAY), ' 14:40:00'), INTERVAL 48 HOUR), 5.00, 50000, 250000, 'Selesai', 'Selimut tebal', CONCAT(DATE_SUB(CURDATE(), INTERVAL 2 DAY), ' 14:40:00'), CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 10:00:00')),
(11, CONCAT('LND-', DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 3 DAY), '%Y%m%d'), '-001'), 2, 1, NULL, CONCAT(DATE_SUB(CURDATE(), INTERVAL 3 DAY), ' 09:10:00'), DATE_ADD(CONCAT(DATE_SUB(CURDATE(), INTERVAL 3 DAY), ' 09:10:00'), INTERVAL 48 HOUR), 6.50, 25000, 162500, 'Selesai', '', CONCAT(DATE_SUB(CURDATE(), INTERVAL 3 DAY), ' 09:10:00'), CONCAT(DATE_SUB(CURDATE(), INTERVAL 3 DAY), ' 15:30:00')),
(12, CONCAT('LND-', DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 4 DAY), '%Y%m%d'), '-001'), 4, 2, NULL, CONCAT(DATE_SUB(CURDATE(), INTERVAL 4 DAY), ' 11:35:00'), DATE_ADD(CONCAT(DATE_SUB(CURDATE(), INTERVAL 4 DAY), ' 11:35:00'), INTERVAL 24 HOUR), 4.20, 38000, 159600, 'Selesai', 'Butuh cepat', CONCAT(DATE_SUB(CURDATE(), INTERVAL 4 DAY), ' 11:35:00'), CONCAT(DATE_SUB(CURDATE(), INTERVAL 4 DAY), ' 17:15:00')),
(13, CONCAT('LND-', DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 5 DAY), '%Y%m%d'), '-001'), 5, 1, NULL, CONCAT(DATE_SUB(CURDATE(), INTERVAL 5 DAY), ' 15:05:00'), DATE_ADD(CONCAT(DATE_SUB(CURDATE(), INTERVAL 5 DAY), ' 15:05:00'), INTERVAL 48 HOUR), 9.00, 25000, 225000, 'Selesai', 'Cucian mingguan keluarga', CONCAT(DATE_SUB(CURDATE(), INTERVAL 5 DAY), ' 15:05:00'), CONCAT(DATE_SUB(CURDATE(), INTERVAL 4 DAY), ' 14:00:00')),
(14, CONCAT('LND-', DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 6 DAY), '%Y%m%d'), '-001'), 6, 3, NULL, CONCAT(DATE_SUB(CURDATE(), INTERVAL 6 DAY), ' 10:50:00'), DATE_ADD(CONCAT(DATE_SUB(CURDATE(), INTERVAL 6 DAY), ' 10:50:00'), INTERVAL 24 HOUR), 7.50, 18000, 135000, 'Selesai', '', CONCAT(DATE_SUB(CURDATE(), INTERVAL 6 DAY), ' 10:50:00'), CONCAT(DATE_SUB(CURDATE(), INTERVAL 6 DAY), ' 17:00:00')),
(15, CONCAT('LND-', DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 12 DAY), '%Y%m%d'), '-001'), 7, 1, NULL, CONCAT(DATE_SUB(CURDATE(), INTERVAL 12 DAY), ' 09:00:00'), DATE_ADD(CONCAT(DATE_SUB(CURDATE(), INTERVAL 12 DAY), ' 09:00:00'), INTERVAL 48 HOUR), 10.00, 25000, 250000, 'Selesai', 'Pesanan rutin bulanan', CONCAT(DATE_SUB(CURDATE(), INTERVAL 12 DAY), ' 09:00:00'), CONCAT(DATE_SUB(CURDATE(), INTERVAL 11 DAY), ' 16:00:00')),
(16, CONCAT('LND-', DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 18 DAY), '%Y%m%d'), '-001'), 8, 5, NULL, CONCAT(DATE_SUB(CURDATE(), INTERVAL 18 DAY), ' 14:00:00'), DATE_ADD(CONCAT(DATE_SUB(CURDATE(), INTERVAL 18 DAY), ' 14:00:00'), INTERVAL 48 HOUR), 6.00, 50000, 300000, 'Selesai', '', CONCAT(DATE_SUB(CURDATE(), INTERVAL 18 DAY), ' 14:00:00'), CONCAT(DATE_SUB(CURDATE(), INTERVAL 17 DAY), ' 12:00:00')),
(17, CONCAT('LND-', DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 35 DAY), '%Y%m%d'), '-001'), 2, 1, NULL, CONCAT(DATE_SUB(CURDATE(), INTERVAL 35 DAY), ' 10:00:00'), DATE_ADD(CONCAT(DATE_SUB(CURDATE(), INTERVAL 35 DAY), ' 10:00:00'), INTERVAL 48 HOUR), 12.00, 25000, 300000, 'Selesai', 'Paket keluarga bulan lalu', CONCAT(DATE_SUB(CURDATE(), INTERVAL 35 DAY), ' 10:00:00'), CONCAT(DATE_SUB(CURDATE(), INTERVAL 34 DAY), ' 15:00:00')),
(18, CONCAT('LND-', DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 65 DAY), '%Y%m%d'), '-001'), 4, 2, NULL, CONCAT(DATE_SUB(CURDATE(), INTERVAL 65 DAY), ' 11:00:00'), DATE_ADD(CONCAT(DATE_SUB(CURDATE(), INTERVAL 65 DAY), ' 11:00:00'), INTERVAL 24 HOUR), 8.00, 38000, 304000, 'Selesai', '', CONCAT(DATE_SUB(CURDATE(), INTERVAL 65 DAY), ' 11:00:00'), CONCAT(DATE_SUB(CURDATE(), INTERVAL 64 DAY), ' 15:00:00'));

UPDATE `orders` o
JOIN `customers` c ON c.id = o.customer_id
SET o.customer_code_snapshot = c.customer_code,
    o.customer_name_snapshot = c.name,
    o.customer_phone_snapshot = c.phone,
    o.customer_address_snapshot = c.address;

INSERT INTO `payments` (`order_id`, `amount`, `payment_method`, `payment_status`, `paid_at`, `recorded_by`) VALUES
(1,  137500, 'QRIS',          'Lunas',       CONCAT(CURDATE(), ' 08:15:00'), NULL),
(2,  152000, 'Tunai',         'Lunas',       CONCAT(CURDATE(), ' 08:45:00'), NULL),
(3,  180000, 'Transfer Bank', 'Lunas',       CONCAT(CURDATE(), ' 09:20:00'), NULL),
(4,  175000, 'QRIS',          'Belum Lunas', NULL,                          NULL),
(5,  72000,  'Tunai',         'Lunas',       CONCAT(CURDATE(), ' 11:10:00'), NULL),
(6,  150000, 'QRIS',          'Lunas',       CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 09:30:00'), NULL),
(7,  114000, 'Tunai',         'Lunas',       CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 13:15:00'), NULL),
(8,  153000, 'Transfer Bank', 'Lunas',       CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 16:00:00'), NULL),
(9,  120000, 'Tunai',         'Lunas',       CONCAT(DATE_SUB(CURDATE(), INTERVAL 2 DAY), ' 10:20:00'), NULL),
(10, 250000, 'QRIS',          'Lunas',       CONCAT(DATE_SUB(CURDATE(), INTERVAL 2 DAY), ' 14:40:00'), NULL),
(11, 162500, 'QRIS',          'Lunas',       CONCAT(DATE_SUB(CURDATE(), INTERVAL 3 DAY), ' 09:10:00'), NULL),
(12, 159600, 'Tunai',         'Lunas',       CONCAT(DATE_SUB(CURDATE(), INTERVAL 4 DAY), ' 11:35:00'), NULL),
(13, 225000, 'Transfer Bank', 'Lunas',       CONCAT(DATE_SUB(CURDATE(), INTERVAL 5 DAY), ' 15:05:00'), NULL),
(14, 135000, 'Tunai',         'Lunas',       CONCAT(DATE_SUB(CURDATE(), INTERVAL 6 DAY), ' 10:50:00'), NULL),
(15, 250000, 'Transfer Bank', 'Lunas',       CONCAT(DATE_SUB(CURDATE(), INTERVAL 12 DAY), ' 09:00:00'), NULL),
(16, 300000, 'QRIS',          'Lunas',       CONCAT(DATE_SUB(CURDATE(), INTERVAL 18 DAY), ' 14:00:00'), NULL),
(17, 300000, 'Tunai',         'Lunas',       CONCAT(DATE_SUB(CURDATE(), INTERVAL 35 DAY), ' 10:00:00'), NULL),
(18, 304000, 'Transfer Bank', 'Lunas',       CONCAT(DATE_SUB(CURDATE(), INTERVAL 65 DAY), ' 11:00:00'), NULL);

INSERT INTO `status_history` (`order_id`, `previous_status`, `new_status`, `changed_by`, `changed_by_name`, `notes`, `changed_at`) VALUES
(1, NULL,    'Cuci',    NULL, 'Budi Santoso', 'Pesanan diterima dan masuk tahap pencucian', CONCAT(CURDATE(), ' 08:15:00')),
(1, 'Cuci',  'Gosok',   NULL, 'Ratna Sari',   'Cucian selesai dikeringkan, lanjut setrika uap', CONCAT(CURDATE(), ' 11:00:00')),
(1, 'Gosok', 'Selesai', NULL, 'Ratna Sari',   'Pakaian rapi, dikemas dan siap diambil pelanggan', CONCAT(CURDATE(), ' 13:20:00')),
(2, NULL,    'Cuci',    NULL, 'Budi Santoso', 'Pesanan ekspres masuk pencucian', CONCAT(CURDATE(), ' 08:45:00')),
(2, 'Cuci',  'Gosok',   NULL, 'Ratna Sari',   'Sedang proses setrika uap', CONCAT(CURDATE(), ' 11:30:00')),
(3, NULL,    'Cuci',    NULL, 'Budi Santoso', 'Pesanan diterima dan masuk antrean cuci', CONCAT(CURDATE(), ' 09:20:00')),
(4, NULL,    'Cuci',    NULL, 'Budi Santoso', 'Bedcover masuk mesin kapasitas besar', CONCAT(CURDATE(), ' 10:05:00')),
(5, NULL,    'Cuci',    NULL, 'Budi Santoso', 'Pesanan diterima', CONCAT(CURDATE(), ' 11:10:00')),
(5, 'Cuci',  'Gosok',   NULL, 'Ratna Sari',   'Masuk antrean setrika uap', CONCAT(CURDATE(), ' 12:40:00')),
(6, NULL,    'Cuci',    NULL, 'Budi Santoso', 'Pesanan diterima', CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 09:30:00')),
(6, 'Cuci',  'Gosok',   NULL, 'Ratna Sari',   'Proses setrika', CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 13:00:00')),
(6, 'Gosok', 'Selesai', NULL, 'Ratna Sari',   'Selesai dikemas', CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 16:00:00')),
(7, NULL,    'Cuci',    NULL, 'Budi Santoso', 'Pesanan ekspres diterima', CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 13:15:00')),
(7, 'Gosok', 'Selesai', NULL, 'Ratna Sari',   'Selesai tepat waktu', CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 18:10:00')),
(8, NULL,    'Cuci',    NULL, 'Budi Santoso', 'Sprei dan handuk masuk cuci', CONCAT(DATE_SUB(CURDATE(), INTERVAL 1 DAY), ' 16:00:00')),
(8, 'Cuci',  'Gosok',   NULL, 'Ratna Sari',   'Lanjut setrika & lipat', CONCAT(CURDATE(), ' 08:30:00'));

INSERT INTO `expenses` (`title`, `category`, `amount`, `expense_date`, `notes`, `recorded_by`) VALUES
('Pembelian Deterjen Cair 20L & Pelembut', 'Deterjen & Pewangi', 185000, CURDATE(), 'Stok sabun cuci utama mingguan', NULL),
('Parfum Laundry Sakura & Plastik Packing', 'Deterjen & Pewangi', 95000, DATE_SUB(CURDATE(), INTERVAL 2 DAY), 'Restok kemasan dan pewangi', NULL),
('Tagihan Listrik & Air PDAM', 'Listrik & Air', 420000, DATE_SUB(CURDATE(), INTERVAL 5 DAY), 'Pemakaian mesin pengering dan setrika uap', NULL),
('Servis Berkala Mesin Pengering #2', 'Perawatan Mesin', 175000, DATE_SUB(CURDATE(), INTERVAL 10 DAY), 'Pembersihan filter & belt', NULL),
('Gaji & Uang Makan Pegawai', 'Gaji Pegawai', 1250000, DATE_SUB(CURDATE(), INTERVAL 15 DAY), 'Pembayaran periode tengah bulan', NULL),
('Token Listrik Toko Bulan Lalu', 'Listrik & Air', 390000, DATE_SUB(CURDATE(), INTERVAL 34 DAY), 'Operasional bulanan', NULL);
