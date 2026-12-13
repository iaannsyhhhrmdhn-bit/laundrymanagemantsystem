<?php
declare(strict_types=1);

/**
 * Loader ringan untuk file .env (opsional) tanpa library eksternal.
 */
function load_env_file(string $envPath): void
{
    if (!is_file($envPath) || !is_readable($envPath)) {
        return;
    }

    $lines = file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if ($lines === false) {
        return;
    }

    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === '' || str_starts_with($trimmed, '#')) {
            continue;
        }
        $pos = strpos($trimmed, '=');
        if ($pos === false) {
            continue;
        }
        $key = trim(substr($trimmed, 0, $pos));
        $val = trim(substr($trimmed, $pos + 1));
        if ($val !== '' && (($val[0] === '"' && str_ends_with($val, '"')) || ($val[0] === "'" && str_ends_with($val, "'")))) {
            $val = substr($val, 1, -1);
        }
        if ($key !== '' && getenv($key) === false) {
            putenv("{$key}={$val}");
            $_ENV[$key] = $val;
        }
    }
}

load_env_file(dirname(__DIR__) . '/.env');

$timezone = getenv('APP_TIMEZONE') ?: 'Asia/Jakarta';
date_default_timezone_set($timezone);

/**
 * Mengembalikan koneksi PDO MySQL tunggal (singleton).
 */
function get_db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $host = getenv('DB_HOST') ?: '127.0.0.1';
    $port = getenv('DB_PORT') ?: '3306';
    $name = getenv('DB_NAME') ?: 'laundry_management';
    $user = getenv('DB_USER') ?: 'root';
    $pass = getenv('DB_PASS');
    if ($pass === false) {
        $pass = '';
    }

    $dsn = "mysql:host={$host};port={$port};dbname={$name};charset=utf8mb4";

    try {
        $pdo = new PDO($dsn, $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);

        // Migrasi otomatis & aman untuk tabel orders pada database lama
        try {
            $cols = $pdo->query('SHOW COLUMNS FROM `orders`')->fetchAll();
            $hasSnapshot = false;
            $hasCancelCols = false;
            $hasNotifyCols = false;
            $statusHasCancelled = false;
            $customerIdNotNull = false;
            foreach ($cols as $col) {
                $field = (string) ($col['Field'] ?? '');
                if ($field === 'customer_name_snapshot') {
                    $hasSnapshot = true;
                }
                if ($field === 'cancel_request_status') {
                    $hasCancelCols = true;
                }
                if ($field === 'customer_notified') {
                    $hasNotifyCols = true;
                }
                if ($field === 'status' && str_contains((string) ($col['Type'] ?? ''), 'Dibatalkan')) {
                    $statusHasCancelled = true;
                }
                if ($field === 'customer_id' && strtoupper((string) ($col['Null'] ?? '')) === 'NO') {
                    $customerIdNotNull = true;
                }
            }
            if (!$hasSnapshot) {
                $pdo->exec(
                    "ALTER TABLE `orders`
                     ADD COLUMN `customer_code_snapshot` VARCHAR(20) NOT NULL DEFAULT '' AFTER `customer_id`,
                     ADD COLUMN `customer_name_snapshot` VARCHAR(120) NOT NULL DEFAULT '' AFTER `customer_code_snapshot`,
                     ADD COLUMN `customer_phone_snapshot` VARCHAR(30) NOT NULL DEFAULT '' AFTER `customer_name_snapshot`,
                     ADD COLUMN `customer_address_snapshot` TEXT NULL AFTER `customer_phone_snapshot`"
                );
                $pdo->exec(
                    "UPDATE `orders` o
                     LEFT JOIN `customers` c ON c.id = o.customer_id
                     SET o.customer_code_snapshot = COALESCE(c.customer_code, ''),
                         o.customer_name_snapshot = COALESCE(c.name, ''),
                         o.customer_phone_snapshot = COALESCE(c.phone, ''),
                         o.customer_address_snapshot = COALESCE(c.address, '')"
                );
            }
            if (!$statusHasCancelled) {
                $pdo->exec(
                    "ALTER TABLE `orders`
                     MODIFY `status` ENUM('Cuci', 'Gosok', 'Selesai', 'Dibatalkan') NOT NULL DEFAULT 'Cuci'"
                );
            }
            if (!$hasCancelCols) {
                $pdo->exec(
                    "ALTER TABLE `orders`
                     ADD COLUMN `cancel_request_status` ENUM('None', 'Pending', 'Approved', 'Rejected') NOT NULL DEFAULT 'None' AFTER `notes`,
                     ADD COLUMN `cancel_reason` TEXT NULL AFTER `cancel_request_status`,
                     ADD COLUMN `cancel_requested_by` INT UNSIGNED NULL AFTER `cancel_reason`,
                     ADD COLUMN `cancel_requested_by_name` VARCHAR(120) NOT NULL DEFAULT '' AFTER `cancel_requested_by`,
                     ADD COLUMN `cancel_requested_at` DATETIME NULL AFTER `cancel_requested_by_name`,
                     ADD COLUMN `cancel_reviewed_by_name` VARCHAR(120) NOT NULL DEFAULT '' AFTER `cancel_requested_at`,
                     ADD COLUMN `cancel_review_note` VARCHAR(255) NOT NULL DEFAULT '' AFTER `cancel_reviewed_by_name`,
                     ADD COLUMN `cancel_reviewed_at` DATETIME NULL AFTER `cancel_review_note`"
                );
            }
            if (!$hasNotifyCols) {
                $pdo->exec(
                    "ALTER TABLE `orders`
                     ADD COLUMN `customer_notified` TINYINT(1) NOT NULL DEFAULT 0 AFTER `cancel_reviewed_at`,
                     ADD COLUMN `customer_notified_at` DATETIME NULL AFTER `customer_notified`"
                );
            }

            // Migrasi ENUM status_history agar mendukung Dibatalkan
            $histCols = $pdo->query('SHOW COLUMNS FROM `status_history`')->fetchAll();
            $histHasCancelled = false;
            foreach ($histCols as $hc) {
                if (($hc['Field'] ?? '') === 'new_status' && str_contains((string) ($hc['Type'] ?? ''), 'Dibatalkan')) {
                    $histHasCancelled = true;
                }
            }
            if (!$histHasCancelled) {
                $pdo->exec(
                    "ALTER TABLE `status_history`
                     MODIFY `previous_status` ENUM('Cuci', 'Gosok', 'Selesai', 'Dibatalkan') NULL,
                     MODIFY `new_status` ENUM('Cuci', 'Gosok', 'Selesai', 'Dibatalkan') NOT NULL"
                );
            }

            // Migrasi kolom category & unit_type pada tabel services + pastikan 20 layanan tersedia
            $svcCols = $pdo->query('SHOW COLUMNS FROM `services`')->fetchAll();
            $hasCategory = false;
            foreach ($svcCols as $sc) {
                if (($sc['Field'] ?? '') === 'category') {
                    $hasCategory = true;
                }
            }
            if (!$hasCategory) {
                $pdo->exec(
                    "ALTER TABLE `services`
                     ADD COLUMN `category` VARCHAR(60) NOT NULL DEFAULT 'Kiloan' AFTER `name`,
                     ADD COLUMN `unit_type` ENUM('kg', 'pcs', 'pasang') NOT NULL DEFAULT 'kg' AFTER `category`"
                );
            }

            $builtInServices = [
                ['Cuci Komplit Reguler', 'Kiloan', 'kg', 25000, 48, 'Cuci bersih, pengeringan, setrika uap rapi, dan parfum'],
                ['Cuci Komplit Ekspres', 'Kiloan', 'kg', 38000, 24, 'Layanan kilat 24 jam cuci bersih dan setrika uap'],
                ['Cuci Kering Lipat', 'Kiloan', 'kg', 18000, 24, 'Cuci bersih, pengeringan higienis, dan lipat rapi'],
                ['Setrika Saja', 'Kiloan', 'kg', 16000, 24, 'Setrika uap halus dengan pelicin pakaian'],
                ['Bedcover & Selimut', 'Kiloan', 'kg', 50000, 48, 'Pencucian khusus ukuran besar dengan anti-tungau'],
                ['Karpet Kecil / Sajadah', 'Karpet', 'pcs', 35000, 72, 'Cuci bersih satuan karpet kecil, keset tebal, atau sajadah'],
                ['Karpet Standar (Ruang Tamu)', 'Karpet', 'pcs', 65000, 72, 'Cuci & vakum karpet ruang tamu ukuran standar'],
                ['Karpet Besar / Tebal', 'Karpet', 'pcs', 95000, 72, 'Cuci mendalam karpet bulu tebal atau ukuran jumbo anti-jamur'],
                ['Cuci Tas Harian / Ransel', 'Tas & Sepatu', 'pcs', 35000, 48, 'Cuci satuan tas ransel, tas sekolah, atau selempang'],
                ['Cuci Tas Besar / Koper Kain', 'Tas & Sepatu', 'pcs', 60000, 72, 'Cuci & perawatan tas gunung, travel bag, atau koper kain'],
                ['Cuci Sepatu Reguler / Sneakers', 'Tas & Sepatu', 'pasang', 35000, 48, 'Pembersihan menyeluruh sepatu kanvas, sneakers, dan olahraga'],
                ['Cuci Sepatu Deep Clean / Boots', 'Tas & Sepatu', 'pasang', 55000, 72, 'Perawatan detail sepatu kulit, suede, atau boots beserta deodorizer'],
                ['Gorden Kecil', 'Gorden', 'pcs', 25000, 48, 'Cuci & setrika uap gorden jendela kecil / vitrase ringan'],
                ['Gorden Pendek', 'Gorden', 'pcs', 30000, 48, 'Cuci & setrika uap gorden ukuran pendek'],
                ['Gorden Panjang', 'Gorden', 'pcs', 45000, 48, 'Cuci & setrika uap gorden panjang sebatas lantai'],
                ['Gorden Besar', 'Gorden', 'pcs', 55000, 72, 'Cuci gorden kain tebal / blackout ukuran lebar & besar'],
                ['Boneka Kecil', 'Boneka', 'pcs', 15000, 48, 'Cuci higienis boneka ukuran kecil (< 30 cm) + pengeringan lembut'],
                ['Boneka Pendek', 'Boneka', 'pcs', 25000, 48, 'Cuci higienis boneka ukuran sedang / pendek (30-50 cm)'],
                ['Boneka Panjang', 'Boneka', 'pcs', 35000, 48, 'Cuci higienis boneka panjang / guling karakter (> 50 cm)'],
                ['Boneka Besar', 'Boneka', 'pcs', 45000, 72, 'Cuci boneka ukuran jumbo (> 75 cm) dengan anti-tungau'],
            ];
            $insSvcStmt = $pdo->prepare(
                'INSERT IGNORE INTO `services` (`name`, `category`, `unit_type`, `price_per_kg`, `estimated_hours`, `description`, `is_active`)
                 VALUES (?, ?, ?, ?, ?, ?, 1)'
            );
            foreach ($builtInServices as $svcRow) {
                $insSvcStmt->execute($svcRow);
            }

            if ($customerIdNotNull) {
                try {
                    $pdo->exec('ALTER TABLE `orders` DROP FOREIGN KEY `fk_orders_customer`');
                } catch (Throwable $ignored) {
                }
                $pdo->exec('ALTER TABLE `orders` MODIFY `customer_id` INT UNSIGNED NULL');
                $pdo->exec(
                    'ALTER TABLE `orders`
                     ADD CONSTRAINT `fk_orders_customer`
                     FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`)
                     ON DELETE SET NULL ON UPDATE CASCADE'
                );
            }

            // Pulihkan pelanggan jika ada pesanan aktif (Cuci/Gosok) yang kehilangan tautan pelanggan
            $orphanOrders = $pdo->query(
                "SELECT id, customer_code_snapshot, customer_name_snapshot, customer_phone_snapshot, customer_address_snapshot
                 FROM `orders`
                 WHERE `customer_id` IS NULL
                   AND `status` IN ('Cuci', 'Gosok')
                   AND TRIM(COALESCE(`customer_name_snapshot`, '')) <> ''"
            )->fetchAll();

            if (!empty($orphanOrders)) {
                $pdo->beginTransaction();
                try {
                    $findCustStmt = $pdo->prepare('SELECT id FROM `customers` WHERE `customer_code` = ? OR (`name` = ? AND `phone` = ?) LIMIT 1');
                    $maxId = (int) $pdo->query('SELECT COALESCE(MAX(id), 0) FROM `customers`')->fetchColumn();
                    $insCustStmt = $pdo->prepare('INSERT INTO `customers` (customer_code, name, phone, address) VALUES (?, ?, ?, ?)');
                    $updOrdCustStmt = $pdo->prepare('UPDATE `orders` SET customer_id = ?, customer_code_snapshot = ? WHERE id = ?');

                    foreach ($orphanOrders as $ord) {
                        $snapName = trim((string) $ord['customer_name_snapshot']);
                        $snapPhone = trim((string) ($ord['customer_phone_snapshot'] ?? ''));
                        $snapCode = trim((string) ($ord['customer_code_snapshot'] ?? ''));
                        $snapAddr = trim((string) ($ord['customer_address_snapshot'] ?? ''));

                        $findCustStmt->execute([$snapCode, $snapName, $snapPhone]);
                        $existingId = $findCustStmt->fetchColumn();
                        if ($existingId !== false) {
                            $custId = (int) $existingId;
                        } else {
                            $maxId++;
                            $code = $snapCode !== '' ? $snapCode : ('PLG-' . str_pad((string) $maxId, 3, '0', STR_PAD_LEFT));
                            $insCustStmt->execute([$code, $snapName, $snapPhone, $snapAddr]);
                            $custId = (int) $pdo->lastInsertId();
                            $snapCode = $code;
                        }
                        $updOrdCustStmt->execute([$custId, $snapCode, (int) $ord['id']]);
                    }
                    $pdo->commit();
                } catch (Throwable $ignored) {
                    if ($pdo->inTransaction()) {
                        $pdo->rollBack();
                    }
                }
            }

            // Bersihkan riwayat pesanan selesai/dibatalkan yang pelanggannya sudah terhapus (sisa data lama)
            $orphanFinishedCount = (int) $pdo->query("SELECT COUNT(*) FROM `orders` WHERE `customer_id` IS NULL AND `status` IN ('Selesai', 'Dibatalkan')")->fetchColumn();
            if ($orphanFinishedCount > 0) {
                $pdo->beginTransaction();
                try {
                    $pdo->exec("DELETE FROM `status_history` WHERE `order_id` IN (SELECT `id` FROM `orders` WHERE `customer_id` IS NULL AND `status` IN ('Selesai', 'Dibatalkan'))");
                    $pdo->exec("DELETE FROM `payments` WHERE `order_id` IN (SELECT `id` FROM `orders` WHERE `customer_id` IS NULL AND `status` IN ('Selesai', 'Dibatalkan'))");
                    $pdo->exec("DELETE FROM `orders` WHERE `customer_id` IS NULL AND `status` IN ('Selesai', 'Dibatalkan')");
                    $pdo->commit();
                } catch (Throwable $ignored) {
                    if ($pdo->inTransaction()) {
                        $pdo->rollBack();
                    }
                }
            }

            // Sinkronisasi tarif layanan lama agar laporan pendapatan vs pengeluaran tidak defisit
            $regPrice = $pdo->query("SELECT `price_per_kg` FROM `services` WHERE `name` = 'Cuci Komplit Reguler' LIMIT 1")->fetchColumn();
            if ($regPrice !== false && (int) $regPrice === 7000) {
                $priceUpgrades = [
                    'Cuci Komplit Reguler' => [7000, 25000],
                    'Cuci Komplit Ekspres' => [12000, 38000],
                    'Cuci Kering Lipat'    => [5500, 18000],
                    'Setrika Saja'         => [5000, 16000],
                    'Bedcover & Selimut'   => [15000, 50000],
                ];
                $pdo->beginTransaction();
                try {
                    $updSvc = $pdo->prepare('UPDATE `services` SET `price_per_kg` = ? WHERE `name` = ? AND `price_per_kg` = ?');
                    $updOrd = $pdo->prepare(
                        'UPDATE `orders` o
                         JOIN `services` s ON s.id = o.service_id
                         SET o.price_per_kg = ?, o.total_amount = ROUND(o.weight_kg * ?)
                         WHERE s.name = ? AND o.price_per_kg = ?'
                    );
                    $updPay = $pdo->prepare(
                        'UPDATE `payments` p
                         JOIN `orders` o ON o.id = p.order_id
                         JOIN `services` s ON s.id = o.service_id
                         SET p.amount = o.total_amount
                         WHERE s.name = ? AND o.price_per_kg = ?'
                    );

                    foreach ($priceUpgrades as $svcName => [$oldPrice, $newPrice]) {
                        $updSvc->execute([$newPrice, $svcName, $oldPrice]);
                        $updOrd->execute([$newPrice, $newPrice, $svcName, $oldPrice]);
                        $updPay->execute([$svcName, $newPrice]);
                    }
                    $pdo->commit();
                } catch (Throwable $ignored) {
                    if ($pdo->inTransaction()) {
                        $pdo->rollBack();
                    }
                }
            }
        } catch (Throwable $ignored) {
            // Abaikan jika skema belum di-import
        }
    } catch (PDOException $e) {
        http_response_code(500);
        echo '<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Koneksi Database Gagal</title>';
        echo '<style>body{font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;padding:40px;line-height:1.6;}';
        echo '.box{max-width:640px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:28px;}';
        echo 'code{background:#f1f5f9;padding:2px 6px;border-radius:4px;font-size:13px;}h1{color:#b91c1c;margin-top:0;font-size:20px;}</style></head><body>';
        echo '<div class="box"><h1>Koneksi ke Database MySQL Gagal</h1>';
        echo '<p>Pastikan layanan <strong>MySQL</strong> di XAMPP/Laragon sudah aktif dan file <code>database.sql</code> sudah di-import ke phpMyAdmin dengan nama database <code>' . htmlspecialchars($name, ENT_QUOTES, 'UTF-8') . '</code>.</p>';
        echo '<p>Jika username/password MySQL Anda berbeda, salin <code>.env.example</code> menjadi <code>.env</code> lalu sesuaikan isinya.</p>';
        echo '</div></body></html>';
        exit;
    }

    return $pdo;
}
