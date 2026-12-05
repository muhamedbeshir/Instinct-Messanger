import { getSetting, getSettings } from './db.js';import { money } from './util.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => money(Number(n) || 0);

/** فاتورة HTML قابلة للطباعة (أوردر أو دفعة اشتراك) */
export function orderInvoiceHtml(o) {
  const s = getSettings();
  const b = s.business || {};
  const rows = (o.items || []).map((it) => `<tr><td>${esc(it.name)}${it.options && Object.keys(it.options).length ? `<div class="muted">${esc(Object.entries(it.options).map(([k, v]) => `${k}: ${v}`).join(' · '))}</div>` : ''}</td><td>${it.qty}</td><td>${fmt(it.unit_price)}</td><td>${fmt(it.line_total)}</td></tr>`).join('');
  const tax = Number(o.tax) || 0;
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>فاتورة ${esc(o.invoice_no || o.number)}</title>
<style>body{font-family:system-ui,'Segoe UI',Tahoma,sans-serif;max-width:760px;margin:32px auto;padding:0 20px;color:#1f2937}h1{font-size:22px;margin:0}header{display:flex;justify-content:space-between;border-bottom:2px solid #e5e7eb;padding-bottom:16px;margin-bottom:20px}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{padding:10px;border-bottom:1px solid #e5e7eb;text-align:right}th{background:#f9fafb;font-size:13px}.muted{color:#6b7280;font-size:12px}.totals{margin-top:16px;margin-inline-start:auto;width:280px}.totals div{display:flex;justify-content:space-between;padding:6px 0}.totals .grand{font-weight:700;border-top:2px solid #e5e7eb;font-size:18px}@media print{button{display:none}}</style></head>
<body><header><div><h1>${esc(b.name || 'فاتورة')}</h1><div class="muted">${esc(b.phone || '')} ${esc(b.address || '')}</div></div><div style="text-align:left"><div><b>فاتورة ${esc(o.invoice_no || o.number)}</b></div><div class="muted">أوردر ${esc(o.number)} · ${new Date(o.created_at).toLocaleDateString('ar-EG')}</div></div></header>
<div><b>العميل:</b> ${esc(o.customer_name)} · ${esc(o.phone)}<br><span class="muted">${esc(o.governorate)} — ${esc(o.address)}</span></div>
<table><thead><tr><th>البند</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table>
<div class="totals"><div><span>المنتجات</span><span>${fmt(o.subtotal)}</span></div>${o.discount_total ? `<div><span>الخصم</span><span>-${fmt(o.discount_total)}</span></div>` : ''}<div><span>الشحن</span><span>${fmt(o.shipping)}</span></div>${tax ? `<div><span>ضريبة ${esc(getSetting('orders.tax_percent', 0))}%</span><span>${fmt(tax)}</span></div>` : ''}<div class="grand"><span>الإجمالي</span><span>${fmt(o.total)}</span></div></div>
${o.tracking_number ? `<p class="muted">تتبع الشحنة: ${esc(o.shipping_company)} — ${esc(o.tracking_number)}</p>` : ''}
<button onclick="print()" style="margin-top:24px;padding:10px 18px">طباعة</button></body></html>`;
}

export function paymentInvoiceHtml({ tenant, payment, plan }) {
  const tax = Number(payment.tax) || 0;
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>فاتورة ${esc(payment.invoice_no || payment.id)}</title>
<style>body{font-family:system-ui,'Segoe UI',Tahoma,sans-serif;max-width:640px;margin:32px auto;padding:0 20px;color:#1f2937}h1{font-size:22px}table{width:100%;border-collapse:collapse;margin-top:20px}td,th{padding:10px;border-bottom:1px solid #e5e7eb;text-align:right}.muted{color:#6b7280;font-size:13px}.grand{font-weight:700;font-size:18px}</style></head>
<body><h1>فاتورة اشتراك</h1><div class="muted">${esc(tenant?.name || '')} · ${esc(tenant?.slug || '')}</div>
<table><tr><th>الفاتورة</th><td>${esc(payment.invoice_no || payment.id)}</td></tr><tr><th>التاريخ</th><td>${new Date(payment.created_at).toLocaleDateString('ar-EG')}</td></tr><tr><th>الباقة</th><td>${esc(plan?.name || '')}</td></tr><tr><th>المدة</th><td>${payment.months} شهر</td></tr><tr><th>الوسيلة</th><td>${esc(payment.method || '')} ${esc(payment.reference || '')}</td></tr><tr><th>قبل الضريبة</th><td>${fmt(payment.amount)}</td></tr>${tax ? `<tr><th>ضريبة</th><td>${fmt(tax)}</td></tr>` : ''}<tr class="grand"><th>الإجمالي</th><td>${fmt(Number(payment.amount) + tax)}</td></tr></table>
<button onclick="print()" style="margin-top:24px;padding:10px 18px">طباعة</button></body></html>`;
}
