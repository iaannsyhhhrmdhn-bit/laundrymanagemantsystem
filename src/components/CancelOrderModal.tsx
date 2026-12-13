import { useState } from 'react';
import { Ban, CheckCircle2, ShieldAlert, X, XCircle } from 'lucide-react';
import { apiFetch } from '../services/api';
import type { Order, User } from '../types/laundry';
import { formatDateTime, formatQuantity, formatRupiah } from '../utils/format';

interface CancelOrderModalProps {
  order: Order | null;
  user: User;
  token: string;
  onClose: () => void;
  onCompleted: (updatedOrder: Order, message: string) => void;
  onError: (message: string) => void;
}

export function CancelOrderModal({
  order,
  user,
  token,
  onClose,
  onCompleted,
  onError,
}: CancelOrderModalProps) {
  const [reason, setReason] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!order) return null;

  const isKepalaToko = user.role === 'kepala_toko';
  const isReviewMode = isKepalaToko && order.cancel_request_status === 'Pending';

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) {
      onError('Alasan pembatalan wajib diisi minimal 3 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ order: Order; message: string }>(
        `/api/orders/${order.id}/cancel-request`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ reason: cleanReason }),
        }
      );
      onCompleted(res.order, res.message);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal memproses pembatalan pesanan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewDecision = async (decision: 'approve' | 'reject') => {
    setSubmitting(true);
    try {
      const res = await apiFetch<{ order: Order; message: string }>(
        `/api/orders/${order.id}/cancel-review`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ decision, note: reviewNote.trim() }),
        }
      );
      onCompleted(res.order, res.message);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal memproses persetujuan pembatalan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-order-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-md w-full overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div
              className={`p-2 rounded-lg ${
                isReviewMode ? 'bg-amber-100 text-amber-700' : 'bg-rose-100 text-rose-700'
              }`}
            >
              {isReviewMode ? (
                <ShieldAlert className="w-4 h-4" />
              ) : (
                <Ban className="w-4 h-4" />
              )}
            </div>
            <div>
              <h2 id="cancel-order-title" className="text-base font-bold text-slate-900">
                {isReviewMode
                  ? 'Tinjau Pengajuan Pembatalan'
                  : isKepalaToko
                    ? 'Batalkan Pesanan'
                    : 'Ajukan Pembatalan Pesanan'}
              </h2>
              <p className="text-xs font-mono text-slate-500">{order.order_number}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 rounded-lg"
            aria-label="Tutup modal pembatalan"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Pelanggan</span>
              <span className="font-semibold text-slate-900">{order.customer_name}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Layanan</span>
              <span className="text-slate-800">
                {order.service_name} ({formatQuantity(order.weight_kg, order.service_unit_type)})
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Total Tagihan</span>
              <span className="font-mono font-semibold text-slate-900">
                {formatRupiah(order.total_amount)}
              </span>
            </div>
          </div>

          {isReviewMode ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs text-amber-800">
                  <span className="font-semibold">
                    Diajukan oleh: {order.cancel_requested_by_name || 'Pegawai'}
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatDateTime(order.cancel_requested_at)}
                  </span>
                </div>
                <p className="text-sm text-amber-950 font-medium">
                  &ldquo;{order.cancel_reason}&rdquo;
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catatan Keputusan Owner (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Contoh: Disetujui karena pelanggan membatalkan sebelum dicuci / Ditolak karena sudah diproses"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleReviewDecision('reject')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg"
                >
                  <XCircle className="w-4 h-4 text-slate-500" />
                  <span>Tolak Batal</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleReviewDecision('approve')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{submitting ? 'Memproses...' : 'Setujui Batal'}</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmitRequest} className="space-y-4">
              {!isKepalaToko && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  Pengajuan pembatalan dari lapangan akan dikirim dengan alasan dan menunggu
                  persetujuan Kepala Toko (Owner) sebelum status berubah menjadi Dibatalkan.
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Alasan Pembatalan <span className="text-rose-600">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Tuliskan alasan pembatalan dari pelanggan atau kendala lapangan..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg"
                >
                  {submitting
                    ? 'Mengirim...'
                    : isKepalaToko
                      ? 'Ya, Batalkan Pesanan'
                      : 'Kirim Pengajuan Batal'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
