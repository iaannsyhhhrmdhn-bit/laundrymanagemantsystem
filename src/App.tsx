import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  ClipboardList,
  FilePlus2,
  FolderArchive,
  LayoutDashboard,
  LogOut,
  Menu,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { OrderDetailModal } from './components/OrderDetailModal';
import { OrderStatusBadge } from './components/StatusBadge';
import { ToastContainer, type ToastMessage } from './components/Toast';
import { CreateOrderPage } from './pages/CreateOrderPage';
import { CustomersPage } from './pages/CustomersPage';
import { DashboardPage } from './pages/DashboardPage';
import { FinancialReportPage } from './pages/FinancialReportPage';
import { LoginPage } from './pages/LoginPage';
import { OperationalReportPage } from './pages/OperationalReportPage';
import { OrderStatusPage } from './pages/OrderStatusPage';
import { OrdersPage } from './pages/OrdersPage';
import { apiFetch } from './services/api';
import type {
  ExpenseLimitSummary,
  NotificationItem,
  NotificationsResponse,
  Order,
  PageId,
  User,
} from './types/laundry';
import { formatDateTime, formatRupiah } from './utils/format';

interface NavItem {
  id: PageId;
  label: string;
  icon: typeof LayoutDashboard;
  roles: Array<User['role']>;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    roles: ['kepala_toko', 'pegawai'],
  },
  {
    id: 'customers',
    label: 'Data Pelanggan',
    icon: Users,
    roles: ['kepala_toko'],
  },
  {
    id: 'create-order',
    label: 'Catat Pesanan',
    icon: FilePlus2,
    roles: ['kepala_toko'],
  },
  {
    id: 'orders',
    label: 'Kelola Pesanan',
    icon: ClipboardList,
    roles: ['kepala_toko', 'pegawai'],
  },
  {
    id: 'order-status',
    label: 'Pantau Status',
    icon: Activity,
    roles: ['kepala_toko', 'pegawai'],
  },
  {
    id: 'operational-report',
    label: 'Laporan Operasional',
    icon: BarChart3,
    roles: ['kepala_toko'],
  },
  {
    id: 'financial-report',
    label: 'Laporan Keuangan',
    icon: Wallet,
    roles: ['kepala_toko'],
  },
];

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [expenseAlert, setExpenseAlert] = useState<ExpenseLimitSummary | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [lastSeenNotifId, setLastSeenNotifId] = useState<number>(0);
  const notifRef = useRef<HTMLDivElement>(null);

  const addToast = useCallback((type: 'success' | 'error' | 'warning', message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => {
      if (prev.some((t) => t.type === type && t.message === message)) {
        return prev;
      }
      return [...prev, { id, type, message }];
    });
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, type === 'warning' ? 7500 : 4500);
  }, []);

  const showSuccess = useCallback((msg: string) => addToast('success', msg), [addToast]);
  const showWarning = useCallback((msg: string) => addToast('warning', msg), [addToast]);
  const showError = useCallback((msg: string) => addToast('error', msg), [addToast]);

  const loadNotifications = useCallback(() => {
    if (!token) return;
    apiFetch<NotificationsResponse>('/api/notifications', token, {
      silentAuthError: true,
    })
      .then((res) => {
        setNotifications(res.notifications);
        setExpenseAlert(res.expenseAlert ?? null);
      })
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    if (!token) return;
    // Run after the primary page request so serverless runtimes reuse the same warm container
    const timer = setTimeout(() => {
      loadNotifications();
    }, 600);
    return () => clearTimeout(timer);
  }, [token, loadNotifications, refreshTick]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handlingUnauthRef = useRef(false);
  const staffReauthCountRef = useRef(0);
  useEffect(() => {
    if (!token) {
      handlingUnauthRef.current = false;
      staffReauthCountRef.current = 0;
      return;
    }
    const onUnauthorized = (ev: Event) => {
      if (handlingUnauthRef.current) return;
      handlingUnauthRef.current = true;

      // Passwordless pegawai session can recover automatically on serverless cold start
      if (user?.role === 'pegawai' && staffReauthCountRef.current < 2) {
        staffReauthCountRef.current += 1;
        setTimeout(() => {
          apiFetch<{ token: string; user: User }>('/api/auth/staff-login', null, {
            method: 'POST',
          })
            .then((res) => {
              setToken(res.token);
              setUser(res.user);
              setRefreshTick((t) => t + 1);
              handlingUnauthRef.current = false;
            })
            .catch(() => {
              setToken(null);
              setUser(null);
              setNotifOpen(false);
              setSelectedOrderId(null);
              addToast('error', 'Koneksi sesi terputus. Silakan masuk kembali.');
            });
        }, 300);
        return;
      }

      const custom = ev as CustomEvent<string>;
      setToken(null);
      setUser(null);
      setNotifOpen(false);
      setSelectedOrderId(null);
      addToast('error', custom.detail || 'Silakan masuk kembali.');
    };
    window.addEventListener('laundry:unauthorized', onUnauthorized);
    return () => window.removeEventListener('laundry:unauthorized', onUnauthorized);
  }, [token, user?.role, addToast]);

  const handleLoginSuccess = (newToken: string, newUser: User) => {
    setToken(newToken);
    setUser(newUser);
    setActivePage('dashboard');
    setLastSeenNotifId(0);
    showSuccess(`Selamat datang, ${newUser.name}.`);
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    setExpenseAlert(null);
    setSelectedOrderId(null);
    setNotifOpen(false);
    setSidebarOpen(false);
  };

  const handleNavigate = (page: PageId) => {
    const item = NAV_ITEMS.find((n) => n.id === page);
    if (item && user && !item.roles.includes(user.role)) {
      showError('Anda tidak memiliki izin akses untuk halaman ini.');
      return;
    }
    setActivePage(page);
    setSidebarOpen(false);
  };

  const handleToggleNotif = () => {
    const nextOpen = !notifOpen;
    setNotifOpen(nextOpen);
    if (nextOpen && notifications.length > 0) {
      setLastSeenNotifId(notifications[0].id);
    }
  };

  if (!token || !user) {
    return (
      <>
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
        <LoginPage onLoginSuccess={handleLoginSuccess} />
      </>
    );
  }

  const allowedNavItems = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const currentNav = allowedNavItems.find((item) => item.id === activePage) ?? allowedNavItems[0];
  const hasExpenseWarning =
    user.role === 'kepala_toko' && expenseAlert !== null && expenseAlert.status !== 'normal';
  const unreadCount =
    notifications.filter((n) => n.id > lastSeenNotifId).length + (hasExpenseWarning ? 1 : 0);
  const roleDisplay = user.role === 'kepala_toko' ? 'Kepala Toko' : 'Tukang Gosok / Pegawai';

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />

      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Sidebar Brand */}
        <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl overflow-hidden shadow-sm ring-1 ring-slate-200 shrink-0 bg-blue-950">
              <img
                src="/assets/aistudio/image_a3a9f881.png"
                alt="Logo KilauWash"
                className="w-full h-full object-cover scale-[1.06]"
              />
            </div>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-slate-900 truncate">
                KilauWash
              </p>
              <p className="text-[11px] text-slate-500 truncate">Sistem Manajemen Laundry</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-800 rounded-lg"
            aria-label="Tutup menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 p-3.5 space-y-1 overflow-y-auto" aria-label="Menu utama">
          {allowedNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-500'}`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer Profile & Logout */}
        <div className="p-3.5 border-t border-slate-200 space-y-2.5 bg-slate-50/60">
          <div className="flex items-center gap-3 px-2 py-1">
            <img
              src={user.avatar_url}
              alt={user.name}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 truncate">{user.name}</p>
              <p className="text-xs text-blue-700 font-medium truncate">{roleDisplay}</p>
            </div>
          </div>
          {user.role === 'kepala_toko' && (
            <a
              href="/laundry-management-system.zip"
              download="laundry-management-system.zip"
              onClick={() => showSuccess('Mengunduh file ZIP proyek web...')}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg transition-colors"
            >
              <FolderArchive className="w-3.5 h-3.5" />
              <span>Unduh File ZIP Web</span>
            </a>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar dari Akun</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navbar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 text-slate-600 hover:bg-slate-100 rounded-lg"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2.5 text-sm min-w-0">
              <div className="w-7 h-7 rounded-lg overflow-hidden ring-1 ring-slate-200 shrink-0 bg-blue-950">
                <img
                  src="/assets/aistudio/image_a3a9f881.png"
                  alt="Logo KilauWash"
                  className="w-full h-full object-cover scale-[1.06]"
                />
              </div>
              <span className="font-display font-bold text-slate-900 truncate">
                KilauWash
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="text-slate-600 font-medium hidden sm:inline truncate">
                {currentNav.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Notifications Dropdown */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={handleToggleNotif}
                className="relative p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                aria-label="Notifikasi aktivitas laundry"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span
                    className={`absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-white text-[10px] font-bold flex items-center justify-center tabular-nums ${
                      expenseAlert?.status === 'exceeded'
                        ? 'bg-rose-600'
                        : expenseAlert?.status === 'warning'
                          ? 'bg-amber-600'
                          : 'bg-blue-600'
                    }`}
                  >
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">
                      Pembaruan Status Terbaru
                    </span>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {notifications.length} aktivitas
                    </span>
                  </div>
                  {user.role === 'kepala_toko' && expenseAlert && (
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        handleNavigate('financial-report');
                      }}
                      className={`w-full text-left px-4 py-3 border-b transition-colors space-y-1.5 ${
                        expenseAlert.status === 'exceeded'
                          ? 'bg-rose-50 hover:bg-rose-100/80 border-rose-200'
                          : expenseAlert.status === 'warning'
                            ? 'bg-amber-50 hover:bg-amber-100/80 border-amber-200'
                            : 'bg-blue-50/50 hover:bg-blue-50 border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                            expenseAlert.status === 'exceeded'
                              ? 'text-rose-800'
                              : expenseAlert.status === 'warning'
                                ? 'text-amber-900'
                                : 'text-blue-800'
                          }`}
                        >
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {expenseAlert.status === 'exceeded'
                              ? 'Limit Pengeluaran 5 Juta Tercapai!'
                              : expenseAlert.status === 'warning'
                                ? 'Pengingat Batas Pengeluaran'
                                : 'Monitor Batas Pengeluaran'}
                          </span>
                        </span>
                        <span
                          className={`text-[11px] font-mono font-bold tabular-nums ${
                            expenseAlert.status === 'exceeded'
                              ? 'text-rose-700'
                              : expenseAlert.status === 'warning'
                                ? 'text-amber-800'
                                : 'text-blue-700'
                          }`}
                        >
                          {expenseAlert.percent}%
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 tabular-nums">
                        Total {expenseAlert.monthLabel}:{' '}
                        <span className="font-mono font-semibold text-slate-900">
                          {formatRupiah(expenseAlert.monthlyTotal)}
                        </span>{' '}
                        / Limit{' '}
                        <span className="font-mono font-semibold">
                          {formatRupiah(expenseAlert.limit)}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {expenseAlert.status === 'exceeded'
                          ? expenseAlert.overAmount > 0
                            ? `Melebihi limit ${formatRupiah(expenseAlert.overAmount)}. Klik untuk tinjau.`
                            : 'Mencapai batas maksimal bulan ini. Klik untuk tinjau.'
                          : `Sisa anggaran bulan ini: ${formatRupiah(expenseAlert.remaining)}. Klik untuk kelola.`}
                      </p>
                    </button>
                  )}
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <p className="p-6 text-center text-xs text-slate-500">
                        Belum ada pembaruan status pesanan.
                      </p>
                    ) : (
                      notifications.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            setSelectedOrderId(item.order_id);
                          }}
                          className="w-full text-left px-4 py-3 hover:bg-blue-50/50 transition-colors space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-semibold text-blue-700">
                              {item.order_number}
                            </span>
                            <OrderStatusBadge status={item.new_status} />
                          </div>
                          <p className="text-xs font-medium text-slate-800">
                            {item.customer_name} · {item.notes}
                          </p>
                          <p className="text-[11px] text-slate-400 tabular-nums">
                            {item.changed_by_name} · {formatDateTime(item.changed_at)}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Topbar User Profile */}
            <div className="flex items-center gap-2.5 pl-3 border-l border-slate-200">
              <img
                src={user.avatar_url}
                alt={user.name}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
              />
              <div className="hidden md:block text-left">
                <p className="text-xs font-semibold text-slate-900 leading-tight">
                  {user.name}
                </p>
                <p className="text-[11px] text-slate-500 leading-tight">{roleDisplay}</p>
              </div>
            </div>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activePage === 'dashboard' && (
            <DashboardPage
              token={token}
              user={user}
              refreshTick={refreshTick}
              onNavigate={handleNavigate}
              onSelectOrder={(id) => setSelectedOrderId(id)}
              onError={showError}
            />
          )}

          {activePage === 'customers' && user.role === 'kepala_toko' && (
            <CustomersPage
              token={token}
              onSuccess={(msg) => {
                showSuccess(msg);
                setRefreshTick((t) => t + 1);
              }}
              onError={showError}
            />
          )}

          {activePage === 'create-order' && user.role === 'kepala_toko' && (
            <CreateOrderPage
              token={token}
              onOrderCreated={(_order: Order, message: string) => {
                showSuccess(message);
                setRefreshTick((t) => t + 1);
                setActivePage('orders');
              }}
              onNavigate={handleNavigate}
              onSuccess={showSuccess}
              onError={showError}
            />
          )}

          {activePage === 'orders' && (
            <OrdersPage
              token={token}
              user={user}
              refreshTick={refreshTick}
              onSelectOrder={(id) => setSelectedOrderId(id)}
              onNavigate={handleNavigate}
              onSuccess={(msg) => {
                showSuccess(msg);
                setRefreshTick((t) => t + 1);
              }}
              onError={showError}
            />
          )}

          {activePage === 'order-status' && (
            <OrderStatusPage
              token={token}
              user={user}
              refreshTick={refreshTick}
              onSuccess={(msg) => {
                showSuccess(msg);
                setRefreshTick((t) => t + 1);
              }}
              onError={showError}
            />
          )}

          {activePage === 'operational-report' && user.role === 'kepala_toko' && (
            <OperationalReportPage
              token={token}
              onSuccess={(msg) => {
                showSuccess(msg);
                setRefreshTick((t) => t + 1);
              }}
              onError={showError}
            />
          )}

          {activePage === 'financial-report' && user.role === 'kepala_toko' && (
            <FinancialReportPage
              token={token}
              onSuccess={(msg) => {
                showSuccess(msg);
                setRefreshTick((t) => t + 1);
              }}
              onWarning={(msg) => {
                showWarning(msg);
                setRefreshTick((t) => t + 1);
              }}
              onError={showError}
            />
          )}
        </main>
      </div>

      {/* Global Order Detail Modal */}
      {selectedOrderId && (
        <OrderDetailModal
          orderId={selectedOrderId}
          user={user}
          token={token}
          onClose={() => setSelectedOrderId(null)}
          onStatusUpdated={(_updatedOrder, msg) => {
            showSuccess(msg);
            setRefreshTick((t) => t + 1);
          }}
          onError={showError}
        />
      )}
    </div>
  );
}
