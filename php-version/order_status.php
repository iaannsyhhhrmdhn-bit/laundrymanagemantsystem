<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/functions.php';

$user = require_auth();
$pdo = get_db();

// Proses klik langsung tahap progres
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'set_stage') {
    if (!verify_csrf()) {
        set_flash('error', 'Token keamanan tidak valid.');
        redirect('order_status.php');
    }

    $orderId = (int) ($_POST['order_id'] ?? 0);
    $newStatus = (string) ($_POST['status'] ?? '');
    $note = trim((string) ($_POST['notes'] ?? ''));
    $returnStage = (string) ($_POST['return_stage'] ?? '');

    if ($orderId > 0 && in_array($newStatus, ['Cuci', 'Gosok', 'Selesai'], true)) {
        $stmtCurr = $pdo->prepare('SELECT status, order_number FROM orders WHERE id = ? LIMIT 1');
        $stmtCurr->execute([$orderId]);
        $curr = $stmtCurr->fetch();
        if ($curr) {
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
            )->execute([$orderId, $curr['status'], $newStatus, (int) $user['id'], $user['name'], $note !== '' ? $note : $defaultNotes[$newStatus]]);
            $pdo->commit();
            set_flash('success', "Status pesanan {$curr['order_number']} diperbarui menjadi {$newStatus}.");
        }
    }

    $qs = http_build_query(array_filter(['stage' => $returnStage, 'selected' => $orderId], fn($v) => $v !== '' && $v !== 0));
    redirect('order_status.php' . ($qs !== '' ? '?' . $qs : ''));
}

// Hitung jumlah tiap tahap
$counts = ['Cuci' => 0, 'Gosok' => 0, 'Selesai' => 0];
foreach ($pdo->query('SELECT status, COUNT(*) AS cnt FROM orders GROUP BY status')->fetchAll() as $r) {
    $counts[(string) $r['status']] = (int) $r['cnt'];
}

$stageFilter = (string) ($_GET['stage'] ?? '');
if (!in_array($stageFilter, ['Cuci', 'Gosok', 'Selesai'], true)) {
    $stageFilter = '';
}
$q = trim((string) ($_GET['q'] ?? ''));

$where = [];
$params = [];
if ($stageFilter !== '') {
    $where[] = 'o.status = ?';
    $params[] = $stageFilter;
}
if ($q !== '') {
    $where[] = "(LOWER(o.order_number) LIKE ? OR LOWER(COALESCE(c.name, o.customer_name_snapshot, '')) LIKE ?)";
    $like = '%' . mb_strtolower($q) . '%';
    $params[] = $like;
    $params[] = $like;
}

$sql = "SELECT o.id, o.order_number, o.weight_kg, o.status, o.entry_date,
               COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') AS customer_name,
               s.name AS service_name
        FROM orders o
        LEFT JOIN customers c ON c.id = o.customer_id
        JOIN services s ON s.id = o.service_id";
if (!empty($where)) {
    $sql .= ' WHERE ' . implode(' AND ', $where);
}
$sql .= ' ORDER BY o.entry_date DESC, o.id DESC';

$stmtList = $pdo->prepare($sql);
$stmtList->execute($params);
$orderList = $stmtList->fetchAll();

$selectedId = (int) ($_GET['selected'] ?? 0);
if ($selectedId <= 0 && !empty($orderList)) {
    $selectedId = (int) $orderList[0]['id'];
}

$detailOrder = null;
$history = [];
if ($selectedId > 0) {
    $dStmt = $pdo->prepare(
        "SELECT o.*,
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
    $dStmt->execute([$selectedId]);
    $detailOrder = $dStmt->fetch() ?: null;

    if ($detailOrder) {
        $hStmt = $pdo->prepare(
            'SELECT previous_status, new_status, changed_by_name, notes, changed_at
             FROM status_history WHERE order_id = ? ORDER BY changed_at ASC, id ASC'
        );
        $hStmt->execute([$selectedId]);
        $history = $hStmt->fetchAll();
    }
}

$stages = ['Cuci', 'Gosok', 'Selesai'];
$pageTitle = 'Pantau Status';
$activeMenu = 'order-status';
require __DIR__ . '/includes/layout_start.php';
?>

<div class="space-y-6">
  <div>
    <h1 class="font-display text-2xl font-bold text-slate-900">Pemantauan Status Pengerjaan Cucian</h1>
    <p class="text-sm text-slate-600 mt-0.5">Pantau tahap pencucian, penyetrikaan, hingga selesai dan perbarui progres secara langsung.</p>
  </div>

  <!-- 3 Kartu Ringkasan Tahap -->
  <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
    <a href="order_status.php<?= $stageFilter === 'Cuci' ? '' : '?stage=Cuci' ?>"
       class="p-4 rounded-xl border transition-colors flex items-center justify-between <?= $stageFilter === 'Cuci' ? 'bg-blue-50 border-blue-400' : 'bg-white border-slate-200 hover:border-blue-300' ?>">
      <div>
        <p class="text-xs font-semibold text-blue-700">Tahap 1 · Proses Cuci</p>
        <p class="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1"><?= $counts['Cuci'] ?></p>
      </div>
      <span class="px-2.5 py-1 text-xs font-semibold rounded-lg bg-blue-100 text-blue-700">Cuci</span>
    </a>

    <a href="order_status.php<?= $stageFilter === 'Gosok' ? '' : '?stage=Gosok' ?>"
       class="p-4 rounded-xl border transition-colors flex items-center justify-between <?= $stageFilter === 'Gosok' ? 'bg-amber-50 border-amber-400' : 'bg-white border-slate-200 hover:border-amber-300' ?>">
      <div>
        <p class="text-xs font-semibold text-amber-700">Tahap 2 · Proses Gosok</p>
        <p class="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1"><?= $counts['Gosok'] ?></p>
      </div>
      <span class="px-2.5 py-1 text-xs font-semibold rounded-lg bg-amber-100 text-amber-700">Gosok</span>
    </a>

    <a href="order_status.php<?= $stageFilter === 'Selesai' ? '' : '?stage=Selesai' ?>"
       class="p-4 rounded-xl border transition-colors flex items-center justify-between <?= $stageFilter === 'Selesai' ? 'bg-emerald-50 border-emerald-400' : 'bg-white border-slate-200 hover:border-emerald-300' ?>">
      <div>
        <p class="text-xs font-semibold text-emerald-700">Tahap 3 · Selesai</p>
        <p class="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1"><?= $counts['Selesai'] ?></p>
      </div>
      <span class="px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-100 text-emerald-700">Selesai</span>
    </a>
  </div>

  <!-- Master-Detail -->
  <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
    <!-- Daftar Kiri -->
    <div class="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[680px]">
      <div class="p-4 border-b border-slate-200 space-y-3">
        <form method="get" class="flex gap-2">
          <?php if ($stageFilter !== ''): ?>
            <input type="hidden" name="stage" value="<?= e($stageFilter) ?>">
          <?php endif; ?>
          <input type="text" name="q" value="<?= e($q) ?>" placeholder="Cari nomor pesanan atau pelanggan..."
                 class="flex-1 px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600">
          <button type="submit" class="px-3 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg">Cari</button>
        </form>
        <div class="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <?php foreach (['' => 'Semua', 'Cuci' => 'Cuci', 'Gosok' => 'Gosok', 'Selesai' => 'Selesai'] as $val => $lbl): ?>
            <a href="order_status.php<?= $val !== '' ? '?stage=' . $val : '' ?>"
               class="flex-1 text-center py-1.5 text-xs font-medium rounded-md <?= $stageFilter === $val ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900' ?>">
              <?= $lbl ?>
            </a>
          <?php endforeach; ?>
        </div>
      </div>

      <div class="divide-y divide-slate-100 overflow-y-auto flex-1">
        <?php if (empty($orderList)): ?>
          <p class="p-8 text-center text-sm text-slate-500">Tidak ada pesanan pada tahap ini.</p>
        <?php else: ?>
          <?php foreach ($orderList as $item): ?>
            <?php
              $isSelected = (int) $item['id'] === $selectedId;
              $stIdx = array_search($item['status'], $stages, true);
              $qsItem = http_build_query(array_filter(['stage' => $stageFilter, 'q' => $q, 'selected' => (int) $item['id']], fn($v) => $v !== ''));
            ?>
            <a href="order_status.php?<?= e($qsItem) ?>" class="block p-4 transition-colors <?= $isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50' ?>">
              <div class="flex items-center justify-between gap-2">
                <span class="font-mono text-xs font-semibold text-blue-700"><?= e($item['order_number']) ?></span>
                <?= render_order_status_badge((string) $item['status']) ?>
              </div>
              <p class="text-sm font-semibold text-slate-900 mt-1"><?= e($item['customer_name']) ?></p>
              <p class="text-xs text-slate-500 mt-0.5"><?= e($item['service_name']) ?> · <?= e(format_weight($item['weight_kg'])) ?></p>
              <div class="grid grid-cols-3 gap-1.5 mt-3">
                <?php foreach ($stages as $idx => $st): ?>
                  <div>
                    <div class="h-1.5 rounded-full <?= $idx <= $stIdx ? 'bg-blue-600' : 'bg-slate-200' ?>"></div>
                    <p class="text-[11px] font-medium mt-1 <?= $idx <= $stIdx ? 'text-blue-700' : 'text-slate-400' ?>"><?= $st ?></p>
                  </div>
                <?php endforeach; ?>
              </div>
            </a>
          <?php endforeach; ?>
        <?php endif; ?>
      </div>
    </div>

    <!-- Detail Kanan -->
    <div class="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 min-h-[480px]">
      <?php if (!$detailOrder): ?>
        <div class="py-20 text-center text-slate-500 text-sm">Pilih salah satu pesanan di sebelah kiri untuk memantau progresnya.</div>
      <?php else: ?>
        <?php $currIdx = array_search($detailOrder['status'], $stages, true); ?>
        <div class="space-y-6">
          <div class="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <span class="font-mono text-xs font-semibold text-blue-700"><?= e($detailOrder['order_number']) ?></span>
              <h2 class="font-display text-xl font-bold text-slate-900 mt-0.5"><?= e($detailOrder['customer_name']) ?></h2>
              <p class="text-xs text-slate-500 mt-0.5">
                Masuk <?= e(format_date_id((string) $detailOrder['entry_date'], true)) ?> · Estimasi selesai <?= e(format_date_id((string) $detailOrder['estimated_finish_date'], true)) ?>
              </p>
            </div>
            <?= render_order_status_badge((string) $detailOrder['status']) ?>
          </div>

          <form method="post" class="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <?= csrf_field() ?>
            <input type="hidden" name="action" value="set_stage">
            <input type="hidden" name="order_id" value="<?= (int) $detailOrder['id'] ?>">
            <input type="hidden" name="return_stage" value="<?= e($stageFilter) ?>">
            <p class="text-xs font-semibold text-slate-600">Klik Tahap Pengerjaan Terbaru</p>
            <div class="grid grid-cols-3 gap-2.5">
              <?php foreach ($stages as $idx => $st): ?>
                <?php $isCurrent = $detailOrder['status'] === $st; ?>
                <button type="submit" name="status" value="<?= $st ?>"
                        class="p-3 rounded-xl border text-left transition-colors <?= $isCurrent ? 'bg-blue-600 text-white border-blue-600' : ($idx <= $currIdx ? 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100' : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300') ?>">
                  <span class="text-[11px] font-mono">0<?= $idx + 1 ?></span>
                  <p class="text-sm font-semibold mt-1"><?= $st ?></p>
                  <p class="text-[11px] mt-0.5 <?= $isCurrent ? 'text-blue-100' : 'text-slate-500' ?>">
                    <?= $isCurrent ? 'Status saat ini' : 'Ubah ke ' . $st ?>
                  </p>
                </button>
              <?php endforeach; ?>
            </div>
            <input type="text" name="notes" placeholder="Catatan progres opsional sebelum klik tombol tahap di atas..."
                   class="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
          </form>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div class="border border-slate-200 rounded-xl p-4 space-y-1.5">
              <p class="text-xs font-semibold text-slate-500">Kontak Pelanggan</p>
              <p class="font-medium text-slate-900"><?= e($detailOrder['customer_name']) ?></p>
              <p class="font-mono text-xs text-slate-600 tabular-nums"><?= e($detailOrder['customer_phone']) ?></p>
              <p class="text-slate-600 text-xs"><?= e($detailOrder['customer_address']) ?></p>
            </div>
            <div class="border border-slate-200 rounded-xl p-4 space-y-1.5">
              <p class="text-xs font-semibold text-slate-500">Detail Cucian</p>
              <div class="flex justify-between"><span class="text-slate-600">Layanan</span><span class="font-medium"><?= e($detailOrder['service_name']) ?></span></div>
              <div class="flex justify-between"><span class="text-slate-600">Berat</span><span class="font-mono tabular-nums"><?= e(format_weight($detailOrder['weight_kg'])) ?></span></div>
              <div class="flex justify-between"><span class="text-slate-600">Total</span><span class="font-mono tabular-nums font-semibold text-blue-700"><?= e(format_rupiah((int) $detailOrder['total_amount'])) ?></span></div>
              <div class="flex justify-between items-center pt-1">
                <span class="text-xs text-slate-500"><?= e($detailOrder['payment_method']) ?></span>
                <?= render_payment_status_badge((string) $detailOrder['payment_status']) ?>
              </div>
            </div>
          </div>

          <?php if (trim((string) $detailOrder['notes']) !== ''): ?>
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-sm text-slate-700">
              <strong>Catatan:</strong> <?= e($detailOrder['notes']) ?>
            </div>
          <?php endif; ?>

          <div>
            <h3 class="text-sm font-semibold text-slate-900 mb-3">Log Riwayat Pengerjaan</h3>
            <div class="space-y-3">
              <?php foreach ($history as $h): ?>
                <div class="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100 last:border-b-0">
                  <div>
                    <p class="text-sm font-medium text-slate-900">
                      <?= $h['previous_status'] ? e($h['previous_status']) . ' → ' . e($h['new_status']) : 'Masuk tahap ' . e($h['new_status']) ?>
                    </p>
                    <p class="text-xs text-slate-600 mt-0.5"><?= e($h['notes']) ?></p>
                    <p class="text-[11px] text-slate-400">Petugas: <?= e($h['changed_by_name']) ?></p>
                  </div>
                  <span class="text-xs font-mono tabular-nums text-slate-500"><?= e(format_date_id((string) $h['changed_at'], true)) ?></span>
                </div>
              <?php endforeach; ?>
            </div>
          </div>
        </div>
      <?php endif; ?>
    </div>
  </div>
</div>

<?php require __DIR__ . '/includes/layout_end.php'; ?>
