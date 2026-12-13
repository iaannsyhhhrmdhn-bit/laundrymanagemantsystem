import { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  Receipt,
  Save,
  Tag,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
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
  formatQuantity,
  formatRupiah,
  formatUnitLabel,
  getNowInputDateTime,
} from '../utils/format';

interface CreateOrderPageProps {
  token: string;
  onOrderCreated: (order: Order, message: string) => void;
  onNavigate: (page: PageId) => void;
  onSuccess?: (msg: string) => void;
  onError: (msg: string) => void;
}

const CATEGORY_ORDER = ['Semua', 'Kiloan', 'Karpet', 'Tas & Sepatu', 'Gorden', 'Boneka'];

export function CreateOrderPage({
  token,
  onOrderCreated,
  onNavigate,
  onSuccess,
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

  const [categoryFilter, setCategoryFilter] = useState<string>('Semua');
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

  const [tariffModalOpen, setTariffModalOpen] = useState(false);
  const [editingTariffs, setEditingTariffs] = useState<Record<number, string>>({});
  const [savingServiceId, setSavingServiceId] = useState<number | null>(null);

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
        const tariffMap: Record<number, string> = {};
        for (const s of svcRes.services) {
          tariffMap[s.id] = String(s.price_per_kg);
        }
        setEditingTariffs(tariffMap);
        if (svcRes.services.length > 0) {
          const first = svcRes.services[0];
          setServiceId(String(first.id));
          setPricePerKg(String(first.price_per_kg));
          setWeightKg(first.unit_type === 'kg' ? '3' : '1');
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

  const availableCategories = useMemo(() => {
    const present = new Set(services.map((s) => s.category || 'Kiloan'));
    return CATEGORY_ORDER.filter((c) => c === 'Semua' || present.has(c));
  }, [services]);

  const filteredServices = useMemo(() => {
    if (categoryFilter === 'Semua') return services;
    return services.filter((s) => (s.category || 'Kiloan') === categoryFilter);
  }, [services, categoryFilter]);

  const groupedServices = useMemo(() => {
    const groups = new Map<string, ServiceItem[]>();
    for (const s of filteredServices) {
      const cat = s.category || 'Kiloan';
      const arr = groups.get(cat) ?? [];
      arr.push(s);
      groups.set(cat, arr);
    }
    return Array.from(groups.entries());
  }, [filteredServices]);

  const selectedCustomer = customers.find((c) => String(c.id) === selectedCustomerId);
  const selectedService = services.find((s) => String(s.id) === serviceId);
  const unitLabel = formatUnitLabel(selectedService?.unit_type);
  const isSatuan = selectedService?.unit_type === 'pcs' || selectedService?.unit_type === 'pasang';

  const numericWeight = Number(weightKg) || 0;
  const numericPrice = Number(pricePerKg) || 0;
  const totalAmount = Math.round(numericWeight * numericPrice);

  const applySelectedService = (svc: ServiceItem) => {
    const prevWasSatuan =
      selectedService?.unit_type === 'pcs' || selectedService?.unit_type === 'pasang';
    const nextIsSatuan = svc.unit_type === 'pcs' || svc.unit_type === 'pasang';
    setServiceId(String(svc.id));
    setPricePerKg(String(svc.price_per_kg));
    setEstimatedFinishDate(addHoursToInputDateTime(entryDate, svc.estimated_hours));
    if (prevWasSatuan !== nextIsSatuan) {
      setWeightKg(nextIsSatuan ? '1' : '3');
    }
  };

  const handleCategoryChange = (cat: string) => {
    setCategoryFilter(cat);
    const list =
      cat === 'Semua' ? services : services.filter((s) => (s.category || 'Kiloan') === cat);
    if (list.length > 0 && !list.some((s) => String(s.id) === serviceId)) {
      applySelectedService(list[0]);
    }
  };

  const handleServiceSelect = (newServiceId: string) => {
    const svc = services.find((s) => String(s.id) === newServiceId);
    if (svc) {
      applySelectedService(svc);
    } else {
      setServiceId(newServiceId);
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
    setWeightKg(isSatuan ? '1' : '3');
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

  const handleSaveServiceTariff = async (svc: ServiceItem) => {
    const parsedPrice = Number(editingTariffs[svc.id]);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 500) {
      onError('Tarif layanan minimal Rp 500.');
      return;
    }

    setSavingServiceId(svc.id);
    try {
      const res = await apiFetch<{ service: ServiceItem; message: string }>(
        `/api/services/${svc.id}`,
        token,
        {
          method: 'PUT',
          body: JSON.stringify({ pricePerKg: parsedPrice }),
        }
      );
      setServices((prev) => prev.map((s) => (s.id === svc.id ? res.service : s)));
      if (String(svc.id) === serviceId) {
        setPricePerKg(String(res.service.price_per_kg));
      }
      onSuccess?.(`${res.service.name}: ${res.message}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal memperbarui tarif layanan.');
    } finally {
      setSavingServiceId(null);
    }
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
      onError(
        isSatuan
          ? `Jumlah item harus lebih dari 0 ${unitLabel}.`
          : 'Berat cucian harus berupa angka lebih dari 0 kg.'
      );
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      onError(`Harga per ${unitLabel} harus lebih dari Rp 0.`);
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Catat Pesanan Laundry Baru
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Mendukung layanan kiloan serta satuan (Karpet, Tas, Sepatu, Gorden, dan Boneka).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setTariffModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg transition-colors self-start sm:self-auto"
        >
          <Tag className="w-3.5 h-3.5" />
          <span>Daftar &amp; Atur Tarif Layanan</span>
        </button>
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

            {/* Category Selector */}
            <div>
              <span className="block text-xs font-semibold text-slate-600 mb-2">
                Kategori Layanan
              </span>
              <div className="flex flex-wrap gap-1.5">
                {availableCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => handleCategoryChange(cat)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                      categoryFilter === cat
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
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
                  {groupedServices.map(([category, items]) => (
                    <optgroup key={category} label={category}>
                      {items.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} — {formatRupiah(s.price_per_kg)}/{formatUnitLabel(s.unit_type)}{' '}
                          (Est. {s.estimated_hours} jam)
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                {selectedService && (
                  <p className="text-xs text-slate-500 mt-1">{selectedService.description}</p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  {isSatuan ? `Jumlah Item (${unitLabel})` : 'Berat Cucian (kg)'}
                </label>
                <input
                  type="number"
                  step={isSatuan ? '1' : '0.1'}
                  min={isSatuan ? '1' : '0.1'}
                  required
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                placeholder="Contoh: Pisahkan pakaian putih, noda membandel di bagian bawah, atau permintaan khusus"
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
            <div className="flex justify-between text-slate-600 gap-2">
              <span>Layanan</span>
              <span className="font-medium text-slate-900 text-right">
                {selectedService?.name ?? '-'}
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Perhitungan</span>
              <span className="font-mono tabular-nums text-slate-900">
                {formatQuantity(numericWeight, selectedService?.unit_type)} ×{' '}
                {formatRupiah(numericPrice)}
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

      {/* Tariff Reference & Editor Modal */}
      {tariffModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tariff-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h2 id="tariff-modal-title" className="text-base font-bold text-slate-900">
                  Daftar Tarif Layanan Kiloan &amp; Satuan
                </h2>
                <p className="text-xs text-slate-500">
                  Harga sudah ditentukan di dalam web (Karpet, Tas, Sepatu, Gorden &amp; Boneka)
                  dan dapat disesuaikan kapan saja.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTariffModalOpen(false)}
                className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 rounded-lg"
                aria-label="Tutup daftar tarif"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              {CATEGORY_ORDER.filter((c) => c !== 'Semua').map((cat) => {
                const list = services.filter((s) => (s.category || 'Kiloan') === cat);
                if (list.length === 0) return null;
                return (
                  <div key={cat} className="space-y-2.5">
                    <h3 className="text-xs font-bold text-blue-700 uppercase tracking-wider">
                      {cat}
                    </h3>
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                      {list.map((svc) => (
                        <div
                          key={svc.id}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900">{svc.name}</p>
                            <p className="text-xs text-slate-500">{svc.description}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs text-slate-500">Rp</span>
                            <input
                              type="number"
                              step="500"
                              min="500"
                              value={editingTariffs[svc.id] ?? String(svc.price_per_kg)}
                              onChange={(e) =>
                                setEditingTariffs((prev) => ({
                                  ...prev,
                                  [svc.id]: e.target.value,
                                }))
                              }
                              aria-label={`Tarif ${svc.name}`}
                              className="w-28 px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                            <span className="text-xs font-medium text-slate-600 w-12">
                              /{formatUnitLabel(svc.unit_type)}
                            </span>
                            <button
                              type="button"
                              disabled={savingServiceId === svc.id}
                              onClick={() => handleSaveServiceTariff(svc)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>{savingServiceId === svc.id ? '...' : 'Simpan'}</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
