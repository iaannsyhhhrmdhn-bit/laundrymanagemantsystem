import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  FileText,
  Scale,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { OrderStatusBadge } from '../components/StatusBadge';
import { apiFetch } from '../services/api';
import type { OperationalReportResponse } from '../types/laundry';
import { exportOperationalExcel, exportOperationalPdf } from '../utils/exportReports';
import {
  formatDateOnly,
  formatDateTime,
  formatQuantity,
  formatRupiah,
  formatWeight,
  getTodayInputDate,
} from '../utils/format';

interface OperationalReportPageProps {
  token: string;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

type PeriodType = 'daily' | 'weekly' | 'monthly' | 'custom';

const PERIOD_LABELS: Record<PeriodType, string> = {
  daily: 'Harian',
  weekly: 'Mingguan',
  monthly: 'Bulanan',
  custom: 'Rentang Kustom',
};

export function OperationalReportPage({
  token,
  onSuccess,
  onError,
}: OperationalReportPageProps) {
  const [period, setPeriod] = useState<PeriodType>('monthly');
  const [startDate, setStartDate] = useState(() => getTodayInputDate().slice(0, 7) + '-01');
  const [endDate, setEndDate] = useState(() => getTodayInputDate());
  const [report, setReport] = useState<OperationalReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<OperationalReportResponse['orders'][number] | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({ period });
    if (period === 'custom') {
      params.set('startDate', startDate);
      params.set('endDate', endDate);
    }

    apiFetch<OperationalReportResponse>(`/api/reports/operational?${params.toString()}`, token)
      .then((res) => {
        if (active) setReport(res);
      })
      .catch((err) => {
        if (active) onError(err instanceof Error ? err.message : 'Gagal memuat laporan.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [period, startDate, endDate, reloadTick, token]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await apiFetch<{ message: string }>(`/api/orders/${deleteTarget.id}`, token, {
        method: 'DELETE',
      });
      setDeleteTarget(null);
      setReloadTick((t) => t + 1);
      onSuccess(res.message);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menghapus riwayat pesanan.');
    } finally {
      setDeleting(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!report) return;
    exportOperationalPdf(report, PERIOD_LABELS[period]);
    onSuccess('Laporan operasional PDF berhasil diunduh.');
  };

  const handleDownloadExcel = () => {
    if (!report) return;
    exportOperationalExcel(report);
    onSuccess('Laporan operasional Excel berhasil diunduh.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Laporan Operasional Laundry
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Rekapitulasi otomatis volume pesanan dan progres pengerjaan langsung dari database.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!report || loading}
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <FileText className="w-4 h-4 text-rose-600" />
            <span>Unduh PDF</span>
          </button>
          <button
            type="button"
            disabled={!report || loading}
            onClick={handleDownloadExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Unduh Excel</span>
          </button>
        </div>
      </div>

      {/* Period & Date Range Filter */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1 bg-slate-100 rounded-lg">
          {(['daily', 'weekly', 'monthly', 'custom'] as PeriodType[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                period === p
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {PERIOD_LABELS[p]}
            </button>
          ))}
        </div>

        {period === 'custom' ? (
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <span className="text-xs text-slate-400">s/d</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        ) : (
          report && (
            <p className="text-xs font-medium text-slate-500">
              Rentang data: {formatDateOnly(report.range.start)} –{' '}
              {formatDateOnly(report.range.end)}
            </p>
          )
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Total Pesanan</span>
            <ClipboardList className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2">
            {loading || !report ? '-' : report.summary.totalOrders}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {report && (report.summary.cancelledOrders ?? 0) > 0
              ? `${report.summary.cancelledOrders} pesanan dibatalkan (tidak dihitung)`
              : 'Pesanan aktif & selesai'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Pesanan Selesai</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-2">
            {loading || !report ? '-' : report.summary.completedOrders}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">Siap diambil / sudah diambil</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Dalam Proses</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-2">
            {loading || !report ? '-' : report.summary.inProgressOrders}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {report
              ? `${report.summary.washingOrders} Cuci · ${report.summary.ironingOrders} Gosok`
              : 'Aktif dikerjakan'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Total Volume Cucian</span>
            <Scale className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2">
            {loading || !report ? '-' : formatWeight(report.summary.totalWeightKg)}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {report && (report.summary.totalSatuanCount ?? 0) > 0
              ? `+ ${report.summary.totalSatuanCount} item satuan (pcs/pasang)`
              : 'Akumulasi kilogram cucian'}
          </p>
        </div>
      </div>

      {/* Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h2 className="font-display text-base font-bold text-slate-900 mb-4">
          Grafik Status Operasional Harian
        </h2>
        <div className="h-64 w-full">
          {loading || !report ? (
            <div className="h-full w-full bg-slate-50 rounded-lg animate-pulse" />
          ) : report.chartData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-500">
              Belum ada transaksi pada rentang tanggal yang dipilih.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={report.chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="selesai" name="Selesai" fill="#16A34A" radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar dataKey="proses" name="Dalam Proses" fill="#2563EB" radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Rekap Transaksi Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-bold text-slate-900">
            Rekap Transaksi Operasional
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">No. Pesanan</th>
                <th className="py-3 px-4">Pelanggan</th>
                <th className="py-3 px-4">Tanggal Masuk</th>
                <th className="py-3 px-4">Layanan</th>
                <th className="py-3 px-4 text-right">Berat / Satuan</th>
                <th className="py-3 px-4 text-right">Total</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={8} className="py-3.5 px-4">
                      <div className="h-5 bg-slate-100 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : !report || report.orders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Tidak ada transaksi pada periode ini.
                  </td>
                </tr>
              ) : (
                report.orders.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap">
                      {o.order_number}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">{o.customer_name}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateTime(o.entry_date)}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{o.service_name}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatQuantity(o.weight_kg, o.service_unit_type)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">
                      {formatRupiah(o.total_amount)}
                    </td>
                    <td className="py-3 px-4">
                      <OrderStatusBadge status={o.status} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(o)}
                        className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                        title="Hapus riwayat pesanan"
                        aria-label={`Hapus riwayat ${o.order_number}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-sm w-full p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Hapus Riwayat Pesanan?</h2>
            <p className="text-sm text-slate-600">
              Anda yakin ingin menghapus pesanan{' '}
              <span className="font-mono font-semibold text-slate-900">
                {deleteTarget.order_number}
              </span>{' '}
              milik <span className="font-semibold text-slate-900">{deleteTarget.customer_name}</span>
              ? Tindakan ini tidak dapat dibatalkan.
            </p>
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              Data transaksi sebesar{' '}
              <span className="font-semibold">{formatRupiah(deleteTarget.total_amount)}</span> akan
              dihapus dari Kelola Pesanan dan seluruh Laporan Keuangan.
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg"
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
