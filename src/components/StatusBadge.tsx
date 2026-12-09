import { CheckCircle2, Clock, Droplets, Flame } from 'lucide-react';
import type { OrderStatus, PaymentStatus } from '../types/laundry';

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
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap shrink-0">
      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
      <span>Selesai</span>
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
