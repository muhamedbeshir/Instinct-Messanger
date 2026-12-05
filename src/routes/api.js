import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import { q, db, getSettings, updateSettings, hydrate, hydrateAll, getSetting } from '../db.js';
import { uploadDir, inboundDir, importDir, currentTenantId } from '../tenancy.js';
import { redactSettings, stripHiddenPatch, publicMessage } from '../visibility.js';
import { tenantInfo, limitOf, hasFeature, getPlatformSettings, tenantBySlug, track, pq, usageOf } from '../platform.js';
import * as auth from '../auth.js';
import { account } from './account.js';
import { bus, emit } from '../events.js';
import { isPlainObject, now, parseJSON } from '../util.js';
import { listCategories, getProduct, saveProduct, invalidateProducts } from '../catalog.js';
import { parseBuffer, loadSource, autoMapping, syncSource } from '../importer.js';
import { listConversations, getConversation, saveConversation, listMessages, addMessage, findOrCreateConversation, botIsPausedFor, deleteConversation } from '../conversations.js';
import { enqueueReply, queueStats, enqueue } from '../queue.js';
import { listOrders, getOrder, updateOrder, refundOrder, listRefunds, ordersToCsv, ordersToXlsx } from '../orders.js';
import { learn, addKnowledge } from '../knowledge.js';
import { deliver } from '../channels/index.js';
import { audience, createCampaign, listCampaigns, MAX_TEXT } from '../campaigns.js';
import { testChannel } from '../channels/meta.js';
import { syncMessengerProfile } from '../channels/meta.js';
import * as connect from '../channels/connect.js';
import { buildSystem } from '../ai/prompt.js';
import { providerName } from '../ai/agent.js';
import { mimeFromName } from '../images.js';
import { DEFAULT_SETTINGS } from '../defaults.js';
import { notify, listNotifications, markRead } from '../notifications.js';
import { listCoupons, saveCoupon, deleteCoupon, findCoupon as findCouponPublic } from '../coupons.js';
import { listSegments, saveSegment, deleteSegment } from '../segments.js';
import { reportSummary } from '../reports.js';
import { createShipment } from '../shipping_companies.js';
import { orderInvoiceHtml } from '../invoices.js';
import { exportTenantData, wipeCustomerData, wipeAllTenantData } from '../tenant_data.js';
import { createApiKey, listApiKeys, revokeApiKey } from '../public_api.js';
import { listTemplates, createTemplate, syncTemplates, deleteTemplate } from '../whatsapp_templates.js';
import { deliverTemplate } from '../channels/index.js';

export const api = express.Router();

/* كل الراوترات هنا جوه سياق عميل (requireTenantUser بيحدد القاعدة والصلاحيات) */
api.use(auth.requireTenantUser);
const isAdminView = (req) => Boolean(req.auth?.platformAdmin);
api.use(account);

/* ---------------- الإعدادات ---------------- */
const SECRET = /(token|secret|api_key|password)$/;
function mask(v) {
  if (Array.isArray(v)) return v.map(mask);
  if (!isPlainObject(v)) return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) out[k] = SECRET.test(k) && typeof x === 'string' && x ? '__set__' : mask(x);
  return out;
}
function unmask(v) {
  if (Array.isArray(v)) return v;
  if (!isPlainObject(v)) return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) { if (x === '__set__') continue; out[k] = unmask(x); }
  return out;
}
api.get('/settings', (req, res) => {
  const st = getSettings(); const out = {};
  for (const k of Object.keys(DEFAULT_SETTINGS)) out[k] = st[k];
  res.json(mask(redactSettings(out, req.tenant, isAdminView(req))));
});
api.put('/settings', (req, res) => {
  if (req.auth.role !== 'owner') return res.status(403).json({ error: 'الصلاحية دي للمالك فقط' });
  const patch = {};
  const clean = stripHiddenPatch(unmask(req.body || {}), req.tenant, isAdminView(req));
  for (const [k, v] of Object.entries(clean)) if (k in DEFAULT_SETTINGS) patch[k] = v;
  // حدود الباقة: عدد القنوات المفعّلة
  if (patch.channels) {
    const cur = getSettings().channels; const next = { ...cur, ...patch.channels };
    const on = ['messenger', 'instagram', 'whatsapp'].filter((c) => (patch.channels[c]?.enabled ?? cur[c].enabled));
    const lim = limitOf(req.tenant, 'channels');
    if (lim >= 0 && on.length > lim) return res.status(402).json({ error: `باقتك بتسمح بـ ${lim} قناة بس. رقّي الباقة لتفعيل المزيد.` });
    for (const c of ['instagram', 'whatsapp']) if (patch.channels[c]?.enabled && !hasFeature(req.tenant, c)) return res.status(402).json({ error: 'القناة دي مش متاحة في باقتك.' });
    void next;
  }
  updateSettings(patch);
  invalidateProducts();
  res.json({ ok: true });
});

/* ---------------- CRUD عام ---------------- */
function crud(base, table, fields, { orderBy = 'id', after } = {}) {
  const pick = (body) => {
    const cols = []; const vals = [];
    for (const f of fields) {
      if (body[f] === undefined) continue;
      let v = body[f];
      if (typeof v === 'boolean') v = v ? 1 : 0;
      else if (v !== null && typeof v === 'object') v = JSON.stringify(v);
      cols.push(f); vals.push(v);
    }
    return { cols, vals };
  };
  api.get(base, (req, res) => res.json(hydrateAll(table, q.all(`SELECT * FROM ${table} ORDER BY ${orderBy}`))));
  api.post(base, (req, res) => {
    const { cols, vals } = pick(req.body || {});
    if (!cols.length) return res.status(400).json({ error: 'بيانات ناقصة' });
    try {
      const r = q.run(`INSERT INTO ${table}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`, ...vals);
      after?.(); res.json(hydrate(table, q.get(`SELECT * FROM ${table} WHERE id=?`, r.lastInsertRowid)));
    } catch (e) { res.status(400).json({ error: e.message.includes('UNIQUE') ? 'الاسم ده موجود بالفعل' : e.message }); }
  });
  api.put(`${base}/:id`, (req, res) => {
    const { cols, vals } = pick(req.body || {});
    if (cols.length) {
      try { q.run(`UPDATE ${table} SET ${cols.map((c) => `${c}=?`).join(',')} WHERE id=?`, ...vals, req.params.id); } catch (e) { return res.status(400).json({ error: e.message }); }
    }
    after?.(); res.json(hydrate(table, q.get(`SELECT * FROM ${table} WHERE id=?`, req.params.id)));
  });
  api.delete(`${base}/:id`, (req, res) => { q.run(`DELETE FROM ${table} WHERE id=?`, req.params.id); after?.(); res.json({ ok: true }); });
}
crud('/categories', 'categories', ['name', 'description', 'instructions', 'required_fields', 'policy', 'active', 'sort'], { orderBy: 'sort, id', after: invalidateProducts });
crud('/shipping', 'shipping_rates', ['governorate', 'price', 'eta', 'aliases', 'active']);
crud('/discounts', 'discount_rules', ['name', 'type', 'value', 'trigger', 'min_order', 'max_discount', 'coupon_code', 'instructions', 'active']);
crud('/modes', 'modes', ['name', 'description', 'instructions', 'take_orders', 'allow_retention_discount', 'allow_upsell', 'send_images']);
crud('/knowledge', 'knowledge', ['question', 'answer', 'status', 'source'], { orderBy: 'id DESC' });

api.get('/categories-with-counts', (req, res) => res.json(listCategories()));

/* ---------------- المنتجات ---------------- */
api.get('/products', (req, res) => {
  const where = []; const args = [];
  if (req.query.category) { where.push('p.category_id=?'); args.push(req.query.category); }
  if (req.query.active === '0' || req.query.active === '1') { where.push('p.active=?'); args.push(req.query.active); }
  if (req.query.q) { where.push('(p.name LIKE ? OR p.sku LIKE ? OR p.description LIKE ?)'); const s = `%${req.query.q}%`; args.push(s, s, s); }
  if (req.query.source) { where.push('p.source_id=?'); args.push(req.query.source); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = q.get(`SELECT COUNT(*) AS n FROM products p ${w}`, ...args).n;
  const limit = Math.min(Number(req.query.limit) || 50, 200); const offset = Number(req.query.offset) || 0;
  const items = hydrateAll('products', q.all(`SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id=p.category_id ${w} ORDER BY p.id DESC LIMIT ? OFFSET ?`, ...args, limit, offset));
  res.json({ items, total });
});
api.get('/products/:id', (req, res) => { const p = getProduct(req.params.id); p ? res.json(p) : res.status(404).json({ error: 'مش موجود' }); });
api.post('/products', (req, res) => { try { res.json(saveProduct(req.body)); } catch (e) { res.status(400).json({ error: e.message }); } });
api.put('/products/:id', (req, res) => {
  try { const cur = getProduct(req.params.id); if (!cur) return res.status(404).json({ error: 'مش موجود' }); res.json(saveProduct({ ...cur, ...req.body }, Number(req.params.id))); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
api.delete('/products/:id', (req, res) => { q.run('DELETE FROM products WHERE id=?', req.params.id); invalidateProducts(); res.json({ ok: true }); });
api.post('/products/bulk', (req, res) => {
  const { ids = [], action, category_id } = req.body || {};
  for (const id of ids) {
    if (action === 'activate') q.run('UPDATE products SET active=1 WHERE id=?', id);
    else if (action === 'deactivate') q.run('UPDATE products SET active=0 WHERE id=?', id);
    else if (action === 'delete') q.run('DELETE FROM products WHERE id=?', id);
    else if (action === 'set_category') q.run('UPDATE products SET category_id=? WHERE id=?', category_id, id);
  }
  invalidateProducts(); res.json({ ok: true });
});

/* ---------------- رفع ملفات ---------------- */
const rawBody = express.raw({ type: () => true, limit: '25mb' });
const safeName = (n) => String(n || 'file').replace(/[^\w.\-]+/g, '_').slice(-80);
api.post('/upload', rawBody, (req, res) => {
  const ext = path.extname(safeName(req.query.name)).toLowerCase();
  if (!['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext)) return res.status(400).json({ error: 'الصور بس (jpg, png, webp, gif)' });
  const name = `${crypto.randomUUID()}${ext}`;
  fs.writeFileSync(path.join(uploadDir(), name), req.body);
  res.json({ url: `/media/${currentTenantId()}/${name}` });
});
api.get('/inbound/:file', (req, res) => {
  const f = path.join(inboundDir(), path.basename(req.params.file));
  fs.existsSync(f) ? res.type(mimeFromName(f)).sendFile(f) : res.status(404).end();
});

/* ---------------- مصادر الاستيراد (شيت/إكسل) ---------------- */
const sourceFields = ['name', 'type', 'url', 'mapping', 'default_category', 'sync_minutes', 'deactivate_missing', 'active'];
api.get('/sources', (req, res) => res.json(hydrateAll('sources', q.all('SELECT s.*, (SELECT COUNT(*) FROM products p WHERE p.source_id=s.id) AS product_count FROM sources s ORDER BY id'))));
api.post('/sources', (req, res) => {
  const b = req.body || {};
  if (!b.name || !['google_sheet', 'url', 'file'].includes(b.type)) return res.status(400).json({ error: 'الاسم والنوع مطلوبين' });
  const r = q.run('INSERT INTO sources(name,type,url,mapping,default_category,sync_minutes,deactivate_missing) VALUES(?,?,?,?,?,?,?)',
    b.name, b.type, b.url || '', JSON.stringify(b.mapping || {}), b.default_category || '', Number(b.sync_minutes) || 0, b.deactivate_missing === false ? 0 : 1);
  res.json(hydrate('sources', q.get('SELECT * FROM sources WHERE id=?', r.lastInsertRowid)));
});
api.put('/sources/:id', (req, res) => {
  const cols = []; const vals = [];
  for (const f of sourceFields) if (req.body[f] !== undefined) { cols.push(`${f}=?`); const v = req.body[f]; vals.push(typeof v === 'boolean' ? +v : (v && typeof v === 'object' ? JSON.stringify(v) : v)); }
  if (cols.length) q.run(`UPDATE sources SET ${cols.join(',')} WHERE id=?`, ...vals, req.params.id);
  res.json(hydrate('sources', q.get('SELECT * FROM sources WHERE id=?', req.params.id)));
});
api.delete('/sources/:id', (req, res) => {
  if (req.query.delete_products === '1') q.run('DELETE FROM products WHERE source_id=?', req.params.id);
  q.run('DELETE FROM sources WHERE id=?', req.params.id); invalidateProducts(); res.json({ ok: true });
});
api.post('/sources/:id/file', rawBody, (req, res) => {
  const s = q.get('SELECT * FROM sources WHERE id=?', req.params.id);
  if (!s) return res.status(404).json({ error: 'المصدر مش موجود' });
  const ext = path.extname(safeName(req.query.name)).toLowerCase() || '.csv';
  if (!['.csv', '.xlsx'].includes(ext)) return res.status(400).json({ error: 'CSV أو XLSX بس' });
  const file = path.join(importDir(), `source-${s.id}${ext}`);
  fs.writeFileSync(file, req.body);
  q.run('UPDATE sources SET file_path=? WHERE id=?', file, s.id);
  res.json({ ok: true });
});
api.get('/sources/:id/preview', async (req, res) => {
  try {
    const s = hydrate('sources', q.get('SELECT * FROM sources WHERE id=?', req.params.id));
    if (!s) return res.status(404).json({ error: 'المصدر مش موجود' });
    const table = await loadSource(s);
    res.json({ headers: table.headers, sample: table.rows.slice(0, 8), total_rows: table.rows.length, suggested_mapping: autoMapping(table.headers), mapping: s.mapping });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
api.post('/sources/:id/sync', async (req, res) => {
  try { res.json(await syncSource(Number(req.params.id))); } catch (e) { res.status(400).json({ error: e.message }); }
});

/* ---------------- الشحن بالجملة ---------------- */
api.post('/shipping/bulk', (req, res) => {
  // سطر لكل محافظة: الاسم,السعر,المدة(اختياري)
  let n = 0;
  for (const line of String(req.body.text || '').split(/\r?\n/)) {
    const [name, price, eta] = line.split(/[,\t;]/).map((s) => s.trim());
    if (!name || !Number.isFinite(Number(price))) continue;
    q.run(`INSERT INTO shipping_rates(governorate, price, eta) VALUES(?,?,?) ON CONFLICT(governorate) DO UPDATE SET price=excluded.price, eta=COALESCE(NULLIF(excluded.eta,''), eta)`, name, Number(price), eta || '');
    n++;
  }
  res.json({ updated: n });
});

/* ---------------- المحادثات ---------------- */
api.get('/conversations', (req, res) => res.json(listConversations({ filter: req.query.filter, assigned: req.query.assigned })));
// إسناد المحادثة لموظف (المالك لأي حد، الموظف لنفسه/إلغاء)
api.post('/conversations/:id/assign', (req, res) => {
  const c = getConversation(req.params.id);
  if (!c) return res.status(404).json({ error: 'مش موجودة' });
  let uid = req.body?.user_id ? Number(req.body.user_id) : null;
  if (req.auth.role === 'staff') {
    if (uid && uid !== req.auth.user.id) return res.status(403).json({ error: 'تقدر تسند المحادثة لنفسك بس' });
  } else if (uid) {
    const u = pq.get('SELECT id FROM users WHERE id=? AND tenant_id=? AND active=1', uid, req.tenant.id);
    if (!u) return res.status(400).json({ error: 'الموظف مش موجود' });
  }
  saveConversation(c.id, { assigned_to: uid, assigned_at: uid ? now() : 0 });
  if (uid) notify({ userId: uid, kind: 'assign', title: `اتسندتلك محادثة ${c.display_name || c.external_id}`, link: `/app/#/chats/${c.id}` });
  emit('conversation_updated', { id: c.id, assigned_to: uid });
  res.json({ ok: true, assigned_to: uid });
});
api.get('/labels', (req, res) => res.json(q.all('SELECT * FROM labels ORDER BY name')));
api.post('/labels', (req, res) => {
  try { const name = String(req.body?.name || '').trim(); if (!name) throw new Error('اكتب اسم التاج'); const r = q.run('INSERT INTO labels(name,color,created_at) VALUES(?,?,?)', name, String(req.body?.color || '#5b6b8c'), now()); res.json(q.get('SELECT * FROM labels WHERE id=?', r.lastInsertRowid)); } catch (e) { res.status(400).json({ error: e.message }); }
});
api.delete('/labels/:id', (req, res) => { q.run('DELETE FROM labels WHERE id=?', req.params.id); res.json({ ok: true }); });
api.post('/conversations/:id/labels', (req, res) => {
  const c = getConversation(req.params.id);
  if (!c) return res.status(404).json({ error: 'مش موجودة' });
  const ids = (Array.isArray(req.body?.label_ids) ? req.body.label_ids : []).map(Number).filter(Boolean);
  q.run('DELETE FROM conversation_labels WHERE conversation_id=?', c.id);
  for (const id of ids) q.run('INSERT OR IGNORE INTO conversation_labels(conversation_id,label_id) VALUES(?,?)', c.id, id);
  const labels = q.all('SELECT l.* FROM labels l JOIN conversation_labels cl ON cl.label_id=l.id WHERE cl.conversation_id=?', c.id);
  saveConversation(c.id, { labels: labels.map((l) => l.id) });
  emit('conversation_updated', { id: c.id, labels: labels.map((l) => l.id) });
  res.json({ ok: true, labels });
});
api.get('/canned-replies', (req, res) => res.json(q.all('SELECT * FROM canned_replies ORDER BY id DESC')));
api.post('/canned-replies', (req, res) => {
  const title = String(req.body?.title || '').trim(); const text = String(req.body?.text || '').trim();
  if (!title || !text) return res.status(400).json({ error: 'العنوان والنص مطلوبين' });
  const r = q.run('INSERT INTO canned_replies(title,shortcut,text,created_at) VALUES(?,?,?,?)', title, String(req.body?.shortcut || '').trim(), text, now());
  res.json(q.get('SELECT * FROM canned_replies WHERE id=?', r.lastInsertRowid));
});
api.put('/canned-replies/:id', (req, res) => {
  q.run('UPDATE canned_replies SET title=?,shortcut=?,text=? WHERE id=?', String(req.body?.title || ''), String(req.body?.shortcut || ''), String(req.body?.text || ''), req.params.id);
  res.json(q.get('SELECT * FROM canned_replies WHERE id=?', req.params.id));
});
api.delete('/canned-replies/:id', (req, res) => { q.run('DELETE FROM canned_replies WHERE id=?', req.params.id); res.json({ ok: true }); });

/* ---------------- الإشعارات ---------------- */
api.get('/notifications', (req, res) => res.json(listNotifications(req.auth.user.id)));
api.post('/notifications/:id/read', (req, res) => { markRead(req.auth.user.id, Number(req.params.id)); res.json({ ok: true }); });
api.post('/notifications/read-all', (req, res) => { markRead(req.auth.user.id); res.json({ ok: true }); });

/* ---------------- التقارير ---------------- */
api.get('/reports', (req, res) => res.json(reportSummary({ days: req.query.days })));
api.get('/conversations/:id', (req, res) => {
  const c = getConversation(req.params.id);
  if (!c) return res.status(404).json({ error: 'مش موجودة' });
  q.run('UPDATE conversations SET unread=0 WHERE id=?', c.id);
  res.json({ conversation: { ...c, bot_active: !botIsPausedFor(c) }, messages: listMessages(c.id).map((m) => publicMessage(m, isAdminView(req))), unanswered: q.all(`SELECT * FROM unanswered WHERE conversation_id=? AND status='open'`, c.id) });
});
api.post('/conversations/:id/send', async (req, res) => {
  const c = getConversation(req.params.id);
  const text = String(req.body.text || '').trim();
  if (!c || !text) return res.status(400).json({ error: 'اكتب رسالة' });
  const lastIn = q.get(`SELECT MAX(id) AS id FROM messages WHERE conversation_id=? AND direction='in'`, c.id).id || 0;
  const mins = getSetting('bot.human_takeover_minutes', 60);
  saveConversation(c.id, { state: { ...c.state, replied_upto: lastIn }, ...(mins > 0 ? { paused_until: now() + mins * 60000 } : {}), needs_human: 0 });
  const results = await deliver(c.id, { text, sender: 'human' });
  // تعلّم: لو فيه سؤال معلّق في المحادثة دي، ردّك يبقى إجابته
  for (const u of q.all(`SELECT * FROM unanswered WHERE conversation_id=? AND status='open'`, c.id)) {
    q.run(`UPDATE unanswered SET status='answered', answer=? WHERE id=?`, text, u.id);
    if (u.reason === 'unknown_answer') learn(u.question, text);
  }
  res.json({ ok: results.every((r) => r.ok), results });
});
api.post('/conversations/:id/pause', (req, res) => {
  const paused = req.body.paused !== false;
  saveConversation(Number(req.params.id), { bot_paused: paused ? 1 : 0, paused_until: 0 });
  if (!paused) { const c = getConversation(req.params.id); if (c.unread || true) enqueueReply(c.id, 500); }
  res.json({ ok: true });
});
api.post('/conversations/:id/resolve', (req, res) => { saveConversation(Number(req.params.id), { needs_human: 0, needs_human_reason: '' }); q.run(`UPDATE unanswered SET status='dismissed' WHERE conversation_id=? AND status='open'`, req.params.id); res.json({ ok: true }); });
api.post('/conversations/:id/save-knowledge', (req, res) => {
  const { question, answer } = req.body || {};
  if (!question || !answer) return res.status(400).json({ error: 'السؤال والإجابة مطلوبين' });
  res.json({ id: addKnowledge({ question, answer, status: 'approved', source: 'learned' }) });
});
api.delete('/conversations/:id', (req, res) => { deleteConversation(Number(req.params.id)); res.json({ ok: true }); });

/* ---------------- إعادة المراسلة (للمالك: بتبعت لعملاء كتير مرة واحدة) ---------------- */
const ownerOnly = (req, res, next) => (req.auth.role === 'owner' ? next() : res.status(403).json({ error: 'الصلاحية دي للمالك فقط' }));
api.get('/campaigns', ownerOnly, (req, res) => res.json({
  audience: audience({ segmentId: req.query.segment_id }), audience_no_orders: audience({ onlyNoOrders: true, segmentId: req.query.segment_id }),
  audience_template: audience({ kind: 'template', segmentId: req.query.segment_id }),
  max_text: MAX_TEXT, campaigns: listCampaigns(), segments: listSegments(),
  templates: listTemplates().filter((t) => ['APPROVED', 'PENDING'].includes(String(t.status).toUpperCase())),
}));
api.post('/campaigns', ownerOnly, (req, res) => {
  try { res.json(createCampaign({ text: req.body?.text, onlyNoOrders: req.body?.only_no_orders === true, segmentId: req.body?.segment_id, kind: req.body?.kind, template: req.body?.template })); } catch (e) { res.status(400).json({ error: e.message }); }
});

/* ---------------- قوالب واتساب ---------------- */
api.get('/whatsapp/templates', (req, res) => res.json(listTemplates()));
api.post('/whatsapp/templates', ownerOnly, async (req, res) => {
  try { res.json(await createTemplate(req.body || {})); } catch (e) { res.status(400).json({ error: e.message }); }
});
api.post('/whatsapp/templates/sync', ownerOnly, async (req, res) => {
  try { res.json(await syncTemplates()); } catch (e) { res.status(400).json({ error: e.message }); }
});
api.delete('/whatsapp/templates/:id', ownerOnly, async (req, res) => {
  try { res.json(await deleteTemplate(Number(req.params.id))); } catch (e) { res.status(400).json({ error: e.message }); }
});
api.post('/conversations/:id/template', async (req, res) => {
  const c = getConversation(req.params.id);
  if (!c) return res.status(404).json({ error: 'مش موجودة' });
  const b = req.body || {};
  if (!b.name || !b.language) return res.status(400).json({ error: 'اختار القالب' });
  const params = Array.isArray(b.params) ? b.params.map(String) : [];
  const header = Array.isArray(b.header_params) ? b.header_params.map(String) : [];
  const r = await deliverTemplate(c.id, { name: b.name, language: b.language, params, header_params: header, sender: 'human' });
  res.status(r.ok ? 200 : 400).json(r);
});

/* ---------------- الشرائح ---------------- */
api.get('/segments', ownerOnly, (req, res) => res.json(listSegments()));
api.post('/segments', ownerOnly, (req, res) => { try { res.json(saveSegment(req.body || {})); } catch (e) { res.status(400).json({ error: e.message }); } });
api.put('/segments/:id', ownerOnly, (req, res) => { try { res.json(saveSegment(req.body || {}, Number(req.params.id))); } catch (e) { res.status(400).json({ error: e.message }); } });
api.delete('/segments/:id', ownerOnly, (req, res) => { deleteSegment(Number(req.params.id)); res.json({ ok: true }); });

/* ---------------- الكوبونات ---------------- */
api.get('/coupons', ownerOnly, (req, res) => res.json(listCoupons()));
api.post('/coupons', ownerOnly, (req, res) => { try { res.json(saveCoupon(req.body || {})); } catch (e) { res.status(400).json({ error: e.message }); } });
api.put('/coupons/:id', ownerOnly, (req, res) => { try { res.json(saveCoupon(req.body || {}, Number(req.params.id))); } catch (e) { res.status(400).json({ error: e.message }); } });
api.delete('/coupons/:id', ownerOnly, (req, res) => { deleteCoupon(Number(req.params.id)); res.json({ ok: true }); });
api.post('/coupons/validate', (req, res) => {
  const c = findCouponPublic(String(req.body?.code || ''));
  if (!c) return res.status(400).json({ error: 'الكوبون مش صالح' });
  res.json({ ok: true, code: c.code, type: c.type, value: c.value, min_total: c.min_total });
});

/* ---------------- التصدير والخصوصية ---------------- */
api.get('/export', ownerOnly, (req, res) => {
  res.attachment(`store-${req.tenant.slug}-${new Date().toISOString().slice(0, 10)}.json`).type('application/json');
  res.send(JSON.stringify(exportTenantData(), null, 2));
});
api.post('/wipe-data', ownerOnly, async (req, res) => {
  if (req.body?.confirm !== 'DELETE') return res.status(400).json({ error: 'اكتب DELETE للتأكيد' });
  const u = auth.login(req.auth.user.email, req.body?.password || '');
  if (!u) return res.status(401).json({ error: 'الباسورد غلط' });
  req.body?.all ? wipeAllTenantData() : wipeCustomerData();
  res.json({ ok: true });
});

/* ---------------- مفاتيح API للعملاء ---------------- */
api.get('/keys', ownerOnly, (req, res) => res.json(listApiKeys(req.tenant.id)));
api.post('/keys', ownerOnly, (req, res) => { const k = createApiKey(req.tenant.id, req.body?.name); res.json(k); });
api.delete('/keys/:id', ownerOnly, (req, res) => { revokeApiKey(req.tenant.id, Number(req.params.id)); res.json({ ok: true }); });

/* ---------------- تجربة البوت (المحاكي) ---------------- */
api.post('/sim/message', (req, res) => {
  const session = String(req.body.session || 'default').replace(/[^\w-]/g, '').slice(0, 40) || 'default';
  const conv = findOrCreateConversation('simulator', session, `تجربة (${session})`);
  const atts = req.body.image ? [{ type: 'image', local: path.basename(req.body.image) }] : [];
  const text = String(req.body.text || '').trim();
  if (!text && !atts.length) return res.status(400).json({ error: 'اكتب رسالة' });
  addMessage(conv.id, { direction: 'in', sender: 'customer', text, attachments: atts, external_id: null });
  saveConversation(conv.id, { bot_paused: 0, paused_until: 0 });
  track({ messages_in: 1 });
  enqueueReply(conv.id, 200);
  res.json({ conversation_id: conv.id });
});
api.post('/sim/upload', rawBody, (req, res) => {
  const ext = path.extname(safeName(req.query.name)).toLowerCase();
  if (!['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext)) return res.status(400).json({ error: 'صور بس' });
  const name = `${crypto.randomUUID()}${ext}`;
  fs.writeFileSync(path.join(inboundDir(), name), req.body);
  res.json({ file: name });
});
api.post('/sim/reset', (req, res) => {
  const session = String(req.body.session || 'default').replace(/[^\w-]/g, '');
  const c = q.get(`SELECT id FROM conversations WHERE channel='simulator' AND external_id=?`, session);
  if (c) deleteConversation(c.id);
  res.json({ ok: true });
});
api.get('/prompt-preview', (req, res) => {
  const conv = findOrCreateConversation('simulator', 'preview', 'معاينة');
  const admin = isAdminView(req);
  const { stable, dynamic, mode } = buildSystem(conv, String(req.query.q || ''), { redact: !admin });
  res.json({ prompt: `${stable}\n\n${dynamic}`, mode: mode.name, ...(admin ? { provider: providerName() } : {}) });
});

/* ---------------- الأوردرات ---------------- */
api.get('/orders', (req, res) => res.json(listOrders({ status: req.query.status, search: req.query.q })));
api.get('/orders/export.csv', (req, res) => { res.type('text/csv; charset=utf-8').attachment('orders.csv').send(ordersToCsv(listOrders({ status: req.query.status, limit: 5000 }))); });
api.get('/orders/export.xlsx', async (req, res) => { res.attachment('orders.xlsx').type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(await ordersToXlsx(listOrders({ status: req.query.status, limit: 5000 }))); });
api.get('/orders/:id', (req, res) => { const o = getOrder(req.params.id); o ? res.json(o) : res.status(404).json({ error: 'مش موجود' }); });
api.patch('/orders/:id', (req, res) => { const o = updateOrder(Number(req.params.id), req.body || {}); o ? res.json(o) : res.status(404).json({ error: 'مش موجود' }); });
api.post('/orders/:id/resend', (req, res) => { enqueue({ kind: 'order_export', payload: { order_id: Number(req.params.id) } }); res.json({ ok: true }); });
api.get('/orders/:id/refunds', (req, res) => res.json(listRefunds(Number(req.params.id))));
api.post('/orders/:id/refund', (req, res) => {
  try {
    const o = refundOrder(Number(req.params.id), { amount: req.body?.amount, reason: req.body?.reason, restock: req.body?.restock === true, actor: req.auth.user.email });
    o ? res.json(o) : res.status(404).json({ error: 'الأوردر مش موجود' });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
api.post('/orders/:id/ship', async (req, res) => {
  try {
    const o = getOrder(Number(req.params.id));
    if (!o) return res.status(404).json({ error: 'الأوردر مش موجود' });
    if (!o.address || !o.phone) return res.status(400).json({ error: 'الأوردر ناقص عنوان أو تليفون' });
    const s = await createShipment(o, { provider: req.body?.provider });
    const next = updateOrder(o.id, { tracking_number: s.tracking_number, shipping_company: s.provider, status: 'تم الشحن' });
    res.json({ order: next, tracking_url: s.tracking_url });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
api.get('/orders/:id/invoice', (req, res) => {
  const o = getOrder(Number(req.params.id));
  if (!o) return res.status(404).json({ error: 'الأوردر مش موجود' });
  res.type('text/html; charset=utf-8').send(orderInvoiceHtml(o));
});

/* ---------------- الأسئلة اللي ما اتجاوبتش ---------------- */
api.get('/unanswered', (req, res) => res.json(q.all(`SELECT u.*, c.display_name, c.channel, c.external_id FROM unanswered u LEFT JOIN conversations c ON c.id=u.conversation_id WHERE u.status=? ORDER BY u.id DESC LIMIT 200`, req.query.status || 'open')));
api.post('/unanswered/:id/answer', async (req, res) => {
  const u = q.get('SELECT * FROM unanswered WHERE id=?', req.params.id);
  const answer = String(req.body.answer || '').trim();
  if (!u || !answer) return res.status(400).json({ error: 'اكتب الإجابة' });
  q.run(`UPDATE unanswered SET status='answered', answer=? WHERE id=?`, answer, u.id);
  let knowledgeId = null;
  if (req.body.save !== false) knowledgeId = learn(req.body.question || u.question, answer, { explicit: true });
  if (req.body.send !== false && u.conversation_id) {
    const c = getConversation(u.conversation_id);
    if (c) {
      const lastIn = q.get(`SELECT MAX(id) AS id FROM messages WHERE conversation_id=? AND direction='in'`, c.id).id || 0;
      saveConversation(c.id, { needs_human: 0, state: { ...c.state, replied_upto: Math.max(lastIn, c.state.replied_upto || 0) } });
      await deliver(c.id, { text: answer, sender: 'human' });
    }
  }
  res.json({ ok: true, knowledge_id: knowledgeId });
});
api.post('/unanswered/:id/dismiss', (req, res) => { q.run(`UPDATE unanswered SET status='dismissed' WHERE id=?`, req.params.id); res.json({ ok: true }); });

/* ---------------- نظرة عامة / صحة / لوجات / قنوات ---------------- */
api.get('/overview', (req, res) => {
  const day = new Date(); day.setHours(0, 0, 0, 0);
  res.json({
    orders_today: q.get('SELECT COUNT(*) AS n FROM orders WHERE created_at>=?', day.getTime()).n,
    sales_today: q.get('SELECT COALESCE(SUM(total),0) AS n FROM orders WHERE created_at>=? AND status<>?', day.getTime(), 'ملغي').n,
    new_orders: q.get('SELECT COUNT(*) AS n FROM orders WHERE status=?', getSetting('orders.default_status')).n,
    needs_human: q.get('SELECT COUNT(*) AS n FROM conversations WHERE needs_human=1').n,
    open_questions: q.get(`SELECT COUNT(*) AS n FROM unanswered WHERE status='open'`).n,
    pending_knowledge: q.get(`SELECT COUNT(*) AS n FROM knowledge WHERE status='pending'`).n,
    products: q.get('SELECT COUNT(*) AS n FROM products WHERE active=1').n,
  });
});
api.get('/health', (req, res) => {
  const st = getSettings();
  const ch = (k) => ({ enabled: Boolean(st.channels[k].enabled), configured: Boolean(st.channels[k].page_access_token || st.channels[k].access_token) });
  const base = {
    ok: true,
    channels: { messenger: ch('messenger'), instagram: ch('instagram'), whatsapp: { ...ch('whatsapp'), configured: Boolean(st.channels.whatsapp.access_token && st.channels.whatsapp.phone_number_id) } },
    webhook_signature_check: Boolean(st.channels.app_secret),
    failed_messages: q.get(`SELECT COUNT(*) AS n FROM messages WHERE status='failed'`).n,
    queue_pending: queueStats().pending,
    bot_enabled: Boolean(st.bot.enabled), status: req.tenant.status,
  };
  if (!isAdminView(req)) return res.json(base); // العميل ما يشوفش المشغّل/الموديل/الأخطاء الداخلية
  res.json({ ...base, uptime_s: Math.round(process.uptime()), provider: providerName(), model: getPlatformSettings().ai.model, queue: queueStats(), recent_errors: q.all(`SELECT * FROM logs WHERE level IN ('error','warn') ORDER BY id DESC LIMIT 30`) });
});
api.get('/logs', (req, res) => (isAdminView(req) ? res.json(q.all('SELECT * FROM logs ORDER BY id DESC LIMIT 200')) : res.status(403).json({ error: 'غير مصرّح' })));
api.get('/channels/info', (req, res) => {
  const ps = getPlatformSettings();
  const base = String(ps.public_url || getSetting('channels.public_base_url') || '').replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;
  res.json({ webhook_url: `${base}/webhooks/meta/${req.tenant.slug}`, verify_code: getSetting('channels.verify_code'), base_is_public: Boolean(ps.public_url || getSetting('channels.public_base_url')), platform_manages_url: Boolean(ps.public_url) });
});
/* ربط القنوات بزرار: التوكنات المحفوظة (الطويلة وتوكنات الصفحات) بتفضل على السيرفر */
api.get('/connect/info', (req, res) => res.json(connect.connectInfo()));
const wrap = (fn) => async (req, res) => { try { res.json(await fn(req)); } catch (e) { res.status(400).json({ error: e.message }); } };
api.post('/connect/pages', wrap((req) => connect.pagesFromLogin(String(req.body?.access_token || ''))));
api.post('/connect/page', wrap((req) => connect.connectPage({ ticket: req.body?.ticket, page_id: req.body?.page_id, with_instagram: req.body?.with_instagram !== false })));
api.post('/connect/whatsapp', wrap((req) => connect.connectWhatsapp(req.body || {})));
api.post('/connect/whatsapp/register', wrap((req) => connect.registerWhatsapp(req.body || {})));
api.post('/connect/disconnect', wrap((req) => { connect.disconnect(String(req.body?.channel || '')); return { ok: true }; }));

api.post('/channels/:name/test', async (req, res) => res.json(await testChannel(req.params.name)));
api.post('/channels/messenger-profile', async (req, res) => {
  try { res.json(await syncMessengerProfile()); } catch (e) { res.status(400).json({ error: e.message }); }
});

/* ---------------- أحداث لحظية (SSE) ---------------- */
api.get('/events', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  const tid = req.auth.tenantId;
  const admin = isAdminView(req);
  const send = (e) => { if (e.tenantId !== tid) return; res.write(`data: ${JSON.stringify({ type: e.type, data: e.data, at: e.at })}\n\n`); void admin; };
  bus.on('event', send);
  const ka = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { bus.off('event', send); clearInterval(ka); });
});

api.use((err, req, res, next) => { res.status(500).json({ error: err.message }); }); // eslint-disable-line no-unused-vars
