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
