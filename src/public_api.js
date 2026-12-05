import crypto from 'node:crypto';
import express from 'express';
import { pq, tenantInfo, tenantById } from './platform.js';
import { runInTenant } from './tenancy.js';
import { q, hydrateAll, hydrate } from './db.js';
import { listOrders, getOrder, updateOrder } from './orders.js';
import { now } from './util.js';
import { emit } from './events.js';

const hash = (k) => crypto.createHash('sha256').update(String(k)).digest('hex');

export function createApiKey(tenantId, name = '') {
  const raw = `im_${crypto.randomBytes(24).toString('hex')}`;
  const r = pq.run('INSERT INTO api_keys(tenant_id,name,prefix,key_hash,created_at) VALUES(?,?,?,?,?)', tenantId, String(name || '').slice(0, 60), raw.slice(0, 11), hash(raw), Date.now());
  return { id: Number(r.lastInsertRowid), key: raw, prefix: raw.slice(0, 11) };
}
export const listApiKeys = (tenantId) => pq.all('SELECT id,name,prefix,created_at,last_used,revoked FROM api_keys WHERE tenant_id=? ORDER BY id DESC', tenantId);
export const revokeApiKey = (tenantId, id) => pq.run('UPDATE api_keys SET revoked=1 WHERE id=? AND tenant_id=?', id, tenantId);

/** مصادقة API العام: Authorization: Bearer im_... */
export function apiAuth(req, res, next) {
  const m = String(req.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
  if (!m) return res.status(401).json({ error: 'مطلوب Authorization: Bearer <api key>' });
  const row = pq.get('SELECT * FROM api_keys WHERE key_hash=? AND revoked=0', hash(m[1].trim()));
  if (!row) return res.status(401).json({ error: 'مفتاح غلط أو متلغي' });
  const info = tenantInfo(row.tenant_id);
  if (info.status !== 'active') return res.status(402).json({ error: 'الاشتراك مش نشط', code: info.status });
  pq.run('UPDATE api_keys SET last_used=? WHERE id=?', Date.now(), row.id);
  req.apiKeyId = row.id; req.apiTenant = row.tenant_id;
  return runInTenant(row.tenant_id, next);
}

export function publicApi() {
  const r = express.Router();
  r.use(apiAuth);
  r.get('/me', (req, res) => { const t = tenantById(req.apiTenant); res.json({ tenant: { name: t.name, slug: t.slug }, usage: tenantInfo(req.apiTenant).status }); });
  r.get('/products', (req, res) => {
    const limit = Math.min(500, Number(req.query.limit) || 200);
    res.json(hydrateAll('products', q.all('SELECT id,sku,name,price,stock,images,attributes,category_id,active FROM products WHERE active=1 ORDER BY id LIMIT ?', limit)));
  });
  r.get('/orders', (req, res) => res.json(listOrders({ status: req.query.status || '', search: req.query.q || '', limit: Math.min(500, Number(req.query.limit) || 100) })));
  r.get('/orders/:number', (req, res) => {
    const o = hydrate('orders', q.get('SELECT * FROM orders WHERE number=?', req.params.number));
    return o ? res.json(o) : res.status(404).json({ error: 'الأوردر مش موجود' });
  });
  r.patch('/orders/:number', (req, res) => {
    const o = hydrate('orders', q.get('SELECT * FROM orders WHERE number=?', req.params.number));
    if (!o) return res.status(404).json({ error: 'الأوردر مش موجود' });
    const next = updateOrder(o.id, req.body || {});
    emit('order_updated', { id: next.id, status: next.status, via: 'api' });
    pq.run('INSERT INTO audit(at,actor,tenant_id,action,detail) VALUES(?,?,?,?,?)', now(), `api:${req.apiKeyId}`, req.apiTenant, 'order.update', next.number);
    res.json(next);
  });
  r.use((req, res) => res.status(404).json({ error: 'not found' }));
  return r;
}
