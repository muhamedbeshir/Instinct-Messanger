import './helpers.js';
import { CSV } from './helpers.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp, registerJobs } from '../src/server.js';
import { startWorker, stopWorker } from '../src/queue.js';
import { createUser } from '../src/auth.js';
import { setPlatformSettings } from '../src/platform.js';
import { runInTenant } from '../src/tenancy.js';
import { q, updateSettings } from '../src/db.js';import { parseBuffer, autoMapping, applyImport } from '../src/importer.js';
import { findOrCreateConversation } from '../src/conversations.js';
import { cartAdd, saveCustomerFields, orderSummary, createOrder, applyCoupon } from '../src/cart.js';
import { getOrder, refundOrder } from '../src/orders.js';

let server; let base; let shipping;
class Client {
  constructor() { this.cookie = ''; }
  async call(method, path, body) {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: this.cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, data: type.includes('json') ? await res.json() : await res.text() };
  }
  get = (p) => this.call('GET', p); post = (p, b) => this.call('POST', p, b ?? {}); put = (p, b) => this.call('PUT', p, b); patch = (p, b) => this.call('PATCH', p, b); del = (p, b) => this.call('DELETE', p, b ?? {});
}
const O = new Client(); const S = new Client(); let tenantId; let convId; let orderId; let staffId;

before(async () => {
  shipping = http.createServer(async (req, res) => {
    for await (const _ of req); // drain
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ trackingNumber: 'TRK-123' }));
  });
  await new Promise((r) => shipping.listen(0, r));
  process.env.SHIPPING_BASE_URL = `http://127.0.0.1:${shipping.address().port}`;
  registerJobs(); startWorker();
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}`;
  setPlatformSettings({ ai: { provider: 'mock' } });
  createUser({ email: 'root@feat.test', role: 'superadmin', password: 'rootpass123' });
  const su = new Client(); await su.post('/api/auth/login', { email: 'root@feat.test', password: 'rootpass123' });
  const t = await su.post('/api/admin/tenants', { name: 'متجر الميزات', owner_email: 'owner@feat.test', owner_password: 'owner-pass-1', plan_slug: 'trial' });
  tenantId = t.data.id ?? t.data.tenant?.id;
  assert.equal((await O.post('/api/auth/login', { email: 'owner@feat.test', password: 'owner-pass-1' })).status, 200);
  const table = await parseBuffer(Buffer.from(CSV), 'x.csv');
  const sid = Number(q.run('INSERT INTO sources(name,type) VALUES(?,?)', 't', 'file').lastInsertRowid);
  runInTenant(tenantId, () => applyImport({ id: sid, mapping: autoMapping(table.headers), deactivate_missing: 1 }, table));
  runInTenant(tenantId, () => {
    const bag = q.get(`SELECT * FROM products WHERE name LIKE '%شنطة%'`);
    q.run('UPDATE products SET stock=5 WHERE id=?', bag.id);
    bag.stock = 5;
    const conv = findOrCreateConversation('simulator', 'buyer-1', 'عميل تجربة');
    convId = conv.id;
    cartAdd(conv.id, { product_id: bag.id, quantity: 2 });
    saveCustomerFields(conv.id, { name: 'عميل', phone: '01012345678', governorate: 'القاهرة', address: '١٢ شارع التحرير' });
    orderSummary(conv.id);
    const r = createOrder(conv.id, {});
    assert.ok(r.ok, r.error);
  });
  runInTenant(tenantId, () => { orderId = q.get('SELECT id FROM orders ORDER BY id DESC LIMIT 1').id; });
});
after(() => { stopWorker(); server.close(); shipping.close(); });

test('الأدوار والصلاحيات الدقيقة وإسناد المحادثة + إشعار داخلي', async () => {
  const t = await O.post('/api/team', { email: 'staff@feat.test', name: 'موظف', password: 'staff-pass-1' });
  assert.equal(t.status, 200); staffId = t.data.id;
  assert.equal((await O.patch(`/api/team/${staffId}`, { perms: { orders: true, chats: false, knowledge: true } })).status, 200);
  assert.equal((await S.post('/api/auth/login', { email: 'staff@feat.test', password: 'staff-pass-1' })).status, 200);
  assert.equal((await S.get('/api/orders')).status, 200);
  assert.equal((await S.get('/api/conversations')).status, 403);
  assert.equal((await S.get('/api/team')).status, 403);

  assert.equal((await O.post(`/api/conversations/${convId}/assign`, { user_id: staffId })).status, 200);
  const n = await S.get('/api/notifications');
  assert.equal(n.status, 200); assert.ok(n.data.rows.some((x) => x.kind === 'assign'));
  assert.ok(n.data.unread >= 1);
  assert.equal((await S.post('/api/notifications/read-all')).status, 200);
  assert.equal((await S.get('/api/notifications')).data.unread, 0);
});

test('الكوبونات والشرائح والتحقق منها', async () => {
  const c = await O.post('/api/coupons', { code: 'SAVE10', type: 'percent', value: 10, min_total: 100 });
  assert.equal(c.status, 200);
  assert.equal((await O.post('/api/coupons/validate', { code: 'save10' })).status, 200);
  assert.equal((await O.post('/api/coupons/validate', { code: 'nope' })).status, 400);
  const seg = await O.post('/api/segments', { name: 'الكل', rules: {} });
  assert.equal(seg.status, 200);
  const camp = await O.get('/api/campaigns');
  assert.equal(camp.status, 200); assert.ok(Array.isArray(camp.data.segments));
  runInTenant(tenantId, () => {
    const bag = q.get(`SELECT * FROM products WHERE name LIKE '%شنطة%'`);
    cartAdd(convId, { product_id: bag.id, quantity: 1 });
    const r = applyCoupon(convId, 'SAVE10');
    assert.ok(r.ok, r.error);
  });
});

test('الأوردر: شحن بتتبع، فاتورة، واسترداد مع رجوع المخزون', async () => {
  runInTenant(tenantId, () => updateSettings({ shipping: { integration: { provider: 'bosta' } } }));
  const inv = await O.get(`/api/orders/${orderId}/invoice`);
  assert.equal(inv.status, 200); assert.match(inv.data, /فاتورة/);
  const ship = await O.post(`/api/orders/${orderId}/ship`, {});
  assert.equal(ship.status, 200, JSON.stringify(ship.data));
  assert.equal(ship.data.order.tracking_number, 'TRK-123');
  assert.equal(ship.data.order.status, 'تم الشحن');
  runInTenant(tenantId, () => {
    const before = q.get(`SELECT stock FROM products WHERE name LIKE '%شنطة%'`).stock;
    const o = getOrder(orderId);
    refundOrder(orderId, { amount: 10, reason: 'تجربة', restock: true });
    const after = q.get(`SELECT stock FROM products WHERE name LIKE '%شنطة%'`).stock;
    assert.equal(after, before + 2);
    assert.equal(getOrder(orderId).refund_total, 10);
    void o;
  });
});

test('التقارير والتصدير وواجهة API العامة ومفاتيحها', async () => {
  const r = await O.get('/api/reports?days=30');
  assert.equal(r.status, 200); assert.ok(r.data.orders >= 1); assert.ok(r.data.revenue >= 0); assert.ok(Array.isArray(r.data.series));
  const exp = await O.get('/api/export');
  assert.equal(exp.status, 200); assert.ok(exp.data.tables.orders.length >= 1);

  const k = await O.post('/api/keys', { name: 'ERP' });
  assert.equal(k.status, 200); assert.match(k.data.key, /^im_/);
  const pub = await fetch(`${base}/api/v1/products`, { headers: { Authorization: `Bearer ${k.data.key}` } });
  assert.equal(pub.status, 200); assert.ok((await pub.json()).length >= 1);
  const bad = await fetch(`${base}/api/v1/products`, { headers: { Authorization: 'Bearer nope' } });
  assert.equal(bad.status, 401);
  const apiOrders = await fetch(`${base}/api/v1/orders`, { headers: { Authorization: `Bearer ${k.data.key}` } });
  assert.equal(apiOrders.status, 200); assert.ok((await apiOrders.json()).length >= 1);
});

test('حذف بيانات العملاء (GDPR) بكلمة السر', async () => {
  assert.equal((await O.post('/api/wipe-data', { confirm: 'DELETE', password: 'wrong' })).status, 401);
  assert.equal((await O.post('/api/wipe-data', { confirm: 'DELETE', password: 'owner-pass-1' })).status, 200);
  assert.equal((await O.get('/api/orders')).data.length, 0);
});
