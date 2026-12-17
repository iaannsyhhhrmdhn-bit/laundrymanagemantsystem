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
            $limitAfter = get_expense_limit_summary($pdo, substr($expenseDate, 0, 7));
            if ($limitAfter['status'] === 'exceeded') {
                $overText = $limitAfter['over_amount'] > 0
                    ? 'Melebihi limit sebesar ' . format_rupiah($limitAfter['over_amount']) . '.'
                    : 'Sudah tepat mencapai batas limit.';
                set_flash('warning', "PERINGATAN BATAS PENGELUARAN: Total pengeluaran {$limitAfter['month_label']} mencapai " . format_rupiah($limitAfter['monthly_total']) . " ({$limitAfter['expense_count']} pos) dari batas limit " . format_rupiah($limitAfter['limit']) . ". {$overText}");
            } elseif ($limitAfter['status'] === 'warning') {
                set_flash('warning', "Pengingat Pengeluaran ({$limitAfter['percent']}%): Total pengeluaran {$limitAfter['month_label']} kini " . format_rupiah($limitAfter['monthly_total']) . " ({$limitAfter['expense_count']} pos) dari batas limit " . format_rupiah($limitAfter['limit']) . " (Sisa " . format_rupiah($limitAfter['remaining']) . ").");
            } else {
                set_flash('success', "Pengeluaran dicatat! Total pengeluaran {$limitAfter['month_label']}: " . format_rupiah($limitAfter['monthly_total']) . " ({$limitAfter['expense_count']} pos) dari batas limit " . format_rupiah($limitAfter['limit']) . " (Sisa " . format_rupiah($limitAfter['remaining']) . ").");
            }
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

$limitSummary = get_expense_limit_summary($pdo);
$expenseMonthTotals = get_expense_month_totals_map($pdo);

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

  <!-- Monitor Batas Pengeluaran Bulanan (Limit Rp 5.000.000) -->
  <?php
    $lsEx = $limitSummary['status'] === 'exceeded';
    $lsWarn = $limitSummary['status'] === 'warning';
    $lsBoxClass = $lsEx ? 'bg-rose-50 border-rose-300' : ($lsWarn ? 'bg-amber-50 border-amber-300' : 'bg-white border-slate-200');
    $lsBarClass = $lsEx ? 'bg-rose-600' : ($lsWarn ? 'bg-amber-500' : 'bg-blue-600');
  ?>
  <div class="rounded-xl border p-4 sm:p-5 space-y-3 <?= $lsBoxClass ?>" <?= $limitSummary['status'] !== 'normal' ? 'role="alert"' : '' ?>>
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="font-display text-sm sm:text-base font-bold <?= $lsEx ? 'text-rose-950' : ($lsWarn ? 'text-amber-950' : 'text-slate-900') ?>">
            <?= $lsEx
                ? 'Peringatan: Pengeluaran ' . e($limitSummary['month_label']) . ' Sudah Mencapai/Melebihi Batas Limit!'
                : ($lsWarn
                    ? 'Pengingat: Pengeluaran ' . e($limitSummary['month_label']) . ' Mendekati Batas Limit'
                    : 'Monitor Batas Pengeluaran (' . e($limitSummary['month_label']) . ')') ?>
          </h2>
          <span class="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold <?= $lsEx ? 'bg-rose-200 text-rose-900' : ($lsWarn ? 'bg-amber-200 text-amber-900' : 'bg-emerald-100 text-emerald-800') ?>">
            <?= e((string) $limitSummary['percent']) ?>% dari Limit
          </span>
        </div>
        <p class="text-xs mt-1 <?= $lsEx ? 'text-rose-800' : ($lsWarn ? 'text-amber-800' : 'text-slate-600') ?>">
          Total pengeluaran bulan ini: <strong class="font-mono text-slate-900"><?= e(format_rupiah($limitSummary['monthly_total'])) ?></strong>
          (<?= $limitSummary['expense_count'] ?> pos) · Batas Limit: <strong class="font-mono text-slate-900"><?= e(format_rupiah($limitSummary['limit'])) ?></strong> ·
          <?php if ($lsEx): ?>
            <?= $limitSummary['over_amount'] > 0 ? 'Melebihi batas ' . e(format_rupiah($limitSummary['over_amount'])) . '. Segera evaluasi biaya operasional.' : 'Tepat mencapai batas limit bulanan.' ?>
          <?php else: ?>
            Sisa batas aman: <?= e(format_rupiah($limitSummary['remaining'])) ?>
          <?php endif; ?>
        </p>
      </div>
      <div class="text-left sm:text-right shrink-0">
        <p class="text-[11px] text-slate-500">Batas Limit Pengeluaran</p>
        <p class="text-base font-bold font-mono tabular-nums text-slate-900"><?= e(format_rupiah($limitSummary['limit'])) ?></p>
      </div>
    </div>
    <div class="w-full h-2.5 bg-slate-200/80 rounded-full overflow-hidden">
      <div class="h-full rounded-full <?= $lsBarClass ?>" style="width: <?= min(100, max(0, (float) $limitSummary['percent'])) ?>%"></div>
    </div>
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
          <input type="date" id="exp-date-input" name="expense_date" required value="<?= e(date('Y-m-d')) ?>"
                 class="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg">
        </div>
      </div>

      <div>
        <label class="block text-xs font-medium text-slate-700 mb-1">Nominal (Rp)</label>
        <input type="number" id="exp-amount-input" name="amount" min="1000" step="500" required placeholder="150000"
               class="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
      </div>

      <div>
        <label class="block text-xs font-medium text-slate-700 mb-1">Catatan (Opsional)</label>
        <input type="text" name="notes" placeholder="Catatan tambahan..."
               class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
      </div>

      <!-- Live Notifikasi Jumlah Pengeluaran & Batas Limit Rp 5.000.000 -->
      <div id="live-expense-limit-box" class="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2 text-slate-800" aria-live="polite">
        <div class="flex items-center justify-between gap-2">
          <span id="live-exp-title" class="text-xs font-bold">Info Jumlah &amp; Batas Pengeluaran</span>
          <span id="live-exp-pct" class="font-mono text-[11px] font-bold tabular-nums">0%</span>
        </div>
        <div class="space-y-1 text-xs">
          <div class="flex items-center justify-between gap-2">
            <span id="live-exp-month-label" class="text-slate-600">Total bulan ini:</span>
            <span id="live-exp-base" class="font-mono font-semibold tabular-nums">Rp 0</span>
          </div>
          <div id="live-exp-projected-rows" class="hidden space-y-1">
            <div class="flex items-center justify-between gap-2">
              <span class="text-slate-600">Nominal sedang ditulis:</span>
              <span id="live-exp-entered" class="font-mono font-semibold tabular-nums text-blue-700">+ Rp 0</span>
            </div>
            <div class="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/80">
              <span class="font-semibold">Proyeksi total setelah simpan:</span>
              <span id="live-exp-projected" class="font-mono font-bold tabular-nums">Rp 0</span>
            </div>
          </div>
          <div class="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/80">
            <span class="font-medium">Batas Limit Pengeluaran:</span>
            <span class="font-mono font-bold tabular-nums">Rp 5.000.000</span>
          </div>
        </div>
        <div class="w-full h-1.5 bg-white/80 rounded-full overflow-hidden border border-slate-200/60">
          <div id="live-exp-bar" class="h-full bg-blue-600 rounded-full transition-all duration-200" style="width: 0%"></div>
        </div>
        <p id="live-exp-hint" class="text-[11px] leading-snug"></p>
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

<script>
  (function () {
    const EXPENSE_LIMIT = 5000000;
    const EXPENSE_WARN = 4000000;
    const monthTotals = <?= json_encode($expenseMonthTotals, JSON_UNESCAPED_UNICODE) ?>;
    const monthsId = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];

    const dateInput = document.getElementById('exp-date-input');
    const amountInput = document.getElementById('exp-amount-input');
    const box = document.getElementById('live-expense-limit-box');
    const titleEl = document.getElementById('live-exp-title');
    const pctEl = document.getElementById('live-exp-pct');
    const monthLabelEl = document.getElementById('live-exp-month-label');
    const baseEl = document.getElementById('live-exp-base');
    const projRowsEl = document.getElementById('live-exp-projected-rows');
    const enteredEl = document.getElementById('live-exp-entered');
    const projectedEl = document.getElementById('live-exp-projected');
    const barEl = document.getElementById('live-exp-bar');
    const hintEl = document.getElementById('live-exp-hint');

    function fmtRp(n) {
      return 'Rp ' + Math.round(n).toLocaleString('id-ID');
    }
    function fmtMonth(ym) {
      const parts = (ym || '').split('-');
      const idx = Number(parts[1]) - 1;
      return ((monthsId[idx] || parts[1] || ym) + ' ' + (parts[0] || '')).trim();
    }

    function updatePreview() {
      const ym = (dateInput?.value || '<?= e(date('Y-m-d')) ?>').slice(0, 7);
      const mLabel = fmtMonth(ym);
      const base = Number(monthTotals[ym] || 0);
      const rawVal = Number(amountInput?.value || 0);
      const entered = Number.isFinite(rawVal) && rawVal > 0 ? Math.round(rawVal) : 0;
      const projected = base + entered;
      const pct = Number(((projected / EXPENSE_LIMIT) * 100).toFixed(1));
      const rem = Math.max(0, EXPENSE_LIMIT - projected);
      const over = Math.max(0, projected - EXPENSE_LIMIT);

      const isEx = projected >= EXPENSE_LIMIT;
      const isWarn = !isEx && projected >= EXPENSE_WARN;

      box.className = 'rounded-xl border p-3.5 space-y-2 transition-colors ' +
        (isEx ? 'bg-rose-50 border-rose-300 text-rose-900' : (isWarn ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-slate-50 border-slate-200 text-slate-800'));

      titleEl.textContent = isEx ? 'Peringatan: Melebihi Batas 5 Juta!' : (isWarn ? 'Pengingat: Mendekati Batas 5 Juta' : 'Info Jumlah & Batas Pengeluaran');
      pctEl.textContent = pct + '%';
      monthLabelEl.textContent = 'Total bulan ' + mLabel + ':';
      baseEl.textContent = fmtRp(base);

      if (entered > 0) {
        projRowsEl.classList.remove('hidden');
        enteredEl.textContent = '+ ' + fmtRp(entered);
        projectedEl.textContent = fmtRp(projected);
      } else {
        projRowsEl.classList.add('hidden');
      }

      barEl.className = 'h-full rounded-full transition-all duration-200 ' +
        (isEx ? 'bg-rose-600' : (isWarn ? 'bg-amber-500' : 'bg-blue-600'));
      barEl.style.width = Math.min(100, Math.max(0, pct)) + '%';

      if (isEx) {
        hintEl.textContent = over > 0
          ? 'Pengeluaran ini akan membuat total melampaui batas limit Rp 5.000.000 sebesar ' + fmtRp(over) + '.'
          : 'Total pengeluaran akan tepat mencapai batas maksimal Rp 5.000.000.';
      } else if (isWarn) {
        hintEl.textContent = 'Hati-hati, sisa batas pengeluaran bulan ini tinggal ' + fmtRp(rem) + '.';
      } else {
        hintEl.textContent = 'Sisa batas limit bulan ' + mLabel + ': ' + fmtRp(rem) + '.';
      }
    }

    if (dateInput) dateInput.addEventListener('change', updatePreview);
    if (amountInput) amountInput.addEventListener('input', updatePreview);
    updatePreview();
  })();
</script>

<?php require __DIR__ . '/includes/layout_end.php'; ?>
