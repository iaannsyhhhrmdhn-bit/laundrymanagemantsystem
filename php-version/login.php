<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/functions.php';

send_security_headers();
start_secure_session();

if (current_user() !== null) {
    redirect('dashboard.php');
}

$pdo = get_db();
$adminCount = (int) $pdo->query("SELECT COUNT(*) FROM users WHERE role = 'kepala_toko'")->fetchColumn();
$needsSetup = $adminCount === 0;
$error = '';
$identifier = 'kepalatoko';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!verify_csrf()) {
        $error = 'Token keamanan tidak valid. Silakan muat ulang halaman dan coba lagi.';
    } elseif (($_POST['action'] ?? '') === 'staff_login') {
        // Masuk langsung khusus peran Tukang Gosok / Pegawai (tanpa kata sandi)
        try {
            $stmtStaff = $pdo->query("SELECT id, name, username, email, role FROM users WHERE role = 'pegawai' ORDER BY id ASC LIMIT 1");
            $staff = $stmtStaff->fetch();

            if (!$staff) {
                $ins = $pdo->prepare(
                    'INSERT INTO users (name, username, email, password_hash, role, phone) VALUES (?, ?, ?, ?, ?, ?)'
                );
                $ins->execute([
                    'Ratna Sari',
                    'pegawai',
                    'pegawai@laundry.local',
                    '',
                    'pegawai',
                    '0813-4455-7788',
                ]);
                $staff = [
                    'id'       => (int) $pdo->lastInsertId(),
                    'name'     => 'Ratna Sari',
                    'username' => 'pegawai',
                    'email'    => 'pegawai@laundry.local',
                    'role'     => 'pegawai',
                ];
            }

            session_regenerate_id(true);
            $_SESSION['user'] = [
                'id'       => (int) $staff['id'],
                'name'     => (string) $staff['name'],
                'username' => (string) $staff['username'],
                'email'    => (string) $staff['email'],
                'role'     => 'pegawai',
            ];
            set_flash('success', 'Selamat datang, ' . $staff['name'] . '.');
            redirect('dashboard.php');
        } catch (Throwable $ex) {
            $error = 'Gagal masuk sebagai Tukang Gosok / Pegawai.';
        }
    } elseif ($needsSetup && ($_POST['action'] ?? '') === 'initial_setup') {
        $adminName = trim((string) ($_POST['admin_name'] ?? 'Budi Santoso'));
        $adminUsername = strtolower(trim((string) ($_POST['admin_username'] ?? 'kepalatoko')));
        $adminEmail = strtolower(trim((string) ($_POST['admin_email'] ?? 'kepalatoko@laundry.local')));
        $adminPassword = (string) ($_POST['admin_password'] ?? '');
        $adminConfirm = (string) ($_POST['admin_password_confirm'] ?? '');

        if ($adminName === '' || $adminUsername === '' || $adminEmail === '' || strlen($adminPassword) < 6) {
            $error = 'Data Kepala Toko wajib diisi dan kata sandi minimal 6 karakter.';
        } elseif ($adminPassword !== $adminConfirm) {
            $error = 'Konfirmasi kata sandi Kepala Toko tidak cocok.';
        } elseif (!preg_match('/^[a-z0-9._-]{3,40}$/', $adminUsername)) {
            $error = 'Username hanya boleh huruf kecil, angka, titik, atau garis bawah (3-40 karakter).';
        } elseif (!filter_var($adminEmail, FILTER_VALIDATE_EMAIL)) {
            $error = 'Format email Kepala Toko tidak valid.';
        } else {
            try {
                $pdo->beginTransaction();
                $checkCount = (int) $pdo->query("SELECT COUNT(*) FROM users WHERE role = 'kepala_toko' FOR UPDATE")->fetchColumn();
                if ($checkCount > 0) {
                    $pdo->rollBack();
                    $needsSetup = false;
                    $error = 'Akun Kepala Toko sudah pernah dibuat. Silakan masuk dengan kata sandi Anda.';
                } else {
                    $ins = $pdo->prepare(
                        'INSERT INTO users (name, username, email, password_hash, role, phone) VALUES (?, ?, ?, ?, ?, ?)'
                    );
                    $ins->execute([
                        $adminName,
                        $adminUsername,
                        $adminEmail,
                        password_hash($adminPassword, PASSWORD_DEFAULT),
                        'kepala_toko',
                        '0812-8890-1122',
                    ]);
                    $adminId = (int) $pdo->lastInsertId();

                    $staffExists = (int) $pdo->query("SELECT COUNT(*) FROM users WHERE role = 'pegawai'")->fetchColumn();
                    if ($staffExists === 0) {
                        $ins->execute([
                            'Ratna Sari',
                            'pegawai',
                            'pegawai@laundry.local',
                            '',
                            'pegawai',
                            '0813-4455-7788',
                        ]);
                    }

                    $pdo->commit();
                    session_regenerate_id(true);
                    $_SESSION['user'] = [
                        'id'       => $adminId,
                        'name'     => $adminName,
                        'username' => $adminUsername,
                        'email'    => $adminEmail,
                        'role'     => 'kepala_toko',
                    ];
                    set_flash('success', 'Kata sandi Kepala Toko berhasil disimpan. Selamat datang!');
                    redirect('dashboard.php');
                }
            } catch (Throwable $ex) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                $error = 'Gagal menyimpan akun Kepala Toko. Periksa kembali isian formulir.';
            }
        }
    } elseif (!$needsSetup && ($_POST['action'] ?? '') === 'admin_login') {
        $identifier = trim((string) ($_POST['identifier'] ?? ''));
        $password = (string) ($_POST['password'] ?? '');

        if ($identifier === '' || $password === '') {
            $error = 'Username / email dan kata sandi Kepala Toko wajib diisi.';
        } else {
            $norm = strtolower($identifier);
            $stmt = $pdo->prepare(
                "SELECT id, name, username, email, password_hash, role
                 FROM users WHERE role = 'kepala_toko' AND (LOWER(username) = ? OR LOWER(email) = ?) LIMIT 1"
            );
            $stmt->execute([$norm, $norm]);
            $found = $stmt->fetch();

            if (!$found || (string) $found['password_hash'] === '' || !password_verify($password, (string) $found['password_hash'])) {
                $error = 'Username atau kata sandi Kepala Toko salah.';
            } else {
                session_regenerate_id(true);
                $_SESSION['user'] = [
                    'id'       => (int) $found['id'],
                    'name'     => (string) $found['name'],
                    'username' => (string) $found['username'],
                    'email'    => (string) $found['email'],
                    'role'     => 'kepala_toko',
                ];
                set_flash('success', 'Selamat datang kembali, ' . $found['name'] . '.');
                redirect('dashboard.php');
            }
        }
    }
}

$flashes = get_flashes();
?>
<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Masuk — Laundry Management System</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    body { font-family: "DM Sans", ui-sans-serif, system-ui, sans-serif; }
    h1, h2, h3, .font-display { font-family: "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif; }
  </style>
</head>
<body class="min-h-screen bg-slate-50 text-slate-900 antialiased flex flex-col lg:flex-row">
  <!-- Panel Kiri -->
  <div class="lg:w-1/2 bg-gradient-to-br from-blue-900 via-blue-800 to-slate-900 text-white p-8 lg:p-14 flex flex-col justify-between">
    <div class="flex items-center gap-3">
      <div class="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center">
        <svg class="w-6 h-6 text-blue-100" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="2" width="18" height="20" rx="2"/>
          <path d="M3 7h18"/>
          <circle cx="12" cy="14" r="4"/>
          <path d="M12 10a4 4 0 0 1 0 8"/>
        </svg>
      </div>
      <span class="font-display text-lg font-bold tracking-tight">Laundry Management System</span>
    </div>

    <div class="my-10 lg:my-0 max-w-lg space-y-5">
      <h1 class="font-display text-3xl lg:text-4xl font-bold leading-tight">
        Kelola Operasional &amp; Keuangan Laundry dalam Satu Sistem Terpusat
      </h1>
      <p class="text-blue-100 text-base leading-relaxed">
        Gantikan buku catatan manual dengan pencatatan pesanan otomatis, pemantauan status cuci–gosok–selesai secara langsung, database pelanggan MySQL terpusat, serta laporan operasional dan laba rugi siap unduh.
      </p>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
        <div class="bg-white/10 border border-white/15 rounded-xl p-4">
          <p class="text-sm font-semibold text-white">Kepala Toko</p>
          <p class="text-xs text-blue-100 mt-1">Dilindungi kata sandi untuk akses penuh pelanggan, pesanan, dan laporan keuangan.</p>
        </div>
        <div class="bg-white/10 border border-white/15 rounded-xl p-4">
          <p class="text-sm font-semibold text-white">Tukang Gosok / Pegawai</p>
          <p class="text-xs text-blue-100 mt-1">Masuk langsung tanpa sandi untuk kelola antrean &amp; update status cucian.</p>
        </div>
      </div>
    </div>

    <p class="text-xs text-blue-200/80">Versi PHP &amp; MySQL Lokal · Siap Dijalankan di XAMPP / Laragon</p>
  </div>

  <!-- Panel Kanan -->
  <div class="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-14 bg-white">
    <div class="w-full max-w-md space-y-6">
      <div>
        <h2 class="font-display text-2xl font-bold text-slate-900">Masuk ke Sistem</h2>
        <p class="text-sm text-slate-600 mt-1">
          Akses Kepala Toko wajib menggunakan kata sandi. Tukang Gosok / Pegawai dapat langsung masuk.
        </p>
      </div>

      <?php foreach ($flashes as $f): ?>
        <div class="p-3.5 rounded-xl border text-sm <?= $f['type'] === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800' ?>">
          <?= e($f['message']) ?>
        </div>
      <?php endforeach; ?>

      <?php if ($error !== ''): ?>
        <div class="p-3.5 rounded-xl border bg-rose-50 border-rose-200 text-rose-800 text-sm" role="alert">
          <?= e($error) ?>
        </div>
      <?php endif; ?>

      <!-- Akses Cepat Tukang Gosok / Pegawai (Tanpa Password) -->
      <div class="space-y-2.5">
        <p class="text-xs font-semibold text-slate-500">Pilih Akses Pengguna</p>

        <button type="button" onclick="document.getElementById('admin-password-input')?.focus()"
                class="w-full flex items-center justify-between gap-3 p-3.5 rounded-xl border border-blue-200 bg-blue-50/60 hover:bg-blue-50 text-left transition-colors">
          <div>
            <p class="text-sm font-semibold text-slate-900">Masuk sebagai Kepala Toko</p>
            <p class="text-xs text-slate-600 mt-0.5">Akses penuh operasional &amp; laporan keuangan</p>
          </div>
          <span class="text-xs font-semibold text-blue-700 whitespace-nowrap"><?= $needsSetup ? 'Atur Sandi' : 'Kata Sandi' ?></span>
        </button>

        <form method="post">
          <?= csrf_field() ?>
          <input type="hidden" name="action" value="staff_login">
          <button type="submit"
                  class="w-full flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100 text-left transition-colors">
            <div>
              <p class="text-sm font-semibold text-slate-900">Masuk sebagai Tukang Gosok / Pegawai</p>
              <p class="text-xs text-slate-600 mt-0.5">Ratna Sari · Kelola antrean &amp; update status cucian</p>
            </div>
            <span class="text-xs font-semibold text-slate-700 whitespace-nowrap">Masuk →</span>
          </button>
        </form>
      </div>

      <div class="relative flex items-center py-1">
        <div class="flex-grow border-t border-slate-200"></div>
        <span class="shrink-0 mx-3 text-xs text-slate-400">
          <?= $needsSetup ? 'buat kata sandi kepala toko' : 'masuk kepala toko dengan sandi' ?>
        </span>
        <div class="flex-grow border-t border-slate-200"></div>
      </div>

      <?php if ($needsSetup): ?>
        <form method="post" class="space-y-3.5">
          <?= csrf_field() ?>
          <input type="hidden" name="action" value="initial_setup">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-medium text-slate-700 mb-1">Nama Kepala Toko</label>
              <input type="text" name="admin_name" required value="<?= e($_POST['admin_name'] ?? 'Budi Santoso') ?>"
                     class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
            </div>
            <div>
              <label class="block text-xs font-medium text-slate-700 mb-1">Username</label>
              <input type="text" name="admin_username" required value="<?= e($_POST['admin_username'] ?? 'kepalatoko') ?>"
                     class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
            </div>
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-700 mb-1">Email</label>
            <input type="email" name="admin_email" required value="<?= e($_POST['admin_email'] ?? 'kepalatoko@laundry.local') ?>"
                   class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-700 mb-1">Kata Sandi Baru (min. 6 karakter)</label>
            <input id="admin-password-input" type="password" name="admin_password" required minlength="6" placeholder="Buat kata sandi Kepala Toko"
                   class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-700 mb-1">Konfirmasi Kata Sandi</label>
            <input type="password" name="admin_password_confirm" required minlength="6" placeholder="Ulangi kata sandi"
                   class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
          </div>
          <button type="submit" class="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition-colors">
            Simpan Sandi &amp; Masuk Kepala Toko
          </button>
        </form>
      <?php else: ?>
        <form method="post" class="space-y-4">
          <?= csrf_field() ?>
          <input type="hidden" name="action" value="admin_login">
          <div>
            <label for="identifier" class="block text-sm font-medium text-slate-700 mb-1.5">Username atau Email Kepala Toko</label>
            <input id="identifier" name="identifier" type="text" required autocomplete="username" value="<?= e($identifier) ?>"
                   class="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
          </div>
          <div>
            <label for="admin-password-input" class="block text-sm font-medium text-slate-700 mb-1.5">Kata Sandi</label>
            <input id="admin-password-input" name="password" type="password" required autocomplete="current-password" placeholder="Masukkan kata sandi Kepala Toko"
                   class="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600">
          </div>
          <button type="submit" class="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition-colors">
            Masuk sebagai Kepala Toko
          </button>
        </form>
      <?php endif; ?>

      <div class="text-center">
        <button type="button" id="open-forgot-modal"
                class="text-sm font-medium text-blue-600 hover:text-blue-700 hover:underline focus:outline-none">
          Lupa kata sandi?
        </button>
      </div>

      <p class="text-xs text-slate-500 text-center">
        Akses Tukang Gosok / Pegawai tidak dapat membuka laporan keuangan maupun data pelanggan.
      </p>
    </div>
  </div>

  <!-- Modal Panduan Reset Kata Sandi -->
  <div id="forgot-password-modal" class="hidden fixed inset-0 z-50 items-center justify-center p-4 bg-slate-900/50" role="dialog" aria-modal="true" aria-labelledby="forgot-title">
    <div class="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-6 space-y-4">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h3 id="forgot-title" class="font-display text-base font-bold text-slate-900">Lupa Kata Sandi Kepala Toko?</h3>
          <p class="text-xs text-slate-500 mt-0.5">Panduan pemulihan akses pemilik toko</p>
        </div>
        <button type="button" id="close-forgot-x" aria-label="Tutup jendela"
                class="px-2 py-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 text-sm">&times;</button>
      </div>
      <?php if ($needsSetup): ?>
        <p class="text-sm text-slate-600 leading-relaxed">
          Kata sandi Kepala Toko belum dibuat. Silakan isi formulir pembuatan akun Kepala Toko di halaman ini.
        </p>
      <?php else: ?>
        <div class="space-y-2.5 text-sm text-slate-600 leading-relaxed">
          <p>Demi keamanan data, reset sandi tidak dapat dilakukan langsung dari halaman login. Pemilik toko dapat mengatur ulang melalui database lokal:</p>
          <ol class="list-decimal list-inside space-y-1.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3.5 leading-relaxed">
            <li>Buka <span class="font-semibold">phpMyAdmin</span> di XAMPP / Laragon Anda.</li>
            <li>Pilih database laundry, lalu buka tabel <span class="font-mono font-semibold text-blue-700">users</span>.</li>
            <li>Hapus baris dengan peran <span class="font-mono font-semibold">kepala_toko</span> (data pelanggan, pesanan, dan laporan tetap aman).</li>
            <li>Muat ulang halaman <span class="font-mono font-semibold">login.php</span> untuk membuat kata sandi baru.</li>
          </ol>
        </div>
      <?php endif; ?>
      <div class="flex justify-end pt-1">
        <button type="button" id="close-forgot-btn"
                class="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors">
          Mengerti
        </button>
      </div>
    </div>
  </div>

  <script>
    (function () {
      var modal = document.getElementById('forgot-password-modal');
      var openBtn = document.getElementById('open-forgot-modal');
      var closeX = document.getElementById('close-forgot-x');
      var closeBtn = document.getElementById('close-forgot-btn');
      if (!modal || !openBtn) return;
      function openModal() { modal.classList.remove('hidden'); modal.classList.add('flex'); }
      function closeModal() { modal.classList.add('hidden'); modal.classList.remove('flex'); }
      openBtn.addEventListener('click', openModal);
      if (closeX) closeX.addEventListener('click', closeModal);
      if (closeBtn) closeBtn.addEventListener('click', closeModal);
      modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });
    })();
  </script>
</body>
</html>
