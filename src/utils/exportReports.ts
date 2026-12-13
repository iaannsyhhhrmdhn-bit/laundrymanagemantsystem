import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { FinancialReportResponse, OperationalReportResponse } from '../types/laundry';
import {
  formatDateOnly,
  formatDateTime,
  formatQuantity,
  formatRupiah,
  formatUnitLabel,
  formatWeight,
} from './format';

export function exportOperationalPdf(report: OperationalReportResponse, periodLabel: string): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFontSize(16);
  doc.setTextColor(30, 58, 138);
  doc.text('Laundry Management System - Laporan Operasional', 14, 16);

  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Periode: ${periodLabel} (${formatDateOnly(report.range.start)} - ${formatDateOnly(report.range.end)})`,
    14,
    23
  );
  doc.text(
    `Total Pesanan: ${report.summary.totalOrders}  |  Selesai: ${report.summary.completedOrders}  |  Dalam Proses: ${report.summary.inProgressOrders}  |  Berat: ${formatWeight(report.summary.totalWeightKg)}  |  Satuan: ${report.summary.totalSatuanCount ?? 0} item`,
    14,
    29
  );

  autoTable(doc, {
    startY: 35,
    head: [['No. Pesanan', 'Pelanggan', 'Tanggal Masuk', 'Layanan', 'Berat / Satuan', 'Total', 'Pembayaran', 'Status']],
    body: report.orders.map((o) => [
      o.order_number,
      o.customer_name,
      formatDateTime(o.entry_date),
      o.service_name,
      formatQuantity(o.weight_kg, o.service_unit_type),
      formatRupiah(o.total_amount),
      o.payment_status,
      o.status,
    ]),
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [37, 99, 235], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  doc.save(`Laporan-Operasional-${report.range.start}_sd_${report.range.end}.pdf`);
}

export function exportOperationalExcel(report: OperationalReportResponse): void {
  const summarySheet = XLSX.utils.json_to_sheet([
    { Keterangan: 'Tanggal Mulai', Nilai: report.range.start },
    { Keterangan: 'Tanggal Selesai', Nilai: report.range.end },
    { Keterangan: 'Total Pesanan', Nilai: report.summary.totalOrders },
    { Keterangan: 'Pesanan Selesai', Nilai: report.summary.completedOrders },
    { Keterangan: 'Pesanan Dalam Proses', Nilai: report.summary.inProgressOrders },
    { Keterangan: 'Total Berat Cucian (kg)', Nilai: report.summary.totalWeightKg },
    { Keterangan: 'Total Item Satuan (pcs/pasang)', Nilai: report.summary.totalSatuanCount ?? 0 },
  ]);

  const rowsSheet = XLSX.utils.json_to_sheet(
    report.orders.map((o) => ({
      'Nomor Pesanan': o.order_number,
      'Nama Pelanggan': o.customer_name,
      'Telepon': o.customer_phone,
      'Tanggal Masuk': o.entry_date,
      'Estimasi Selesai': o.estimated_finish_date,
      'Layanan': o.service_name,
      'Jumlah': o.weight_kg,
      'Satuan': formatUnitLabel(o.service_unit_type),
      'Tarif Satuan (Rp)': o.price_per_kg,
      'Total Pembayaran (Rp)': o.total_amount,
      'Status Pembayaran': o.payment_status,
      'Status Pengerjaan': o.status,
    }))
  );

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Ringkasan');
  XLSX.utils.book_append_sheet(wb, rowsSheet, 'Rekap Pesanan');
  XLSX.writeFile(wb, `Laporan-Operasional-${report.range.start}_sd_${report.range.end}.xlsx`);
}

export function exportFinancialPdf(report: FinancialReportResponse, periodLabel: string): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFontSize(16);
  doc.setTextColor(30, 58, 138);
  doc.text('Laundry Management System - Laporan Keuangan', 14, 16);

  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Periode: ${periodLabel} (${formatDateOnly(report.range.start)} - ${formatDateOnly(report.range.end)})`,
    14,
    23
  );

  const profitLabel = report.summary.netProfit >= 0 ? 'Laba Bersih' : 'Rugi Bersih';
  autoTable(doc, {
    startY: 28,
    head: [['Ringkasan Keuangan', 'Nominal']],
    body: [
      ['Total Pendapatan (Lunas)', formatRupiah(report.summary.totalRevenue)],
      ['Total Pengeluaran Operasional', formatRupiah(report.summary.totalExpenses)],
      [profitLabel, formatRupiah(report.summary.netProfit)],
      ['Piutang (Belum Lunas)', formatRupiah(report.summary.pendingReceivables)],
    ],
    styles: { fontSize: 9.5, cellPadding: 3 },
    headStyles: { fillColor: [30, 64, 175], textColor: 255 },
  });

  const afterSummaryY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Rekap Pemasukan Transaksi', 14, afterSummaryY);

  autoTable(doc, {
    startY: afterSummaryY + 3,
    head: [['No. Pesanan', 'Tanggal', 'Pelanggan', 'Metode', 'Status', 'Nominal']],
    body: report.incomes.map((i) => [
      i.order_number,
      formatDateTime(i.transaction_date),
      i.customer_name,
      i.payment_method,
      i.payment_status,
      formatRupiah(i.amount),
    ]),
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [37, 99, 235], textColor: 255 },
  });

  const afterIncomeY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Riwayat Pengeluaran Operasional', 14, afterIncomeY);

  autoTable(doc, {
    startY: afterIncomeY + 3,
    head: [['Tanggal', 'Keterangan', 'Kategori', 'Nominal']],
    body: report.expenses.map((e) => [
      formatDateOnly(e.expense_date),
      e.title,
      e.category,
      formatRupiah(e.amount),
    ]),
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [71, 85, 105], textColor: 255 },
  });

  doc.save(`Laporan-Keuangan-${report.range.start}_sd_${report.range.end}.pdf`);
}

export function exportFinancialExcel(report: FinancialReportResponse): void {
  const summarySheet = XLSX.utils.json_to_sheet([
    { Keterangan: 'Periode Mulai', Nilai: report.range.start },
    { Keterangan: 'Periode Selesai', Nilai: report.range.end },
    { Keterangan: 'Total Pendapatan Lunas (Rp)', Nilai: report.summary.totalRevenue },
    { Keterangan: 'Total Pengeluaran (Rp)', Nilai: report.summary.totalExpenses },
    { Keterangan: 'Laba / Rugi Bersih (Rp)', Nilai: report.summary.netProfit },
    { Keterangan: 'Piutang Belum Lunas (Rp)', Nilai: report.summary.pendingReceivables },
  ]);

  const incomeSheet = XLSX.utils.json_to_sheet(
    report.incomes.map((i) => ({
      'Nomor Pesanan': i.order_number,
      'Tanggal Transaksi': i.transaction_date,
      'Pelanggan': i.customer_name,
      'Layanan': i.service_name,
      'Metode Pembayaran': i.payment_method,
      'Status Pembayaran': i.payment_status,
      'Nominal (Rp)': i.amount,
    }))
  );

  const expenseSheet = XLSX.utils.json_to_sheet(
    report.expenses.map((e) => ({
      'Tanggal': e.expense_date,
      'Judul Pengeluaran': e.title,
      'Kategori': e.category,
      'Nominal (Rp)': e.amount,
      'Catatan': e.notes,
    }))
  );

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Ringkasan');
  XLSX.utils.book_append_sheet(wb, incomeSheet, 'Pemasukan');
  XLSX.utils.book_append_sheet(wb, expenseSheet, 'Pengeluaran');
  XLSX.writeFile(wb, `Laporan-Keuangan-${report.range.start}_sd_${report.range.end}.xlsx`);
}
