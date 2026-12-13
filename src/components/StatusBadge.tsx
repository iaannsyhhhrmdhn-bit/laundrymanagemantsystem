import { Ban, Bell, BellOff, CheckCircle2, Clock, Droplets, Flame, ShieldAlert } from 'lucide-react';
import type { CancelRequestStatus, OrderStatus, PaymentStatus } from '../types/laundry';

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  if (status === 'Cuci') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap shrink-0">
        <Droplets className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Cuci</span>
      </span>
    );
  }
  if (status === 'Gosok') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap shrink-0">
        <Flame className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Gosok</span>
      </span>
    );
  }
  if (status === 'Dibatalkan') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap shrink-0">
        <Ban className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Dibatalkan</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap shrink-0">
      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
      <span>Selesai</span>
    </span>
  );
}

export function CancelRequestBadge({ status }: { status?: CancelRequestStatus }) {
  if (status === 'Pending') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-300 whitespace-nowrap shrink-0">
        <ShieldAlert className="w-3 h-3" aria-hidden="true" />
        <span>Menunggu Persetujuan Batal</span>
      </span>
    );
  }
  if (status === 'Rejected') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap shrink-0">
        <span>Batal Ditolak</span>
      </span>
    );
  }
  return null;
}

export function CustomerNotifiedBadge({ notified }: { notified?: number }) {
  if (notified === 1) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap shrink-0">
        <Bell className="w-3 h-3" aria-hidden="true" />
        <span>Cust Diberitahu</span>
      </span>
    );
  }
  if (notified === 2) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap shrink-0">
        <BellOff className="w-3 h-3" aria-hidden="true" />
        <span>Notif Dilewati</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap shrink-0">
      <Clock className="w-3 h-3" aria-hidden="true" />
      <span>Belum Diberitahu</span>
    </span>
  );
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  if (status === 'Lunas') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
        <span>Lunas</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap shrink-0">
      <Clock className="w-3 h-3" aria-hidden="true" />
      <span>Belum Lunas</span>
    </span>
  );
}
