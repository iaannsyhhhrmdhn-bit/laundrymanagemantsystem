import { useEffect, useState } from 'react';
import { Bell, BellOff, Check, Copy, ExternalLink, MessageCircle, X } from 'lucide-react';
import { apiFetch } from '../services/api';
import type { Order } from '../types/laundry';
import { formatQuantity, formatRupiah, formatWhatsAppPhone } from '../utils/format';

interface NotifyCustomerModalProps {
  order: Order | null;
  token: string;
  onClose: () => void;
  onUpdated: (updatedOrder: Order, message: string) => void;
  onError: (message: string) => void;
}

export function NotifyCustomerModal({
  order,
  token,
  onClose,
  onUpdated,
  onError,
}: NotifyCustomerModalProps) {
  const [messageText, setMessageText] = useState('');
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!order) return;
    const payText =
      order.payment_status === 'Lunas'
        ? 'Status pembayaran: Lunas.'
        : `Total tagihan: ${formatRupiah(order.total_amount)} (Belum Lunas).`;
    setMessageText(
      `Halo Kak ${order.customer_name}, laundry Anda dengan nomor pesanan ${order.order_number} (${order.service_name} - ${formatQuantity(order.weight_kg, order.service_unit_type)}) sudah SELESAI dan siap diambil. ${payText} Terima kasih!`
    );
    setCopied(false);
  }, [order]);

  if (!order) return null;

  const waPhone = formatWhatsAppPhone(order.customer_phone);
  const waHref = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(messageText)}`
    : null;

  const saveNotifyStatus = async (notified: 1 | 2, note?: string) => {
    setSaving(true);
    try {
      const res = await apiFetch<{ order: Order; message: string }>(
        `/api/orders/${order.id}/notify`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({ notified, note }),
        }
      );
      onUpdated(res.order, res.message);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal memperbarui status pemberitahuan.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyAndMark = async () => {
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(messageText);
        setCopied(true);
      }
    } catch {
      // Clipboard may be blocked in restricted browser contexts; still allow marking
    }
    await saveNotifyStatus(1, 'Pesan pemberitahuan disalin dan ditandai dikirim ke pelanggan');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="notify-customer-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-lg w-full overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-emerald-50/70">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-600 text-white">
              <Bell className="w-4 h-4" />
            </div>
            <div>
              <h2 id="notify-customer-title" className="text-base font-bold text-slate-900">
                Pemberitahuan Laundry Selesai
              </h2>
              <p className="text-xs text-slate-600">
                Kirim info ke kontak pelanggan atau pilih tidak perlu pemberitahuan
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 rounded-lg"
            aria-label="Tutup modal pemberitahuan"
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
              <span className="text-slate-500">Kontak / Telepon</span>
              <span className="font-mono font-semibold text-blue-700">{order.customer_phone}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Rincian</span>
              <span className="text-slate-800">
                {order.order_number} · {order.service_name} (
                {formatQuantity(order.weight_kg, order.service_unit_type)})
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Pesan Pemberitahuan ke Pelanggan
            </label>
            <textarea
              rows={4}
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="space-y-2.5 pt-1">
            {waHref && (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  void saveNotifyStatus(1, 'Mengirim notifikasi WhatsApp ke kontak pelanggan');
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Kirim via WhatsApp &amp; Tandai Diberitahu</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={handleCopyAndMark}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 disabled:opacity-50 rounded-lg"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>Salin Pesan &amp; Tandai Info</span>
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  saveNotifyStatus(2, 'Pelanggan tidak perlu diberitahu / dilewati petugas')
                }
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg"
              >
                <BellOff className="w-3.5 h-3.5 text-slate-500" />
                <span>Tidak Perlu Beritahu (Lewati)</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
