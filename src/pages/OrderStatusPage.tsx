import { useEffect, useState } from 'react';
import {
  Ban,
  Bell,
  CheckCircle2,
  Clock,
  Droplets,
  Flame,
  MapPin,
  Phone,
  Search,
  ShieldAlert,
  User as UserIcon,
} from 'lucide-react';
import { CancelOrderModal } from '../components/CancelOrderModal';
import { NotifyCustomerModal } from '../components/NotifyCustomerModal';
import {
  CancelRequestBadge,
  CustomerNotifiedBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
} from '../components/StatusBadge';
import { apiFetch } from '../services/api';
import type { Order, OrderStatus, StatusHistoryItem, User } from '../types/laundry';
import { formatDateTime, formatQuantity, formatRupiah } from '../utils/format';

interface OrderStatusPageProps {
  token: string;
  user: User;
  refreshTick: number;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

const STAGES: Array<'Cuci' | 'Gosok' | 'Selesai'> = ['Cuci', 'Gosok', 'Selesai'];

export function OrderStatusPage({
  token,
  user,
  refreshTick,
  onSuccess,
  onError,
}: OrderStatusPageProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [stageFilter, setStageFilter] = useState<'Semua' | OrderStatus>('Semua');
  const [search, setSearch] = useState('');

  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [history, setHistory] = useState<StatusHistoryItem[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [noteInput, setNoteInput] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [notifyTarget, setNotifyTarget] = useState<Order | null>(null);

  const isKepalaToko = user.role === 'kepala_toko';

  const fetchOrders = () => {
    setLoading(true);
    apiFetch<{ orders: Order[] }>('/api/orders', token)
      .then((res) => {
        setOrders(res.orders);
        if (!selectedOrderId && res.orders.length > 0) {
          setSelectedOrderId(res.orders[0].id);
        }
      })
      .catch((err) => onError(err instanceof Error ? err.message : 'Gagal memuat status pesanan.'))
      .finally(() => setLoading(false));
  };

  const refreshDetail = async (id: number) => {
    const refreshed = await apiFetch<{ order: Order; history: StatusHistoryItem[] }>(
      `/api/orders/${id}`,
      token
    );
    setDetailOrder(refreshed.order);
    setHistory(refreshed.history);
    setOrders((prev) => prev.map((o) => (o.id === refreshed.order.id ? refreshed.order : o)));
  };

  useEffect(() => {
    fetchOrders();
  }, [token, refreshTick]);

  useEffect(() => {
    if (!selectedOrderId) {
      setDetailOrder(null);
      setHistory([]);
      return;
    }
    let active = true;
    setLoadingDetail(true);
    apiFetch<{ order: Order; history: StatusHistoryItem[] }>(
      `/api/orders/${selectedOrderId}`,
      token
    )
      .then((res) => {
        if (!active) return;
        setDetailOrder(res.order);
        setHistory(res.history);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingDetail(false);
      });

    return () => {
      active = false;
    };
  }, [selectedOrderId, token, refreshTick]);

  const handleSetStage = async (targetStage: 'Cuci' | 'Gosok' | 'Selesai') => {
    if (!detailOrder || detailOrder.status === 'Dibatalkan') return;
    setUpdatingStatus(true);
    try {
      const res = await apiFetch<{ order: Order; message: string }>(
        `/api/orders/${detailOrder.id}/status`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: targetStage, notes: noteInput }),
        }
      );
      await refreshDetail(detailOrder.id);
      setNoteInput('');
      onSuccess(res.message);
      if (targetStage === 'Selesai') {
        setNotifyTarget(res.order);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal memperbarui status pengerjaan.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const filteredOrders = orders.filter((o) => {
    const matchStage = stageFilter === 'Semua' || o.status === stageFilter;
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      o.order_number.toLowerCase().includes(q) ||
      o.customer_name.toLowerCase().includes(q);
    return matchStage && matchSearch;
  });

  const countByStage = {
    Cuci: orders.filter((o) => o.status === 'Cuci').length,
    Gosok: orders.filter((o) => o.status === 'Gosok').length,
    Selesai: orders.filter((o) => o.status === 'Selesai').length,
  };

  const pendingCancelCount = orders.filter(
    (o) => o.cancel_request_status === 'Pending' && o.status !== 'Dibatalkan'
  ).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Pemantauan Status Pengerjaan Cucian
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Pantau tahap pencucian, penyetrikaan, pemberitahuan pelanggan saat selesai, serta
          pengajuan pembatalan.
        </p>
      </div>

      {isKepalaToko && pendingCancelCount > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-3.5 flex items-center gap-3 text-xs text-amber-900">
          <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            Terdapat <span className="font-bold">{pendingCancelCount}</span> pesanan dengan pengajuan
            pembatalan yang menunggu persetujuan Anda (ditandai warna kuning di daftar kiri).
          </span>
        </div>
      )}

      {/* Stage Overview Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => setStageFilter(stageFilter === 'Cuci' ? 'Semua' : 'Cuci')}
          className={`p-4 rounded-xl border text-left transition-colors flex items-center justify-between ${
            stageFilter === 'Cuci'
              ? 'bg-blue-50 border-blue-400'
              : 'bg-white border-slate-200 hover:border-blue-300'
          }`}
        >
          <div>
            <p className="text-xs font-semibold text-blue-700">Tahap 1 · Proses Cuci</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {countByStage.Cuci}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-blue-100 text-blue-700">
            <Droplets className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStageFilter(stageFilter === 'Gosok' ? 'Semua' : 'Gosok')}
          className={`p-4 rounded-xl border text-left transition-colors flex items-center justify-between ${
            stageFilter === 'Gosok'
              ? 'bg-amber-50 border-amber-400'
              : 'bg-white border-slate-200 hover:border-amber-300'
          }`}
        >
          <div>
            <p className="text-xs font-semibold text-amber-700">Tahap 2 · Proses Gosok</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {countByStage.Gosok}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-amber-100 text-amber-700">
            <Flame className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStageFilter(stageFilter === 'Selesai' ? 'Semua' : 'Selesai')}
          className={`p-4 rounded-xl border text-left transition-colors flex items-center justify-between ${
            stageFilter === 'Selesai'
              ? 'bg-emerald-50 border-emerald-400'
              : 'bg-white border-slate-200 hover:border-emerald-300'
          }`}
        >
          <div>
            <p className="text-xs font-semibold text-emerald-700">Tahap 3 · Selesai</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {countByStage.Selesai}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </button>
      </div>

      {/* Master-Detail Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left List */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[720px]">
          <div className="p-4 border-b border-slate-200 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nomor pesanan atau pelanggan..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['Semua', 'Cuci', 'Gosok', 'Selesai', 'Dibatalkan'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStageFilter(tab)}
                  className={`flex-1 px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    stageFilter === tab
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100 overflow-y-auto flex-1">
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="p-4">
                  <div className="h-14 bg-slate-100 rounded-lg animate-pulse" />
                </div>
              ))
            ) : filteredOrders.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Tidak ada pesanan pada tahap ini.
              </div>
            ) : (
              filteredOrders.map((order) => {
                const isSelected = order.id === selectedOrderId;
                const stageIdx =
                  order.status === 'Dibatalkan'
                    ? -1
                    : STAGES.indexOf(order.status as 'Cuci' | 'Gosok' | 'Selesai');
                const isPendingCancel = order.cancel_request_status === 'Pending';

                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => setSelectedOrderId(order.id)}
                    className={`w-full text-left p-4 transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70'
                        : isPendingCancel
                          ? 'bg-amber-50/40 hover:bg-amber-50/70'
                          : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-blue-700">
                        {order.order_number}
                      </span>
                      <OrderStatusBadge status={order.status} />
                    </div>
                    <p className="text-sm font-semibold text-slate-900 mt-1">
                      {order.customer_name}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {order.service_name} · {formatQuantity(order.weight_kg, order.service_unit_type)}
                    </p>
                    {(isPendingCancel || order.status === 'Selesai') && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        <CancelRequestBadge status={order.cancel_request_status} />
                        {order.status === 'Selesai' && (
                          <CustomerNotifiedBadge notified={order.customer_notified} />
                        )}
                      </div>
                    )}
                    {order.status !== 'Dibatalkan' && (
                      <div className="grid grid-cols-3 gap-1.5 mt-3">
                        {STAGES.map((st, idx) => (
                          <div key={st} className="space-y-1">
                            <div
                              className={`h-1.5 rounded-full ${
                                idx <= stageIdx ? 'bg-blue-600' : 'bg-slate-200'
                              }`}
                            />
                            <p
                              className={`text-[11px] font-medium ${
                                idx <= stageIdx ? 'text-blue-700' : 'text-slate-400'
                              }`}
                            >
                              {st}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Detail & Progress Monitor */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 min-h-[480px]">
          {loadingDetail ? (
            <div className="space-y-4">
              <div className="h-10 bg-slate-100 rounded-lg animate-pulse" />
              <div className="h-28 bg-slate-100 rounded-lg animate-pulse" />
              <div className="h-44 bg-slate-100 rounded-lg animate-pulse" />
            </div>
          ) : !detailOrder ? (
            <div className="h-full flex flex-col items-center justify-center py-20 text-center text-slate-500">
              <Clock className="w-10 h-10 text-slate-300 mb-3" />
              <p className="text-sm font-medium text-slate-700">
                Pilih salah satu pesanan di sebelah kiri
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Detail cucian, timeline progres, opsi batal, dan pemberitahuan pelanggan tampil di
                sini.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Top Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <span className="font-mono text-xs font-semibold text-blue-700">
                    {detailOrder.order_number}
                  </span>
                  <h2 className="font-display text-xl font-bold text-slate-900 mt-0.5">
                    {detailOrder.customer_name}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Masuk {formatDateTime(detailOrder.entry_date)} · Estimasi selesai{' '}
                    {formatDateTime(detailOrder.estimated_finish_date)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <OrderStatusBadge status={detailOrder.status} />
                  {detailOrder.status !== 'Dibatalkan' &&
                    detailOrder.cancel_request_status !== 'Pending' && (
                      <button
                        type="button"
                        onClick={() => setCancelTarget(detailOrder)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>{isKepalaToko ? 'Batalkan Pesanan' : 'Ajukan Batal'}</span>
                      </button>
                    )}
                </div>
              </div>

              {/* Pending Cancel Review or Cancelled Notice */}
              {detailOrder.status === 'Dibatalkan' && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 space-y-1.5 text-sm">
                  <p className="font-bold text-rose-900 flex items-center gap-2">
                    <Ban className="w-4 h-4" />
                    <span>Pesanan Telah Dibatalkan</span>
                  </p>
                  {detailOrder.cancel_reason && (
                    <p className="text-xs text-rose-800">
                      <span className="font-semibold">Alasan:</span> {detailOrder.cancel_reason}
                    </p>
                  )}
                  <p className="text-xs text-rose-700">
                    Disetujui/diproses oleh: {detailOrder.cancel_reviewed_by_name || 'Kepala Toko'}
                    {detailOrder.cancel_review_note
                      ? ` (${detailOrder.cancel_review_note})`
                      : ''}
                  </p>
                </div>
              )}

              {detailOrder.status !== 'Dibatalkan' &&
                detailOrder.cancel_request_status === 'Pending' && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4" />
                        <span>Menunggu Persetujuan Pembatalan dari Owner</span>
                      </p>
                      <p className="text-xs text-amber-800">
                        Diajukan oleh{' '}
                        <span className="font-semibold">
                          {detailOrder.cancel_requested_by_name || 'Pegawai'}
                        </span>
                        : &ldquo;{detailOrder.cancel_reason}&rdquo;
                      </p>
                    </div>
                    {isKepalaToko && (
                      <button
                        type="button"
                        onClick={() => setCancelTarget(detailOrder)}
                        className="px-3.5 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg whitespace-nowrap shrink-0"
                      >
                        Setujui / Tolak Batal
                      </button>
                    )}
                  </div>
                )}

              {/* Interactive Timeline Progress */}
              {detailOrder.status !== 'Dibatalkan' && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                  <p className="text-xs font-semibold text-slate-600">
                    Pilih Tahap Pengerjaan Terbaru
                  </p>
                  <div className="grid grid-cols-3 gap-2.5">
                    {STAGES.map((stage, idx) => {
                      const currentIdx = STAGES.indexOf(
                        detailOrder.status as 'Cuci' | 'Gosok' | 'Selesai'
                      );
                      const isCompletedOrCurrent = idx <= currentIdx;
                      const isCurrent = detailOrder.status === stage;
                      const Icon =
                        stage === 'Cuci' ? Droplets : stage === 'Gosok' ? Flame : CheckCircle2;

                      return (
                        <button
                          key={stage}
                          type="button"
                          disabled={updatingStatus}
                          onClick={() => handleSetStage(stage)}
                          className={`p-3 rounded-xl border text-left transition-colors ${
                            isCurrent
                              ? 'bg-blue-600 text-white border-blue-600'
                              : isCompletedOrCurrent
                                ? 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <Icon className="w-4 h-4" />
                            <span className="text-[11px] font-mono">0{idx + 1}</span>
                          </div>
                          <p className="text-sm font-semibold mt-2">{stage}</p>
                          <p
                            className={`text-[11px] mt-0.5 ${
                              isCurrent ? 'text-blue-100' : 'text-slate-500'
                            }`}
                          >
                            {isCurrent ? 'Status saat ini' : 'Klik untuk ubah'}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="Tambahkan catatan opsional sebelum menekan tahap di atas..."
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}

              {/* Selesai Customer Contact Notification Box */}
              {detailOrder.status === 'Selesai' && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-emerald-950">
                        Pemberitahuan ke Kontak Pelanggan
                      </span>
                      <CustomerNotifiedBadge notified={detailOrder.customer_notified} />
                    </div>
                    <p className="text-xs text-emerald-800">
                      {detailOrder.customer_notified === 1
                        ? `Pelanggan telah diberitahu${
                            detailOrder.customer_notified_at
                              ? ` pada ${formatDateTime(detailOrder.customer_notified_at)}`
                              : ''
                          }.`
                        : detailOrder.customer_notified === 2
                          ? 'Pemberitahuan ke pelanggan ditandai tidak perlu / dilewati.'
                          : 'Belum ada pemberitahuan ke kontak pelanggan. Kirim info atau tandai jika tidak perlu.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setNotifyTarget(detailOrder)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>Kirim / Atur Info Cust</span>
                  </button>
                </div>
              )}

              {/* Detail Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div className="border border-slate-200 rounded-xl p-4 space-y-2">
                  <p className="text-xs font-semibold text-slate-500">Kontak Pelanggan</p>
                  <div className="flex items-center gap-2 text-slate-800">
                    <UserIcon className="w-4 h-4 text-blue-600" />
                    <span className="font-medium">{detailOrder.customer_name}</span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-600">
                    <Phone className="w-4 h-4 text-slate-400" />
                    <span className="tabular-nums">{detailOrder.customer_phone}</span>
                  </div>
                  <div className="flex items-start gap-2 text-slate-600">
                    <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    <span>{detailOrder.customer_address || '-'}</span>
                  </div>
                </div>

                <div className="border border-slate-200 rounded-xl p-4 space-y-2">
                  <p className="text-xs font-semibold text-slate-500">Detail Cucian</p>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">Layanan</span>
                    <span className="font-medium text-slate-900 text-right">
                      {detailOrder.service_name}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Jumlah / Berat</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {formatQuantity(detailOrder.weight_kg, detailOrder.service_unit_type)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Total</span>
                    <span className="font-mono tabular-nums font-semibold text-blue-700">
                      {formatRupiah(detailOrder.total_amount)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center pt-1">
                    <span className="text-xs text-slate-500">{detailOrder.payment_method}</span>
                    <PaymentStatusBadge status={detailOrder.payment_status} />
                  </div>
                </div>
              </div>

              {detailOrder.notes && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-sm text-slate-700">
                  <span className="font-semibold text-slate-900">Catatan: </span>
                  {detailOrder.notes}
                </div>
              )}

              {/* Chronological Status Timeline */}
              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Log Riwayat Pengerjaan
                </h3>
                <div className="space-y-3">
                  {history.map((h) => (
                    <div
                      key={h.id}
                      className="flex items-start gap-3 pb-3 border-b border-slate-100 last:border-b-0"
                    >
                      <div className="mt-0.5 p-1.5 rounded-lg bg-blue-50 text-blue-600 border border-blue-100">
                        <Clock className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-medium text-slate-900">
                            {h.previous_status
                              ? `${h.previous_status} → ${h.new_status}`
                              : `Masuk tahap ${h.new_status}`}
                          </span>
                          <span className="text-xs font-mono tabular-nums text-slate-500">
                            {formatDateTime(h.changed_at)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">{h.notes}</p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Petugas: {h.changed_by_name}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {cancelTarget && (
        <CancelOrderModal
          order={cancelTarget}
          user={user}
          token={token}
          onClose={() => setCancelTarget(null)}
          onCompleted={async (updated, msg) => {
            await refreshDetail(updated.id);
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
          onUpdated={async (updated, msg) => {
            await refreshDetail(updated.id);
            setNotifyTarget(null);
            onSuccess(msg);
          }}
          onError={onError}
        />
      )}
    </div>
  );
}
