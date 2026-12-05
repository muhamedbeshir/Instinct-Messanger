import ExcelJS from 'exceljs';
import { q, hydrate, hydrateAll, getSetting } from './db.js';
import { now, escapeCsv } from './util.js';
import { emit } from './events.js';
import { enqueue } from './queue.js';
import { withTransaction } from './conversations.js';
import { notify } from './notifications.js';
import { invalidateProducts } from './catalog.js';
import { webhookEvent } from './notify.js';

export function listOrders({ status = '', search = '', limit = 300 } = {}) {
  const where = []; const args = [];
  if (status) { where.push('status=?'); args.push(status); }
  if (search) { where.push('(number LIKE ? OR customer_name LIKE ? OR phone LIKE ?)'); args.push(`%${search}%`, `%${search}%`, `%${search}%`); }
  return hydrateAll('orders', q.all(`SELECT * FROM orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`, ...args, limit));
}
export const getOrder = (id) => hydrate('orders', q.get('SELECT * FROM orders WHERE id=?', id));

const STATUS_DATES = { 'تم الشحن': 'shipped_at', 'تم التسليم': 'delivered_at', 'مرتجع': 'returned_at', 'مسترد': 'returned_at' };

export function updateOrder(id, patch) {
  const cur = getOrder(id);
  if (!cur) return null;
  const allowed = ['status', 'notes', 'customer_name', 'phone', 'governorate', 'address', 'payment_method', 'tracking_number', 'shipping_company', 'refund_total', 'tax', 'currency', 'invoice_no'];
  const sets = []; const vals = [];
  for (const k of allowed) if (patch[k] !== undefined) { sets.push(`${k}=?`); vals.push(patch[k]); }
  if (patch.status && STATUS_DATES[patch.status]) { sets.push(`${STATUS_DATES[patch.status]}=?`); vals.push(now()); }
  if (patch.status === 'مرتجع' || patch.status === 'مسترد') { sets.push('returned_at=?'); vals.push(now()); }
  if (sets.length) q.run(`UPDATE orders SET ${sets.join(', ')}, updated_at=? WHERE id=?`, ...vals, now(), id);
  const next = getOrder(id);
  if (patch.status && patch.status !== cur.status) {
    emit('order_updated', { id, status: next.status });
    webhookEvent('order.updated', next).catch(() => {});
    notify({ kind: 'order', title: `الأوردر ${next.number}: ${next.status}`, body: `${next.customer_name} · ${next.phone}`, link: '/app/#/orders' });
    if (getSetting('notifications.notify_customer_on_status') && next.conversation_id) {
      enqueue({ kind: 'status_notify', payload: { order_id: id }, conversationId: next.conversation_id });
    }
  }
  return next;
}

/** استرداد/مرتجع: بيسجل المبلغ، ويرجّع المخزون لو مطلوب، ويحدّث الحالة */
export function refundOrder(id, { amount, reason = '', restock = false, actor = '' } = {}) {
  const o = getOrder(id);
  if (!o) return null;
  const remaining = Math.round(((Number(o.total) || 0) - (Number(o.refund_total) || 0)) * 100) / 100;
  const value = Math.round((Number(amount) || 0) * 100) / 100;
  if (!(value > 0)) throw new Error('مبلغ الاسترداد لازم يكون أكبر من صفر');
  if (value > remaining + 0.001) throw new Error(`أقصى مبلغ ممكن استرداده ${remaining}`);
  withTransaction(() => {
    q.run('INSERT INTO order_refunds(order_id,amount,reason,restock,actor,created_at) VALUES(?,?,?,?,?,?)', id, value, String(reason || ''), restock ? 1 : 0, String(actor || ''), now());
    const total = Math.round(((Number(o.refund_total) || 0) + value) * 100) / 100;
    const full = total >= (Number(o.total) || 0) - 0.001;
    q.run('UPDATE orders SET refund_total=?, status=?, returned_at=? , updated_at=? WHERE id=?', total, full ? 'مسترد' : 'مرتجع', now(), now(), id);
    if (restock && getSetting('orders.decrement_stock', true)) {
      for (const it of o.items || []) {
        if (it.product_id) q.run('UPDATE products SET stock = stock + ? WHERE id=? AND stock IS NOT NULL', Number(it.qty) || 0, it.product_id);
      }
      invalidateProducts();
    }
  });
  const next = getOrder(id);
  emit('order_updated', { id, status: next.status });
  webhookEvent('order.refunded', next).catch(() => {});
  notify({ kind: 'order', title: `استرداد ${value} على ${next.number}`, body: reason || '', link: '/app/#/orders' });
  return next;
}

export const listRefunds = (orderId) => q.all('SELECT * FROM order_refunds WHERE order_id=? ORDER BY id', orderId);

export const orderLines = (o) => o.items.map((i) => `${i.qty}× ${i.name}${Object.keys(i.options || {}).length ? ` (${Object.entries(i.options).map(([k, v]) => `${k}: ${v}`).join('، ')})` : ''}`).join(' | ');

const COLUMNS = [
  ['رقم الأوردر', (o) => o.number], ['الفاتورة', (o) => o.invoice_no || ''], ['التاريخ', (o) => new Date(o.created_at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })],
  ['القناة', (o) => o.channel], ['الاسم', (o) => o.customer_name], ['الموبايل', (o) => o.phone], ['المحافظة', (o) => o.governorate],
  ['العنوان', (o) => o.address], ['المنتجات', orderLines], ['المجموع', (o) => o.subtotal], ['الخصم', (o) => o.discount_total],
  ['الضريبة', (o) => o.tax], ['الشحن', (o) => o.shipping], ['الإجمالي', (o) => o.total], ['المسترد', (o) => o.refund_total],
  ['الدفع', (o) => o.payment_method], ['الحالة', (o) => o.status], ['شركة الشحن', (o) => o.shipping_company], ['رقم التتبع', (o) => o.tracking_number], ['ملاحظات', (o) => o.notes],
];

export function ordersToCsv(orders) {
  const lines = [COLUMNS.map(([h]) => escapeCsv(h)).join(',')];
  for (const o of orders) lines.push(COLUMNS.map(([, f]) => escapeCsv(f(o))).join(','));
  return '﻿' + lines.join('\r\n');
}

export async function ordersToXlsx(orders) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('الأوردرات', { views: [{ rightToLeft: true }] });
  ws.addRow(COLUMNS.map(([h]) => h)).font = { bold: true };
  for (const o of orders) ws.addRow(COLUMNS.map(([, f]) => f(o)));
  ws.columns.forEach((c) => { c.width = 18; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** الشكل اللي بيتبعت للـ webhook (Apps Script / Zapier / أي نظام) */
export function orderPayload(o) {
  return {
    event: 'order.created', number: o.number, created_at: new Date(o.created_at).toISOString(), channel: o.channel,
    customer: { name: o.customer_name, phone: o.phone, governorate: o.governorate, address: o.address, extra: o.extra },
    items: o.items, items_text: orderLines(o), subtotal: o.subtotal, discount: o.discount_total, tax: o.tax, shipping: o.shipping, total: o.total,
    refund_total: o.refund_total, payment_method: o.payment_method, status: o.status, notes: o.notes,
    tracking: { company: o.shipping_company || '', number: o.tracking_number || '' },
    invoice_no: o.invoice_no || '', currency: o.currency || '',
  };
}
