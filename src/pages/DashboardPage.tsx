import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Droplets,
  Flame,
  Plus,
  Scale,
  ShieldAlert,
  ShoppingBag,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CancelRequestBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
} from '../components/StatusBadge';
import { apiFetch } from '../services/api';
import type { DashboardResponse, PageId, User } from '../types/laundry';
import { formatDateTime, formatQuantity, formatRupiah, formatWeight } from '../utils/format';

interface DashboardPageProps {
  token: string;
  user: User;
  refreshTick: number;
  onNavigate: (page: PageId) => void;
  onSelectOrder: (orderId: number) => void;
  onError: (msg: string) => void;
}

export function DashboardPage({
  token,
  user,
  refreshTick,
  onNavigate,
  onSelectOrder,
  onError,
}: DashboardPageProps) {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const isKepalaToko = user.role === 'kepala_toko';

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<DashboardResponse>('/api/dashboard', token)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) onError(err instanceof Error ? err.message : 'Gagal memuat dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, refreshTick]);

  const stats = data?.stats;

  const statCards = [
    {
      label: 'Pesanan Hari Ini',
      value: stats ? String(stats.todayOrdersCount) : '-',
      sub: 'Transaksi masuk hari ini',
      icon: ShoppingBag,
      iconBg: 'bg-blue-50 text-blue-600 border-blue-100',
    },
    {
      label: 'Sedang Dicuci',
      value: stats ? String(stats.washingCount) : '-',
      sub: 'Tahap pencucian aktif',
      icon: Droplets,
      iconBg: 'bg-sky-50 text-sky-600 border-sky-100',
    },
    {
      label: 'Sedang Digosok',
      value: stats ? String(stats.ironingCount) : '-',
      sub: 'Tahap setrika & lipat',
      icon: Flame,
      iconBg: 'bg-amber-50 text-amber-600 border-amber-100',
    },
    {
      label: 'Pesanan Selesai',
      value: stats ? String(stats.completedCount) : '-',
      sub: 'Siap diambil pelanggan',
      icon: CheckCircle2,
      iconBg: 'bg-emerald-50 text-emerald-600 border-emerald-100',
    },
    {
      label: 'Total Pelanggan',
      value: stats ? String(stats.totalCustomers) : '-',
      sub: 'Terdaftar di database',
      icon: Users,
      iconBg: 'bg-indigo-50 text-indigo-600 border-indigo-100',
    },
    isKepalaToko
      ? {
          label: 'Pendapatan Hari Ini',
          value: stats && stats.todayRevenue !== null ? formatRupiah(stats.todayRevenue) : '-',
          sub: 'Pembayaran lunas hari ini',
          icon: Wallet,
          iconBg: 'bg-blue-600 text-white border-blue-600',
        }
      : {
          label: 'Berat Cucian Hari Ini',
          value: stats ? formatWeight(stats.todayWeightKg) : '-',
          sub:
            stats && (stats.todaySatuanCount ?? 0) > 0
              ? `+ ${stats.todaySatuanCount} item satuan hari ini`
              : 'Total beban cucian masuk',
          icon: Scale,
          iconBg: 'bg-slate-100 text-slate-700 border-slate-200',
        },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Ringkasan Operasional Laundry
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Selamat datang, {user.name}. Pantau antrean cucian dan performa toko hari ini.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('order-status')}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            Pantau Status
          </button>
          {isKepalaToko && (
            <button
              type="button"
              onClick={() => onNavigate('create-order')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Catat Pesanan Baru</span>
            </button>
          )}
        </div>
      </div>

      {isKepalaToko && (stats?.pendingCancelCount ?? 0) > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-amber-100 text-amber-800 shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-amber-950">
                {stats?.pendingCancelCount} Pengajuan Pembatalan Menunggu Persetujuan
              </p>
              <p className="text-xs text-amber-800 mt-0.5">
                Pegawai lapangan mengajukan pembatalan pesanan. Buka Kelola Pesanan untuk meninjau
                alasan dan memberi keputusan.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('orders')}
            className="px-4 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Tinjau di Kelola Pesanan
          </button>
        </div>
      )}

      {isKepalaToko && data?.expenseAlert && data.expenseAlert.status !== 'normal' && (
        <div
          className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            data.expenseAlert.status === 'exceeded'
              ? 'bg-rose-50 border-rose-300'
              : 'bg-amber-50 border-amber-300'
          }`}
          role="alert"
        >
          <div className="flex items-start gap-3">
            <div
              className={`p-2 rounded-lg shrink-0 ${
                data.expenseAlert.status === 'exceeded'
                  ? 'bg-rose-100 text-rose-700'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p
                className={`text-sm font-bold ${
                  data.expenseAlert.status === 'exceeded' ? 'text-rose-950' : 'text-amber-950'
                }`}
              >
                {data.expenseAlert.status === 'exceeded'
                  ? `Peringatan Batas Pengeluaran: Pengeluaran ${data.expenseAlert.monthLabel} Mencapai Limit Rp 5.000.000!`
                  : `Pengingat Batas Pengeluaran: Pengeluaran ${data.expenseAlert.monthLabel} Mendekati Limit Rp 5.000.000 (${data.expenseAlert.percent}%)`}
              </p>
              <p
                className={`text-xs ${
                  data.expenseAlert.status === 'exceeded' ? 'text-rose-800' : 'text-amber-800'
                }`}
              >
                Total pengeluaran bulan ini tercatat{' '}
                <span className="font-mono font-bold">
                  {formatRupiah(data.expenseAlert.monthlyTotal)}
                </span>{' '}
                dari batas limit{' '}
                <span className="font-mono font-bold">
                  {formatRupiah(data.expenseAlert.limit)}
                </span>
                .{' '}
                {data.expenseAlert.status === 'exceeded'
                  ? data.expenseAlert.overAmount > 0
                    ? `Sudah melebihi batas sebesar ${formatRupiah(data.expenseAlert.overAmount)}.`
                    : 'Sudah tepat mencapai batas maksimal pengeluaran.'
                  : `Sisa anggaran yang tersedia: ${formatRupiah(data.expenseAlert.remaining)}.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('financial-report')}
            className={`px-4 py-2 text-xs font-semibold text-white rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              data.expenseAlert.status === 'exceeded'
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-amber-700 hover:bg-amber-800'
            }`}
          >
            Pantau Pengeluaran
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-600">{card.label}</span>
                <div className={`p-2 rounded-lg border ${card.iconBg}`}>
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
              {loading ? (
                <div className="h-7 w-24 bg-slate-100 rounded animate-pulse" />
              ) : (
                <div>
                  <p className="text-xl font-bold font-mono tabular-nums text-slate-900 truncate">
                    {card.value}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">{card.sub}</p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                {isKepalaToko
                  ? 'Grafik Pendapatan & Transaksi (7 Hari Terakhir)'
                  : 'Grafik Volume Cucian (7 Hari Terakhir)'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isKepalaToko
                  ? 'Pemasukan lunas harian berdasarkan tanggal pesanan masuk'
                  : 'Total kilogram cucian yang diproses setiap hari'}
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            {loading || !data ? (
              <div className="h-full w-full bg-slate-50 rounded-lg animate-pulse" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.chartData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="blueAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563EB" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#2563EB" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) =>
                      isKepalaToko ? `${Math.round(v / 1000)}rb` : `${v}kg`
                    }
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                    }}
                    formatter={(value) => {
                      const num = Number(value ?? 0);
                      return isKepalaToko
                        ? [formatRupiah(num), 'Pendapatan']
                        : [formatWeight(num), 'Berat Cucian'];
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey={isKepalaToko ? 'revenue' : 'weightKg'}
                    stroke="#2563EB"
                    strokeWidth={2.5}
                    fill="url(#blueAreaGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="font-display text-base font-bold text-slate-900">
              Jumlah Pesanan Harian
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Total pesanan masuk dalam 7 hari terakhir
            </p>
          </div>
          <div className="h-64 w-full">
            {loading || !data ? (
              <div className="h-full w-full bg-slate-50 rounded-lg animate-pulse" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.chartData} margin={{ top: 10, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                    }}
                    formatter={(value) => [`${value ?? 0} pesanan`, 'Jumlah']}
                  />
                  <Bar dataKey="orders" fill="#1D4ED8" radius={[6, 6, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Recent Orders Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Daftar Pesanan Terbaru
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Klik salah satu pesanan untuk melihat detail atau memperbarui status pengerjaan
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('orders')}
            className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
          >
            <span>Lihat Semua</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">No. Pesanan</th>
                <th className="py-3 px-4">Pelanggan</th>
                <th className="py-3 px-4">Layanan</th>
                <th className="py-3 px-4">Tanggal Masuk</th>
                <th className="py-3 px-4 text-right">Berat / Satuan</th>
                <th className="py-3 px-4 text-right">Total</th>
                <th className="py-3 px-4">Pembayaran</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={8} className="py-3.5 px-4">
                      <div className="h-5 bg-slate-100 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : !data || data.recentOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Belum ada pesanan yang tercatat.
                  </td>
                </tr>
              ) : (
                data.recentOrders.map((order) => (
                  <tr
                    key={order.id}
                    onClick={() => onSelectOrder(order.id)}
                    className="hover:bg-blue-50/40 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap">
                      {order.order_number}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{order.customer_name}</p>
                      <p className="text-xs text-slate-500 tabular-nums">{order.customer_phone}</p>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{order.service_name}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateTime(order.entry_date)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {formatQuantity(order.weight_kg, order.service_unit_type)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                      {formatRupiah(order.total_amount)}
                    </td>
                    <td className="py-3 px-4">
                      <PaymentStatusBadge status={order.payment_status} />
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-col items-start gap-1">
                        <OrderStatusBadge status={order.status} />
                        <CancelRequestBadge status={order.cancel_request_status} />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
