<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/functions.php';

// Hanya Kepala Toko yang boleh mengunduh laporan
require_role('kepala_toko');
$pdo = get_db();

$type = ($_GET['type'] ?? '') === 'financial' ? 'financial' : 'operational';
$range = resolve_period_range(
    (string) ($_GET['period'] ?? 'monthly'),
    $_GET['start_date'] ?? null,
    $_GET['end_date'] ?? null,
    $type === 'financial'
);

$filename = ($type === 'financial' ? 'Laporan-Keuangan-' : 'Laporan-Operasional-')
    . $range['start'] . '_sd_' . $range['end'] . '.csv';

header('Content-Type: text/csv; charset=UTF-8');
header('Content-Disposition: attachment; filename="' . $filename . '"');
header('X-Content-Type-Options: nosniff');

$out = fopen('php://output', 'w');
if ($out === false) {
    exit;
}

// UTF-8 BOM agar karakter & pemisah langsung terbaca rapi di Microsoft Excel Windows
fwrite($out, "\xEF\xBB\xBF");

if ($type === 'operational') {
    fputcsv($out, ['LAPORAN OPERASIONAL LAUNDRY MANAGEMENT SYSTEM']);
    fputcsv($out, ['Periode', $range['label'], $range['start'] . ' s/d ' . $range['end']]);
    fputcsv($out, []);
    fputcsv($out, [
        'Nomor Pesanan', 'Nama Pelanggan', 'Telepon', 'Tanggal Masuk',
        'Estimasi Selesai', 'Layanan', 'Jumlah', 'Satuan', 'Tarif Satuan (Rp)',
        'Total (Rp)', 'Status Pembayaran', 'Status Pengerjaan',
    ]);

    $stmt = $pdo->prepare(
        "SELECT o.order_number,
                COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') AS customer_name,
                COALESCE(c.phone, NULLIF(o.customer_phone_snapshot, ''), '-') AS phone,
                o.entry_date,
                o.estimated_finish_date, s.name AS service_name,
                COALESCE(s.unit_type, 'kg') AS service_unit_type,
                o.weight_kg, o.price_per_kg, o.total_amount,
                COALESCE(p.payment_status, 'Belum Lunas') AS payment_status, o.status
         FROM orders o
         LEFT JOIN customers c ON c.id = o.customer_id
         JOIN services s ON s.id = o.service_id
         LEFT JOIN payments p ON p.order_id = o.id
         WHERE DATE(o.entry_date) BETWEEN ? AND ?
         ORDER BY o.entry_date DESC, o.id DESC"
    );
    $stmt->execute([$range['start'], $range['end']]);

    while ($row = $stmt->fetch()) {
        fputcsv($out, [
            csv_safe_cell($row['order_number']),
            csv_safe_cell($row['customer_name']),
            csv_safe_cell($row['phone']),
            csv_safe_cell($row['entry_date']),
            csv_safe_cell($row['estimated_finish_date']),
            csv_safe_cell($row['service_name']),
            $row['weight_kg'],
            csv_safe_cell(format_unit_label((string) ($row['service_unit_type'] ?? 'kg'))),
            $row['price_per_kg'],
            $row['total_amount'],
            csv_safe_cell($row['payment_status']),
            csv_safe_cell($row['status']),
        ]);
    }
} else {
    $incStmt = $pdo->prepare(
        "SELECT o.order_number, o.entry_date,
                COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') AS customer_name,
                s.name AS service_name,
                COALESCE(p.payment_method, 'Tunai') AS payment_method,
                COALESCE(p.payment_status, 'Belum Lunas') AS payment_status,
                COALESCE(p.amount, o.total_amount) AS amount
         FROM orders o
         LEFT JOIN payments p ON p.order_id = o.id
         LEFT JOIN customers c ON c.id = o.customer_id
         JOIN services s ON s.id = o.service_id
         WHERE DATE(o.entry_date) BETWEEN ? AND ? AND o.status != 'Dibatalkan'
         ORDER BY o.entry_date DESC, o.id DESC"
    );
    $incStmt->execute([$range['start'], $range['end']]);
    $incomes = $incStmt->fetchAll();

    $expStmt = $pdo->prepare(
        'SELECT expense_date, title, category, notes, amount
         FROM expenses WHERE expense_date BETWEEN ? AND ?
         ORDER BY expense_date DESC, id DESC'
    );
    $expStmt->execute([$range['start'], $range['end']]);
    $expenses = $expStmt->fetchAll();

    $totalRev = 0;
    $pending = 0;
    foreach ($incomes as $i) {
        if ($i['payment_status'] === 'Lunas') {
            $totalRev += (int) $i['amount'];
        } else {
            $pending += (int) $i['amount'];
        }
    }
    $totalExp = array_sum(array_map(fn($e) => (int) $e['amount'], $expenses));
    $net = $totalRev - $totalExp;

    fputcsv($out, ['LAPORAN KEUANGAN LAUNDRY MANAGEMENT SYSTEM']);
    fputcsv($out, ['Periode', $range['label'], $range['start'] . ' s/d ' . $range['end']]);
    fputcsv($out, ['Total Pendapatan Lunas (Rp)', $totalRev]);
    fputcsv($out, ['Total Pengeluaran (Rp)', $totalExp]);
    fputcsv($out, [$net >= 0 ? 'Laba Bersih (Rp)' : 'Rugi Bersih (Rp)', $net]);
    fputcsv($out, ['Piutang Belum Lunas (Rp)', $pending]);
    fputcsv($out, []);

    fputcsv($out, ['REKAP PEMASUKAN']);
    fputcsv($out, ['Nomor Pesanan', 'Tanggal', 'Pelanggan', 'Layanan', 'Metode', 'Status', 'Nominal (Rp)']);
    foreach ($incomes as $i) {
        fputcsv($out, [
            csv_safe_cell($i['order_number']),
            csv_safe_cell($i['entry_date']),
            csv_safe_cell($i['customer_name']),
            csv_safe_cell($i['service_name']),
            csv_safe_cell($i['payment_method']),
            csv_safe_cell($i['payment_status']),
            $i['amount'],
        ]);
    }

    fputcsv($out, []);
    fputcsv($out, ['RIWAYAT PENGELUARAN']);
    fputcsv($out, ['Tanggal', 'Keterangan', 'Kategori', 'Catatan', 'Nominal (Rp)']);
    foreach ($expenses as $ex) {
        fputcsv($out, [
            csv_safe_cell($ex['expense_date']),
            csv_safe_cell($ex['title']),
            csv_safe_cell($ex['category']),
            csv_safe_cell($ex['notes']),
            $ex['amount'],
        ]);
    }
}

fclose($out);
exit;
