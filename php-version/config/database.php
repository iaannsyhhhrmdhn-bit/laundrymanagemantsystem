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
            $customerIdNotNull = false;
            foreach ($cols as $col) {
                if (($col['Field'] ?? '') === 'customer_name_snapshot') {
                    $hasSnapshot = true;
                }
                if (($col['Field'] ?? '') === 'customer_id' && strtoupper((string) ($col['Null'] ?? '')) === 'NO') {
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

            // Pulihkan pelanggan jika ada pesanan aktif yang kehilangan tautan pelanggan
            $orphanOrders = $pdo->query(
                "SELECT id, customer_code_snapshot, customer_name_snapshot, customer_phone_snapshot, customer_address_snapshot
                 FROM `orders`
                 WHERE `customer_id` IS NULL
                   AND `status` <> 'Selesai'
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

            // Bersihkan riwayat pesanan selesai yang pelanggannya sudah terhapus (sisa data lama)
            $orphanFinishedCount = (int) $pdo->query("SELECT COUNT(*) FROM `orders` WHERE `customer_id` IS NULL AND `status` = 'Selesai'")->fetchColumn();
            if ($orphanFinishedCount > 0) {
                $pdo->beginTransaction();
                try {
                    $pdo->exec("DELETE FROM `status_history` WHERE `order_id` IN (SELECT `id` FROM `orders` WHERE `customer_id` IS NULL AND `status` = 'Selesai')");
                    $pdo->exec("DELETE FROM `payments` WHERE `order_id` IN (SELECT `id` FROM `orders` WHERE `customer_id` IS NULL AND `status` = 'Selesai')");
                    $pdo->exec("DELETE FROM `orders` WHERE `customer_id` IS NULL AND `status` = 'Selesai'");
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
