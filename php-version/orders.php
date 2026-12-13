<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/functions.php';

$user = require_auth();
$pdo = get_db();
$isKepala = $user['role'] === 'kepala_toko';

function build_orders_back_url(array $post, int $notifyOrderId = 0): string
{
    $params = array_filter([
        'q'             => $post['return_q'] ?? '',
        'status'        => $post['return_status'] ?? '',
        'cancel_status' => $post['return_cancel_status'] ?? '',
        'date_from'     => $post['return_date_from'] ?? '',
        'date_to'       => $post['return_date_to'] ?? '',
    ], fn($v) => $v !== '');
    if ($notifyOrderId > 0) {
        $params['notify_id'] = $notifyOrderId;
    }
    $q = http_build_query($params);
    return 'orders.php' . ($q !== '' ? '?' . $q : '');
}

// Proses ubah status cepat
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'quick_status') {
    if (!verify_csrf()) {
        set_flash('error', 'Token keamanan tidak valid.');
        redirect('orders.php');
    }

    $orderId = (int) ($_POST['order_id'] ?? 0);
    $newStatus = (string) ($_POST['status'] ?? '');
    $notifyOrderId = 0;

    if ($orderId > 0 && in_array($newStatus, ['Cuci', 'Gosok', 'Selesai'], true)) {
        $stmtFind = $pdo->prepare('SELECT id, order_number, status FROM orders WHERE id = ? LIMIT 1');
        $stmtFind->execute([$orderId]);
        $existing = $stmtFind->fetch();
        if ($existing && $existing['status'] === 'Dibatalkan') {
            set_flash('error', 'Pesanan yang sudah dibatalkan tidak dapat diubah statusnya.');
        } elseif ($existing && $existing['status'] !== $newStatus) {
            $defaultNotes = [
                'Cuci'    => 'Pesanan masuk proses pencucian',
                'Gosok'   => 'Cucian sedang dalam tahap setrika uap',
                'Selesai' => 'Pakaian selesai dirapikan dan siap diambil',
            ];
            $pdo->beginTransaction();
            $pdo->prepare('UPDATE orders SET status = ? WHERE id = ?')->execute([$newStatus, $orderId]);
            $pdo->prepare(
                'INSERT INTO status_history (order_id, previous_status, new_status, changed_by, changed_by_name, notes)
                 VALUES (?, ?, ?, ?, ?, ?)'
            )->execute([
                $orderId,
                $existing['status'],
                $newStatus,
                (int) $user['id'],
                $user['name'],
                $defaultNotes[$newStatus],
            ]);
            $pdo->commit();
            set_flash('success', "Status pesanan {$existing['order_number']} diperbarui menjadi {$newStatus}.");
            if ($newStatus === 'Selesai') {
                $notifyOrderId = $orderId;
            }
        }
    }

    redirect(build_orders_back_url($_POST, $notifyOrderId));
}

// Proses pengajuan pembatalan (pegawai) atau pembatalan langsung (kepala_toko)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'cancel_request') {
    if (!verify_csrf()) {
        set_flash('error', 'Token keamanan tidak valid.');
        redirect('orders.php');
    }

    $orderId = (int) ($_POST['order_id'] ?? 0);
    $reason = trim((string) ($_POST['reason'] ?? ''));

    if ($orderId <= 0 || mb_strlen($reason) < 3) {
        set_flash('error', 'Alasan pembatalan wajib diisi minimal 3 karakter.');
        redirect(build_orders_back_url($_POST));
    }

    $stmtFind = $pdo->prepare('SELECT id, order_number, status, cancel_request_status FROM orders WHERE id = ? LIMIT 1');
    $stmtFind->execute([$orderId]);
    $existing = $stmtFind->fetch();

    if (!$existing) {
        set_flash('error', 'Pesanan tidak ditemukan.');
    } elseif ($existing['status'] === 'Dibatalkan') {
        set_flash('error', 'Pesanan ini sudah dibatalkan.');
    } elseif ($existing['cancel_request_status'] === 'Pending') {
        set_flash('error', 'Pengajuan pembatalan untuk pesanan ini sedang menunggu persetujuan Kepala Toko.');
    } else {
        $pdo->beginTransaction();
        if ($isKepala) {
            $pdo->prepare(
                "UPDATE orders
                 SET status = 'Dibatalkan',
                     cancel_request_status = 'Approved',
                     cancel_reason = ?,
                     cancel_requested_by = ?,
                     cancel_requested_by_name = ?,
                     cancel_requested_at = NOW(),
                     cancel_reviewed_by = ?,
                     cancel_reviewed_by_name = ?,
                     cancel_reviewed_at = NOW()
                 WHERE id = ?"
            )->execute([$reason, (int) $user['id'], $user['name'], (int) $user['id'], $user['name'], $orderId]);
            $pdo->prepare(
                "INSERT INTO status_history (order_id, previous_status, new_status, changed_by, changed_by_name, notes)
                 VALUES (?, ?, 'Dibatalkan', ?, ?, ?)"
            )->execute([$orderId, $existing['status'], (int) $user['id'], $user['name'], 'Dibatalkan langsung oleh Kepala Toko: ' . $reason]);
            $pdo->commit();
            set_flash('success', "Pesanan {$existing['order_number']} berhasil dibatalkan.");
        } else {
            $pdo->prepare(
                "UPDATE orders
                 SET cancel_request_status = 'Pending',
                     cancel_reason = ?,
                     cancel_requested_by = ?,
                     cancel_requested_by_name = ?,
                     cancel_requested_at = NOW(),
                     cancel_reviewed_by = NULL,
                     cancel_reviewed_by_name = NULL,
                     cancel_reviewed_at = NULL
                 WHERE id = ?"
            )->execute([$reason, (int) $user['id'], $user['name'], $orderId]);
            $pdo->prepare(
                'INSERT INTO status_history (order_id, previous_status, new_status, changed_by, changed_by_name, notes)
                 VALUES (?, ?, ?, ?, ?, ?)'
            )->execute([$orderId, $existing['status'], $existing['status'], (int) $user['id'], $user['name'], "Mengajukan pembatalan pesanan ({$user['name']}): {$reason}"]);
            $pdo->commit();
            set_flash('success', "Pengajuan pembatalan pesanan {$existing['order_number']} dikirim ke Kepala Toko.");
        }
    }

    redirect(build_orders_back_url($_POST));
}

// Proses tinjau pembatalan (khusus Kepala Toko)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'cancel_review') {
    if (!verify_csrf()) {
        set_flash('error', 'Token keamanan tidak valid.');
        redirect('orders.php');
    }
    if (!$isKepala) {
        set_flash('error', 'Hanya Kepala Toko yang dapat menyetujui atau menolak pembatalan.');
        redirect('orders.php');
    }

    $orderId = (int) ($_POST['order_id'] ?? 0);
    $decision = (string) ($_POST['decision'] ?? '');
    $reviewNote = trim((string) ($_POST['review_note'] ?? ''));

    $stmtFind = $pdo->prepare('SELECT id, order_number, status, cancel_request_status, cancel_reason FROM orders WHERE id = ? LIMIT 1');
    $stmtFind->execute([$orderId]);
    $existing = $stmtFind->fetch();

    if (!$existing || $existing['cancel_request_status'] !== 'Pending') {
        set_flash('error', 'Pesanan ini tidak memiliki pengajuan pembatalan yang menunggu persetujuan.');
    } elseif ($decision === 'approve') {
        $pdo->beginTransaction();
        $pdo->prepare(
            "UPDATE orders
             SET status = 'Dibatalkan',
                 cancel_request_status = 'Approved',
                 cancel_reviewed_by = ?,
                 cancel_reviewed_by_name = ?,
                 cancel_reviewed_at = NOW()
             WHERE id = ?"
        )->execute([(int) $user['id'], $user['name'], $orderId]);
        $noteTxt = 'Pembatalan disetujui Kepala Toko' . ($reviewNote !== '' ? " ({$reviewNote})" : '') . ': ' . ($existing['cancel_reason'] ?? '');
        $pdo->prepare(
            "INSERT INTO status_history (order_id, previous_status, new_status, changed_by, changed_by_name, notes)
             VALUES (?, ?, 'Dibatalkan', ?, ?, ?)"
        )->execute([$orderId, $existing['status'], (int) $user['id'], $user['name'], $noteTxt]);
        $pdo->commit();
        set_flash('success', "Pembatalan pesanan {$existing['order_number']} disetujui.");
    } elseif ($decision === 'reject') {
        $pdo->beginTransaction();
        $pdo->prepare(
            "UPDATE orders
             SET cancel_request_status = 'Rejected',
                 cancel_reviewed_by = ?,
                 cancel_reviewed_by_name = ?,
                 cancel_reviewed_at = NOW()
             WHERE id = ?"
        )->execute([(int) $user['id'], $user['name'], $orderId]);
        $noteTxt = 'Pengajuan pembatalan ditolak Kepala Toko' . ($reviewNote !== '' ? ": {$reviewNote}" : '. Pesanan dilanjutkan.');
        $pdo->prepare(
            'INSERT INTO status_history (order_id, previous_status, new_status, changed_by, changed_by_name, notes)
             VALUES (?, ?, ?, ?, ?, ?)'
        )->execute([$orderId, $existing['status'], $existing['status'], (int) $user['id'], $user['name'], $noteTxt]);
        $pdo->commit();
        set_flash('success', "Pengajuan pembatalan pesanan {$existing['order_number']} ditolak.");
    }

    redirect(build_orders_back_url($_POST));
}

// Proses simpan status notifikasi pelanggan
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'notify_customer') {
    if (!verify_csrf()) {
        set_flash('error', 'Token keamanan tidak valid.');
        redirect('orders.php');
    }

    $orderId = (int) ($_POST['order_id'] ?? 0);
    $notifiedVal = (int) ($_POST['notified'] ?? 0);
    if ($orderId > 0 && in_array($notifiedVal, [1, 2], true)) {
        $stmtFind = $pdo->prepare('SELECT id, order_number FROM orders WHERE id = ? LIMIT 1');
        $stmtFind->execute([$orderId]);
        $existing = $stmtFind->fetch();
        if ($existing) {
            if ($notifiedVal === 1) {
                $pdo->prepare('UPDATE orders SET customer_notified = 1, customer_notified_at = NOW() WHERE id = ?')->execute([$orderId]);
                set_flash('success', "Pelanggan pesanan {$existing['order_number']} ditandai sudah diberitahu.");
            } else {
                $pdo->prepare('UPDATE orders SET customer_notified = 2, customer_notified_at = NULL WHERE id = ?')->execute([$orderId]);
                set_flash('success', "Notifikasi pelanggan pesanan {$existing['order_number']} dilewati.");
            }
        }
    }

    redirect(build_orders_back_url($_POST));
}

// Proses hapus pesanan (khusus Kepala Toko)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'delete_order') {
    if (!verify_csrf()) {
        set_flash('error', 'Token keamanan tidak valid.');
        redirect('orders.php');
    }
    if (!$isKepala) {
        set_flash('error', 'Akses ditolak. Hanya Kepala Toko yang dapat menghapus pesanan.');
        redirect('orders.php');
    }

    $orderId = (int) ($_POST['order_id'] ?? 0);
    if ($orderId > 0) {
        $stmtFind = $pdo->prepare('SELECT id, order_number FROM orders WHERE id = ? LIMIT 1');
        $stmtFind->execute([$orderId]);
        $existing = $stmtFind->fetch();

        if (!$existing) {
            set_flash('error', 'Pesanan tidak ditemukan.');
        } else {
            $pdo->beginTransaction();
            try {
                $pdo->prepare('DELETE FROM status_history WHERE order_id = ?')->execute([$orderId]);
                $pdo->prepare('DELETE FROM payments WHERE order_id = ?')->execute([$orderId]);
                $pdo->prepare('DELETE FROM orders WHERE id = ?')->execute([$orderId]);
                $pdo->commit();
                set_flash('success', "Pesanan {$existing['order_number']} beserta riwayat dan data keuangannya berhasil dihapus.");
            } catch (Throwable $ex) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                set_flash('error', 'Gagal menghapus pesanan.');
            }
        }
    }

    redirect(build_orders_back_url($_POST));
}

// Hitung pengajuan batal menunggu persetujuan
$pendingCancelCount = (int) $pdo->query("SELECT COUNT(*) FROM orders WHERE cancel_request_status = 'Pending'")->fetchColumn();

// Filter query
$q = trim((string) ($_GET['q'] ?? ''));
$statusFilter = (string) ($_GET['status'] ?? '');
$cancelFilter = (string) ($_GET['cancel_status'] ?? '');
$dateFrom = (string) ($_GET['date_from'] ?? '');
$dateTo = (string) ($_GET['date_to'] ?? '');
$notifyModalId = (int) ($_GET['notify_id'] ?? 0);

$where = [];
$params = [];

if ($q !== '') {
    $where[] = "(LOWER(o.order_number) LIKE ? OR LOWER(COALESCE(c.name, o.customer_name_snapshot, '')) LIKE ? OR LOWER(COALESCE(c.phone, o.customer_phone_snapshot, '')) LIKE ?)";
    $like = '%' . mb_strtolower($q) . '%';
    array_push($params, $like, $like, $like);
}
if (in_array($statusFilter, ['Cuci', 'Gosok', 'Selesai', 'Dibatalkan'], true)) {
    $where[] = 'o.status = ?';
    $params[] = $statusFilter;
} else {
    $statusFilter = '';
}
if ($cancelFilter === 'Pending') {
    $where[] = "o.cancel_request_status = 'Pending'";
} else {
    $cancelFilter = '';
}
if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateFrom)) {
    $where[] = 'DATE(o.entry_date) >= ?';
    $params[] = $dateFrom;
} else {
    $dateFrom = '';
}
if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateTo)) {
    $where[] = 'DATE(o.entry_date) <= ?';
    $params[] = $dateTo;
} else {
    $dateTo = '';
}

$sql = "SELECT o.id, o.order_number, o.entry_date, o.weight_kg, o.total_amount, o.status,
               o.cancel_request_status, o.cancel_reason, o.cancel_requested_by_name,
               o.customer_notified,
               COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') AS customer_name,
               COALESCE(c.phone, NULLIF(o.customer_phone_snapshot, ''), '-') AS customer_phone,
               s.name AS service_name,
               s.unit_type AS service_unit_type,
               COALESCE(p.payment_status, 'Belum Lunas') AS payment_status
        FROM orders o
        LEFT JOIN customers c ON c.id = o.customer_id
        JOIN services s ON s.id = o.service_id
        LEFT JOIN payments p ON p.order_id = o.id";
if (!empty($where)) {
    $sql .= ' WHERE ' . implode(' AND ', $where);
}
$sql .= ' ORDER BY o.entry_date DESC, o.id DESC';

$stmt = $pdo->prepare($sql);
$stmt->execute($params);
$orders = $stmt->fetchAll();

// Ambil data modal notify jika diminta lewat query
$autoNotifyOrder = null;
if ($notifyModalId > 0) {
    $nStmt = $pdo->prepare(
        "SELECT o.id, o.order_number, o.weight_kg, o.total_amount, o.status,
                COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') AS customer_name,
                COALESCE(c.phone, NULLIF(o.customer_phone_snapshot, ''), '-') AS customer_phone,
                s.name AS service_name, s.unit_type AS service_unit_type,
                COALESCE(p.payment_status, 'Belum Lunas') AS payment_status
         FROM orders o
         LEFT JOIN customers c ON c.id = o.customer_id
         JOIN services s ON s.id = o.service_id
         LEFT JOIN payments p ON p.order_id = o.id
         WHERE o.id = ? LIMIT 1"
    );
    $nStmt->execute([$notifyModalId]);
    $autoNotifyOrder = $nStmt->fetch() ?: null;
}

$pageTitle = 'Kelola Pesanan';
$activeMenu = 'orders';
require __DIR__ . '/includes/layout_start.php';
?>

<div class="space-y-6">
  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="font-display text-2xl font-bold text-slate-900">Cari &amp; Kelola Pesanan</h1>
      <p class="text-sm text-slate-600 mt-0.5">
        <?= $isKepala
            ? 'Cari transaksi, tinjau pengajuan pembatalan pegawai, dan perbarui progres cucian.'
            : 'Lihat daftar pesanan, ajukan pembatalan dengan alasan ke Kepala Toko, dan hubungi pelanggan saat selesai.' ?>
      </p>
    </div>
    <?php if ($isKepala): ?>
      <a href="create_order.php" class="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap">
        + Catat Pesanan Baru
      </a>
    <?php endif; ?>
  </div>

  <?php if ($isKepala && $pendingCancelCount > 0): ?>
    <div class="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <p class="text-sm font-semibold text-amber-900">Ada <?= $pendingCancelCount ?> pengajuan pembatalan pesanan menunggu persetujuan Anda</p>
        <p class="text-xs text-amber-800 mt-0.5">Tinjau alasan pembatalan dari pegawai untuk menyetujui atau menolak pembatalan.</p>
      </div>
      <a href="orders.php?cancel_status=Pending" class="px-3.5 py-2 text-xs font-semibold text-amber-900 bg-amber-200 hover:bg-amber-300 rounded-lg whitespace-nowrap self-start sm:self-center">
        Lihat Pengajuan Batal (<?= $pendingCancelCount ?>)
      </a>
    </div>
  <?php endif; ?>

  <!-- Filter Toolbar -->
  <form method="get" class="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
    <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <div class="flex gap-2 flex-1 max-w-lg">
        <input type="text" name="q" value="<?= e($q) ?>" placeholder="Cari nomor pesanan (LND-...) atau nama pelanggan..."
               class="flex-1 px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600">
        <button type="submit" class="px-4 py-2 text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 rounded-lg whitespace-nowrap">Cari</button>
      </div>

      <div class="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
        <?php foreach (['' => 'Semua', 'Cuci' => 'Cuci', 'Gosok' => 'Gosok', 'Selesai' => 'Selesai', 'Dibatalkan' => 'Dibatalkan'] as $val => $label): ?>
          <?php
            $tabQuery = http_build_query(array_filter([
                'q'         => $q,
                'status'    => $val,
                'date_from' => $dateFrom,
                'date_to'   => $dateTo,
            ], fn($v) => $v !== ''));
            $isActiveTab = $statusFilter === $val && $cancelFilter === '';
          ?>
          <a href="orders.php<?= $tabQuery !== '' ? '?' . e($tabQuery) : '' ?>"
             class="px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap <?= $isActiveTab ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900' ?>">
            <?= e($label) ?>
          </a>
        <?php endforeach; ?>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
      <input type="hidden" name="status" value="<?= e($statusFilter) ?>">
      <?php if ($cancelFilter !== ''): ?>
        <input type="hidden" name="cancel_status" value="<?= e($cancelFilter) ?>">
      <?php endif; ?>
      <span class="text-xs text-slate-600">Rentang Tanggal Masuk:</span>
      <input type="date" name="date_from" value="<?= e($dateFrom) ?>" class="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600">
      <span class="text-xs text-slate-400">s/d</span>
      <input type="date" name="date_to" value="<?= e($dateTo) ?>" class="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600">
      <button type="submit" class="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">Terapkan</button>
      <?php if ($q !== '' || $statusFilter !== '' || $cancelFilter !== '' || $dateFrom !== '' || $dateTo !== ''): ?>
        <a href="orders.php" class="px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg">Reset Filter</a>
      <?php endif; ?>
      <span class="ml-auto text-xs font-medium text-slate-500 tabular-nums">Menampilkan <?= count($orders) ?> pesanan</span>
    </div>
  </form>

  <!-- Tabel Pesanan -->
  <div class="bg-white border border-slate-200 rounded-xl overflow-hidden">
    <div class="overflow-x-auto">
      <table class="w-full text-left border-collapse">
        <thead>
          <tr class="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
            <th class="py-3 px-4">Nomor Pesanan</th>
            <th class="py-3 px-4">Pelanggan</th>
            <th class="py-3 px-4">Tanggal Masuk</th>
            <th class="py-3 px-4">Jenis Layanan</th>
            <th class="py-3 px-4 text-right">Jumlah</th>
            <th class="py-3 px-4 text-right">Total Pembayaran</th>
            <th class="py-3 px-4">Status</th>
            <th class="py-3 px-4">Ubah Cepat</th>
            <th class="py-3 px-4 text-right">Aksi</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 text-sm">
          <?php if (empty($orders)): ?>
            <tr><td colspan="9" class="py-12 text-center text-slate-500">Tidak ada pesanan yang cocok dengan filter saat ini.</td></tr>
          <?php else: ?>
            <?php foreach ($orders as $o): ?>
              <?php
                $isCancelled = $o['status'] === 'Dibatalkan';
                $isPendingCancel = ($o['cancel_request_status'] ?? '') === 'Pending';
                $waUrl = build_finish_wa_url($o);
                $qtyText = format_quantity($o['weight_kg'], $o['service_unit_type'] ?? 'kg');
                $payText = $o['payment_status'] === 'Lunas'
                    ? 'Status pembayaran: Lunas.'
                    : 'Total tagihan: ' . format_rupiah((int) $o['total_amount']) . ' (Belum Lunas).';
                $waMessage = "Halo Kak {$o['customer_name']}, laundry Anda dengan nomor pesanan {$o['order_number']} ({$o['service_name']} - {$qtyText}) sudah SELESAI dan siap diambil. {$payText} Terima kasih!";
              ?>
              <tr class="hover:bg-slate-50/80 <?= $isCancelled ? 'bg-slate-50/50 opacity-80' : '' ?>">
                <td class="py-3 px-4 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap"><?= e($o['order_number']) ?></td>
                <td class="py-3 px-4">
                  <p class="font-medium text-slate-900 whitespace-nowrap"><?= e($o['customer_name']) ?></p>
                  <p class="text-xs text-slate-500 tabular-nums"><?= e($o['customer_phone']) ?></p>
                </td>
                <td class="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap"><?= e(format_date_id((string) $o['entry_date'], true)) ?></td>
                <td class="py-3 px-4 text-slate-700 whitespace-nowrap"><?= e($o['service_name']) ?></td>
                <td class="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap"><?= e($qtyText) ?></td>
                <td class="py-3 px-4 text-right whitespace-nowrap">
                  <p class="font-mono tabular-nums font-medium text-slate-900 <?= $isCancelled ? 'line-through text-slate-400' : '' ?>"><?= e(format_rupiah((int) $o['total_amount'])) ?></p>
                  <div class="mt-0.5"><?= render_payment_status_badge((string) $o['payment_status']) ?></div>
                </td>
                <td class="py-3 px-4 space-y-1">
                  <div><?= render_order_status_badge((string) $o['status']) ?></div>
                  <?php if (!$isCancelled && ($badge = render_cancel_request_badge($o['cancel_request_status'] ?? null)) !== ''): ?>
                    <div><?= $badge ?></div>
                  <?php endif; ?>
                  <?php if ($o['status'] === 'Selesai'): ?>
                    <div><?= render_customer_notified_badge((int) ($o['customer_notified'] ?? 0)) ?></div>
                  <?php endif; ?>
                </td>
                <td class="py-3 px-4">
                  <?php if ($isCancelled): ?>
                    <span class="text-xs text-slate-400 italic">Dibatalkan</span>
                  <?php else: ?>
                    <form method="post">
                      <?= csrf_field() ?>
                      <input type="hidden" name="action" value="quick_status">
                      <input type="hidden" name="order_id" value="<?= (int) $o['id'] ?>">
                      <input type="hidden" name="return_q" value="<?= e($q) ?>">
                      <input type="hidden" name="return_status" value="<?= e($statusFilter) ?>">
                      <input type="hidden" name="return_cancel_status" value="<?= e($cancelFilter) ?>">
                      <input type="hidden" name="return_date_from" value="<?= e($dateFrom) ?>">
                      <input type="hidden" name="return_date_to" value="<?= e($dateTo) ?>">
                      <select name="status" onchange="this.form.submit()" aria-label="Ubah status <?= e($o['order_number']) ?>"
                              class="px-2.5 py-1 text-xs font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
                        <?php foreach (['Cuci', 'Gosok', 'Selesai'] as $st): ?>
                          <option value="<?= $st ?>" <?= $o['status'] === $st ? 'selected' : '' ?>><?= $st ?></option>
                        <?php endforeach; ?>
                      </select>
                    </form>
                  <?php endif; ?>
                </td>
                <td class="py-3 px-4 text-right whitespace-nowrap space-x-1">
                  <a href="order_detail.php?id=<?= (int) $o['id'] ?>" class="px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg inline-block">Detail</a>

                  <?php if ($o['status'] === 'Selesai'): ?>
                    <button type="button"
                            data-id="<?= (int) $o['id'] ?>"
                            data-order="<?= e($o['order_number']) ?>"
                            data-name="<?= e($o['customer_name']) ?>"
                            data-phone="<?= e($o['customer_phone']) ?>"
                            data-wa="<?= e($waUrl ?? '') ?>"
                            data-msg="<?= e($waMessage) ?>"
                            onclick="openNotifyModalFromBtn(this)"
                            class="px-2.5 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg inline-block">
                      Hubungi Cust
                    </button>
                  <?php endif; ?>

                  <?php if ($isPendingCancel && $isKepala): ?>
                    <button type="button"
                            data-id="<?= (int) $o['id'] ?>"
                            data-order="<?= e($o['order_number']) ?>"
                            data-requester="<?= e($o['cancel_requested_by_name'] ?? 'Pegawai') ?>"
                            data-reason="<?= e($o['cancel_reason'] ?? '') ?>"
                            onclick="openReviewModal(this)"
                            class="px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-100 hover:bg-amber-200 rounded-lg inline-block">
                      Tinjau Batal
                    </button>
                  <?php elseif (!$isCancelled && !$isPendingCancel): ?>
                    <button type="button"
                            data-id="<?= (int) $o['id'] ?>"
                            data-order="<?= e($o['order_number']) ?>"
                            onclick="openCancelModal(this)"
                            class="px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg inline-block">
                      <?= $isKepala ? 'Batalkan' : 'Ajukan Batal' ?>
                    </button>
                  <?php endif; ?>

                  <?php if ($isKepala): ?>
                    <?php if (!$isCancelled): ?>
                      <a href="edit_order.php?id=<?= (int) $o['id'] ?>" class="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-block">Edit</a>
                    <?php endif; ?>
                    <form method="post" class="inline" data-order="<?= e($o['order_number']) ?>" onsubmit="return confirm('Hapus pesanan ' + this.dataset.order + '? Riwayat dan nominal pembayarannya akan ikut dihapus dari Laporan Keuangan.');">
                      <?= csrf_field() ?>
                      <input type="hidden" name="action" value="delete_order">
                      <input type="hidden" name="order_id" value="<?= (int) $o['id'] ?>">
                      <input type="hidden" name="return_q" value="<?= e($q) ?>">
                      <input type="hidden" name="return_status" value="<?= e($statusFilter) ?>">
                      <input type="hidden" name="return_cancel_status" value="<?= e($cancelFilter) ?>">
                      <input type="hidden" name="return_date_from" value="<?= e($dateFrom) ?>">
                      <input type="hidden" name="return_date_to" value="<?= e($dateTo) ?>">
                      <button type="submit" class="px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg">
                        Hapus
                      </button>
                    </form>
                  <?php endif; ?>
                </td>
              </tr>
            <?php endforeach; ?>
          <?php endif; ?>
        </tbody>
      </table>
    </div>
  </div>
</div>

<!-- Modal Ajukan / Batalkan Pesanan -->
<div id="cancel-modal" class="hidden fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
  <div class="bg-white border border-slate-200 rounded-xl shadow-xl max-w-md w-full overflow-hidden">
    <div class="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
      <h2 class="text-base font-bold text-slate-900">
        <?= $isKepala ? 'Batalkan Pesanan' : 'Ajukan Pembatalan Pesanan' ?> <span id="cancel-order-label" class="font-mono text-blue-700"></span>
      </h2>
      <button type="button" onclick="closeCancelModal()" class="text-slate-500 hover:text-slate-800 px-2 py-1">✕</button>
    </div>
    <form method="post" class="p-6 space-y-4">
      <?= csrf_field() ?>
      <input type="hidden" name="action" value="cancel_request">
      <input type="hidden" name="order_id" id="cancel-order-id" value="">
      <input type="hidden" name="return_q" value="<?= e($q) ?>">
      <input type="hidden" name="return_status" value="<?= e($statusFilter) ?>">
      <input type="hidden" name="return_cancel_status" value="<?= e($cancelFilter) ?>">
      <input type="hidden" name="return_date_from" value="<?= e($dateFrom) ?>">
      <input type="hidden" name="return_date_to" value="<?= e($dateTo) ?>">

      <p class="text-xs text-slate-600">
        <?= $isKepala
            ? 'Pesanan yang dibatalkan langsung tidak dihitung dalam omzet maupun laporan keuangan.'
            : 'Pengajuan pembatalan wajib menyertakan alasan dan menunggu persetujuan Kepala Toko.' ?>
      </p>
      <div>
        <label class="block text-sm font-medium text-slate-700 mb-1">Alasan Pembatalan</label>
        <textarea name="reason" id="cancel-reason-input" rows="3" required minlength="3"
                  placeholder="Contoh: Pelanggan salah input layanan / pelanggan membatalkan sebelum dicuci"
                  class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-600"></textarea>
      </div>
      <div class="flex justify-end gap-2">
        <button type="button" onclick="closeCancelModal()" class="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg">Tutup</button>
        <button type="submit" class="px-4 py-2 text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg">
          <?= $isKepala ? 'Konfirmasi Batal' : 'Kirim Pengajuan' ?>
        </button>
      </div>
    </form>
  </div>
</div>

<!-- Modal Tinjau Pembatalan (Kepala Toko) -->
<?php if ($isKepala): ?>
<div id="review-modal" class="hidden fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
  <div class="bg-white border border-slate-200 rounded-xl shadow-xl max-w-md w-full overflow-hidden">
    <div class="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-amber-50">
      <h2 class="text-base font-bold text-slate-900">Persetujuan Pembatalan <span id="review-order-label" class="font-mono text-amber-800"></span></h2>
      <button type="button" onclick="closeReviewModal()" class="text-slate-500 hover:text-slate-800 px-2 py-1">✕</button>
    </div>
    <form method="post" class="p-6 space-y-4">
      <?= csrf_field() ?>
      <input type="hidden" name="action" value="cancel_review">
      <input type="hidden" name="order_id" id="review-order-id" value="">
      <input type="hidden" name="return_q" value="<?= e($q) ?>">
      <input type="hidden" name="return_status" value="<?= e($statusFilter) ?>">
      <input type="hidden" name="return_cancel_status" value="<?= e($cancelFilter) ?>">
      <input type="hidden" name="return_date_from" value="<?= e($dateFrom) ?>">
      <input type="hidden" name="return_date_to" value="<?= e($dateTo) ?>">

      <div class="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-sm space-y-1">
        <p class="text-xs text-slate-500">Diajukan oleh: <strong id="review-requester" class="text-slate-800"></strong></p>
        <p class="text-slate-800" id="review-reason"></p>
      </div>

      <div>
        <label class="block text-sm font-medium text-slate-700 mb-1">Catatan Kepala Toko (Opsional)</label>
        <input type="text" name="review_note" placeholder="Catatan keputusan..."
               class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
      </div>

      <div class="flex flex-wrap justify-end gap-2">
        <button type="button" onclick="closeReviewModal()" class="px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg">Batal</button>
        <button type="submit" name="decision" value="reject" class="px-3.5 py-2 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">
          Tolak Batal
        </button>
        <button type="submit" name="decision" value="approve" class="px-3.5 py-2 text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg">
          Setujui Pembatalan
        </button>
      </div>
    </form>
  </div>
</div>
<?php endif; ?>

<!-- Modal Notifikasi Kontak Pelanggan Saat Selesai -->
<?php
  $autoWaUrl = $autoNotifyOrder ? build_finish_wa_url($autoNotifyOrder) : null;
  $autoQty = $autoNotifyOrder ? format_quantity($autoNotifyOrder['weight_kg'], $autoNotifyOrder['service_unit_type'] ?? 'kg') : '';
  $autoPay = $autoNotifyOrder
      ? ($autoNotifyOrder['payment_status'] === 'Lunas' ? 'Status pembayaran: Lunas.' : 'Total tagihan: ' . format_rupiah((int) $autoNotifyOrder['total_amount']) . ' (Belum Lunas).')
      : '';
  $autoMsg = $autoNotifyOrder
      ? "Halo Kak {$autoNotifyOrder['customer_name']}, laundry Anda dengan nomor pesanan {$autoNotifyOrder['order_number']} ({$autoNotifyOrder['service_name']} - {$autoQty}) sudah SELESAI dan siap diambil. {$autoPay} Terima kasih!"
      : '';
?>
<div id="notify-modal" class="<?= $autoNotifyOrder ? '' : 'hidden' ?> fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
  <div class="bg-white border border-slate-200 rounded-xl shadow-xl max-w-lg w-full overflow-hidden">
    <div class="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-emerald-50">
      <div>
        <h2 class="text-base font-bold text-slate-900">Laundry Selesai · Beritahu Pelanggan?</h2>
        <p class="text-xs text-emerald-800 mt-0.5">
          Pesanan <span id="notify-order-label" class="font-mono font-semibold"><?= e($autoNotifyOrder['order_number'] ?? '') ?></span>
          — <span id="notify-cust-label"><?= e($autoNotifyOrder['customer_name'] ?? '') ?></span>
          (<span id="notify-phone-label" class="font-mono"><?= e($autoNotifyOrder['customer_phone'] ?? '') ?></span>)
        </p>
      </div>
      <button type="button" onclick="closeNotifyModal()" class="text-slate-500 hover:text-slate-800 px-2 py-1">✕</button>
    </div>

    <div class="p-6 space-y-4">
      <div>
        <label class="block text-xs font-semibold text-slate-600 mb-1">Draft Pesan Pengambilan untuk Pelanggan</label>
        <textarea id="notify-message-box" rows="4"
                  class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"><?= e($autoMsg) ?></textarea>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <a id="notify-wa-link"
           href="<?= e($autoWaUrl ?? '#') ?>"
           target="_blank"
           rel="noopener noreferrer"
           class="<?= $autoWaUrl ? '' : 'hidden' ?> px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg inline-flex items-center gap-1.5">
          Kirim via WhatsApp
        </a>
        <button type="button" onclick="copyNotifyMessage()" class="px-3.5 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">
          Salin Pesan
        </button>
        <span id="notify-copy-feedback" class="text-xs text-emerald-700 font-medium hidden">Pesan disalin!</span>
      </div>

      <form method="post" class="pt-3 border-t border-slate-200 flex flex-wrap justify-end gap-2">
        <?= csrf_field() ?>
        <input type="hidden" name="action" value="notify_customer">
        <input type="hidden" name="order_id" id="notify-order-id" value="<?= (int) ($autoNotifyOrder['id'] ?? 0) ?>">
        <input type="hidden" name="return_q" value="<?= e($q) ?>">
        <input type="hidden" name="return_status" value="<?= e($statusFilter) ?>">
        <input type="hidden" name="return_cancel_status" value="<?= e($cancelFilter) ?>">
        <input type="hidden" name="return_date_from" value="<?= e($dateFrom) ?>">
        <input type="hidden" name="return_date_to" value="<?= e($dateTo) ?>">

        <button type="submit" name="notified" value="2" class="px-3.5 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg">
          Tidak Perlu / Lewati
        </button>
        <button type="submit" name="notified" value="1" class="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg">
          Tandai Sudah Diberitahu
        </button>
      </form>
    </div>
  </div>
</div>

<script>
  function openCancelModal(btn) {
    document.getElementById('cancel-order-id').value = btn.dataset.id;
    document.getElementById('cancel-order-label').textContent = btn.dataset.order;
    document.getElementById('cancel-reason-input').value = '';
    document.getElementById('cancel-modal').classList.remove('hidden');
  }
  function closeCancelModal() {
    document.getElementById('cancel-modal').classList.add('hidden');
  }

  function openReviewModal(btn) {
    const modal = document.getElementById('review-modal');
    if (!modal) return;
    document.getElementById('review-order-id').value = btn.dataset.id;
    document.getElementById('review-order-label').textContent = btn.dataset.order;
    document.getElementById('review-requester').textContent = btn.dataset.requester;
    document.getElementById('review-reason').textContent = btn.dataset.reason;
    modal.classList.remove('hidden');
  }
  function closeReviewModal() {
    const modal = document.getElementById('review-modal');
    if (modal) modal.classList.add('hidden');
  }

  function openNotifyModalFromBtn(btn) {
    document.getElementById('notify-order-id').value = btn.dataset.id;
    document.getElementById('notify-order-label').textContent = btn.dataset.order;
    document.getElementById('notify-cust-label').textContent = btn.dataset.name;
    document.getElementById('notify-phone-label').textContent = btn.dataset.phone;
    document.getElementById('notify-message-box').value = btn.dataset.msg || '';
    const waLink = document.getElementById('notify-wa-link');
    if (btn.dataset.wa) {
      waLink.href = btn.dataset.wa;
      waLink.classList.remove('hidden');
    } else {
      waLink.classList.add('hidden');
    }
    document.getElementById('notify-copy-feedback').classList.add('hidden');
    document.getElementById('notify-modal').classList.remove('hidden');
  }
  function closeNotifyModal() {
    document.getElementById('notify-modal').classList.add('hidden');
  }
  function copyNotifyMessage() {
    const txt = document.getElementById('notify-message-box').value;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(() => {
        document.getElementById('notify-copy-feedback').classList.remove('hidden');
      });
    }
  }
</script>

<?php require __DIR__ . '/includes/layout_end.php'; ?>
