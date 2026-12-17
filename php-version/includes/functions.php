<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/database.php';

/**
 * Memulai sesi PHP dengan pengaturan cookie yang aman.
 */
function start_secure_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }

    $isHttps = (
        (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ||
        (($_SERVER['SERVER_PORT'] ?? null) === '443') ||
        (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
    );

    // Cegah sesi lokal cepat habis akibat default gc_maxlifetime 24 menit di PHP
    @ini_set('session.gc_maxlifetime', '2592000');

    session_set_cookie_params([
        'lifetime' => 2592000,
        'path'     => '/',
        'domain'   => '',
        'secure'   => $isHttps,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);

    session_name('LAUNDRY_SESSID');
    session_start();
}

/**
 * Header keamanan dasar untuk semua respons HTML.
 */
function send_security_headers(): void
{
    if (headers_sent()) {
        return;
    }
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: strict-origin-when-cross-origin');
}

/**
 * Escaping HTML aman untuk mencegah XSS.
 */
function e(string|int|float|null $value): string
{
    return htmlspecialchars((string) ($value ?? ''), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/**
 * Menghasilkan & mengambil CSRF token per sesi.
 */
function csrf_token(): string
{
    start_secure_session();
    if (empty($_SESSION['csrf_token']) || !is_string($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

function csrf_field(): string
{
    return '<input type="hidden" name="csrf_token" value="' . e(csrf_token()) . '">';
}

function verify_csrf(): bool
{
    start_secure_session();
    $submitted = $_POST['csrf_token'] ?? '';
    $stored = $_SESSION['csrf_token'] ?? '';
    if (!is_string($submitted) || !is_string($stored) || $submitted === '' || $stored === '') {
        return false;
    }
    return hash_equals($stored, $submitted);
}

/**
 * Mengembalikan data pengguna yang sedang login atau null.
 *
 * @return array{id:int,name:string,username:string,email:string,role:string}|null
 */
function current_user(): ?array
{
    start_secure_session();
    $user = $_SESSION['user'] ?? null;
    if (!is_array($user) || empty($user['id']) || empty($user['role'])) {
        return null;
    }
    return $user;
}

function is_kepala_toko(): bool
{
    $user = current_user();
    return $user !== null && $user['role'] === 'kepala_toko';
}

function role_label(string $role): string
{
    return $role === 'kepala_toko' ? 'Kepala Toko' : 'Tukang Gosok / Pegawai';
}

function user_initials(string $name): string
{
    $parts = preg_split('/\s+/', trim($name)) ?: [];
    $initials = '';
    foreach (array_slice($parts, 0, 2) as $part) {
        if ($part !== '') {
            $initials .= mb_strtoupper(mb_substr($part, 0, 1));
        }
    }
    return $initials !== '' ? $initials : 'U';
}

function redirect(string $path): void
{
    header('Location: ' . $path);
    exit;
}

function require_auth(): array
{
    send_security_headers();
    $user = current_user();
    if ($user === null) {
        set_flash('error', 'Silakan masuk terlebih dahulu untuk mengakses sistem.');
        redirect('login.php');
    }
    return $user;
}

function require_role(string ...$allowedRoles): array
{
    $user = require_auth();
    if (!in_array($user['role'], $allowedRoles, true)) {
        http_response_code(403);
        set_flash('error', 'Akses ditolak. Halaman ini hanya tersedia untuk Kepala Toko.');
        redirect('dashboard.php');
    }
    return $user;
}

/**
 * Flash message (notifikasi sukses / gagal sekali tampil).
 */
function set_flash(string $type, string $message): void
{
    start_secure_session();
    if (!isset($_SESSION['flashes']) || !is_array($_SESSION['flashes'])) {
        $_SESSION['flashes'] = [];
    }
    $normalized = in_array($type, ['success', 'warning', 'error'], true) ? $type : 'error';
    $_SESSION['flashes'][] = [
        'type'    => $normalized,
        'message' => $message,
    ];
}

/**
 * @return array<int, array{type:string,message:string}>
 */
function get_flashes(): array
{
    start_secure_session();
    $flashes = $_SESSION['flashes'] ?? [];
    unset($_SESSION['flashes']);
    return is_array($flashes) ? $flashes : [];
}

/**
 * Formatter Rupiah, Berat, dan Tanggal Bahasa Indonesia.
 */
function format_rupiah(int|float $amount): string
{
    $prefix = $amount < 0 ? '-Rp ' : 'Rp ';
    return $prefix . number_format(abs($amount), 0, ',', '.');
}

function format_weight(int|float|string $kg): string
{
    $num = (float) $kg;
    $formatted = rtrim(rtrim(number_format($num, 2, ',', '.'), '0'), ',');
    if (strpos($formatted, ',') === false) {
        $formatted .= ',0';
    }
    return $formatted . ' kg';
}

function format_unit_label(?string $unitType): string
{
    if ($unitType === 'pcs') {
        return 'pcs';
    }
    if ($unitType === 'pasang') {
        return 'pasang';
    }
    return 'kg';
}

function format_quantity(int|float|string $qty, ?string $unitType = 'kg'): string
{
    $unit = format_unit_label($unitType);
    if ($unit === 'kg') {
        return format_weight($qty);
    }
    $num = (float) $qty;
    $formatted = rtrim(rtrim(number_format($num, 1, ',', '.'), '0'), ',');
    return ($formatted !== '' ? $formatted : '0') . ' ' . $unit;
}

function format_whatsapp_phone(?string $phone): ?string
{
    if ($phone === null) {
        return null;
    }
    $digits = preg_replace('/\D+/', '', $phone) ?? '';
    if (strlen($digits) < 8) {
        return null;
    }
    if (str_starts_with($digits, '0')) {
        return '62' . substr($digits, 1);
    }
    if (str_starts_with($digits, '8')) {
        return '62' . $digits;
    }
    return $digits;
}

function build_finish_wa_url(array $order): ?string
{
    $waPhone = format_whatsapp_phone((string) ($order['customer_phone'] ?? ''));
    if ($waPhone === null) {
        return null;
    }
    $unitType = (string) ($order['service_unit_type'] ?? 'kg');
    $qtyLabel = format_quantity($order['weight_kg'] ?? 0, $unitType);
    $payText = ($order['payment_status'] ?? '') === 'Lunas'
        ? 'Status pembayaran: Lunas.'
        : 'Total tagihan: ' . format_rupiah((int) ($order['total_amount'] ?? 0)) . ' (Belum Lunas).';
    $msg = "Halo Kak {$order['customer_name']}, laundry Anda dengan nomor pesanan {$order['order_number']} ({$order['service_name']} - {$qtyLabel}) sudah SELESAI dan siap diambil. {$payText} Terima kasih!";
    return 'https://wa.me/' . $waPhone . '?text=' . rawurlencode($msg);
}

function format_date_id(?string $dateStr, bool $withTime = false): string
{
    if ($dateStr === null || trim($dateStr) === '') {
        return '-';
    }
    $ts = strtotime($dateStr);
    if ($ts === false) {
        return $dateStr;
    }
    $months = [
        1 => 'Jan', 2 => 'Feb', 3 => 'Mar', 4 => 'Apr',
        5 => 'Mei', 6 => 'Jun', 7 => 'Jul', 8 => 'Agu',
        9 => 'Sep', 10 => 'Okt', 11 => 'Nov', 12 => 'Des',
    ];
    $day = date('d', $ts);
    $month = $months[(int) date('n', $ts)] ?? date('M', $ts);
    $year = date('Y', $ts);

    if ($withTime) {
        return "{$day} {$month} {$year}, " . date('H:i', $ts);
    }
    return "{$day} {$month} {$year}";
}

function day_label_id(string $dateYmd): string
{
    $ts = strtotime($dateYmd);
    if ($ts === false) {
        return $dateYmd;
    }
    $days = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    return $days[(int) date('w', $ts)] . ' ' . date('d/m', $ts);
}

/**
 * Generator kode pelanggan (PLG-001) dan nomor pesanan (LND-YYYYMMDD-001).
 */
function generate_customer_code(PDO $pdo): string
{
    $stmt = $pdo->query('SELECT customer_code FROM customers ORDER BY id DESC LIMIT 1');
    $last = $stmt->fetchColumn();
    if (is_string($last) && preg_match('/PLG-(\d+)/', $last, $m)) {
        $next = (int) $m[1] + 1;
    } else {
        $next = 1;
    }
    return 'PLG-' . str_pad((string) $next, 3, '0', STR_PAD_LEFT);
}

function generate_order_number(PDO $pdo, ?string $entryDate = null): string
{
    $datePart = $entryDate ? substr($entryDate, 0, 10) : date('Y-m-d');
    $tag = str_replace('-', '', $datePart);
    if (!preg_match('/^\d{8}$/', $tag)) {
        $tag = date('Ymd');
    }
    $prefix = "LND-{$tag}-";
    $stmt = $pdo->prepare('SELECT order_number FROM orders WHERE order_number LIKE ? ORDER BY order_number DESC LIMIT 1');
    $stmt->execute([$prefix . '%']);
    $last = $stmt->fetchColumn();
    if (is_string($last)) {
        $seq = (int) substr($last, strlen($prefix));
        $next = $seq > 0 ? $seq + 1 : 1;
    } else {
        $next = 1;
    }
    return $prefix . str_pad((string) $next, 3, '0', STR_PAD_LEFT);
}

/**
 * Resolver rentang tanggal untuk laporan operasional & keuangan.
 *
 * @return array{period:string,start:string,end:string,label:string}
 */
function resolve_period_range(string $period, ?string $startInput, ?string $endInput, bool $allowYearly = false): array
{
    $today = date('Y-m-d');
    $valid = $allowYearly
        ? ['daily', 'weekly', 'monthly', 'yearly', 'custom']
        : ['daily', 'weekly', 'monthly', 'custom'];

    if (!in_array($period, $valid, true)) {
        $period = 'monthly';
    }

    $labels = [
        'daily'   => 'Harian',
        'weekly'  => 'Mingguan',
        'monthly' => 'Bulanan',
        'yearly'  => 'Tahunan',
        'custom'  => 'Rentang Kustom',
    ];

    if ($period === 'custom') {
        $s = is_string($startInput) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $startInput) ? $startInput : date('Y-m-01');
        $e = is_string($endInput) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $endInput) ? $endInput : $today;
        if ($s > $e) {
            [$s, $e] = [$e, $s];
        }
        return ['period' => 'custom', 'start' => $s, 'end' => $e, 'label' => $labels['custom']];
    }

    if ($period === 'daily') {
        return ['period' => 'daily', 'start' => $today, 'end' => $today, 'label' => $labels['daily']];
    }
    if ($period === 'weekly') {
        return ['period' => 'weekly', 'start' => date('Y-m-d', strtotime('-6 days')), 'end' => $today, 'label' => $labels['weekly']];
    }
    if ($period === 'yearly') {
        return ['period' => 'yearly', 'start' => date('Y-01-01'), 'end' => $today, 'label' => $labels['yearly']];
    }
    return ['period' => 'monthly', 'start' => date('Y-m-01'), 'end' => $today, 'label' => $labels['monthly']];
}

/**
 * Badge HTML aksesibel (warna + ikon SVG + label teks eksplisit).
 */
function render_order_status_badge(string $status): string
{
    if ($status === 'Cuci') {
        return '<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap">'
            . '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>'
            . '<span>Cuci</span></span>';
    }
    if ($status === 'Gosok') {
        return '<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">'
            . '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>'
            . '<span>Gosok</span></span>';
    }
    if ($status === 'Dibatalkan') {
        return '<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">'
            . '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>'
            . '<span>Dibatalkan</span></span>';
    }
    return '<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">'
        . '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>'
        . '<span>Selesai</span></span>';
}

function render_cancel_request_badge(?string $cancelStatus): string
{
    if ($cancelStatus === 'Pending') {
        return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-300 whitespace-nowrap">Menunggu Persetujuan Batal</span>';
    }
    if ($cancelStatus === 'Rejected') {
        return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">Batal Ditolak</span>';
    }
    return '';
}

function render_customer_notified_badge(int $notified): string
{
    if ($notified === 1) {
        return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">Cust Diberitahu</span>';
    }
    if ($notified === 2) {
        return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">Notif Dilewati</span>';
    }
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">Belum Diberitahu</span>';
}

function render_payment_status_badge(string $status): string
{
    if ($status === 'Lunas') {
        return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">Lunas</span>';
    }
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">Belum Lunas</span>';
}

/**
 * Mengambil notifikasi riwayat status terbaru untuk dropdown navbar.
 *
 * @return array<int, array<string, mixed>>
 */
function fetch_recent_notifications(PDO $pdo, int $limit = 10): array
{
    $stmt = $pdo->prepare(
        "SELECT sh.id, sh.order_id, o.order_number,
                COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') AS customer_name,
                sh.new_status, sh.changed_by_name, sh.notes, sh.changed_at
         FROM status_history sh
         JOIN orders o ON o.id = sh.order_id
         LEFT JOIN customers c ON c.id = o.customer_id
         ORDER BY sh.changed_at DESC, sh.id DESC
         LIMIT ?"
    );
    $stmt->bindValue(1, $limit, PDO::PARAM_INT);
    $stmt->execute();
    return $stmt->fetchAll();
}

/**
 * Mencegah formula injection saat ekspor CSV/Excel.
 */
function csv_safe_cell(string|int|float|null $val): string
{
    $str = (string) ($val ?? '');
    if ($str !== '' && in_array($str[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
        return "'" . $str;
    }
    return $str;
}

const EXPENSE_LIMIT_AMOUNT = 5000000;
const EXPENSE_WARNING_THRESHOLD = 4000000;

function format_month_label_id(string $yearMonth): string
{
    $months = [
        '01' => 'Januari', '02' => 'Februari', '03' => 'Maret', '04' => 'April',
        '05' => 'Mei', '06' => 'Juni', '07' => 'Juli', '08' => 'Agustus',
        '09' => 'September', '10' => 'Oktober', '11' => 'November', '12' => 'Desember',
    ];
    $parts = explode('-', $yearMonth);
    $y = $parts[0] ?? date('Y');
    $m = $parts[1] ?? date('m');
    return ($months[$m] ?? $m) . ' ' . $y;
}

/**
 * Ringkasan pengeluaran bulanan terhadap batas limit Rp 5.000.000.
 *
 * @return array{year_month:string,month_label:string,monthly_total:int,expense_count:int,limit:int,warning_threshold:int,remaining:int,over_amount:int,percent:float,status:string}
 */
function get_expense_limit_summary(PDO $pdo, ?string $yearMonth = null): array
{
    $targetMonth = (is_string($yearMonth) && preg_match('/^\d{4}-\d{2}$/', $yearMonth))
        ? $yearMonth
        : date('Y-m');

    $stmt = $pdo->prepare(
        "SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS cnt
         FROM expenses
         WHERE DATE_FORMAT(expense_date, '%Y-%m') = ?"
    );
    $stmt->execute([$targetMonth]);
    $row = $stmt->fetch() ?: ['total' => 0, 'cnt' => 0];

    $monthlyTotal = (int) round((float) ($row['total'] ?? 0));
    $expenseCount = (int) ($row['cnt'] ?? 0);
    $remaining = max(0, EXPENSE_LIMIT_AMOUNT - $monthlyTotal);
    $overAmount = max(0, $monthlyTotal - EXPENSE_LIMIT_AMOUNT);
    $percent = round(($monthlyTotal / EXPENSE_LIMIT_AMOUNT) * 100, 1);

    $status = 'normal';
    if ($monthlyTotal >= EXPENSE_LIMIT_AMOUNT) {
        $status = 'exceeded';
    } elseif ($monthlyTotal >= EXPENSE_WARNING_THRESHOLD) {
        $status = 'warning';
    }

    return [
        'year_month'        => $targetMonth,
        'month_label'       => format_month_label_id($targetMonth),
        'monthly_total'     => $monthlyTotal,
        'expense_count'     => $expenseCount,
        'limit'             => EXPENSE_LIMIT_AMOUNT,
        'warning_threshold' => EXPENSE_WARNING_THRESHOLD,
        'remaining'         => $remaining,
        'over_amount'       => $overAmount,
        'percent'           => $percent,
        'status'            => $status,
    ];
}

/**
 * @return array<string, int>
 */
function get_expense_month_totals_map(PDO $pdo): array
{
    $rows = $pdo->query(
        "SELECT DATE_FORMAT(expense_date, '%Y-%m') AS ym, COALESCE(SUM(amount), 0) AS total
         FROM expenses
         GROUP BY DATE_FORMAT(expense_date, '%Y-%m')"
    )->fetchAll();

    $map = [];
    foreach ($rows as $row) {
        if (!empty($row['ym'])) {
            $map[(string) $row['ym']] = (int) round((float) $row['total']);
        }
    }
    return $map;
}

