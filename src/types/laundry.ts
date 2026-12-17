export type UserRole = 'kepala_toko' | 'pegawai';
export type OrderStatus = 'Cuci' | 'Gosok' | 'Selesai' | 'Dibatalkan';
export type CancelRequestStatus = 'None' | 'Pending' | 'Approved' | 'Rejected';
export type ServiceUnitType = 'kg' | 'pcs' | 'pasang';
export type PaymentStatus = 'Lunas' | 'Belum Lunas';
export type PaymentMethod = 'Tunai' | 'QRIS' | 'Transfer Bank';

export type PageId =
  | 'dashboard'
  | 'customers'
  | 'create-order'
  | 'orders'
  | 'order-status'
  | 'operational-report'
  | 'financial-report';

export interface User {
  id: number;
  name: string;
  username: string;
  email: string;
  role: UserRole;
  avatar_url: string;
}

export interface Customer {
  id: number;
  customer_code: string;
  name: string;
  phone: string;
  address: string;
  created_at: string;
  updated_at: string;
  order_count?: number;
  active_order_count?: number;
  total_spent?: number;
}

export interface ServiceItem {
  id: number;
  name: string;
  category: string;
  unit_type: ServiceUnitType;
  price_per_kg: number;
  estimated_hours: number;
  description: string;
}

export interface Order {
  id: number;
  order_number: string;
  customer_id: number | null;
  customer_code: string;
  customer_name: string;
  customer_phone: string;
  customer_address?: string;
  service_id: number;
  service_name: string;
  service_category?: string;
  service_unit_type?: ServiceUnitType;
  estimated_hours?: number;
  entry_date: string;
  estimated_finish_date: string;
  weight_kg: number;
  price_per_kg: number;
  total_amount: number;
  status: OrderStatus;
  notes: string;
  cancel_request_status?: CancelRequestStatus;
  cancel_reason?: string;
  cancel_requested_by?: number | null;
  cancel_requested_by_name?: string;
  cancel_requested_at?: string | null;
  cancel_reviewed_by_name?: string;
  cancel_review_note?: string;
  cancel_reviewed_at?: string | null;
  customer_notified?: number;
  customer_notified_at?: string | null;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  paid_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface StatusHistoryItem {
  id: number;
  order_id: number;
  previous_status: OrderStatus | null;
  new_status: OrderStatus;
  changed_by_name: string;
  notes: string;
  changed_at: string;
}

export type ExpenseLimitAlertStatus = 'normal' | 'warning' | 'exceeded';

export interface ExpenseLimitSummary {
  yearMonth: string;
  monthLabel: string;
  monthlyTotal: number;
  expenseCount: number;
  limit: number;
  warningThreshold: number;
  remaining: number;
  overAmount: number;
  percent: number;
  status: ExpenseLimitAlertStatus;
}

export interface NotificationItem {
  id: number;
  order_id: number;
  order_number: string;
  customer_name: string;
  previous_status: OrderStatus | null;
  new_status: OrderStatus;
  changed_by_name: string;
  notes: string;
  changed_at: string;
}

export interface NotificationsResponse {
  notifications: NotificationItem[];
  expenseAlert: ExpenseLimitSummary | null;
}

export interface DashboardResponse {
  stats: {
    todayOrdersCount: number;
    washingCount: number;
    ironingCount: number;
    completedCount: number;
    cancelledCount?: number;
    pendingCancelCount?: number;
    totalCustomers: number;
    todayWeightKg: number;
    todaySatuanCount?: number;
    todayRevenue: number | null;
  };
  chartData: Array<{
    date: string;
    label: string;
    orders: number;
    weightKg: number;
    revenue?: number;
  }>;
  recentOrders: Order[];
  expenseAlert?: ExpenseLimitSummary | null;
}

export interface OperationalReportResponse {
  range: { start: string; end: string };
  summary: {
    totalOrders: number;
    completedOrders: number;
    inProgressOrders: number;
    cancelledOrders?: number;
    washingOrders: number;
    ironingOrders: number;
    totalWeightKg: number;
    totalSatuanCount?: number;
  };
  chartData: Array<{
    date: string;
    total: number;
    selesai: number;
    proses: number;
  }>;
  orders: Order[];
}

export interface Expense {
  id: number;
  title: string;
  category: string;
  amount: number;
  expense_date: string;
  notes: string;
  recorded_by_name?: string;
}

export interface FinancialIncome {
  id: number;
  order_number: string;
  transaction_date: string;
  customer_name: string;
  service_name: string;
  amount: number;
  payment_method: string;
  payment_status: PaymentStatus;
}

export interface FinancialReportResponse {
  range: { start: string; end: string };
  summary: {
    totalRevenue: number;
    totalExpenses: number;
    netProfit: number;
    pendingReceivables: number;
    paidTransactionCount: number;
    expenseCount: number;
  };
  chartData: Array<{
    label: string;
    pendapatan: number;
    pengeluaran: number;
  }>;
  incomes: FinancialIncome[];
  expenses: Expense[];
  expenseLimitSummary: ExpenseLimitSummary;
  expenseMonthTotals: Record<string, number>;
}
