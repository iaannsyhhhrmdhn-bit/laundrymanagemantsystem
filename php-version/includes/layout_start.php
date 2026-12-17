<?php
declare(strict_types=1);

/**
 * Template awal halaman (Sidebar + Top Navbar + Notifikasi + Flash Toast).
 * Variabel yang diharapkan sebelum require:
 *   $pageTitle (string)
 *   $activeMenu (string)
 *   $user (array)
 */
$pageTitle = $pageTitle ?? 'Dashboard';
$activeMenu = $activeMenu ?? 'dashboard';
$pdoLayout = get_db();
$notifications = fetch_recent_notifications($pdoLayout, 10);
$flashes = get_flashes();
$isKepala = ($user['role'] ?? '') === 'kepala_toko';
$expenseAlert = $isKepala ? get_expense_limit_summary($pdoLayout) : null;
$hasExpenseWarning = $isKepala && $expenseAlert !== null && $expenseAlert['status'] !== 'normal';
$notifBadgeCount = count($notifications) + ($hasExpenseWarning ? 1 : 0);

$navItems = [
    ['id' => 'dashboard',          'label' => 'Dashboard',           'href' => 'dashboard.php',          'roles' => ['kepala_toko', 'pegawai'], 'icon' => '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>'],
    ['id' => 'customers',          'label' => 'Data Pelanggan',      'href' => 'customers.php',          'roles' => ['kepala_toko'],            'icon' => '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'],
    ['id' => 'create-order',       'label' => 'Catat Pesanan',       'href' => 'create_order.php',       'roles' => ['kepala_toko'],            'icon' => '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/>'],
    ['id' => 'orders',             'label' => 'Kelola Pesanan',      'href' => 'orders.php',             'roles' => ['kepala_toko', 'pegawai'], 'icon' => '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>'],
    ['id' => 'order-status',       'label' => 'Pantau Status',       'href' => 'order_status.php',       'roles' => ['kepala_toko', 'pegawai'], 'icon' => '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>'],
    ['id' => 'operational-report', 'label' => 'Laporan Operasional', 'href' => 'operational_report.php', 'roles' => ['kepala_toko'],            'icon' => '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>'],
    ['id' => 'financial-report',   'label' => 'Laporan Keuangan',    'href' => 'financial_report.php',   'roles' => ['kepala_toko'],            'icon' => '<path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/>'],
];
?>
<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="icon" type="image/png" href="assets/kilauwash-logo.png">
  <title><?= e($pageTitle) ?> — KilauWash</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">
  <script src="https://cdn.tailwindcss.com"></script>
  <script>
    tailwind.config = {
      theme: {
        extend: {
          fontFamily: {
            display: ['"Plus Jakarta Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
            sans: ['"DM Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
            mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
          }
        }
      }
    };
  </script>
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js"></script>
  <link rel="stylesheet" href="assets/laundry-print.css">
  <style>
    body { font-family: "DM Sans", ui-sans-serif, system-ui, sans-serif; }
    h1, h2, h3, .font-display { font-family: "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif; }
    .tabular-nums { font-variant-numeric: tabular-nums; }
  </style>
</head>
<body class="bg-slate-50 text-slate-900 antialiased">
<div class="min-h-screen flex">
  <!-- Mobile Backdrop -->
  <div id="sidebar-backdrop" class="fixed inset-0 z-40 bg-slate-900/40 hidden lg:hidden no-print" onclick="toggleSidebar(false)"></div>

  <!-- Left Sidebar -->
  <aside id="app-sidebar" class="fixed inset-y-0 left-0 z-50 w-64 bg-white border-r border-slate-200 flex flex-col transform -translate-x-full transition-transform duration-200 lg:static lg:translate-x-0 no-print">
    <div class="h-16 px-5 border-b border-slate-200 flex items-center justify-between shrink-0">
      <a href="dashboard.php" class="flex items-center gap-2.5 min-w-0">
        <div class="w-9 h-9 rounded-xl overflow-hidden shadow-sm ring-1 ring-slate-200 shrink-0 bg-blue-950">
          <img src="assets/kilauwash-logo.png" alt="Logo KilauWash" class="w-full h-full object-cover scale-[1.06]">
        </div>
        <div class="min-w-0">
          <p class="font-display text-sm font-bold text-slate-900 truncate">KilauWash</p>
          <p class="text-[11px] text-slate-500 truncate">Sistem Manajemen Laundry</p>
        </div>
      </a>
      <button type="button" onclick="toggleSidebar(false)" class="lg:hidden p-1.5 text-slate-500 hover:text-slate-800 rounded-lg" aria-label="Tutup menu">
        <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>

    <nav class="flex-1 p-3.5 space-y-1 overflow-y-auto" aria-label="Menu utama">
      <?php foreach ($navItems as $item): ?>
        <?php if (!in_array($user['role'], $item['roles'], true)) continue; ?>
        <?php $active = $activeMenu === $item['id']; ?>
        <a href="<?= e($item['href']) ?>"
           class="flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap <?= $active ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900' ?>">
          <svg class="w-4 h-4 shrink-0 <?= $active ? 'text-white' : 'text-slate-500' ?>" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <?= $item['icon'] ?>
          </svg>
          <span class="truncate"><?= e($item['label']) ?></span>
        </a>
      <?php endforeach; ?>
    </nav>

    <div class="p-3.5 border-t border-slate-200 space-y-2.5 bg-slate-50/70">
      <div class="flex items-center gap-3 px-2 py-1">
        <div class="w-9 h-9 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
          <?= e(user_initials($user['name'])) ?>
        </div>
        <div class="min-w-0 flex-1">
          <p class="text-sm font-semibold text-slate-900 truncate"><?= e($user['name']) ?></p>
          <p class="text-xs text-blue-700 font-medium truncate"><?= e(role_label($user['role'])) ?></p>
        </div>
      </div>
      <form method="post" action="logout.php">
        <?= csrf_field() ?>
        <button type="submit" class="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
          <span>Keluar dari Akun</span>
        </button>
      </form>
    </div>
  </aside>

  <!-- Main Content -->
  <div class="flex-1 flex flex-col min-w-0">
    <!-- Top Navbar -->
    <header class="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
      <div class="flex items-center gap-3 min-w-0">
        <button type="button" onclick="toggleSidebar(true)" class="lg:hidden p-2 text-slate-600 hover:bg-slate-100 rounded-lg" aria-label="Buka menu">
          <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
        </button>
        <div class="flex items-center gap-2.5 text-sm min-w-0">
          <div class="w-7 h-7 rounded-lg overflow-hidden ring-1 ring-slate-200 shrink-0 bg-blue-950">
            <img src="assets/kilauwash-logo.png" alt="Logo KilauWash" class="w-full h-full object-cover scale-[1.06]">
          </div>
          <span class="font-display font-bold text-slate-900 truncate">KilauWash</span>
          <span class="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
          <span class="text-slate-600 font-medium hidden sm:inline truncate"><?= e($pageTitle) ?></span>
        </div>
      </div>

      <div class="flex items-center gap-3 shrink-0">
        <!-- Notifications -->
        <div class="relative" id="notif-wrapper">
          <button type="button" onclick="toggleNotif()" class="relative p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors" aria-label="Notifikasi">
            <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
            <?php if ($notifBadgeCount > 0): ?>
              <?php
                $badgeBg = 'bg-blue-600';
                if ($expenseAlert !== null && $expenseAlert['status'] === 'exceeded') {
                    $badgeBg = 'bg-rose-600';
                } elseif ($expenseAlert !== null && $expenseAlert['status'] === 'warning') {
                    $badgeBg = 'bg-amber-600';
                }
              ?>
              <span class="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full <?= $badgeBg ?> text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                <?= $notifBadgeCount > 9 ? '9+' : $notifBadgeCount ?>
              </span>
            <?php endif; ?>
          </button>

          <div id="notif-panel" class="hidden absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden">
            <div class="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <span class="text-xs font-bold text-slate-900">Pembaruan Status Terbaru</span>
              <span class="text-[11px] text-slate-500 tabular-nums"><?= count($notifications) ?> aktivitas</span>
            </div>
            <?php if ($isKepala && $expenseAlert !== null): ?>
              <?php
                $expBoxClass = $expenseAlert['status'] === 'exceeded'
                    ? 'bg-rose-50 hover:bg-rose-100/80 border-rose-200 text-rose-900'
                    : ($expenseAlert['status'] === 'warning'
                        ? 'bg-amber-50 hover:bg-amber-100/80 border-amber-200 text-amber-950'
                        : 'bg-blue-50/50 hover:bg-blue-50 border-slate-200 text-blue-900');
              ?>
              <a href="financial_report.php" class="block px-4 py-3 border-b transition-colors space-y-1 <?= $expBoxClass ?>">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs font-bold">
                    <?= $expenseAlert['status'] === 'exceeded'
                        ? 'Limit Pengeluaran 5 Juta Tercapai!'
                        : ($expenseAlert['status'] === 'warning'
                            ? 'Pengingat Batas Pengeluaran'
                            : 'Monitor Batas Pengeluaran') ?>
                  </span>
                  <span class="text-[11px] font-mono font-bold tabular-nums"><?= e((string) $expenseAlert['percent']) ?>%</span>
                </div>
                <p class="text-xs text-slate-700 tabular-nums">
                  Total <?= e($expenseAlert['month_label']) ?>:
                  <strong class="font-mono"><?= e(format_rupiah($expenseAlert['monthly_total'])) ?></strong>
                  / Limit <strong class="font-mono"><?= e(format_rupiah($expenseAlert['limit'])) ?></strong>
                </p>
                <p class="text-[11px] text-slate-500">
                  <?php if ($expenseAlert['status'] === 'exceeded'): ?>
                    <?= $expenseAlert['over_amount'] > 0 ? 'Melebihi limit ' . e(format_rupiah($expenseAlert['over_amount'])) . '. Klik untuk tinjau.' : 'Mencapai batas maksimal bulan ini. Klik untuk tinjau.' ?>
                  <?php else: ?>
                    Sisa anggaran bulan ini: <?= e(format_rupiah($expenseAlert['remaining'])) ?>. Klik untuk kelola.
                  <?php endif; ?>
                </p>
              </a>
            <?php endif; ?>
            <div class="max-h-80 overflow-y-auto divide-y divide-slate-100">
              <?php if (empty($notifications)): ?>
                <p class="p-6 text-center text-xs text-slate-500">Belum ada aktivitas status.</p>
              <?php else: ?>
                <?php foreach ($notifications as $n): ?>
                  <a href="order_detail.php?id=<?= (int) $n['order_id'] ?>" class="block px-4 py-3 hover:bg-blue-50/50 transition-colors space-y-1">
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-mono text-xs font-semibold text-blue-700"><?= e($n['order_number']) ?></span>
                      <?= render_order_status_badge((string) $n['new_status']) ?>
                    </div>
                    <p class="text-xs font-medium text-slate-800"><?= e($n['customer_name']) ?> · <?= e($n['notes']) ?></p>
                    <p class="text-[11px] text-slate-400 tabular-nums"><?= e($n['changed_by_name']) ?> · <?= e(format_date_id((string) $n['changed_at'], true)) ?></p>
                  </a>
                <?php endforeach; ?>
              <?php endif; ?>
            </div>
          </div>
        </div>

        <!-- User Profile -->
        <div class="flex items-center gap-2.5 pl-3 border-l border-slate-200">
          <div class="w-8 h-8 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
            <?= e(user_initials($user['name'])) ?>
          </div>
          <div class="hidden md:block">
            <p class="text-xs font-semibold text-slate-900 leading-tight"><?= e($user['name']) ?></p>
            <p class="text-[11px] text-slate-500 leading-tight"><?= e(role_label($user['role'])) ?></p>
          </div>
        </div>
      </div>
    </header>

    <!-- Main Page Viewport -->
    <main class="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
      <?php if (!empty($flashes)): ?>
        <div class="space-y-2 mb-5 no-print" id="flash-container">
          <?php foreach ($flashes as $f): ?>
            <?php
              $flashStyle = 'bg-rose-50 border-rose-200 text-rose-800';
              if ($f['type'] === 'success') {
                  $flashStyle = 'bg-emerald-50 border-emerald-200 text-emerald-800';
              } elseif ($f['type'] === 'warning') {
                  $flashStyle = 'bg-amber-50 border-amber-300 text-amber-900';
              }
            ?>
            <div class="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm <?= $flashStyle ?>" role="alert">
              <span class="font-medium"><?= e($f['message']) ?></span>
              <button type="button" onclick="this.parentElement.remove()" class="opacity-60 hover:opacity-100 text-xs font-bold px-1">✕</button>
            </div>
          <?php endforeach; ?>
        </div>
      <?php endif; ?>
