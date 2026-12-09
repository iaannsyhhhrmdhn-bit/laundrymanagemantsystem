import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  UserCheck,
  WashingMachine,
} from 'lucide-react';
import { apiFetch } from '../services/api';
import type { User } from '../types/laundry';

interface LoginPageProps {
  onLoginSuccess: (token: string, user: User) => void;
}

export function LoginPage({ onLoginSuccess }: LoginPageProps) {
  const [adminPasswordConfigured, setAdminPasswordConfigured] = useState<boolean | null>(null);
  const [showAdminForm, setShowAdminForm] = useState(false);

  const [identifier, setIdentifier] = useState('kepalatoko');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [staffLoading, setStaffLoading] = useState(false);
  const [error, setError] = useState('');
  const [imgError, setImgError] = useState(false);

  const passwordInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    apiFetch<{ adminPasswordConfigured: boolean; managedByEnv: boolean }>('/api/auth/status', null)
      .then((res) => {
        if (active) {
          setAdminPasswordConfigured(res.adminPasswordConfigured);
        }
      })
      .catch(() => {
        if (active) {
          setAdminPasswordConfigured(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const handleOpenAdminLogin = () => {
    setError('');
    setShowAdminForm(true);
    setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 50);
  };

  const handleStaffLogin = async () => {
    setError('');
    setStaffLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/staff-login', null, {
        method: 'POST',
      });
      onLoginSuccess(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk sebagai pegawai.');
    } finally {
      setStaffLoading(false);
    }
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (adminPasswordConfigured === false) {
      if (password.length < 6) {
        setError('Kata sandi Kepala Toko minimal 6 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Konfirmasi kata sandi tidak cocok.');
        return;
      }

      setLoading(true);
      try {
        const res = await apiFetch<{ token: string; user: User }>('/api/auth/setup-admin', null, {
          method: 'POST',
          body: JSON.stringify({ password, confirmPassword }),
        });
        setAdminPasswordConfigured(true);
        onLoginSuccess(res.token, res.user);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal menyimpan kata sandi Kepala Toko.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!identifier.trim() || !password) {
      setError('Mohon masukkan nama pengguna/email dan kata sandi Kepala Toko.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', null, {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      onLoginSuccess(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setLoading(false);
    }
  };

  const needsSetup = adminPasswordConfigured === false;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left Brand & Studio Showcase Panel */}
      <div className="lg:w-1/2 relative bg-blue-900 text-white flex flex-col justify-between p-8 lg:p-12 overflow-hidden">
        {!imgError ? (
          <img
            src="/src/assets/images/laundry_studio_interior_1795792616708.jpg"
            alt="Interior ruang operasional laundry modern dan rapi"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-30"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-blue-800 via-blue-900 to-slate-900" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-blue-950/95 via-blue-900/75 to-blue-900/60" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-500/20 border border-blue-300/30 flex items-center justify-center">
            <WashingMachine className="w-6 h-6 text-blue-200" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-white">
            Laundry Management System
          </span>
        </div>

        <div className="relative z-10 my-10 lg:my-0 max-w-lg space-y-5">
          <h1 className="font-display text-3xl lg:text-4xl font-bold leading-tight text-white [text-wrap:balance]">
            Kelola Operasional & Keuangan Laundry dalam Satu Sistem Terpusat
          </h1>
          <p className="text-blue-100 text-base leading-relaxed">
            Gantikan buku catatan manual dengan pencatatan pesanan otomatis, pemantauan status
            cuci–gosok–selesai secara langsung, database pelanggan terpusat, serta laporan
            operasional dan laba rugi siap unduh.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <div className="bg-white/10 backdrop-blur-sm border border-white/15 rounded-xl p-4">
              <p className="text-sm font-semibold text-white">Akses Kepala Toko</p>
              <p className="text-xs text-blue-100 mt-1 leading-relaxed">
                Dilindungi kata sandi untuk akses penuh pelanggan, pesanan, dan laporan keuangan.
              </p>
            </div>
            <div className="bg-white/10 backdrop-blur-sm border border-white/15 rounded-xl p-4">
              <p className="text-sm font-semibold text-white">Akses Tukang Gosok / Pegawai</p>
              <p className="text-xs text-blue-100 mt-1 leading-relaxed">
                Masuk langsung untuk melihat antrean kerja harian & memperbarui status cucian.
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-blue-200/90">
          Sistem Informasi Manajemen Usaha Laundry · Terintegrasi Database Lokal
        </div>
      </div>

      {/* Right Login Form Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-14 bg-white">
        <div className="w-full max-w-md space-y-6">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900">
              Masuk ke Sistem
            </h2>
            <p className="text-sm text-slate-600 mt-1.5">
              Pilih peran Anda. Akses Kepala Toko memerlukan kata sandi untuk menjaga privasi data
              dan keuangan.
            </p>
          </div>

          {error && (
            <div
              className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Role Selection Cards */}
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-slate-500">Pilih Akses Pengguna</p>
            <div className="grid grid-cols-1 gap-2.5">
              {/* Kepala Toko — ALWAYS requires password */}
              <button
                type="button"
                onClick={handleOpenAdminLogin}
                disabled={staffLoading || loading}
                aria-expanded={showAdminForm}
                className={`flex items-center gap-3.5 p-3.5 rounded-xl border text-left transition-colors disabled:opacity-60 ${
                  showAdminForm
                    ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-600/15'
                    : 'border-blue-200 bg-blue-50/60 hover:bg-blue-50 hover:border-blue-400'
                }`}
              >
                <img
                  src="/src/assets/images/avatar_kepala_toko_1795792616292.jpg"
                  alt="Foto Budi Santoso - Kepala Toko"
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-full object-cover border border-blue-200 shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="text-sm font-semibold text-slate-900">
                      Masuk sebagai Kepala Toko
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 truncate mt-0.5">
                    Budi Santoso · Akses penuh operasional & keuangan
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 whitespace-nowrap shrink-0">
                  <Lock className="w-3.5 h-3.5" />
                  <span>{needsSetup ? 'Atur Sandi' : 'Kata Sandi'}</span>
                </span>
              </button>

              {/* Tukang Gosok / Pegawai — Direct access without password */}
              <button
                type="button"
                onClick={handleStaffLogin}
                disabled={staffLoading || loading}
                className="flex items-center gap-3.5 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100/70 hover:border-slate-300 text-left transition-colors disabled:opacity-60"
              >
                <img
                  src="/src/assets/images/avatar_pegawai_laundry_1795792617302.jpg"
                  alt="Foto Ratna Sari - Tukang Gosok / Pegawai"
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-full object-cover border border-slate-200 shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4 text-slate-700 shrink-0" />
                    <span className="text-sm font-semibold text-slate-900">
                      Masuk sebagai Tukang Gosok / Pegawai
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 truncate mt-0.5">
                    Ratna Sari · Kelola antrean & update status cucian
                  </p>
                </div>
                <span className="text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0">
                  {staffLoading ? 'Memuat...' : 'Masuk →'}
                </span>
              </button>
            </div>
          </div>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-200" />
            <span className="shrink-0 mx-3 text-xs text-slate-400">
              {needsSetup ? 'pengaturan sandi kepala toko' : 'masuk kepala toko dengan sandi'}
            </span>
            <div className="flex-grow border-t border-slate-200" />
          </div>

          {/* Kepala Toko Password Form (or First-Run Password Setup) */}
          <form onSubmit={handleAdminSubmit} className="space-y-4">
            {needsSetup ? (
              <>
                <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 leading-relaxed">
                  <p className="font-semibold flex items-center gap-1.5 mb-1">
                    <KeyRound className="w-3.5 h-3.5 text-blue-700" />
                    <span>Buat Kata Sandi Kepala Toko (Pertama Kali)</span>
                  </p>
                  <p className="text-blue-800/90">
                    Demi privasi, tentukan kata sandi pribadi untuk akun{' '}
                    <span className="font-mono font-semibold">kepalatoko</span>. Pengaturan ini
                    hanya muncul sekali sampai sandi tersimpan.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="setup-password"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Kata Sandi Baru (min. 6 karakter)
                  </label>
                  <div className="relative">
                    <input
                      ref={passwordInputRef}
                      id="setup-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Buat kata sandi Kepala Toko"
                      className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="setup-confirm-password"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Konfirmasi Kata Sandi
                  </label>
                  <input
                    id="setup-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi kata sandi Kepala Toko"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading || staffLoading}
                  className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
                >
                  <Lock className="w-4 h-4" />
                  <span>{loading ? 'Menyimpan...' : 'Simpan Sandi & Masuk Kepala Toko'}</span>
                </button>
              </>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="login-identifier"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Nama Pengguna atau Email Kepala Toko
                  </label>
                  <input
                    id="login-identifier"
                    type="text"
                    autoComplete="username"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="kepalatoko"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Kata Sandi
                  </label>
                  <div className="relative">
                    <input
                      ref={passwordInputRef}
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan kata sandi Kepala Toko"
                      className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || staffLoading || adminPasswordConfigured === null}
                  className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
                >
                  <Lock className="w-4 h-4" />
                  <span>{loading ? 'Memverifikasi...' : 'Masuk sebagai Kepala Toko'}</span>
                </button>
              </>
            )}
          </form>

          <p className="text-xs text-slate-500 text-center">
            Akses Tukang Gosok / Pegawai tidak dapat membuka laporan keuangan maupun mengubah data
            pelanggan.
          </p>
        </div>
      </div>
    </div>
  );
}
