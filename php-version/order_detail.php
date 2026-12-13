<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/functions.php';

$user = require_auth();
$pdo = get_db();
$isKepala = $user['role'] === 'kepala_toko';
$orderId = (int) ($_GET['id'] ?? 0);

if ($orderId <= 0) {
    set_flash('error', 'Pesanan tidak valid.');
    redirect('orders.php');
}

// Proses update status pengerjaan
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'update_status') {
    if (!verify_csrf()) {
        set_flash('error', 'Token keamanan tidak valid.');
        redirect("order_detail.php?id={$orderId}");
    }

    $newStatus = (string) ($_POST['status'] ?? '');
    $note = trim((string) ($_POST['notes'] ?? ''));

    if (!in_array($newStatus, ['Cuci', 'Gosok', 'Selesai'], true)) {
        set_flash('error', 'Status pengerjaan harus Cuci, Gosok, atau Selesai.');
    } else {
        $stmtCurr = $pdo->prepare('SELECT status, order_number FROM orders WHERE id = ? LIMIT 1');
        $stmtCurr->execute([$orderId]);
        $curr = $stmtCurr->fetch();
        if ($curr) {
            $defaultNotes = [
                'Cuci'    => 'Pesanan masuk proses pencucian',
                'Gosok'   => 'Cucian sedang dalam tahap setrika uap',
                'Selesai' => 'Pakaian selesai dirapikan dan siap diambil',
            ];
            $finalNote = $note !== '' ? $note : $defaultNotes[$newStatus];

            $pdo->beginTransaction();
            $pdo->prepare('UPDATE orders SET status = ? WHERE id = ?')->execute([$newStatus, $orderId]);
            $pdo->prepare(
                'INSERT INTO status_history (order_id, previous_status, new_status, changed_by, changed_by_name, notes)
                 VALUES (?, ?, ?, ?, ?, ?)'
            )->execute([$orderId, $curr['status'], $newStatus, (int) $user['id'], $user['name'], $finalNote]);
            $pdo->commit();

            set_flash('success', "Status pesanan {$curr['order_number']} berhasil diperbarui menjadi {$newStatus}.");
        }
    }
    redirect("order_detail.php?id={$orderId}");
}

$stmt = $pdo->prepare(
    "SELECT o.*,
            COALESCE(c.customer_code, NULLIF(o.customer_code_snapshot, ''), '-') AS customer_code,
            COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') AS customer_name,
            COALESCE(c.phone, NULLIF(o.customer_phone_snapshot, ''), '-') AS customer_phone,
            COALESCE(c.address, NULLIF(o.customer_address_snapshot, ''), '-') AS customer_address,
            s.name AS service_name,
            COALESCE(p.payment_method, 'Tunai') AS payment_method,
            COALESCE(p.payment_status, 'Belum Lunas') AS payment_status
     FROM orders o
     LEFT JOIN customers c ON c.id = o.customer_id
     JOIN services s ON s.id = o.service_id
     LEFT JOIN payments p ON p.order_id = o.id
     WHERE o.id = ? LIMIT 1"
);
$stmt->execute([$orderId]);
$order = $stmt->fetch();

if (!$order) {
    set_flash('error', 'Pesanan tidak ditemukan.');
    redirect('orders.php');
}

$histStmt = $pdo->prepare(
    'SELECT previous_status, new_status, changed_by_name, notes, changed_at
     FROM status_history WHERE order_id = ? ORDER BY changed_at ASC, id ASC'
);
$histStmt->execute([$orderId]);
$history = $histStmt->fetchAll();

$stages = ['Cuci', 'Gosok', 'Selesai'];
$activeIdx = array_search($order['status'], $stages, true);
if ($activeIdx === false) {
    $activeIdx = 0;
}

$pageTitle = 'Detail Pesanan ' . $order['order_number'];
$activeMenu = 'orders';
require __DIR__ . '/includes/layout_start.php';
?>

<div class="max-w-4xl space-y-6">
  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <a href="orders.php" class="text-xs font-medium text-blue-600 hover:underline">← Kembali ke Daftar Pesanan</a>
      <h1 class="font-display text-2xl font-bold text-slate-900 mt-1">Detail Pesanan <?= e($order['order_number']) ?></h1>
      <p class="text-xs text-slate-500 mt-0.5">
        Masuk <?= e(format_date_id((string) $order['entry_date'], true)) ?> · Estimasi selesai <?= e(format_date_id((string) $order['estimated_finish_date'], true)) ?>
      </p>
    </div>
    <div class="flex items-center gap-2 shrink-0 no-print">
      <button type="button" onclick="window.print()" class="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg">
        Cetak Nota
      </button>
      <?php if ($isKepala): ?>
        <a href="edit_order.php?id=<?= (int) $order['id'] ?>" class="px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg">
          Edit Pesanan
        </a>
      <?php endif; ?>
    </div>
  </div>

  <!-- Progress 3 Tahap -->
  <div class="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
    <div class="flex items-center justify-between">
      <span class="text-xs font-semibold text-slate-600">Progres Pengerjaan Cucian</span>
      <?= render_order_status_badge((string) $order['status']) ?>
    </div>
    <div class="grid grid-cols-3 gap-2.5">
      <?php foreach ($stages as $idx => $st): ?>
        <?php $reached = $idx <= $activeIdx; ?>
        <div class="p-3 rounded-lg border text-xs font-semibold <?= $reached ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-500 border-slate-200' ?>">
          <?= ($idx + 1) . '. ' . $st ?>
        </div>
      <?php endforeach; ?>
    </div>
  </div>

  <!-- Info Pelanggan & Layanan -->
  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
    <div class="bg-white border border-slate-200 rounded-xl p-5 space-y-2 text-sm">
      <h2 class="text-xs font-semibold text-slate-500 mb-2">Informasi Pelanggan</h2>
      <p class="font-semibold text-slate-900"><?= e($order['customer_name']) ?> <span class="font-mono text-xs text-slate-500 font-normal">(<?= e($order['customer_code']) ?>)</span></p>
      <p class="text-slate-600 font-mono text-xs tabular-nums"><?= e($order['customer_phone']) ?></p>
      <p class="text-slate-600"><?= e($order['customer_address']) ?></p>
    </div>

    <div class="bg-white border border-slate-200 rounded-xl p-5 space-y-2 text-sm">
      <h2 class="text-xs font-semibold text-slate-500 mb-2">Rincian Layanan &amp; Biaya</h2>
      <div class="flex justify-between"><span class="text-slate-600">Layanan</span><span class="font-medium text-slate-900"><?= e($order['service_name']) ?></span></div>
      <div class="flex justify-between"><span class="text-slate-600">Berat</span><span class="font-mono tabular-nums"><?= e(format_weight($order['weight_kg'])) ?></span></div>
      <div class="flex justify-between"><span class="text-slate-600">Harga / kg</span><span class="font-mono tabular-nums"><?= e(format_rupiah((int) $order['price_per_kg'])) ?></span></div>
      <div class="pt-2 border-t border-slate-200 flex justify-between items-center">
        <span class="font-semibold text-slate-900">Total Pembayaran</span>
        <span class="text-base font-bold font-mono tabular-nums text-blue-700"><?= e(format_rupiah((int) $order['total_amount'])) ?></span>
      </div>
      <div class="flex justify-between items-center pt-1">
        <span class="text-xs text-slate-500">Metode: <?= e($order['payment_method']) ?></span>
        <?= render_payment_status_badge((string) $order['payment_status']) ?>
      </div>
    </div>
  </div>

  <?php if (trim((string) $order['notes']) !== ''): ?>
    <div class="bg-white border border-slate-200 rounded-xl p-4 text-sm text-slate-700">
      <span class="font-semibold text-slate-900">Catatan Tambahan:</span> <?= e($order['notes']) ?>
    </div>
  <?php endif; ?>

  <!-- Form Update Status -->
  <form method="post" class="bg-blue-50/60 border border-blue-200 rounded-xl p-5 space-y-3 no-print">
    <?= csrf_field() ?>
    <input type="hidden" name="action" value="update_status">
    <h2 class="font-display text-sm font-bold text-slate-900">Perbarui Status Pengerjaan</h2>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
      <?php foreach ($stages as $st): ?>
        <label class="flex items-center gap-2 p-2.5 bg-white border border-slate-200 rounded-lg cursor-pointer hover:border-blue-400">
          <input type="radio" name="status" value="<?= $st ?>" <?= $order['status'] === $st ? 'checked' : '' ?> class="text-blue-600 focus:ring-blue-600">
          <span class="text-sm font-medium text-slate-800"><?= $st ?></span>
        </label>
      <?php endforeach; ?>
    </div>
    <div class="flex flex-col sm:flex-row gap-2">
      <input type="text" name="notes" placeholder="Catatan progres pengerjaan (opsional)..."
             class="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
      <button type="submit" class="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap">
        Simpan Status
      </button>
    </div>
  </form>

  <!-- Timeline Riwayat Status -->
  <div class="bg-white border border-slate-200 rounded-xl p-5">
    <h2 class="font-display text-sm font-bold text-slate-900 mb-4">Riwayat Perubahan Status</h2>
    <div class="space-y-3">
      <?php foreach ($history as $h): ?>
        <div class="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100 last:border-b-0 last:pb-0">
          <div>
            <p class="text-sm font-medium text-slate-900">
              <?= $h['previous_status'] ? e($h['previous_status']) . ' → ' . e($h['new_status']) : 'Masuk tahap ' . e($h['new_status']) ?>
            </p>
            <p class="text-xs text-slate-600 mt-0.5"><?= e($h['notes']) ?></p>
            <p class="text-[11px] text-slate-400 mt-0.5">Oleh: <?= e($h['changed_by_name']) ?></p>
          </div>
          <span class="text-xs font-mono tabular-nums text-slate-500"><?= e(format_date_id((string) $h['changed_at'], true)) ?></span>
        </div>
      <?php endforeach; ?>
    </div>
  </div>
</div>

<?php require __DIR__ . '/includes/layout_end.php'; ?>
