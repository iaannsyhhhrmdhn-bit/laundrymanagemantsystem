<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/functions.php';

$user = require_role('kepala_toko');
$pdo = get_db();

if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'delete_order') {
    if (!verify_csrf()) {
        set_flash('error', 'Token keamanan tidak valid.');
        redirect('operational_report.php');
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
                set_flash('error', 'Gagal menghapus riwayat pesanan.');
            }
        }
    }

    $qs = http_build_query(array_filter([
        'period'     => $_POST['return_period'] ?? 'monthly',
        'start_date' => $_POST['return_start'] ?? '',
        'end_date'   => $_POST['return_end'] ?? '',
    ], fn($v) => $v !== ''));
    redirect('operational_report.php' . ($qs !== '' ? '?' . $qs : ''));
}

$range = resolve_period_range(
    (string) ($_GET['period'] ?? 'monthly'),
    $_GET['start_date'] ?? null,
    $_GET['end_date'] ?? null,
    false
);

$stmt = $pdo->prepare(
    "SELECT o.id, o.order_number, o.entry_date, o.estimated_finish_date,
            o.weight_kg, o.price_per_kg, o.total_amount, o.status,
            o.cancel_request_status,
            COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') AS customer_name,
            COALESCE(c.phone, NULLIF(o.customer_phone_snapshot, ''), '-') AS customer_phone,
            s.name AS service_name,
            s.unit_type AS service_unit_type,
            COALESCE(p.payment_status, 'Belum Lunas') AS payment_status
     FROM orders o
     LEFT JOIN customers c ON c.id = o.customer_id
     JOIN services s ON s.id = o.service_id
     LEFT JOIN payments p ON p.order_id = o.id
     WHERE DATE(o.entry_date) BETWEEN ? AND ?
     ORDER BY o.entry_date DESC, o.id DESC"
);
$stmt->execute([$range['start'], $range['end']]);
$orders = $stmt->fetchAll();

$totalOrders = 0;
$completedOrders = 0;
$washingOrders = 0;
$ironingOrders = 0;
$cancelledOrders = 0;
$totalWeightKg = 0.0;
$totalSatuanCount = 0.0;
$dailyMap = [];

foreach (array_reverse($orders) as $o) {
    $st = (string) $o['status'];
    if ($st === 'Dibatalkan') {
        $cancelledOrders++;
        continue;
    }

    $totalOrders++;
    if (($o['service_unit_type'] ?? 'kg') === 'kg') {
        $totalWeightKg += (float) $o['weight_kg'];
    } else {
        $totalSatuanCount += (float) $o['weight_kg'];
    }

    if ($st === 'Selesai') {
        $completedOrders++;
    } elseif ($st === 'Cuci') {
        $washingOrders++;
    } else {
        $ironingOrders++;
    }

    $d = substr((string) $o['entry_date'], 0, 10);
    if (!isset($dailyMap[$d])) {
        $dailyMap[$d] = ['selesai' => 0, 'proses' => 0];
    }
    if ($st === 'Selesai') {
        $dailyMap[$d]['selesai']++;
    } else {
        $dailyMap[$d]['proses']++;
    }
}
$inProgressOrders = $washingOrders + $ironingOrders;

$exportQuery = http_build_query([
    'type'       => 'operational',
    'period'     => $range['period'],
    'start_date' => $range['start'],
    'end_date'   => $range['end'],
]);

$pageTitle = 'Laporan Operasional';
$activeMenu = 'operational-report';
require __DIR__ . '/includes/layout_start.php';
?>

<div class="space-y-6">
  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="font-display text-2xl font-bold text-slate-900">Laporan Operasional Laundry</h1>
      <p class="text-sm text-slate-600 mt-0.5">
        Periode <?= e($range['label']) ?>: <?= e(format_date_id($range['start'])) ?> – <?= e(format_date_id($range['end'])) ?>
      </p>
    </div>
    <div class="flex items-center gap-2 shrink-0 no-print">
      <button type="button" onclick="window.print()" class="px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap">
        Unduh / Cetak PDF
      </button>
      <a href="export_report.php?<?= e($exportQuery) ?>&amp;format=excel" class="px-3.5 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap">
        Unduh Excel (.csv)
      </a>
    </div>
  </div>

  <!-- Filter Periode -->
  <div class="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 no-print">
    <div class="inline-flex flex-wrap p-1 bg-slate-100 rounded-lg">
      <?php foreach (['daily' => 'Harian', 'weekly' => 'Mingguan', 'monthly' => 'Bulanan', 'custom' => 'Rentang Kustom'] as $key => $lbl): ?>
        <a href="operational_report.php?period=<?= $key ?>"
           class="px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap <?= $range['period'] === $key ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900' ?>">
          <?= $lbl ?>
        </a>
      <?php endforeach; ?>
    </div>

    <form method="get" class="flex flex-wrap items-center gap-2">
      <input type="hidden" name="period" value="custom">
      <input type="date" name="start_date" value="<?= e($range['start']) ?>" class="px-3 py-1.5 text-xs border border-slate-300 rounded-lg">
      <span class="text-xs text-slate-400">s/d</span>
      <input type="date" name="end_date" value="<?= e($range['end']) ?>" class="px-3 py-1.5 text-xs border border-slate-300 rounded-lg">
      <button type="submit" class="px-3 py-1.5 text-xs font-semibold bg-slate-800 text-white hover:bg-slate-900 rounded-lg">Filter</button>
    </form>
  </div>

  <!-- Ringkasan -->
  <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
    <div class="bg-white border border-slate-200 rounded-xl p-4">
      <p class="text-xs font-medium text-slate-600">Total Pesanan Aktif/Selesai</p>
      <p class="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2"><?= $totalOrders ?></p>
      <p class="text-xs text-slate-500 mt-0.5"><?= $cancelledOrders > 0 ? "{$cancelledOrders} pesanan dibatalkan (tidak dihitung)" : 'Pesanan pada periode dipilih' ?></p>
    </div>
    <div class="bg-white border border-slate-200 rounded-xl p-4">
      <p class="text-xs font-medium text-emerald-700">Pesanan Selesai</p>
      <p class="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-2"><?= $completedOrders ?></p>
      <p class="text-xs text-slate-500 mt-0.5">Siap / sudah diambil pelanggan</p>
    </div>
    <div class="bg-white border border-slate-200 rounded-xl p-4">
      <p class="text-xs font-medium text-amber-700">Dalam Proses</p>
      <p class="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-2"><?= $inProgressOrders ?></p>
      <p class="text-xs text-slate-500 mt-0.5"><?= $washingOrders ?> Cuci · <?= $ironingOrders ?> Gosok</p>
    </div>
    <div class="bg-white border border-slate-200 rounded-xl p-4">
      <p class="text-xs font-medium text-slate-600">Total Berat &amp; Satuan</p>
      <p class="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2"><?= e(format_weight($totalWeightKg)) ?></p>
      <p class="text-xs text-slate-500 mt-0.5">
        <?= $totalSatuanCount > 0 ? '+ ' . rtrim(rtrim(number_format($totalSatuanCount, 1, ',', '.'), '0'), ',') . ' item satuan' : 'Akumulasi kilogram cucian' ?>
      </p>
    </div>
  </div>

  <!-- Grafik -->
  <div class="bg-white border border-slate-200 rounded-xl p-5">
    <h2 class="font-display text-base font-bold text-slate-900 mb-4">Grafik Status Operasional Harian</h2>
    <?php if (empty($dailyMap)): ?>
      <p class="py-16 text-center text-sm text-slate-500">Belum ada transaksi pada rentang tanggal ini.</p>
    <?php else: ?>
      <div class="h-64"><canvas id="opChart"></canvas></div>
    <?php endif; ?>
  </div>

  <!-- Tabel Rekap -->
  <div class="bg-white border border-slate-200 rounded-xl overflow-hidden">
    <div class="px-5 py-4 border-b border-slate-200">
      <h2 class="font-display text-base font-bold text-slate-900">Rekap Transaksi Operasional</h2>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full text-left border-collapse">
        <thead>
          <tr class="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
            <th class="py-3 px-4">No. Pesanan</th>
            <th class="py-3 px-4">Pelanggan</th>
            <th class="py-3 px-4">Tanggal Masuk</th>
            <th class="py-3 px-4">Layanan</th>
            <th class="py-3 px-4 text-right">Jumlah</th>
            <th class="py-3 px-4 text-right">Total</th>
            <th class="py-3 px-4">Pembayaran</th>
            <th class="py-3 px-4">Status</th>
            <th class="py-3 px-4 text-right no-print">Aksi</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 text-sm">
          <?php if (empty($orders)): ?>
            <tr><td colspan="9" class="py-10 text-center text-slate-500">Tidak ada transaksi pada periode ini.</td></tr>
          <?php else: ?>
            <?php foreach ($orders as $o): ?>
              <tr class="hover:bg-slate-50/70 <?= $o['status'] === 'Dibatalkan' ? 'opacity-65' : '' ?>">
                <td class="py-3 px-4 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap"><?= e($o['order_number']) ?></td>
                <td class="py-3 px-4 font-medium text-slate-900"><?= e($o['customer_name']) ?></td>
                <td class="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap"><?= e(format_date_id((string) $o['entry_date'], true)) ?></td>
                <td class="py-3 px-4 text-slate-700"><?= e($o['service_name']) ?></td>
                <td class="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap"><?= e(format_quantity($o['weight_kg'], $o['service_unit_type'] ?? 'kg')) ?></td>
                <td class="py-3 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap"><?= e(format_rupiah((int) $o['total_amount'])) ?></td>
                <td class="py-3 px-4"><?= render_payment_status_badge((string) $o['payment_status']) ?></td>
                <td class="py-3 px-4 space-y-1">
                  <div><?= render_order_status_badge((string) $o['status']) ?></div>
                  <?php if ($o['status'] !== 'Dibatalkan' && ($badge = render_cancel_request_badge($o['cancel_request_status'] ?? null)) !== ''): ?>
                    <div><?= $badge ?></div>
                  <?php endif; ?>
                </td>
                <td class="py-3 px-4 text-right no-print">
                  <form method="post" class="inline" data-order="<?= e($o['order_number']) ?>" onsubmit="return confirm('Hapus riwayat pesanan ' + this.dataset.order + '? Transaksi ini juga akan dihapus dari Kelola Pesanan dan Laporan Keuangan.');">
                    <?= csrf_field() ?>
                    <input type="hidden" name="action" value="delete_order">
                    <input type="hidden" name="order_id" value="<?= (int) $o['id'] ?>">
                    <input type="hidden" name="return_period" value="<?= e($range['period']) ?>">
                    <input type="hidden" name="return_start" value="<?= e($range['start']) ?>">
                    <input type="hidden" name="return_end" value="<?= e($range['end']) ?>">
                    <button type="submit" class="px-2.5 py-1 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg">Hapus</button>
                  </form>
                </td>
              </tr>
            <?php endforeach; ?>
          <?php endif; ?>
        </tbody>
      </table>
    </div>
  </div>
</div>

<?php if (!empty($dailyMap)): ?>
<script>
  new Chart(document.getElementById('opChart'), {
    type: 'bar',
    data: {
      labels: <?= json_encode(array_keys($dailyMap)) ?>,
      datasets: [
        {
          label: 'Selesai',
          data: <?= json_encode(array_column($dailyMap, 'selesai')) ?>,
          backgroundColor: '#16A34A',
          borderRadius: 4
        },
        {
          label: 'Dalam Proses',
          data: <?= json_encode(array_column($dailyMap, 'proses')) ?>,
          backgroundColor: '#2563EB',
          borderRadius: 4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: { beginAtZero: true, ticks: { stepSize: 1 }, grid: { color: '#E2E8F0' } },
        x: { grid: { display: false } }
      }
    }
  });
</script>
<?php endif; ?>

<?php require __DIR__ . '/includes/layout_end.php'; ?>
