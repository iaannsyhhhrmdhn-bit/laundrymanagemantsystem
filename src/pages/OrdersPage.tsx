import { useEffect, useState } from 'react';
import {
  Ban,
  Bell,
  Calendar,
  Edit2,
  Eye,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { CancelOrderModal } from '../components/CancelOrderModal';
import { NotifyCustomerModal } from '../components/NotifyCustomerModal';
import { OrderEditModal } from '../components/OrderEditModal';
import {
  CancelRequestBadge,
  CustomerNotifiedBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
} from '../components/StatusBadge';
import { apiFetch } from '../services/api';
import type { Order, OrderStatus, PageId, ServiceItem, User } from '../types/laundry';
import { formatDateTime, formatQuantity, formatRupiah } from '../utils/format';

interface OrdersPageProps {
  token: string;
  user: User;
  refreshTick: number;
  onSelectOrder: (orderId: number) => void;
  onNavigate: (page: PageId) => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export function OrdersPage({
  token,
  user,
  refreshTick,
  onSelectOrder,
  onNavigate,
  onSuccess,
  onError,
}: OrdersPageProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | OrderStatus>('Semua');
  const [onlyPendingCancel, setOnlyPendingCancel] = useState(false);
  const [pendingCancelTotal, setPendingCancelTotal] = useState(0);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Order | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [notifyTarget, setNotifyTarget] = useState<Order | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  const isKepalaToko = user.role === 'kepala_toko';

  const loadOrders = () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (search.trim()) params.set('q', search.trim());
    if (statusFilter !== 'Semua') params.set('status', statusFilter);
    if (onlyPendingCancel) params.set('cancelStatus', 'Pending');
    if (dateFrom) params.set('dateFrom', dateFrom);
    if (dateTo) params.set('dateTo', dateTo);

    apiFetch<{ orders: Order[] }>(`/api/orders?${params.toString()}`, token)
      .then((res) => setOrders(res.orders))
      .catch((err) => onError(err instanceof Error ? err.message : 'Gagal memuat daftar pesanan.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    apiFetch<{ services: ServiceItem[] }>('/api/services', token)
      .then((res) => setServices(res.services))
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    apiFetch<{ orders: Order[] }>('/api/orders?cancelStatus=Pending', token)
      .then((res) => setPendingCancelTotal(res.orders.length))
      .catch(() => {});
  }, [token, refreshTick]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadOrders();
    }, 200);
    return () => clearTimeout(timer);
  }, [search, statusFilter, onlyPendingCancel, dateFrom, dateTo, refreshTick, token]);

  const handleQuickStatusChange = async (order: Order, nextStatus: OrderStatus) => {
    if (order.status === nextStatus || order.status === 'Dibatalkan') return;
    setUpdatingId(order.id);
    try {
      const res = await apiFetch<{ order: Order; message: string }>(
        `/api/orders/${order.id}/status`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      setOrders((prev) => prev.map((o) => (o.id === order.id ? res.order : o)));
      onSuccess(res.message);
      if (nextStatus === 'Selesai') {
        setNotifyTarget(res.order);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal memperbarui status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/orders/${deleteTarget.id}`,
        token,
        { method: 'DELETE' }
      );
      setOrders((prev) => prev.filter((o) => o.id !== deleteTarget.id));
      setDeleteTarget(null);
      onSuccess(res.message);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menghapus pesanan.');
    } finally {
      setDeleting(false);
    }
  };

  const resetFilters = () => {
    setSearch('');
    setStatusFilter('Semua');
    setOnlyPendingCancel(false);
    setDateFrom('');
    setDateTo('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Cari &amp; Kelola Pesanan
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {isKepalaToko
              ? 'Cari transaksi, kelola layanan kiloan/satuan, tinjau pengajuan pembatalan, dan perbarui progres cucian.'
              : 'Perbarui progres pengerjaan, ajukan pembatalan ke Owner jika ada kendala, dan beritahu pelanggan saat selesai.'}
          </p>
        </div>
        {isKepalaToko && (
          <button
            type="button"
            onClick={() => onNavigate('create-order')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Catat Pesanan Baru</span>
          </button>
        )}
      </div>

      {/* Pending Cancel Alert Banner for Owner */}
      {isKepalaToko && pendingCancelTotal > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-amber-100 text-amber-800 shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-amber-950">
                Ada {pendingCancelTotal} Pengajuan Pembatalan Menunggu Persetujuan Anda
              </p>
              <p className="text-xs text-amber-800 mt-0.5">
                Pegawai lapangan mengajukan pembatalan beserta alasannya. Klik tombol Tinjau untuk
                menyetujui atau menolak.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOnlyPendingCancel((v) => !v)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              onlyPendingCancel
                ? 'bg-amber-700 text-white border-amber-700'
                : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
            }`}
          >
            {onlyPendingCancel ? 'Tampilkan Semua Pesanan' : 'Filter Pengajuan Batal'}
          </button>
        </div>
      )}

      {/* Filters Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor pesanan (LND-...) atau nama pelanggan..."
              className="w-full pl-9 pr-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap p-1 bg-slate-100 rounded-lg">
              {(['Semua', 'Cuci', 'Gosok', 'Selesai', 'Dibatalkan'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setStatusFilter(tab);
                    if (tab === 'Dibatalkan') setOnlyPendingCancel(false);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    statusFilter === tab
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <Calendar className="w-4 h-4 text-slate-400" />
            <span>Rentang Tanggal Masuk:</span>
          </div>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Tanggal mulai"
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <span className="text-xs text-slate-400">s/d</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Tanggal selesai"
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          {(search || statusFilter !== 'Semua' || onlyPendingCancel || dateFrom || dateTo) && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Filter</span>
            </button>
          )}
          <span className="ml-auto text-xs font-medium text-slate-500 tabular-nums">
            Menampilkan {orders.length} pesanan
          </span>
        </div>
      </div>

      {/* Orders Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Nomor Pesanan</th>
                <th className="py-3 px-4">Pelanggan</th>
                <th className="py-3 px-4">Tanggal Masuk</th>
                <th className="py-3 px-4">Jenis Layanan</th>
                <th className="py-3 px-4 text-right">Berat / Satuan</th>
                <th className="py-3 px-4 text-right">Total Pembayaran</th>
                <th className="py-3 px-4">Status Pengerjaan</th>
                <th className="py-3 px-4">Ubah Cepat</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={9} className="py-3.5 px-4">
                      <div className="h-5 bg-slate-100 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-500">
                    Tidak ada pesanan yang cocok dengan pencarian atau filter saat ini.
                  </td>
                </tr>
              ) : (
                orders.map((order) => {
                  const isCancelled = order.status === 'Dibatalkan';
                  const isPendingCancel = order.cancel_request_status === 'Pending';
                  return (
                    <tr
                      key={order.id}
                      className={`transition-colors ${
                        isPendingCancel
                          ? 'bg-amber-50/40 hover:bg-amber-50/70'
                          : isCancelled
                            ? 'bg-slate-50/60 text-slate-500'
                            : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap">
                        {order.order_number}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900 whitespace-nowrap">
                          {order.customer_name}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums">{order.customer_phone}</p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateTime(order.entry_date)}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {order.service_name}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {formatQuantity(order.weight_kg, order.service_unit_type)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <p
                          className={`font-mono tabular-nums font-medium ${
                            isCancelled ? 'line-through text-slate-400' : 'text-slate-900'
                          }`}
                        >
                          {formatRupiah(order.total_amount)}
                        </p>
                        <div className="mt-0.5 flex justify-end">
                          <PaymentStatusBadge status={order.payment_status} />
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-col items-start gap-1">
                          <OrderStatusBadge status={order.status} />
                          <CancelRequestBadge status={order.cancel_request_status} />
                          {order.status === 'Selesai' && (
                            <CustomerNotifiedBadge notified={order.customer_notified} />
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {isCancelled ? (
                          <span className="text-xs text-slate-400 italic">Dibatalkan</span>
                        ) : (
                          <select
                            value={order.status}
                            disabled={updatingId === order.id}
                            onChange={(e) =>
                              handleQuickStatusChange(order, e.target.value as OrderStatus)
                            }
                            aria-label={`Ubah status ${order.order_number}`}
                            className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-50"
                          >
                            <option value="Cuci">Cuci</option>
                            <option value="Gosok">Gosok</option>
                            <option value="Selesai">Selesai</option>
                          </select>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onSelectOrder(order.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Detail</span>
                          </button>

                          {order.status === 'Selesai' && (
                            <button
                              type="button"
                              onClick={() => setNotifyTarget(order)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors"
                              title="Beritahu kontak pelanggan"
                            >
                              <Bell className="w-3.5 h-3.5" />
                              <span>Info Cust</span>
                            </button>
                          )}

                          {!isCancelled && isKepalaToko && isPendingCancel && (
                            <button
                              type="button"
                              onClick={() => setCancelTarget(order)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg transition-colors"
                            >
                              <ShieldAlert className="w-3.5 h-3.5" />
                              <span>Tinjau Batal</span>
                            </button>
                          )}

                          {!isCancelled && !isPendingCancel && (
                            <button
                              type="button"
                              onClick={() => setCancelTarget(order)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg transition-colors"
                              title={isKepalaToko ? 'Batalkan pesanan' : 'Ajukan pembatalan ke Owner'}
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>{isKepalaToko ? 'Batal' : 'Ajukan Batal'}</span>
                            </button>
                          )}

                          {isKepalaToko && !isCancelled && (
                            <button
                              type="button"
                              onClick={() => setEditingOrder(order)}
                              className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-slate-100 rounded-lg transition-colors"
                              title="Edit informasi pesanan"
                              aria-label={`Edit pesanan ${order.order_number}`}
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}

                          {isKepalaToko && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(order)}
                              className="p-1.5 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                              title="Hapus pesanan"
                              aria-label={`Hapus pesanan ${order.order_number}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {editingOrder && (
        <OrderEditModal
          order={editingOrder}
          services={services}
          token={token}
          onClose={() => setEditingOrder(null)}
          onSaved={(updated, msg) => {
            setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
            setEditingOrder(null);
            onSuccess(msg);
          }}
          onError={onError}
        />
      )}

      {cancelTarget && (
        <CancelOrderModal
          order={cancelTarget}
          user={user}
          token={token}
          onClose={() => setCancelTarget(null)}
          onCompleted={(updated, msg) => {
            setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
            setCancelTarget(null);
            onSuccess(msg);
          }}
          onError={onError}
        />
      )}

      {notifyTarget && (
        <NotifyCustomerModal
          order={notifyTarget}
          token={token}
          onClose={() => setNotifyTarget(null)}
          onUpdated={(updated, msg) => {
            setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
            setNotifyTarget(null);
            onSuccess(msg);
          }}
          onError={onError}
        />
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-sm w-full p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Hapus Pesanan?</h2>
            <p className="text-sm text-slate-600">
              Anda yakin ingin menghapus pesanan{' '}
              <span className="font-mono font-semibold text-slate-900">
                {deleteTarget.order_number}
              </span>{' '}
              milik <span className="font-semibold text-slate-900">{deleteTarget.customer_name}</span>
              ? Tindakan ini tidak dapat dibatalkan.
            </p>
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              Riwayat status dan nominal pembayaran sebesar{' '}
              <span className="font-semibold">{formatRupiah(deleteTarget.total_amount)}</span> akan
              ikut terhapus dan memperbarui Laporan Keuangan secara otomatis.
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
