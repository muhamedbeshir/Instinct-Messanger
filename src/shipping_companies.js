import { getSetting } from './db.js';

/**
 * ربط شركات الشحن. الافتراضي Bosta (نفس الشكل بيغطي أي API متوافق)،
 * وأي شركة تانية بتتظبط من base_url + نفس العقد أو تتضاف هنا.
 * العقد: POST {base}/deliveries → { trackingNumber | tracking_number, _id }
 */
export const shippingConfig = () => getSetting('shipping.integration', { provider: '', api_key: '', base_url: '', tracking_url: '' });

export async function createShipment(order, { provider } = {}) {
  const cfg = shippingConfig();
  const baseUrl = process.env.SHIPPING_BASE_URL || cfg.base_url;
  const name = provider || cfg.provider || (baseUrl ? 'custom' : '');
  if (!name) throw new Error('مفيش شركة شحن متظبطة. روح الإعدادات ← الشحن ← الربط.');
  const base = process.env.SHIPPING_BASE_URL || cfg.base_url || (name === 'bosta' ? 'https://api.bosta.co/api/v0' : '');
  if (!base) throw new Error(`مفيش base URL لشركة ${name}`);
  const [first, ...rest] = String(order.customer_name || '').trim().split(/\s+/);
  const body = {
    type: 10, // Bosta: تسليم عميل
    business_reference: order.number,
    notes: `طلب ${order.number}`,
    cod: Number(order.total) || 0,
    receiver: { firstName: first || 'عميل', lastName: rest.join(' '), phone: String(order.phone || '').replace(/^0/, '+20') },
    dropoffAddress: { city: order.governorate || '', firstLine: order.address || '' },
  };
  const res = await fetch(`${String(base).replace(/\/$/, '')}/deliveries`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cfg.api_key ? { Authorization: cfg.api_key } : {}), ...(process.env.SHIPPING_KEY ? { Authorization: process.env.SHIPPING_KEY } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { /* */ }
  if (!res.ok) throw new Error(`شركة الشحن ${res.status}: ${(json?.message || text || '').slice(0, 200)}`);
  const tracking = json?.trackingNumber || json?.tracking_number || json?.data?.trackingNumber || json?._id || '';
  if (!tracking) throw new Error('شركة الشحن ما رجّعتش رقم تتبع');
  const url = cfg.tracking_url ? String(cfg.tracking_url).replace('{tracking}', encodeURIComponent(String(tracking))) : '';
  return { provider: name, tracking_number: String(tracking), tracking_url: url, raw: json };
}
