<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/functions.php';

// Hanya Kepala Toko yang boleh mengakses Laporan Keuangan
$user = require_role('kepala_toko');
$pdo = get_db();

$categories = [
    'Deterjen & Pewangi',
    'Listrik & Air',
    'Gaji Pegawai',
    'Perawatan Mesin',
    'Operasional Lainnya',
];

// Proses tambah / hapus pengeluaran operasional
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!verify_csrf()) {
        set_flash('error', 'Token keamanan tidak valid.');
        redirect('financial_report.php');
    }

    $action = (string) ($_POST['action'] ?? '');

    if ($action === 'add_expense') {
        $title = trim((string) ($_POST['title'] ?? ''));
        $category = trim((string) ($_POST['category'] ?? ''));
        $amount = (int) round((float) ($_POST['amount'] ?? 0));
        $expenseDate = trim((string) ($_POST['expense_date'] ?? ''));
        $notes = trim((string) ($_POST['notes'] ?? ''));

        if ($title === '' || !in_array($category, $categories, true) || $amount <= 0 || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $expenseDate)) {
            set_flash('error', 'Pastikan keterangan, kategori, tanggal, dan nominal pengeluaran valid.');
        } else {
            $ins = $pdo->prepare(
                'INSERT INTO expenses (title, category, amount, expense_date, notes, recorded_by)
                 VALUES (?, ?, ?, ?, ?, ?)'
            );
            $ins->execute([$title, $category, $amount, $expenseDate, $notes, (int) $user['id']]);
            set_flash('success', 'Pengeluaran operasional berhasil dicatat.');
        }
    } elseif ($action === 'delete_expense') {
        $expId = (int) ($_POST['expense_id'] ?? 0);
        if ($expId > 0) {
            $del = $pdo->prepare('DELETE FROM expenses WHERE id = ?');
            $del->execute([$expId]);
            set_flash('success', 'Data pengeluaran berhasil dihapus.');
        }
    } elseif ($action === 'delete_order') {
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
    }

    $qs = http_build_query(array_filter([
        'period'     => $_POST['return_period'] ?? 'monthly',
        'start_date' => $_POST['return_start'] ?? '',
        'end_date'   => $_POST['return_end'] ?? '',
        'tab'        => $_POST['return_tab'] ?? 'income',
    ], fn($v) => $v !== ''));
    redirect('financial_report.php?' . $qs);
}

$range = resolve_period_range(
    (string) ($_GET['period'] ?? 'monthly'),
    $_GET['start_date'] ?? null,
    $_GET['end_date'] ?? null,
    true
);
$activeTab = ($_GET['tab'] ?? 'income') === 'expense' ? 'expense' : 'income';

// Pemasukan dari pembayaran pesanan (berbasis pesanan agar selalu sinkron)
$incStmt = $pdo->prepare(
    "SELECT o.id, o.order_number, o.entry_date AS transaction_date,
            COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') AS customer_name,
            s.name AS service_name,
            COALESCE(p.amount, o.total_amount) AS amount,
            COALESCE(p.payment_method, 'Tunai') AS payment_method,
            COALESCE(p.payment_status, 'Belum Lunas') AS payment_status
     FROM orders o
     LEFT JOIN payments p ON p.order_id = o.id
     LEFT JOIN customers c ON c.id = o.customer_id
     JOIN services s ON s.id = o.service_id
     WHERE DATE(o.entry_date) BETWEEN ? AND ? AND o.status != 'Dibatalkan'
     ORDER BY o.entry_date DESC, o.id DESC"
);
$incStmt->execute([$range['start'], $range['end']]);
$incomes = $incStmt->fetchAll();

// Pengeluaran
$expStmt = $pdo->prepare(
    'SELECT id, title, category, amount, expense_date, notes
     FROM expenses
     WHERE expense_date BETWEEN ? AND ?
     ORDER BY expense_date DESC, id DESC'
);
$expStmt->execute([$range['start'], $range['end']]);
$expenses = $expStmt->fetchAll();

$totalRevenue = 0;
$pendingReceivables = 0;
$paidCount = 0;
$chartMap = [];
$groupLen = $range['period'] === 'yearly' ? 7 : 10;

foreach ($incomes as $inc) {
    $amt = (int) $inc['amount'];
    if ($inc['payment_status'] === 'Lunas') {
        $totalRevenue += $amt;
        $paidCount++;
        $key = substr((string) $inc['transaction_date'], 0, $groupLen);
        if (!isset($chartMap[$key])) {
            $chartMap[$key] = ['pendapatan' => 0, 'pengeluaran' => 0];
        }
        $chartMap[$key]['pendapatan'] += $amt;
    } else {
        $pendingReceivables += $amt;
    }
}

$totalExpenses = 0;
foreach ($expenses as $exp) {
    $amt = (int) $exp['amount'];
    $totalExpenses += $amt;
    $key = substr((string) $exp['expense_date'], 0, $groupLen);
    if (!isset($chartMap[$key])) {
        $chartMap[$key] = ['pendapatan' => 0, 'pengeluaran' => 0];
    }
    $chartMap[$key]['pengeluaran'] += $amt;
}
ksort($chartMap);

$netProfit = $totalRevenue - $totalExpenses;
$isProfit = $netProfit >= 0;

$exportQuery = http_build_query([
    'type'       => 'financial',
    'period'     => $range['period'],
    'start_date' => $range['start'],
    'end_date'   => $range['end'],
]);

$baseTabQuery = http_build_query([
    'period'     => $range['period'],
    'start_date' => $range['start'],
    'end_date'   => $range['end'],
]);

$pageTitle = 'Laporan Keuangan';
$activeMenu = 'financial-report';
require __DIR__ . '/includes/layout_start.php';
?>

<div class="space-y-6">
  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="font-display text-2xl font-bold text-slate-900">Laporan Keuangan &amp; Pengeluaran</h1>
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
      <?php foreach (['daily' => 'Harian', 'weekly' => 'Mingguan', 'monthly' => 'Bulanan', 'yearly' => 'Tahunan', 'custom' => 'Kustom'] as $key => $lbl): ?>
        <a href="financial_report.php?period=<?= $key ?>"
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

  <!-- 3 Kartu Keuangan -->
  <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
    <div class="bg-white border border-slate-200 rounded-xl p-5">
      <p class="text-xs font-semibold text-slate-600">Total Pendapatan (Lunas)</p>
      <p class="text-2xl font-bold font-mono tabular-nums text-blue-700 mt-2"><?= e(format_rupiah($totalRevenue)) ?></p>
      <p class="text-xs text-slate-500 mt-1"><?= $paidCount ?> transaksi lunas · Piutang: <?= e(format_rupiah($pendingReceivables)) ?></p>
    </div>

    <div class="bg-white border border-slate-200 rounded-xl p-5">
      <p class="text-xs font-semibold text-slate-600">Total Pengeluaran</p>
      <p class="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2"><?= e(format_rupiah($totalExpenses)) ?></p>
      <p class="text-xs text-slate-500 mt-1"><?= count($expenses) ?> pos biaya operasional</p>
    </div>

    <div class="bg-white border border-slate-200 rounded-xl p-5">
      <p class="text-xs font-semibold text-slate-600"><?= $isProfit ? 'Total Laba Bersih' : 'Total Rugi Bersih' ?></p>
      <p class="text-2xl font-bold font-mono tabular-nums mt-2 <?= $isProfit ? 'text-emerald-700' : 'text-rose-700' ?>">
        <?= e(format_rupiah($netProfit)) ?>
      </p>
      <p class="text-xs text-slate-500 mt-1">Pendapatan lunas dikurangi pengeluaran</p>
    </div>
  </div>

  <!-- Grafik + Form Pengeluaran -->
  <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
    <div class="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
      <h2 class="font-display text-base font-bold text-slate-900 mb-4">Grafik Pendapatan vs Pengeluaran</h2>
      <?php if (empty($chartMap)): ?>
        <p class="py-16 text-center text-sm text-slate-500">Belum ada catatan keuangan pada periode ini.</p>
      <?php else: ?>
        <div class="h-72"><canvas id="finChart"></canvas></div>
      <?php endif; ?>
    </div>

    <form method="post" class="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5 no-print">
      <?= csrf_field() ?>
      <input type="hidden" name="action" value="add_expense">
      <input type="hidden" name="return_period" value="<?= e($range['period']) ?>">
      <input type="hidden" name="return_start" value="<?= e($range['start']) ?>">
      <input type="hidden" name="return_end" value="<?= e($range['end']) ?>">
      <input type="hidden" name="return_tab" value="expense">

      <h2 class="font-display text-base font-bold text-slate-900 pb-2 border-b border-slate-100">Catat Pengeluaran Baru</h2>

      <div>
        <label class="block text-xs font-medium text-slate-700 mb-1">Keterangan Pengeluaran</label>
        <input type="text" name="title" required placeholder="Contoh: Beli Deterjen 10L"
               class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-medium text-slate-700 mb-1">Kategori</label>
          <select name="category" class="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg">
            <?php foreach ($categories as $cat): ?>
              <option value="<?= e($cat) ?>"><?= e($cat) ?></option>
            <?php endforeach; ?>
          </select>
        </div>
        <div>
          <label class="block text-xs font-medium text-slate-700 mb-1">Tanggal</label>
          <input type="date" name="expense_date" required value="<?= e(date('Y-m-d')) ?>"
                 class="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg">
        </div>
      </div>

      <div>
        <label class="block text-xs font-medium text-slate-700 mb-1">Nominal (Rp)</label>
        <input type="number" name="amount" min="1000" step="500" required placeholder="150000"
               class="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
      </div>

      <div>
        <label class="block text-xs font-medium text-slate-700 mb-1">Catatan (Opsional)</label>
        <input type="text" name="notes" placeholder="Catatan tambahan..."
               class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
      </div>

      <button type="submit" class="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition-colors">
        + Simpan Pengeluaran
      </button>
    </form>
  </div>

  <!-- Riwayat Pemasukan & Pengeluaran -->
  <div class="bg-white border border-slate-200 rounded-xl overflow-hidden">
    <div class="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
      <h2 class="font-display text-base font-bold text-slate-900">Riwayat Pemasukan &amp; Pengeluaran</h2>
      <div class="inline-flex p-1 bg-slate-100 rounded-lg no-print">
        <a href="financial_report.php?<?= e($baseTabQuery) ?>&amp;tab=income"
           class="px-3 py-1.5 text-xs font-medium rounded-md <?= $activeTab === 'income' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900' ?>">
          Pemasukan (<?= count($incomes) ?>)
        </a>
        <a href="financial_report.php?<?= e($baseTabQuery) ?>&amp;tab=expense"
           class="px-3 py-1.5 text-xs font-medium rounded-md <?= $activeTab === 'expense' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900' ?>">
          Pengeluaran (<?= count($expenses) ?>)
        </a>
      </div>
    </div>

    <div class="overflow-x-auto">
      <?php if ($activeTab === 'income'): ?>
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <th class="py-3 px-4">No. Pesanan</th>
              <th class="py-3 px-4">Tanggal</th>
              <th class="py-3 px-4">Pelanggan</th>
              <th class="py-3 px-4">Layanan</th>
              <th class="py-3 px-4">Metode</th>
              <th class="py-3 px-4">Status</th>
              <th class="py-3 px-4 text-right">Nominal</th>
              <th class="py-3 px-4 text-right no-print">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 text-sm">
            <?php if (empty($incomes)): ?>
              <tr><td colspan="8" class="py-10 text-center text-slate-500">Belum ada pemasukan pada periode ini.</td></tr>
            <?php else: ?>
              <?php foreach ($incomes as $inc): ?>
                <tr class="hover:bg-slate-50/70">
                  <td class="py-3 px-4 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap"><?= e($inc['order_number']) ?></td>
                  <td class="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap"><?= e(format_date_id((string) $inc['transaction_date'], true)) ?></td>
                  <td class="py-3 px-4 font-medium text-slate-900"><?= e($inc['customer_name']) ?></td>
                  <td class="py-3 px-4 text-slate-700"><?= e($inc['service_name']) ?></td>
                  <td class="py-3 px-4 text-slate-600"><?= e($inc['payment_method']) ?></td>
                  <td class="py-3 px-4"><?= render_payment_status_badge((string) $inc['payment_status']) ?></td>
                  <td class="py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap"><?= e(format_rupiah((int) $inc['amount'])) ?></td>
                  <td class="py-3 px-4 text-right no-print">
                    <form method="post" class="inline" data-order="<?= e($inc['order_number']) ?>" onsubmit="return confirm('Hapus riwayat pemasukan & pesanan ' + this.dataset.order + '? Total Pendapatan dan Laba Bersih akan ikut berubah.');">
                      <?= csrf_field() ?>
                      <input type="hidden" name="action" value="delete_order">
                      <input type="hidden" name="order_id" value="<?= (int) $inc['id'] ?>">
                      <input type="hidden" name="return_period" value="<?= e($range['period']) ?>">
                      <input type="hidden" name="return_start" value="<?= e($range['start']) ?>">
                      <input type="hidden" name="return_end" value="<?= e($range['end']) ?>">
                      <input type="hidden" name="return_tab" value="income">
                      <button type="submit" class="px-2.5 py-1 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg">Hapus</button>
                    </form>
                  </td>
                </tr>
              <?php endforeach; ?>
            <?php endif; ?>
          </tbody>
        </table>
      <?php else: ?>
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <th class="py-3 px-4">Tanggal</th>
              <th class="py-3 px-4">Keterangan</th>
              <th class="py-3 px-4">Kategori</th>
              <th class="py-3 px-4">Catatan</th>
              <th class="py-3 px-4 text-right">Nominal</th>
              <th class="py-3 px-4 text-right no-print">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 text-sm">
            <?php if (empty($expenses)): ?>
              <tr><td colspan="6" class="py-10 text-center text-slate-500">Belum ada pengeluaran pada periode ini.</td></tr>
            <?php else: ?>
              <?php foreach ($expenses as $exp): ?>
                <tr class="hover:bg-slate-50/70">
                  <td class="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap"><?= e(format_date_id((string) $exp['expense_date'])) ?></td>
                  <td class="py-3 px-4 font-medium text-slate-900"><?= e($exp['title']) ?></td>
                  <td class="py-3 px-4 text-slate-700"><?= e($exp['category']) ?></td>
                  <td class="py-3 px-4 text-xs text-slate-500"><?= e($exp['notes'] ?: '-') ?></td>
                  <td class="py-3 px-4 text-right font-mono tabular-nums font-semibold text-rose-700 whitespace-nowrap"><?= e(format_rupiah((int) $exp['amount'])) ?></td>
                  <td class="py-3 px-4 text-right no-print">
                    <form method="post" onsubmit="return confirm('Hapus catatan pengeluaran ini?');">
                      <?= csrf_field() ?>
                      <input type="hidden" name="action" value="delete_expense">
                      <input type="hidden" name="expense_id" value="<?= (int) $exp['id'] ?>">
                      <input type="hidden" name="return_period" value="<?= e($range['period']) ?>">
                      <input type="hidden" name="return_start" value="<?= e($range['start']) ?>">
                      <input type="hidden" name="return_end" value="<?= e($range['end']) ?>">
                      <input type="hidden" name="return_tab" value="expense">
                      <button type="submit" class="px-2.5 py-1 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg">Hapus</button>
                    </form>
                  </td>
                </tr>
              <?php endforeach; ?>
            <?php endif; ?>
          </tbody>
        </table>
      <?php endif; ?>
    </div>
  </div>
</div>

<?php if (!empty($chartMap)): ?>
<script>
  new Chart(document.getElementById('finChart'), {
    type: 'bar',
    data: {
      labels: <?= json_encode(array_keys($chartMap)) ?>,
      datasets: [
        {
          label: 'Pendapatan',
          data: <?= json_encode(array_column($chartMap, 'pendapatan')) ?>,
          backgroundColor: '#2563EB',
          borderRadius: 4
        },
        {
          label: 'Pengeluaran',
          data: <?= json_encode(array_column($chartMap, 'pengeluaran')) ?>,
          backgroundColor: '#94A3B8',
          borderRadius: 4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: {
          beginAtZero: true,
          ticks: { callback: (v) => Math.round(v / 1000) + 'rb' },
          grid: { color: '#E2E8F0' }
        },
        x: { grid: { display: false } }
      }
    }
  });
</script>
<?php endif; ?>

<?php require __DIR__ . '/includes/layout_end.php'; ?>
