import { useEffect, useState } from 'react';
import { Calculator, CheckCircle2, Receipt, UserPlus, Users } from 'lucide-react';
import { apiFetch } from '../services/api';
import type {
  Customer,
  Order,
  PageId,
  PaymentMethod,
  PaymentStatus,
  ServiceItem,
} from '../types/laundry';
import {
  addHoursToInputDateTime,
  formatRupiah,
  formatWeight,
  getNowInputDateTime,
} from '../utils/format';

interface CreateOrderPageProps {
  token: string;
  onOrderCreated: (order: Order, message: string) => void;
  onNavigate: (page: PageId) => void;
  onError: (msg: string) => void;
}

export function CreateOrderPage({
  token,
  onOrderCreated,
  onNavigate,
  onError,
}: CreateOrderPageProps) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [orderNumber, setOrderNumber] = useState('Memuat...');

  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>('existing');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');

  const [entryDate, setEntryDate] = useState(() => getNowInputDateTime());
  const [serviceId, setServiceId] = useState<string>('');
  const [weightKg, setWeightKg] = useState<string>('3');
  const [pricePerKg, setPricePerKg] = useState<string>('7000');
  const [estimatedFinishDate, setEstimatedFinishDate] = useState(() =>
    addHoursToInputDateTime(getNowInputDateTime(), 48)
  );
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Tunai');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('Lunas');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch<{ customers: Customer[] }>('/api/customers', token),
      apiFetch<{ services: ServiceItem[] }>('/api/services', token),
    ])
      .then(([custRes, svcRes]) => {
        setCustomers(custRes.customers);
        if (custRes.customers.length > 0) {
          setSelectedCustomerId(String(custRes.customers[0].id));
        } else {
          setCustomerMode('new');
        }
        setServices(svcRes.services);
        if (svcRes.services.length > 0) {
          const first = svcRes.services[0];
          setServiceId(String(first.id));
          setPricePerKg(String(first.price_per_kg));
          setEstimatedFinishDate(addHoursToInputDateTime(entryDate, first.estimated_hours));
        }
      })
      .catch((err) => onError(err instanceof Error ? err.message : 'Gagal memuat data awal.'));
  }, [token]);

  useEffect(() => {
    const datePart = entryDate.slice(0, 10);
    apiFetch<{ orderNumber: string }>(
      `/api/orders/next-number?entryDate=${encodeURIComponent(datePart)}`,
      token
    )
      .then((res) => setOrderNumber(res.orderNumber))
      .catch(() => {});
  }, [entryDate, token]);

  const selectedCustomer = customers.find((c) => String(c.id) === selectedCustomerId);
  const selectedService = services.find((s) => String(s.id) === serviceId);

  const numericWeight = Number(weightKg) || 0;
  const numericPrice = Number(pricePerKg) || 0;
  const totalAmount = Math.round(numericWeight * numericPrice);

  const handleServiceSelect = (newServiceId: string) => {
    setServiceId(newServiceId);
    const svc = services.find((s) => String(s.id) === newServiceId);
    if (svc) {
      setPricePerKg(String(svc.price_per_kg));
      setEstimatedFinishDate(addHoursToInputDateTime(entryDate, svc.estimated_hours));
    }
  };

  const handleEntryDateChange = (newEntryDate: string) => {
    setEntryDate(newEntryDate);
    if (selectedService) {
      setEstimatedFinishDate(
        addHoursToInputDateTime(newEntryDate, selectedService.estimated_hours)
      );
    }
  };

  const handleReset = () => {
    setWeightKg('3');
    setNotes('');
    const now = getNowInputDateTime();
    setEntryDate(now);
    if (selectedService) {
      setEstimatedFinishDate(addHoursToInputDateTime(now, selectedService.estimated_hours));
    }
    setCustomerName('');
    setCustomerPhone('');
    setCustomerAddress('');
    onNavigate('orders');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (customerMode === 'existing' && !selectedCustomerId) {
      onError('Silakan pilih pelanggan terlebih dahulu.');
      return;
    }
    if (customerMode === 'new' && (!customerName.trim() || !customerPhone.trim())) {
      onError('Nama dan nomor telepon pelanggan wajib diisi.');
      return;
    }
    if (!serviceId) {
      onError('Silakan pilih jenis layanan laundry.');
      return;
    }
    if (!Number.isFinite(numericWeight) || numericWeight <= 0) {
      onError('Berat cucian harus berupa angka lebih dari 0 kg.');
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      onError('Harga per kilogram harus lebih dari Rp 0.');
      return;
    }

    setSubmitting(true);
    try {
      const payload =
        customerMode === 'existing'
          ? {
              customerId: Number(selectedCustomerId),
              serviceId: Number(serviceId),
              weightKg: numericWeight,
              pricePerKg: numericPrice,
              entryDate,
              estimatedFinishDate,
              notes,
              paymentMethod,
              paymentStatus,
            }
          : {
              customerName: customerName.trim(),
              customerPhone: customerPhone.trim(),
              customerAddress: customerAddress.trim() || '-',
              serviceId: Number(serviceId),
              weightKg: numericWeight,
              pricePerKg: numericPrice,
              entryDate,
              estimatedFinishDate,
              notes,
              paymentMethod,
              paymentStatus,
            };

      const res = await apiFetch<{ order: Order; message: string }>('/api/orders', token, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onOrderCreated(res.order, res.message);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menyimpan pesanan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Catat Pesanan Laundry Baru
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Masukkan data pelanggan dan detail cucian. Total biaya dihitung otomatis berdasarkan berat.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Main Form Column */}
        <div className="lg:col-span-2 space-y-6">
          {/* Customer Section */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <h2 className="font-display text-base font-bold text-slate-900">
                1. Data Pelanggan
              </h2>
              <div className="inline-flex p-1 bg-slate-100 rounded-lg self-start">
                <button
                  type="button"
                  onClick={() => setCustomerMode('existing')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    customerMode === 'existing'
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Pelanggan Terdaftar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCustomerMode('new')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    customerMode === 'new'
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Pelanggan Baru</span>
                </button>
              </div>
            </div>

            {customerMode === 'existing' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Nama Pelanggan
                  </label>
                  <select
                    value={selectedCustomerId}
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.customer_code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Nomor Telepon Pelanggan
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={selectedCustomer?.phone ?? '-'}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Nama Pelanggan
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Nama lengkap pelanggan"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Nomor Telepon Pelanggan
                  </label>
                  <input
                    type="text"
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="0812-xxxx-xxxx"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Alamat Pelanggan
                  </label>
                  <input
                    type="text"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="Alamat lengkap (otomatis disimpan ke daftar pelanggan)"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Order Details Section */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="pb-3 border-b border-slate-100">
              <h2 className="font-display text-base font-bold text-slate-900">
                2. Rincian Pesanan Laundry
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Nomor Transaksi Otomatis
                </label>
                <input
                  type="text"
                  readOnly
                  value={orderNumber}
                  className="w-full px-3 py-2 text-sm font-mono font-semibold text-blue-700 bg-blue-50/60 border border-blue-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Tanggal Masuk
                </label>
                <input
                  type="datetime-local"
                  required
                  value={entryDate}
                  onChange={(e) => handleEntryDateChange(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-3">
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Jenis Layanan Laundry
                </label>
                <select
                  value={serviceId}
                  onChange={(e) => handleServiceSelect(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} — {formatRupiah(s.price_per_kg)}/kg (Estimasi {s.estimated_hours} jam)
                    </option>
                  ))}
                </select>
                {selectedService && (
                  <p className="text-xs text-slate-500 mt-1">{selectedService.description}</p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Berat Cucian (kg)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Harga per Kilogram (Rp)
                </label>
                <input
                  type="number"
                  step="500"
                  min="500"
                  required
                  value={pricePerKg}
                  onChange={(e) => setPricePerKg(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Tanggal Estimasi Selesai
                </label>
                <input
                  type="datetime-local"
                  required
                  value={estimatedFinishDate}
                  onChange={(e) => setEstimatedFinishDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Catatan Tambahan
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Pisahkan pakaian putih, gunakan pewangi lembut, atau permintaan khusus pelanggan"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>
        </div>

        {/* Summary & Payment Column */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 lg:sticky lg:top-24">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <Receipt className="w-5 h-5 text-blue-600" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Ringkasan Pembayaran
            </h2>
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>No. Transaksi</span>
              <span className="font-mono font-medium text-slate-900">{orderNumber}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Layanan</span>
              <span className="font-medium text-slate-900 text-right">
                {selectedService?.name ?? '-'}
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Perhitungan</span>
              <span className="font-mono tabular-nums text-slate-900">
                {formatWeight(numericWeight)} × {formatRupiah(numericPrice)}
              </span>
            </div>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
            <div className="flex items-center gap-1.5 text-xs font-medium text-blue-700 mb-1">
              <Calculator className="w-3.5 h-3.5" />
              <span>Total Pembayaran Otomatis</span>
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-blue-800">
              {formatRupiah(totalAmount)}
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Metode Pembayaran
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="Lunas">Lunas (Bayar Di Awal)</option>
                <option value="Belum Lunas">Belum Lunas (Bayar Saat Ambil)</option>
              </select>
            </div>
          </div>

          <div className="pt-2 flex flex-col gap-2.5">
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{submitting ? 'Menyimpan Pesanan...' : 'Simpan Pesanan'}</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="w-full py-2.5 px-4 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg transition-colors"
            >
              Batal
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
