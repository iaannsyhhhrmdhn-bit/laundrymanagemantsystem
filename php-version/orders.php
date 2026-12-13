<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/functions.php';

$user = require_auth();
$pdo = get_db();
$isKepala = $user['role'] === 'kepala_toko';

// Proses ubah status cepat
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'quick_status') {
    if (!verify_csrf()) {
        set_flash('error', 'Token keamanan tidak valid.');
        redirect('orders.php');
    }

    $orderId = (int) ($_POST['order_id'] ?? 0);
    $newStatus = (string) ($_POST['status'] ?? '');
    if ($orderId > 0 && in_array($newStatus, ['Cuci', 'Gosok', 'Selesai'], true)) {
        $stmtFind = $pdo->prepare('SELECT id, order_number, status FROM orders WHERE id = ? LIMIT 1');
        $stmtFind->execute([$orderId]);
        $existing = $stmtFind->fetch();
        if ($existing && $existing['status'] !== $newStatus) {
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
        }
    }

    // Kembali dengan query filter tetap terjaga
    $backQuery = http_build_query(array_filter([
        'q'         => $_POST['return_q'] ?? '',
        'status'    => $_POST['return_status'] ?? '',
        'date_from' => $_POST['return_date_from'] ?? '',
        'date_to'   => $_POST['return_date_to'] ?? '',
    ], fn($v) => $v !== ''));
    redirect('orders.php' . ($backQuery !== '' ? '?' . $backQuery : ''));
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

    $backQuery = http_build_query(array_filter([
        'q'         => $_POST['return_q'] ?? '',
        'status'    => $_POST['return_status'] ?? '',
        'date_from' => $_POST['return_date_from'] ?? '',
        'date_to'   => $_POST['return_date_to'] ?? '',
    ], fn($v) => $v !== ''));
    redirect('orders.php' . ($backQuery !== '' ? '?' . $backQuery : ''));
}

// Filter query
$q = trim((string) ($_GET['q'] ?? ''));
$statusFilter = (string) ($_GET['status'] ?? '');
$dateFrom = (string) ($_GET['date_from'] ?? '');
$dateTo = (string) ($_GET['date_to'] ?? '');

$where = [];
$params = [];

if ($q !== '') {
    $where[] = "(LOWER(o.order_number) LIKE ? OR LOWER(COALESCE(c.name, o.customer_name_snapshot, '')) LIKE ? OR LOWER(COALESCE(c.phone, o.customer_phone_snapshot, '')) LIKE ?)";
    $like = '%' . mb_strtolower($q) . '%';
    array_push($params, $like, $like, $like);
}
if (in_array($statusFilter, ['Cuci', 'Gosok', 'Selesai'], true)) {
    $where[] = 'o.status = ?';
    $params[] = $statusFilter;
} else {
    $statusFilter = '';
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
               COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') AS customer_name,
               COALESCE(c.phone, NULLIF(o.customer_phone_snapshot, ''), '-') AS customer_phone,
               s.name AS service_name,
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
            ? 'Cari transaksi, filter status atau tanggal, edit rincian, dan perbarui progres cucian.'
            : 'Lihat daftar pesanan yang perlu dikerjakan dan perbarui status pencucian atau penyetrikaan.' ?>
      </p>
    </div>
    <?php if ($isKepala): ?>
      <a href="create_order.php" class="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap">
        + Catat Pesanan Baru
      </a>
    <?php endif; ?>
  </div>

  <!-- Filter Toolbar -->
  <form method="get" class="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
    <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <div class="flex gap-2 flex-1 max-w-lg">
        <input type="text" name="q" value="<?= e($q) ?>" placeholder="Cari nomor pesanan (LND-...) atau nama pelanggan..."
               class="flex-1 px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600">
        <button type="submit" class="px-4 py-2 text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 rounded-lg whitespace-nowrap">Cari</button>
      </div>

      <div class="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
        <?php foreach (['' => 'Semua', 'Cuci' => 'Cuci', 'Gosok' => 'Gosok', 'Selesai' => 'Selesai'] as $val => $label): ?>
          <?php
            $tabQuery = http_build_query(array_filter([
                'q'         => $q,
                'status'    => $val,
                'date_from' => $dateFrom,
                'date_to'   => $dateTo,
            ], fn($v) => $v !== ''));
            $isActiveTab = $statusFilter === $val;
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
      <span class="text-xs text-slate-600">Rentang Tanggal Masuk:</span>
      <input type="date" name="date_from" value="<?= e($dateFrom) ?>" class="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600">
      <span class="text-xs text-slate-400">s/d</span>
      <input type="date" name="date_to" value="<?= e($dateTo) ?>" class="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600">
      <button type="submit" class="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">Terapkan</button>
      <?php if ($q !== '' || $statusFilter !== '' || $dateFrom !== '' || $dateTo !== ''): ?>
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
            <th class="py-3 px-4 text-right">Berat</th>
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
              <tr class="hover:bg-slate-50/80">
                <td class="py-3 px-4 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap"><?= e($o['order_number']) ?></td>
                <td class="py-3 px-4">
                  <p class="font-medium text-slate-900 whitespace-nowrap"><?= e($o['customer_name']) ?></p>
                  <p class="text-xs text-slate-500 tabular-nums"><?= e($o['customer_phone']) ?></p>
                </td>
                <td class="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap"><?= e(format_date_id((string) $o['entry_date'], true)) ?></td>
                <td class="py-3 px-4 text-slate-700 whitespace-nowrap"><?= e($o['service_name']) ?></td>
                <td class="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap"><?= e(format_weight($o['weight_kg'])) ?></td>
                <td class="py-3 px-4 text-right whitespace-nowrap">
                  <p class="font-mono tabular-nums font-medium text-slate-900"><?= e(format_rupiah((int) $o['total_amount'])) ?></p>
                  <div class="mt-0.5"><?= render_payment_status_badge((string) $o['payment_status']) ?></div>
                </td>
                <td class="py-3 px-4"><?= render_order_status_badge((string) $o['status']) ?></td>
                <td class="py-3 px-4">
                  <form method="post">
                    <?= csrf_field() ?>
                    <input type="hidden" name="action" value="quick_status">
                    <input type="hidden" name="order_id" value="<?= (int) $o['id'] ?>">
                    <input type="hidden" name="return_q" value="<?= e($q) ?>">
                    <input type="hidden" name="return_status" value="<?= e($statusFilter) ?>">
                    <input type="hidden" name="return_date_from" value="<?= e($dateFrom) ?>">
                    <input type="hidden" name="return_date_to" value="<?= e($dateTo) ?>">
                    <select name="status" onchange="this.form.submit()" aria-label="Ubah status <?= e($o['order_number']) ?>"
                            class="px-2.5 py-1 text-xs font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
                      <?php foreach (['Cuci', 'Gosok', 'Selesai'] as $st): ?>
                        <option value="<?= $st ?>" <?= $o['status'] === $st ? 'selected' : '' ?>><?= $st ?></option>
                      <?php endforeach; ?>
                    </select>
                  </form>
                </td>
                <td class="py-3 px-4 text-right whitespace-nowrap space-x-1">
                  <a href="order_detail.php?id=<?= (int) $o['id'] ?>" class="px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg inline-block">Detail</a>
                  <?php if ($isKepala): ?>
                    <a href="edit_order.php?id=<?= (int) $o['id'] ?>" class="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-block">Edit</a>
                    <form method="post" class="inline" data-order="<?= e($o['order_number']) ?>" onsubmit="return confirm('Hapus pesanan ' + this.dataset.order + '? Riwayat dan nominal pembayarannya akan ikut dihapus dari Laporan Keuangan.');">
                      <?= csrf_field() ?>
                      <input type="hidden" name="action" value="delete_order">
                      <input type="hidden" name="order_id" value="<?= (int) $o['id'] ?>">
                      <input type="hidden" name="return_q" value="<?= e($q) ?>">
                      <input type="hidden" name="return_status" value="<?= e($statusFilter) ?>">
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

<?php require __DIR__ . '/includes/layout_end.php'; ?>
