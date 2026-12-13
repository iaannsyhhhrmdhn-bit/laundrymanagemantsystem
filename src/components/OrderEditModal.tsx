import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { apiFetch } from '../services/api';
import type { Order, PaymentMethod, PaymentStatus, ServiceItem } from '../types/laundry';
import { formatRupiah, formatUnitLabel } from '../utils/format';

interface OrderEditModalProps {
  order: Order | null;
  services: ServiceItem[];
  token: string;
  onClose: () => void;
  onSaved: (updated: Order, message: string) => void;
  onError: (message: string) => void;
}

export function OrderEditModal({
  order,
  services,
  token,
  onClose,
  onSaved,
  onError,
}: OrderEditModalProps) {
  const [serviceId, setServiceId] = useState<number>(order?.service_id ?? 1);
  const [weightKg, setWeightKg] = useState<string>(order ? String(order.weight_kg) : '1');
  const [pricePerKg, setPricePerKg] = useState<string>(order ? String(order.price_per_kg) : '7000');
  const [estimatedFinishDate, setEstimatedFinishDate] = useState<string>(
    order?.estimated_finish_date
      ? order.estimated_finish_date.replace(' ', 'T').slice(0, 16)
      : ''
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    order?.payment_method ?? 'Tunai'
  );
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(
    order?.payment_status ?? 'Lunas'
  );
  const [notes, setNotes] = useState<string>(order?.notes ?? '');
  const [saving, setSaving] = useState(false);

  const groupedServices = useMemo(() => {
    const groups = new Map<string, ServiceItem[]>();
    for (const s of services) {
      const cat = s.category || 'Kiloan';
      const arr = groups.get(cat) ?? [];
      arr.push(s);
      groups.set(cat, arr);
    }
    return Array.from(groups.entries());
  }, [services]);

  if (!order) return null;

  const selectedService = services.find((s) => s.id === serviceId);
  const unitLabel = formatUnitLabel(selectedService?.unit_type ?? order.service_unit_type);
  const isSatuan = unitLabel === 'pcs' || unitLabel === 'pasang';
  const computedTotal = Math.round((Number(weightKg) || 0) * (Number(pricePerKg) || 0));

  const handleServiceChange = (newServiceId: number) => {
    setServiceId(newServiceId);
    const svc = services.find((s) => s.id === newServiceId);
    if (svc) {
      setPricePerKg(String(svc.price_per_kg));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const w = Number(weightKg);
    const p = Number(pricePerKg);
    if (!Number.isFinite(w) || w <= 0) {
      onError(isSatuan ? `Jumlah item harus lebih dari 0 ${unitLabel}.` : 'Berat cucian harus lebih dari 0 kg.');
      return;
    }
    if (!Number.isFinite(p) || p <= 0) {
      onError(`Harga per ${unitLabel} harus lebih dari Rp 0.`);
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ order: Order; message: string }>(
        `/api/orders/${order.id}`,
        token,
        {
          method: 'PUT',
          body: JSON.stringify({
            serviceId,
            weightKg: w,
            pricePerKg: p,
            estimatedFinishDate,
            paymentMethod,
            paymentStatus,
            notes,
          }),
        }
      );
      onSaved(res.order, res.message);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal memperbarui pesanan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-order-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-lg w-full overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <div>
            <h2 id="edit-order-title" className="text-lg font-bold text-slate-900">
              Edit Pesanan {order.order_number}
            </h2>
            <p className="text-xs text-slate-500">Pelanggan: {order.customer_name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 rounded-lg"
            aria-label="Tutup modal edit"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Jenis Layanan Laundry
            </label>
            <select
              value={serviceId}
              onChange={(e) => handleServiceChange(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {groupedServices.map(([cat, items]) => (
                <optgroup key={cat} label={cat}>
                  {items.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({formatRupiah(s.price_per_kg)}/{formatUnitLabel(s.unit_type)})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                {isSatuan ? `Jumlah (${unitLabel})` : 'Berat Cucian (kg)'}
              </label>
              <input
                type="number"
                step={isSatuan ? '1' : '0.1'}
                min={isSatuan ? '1' : '0.1'}
                required
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Harga per {unitLabel} (Rp)
              </label>
              <input
                type="number"
                step="500"
                min="500"
                required
                value={pricePerKg}
                onChange={(e) => setPricePerKg(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-lg px-4 py-3 flex items-center justify-between">
            <span className="text-sm font-medium text-blue-900">Total Pembayaran</span>
            <span className="text-lg font-bold font-mono tabular-nums text-blue-700">
              {formatRupiah(computedTotal)}
            </span>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Estimasi Selesai
            </label>
            <input
              type="datetime-local"
              required
              value={estimatedFinishDate}
              onChange={(e) => setEstimatedFinishDate(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Metode Pembayaran
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="Tunai">Tunai</option>
                <option value="QRIS">QRIS</option>
                <option value="Transfer Bank">Transfer Bank</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Status Pembayaran
              </label>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="Lunas">Lunas</option>
                <option value="Belum Lunas">Belum Lunas</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Catatan Tambahan
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg"
            >
              {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
