<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/functions.php';

$user = require_role('kepala_toko');
$pdo = get_db();
$orderId = (int) ($_GET['id'] ?? 0);

if ($orderId <= 0) {
    redirect('orders.php');
}

$stmt = $pdo->prepare(
    "SELECT o.*,
            COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') AS customer_name,
            s.unit_type AS service_unit_type,
            COALESCE(p.payment_method, 'Tunai') AS payment_method,
            COALESCE(p.payment_status, 'Lunas') AS payment_status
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

if ($order['status'] === 'Dibatalkan') {
    set_flash('error', 'Pesanan yang sudah dibatalkan tidak dapat diubah.');
    redirect("order_detail.php?id={$orderId}");
}

$services = $pdo->query('SELECT id, name, category, unit_type, price_per_kg FROM services WHERE is_active = 1 ORDER BY id ASC')->fetchAll();
$groupedServices = [];
foreach (['Kiloan', 'Karpet', 'Tas & Sepatu', 'Gorden', 'Boneka'] as $cat) {
    $groupedServices[$cat] = [];
}
foreach ($services as $s) {
    $cat = (string) ($s['category'] ?? 'Kiloan');
    if (!isset($groupedServices[$cat])) {
        $groupedServices[$cat] = [];
    }
    $groupedServices[$cat][] = $s;
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!verify_csrf()) {
        set_flash('error', 'Token keamanan tidak valid.');
        redirect("edit_order.php?id={$orderId}");
    }

    $serviceId = (int) ($_POST['service_id'] ?? 0);
    $weightKg = (float) ($_POST['weight_kg'] ?? 0);
    $pricePerKg = (int) round((float) ($_POST['price_per_kg'] ?? 0));
    $estInput = trim((string) ($_POST['estimated_finish_date'] ?? ''));
    $paymentMethod = (string) ($_POST['payment_method'] ?? 'Tunai');
    $paymentStatus = (string) ($_POST['payment_status'] ?? 'Lunas');
    $notes = trim((string) ($_POST['notes'] ?? ''));

    if (!in_array($paymentMethod, ['Tunai', 'QRIS', 'Transfer Bank'], true)) {
        $paymentMethod = 'Tunai';
    }
    if (!in_array($paymentStatus, ['Lunas', 'Belum Lunas'], true)) {
        $paymentStatus = 'Lunas';
    }
    $estTs = strtotime($estInput);

    if ($serviceId <= 0 || $weightKg <= 0 || $pricePerKg <= 0 || $estTs === false) {
        set_flash('error', 'Pastikan layanan, jumlah/berat, harga, dan estimasi selesai terisi dengan benar.');
    } else {
        $totalAmount = (int) round($weightKg * $pricePerKg);
        $estSql = date('Y-m-d H:i:00', $estTs);

        $pdo->beginTransaction();
        $pdo->prepare(
            'UPDATE orders SET service_id = ?, weight_kg = ?, price_per_kg = ?, total_amount = ?,
                               estimated_finish_date = ?, notes = ? WHERE id = ?'
        )->execute([$serviceId, round($weightKg, 2), $pricePerKg, $totalAmount, $estSql, $notes, $orderId]);

        $pdo->prepare(
            "UPDATE payments
             SET amount = ?, payment_method = ?, payment_status = ?,
                 paid_at = CASE WHEN ? = 'Lunas' THEN COALESCE(paid_at, NOW()) ELSE NULL END
             WHERE order_id = ?"
        )->execute([$totalAmount, $paymentMethod, $paymentStatus, $paymentStatus, $orderId]);
        $pdo->commit();

        set_flash('success', "Pesanan {$order['order_number']} berhasil diperbarui.");
        redirect("order_detail.php?id={$orderId}");
    }
}

$unitLabel = format_unit_label((string) ($order['service_unit_type'] ?? 'kg'));
$estInputVal = date('Y-m-d\TH:i', strtotime((string) $order['estimated_finish_date']));
$pageTitle = 'Edit Pesanan ' . $order['order_number'];
$activeMenu = 'orders';
require __DIR__ . '/includes/layout_start.php';
?>

<div class="max-w-xl space-y-6">
  <div>
    <a href="orders.php" class="text-xs font-medium text-blue-600 hover:underline">← Kembali ke Daftar Pesanan</a>
    <h1 class="font-display text-2xl font-bold text-slate-900 mt-1">Edit Pesanan <?= e($order['order_number']) ?></h1>
    <p class="text-sm text-slate-600 mt-0.5">Pelanggan: <strong><?= e($order['customer_name']) ?></strong></p>
  </div>

  <form method="post" class="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
    <?= csrf_field() ?>

    <div>
      <label class="block text-sm font-medium text-slate-700 mb-1">Jenis Layanan Laundry</label>
      <select name="service_id" id="edit_service" onchange="onEditServiceChange()"
              class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
        <?php foreach ($groupedServices as $catName => $items): ?>
          <?php if (empty($items)) continue; ?>
          <optgroup label="<?= e($catName) ?>">
            <?php foreach ($items as $s): ?>
              <?php $u = format_unit_label((string) ($s['unit_type'] ?? 'kg')); ?>
              <option value="<?= (int) $s['id'] ?>" data-price="<?= (int) $s['price_per_kg'] ?>" data-unit="<?= e($u) ?>"
                      <?= (int) $order['service_id'] === (int) $s['id'] ? 'selected' : '' ?>>
                <?= e($s['name']) ?> (<?= e(format_rupiah((int) $s['price_per_kg'])) ?>/<?= e($u) ?>)
              </option>
            <?php endforeach; ?>
          </optgroup>
        <?php endforeach; ?>
      </select>
    </div>

    <div class="grid grid-cols-2 gap-3">
      <div>
        <label id="edit_weight_label" class="block text-sm font-medium text-slate-700 mb-1">
          <?= $unitLabel === 'kg' ? 'Berat Cucian (kg)' : "Jumlah ({$unitLabel})" ?>
        </label>
        <input type="number" name="weight_kg" id="edit_weight"
               step="<?= $unitLabel === 'kg' ? '0.1' : '1' ?>"
               min="<?= $unitLabel === 'kg' ? '0.1' : '1' ?>"
               required value="<?= e($order['weight_kg']) ?>" oninput="recalcEditTotal()"
               class="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
      </div>
      <div>
        <label id="edit_price_label" class="block text-sm font-medium text-slate-700 mb-1">Harga / <?= e($unitLabel) ?> (Rp)</label>
        <input type="number" name="price_per_kg" id="edit_price" step="500" min="500" required value="<?= (int) $order['price_per_kg'] ?>" oninput="recalcEditTotal()"
               class="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
      </div>
    </div>

    <div class="bg-blue-50 border border-blue-200 rounded-lg px-4 py-3 flex items-center justify-between">
      <span class="text-sm font-medium text-blue-900">Total Pembayaran</span>
      <span id="edit_total" class="text-lg font-bold font-mono tabular-nums text-blue-700"><?= e(format_rupiah((int) $order['total_amount'])) ?></span>
    </div>

    <div>
      <label class="block text-sm font-medium text-slate-700 mb-1">Estimasi Selesai</label>
      <input type="datetime-local" name="estimated_finish_date" required value="<?= e($estInputVal) ?>"
             class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
    </div>

    <div class="grid grid-cols-2 gap-3">
      <div>
        <label class="block text-sm font-medium text-slate-700 mb-1">Metode Pembayaran</label>
        <select name="payment_method" class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg">
          <?php foreach (['Tunai', 'QRIS', 'Transfer Bank'] as $m): ?>
            <option value="<?= $m ?>" <?= $order['payment_method'] === $m ? 'selected' : '' ?>><?= $m ?></option>
          <?php endforeach; ?>
        </select>
      </div>
      <div>
        <label class="block text-sm font-medium text-slate-700 mb-1">Status Pembayaran</label>
        <select name="payment_status" class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg">
          <?php foreach (['Lunas', 'Belum Lunas'] as $ps): ?>
            <option value="<?= $ps ?>" <?= $order['payment_status'] === $ps ? 'selected' : '' ?>><?= $ps ?></option>
          <?php endforeach; ?>
        </select>
      </div>
    </div>

    <div>
      <label class="block text-sm font-medium text-slate-700 mb-1">Catatan Tambahan</label>
      <textarea name="notes" rows="3" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"><?= e($order['notes']) ?></textarea>
    </div>

    <div class="flex justify-end gap-2 pt-2">
      <a href="order_detail.php?id=<?= (int) $order['id'] ?>" class="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg">Batal</a>
      <button type="submit" class="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg">Simpan Perubahan</button>
    </div>
  </form>
</div>

<script>
  function onEditServiceChange() {
    const sel = document.getElementById('edit_service');
    const opt = sel.options[sel.selectedIndex];
    if (opt && opt.dataset.price) {
      document.getElementById('edit_price').value = opt.dataset.price;
      const u = opt.dataset.unit || 'kg';
      const wEl = document.getElementById('edit_weight');
      document.getElementById('edit_weight_label').textContent = u === 'kg' ? 'Berat Cucian (kg)' : 'Jumlah (' + u + ')';
      document.getElementById('edit_price_label').textContent = 'Harga / ' + u + ' (Rp)';
      wEl.step = u === 'kg' ? '0.1' : '1';
      wEl.min = u === 'kg' ? '0.1' : '1';
    }
    recalcEditTotal();
  }
  function recalcEditTotal() {
    const w = parseFloat(document.getElementById('edit_weight').value) || 0;
    const p = parseFloat(document.getElementById('edit_price').value) || 0;
    document.getElementById('edit_total').textContent = 'Rp ' + Math.round(w * p).toLocaleString('id-ID');
  }
</script>

<?php require __DIR__ . '/includes/layout_end.php'; ?>
