<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/functions.php';

$user = require_auth();
$pdo = get_db();
$isKepala = $user['role'] === 'kepala_toko';
$today = date('Y-m-d');

// Statistik ringkas
$stmtToday = $pdo->prepare("SELECT COUNT(*) FROM orders WHERE DATE(entry_date) = ? AND status != 'Dibatalkan'");
$stmtToday->execute([$today]);
$todayOrdersCount = (int) $stmtToday->fetchColumn();

$statusCounts = ['Cuci' => 0, 'Gosok' => 0, 'Selesai' => 0, 'Dibatalkan' => 0];
foreach ($pdo->query('SELECT status, COUNT(*) AS cnt FROM orders GROUP BY status')->fetchAll() as $row) {
    $statusCounts[(string) $row['status']] = (int) $row['cnt'];
}
$pendingCancelCount = (int) $pdo->query("SELECT COUNT(*) FROM orders WHERE cancel_request_status = 'Pending' AND status != 'Dibatalkan'")->fetchColumn();

$totalCustomers = (int) $pdo->query('SELECT COUNT(*) FROM customers')->fetchColumn();

$stmtWeight = $pdo->prepare(
    "SELECT COALESCE(SUM(CASE WHEN s.unit_type = 'kg' THEN o.weight_kg ELSE 0 END), 0) AS today_kg,
            COALESCE(SUM(CASE WHEN s.unit_type != 'kg' THEN o.weight_kg ELSE 0 END), 0) AS today_satuan
     FROM orders o
     JOIN services s ON s.id = o.service_id
     WHERE DATE(o.entry_date) = ? AND o.status != 'Dibatalkan'"
);
$stmtWeight->execute([$today]);
$weightRow = $stmtWeight->fetch() ?: [];
$todayWeightKg = (float) ($weightRow['today_kg'] ?? 0);
$todaySatuanCount = (float) ($weightRow['today_satuan'] ?? 0);

$todayRevenue = 0;
$dashboardExpenseAlert = null;
if ($isKepala) {
    $stmtRev = $pdo->prepare(
        "SELECT COALESCE(SUM(COALESCE(p.amount, o.total_amount)), 0)
         FROM orders o
         LEFT JOIN payments p ON p.order_id = o.id
         WHERE COALESCE(p.payment_status, 'Belum Lunas') = 'Lunas' AND DATE(o.entry_date) = ? AND o.status != 'Dibatalkan'"
    );
    $stmtRev->execute([$today]);
    $todayRevenue = (int) $stmtRev->fetchColumn();
    $dashboardExpenseAlert = get_expense_limit_summary($pdo);
}

// Data grafik 7 hari terakhir
$chartLabels = [];
$chartPrimary = [];
$chartOrders = [];

$stmtDayOrders = $pdo->prepare(
    "SELECT COUNT(*) AS cnt,
            COALESCE(SUM(CASE WHEN s.unit_type = 'kg' THEN o.weight_kg ELSE 0 END), 0) AS wt
     FROM orders o
     JOIN services s ON s.id = o.service_id
     WHERE DATE(o.entry_date) = ? AND o.status != 'Dibatalkan'"
);
$stmtDayRev = $pdo->prepare(
    "SELECT COALESCE(SUM(COALESCE(p.amount, o.total_amount)), 0)
     FROM orders o
     LEFT JOIN payments p ON p.order_id = o.id
     WHERE COALESCE(p.payment_status, 'Belum Lunas') = 'Lunas' AND DATE(o.entry_date) = ? AND o.status != 'Dibatalkan'"
);

for ($offset = -6; $offset <= 0; $offset++) {
    $dateStr = date('Y-m-d', strtotime("{$offset} days"));
    $chartLabels[] = day_label_id($dateStr);

    $stmtDayOrders->execute([$dateStr]);
    $dayStat = $stmtDayOrders->fetch();
    $chartOrders[] = (int) ($dayStat['cnt'] ?? 0);

    if ($isKepala) {
        $stmtDayRev->execute([$dateStr]);
        $chartPrimary[] = (int) $stmtDayRev->fetchColumn();
    } else {
        $chartPrimary[] = round((float) ($dayStat['wt'] ?? 0), 1);
    }
}

// 8 pesanan terbaru
$recentOrders = $pdo->query(
    "SELECT o.id, o.order_number, o.entry_date, o.weight_kg, o.total_amount, o.status,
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
     ORDER BY o.entry_date DESC, o.id DESC
     LIMIT 8"
)->fetchAll();

$pageTitle = 'Dashboard';
$activeMenu = 'dashboard';
require __DIR__ . '/includes/layout_start.php';
?>

<div class="space-y-6">
  <!-- Header -->
  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="font-display text-2xl font-bold text-slate-900">Ringkasan Operasional Laundry</h1>
      <p class="text-sm text-slate-600 mt-0.5">Selamat datang, <?= e($user['name']) ?>. Pantau antrean cucian dan performa toko hari ini.</p>
    </div>
    <div class="flex items-center gap-2.5 shrink-0">
      <a href="order_status.php" class="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap">
        Pantau Status
      </a>
      <?php if ($isKepala): ?>
        <a href="create_order.php" class="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap">
          + Catat Pesanan Baru
        </a>
      <?php endif; ?>
    </div>
  </div>

  <?php if ($isKepala && $pendingCancelCount > 0): ?>
    <div class="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <p class="text-sm font-semibold text-amber-900">Ada <?= $pendingCancelCount ?> pengajuan pembatalan pesanan menunggu persetujuan</p>
        <p class="text-xs text-amber-800 mt-0.5">Tinjau alasan pembatalan yang dikirim pegawai di halaman Kelola Pesanan.</p>
      </div>
      <a href="orders.php?cancel_status=Pending" class="px-3.5 py-2 text-xs font-semibold text-amber-900 bg-amber-200 hover:bg-amber-300 rounded-lg whitespace-nowrap self-start sm:self-center">
        Tinjau Pengajuan (<?= $pendingCancelCount ?>)
      </a>
    </div>
  <?php endif; ?>

  <?php if ($isKepala && $dashboardExpenseAlert !== null && $dashboardExpenseAlert['status'] !== 'normal'): ?>
    <?php $isEx = $dashboardExpenseAlert['status'] === 'exceeded'; ?>
    <div class="rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 <?= $isEx ? 'bg-rose-50 border-rose-300' : 'bg-amber-50 border-amber-300' ?>" role="alert">
      <div class="space-y-1">
        <p class="text-sm font-bold <?= $isEx ? 'text-rose-950' : 'text-amber-950' ?>">
          <?= $isEx
              ? 'Peringatan Batas Pengeluaran: Pengeluaran ' . e($dashboardExpenseAlert['month_label']) . ' Mencapai Limit Rp 5.000.000!'
              : 'Pengingat Batas Pengeluaran: Pengeluaran ' . e($dashboardExpenseAlert['month_label']) . ' Mendekati Limit Rp 5.000.000 (' . e((string) $dashboardExpenseAlert['percent']) . '%)' ?>
        </p>
        <p class="text-xs <?= $isEx ? 'text-rose-800' : 'text-amber-800' ?>">
          Total pengeluaran bulan ini tercatat <strong class="font-mono"><?= e(format_rupiah($dashboardExpenseAlert['monthly_total'])) ?></strong>
          dari batas limit <strong class="font-mono"><?= e(format_rupiah($dashboardExpenseAlert['limit'])) ?></strong>.
          <?php if ($isEx): ?>
            <?= $dashboardExpenseAlert['over_amount'] > 0 ? 'Sudah melebihi batas sebesar ' . e(format_rupiah($dashboardExpenseAlert['over_amount'])) . '.' : 'Sudah tepat mencapai batas maksimal pengeluaran.' ?>
          <?php else: ?>
            Sisa anggaran yang tersedia: <?= e(format_rupiah($dashboardExpenseAlert['remaining'])) ?>.
          <?php endif; ?>
        </p>
      </div>
      <a href="financial_report.php" class="px-4 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap self-start sm:self-center <?= $isEx ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-700 hover:bg-amber-800' ?>">
        Pantau Pengeluaran
      </a>
    </div>
  <?php endif; ?>

  <!-- 6 KPI Cards -->
  <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
    <div class="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
      <p class="text-xs font-medium text-slate-600">Pesanan Hari Ini</p>
      <p class="text-2xl font-bold font-mono tabular-nums text-slate-900"><?= $todayOrdersCount ?></p>
      <p class="text-xs text-slate-500">Transaksi masuk hari ini</p>
    </div>

    <div class="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
      <p class="text-xs font-medium text-blue-700">Sedang Dicuci</p>
      <p class="text-2xl font-bold font-mono tabular-nums text-blue-700"><?= $statusCounts['Cuci'] ?></p>
      <p class="text-xs text-slate-500">Tahap pencucian aktif</p>
    </div>

    <div class="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
      <p class="text-xs font-medium text-amber-700">Sedang Digosok</p>
      <p class="text-2xl font-bold font-mono tabular-nums text-amber-700"><?= $statusCounts['Gosok'] ?></p>
      <p class="text-xs text-slate-500">Tahap setrika &amp; lipat</p>
    </div>

    <div class="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
      <p class="text-xs font-medium text-emerald-700">Pesanan Selesai</p>
      <p class="text-2xl font-bold font-mono tabular-nums text-emerald-700"><?= $statusCounts['Selesai'] ?></p>
      <p class="text-xs text-slate-500">Siap diambil pelanggan</p>
    </div>

    <div class="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
      <p class="text-xs font-medium text-slate-600">Total Pelanggan</p>
      <p class="text-2xl font-bold font-mono tabular-nums text-slate-900"><?= $totalCustomers ?></p>
      <p class="text-xs text-slate-500">Terdaftar di database</p>
    </div>

    <?php if ($isKepala): ?>
      <div class="bg-blue-600 text-white border border-blue-600 rounded-xl p-4 space-y-2">
        <p class="text-xs font-medium text-blue-100">Pendapatan Hari Ini</p>
        <p class="text-xl font-bold font-mono tabular-nums truncate"><?= e(format_rupiah($todayRevenue)) ?></p>
        <p class="text-xs text-blue-100">Pembayaran lunas hari ini</p>
      </div>
    <?php else: ?>
      <div class="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
        <p class="text-xs font-medium text-slate-600">Berat Hari Ini</p>
        <p class="text-2xl font-bold font-mono tabular-nums text-slate-900"><?= e(format_weight($todayWeightKg)) ?></p>
        <p class="text-xs text-slate-500">
          <?= $todaySatuanCount > 0 ? '+ ' . rtrim(rtrim(number_format($todaySatuanCount, 1, ',', '.'), '0'), ',') . ' item satuan masuk' : 'Total beban cucian masuk' ?>
        </p>
      </div>
    <?php endif; ?>
  </div>

  <!-- Charts -->
  <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
    <div class="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
      <h2 class="font-display text-base font-bold text-slate-900">
        <?= $isKepala ? 'Grafik Pendapatan (7 Hari Terakhir)' : 'Grafik Volume Cucian (7 Hari Terakhir)' ?>
      </h2>
      <p class="text-xs text-slate-500 mt-0.5 mb-4">
        <?= $isKepala ? 'Pemasukan lunas harian berdasarkan tanggal pesanan masuk' : 'Total kilogram cucian yang masuk setiap hari' ?>
      </p>
      <div class="h-64">
        <canvas id="primaryChart"></canvas>
      </div>
    </div>

    <div class="bg-white border border-slate-200 rounded-xl p-5">
      <h2 class="font-display text-base font-bold text-slate-900">Jumlah Pesanan Harian</h2>
      <p class="text-xs text-slate-500 mt-0.5 mb-4">Total pesanan masuk 7 hari terakhir</p>
      <div class="h-64">
        <canvas id="ordersChart"></canvas>
      </div>
    </div>
  </div>

  <!-- Daftar Pesanan Terbaru -->
  <div class="bg-white border border-slate-200 rounded-xl overflow-hidden">
    <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
      <div>
        <h2 class="font-display text-base font-bold text-slate-900">Daftar Pesanan Terbaru</h2>
        <p class="text-xs text-slate-500 mt-0.5">Klik nomor pesanan untuk melihat detail atau memperbarui status</p>
      </div>
      <a href="orders.php" class="text-sm font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap">Lihat Semua →</a>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full text-left border-collapse">
        <thead>
          <tr class="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
            <th class="py-3 px-4">No. Pesanan</th>
            <th class="py-3 px-4">Pelanggan</th>
            <th class="py-3 px-4">Layanan</th>
            <th class="py-3 px-4">Tanggal Masuk</th>
            <th class="py-3 px-4 text-right">Jumlah</th>
            <th class="py-3 px-4 text-right">Total</th>
            <th class="py-3 px-4">Pembayaran</th>
            <th class="py-3 px-4">Status</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 text-sm">
          <?php if (empty($recentOrders)): ?>
            <tr><td colspan="8" class="py-10 text-center text-slate-500">Belum ada pesanan yang tercatat.</td></tr>
          <?php else: ?>
            <?php foreach ($recentOrders as $o): ?>
              <tr class="hover:bg-blue-50/40 transition-colors">
                <td class="py-3 px-4 font-mono text-xs font-semibold whitespace-nowrap">
                  <a href="order_detail.php?id=<?= (int) $o['id'] ?>" class="text-blue-700 hover:underline"><?= e($o['order_number']) ?></a>
                </td>
                <td class="py-3 px-4">
                  <p class="font-medium text-slate-900"><?= e($o['customer_name']) ?></p>
                  <p class="text-xs text-slate-500 tabular-nums"><?= e($o['customer_phone']) ?></p>
                </td>
                <td class="py-3 px-4 text-slate-700 whitespace-nowrap"><?= e($o['service_name']) ?></td>
                <td class="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap"><?= e(format_date_id((string) $o['entry_date'], true)) ?></td>
                <td class="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap"><?= e(format_quantity($o['weight_kg'], $o['service_unit_type'] ?? 'kg')) ?></td>
                <td class="py-3 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap"><?= e(format_rupiah((int) $o['total_amount'])) ?></td>
                <td class="py-3 px-4"><?= render_payment_status_badge((string) $o['payment_status']) ?></td>
                <td class="py-3 px-4 space-y-1">
                  <div><?= render_order_status_badge((string) $o['status']) ?></div>
                  <?php if ($o['status'] !== 'Dibatalkan' && ($badge = render_cancel_request_badge($o['cancel_request_status'] ?? null)) !== ''): ?>
                    <div><?= $badge ?></div>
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

<script>
  const labels = <?= json_encode($chartLabels, JSON_UNESCAPED_UNICODE) ?>;
  const primaryData = <?= json_encode($chartPrimary) ?>;
  const ordersData = <?= json_encode($chartOrders) ?>;
  const isKepala = <?= $isKepala ? 'true' : 'false' ?>;

  new Chart(document.getElementById('primaryChart'), {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: isKepala ? 'Pendapatan (Rp)' : 'Berat Cucian (kg)',
        data: primaryData,
        borderColor: '#2563EB',
        backgroundColor: 'rgba(37, 99, 235, 0.14)',
        borderWidth: 2.5,
        fill: true,
        tension: 0.35,
        pointRadius: 3
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        y: {
          beginAtZero: true,
          ticks: {
            callback: (v) => isKepala ? (Math.round(v / 1000) + 'rb') : (v + ' kg')
          },
          grid: { color: '#E2E8F0' }
        },
        x: { grid: { display: false } }
      }
    }
  });

  new Chart(document.getElementById('ordersChart'), {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Pesanan',
        data: ordersData,
        backgroundColor: '#1D4ED8',
        borderRadius: 6,
        maxBarThickness: 30
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        y: { beginAtZero: true, ticks: { stepSize: 1 }, grid: { color: '#E2E8F0' } },
        x: { grid: { display: false } }
      }
    }
  });
</script>

<?php require __DIR__ . '/includes/layout_end.php'; ?>
