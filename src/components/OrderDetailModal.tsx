import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Droplets,
  Flame,
  MapPin,
  Phone,
  User as UserIcon,
  X,
} from 'lucide-react';
import { apiFetch } from '../services/api';
import type { Order, OrderStatus, StatusHistoryItem } from '../types/laundry';
import { formatDateTime, formatRupiah, formatWeight } from '../utils/format';
import { OrderStatusBadge, PaymentStatusBadge } from './StatusBadge';

interface OrderDetailModalProps {
  orderId: number | null;
  token: string;
  onClose: () => void;
  onStatusUpdated: (updatedOrder: Order, message: string) => void;
  onError: (message: string) => void;
}

const STAGES: OrderStatus[] = ['Cuci', 'Gosok', 'Selesai'];

export function OrderDetailModal({
  orderId,
  token,
  onClose,
  onStatusUpdated,
  onError,
}: OrderDetailModalProps) {
  const [order, setOrder] = useState<Order | null>(null);
  const [history, setHistory] = useState<StatusHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedStatus, setSelectedStatus] = useState<OrderStatus>('Cuci');
  const [statusNote, setStatusNote] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);

  useEffect(() => {
    if (!orderId) return;
    let active = true;
    setLoading(true);
    apiFetch<{ order: Order; history: StatusHistoryItem[] }>(`/api/orders/${orderId}`, token)
      .then((res) => {
        if (!active) return;
        setOrder(res.order);
        setHistory(res.history);
        setSelectedStatus(res.order.status);
        setStatusNote('');
      })
      .catch((err) => {
        if (!active) return;
        onError(err instanceof Error ? err.message : 'Gagal memuat detail pesanan.');
        onClose();
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [orderId, token]);

  if (!orderId) return null;

  const handleUpdateStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setSavingStatus(true);
    try {
      const res = await apiFetch<{ order: Order; message: string }>(
        `/api/orders/${order.id}/status`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: selectedStatus, notes: statusNote }),
        }
      );
      const detail = await apiFetch<{ order: Order; history: StatusHistoryItem[] }>(
        `/api/orders/${order.id}`,
        token
      );
      setOrder(detail.order);
      setHistory(detail.history);
      setStatusNote('');
      onStatusUpdated(res.order, res.message);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal memperbarui status pesanan.');
    } finally {
      setSavingStatus(false);
    }
  };

  const activeStageIndex = order ? STAGES.indexOf(order.status) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-detail-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <div>
            <h2 id="order-detail-title" className="text-lg font-bold text-slate-900">
              {order ? `Detail Pesanan ${order.order_number}` : 'Memuat Detail Pesanan...'}
            </h2>
            {order && (
              <p className="text-xs text-slate-500 mt-0.5">
                Masuk {formatDateTime(order.entry_date)} · Estimasi selesai{' '}
                {formatDateTime(order.estimated_finish_date)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 rounded-lg transition-colors"
            aria-label="Tutup modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {loading || !order ? (
            <div className="space-y-4">
              <div className="h-20 bg-slate-100 rounded-lg animate-pulse" />
              <div className="h-32 bg-slate-100 rounded-lg animate-pulse" />
              <div className="h-28 bg-slate-100 rounded-lg animate-pulse" />
            </div>
          ) : (
            <>
              {/* Visual 3-stage Progress Bar */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-slate-600">
                    Progres Pengerjaan Cucian
                  </span>
                  <OrderStatusBadge status={order.status} />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {STAGES.map((stage, idx) => {
                    const reached = idx <= activeStageIndex;
                    const Icon = stage === 'Cuci' ? Droplets : stage === 'Gosok' ? Flame : CheckCircle2;
                    return (
                      <div
                        key={stage}
                        className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs font-medium ${
                          reached
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-slate-500 border-slate-200'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>
                          {idx + 1}. {stage}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Customer & Order Info */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
                  <h3 className="text-xs font-semibold text-slate-500">Informasi Pelanggan</h3>
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <UserIcon className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>{order.customer_name}</span>
                    <span className="text-xs font-mono text-slate-500 font-normal">
                      ({order.customer_code})
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-slate-600">
                    <Phone className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="tabular-nums">{order.customer_phone}</span>
                  </div>
                  <div className="flex items-start gap-2 text-sm text-slate-600">
                    <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    <span>{order.customer_address || '-'}</span>
                  </div>
                </div>

                <div className="border border-slate-200 rounded-xl p-4 space-y-2">
                  <h3 className="text-xs font-semibold text-slate-500">Rincian Layanan & Biaya</h3>
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-600">Jenis Layanan</span>
                    <span className="font-medium text-slate-900">{order.service_name}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-600">Berat Cucian</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {formatWeight(order.weight_kg)}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-600">Harga per Kg</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {formatRupiah(order.price_per_kg)}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-slate-200 flex justify-between items-center">
                    <span className="text-sm font-semibold text-slate-900">Total Pembayaran</span>
                    <span className="text-base font-bold font-mono tabular-nums text-blue-700">
                      {formatRupiah(order.total_amount)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center pt-1">
                    <span className="text-xs text-slate-500">
                      Metode: {order.payment_method}
                    </span>
                    <PaymentStatusBadge status={order.payment_status} />
                  </div>
                </div>
              </div>

              {order.notes && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                  <p className="text-xs font-semibold text-slate-500 mb-1">Catatan Tambahan</p>
                  <p className="text-sm text-slate-800">{order.notes}</p>
                </div>
              )}

              {/* Update Status Form */}
              <form
                onSubmit={handleUpdateStatus}
                className="border border-blue-200 bg-blue-50/40 rounded-xl p-4 space-y-3"
              >
                <h3 className="text-sm font-semibold text-slate-900">
                  Perbarui Status Pengerjaan
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {STAGES.map((stage) => (
                    <button
                      key={stage}
                      type="button"
                      onClick={() => setSelectedStatus(stage)}
                      className={`py-2 px-3 rounded-lg text-sm font-medium border transition-colors ${
                        selectedStatus === stage
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {stage}
                    </button>
                  ))}
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={statusNote}
                    onChange={(e) => setStatusNote(e.target.value)}
                    placeholder="Catatan progres pengerjaan (opsional)..."
                    className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={savingStatus}
                    className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {savingStatus ? 'Menyimpan...' : 'Simpan Status'}
                  </button>
                </div>
              </form>

              {/* Status History Timeline */}
              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Riwayat Perubahan Status
                </h3>
                <div className="space-y-3">
                  {history.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start gap-3 pb-3 border-b border-slate-100 last:border-b-0 last:pb-0"
                    >
                      <div className="mt-0.5 p-1.5 rounded-lg bg-blue-50 text-blue-600 border border-blue-100">
                        <Clock className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-medium text-slate-900">
                            {item.previous_status
                              ? `${item.previous_status} → ${item.new_status}`
                              : `Masuk tahap ${item.new_status}`}
                          </span>
                          <span className="text-xs font-mono tabular-nums text-slate-500">
                            {formatDateTime(item.changed_at)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">{item.notes}</p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Oleh: {item.changed_by_name}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
