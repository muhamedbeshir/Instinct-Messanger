import './helpers.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp, registerJobs } from '../src/server.js';
import { startWorker, stopWorker, drain } from '../src/queue.js';
import { createUser } from '../src/auth.js';
import { setPlatformSettings, getPlatformSettings } from '../src/platform.js';
import { runInTenant } from '../src/tenancy.js';
import { q, updateSettings } from '../src/db.js';
import { findOrCreateConversation, addMessage } from '../src/conversations.js';
import { evaluate, runMonitor, monitorSnapshot } from '../src/monitor.js';

const calls = []; let wamid = 0;
const fake = http.createServer(async (req, res) => {
  let raw = ''; for await (const c of req) raw += c;
  const u = new URL(req.url, 'http://x');
  calls.push({ method: req.method, path: u.pathname, query: u.search, body: raw ? JSON.parse(raw) : null, auth: req.headers.authorization });
  const send = (o, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/v25.0/WABA1/message_templates' && req.method === 'POST') return send({ id: 'T1', status: 'PENDING', category: 'MARKETING' });
  if (u.pathname === '/v25.0/WABA1/message_templates' && req.method === 'GET') return send({ data: [{ id: 'T1', name: 'order_update', language: 'ar', status: 'APPROVED', category: 'UTILITY', components: [{ type: 'BODY', text: 'أهلاً {{1}}' }] }] });
  if (u.pathname === '/v25.0/WABA1/message_templates' && req.method === 'DELETE') return send({ success: true });
  if (u.pathname === '/v25.0/PN1/messages') return send({ messages: [{ id: `wamid.${++wamid}` }] });
  send({ error: { message: 'unexpected ' + u.pathname } }, 404);
});

let server; let base; let tenantId; let convId;
class Client {
  constructor() { this.cookie = ''; }
  async call(method, path, body) {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: this.cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const t = res.headers.get('content-type') || '';
    return { status: res.status, data: t.includes('json') ? await res.json() : await res.text() };
  }
  get = (p) => this.call('GET', p); post = (p, b) => this.call('POST', p, b ?? {}); del = (p) => this.call('DELETE', p);
}
const O = new Client();

before(async () => {
  await new Promise((r) => fake.listen(0, r));
  process.env.META_GRAPH_BASE = `http://127.0.0.1:${fake.address().port}`;
  registerJobs(); startWorker();
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}`;
  setPlatformSettings({ ai: { provider: 'mock' } });
  createUser({ email: 'root@wa.test', role: 'superadmin', password: 'rootpass123' });
  const su = new Client(); await su.post('/api/auth/login', { email: 'root@wa.test', password: 'rootpass123' });
  const t = await su.post('/api/admin/tenants', { name: 'متجر واتساب', owner_email: 'wa@test.local', owner_password: 'wa-pass-123', plan_slug: 'trial' });
  tenantId = t.data.id ?? t.data.tenant?.id;
  assert.equal((await O.post('/api/auth/login', { email: 'wa@test.local', password: 'wa-pass-123' })).status, 200);
  runInTenant(tenantId, () => {
    updateSettings({ channels: { whatsapp: { enabled: true, access_token: 'wa-token', phone_number_id: 'PN1', waba_id: 'WABA1' } } });
    const c = findOrCreateConversation('whatsapp', '201000000000', 'عميل واتساب');
    convId = c.id;
    addMessage(c.id, { direction: 'in', sender: 'customer', text: 'عايز عرض' });
  });
});
after(() => { stopWorker(); server.close(); fake.close(); });

test('قوالب واتساب: إنشاء محلي، مزامنة من ميتا، وإرسال برّه 24 ساعة', async () => {
  const c = await O.post('/api/whatsapp/templates', { name: 'order_update', language: 'ar', category: 'UTILITY', body: 'أهلاً {{1}}' });
  assert.equal(c.status, 200, JSON.stringify(c.data));
  assert.equal(c.data.name, 'order_update');
  const sync = await O.post('/api/whatsapp/templates/sync');
  assert.equal(sync.status, 200); assert.equal(sync.data.synced, 1);
  const list = await O.get('/api/whatsapp/templates');
  assert.equal(list.data[0].status, 'APPROVED'); assert.equal(list.data[0].params, 1);

  const send = await O.post(`/api/conversations/${convId}/template`, { name: 'order_update', language: 'ar', params: ['أحمد'] });
  assert.equal(send.status, 200, JSON.stringify(send.data));
  const sent = calls.find((x) => x.path === '/v25.0/PN1/messages');
  assert.equal(sent.body.type, 'template'); assert.equal(sent.body.template.name, 'order_update');
  assert.deepEqual(sent.body.template.components[0].parameters[0], { type: 'text', text: 'أحمد' });
  runInTenant(tenantId, () => {
    const m = q.get(`SELECT * FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT 1`, convId);
    assert.equal(m.status, 'sent');
    assert.equal(JSON.parse(m.meta).template.name, 'order_update');
  });
});

test('حملة قالب واتساب: تظهر في الجمهور وتتبعت بالقالب', async () => {
  const aud = await O.get('/api/campaigns');
  assert.equal(aud.status, 200);
  assert.ok(aud.data.audience_template.total >= 1, JSON.stringify(aud.data.audience_template));
  assert.ok(aud.data.templates.some((t) => t.name === 'order_update'));
  calls.length = 0;
  const camp = await O.post('/api/campaigns', { kind: 'template', template: { name: 'order_update', language: 'ar', params: ['سارة'] } });
  assert.equal(camp.status, 200, JSON.stringify(camp.data));
  await drain();
  const sent = calls.find((x) => x.path === '/v25.0/PN1/messages');
  assert.ok(sent, 'القالب ما اتبعتش');
  assert.deepEqual(sent.body.template.components[0].parameters[0], { type: 'text', text: 'سارة' });
});

test('المراقبة: تجميع الحالة، اكتشاف التأخير، وتسجيل الفحص', async () => {
  const issues = evaluate({ ai: { key_set: true }, oldest_pending_ms: 60 * 60000, pending: 3, failed_jobs: 9, failed_messages: 7, disk: { used_pct: 95, free_gb: 1 }, errors_hour: 30 });
  const keys = issues.map((i) => i.key);
  assert.ok(keys.includes('queue_backlog')); assert.ok(keys.includes('failed_jobs')); assert.ok(keys.includes('failed_messages')); assert.ok(keys.includes('disk')); assert.ok(keys.includes('errors'));
  setPlatformSettings({ monitor: { enabled: true, failed_jobs: 5, failed_messages: 5, queue_minutes: 15, disk_percent: 90, error_alerts_per_hour: 20 } });
  const r = await runMonitor({ force: true });
  assert.equal(typeof r.status.tenants.total, 'number');
  assert.ok(Array.isArray(r.issues));
  const snap = monitorSnapshot();
  assert.ok(snap.status && snap.status.at);
  assert.ok(getPlatformSettings().monitor.enabled);
});
