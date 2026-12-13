<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/functions.php';

$user = require_role('kepala_toko');
$pdo = get_db();

$customers = $pdo->query('SELECT id, customer_code, name, phone FROM customers ORDER BY name ASC')->fetchAll();
$services = $pdo->query('SELECT id, name, price_per_kg, estimated_hours, description FROM services WHERE is_active = 1 ORDER BY id ASC')->fetchAll();

$nowInput = date('Y-m-d\TH:i');
$defaultService = $services[0] ?? ['id' => 1, 'price_per_kg' => 7000, 'estimated_hours' => 48];
$defaultEst = date('Y-m-d\TH:i', strtotime('+' . (int) $defaultService['estimated_hours'] . ' hours'));
$previewOrderNumber = generate_order_number($pdo, date('Y-m-d'));

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!verify_csrf()) {
        set_flash('error', 'Token keamanan tidak valid.');
        redirect('create_order.php');
    }

    $mode = ($_POST['customer_mode'] ?? 'existing') === 'new' ? 'new' : 'existing';
    $customerId = (int) ($_POST['customer_id'] ?? 0);
    $customerName = trim((string) ($_POST['customer_name'] ?? ''));
    $customerPhone = trim((string) ($_POST['customer_phone'] ?? ''));
    $customerAddress = trim((string) ($_POST['customer_address'] ?? ''));

    $serviceId = (int) ($_POST['service_id'] ?? 0);
    $weightKg = (float) ($_POST['weight_kg'] ?? 0);
    $pricePerKg = (int) round((float) ($_POST['price_per_kg'] ?? 0));
    $entryInput = trim((string) ($_POST['entry_date'] ?? ''));
    $estInput = trim((string) ($_POST['estimated_finish_date'] ?? ''));
    $notes = trim((string) ($_POST['notes'] ?? ''));
    $paymentMethod = (string) ($_POST['payment_method'] ?? 'Tunai');
    $paymentStatus = (string) ($_POST['payment_status'] ?? 'Lunas');

    if (!in_array($paymentMethod, ['Tunai', 'QRIS', 'Transfer Bank'], true)) {
        $paymentMethod = 'Tunai';
    }
    if (!in_array($paymentStatus, ['Lunas', 'Belum Lunas'], true)) {
        $paymentStatus = 'Lunas';
    }

    $entryTs = strtotime($entryInput);
    $estTs = strtotime($estInput);

    if ($serviceId <= 0) {
        set_flash('error', 'Jenis layanan laundry wajib dipilih.');
    } elseif ($weightKg <= 0 || $weightKg > 500) {
        set_flash('error', 'Berat cucian harus berupa angka antara 0,1 dan 500 kg.');
    } elseif ($pricePerKg <= 0) {
        set_flash('error', 'Harga per kilogram harus lebih dari Rp 0.');
    } elseif ($entryTs === false || $estTs === false) {
        set_flash('error', 'Tanggal masuk dan estimasi selesai wajib valid.');
    } elseif ($mode === 'existing' && $customerId <= 0) {
        set_flash('error', 'Silakan pilih pelanggan terdaftar.');
    } elseif ($mode === 'new' && ($customerName === '' || $customerPhone === '')) {
        set_flash('error', 'Nama dan nomor telepon pelanggan baru wajib diisi.');
    } else {
        try {
            $pdo->beginTransaction();

            $svcCheck = $pdo->prepare('SELECT id FROM services WHERE id = ? LIMIT 1');
            $svcCheck->execute([$serviceId]);
            if (!$svcCheck->fetch()) {
                throw new RuntimeException('Layanan laundry yang dipilih tidak ditemukan.');
            }

            $customerSnapshot = null;
            if ($mode === 'new') {
                $normPhone = preg_replace('/[-\s]+/', '', $customerPhone);
                $dupStmt = $pdo->prepare("SELECT id, customer_code, name, phone, address FROM customers WHERE REPLACE(REPLACE(phone, '-', ''), ' ', '') = ? LIMIT 1");
                $dupStmt->execute([$normPhone]);
                $existingCust = $dupStmt->fetch();
                if ($existingCust) {
                    $customerId = (int) $existingCust['id'];
                    $customerSnapshot = $existingCust;
                } else {
                    $code = generate_customer_code($pdo);
                    $cleanAddress = $customerAddress !== '' ? $customerAddress : '-';
                    $insCust = $pdo->prepare('INSERT INTO customers (customer_code, name, phone, address) VALUES (?, ?, ?, ?)');
                    $insCust->execute([$code, $customerName, $customerPhone, $cleanAddress]);
                    $customerId = (int) $pdo->lastInsertId();
                    $customerSnapshot = [
                        'customer_code' => $code,
                        'name' => $customerName,
                        'phone' => $customerPhone,
                        'address' => $cleanAddress,
                    ];
                }
            } else {
                $custCheck = $pdo->prepare('SELECT id, customer_code, name, phone, address FROM customers WHERE id = ? LIMIT 1');
                $custCheck->execute([$customerId]);
                $customerSnapshot = $custCheck->fetch();
                if (!$customerSnapshot) {
                    throw new RuntimeException('Data pelanggan tidak ditemukan.');
                }
            }

            $entrySql = date('Y-m-d H:i:00', $entryTs);
            $estSql = date('Y-m-d H:i:00', $estTs);
            $orderNumber = generate_order_number($pdo, $entrySql);
            $totalAmount = (int) round($weightKg * $pricePerKg);

            $insOrder = $pdo->prepare(
                "INSERT INTO orders (
                    order_number, customer_id,
                    customer_code_snapshot, customer_name_snapshot,
                    customer_phone_snapshot, customer_address_snapshot,
                    service_id, created_by,
                    entry_date, estimated_finish_date, weight_kg, price_per_kg,
                    total_amount, status, notes
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Cuci', ?)"
            );
            $insOrder->execute([
                $orderNumber,
                $customerId,
                $customerSnapshot['customer_code'],
                $customerSnapshot['name'],
                $customerSnapshot['phone'],
                $customerSnapshot['address'],
                $serviceId,
                (int) $user['id'],
                $entrySql,
                $estSql,
                round($weightKg, 2),
                $pricePerKg,
                $totalAmount,
                $notes,
            ]);
            $newOrderId = (int) $pdo->lastInsertId();

            $insPay = $pdo->prepare(
                'INSERT INTO payments (order_id, amount, payment_method, payment_status, paid_at, recorded_by)
                 VALUES (?, ?, ?, ?, ?, ?)'
            );
            $insPay->execute([
                $newOrderId,
                $totalAmount,
                $paymentMethod,
                $paymentStatus,
                $paymentStatus === 'Lunas' ? $entrySql : null,
                (int) $user['id'],
            ]);

            $insHist = $pdo->prepare(
                "INSERT INTO status_history (order_id, previous_status, new_status, changed_by, changed_by_name, notes)
                 VALUES (?, NULL, 'Cuci', ?, ?, 'Pesanan baru dicatat dan masuk antrean cuci')"
            );
            $insHist->execute([$newOrderId, (int) $user['id'], $user['name']]);

            $pdo->commit();
            set_flash('success', "Pesanan {$orderNumber} berhasil dibuat dan disimpan ke database.");
            redirect('orders.php');
        } catch (Throwable $ex) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            set_flash('error', $ex instanceof RuntimeException ? $ex->getMessage() : 'Gagal menyimpan pesanan baru.');
        }
    }
}

$pageTitle = 'Catat Pesanan';
$activeMenu = 'create-order';
require __DIR__ . '/includes/layout_start.php';
?>

<div class="space-y-6">
  <div>
    <h1 class="font-display text-2xl font-bold text-slate-900">Catat Pesanan Laundry Baru</h1>
    <p class="text-sm text-slate-600 mt-0.5">Masukkan data pelanggan dan detail cucian. Total pembayaran dihitung otomatis.</p>
  </div>

  <form method="post" class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
    <?= csrf_field() ?>
    <input type="hidden" name="customer_mode" id="customer_mode" value="<?= empty($customers) ? 'new' : 'existing' ?>">

    <!-- Kolom Kiri -->
    <div class="lg:col-span-2 space-y-6">
      <!-- Data Pelanggan -->
      <div class="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <h2 class="font-display text-base font-bold text-slate-900">1. Data Pelanggan</h2>
          <div class="inline-flex p-1 bg-slate-100 rounded-lg self-start">
            <button type="button" id="btn-mode-existing" onclick="setCustomerMode('existing')"
                    class="px-3 py-1.5 text-xs font-medium rounded-md transition-colors bg-white text-blue-700 shadow-sm">
              Pelanggan Terdaftar
            </button>
            <button type="button" id="btn-mode-new" onclick="setCustomerMode('new')"
                    class="px-3 py-1.5 text-xs font-medium rounded-md transition-colors text-slate-600 hover:text-slate-900">
              Pelanggan Baru
            </button>
          </div>
        </div>

        <div id="panel-existing" class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1">Nama Pelanggan</label>
            <select name="customer_id" id="customer_id" onchange="syncCustomerPhone()"
                    class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
              <?php foreach ($customers as $c): ?>
                <option value="<?= (int) $c['id'] ?>" data-phone="<?= e($c['phone']) ?>">
                  <?= e($c['name']) ?> (<?= e($c['customer_code']) ?>)
                </option>
              <?php endforeach; ?>
            </select>
          </div>
          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1">Nomor Telepon</label>
            <input type="text" id="existing_phone" readonly value="<?= e($customers[0]['phone'] ?? '-') ?>"
                   class="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg text-slate-700">
          </div>
        </div>

        <div id="panel-new" class="hidden grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1">Nama Pelanggan Baru</label>
            <input type="text" name="customer_name" id="customer_name" placeholder="Nama lengkap pelanggan"
                   class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
          </div>
          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1">Nomor Telepon</label>
            <input type="text" name="customer_phone" id="customer_phone" placeholder="0812-xxxx-xxxx"
                   class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
          </div>
          <div class="sm:col-span-2">
            <label class="block text-sm font-medium text-slate-700 mb-1">Alamat</label>
            <input type="text" name="customer_address" placeholder="Alamat lengkap (otomatis disimpan ke daftar pelanggan)"
                   class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
          </div>
        </div>
      </div>

      <!-- Rincian Pesanan -->
      <div class="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div class="pb-3 border-b border-slate-100">
          <h2 class="font-display text-base font-bold text-slate-900">2. Rincian Pesanan Laundry</h2>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1">Nomor Transaksi Otomatis</label>
            <input type="text" readonly value="<?= e($previewOrderNumber) ?>"
                   class="w-full px-3 py-2 text-sm font-mono font-semibold text-blue-700 bg-blue-50/70 border border-blue-200 rounded-lg">
          </div>
          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1">Tanggal Masuk</label>
            <input type="datetime-local" name="entry_date" id="entry_date" required value="<?= e($nowInput) ?>" onchange="updateEstimatedDate()"
                   class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div class="sm:col-span-3">
            <label class="block text-sm font-medium text-slate-700 mb-1">Jenis Layanan Laundry</label>
            <select name="service_id" id="service_id" onchange="onServiceChange()"
                    class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
              <?php foreach ($services as $s): ?>
                <option value="<?= (int) $s['id'] ?>"
                        data-price="<?= (int) $s['price_per_kg'] ?>"
                        data-hours="<?= (int) $s['estimated_hours'] ?>"
                        data-name="<?= e($s['name']) ?>">
                  <?= e($s['name']) ?> — <?= e(format_rupiah((int) $s['price_per_kg'])) ?>/kg (Estimasi <?= (int) $s['estimated_hours'] ?> jam)
                </option>
              <?php endforeach; ?>
            </select>
          </div>

          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1">Berat Cucian (kg)</label>
            <input type="number" name="weight_kg" id="weight_kg" step="0.1" min="0.1" max="500" required value="3" oninput="recalcTotal()"
                   class="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
          </div>

          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1">Harga per Kg (Rp)</label>
            <input type="number" name="price_per_kg" id="price_per_kg" step="500" min="500" required value="<?= (int) $defaultService['price_per_kg'] ?>" oninput="recalcTotal()"
                   class="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
          </div>

          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1">Estimasi Selesai</label>
            <input type="datetime-local" name="estimated_finish_date" id="estimated_finish_date" required value="<?= e($defaultEst) ?>"
                   class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
          </div>
        </div>

        <div>
          <label class="block text-sm font-medium text-slate-700 mb-1">Catatan Tambahan</label>
          <textarea name="notes" rows="3" placeholder="Contoh: Pisahkan kemeja putih, pewangi lembut, dll."
                    class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"></textarea>
        </div>
      </div>
    </div>

    <!-- Ringkasan Kanan -->
    <div class="bg-white border border-slate-200 rounded-xl p-6 space-y-5 lg:sticky lg:top-24">
      <h2 class="font-display text-base font-bold text-slate-900 pb-3 border-b border-slate-100">Ringkasan Pembayaran</h2>

      <div class="space-y-2 text-sm">
        <div class="flex justify-between text-slate-600">
          <span>No. Transaksi</span>
          <span class="font-mono font-medium text-slate-900"><?= e($previewOrderNumber) ?></span>
        </div>
        <div class="flex justify-between text-slate-600">
          <span>Layanan</span>
          <span id="summary-service" class="font-medium text-slate-900 text-right"><?= e($defaultService['name'] ?? '-') ?></span>
        </div>
        <div class="flex justify-between text-slate-600">
          <span>Kalkulasi</span>
          <span id="summary-formula" class="font-mono tabular-nums text-slate-900">3 kg × Rp 7.000</span>
        </div>
      </div>

      <div class="bg-blue-50 border border-blue-200 rounded-xl p-4">
        <p class="text-xs font-medium text-blue-700 mb-1">Total Pembayaran Otomatis</p>
        <p id="summary-total" class="text-2xl font-bold font-mono tabular-nums text-blue-800">Rp 21.000</p>
      </div>

      <div class="space-y-3">
        <div>
          <label class="block text-sm font-medium text-slate-700 mb-1">Metode Pembayaran</label>
          <select name="payment_method" class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
            <option value="Tunai">Tunai</option>
            <option value="QRIS">QRIS</option>
            <option value="Transfer Bank">Transfer Bank</option>
          </select>
        </div>
        <div>
          <label class="block text-sm font-medium text-slate-700 mb-1">Status Pembayaran</label>
          <select name="payment_status" class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
            <option value="Lunas">Lunas (Bayar Di Awal)</option>
            <option value="Belum Lunas">Belum Lunas (Bayar Saat Ambil)</option>
          </select>
        </div>
      </div>

      <div class="pt-2 flex flex-col gap-2.5">
        <button type="submit" class="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition-colors">
          Simpan Pesanan
        </button>
        <a href="orders.php" class="w-full py-2.5 px-4 text-center bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg transition-colors">
          Batal
        </a>
      </div>
    </div>
  </form>
</div>

<script>
  function fmtRp(n) {
    return 'Rp ' + Math.round(n).toLocaleString('id-ID');
  }

  function setCustomerMode(mode) {
    document.getElementById('customer_mode').value = mode;
    const isNew = mode === 'new';
    document.getElementById('panel-existing').classList.toggle('hidden', isNew);
    document.getElementById('panel-new').classList.toggle('hidden', !isNew);
    document.getElementById('customer_name').required = isNew;
    document.getElementById('customer_phone').required = isNew;

    const btnEx = document.getElementById('btn-mode-existing');
    const btnNw = document.getElementById('btn-mode-new');
    btnEx.className = isNew
      ? 'px-3 py-1.5 text-xs font-medium rounded-md transition-colors text-slate-600 hover:text-slate-900'
      : 'px-3 py-1.5 text-xs font-medium rounded-md transition-colors bg-white text-blue-700 shadow-sm';
    btnNw.className = isNew
      ? 'px-3 py-1.5 text-xs font-medium rounded-md transition-colors bg-white text-blue-700 shadow-sm'
      : 'px-3 py-1.5 text-xs font-medium rounded-md transition-colors text-slate-600 hover:text-slate-900';
  }

  function syncCustomerPhone() {
    const sel = document.getElementById('customer_id');
    const opt = sel.options[sel.selectedIndex];
    document.getElementById('existing_phone').value = opt ? (opt.dataset.phone || '-') : '-';
  }

  function updateEstimatedDate() {
    const entryVal = document.getElementById('entry_date').value;
    const sel = document.getElementById('service_id');
    const opt = sel.options[sel.selectedIndex];
    const hours = parseInt(opt?.dataset.hours || '48', 10);
    if (!entryVal) return;
    const dt = new Date(entryVal);
    if (isNaN(dt.getTime())) return;
    dt.setHours(dt.getHours() + hours);
    const pad = (v) => String(v).padStart(2, '0');
    document.getElementById('estimated_finish_date').value =
      dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate()) +
      'T' + pad(dt.getHours()) + ':' + pad(dt.getMinutes());
  }

  function onServiceChange() {
    const sel = document.getElementById('service_id');
    const opt = sel.options[sel.selectedIndex];
    if (opt && opt.dataset.price) {
      document.getElementById('price_per_kg').value = opt.dataset.price;
      document.getElementById('summary-service').textContent = opt.dataset.name || '';
    }
    updateEstimatedDate();
    recalcTotal();
  }

  function recalcTotal() {
    const w = parseFloat(document.getElementById('weight_kg').value) || 0;
    const p = parseFloat(document.getElementById('price_per_kg').value) || 0;
    const total = Math.round(w * p);
    document.getElementById('summary-formula').textContent = w.toLocaleString('id-ID') + ' kg × ' + fmtRp(p);
    document.getElementById('summary-total').textContent = fmtRp(total);
  }

  <?php if (empty($customers)): ?>
    setCustomerMode('new');
  <?php endif; ?>
  recalcTotal();
</script>

<?php require __DIR__ . '/includes/layout_end.php'; ?>
