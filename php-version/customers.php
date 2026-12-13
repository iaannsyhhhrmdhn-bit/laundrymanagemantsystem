<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/functions.php';

$user = require_role('kepala_toko');
$pdo = get_db();

// Proses tambah, edit, hapus pelanggan
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!verify_csrf()) {
        set_flash('error', 'Token keamanan tidak valid.');
        redirect('customers.php');
    }

    $action = (string) ($_POST['action'] ?? '');

    if ($action === 'create') {
        $name = trim((string) ($_POST['name'] ?? ''));
        $phone = trim((string) ($_POST['phone'] ?? ''));
        $address = trim((string) ($_POST['address'] ?? ''));

        if ($name === '' || $phone === '' || $address === '') {
            set_flash('error', 'Nama, nomor telepon, dan alamat pelanggan wajib diisi.');
        } else {
            $normPhone = preg_replace('/[-\s]+/', '', $phone);
            $chk = $pdo->prepare("SELECT id FROM customers WHERE REPLACE(REPLACE(phone, '-', ''), ' ', '') = ? LIMIT 1");
            $chk->execute([$normPhone]);
            if ($chk->fetch()) {
                set_flash('error', 'Nomor telepon pelanggan sudah terdaftar di sistem.');
            } else {
                $code = generate_customer_code($pdo);
                $ins = $pdo->prepare('INSERT INTO customers (customer_code, name, phone, address) VALUES (?, ?, ?, ?)');
                $ins->execute([$code, $name, $phone, $address]);
                set_flash('success', "Pelanggan {$name} ({$code}) berhasil ditambahkan.");
            }
        }
        redirect('customers.php');
    }

    if ($action === 'update') {
        $id = (int) ($_POST['id'] ?? 0);
        $name = trim((string) ($_POST['name'] ?? ''));
        $phone = trim((string) ($_POST['phone'] ?? ''));
        $address = trim((string) ($_POST['address'] ?? ''));

        if ($id <= 0 || $name === '' || $phone === '' || $address === '') {
            set_flash('error', 'Semua data pelanggan wajib diisi dengan benar.');
        } else {
            $pdo->beginTransaction();
            $upd = $pdo->prepare('UPDATE customers SET name = ?, phone = ?, address = ? WHERE id = ?');
            $upd->execute([$name, $phone, $address, $id]);
            $updSnap = $pdo->prepare(
                'UPDATE orders SET customer_name_snapshot = ?, customer_phone_snapshot = ?, customer_address_snapshot = ? WHERE customer_id = ?'
            );
            $updSnap->execute([$name, $phone, $address, $id]);
            $pdo->commit();
            set_flash('success', 'Data pelanggan berhasil diperbarui.');
        }
        redirect('customers.php');
    }

    if ($action === 'delete') {
        $id = (int) ($_POST['id'] ?? 0);
        if ($id > 0) {
            $pdo->beginTransaction();
            try {
                $custStmt = $pdo->prepare('SELECT id, customer_code, name, phone, address FROM customers WHERE id = ? LIMIT 1');
                $custStmt->execute([$id]);
                $customer = $custStmt->fetch();

                if (!$customer) {
                    $pdo->rollBack();
                    set_flash('error', 'Data pelanggan tidak ditemukan.');
                } else {
                    $cntStmt = $pdo->prepare("SELECT COUNT(*) FROM orders WHERE customer_id = ? AND status IN ('Cuci', 'Gosok')");
                    $cntStmt->execute([$id]);
                    $activeOrderCount = (int) $cntStmt->fetchColumn();

                    if ($activeOrderCount > 0) {
                        $pdo->rollBack();
                        set_flash('error', "Pelanggan tidak dapat dihapus karena masih memiliki {$activeOrderCount} pesanan yang belum selesai (Cuci/Gosok).");
                    } else {
                        $ordCntStmt = $pdo->prepare('SELECT COUNT(*) FROM orders WHERE customer_id = ?');
                        $ordCntStmt->execute([$id]);
                        $deletedOrderCount = (int) $ordCntStmt->fetchColumn();

                        $pdo->prepare('DELETE FROM status_history WHERE order_id IN (SELECT id FROM orders WHERE customer_id = ?)')->execute([$id]);
                        $pdo->prepare('DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE customer_id = ?)')->execute([$id]);
                        $pdo->prepare('DELETE FROM orders WHERE customer_id = ?')->execute([$id]);

                        $del = $pdo->prepare('DELETE FROM customers WHERE id = ?');
                        $del->execute([$id]);
                        $pdo->commit();
                        set_flash(
                            'success',
                            $deletedOrderCount > 0
                                ? "Data pelanggan berhasil dihapus beserta {$deletedOrderCount} riwayat pesanan dan data laporan keuangannya."
                                : 'Data pelanggan berhasil dihapus.'
                        );
                    }
                }
            } catch (Throwable $ex) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                set_flash('error', 'Gagal menghapus data pelanggan.');
            }
        }
        redirect('customers.php');
    }
}

$search = trim((string) ($_GET['q'] ?? ''));
$sql = "SELECT c.id, c.customer_code, c.name, c.phone, c.address, c.created_at,
               COUNT(CASE WHEN o.status != 'Dibatalkan' THEN o.id END) AS order_count,
               COALESCE(SUM(CASE WHEN o.status IN ('Cuci', 'Gosok') THEN 1 ELSE 0 END), 0) AS active_order_count,
               COALESCE(SUM(CASE WHEN o.status != 'Dibatalkan' THEN o.total_amount ELSE 0 END), 0) AS total_spent
        FROM customers c
        LEFT JOIN orders o ON o.customer_id = c.id";
$params = [];

if ($search !== '') {
    $sql .= ' WHERE LOWER(c.name) LIKE ? OR LOWER(c.phone) LIKE ? OR LOWER(c.customer_code) LIKE ?';
    $term = '%' . mb_strtolower($search) . '%';
    $params = [$term, $term, $term];
}
$sql .= ' GROUP BY c.id ORDER BY c.id DESC';

$stmt = $pdo->prepare($sql);
$stmt->execute($params);
$customers = $stmt->fetchAll();

$pageTitle = 'Data Pelanggan';
$activeMenu = 'customers';
require __DIR__ . '/includes/layout_start.php';
?>

<div class="space-y-6">
  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="font-display text-2xl font-bold text-slate-900">Data Pelanggan</h1>
      <p class="text-sm text-slate-600 mt-0.5">Kelola database pelanggan laundry secara terpusat.</p>
    </div>
    <button type="button" onclick="openCustomerModal()" class="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap">
      + Tambah Pelanggan
    </button>
  </div>

  <!-- Search -->
  <form method="get" class="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
    <div class="flex gap-2 flex-1 max-w-lg">
      <input type="text" name="q" value="<?= e($search) ?>" placeholder="Cari nama pelanggan, nomor telepon, atau ID..."
             class="flex-1 px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600">
      <button type="submit" class="px-4 py-2 text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 rounded-lg whitespace-nowrap">Cari</button>
      <?php if ($search !== ''): ?>
        <a href="customers.php" class="px-3 py-2 text-sm font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap">Reset</a>
      <?php endif; ?>
    </div>
    <span class="text-xs font-medium text-slate-500 tabular-nums">Total: <?= count($customers) ?> pelanggan</span>
  </form>

  <!-- Table -->
  <div class="bg-white border border-slate-200 rounded-xl overflow-hidden">
    <div class="overflow-x-auto">
      <table class="w-full text-left border-collapse">
        <thead>
          <tr class="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
            <th class="py-3 px-4">ID Pelanggan</th>
            <th class="py-3 px-4">Nama Pelanggan</th>
            <th class="py-3 px-4">Nomor Telepon</th>
            <th class="py-3 px-4">Alamat</th>
            <th class="py-3 px-4 text-right">Pesanan</th>
            <th class="py-3 px-4 text-right">Total Transaksi</th>
            <th class="py-3 px-4 text-right">Aksi</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 text-sm">
          <?php if (empty($customers)): ?>
            <tr><td colspan="7" class="py-12 text-center text-slate-500">Data pelanggan tidak ditemukan.</td></tr>
          <?php else: ?>
            <?php foreach ($customers as $c): ?>
              <tr class="hover:bg-slate-50/70">
                <td class="py-3 px-4 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap"><?= e($c['customer_code']) ?></td>
                <td class="py-3 px-4 font-medium text-slate-900 whitespace-nowrap"><?= e($c['name']) ?></td>
                <td class="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap"><?= e($c['phone']) ?></td>
                <td class="py-3 px-4 text-slate-600 max-w-xs truncate"><?= e($c['address']) ?></td>
                <td class="py-3 px-4 text-right font-mono tabular-nums"><?= (int) $c['order_count'] ?>x</td>
                <td class="py-3 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap"><?= e(format_rupiah((int) $c['total_spent'])) ?></td>
                <td class="py-3 px-4 text-right whitespace-nowrap space-x-1">
                  <button type="button"
                          data-id="<?= (int) $c['id'] ?>"
                          data-name="<?= e($c['name']) ?>"
                          data-phone="<?= e($c['phone']) ?>"
                          data-address="<?= e($c['address']) ?>"
                          onclick="openEditCustomer(this)"
                          class="px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg">
                    Edit
                  </button>
                  <?php $activeCount = (int) ($c['active_order_count'] ?? 0); ?>
                  <?php if ($activeCount > 0): ?>
                    <button type="button" disabled
                            title="Masih memiliki <?= $activeCount ?> pesanan dalam proses (Cuci/Gosok)"
                            class="px-2.5 py-1.5 text-xs font-medium text-slate-400 bg-slate-100 rounded-lg cursor-not-allowed">
                      Hapus
                    </button>
                  <?php else: ?>
                    <form method="post" class="inline" data-name="<?= e($c['name']) ?>" onsubmit="return confirm('Hapus pelanggan ' + this.dataset.name + '? Semua riwayat pesanan pelanggan ini akan ikut terhapus dan memperbarui setiap Laporan Keuangan.');">
                      <?= csrf_field() ?>
                      <input type="hidden" name="action" value="delete">
                      <input type="hidden" name="id" value="<?= (int) $c['id'] ?>">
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

<!-- Modal Tambah / Edit -->
<div id="customer-modal" class="hidden fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
  <div class="bg-white border border-slate-200 rounded-xl shadow-xl max-w-md w-full overflow-hidden">
    <div class="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
      <h2 id="customer-modal-title" class="text-lg font-bold text-slate-900">Tambah Pelanggan Baru</h2>
      <button type="button" onclick="closeCustomerModal()" class="text-slate-500 hover:text-slate-800 px-2 py-1">✕</button>
    </div>
    <form method="post" class="p-6 space-y-4">
      <?= csrf_field() ?>
      <input type="hidden" name="action" id="cust-action" value="create">
      <input type="hidden" name="id" id="cust-id" value="">

      <div>
        <label class="block text-sm font-medium text-slate-700 mb-1">Nama Pelanggan</label>
        <input type="text" name="name" id="cust-name" required placeholder="Contoh: Siti Aminah"
               class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
      </div>
      <div>
        <label class="block text-sm font-medium text-slate-700 mb-1">Nomor Telepon / WhatsApp</label>
        <input type="text" name="phone" id="cust-phone" required placeholder="Contoh: 0812-3456-7890"
               class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
      </div>
      <div>
        <label class="block text-sm font-medium text-slate-700 mb-1">Alamat Lengkap</label>
        <textarea name="address" id="cust-address" rows="3" required placeholder="Masukkan alamat pelanggan"
                  class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"></textarea>
      </div>
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeCustomerModal()" class="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg">Batal</button>
        <button type="submit" class="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg">Simpan</button>
      </div>
    </form>
  </div>
</div>

<script>
  function openCustomerModal() {
    document.getElementById('customer-modal-title').textContent = 'Tambah Pelanggan Baru';
    document.getElementById('cust-action').value = 'create';
    document.getElementById('cust-id').value = '';
    document.getElementById('cust-name').value = '';
    document.getElementById('cust-phone').value = '';
    document.getElementById('cust-address').value = '';
    document.getElementById('customer-modal').classList.remove('hidden');
  }

  function openEditCustomer(btn) {
    document.getElementById('customer-modal-title').textContent = 'Edit Data Pelanggan';
    document.getElementById('cust-action').value = 'update';
    document.getElementById('cust-id').value = btn.dataset.id;
    document.getElementById('cust-name').value = btn.dataset.name;
    document.getElementById('cust-phone').value = btn.dataset.phone;
    document.getElementById('cust-address').value = btn.dataset.address;
    document.getElementById('customer-modal').classList.remove('hidden');
  }

  function closeCustomerModal() {
    document.getElementById('customer-modal').classList.add('hidden');
  }
</script>

<?php require __DIR__ . '/includes/layout_end.php'; ?>
