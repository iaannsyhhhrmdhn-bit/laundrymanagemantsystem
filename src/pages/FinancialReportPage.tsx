import { useEffect, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  FileSpreadsheet,
  FileText,
  Plus,
  Trash2,
  TrendingUp,
  Wallet,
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
import { PaymentStatusBadge } from '../components/StatusBadge';
import { apiFetch } from '../services/api';
import type { FinancialReportResponse } from '../types/laundry';
import { exportFinancialExcel, exportFinancialPdf } from '../utils/exportReports';
import {
  formatDateOnly,
  formatDateTime,
  formatRupiah,
  getTodayInputDate,
} from '../utils/format';

interface FinancialReportPageProps {
  token: string;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

type FinPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';

const PERIOD_LABELS: Record<FinPeriod, string> = {
  daily: 'Harian',
  weekly: 'Mingguan',
  monthly: 'Bulanan',
  yearly: 'Tahunan',
  custom: 'Rentang Kustom',
};

const EXPENSE_CATEGORIES = [
  'Deterjen & Pewangi',
  'Listrik & Air',
  'Gaji Pegawai',
  'Perawatan Mesin',
  'Operasional Lainnya',
];

export function FinancialReportPage({
  token,
  onSuccess,
  onError,
}: FinancialReportPageProps) {
  const [period, setPeriod] = useState<FinPeriod>('monthly');
  const [startDate, setStartDate] = useState(() => getTodayInputDate().slice(0, 7) + '-01');
  const [endDate, setEndDate] = useState(() => getTodayInputDate());
  const [report, setReport] = useState<FinancialReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'income' | 'expense'>('income');
  const [deleteIncomeTarget, setDeleteIncomeTarget] = useState<
    FinancialReportResponse['incomes'][number] | null
  >(null);
  const [deletingIncome, setDeletingIncome] = useState(false);

  // Expense form state
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(() => getTodayInputDate());
  const [expNotes, setExpNotes] = useState('');
  const [savingExp, setSavingExp] = useState(false);

  const loadReport = () => {
    setLoading(true);
    const params = new URLSearchParams({ period });
    if (period === 'custom') {
      params.set('startDate', startDate);
      params.set('endDate', endDate);
    }

    apiFetch<FinancialReportResponse>(`/api/reports/financial?${params.toString()}`, token)
      .then((res) => setReport(res))
      .catch((err) =>
        onError(err instanceof Error ? err.message : 'Gagal memuat laporan keuangan.')
      )
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadReport();
  }, [period, startDate, endDate, token]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(expAmount);
    if (!expTitle.trim()) {
      onError('Keterangan pengeluaran wajib diisi.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      onError('Nominal pengeluaran harus lebih dari Rp 0.');
      return;
    }

    setSavingExp(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/expenses', token, {
        method: 'POST',
        body: JSON.stringify({
          title: expTitle.trim(),
          category: expCategory,
          amount: amt,
          expenseDate: expDate,
          notes: expNotes.trim(),
        }),
      });
      setExpTitle('');
      setExpAmount('');
      setExpNotes('');
      onSuccess(res.message);
      loadReport();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal mencatat pengeluaran.');
    } finally {
      setSavingExp(false);
    }
  };

  const handleDeleteExpense = async (expenseId: number) => {
    try {
      const res = await apiFetch<{ message: string }>(`/api/expenses/${expenseId}`, token, {
        method: 'DELETE',
      });
      onSuccess(res.message);
      loadReport();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menghapus pengeluaran.');
    }
  };

  const handleConfirmDeleteIncome = async () => {
    if (!deleteIncomeTarget) return;
    setDeletingIncome(true);
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/orders/${deleteIncomeTarget.id}`,
        token,
        { method: 'DELETE' }
      );
      setDeleteIncomeTarget(null);
      onSuccess(res.message);
      loadReport();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menghapus riwayat pesanan.');
    } finally {
      setDeletingIncome(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!report) return;
    exportFinancialPdf(report, PERIOD_LABELS[period]);
    onSuccess('Laporan keuangan PDF berhasil diunduh.');
  };

  const handleDownloadExcel = () => {
    if (!report) return;
    exportFinancialExcel(report);
    onSuccess('Laporan keuangan Excel berhasil diunduh.');
  };

  const isProfit = (report?.summary.netProfit ?? 0) >= 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Laporan Keuangan & Pengeluaran
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Analisis pendapatan transaksi, pencatatan biaya operasional, dan perhitungan laba rugi.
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

      {/* Period Filter */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex flex-wrap p-1 bg-slate-100 rounded-lg">
          {(['daily', 'weekly', 'monthly', 'yearly', 'custom'] as FinPeriod[]).map((p) => (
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
              Periode: {formatDateOnly(report.range.start)} – {formatDateOnly(report.range.end)}
            </p>
          )
        )}
      </div>

      {/* Financial Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Total Pendapatan</span>
            <div className="p-2 rounded-lg bg-blue-50 text-blue-600">
              <ArrowUpRight className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-blue-700 mt-2">
            {loading || !report ? '-' : formatRupiah(report.summary.totalRevenue)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {report
              ? `${report.summary.paidTransactionCount} transaksi lunas · Piutang: ${formatRupiah(
                  report.summary.pendingReceivables
                )}`
              : 'Memuat ringkasan...'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Total Pengeluaran</span>
            <div className="p-2 rounded-lg bg-rose-50 text-rose-600">
              <ArrowDownRight className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2">
            {loading || !report ? '-' : formatRupiah(report.summary.totalExpenses)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {report ? `${report.summary.expenseCount} pos biaya operasional` : 'Memuat data...'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">
              {isProfit ? 'Total Laba Bersih' : 'Total Rugi Bersih'}
            </span>
            <div
              className={`p-2 rounded-lg ${
                isProfit ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'
              }`}
            >
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <p
            className={`text-2xl font-bold font-mono tabular-nums mt-2 ${
              isProfit ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {loading || !report ? '-' : formatRupiah(report.summary.netProfit)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Selisih pendapatan lunas dikurangi pengeluaran
          </p>
        </div>
      </div>

      {/* Chart + Expense Entry Form */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="font-display text-base font-bold text-slate-900 mb-4">
            Grafik Pendapatan vs Pengeluaran
          </h2>
          <div className="h-72 w-full">
            {loading || !report ? (
              <div className="h-full w-full bg-slate-50 rounded-lg animate-pulse" />
            ) : report.chartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                Belum ada catatan keuangan pada periode ini.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.chartData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${Math.round(v / 1000)}rb`}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                    }}
                    formatter={(val, name) => [formatRupiah(Number(val ?? 0)), String(name)]}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar
                    dataKey="pendapatan"
                    name="Pendapatan"
                    fill="#2563EB"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    dataKey="pengeluaran"
                    name="Pengeluaran"
                    fill="#94A3B8"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Expense Recording Form */}
        <form
          onSubmit={handleAddExpense}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5"
        >
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
            <Wallet className="w-4 h-4 text-blue-600" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Catat Pengeluaran Baru
            </h2>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Keterangan Pengeluaran
            </label>
            <input
              type="text"
              required
              value={expTitle}
              onChange={(e) => setExpTitle(e.target.value)}
              placeholder="Contoh: Beli Deterjen 10L"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Kategori</label>
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal</label>
              <input
                type="date"
                required
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nominal Pengeluaran (Rp)
            </label>
            <input
              type="number"
              min="1000"
              step="500"
              required
              value={expAmount}
              onChange={(e) => setExpAmount(e.target.value)}
              placeholder="150000"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Catatan (Opsional)
            </label>
            <input
              type="text"
              value={expNotes}
              onChange={(e) => setExpNotes(e.target.value)}
              placeholder="Catatan tambahan..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <button
            type="submit"
            disabled={savingExp}
            className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>{savingExp ? 'Menyimpan...' : 'Simpan Pengeluaran'}</span>
          </button>
        </form>
      </div>

      {/* Income & Expense History Tables */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-slate-900">
            Riwayat Pemasukan & Pengeluaran
          </h2>
          <div className="inline-flex p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('income')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                activeTab === 'income'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pemasukan ({report?.incomes.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('expense')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                activeTab === 'expense'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pengeluaran ({report?.expenses.length ?? 0})
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          {activeTab === 'income' ? (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">No. Pesanan</th>
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Pelanggan</th>
                  <th className="py-3 px-4">Layanan</th>
                  <th className="py-3 px-4">Metode</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Nominal</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {!report || report.incomes.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      Belum ada pemasukan pada periode ini.
                    </td>
                  </tr>
                ) : (
                  report.incomes.map((inc) => (
                    <tr key={inc.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap">
                        {inc.order_number}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateTime(inc.transaction_date)}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900">
                        {inc.customer_name}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{inc.service_name}</td>
                      <td className="py-3 px-4 text-slate-600">{inc.payment_method}</td>
                      <td className="py-3 px-4">
                        <PaymentStatusBadge status={inc.payment_status} />
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatRupiah(inc.amount)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setDeleteIncomeTarget(inc)}
                          className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                          title="Hapus riwayat pesanan & pemasukan"
                          aria-label={`Hapus ${inc.order_number}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Keterangan</th>
                  <th className="py-3 px-4">Kategori</th>
                  <th className="py-3 px-4">Catatan</th>
                  <th className="py-3 px-4 text-right">Nominal</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {!report || report.expenses.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      Belum ada pengeluaran tercatat pada periode ini.
                    </td>
                  </tr>
                ) : (
                  report.expenses.map((exp) => (
                    <tr key={exp.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateOnly(exp.expense_date)}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900">{exp.title}</td>
                      <td className="py-3 px-4 text-slate-700">{exp.category}</td>
                      <td className="py-3 px-4 text-xs text-slate-500">{exp.notes || '-'}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-rose-700 whitespace-nowrap">
                        {formatRupiah(exp.amount)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteExpense(exp.id)}
                          className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                          title="Hapus pengeluaran"
                          aria-label={`Hapus ${exp.title}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {deleteIncomeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-sm w-full p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Hapus Riwayat Pemasukan?</h2>
            <p className="text-sm text-slate-600">
              Anda yakin ingin menghapus transaksi{' '}
              <span className="font-mono font-semibold text-slate-900">
                {deleteIncomeTarget.order_number}
              </span>{' '}
              milik{' '}
              <span className="font-semibold text-slate-900">
                {deleteIncomeTarget.customer_name}
              </span>
              ? Tindakan ini tidak dapat dibatalkan.
            </p>
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              Riwayat pesanan dan nominal sebesar{' '}
              <span className="font-semibold">{formatRupiah(deleteIncomeTarget.amount)}</span> akan
              ikut terhapus dan langsung memperbarui Total Pendapatan & Laba Bersih.
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteIncomeTarget(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingIncome}
                onClick={handleConfirmDeleteIncome}
                className="px-4 py-2 text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg"
              >
                {deletingIncome ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
