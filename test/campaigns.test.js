import './helpers.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

/** سيرفر Graph API مزيّف: بيسجّل طلبات الإرسال، و`failNext` بيوقّع العدد ده من الطلبات */
const sends = []; let failNext = 0; let mid = 0; // رقم الرسالة ما بيتكررش حتى لو sends اتفضّت
const fake = http.createServer(async (req, res) => {
  let raw = ''; for await (const chunk of req) raw += chunk;
  const fail = failNext > 0; if (fail) failNext--;
  sends.push({ path: new URL(req.url, 'http://x').pathname, body: JSON.parse(raw || '{}') });
  res.writeHead(fail ? 400 : 200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(fail ? { error: { message: 'temporary' } } : { message_id: `m.${++mid}`, messages: [{ id: `w.${mid}` }] }));
});

class Client {
  constructor() { this.cookie = ''; }
  async call(method, path, body) {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: this.cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json() };
  }
  get = (p) => this.call('GET', p); post = (p, b) => this.call('POST', p, b ?? {});
}
let server; let base; let tid;
let db; let conv; let queue; let platform; let tenancy; let meta;
const OWNER = new Client(); const STAFF = new Client();
const HOUR = 3600 * 1000;
const inShop = (fn) => tenancy.runInTenant(tid, fn);

before(async () => {
  await new Promise((r) => fake.listen(0, r));
  process.env.META_GRAPH_BASE = `http://127.0.0.1:${fake.address().port}`;
  const { createApp, registerJobs } = await import('../src/server.js');
  db = await import('../src/db.js'); conv = await import('../src/conversations.js'); queue = await import('../src/queue.js');
  platform = await import('../src/platform.js'); tenancy = await import('../src/tenancy.js'); meta = await import('../src/channels/meta.js');
  registerJobs();
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}`;
  await OWNER.post('/api/auth/signup', { businessName: 'متجر الحملة', email: 'owner@camp.test', password: 'password-c1' });
  tid = platform.pq.get('SELECT id FROM tenants ORDER BY id DESC').id;
  await OWNER.post('/api/team', { email: 'staff@camp.test', name: 'موظف', password: 'staff-pass-1' });
  await STAFF.post('/api/auth/login', { email: 'staff@camp.test', password: 'staff-pass-1' });
  inShop(() => db.updateSettings({ channels: {
    messenger: { enabled: true, page_access_token: 'page-token' }, whatsapp: { enabled: true, access_token: 'wa-token', phone_number_id: 'PN1' }, instagram: { enabled: false },
  } }));
});
after(() => { server.close(); fake.close(); });

/** عميل بعت رسالة من `hoursAgo` ساعة */
function customer(channel, id, hoursAgo = 1, patch = {}) {
  return inShop(() => {
    const c = conv.findOrCreateConversation(channel, id, id);
    conv.addMessage(c.id, { direction: 'in', sender: 'customer', text: 'بكام؟' });
    db.q.run('UPDATE messages SET created_at=? WHERE conversation_id=?', Date.now() - hoursAgo * HOUR, c.id);
    if (Object.keys(patch).length) conv.saveConversation(c.id, patch);
    return c.id;
  });
}

test('الجمهور: بس اللي كلّمونا خلال 23 ساعة، على قناة متوصلة ومش مستنيين موظف', async () => {
  customer('messenger', 'fresh-m'); customer('whatsapp', '201000000001', 22);
  customer('messenger', 'old', 23.5); customer('messenger', 'very-old', 200);
  customer('messenger', 'waiting', 1, { needs_human: 1 }); customer('messenger', 'paused', 1, { bot_paused: 1 });
  customer('instagram', 'ig-off'); customer('simulator', 'sim');
  const buyer = customer('messenger', 'buyer');
  inShop(() => db.q.run(`INSERT INTO orders(number, conversation_id, created_at, updated_at) VALUES('T-1', ?, ?, ?)`, buyer, Date.now(), Date.now()));
  const r = (await OWNER.get('/api/campaigns')).data;
  assert.deepEqual(r.audience, { total: 3, channels: { messenger: 2, whatsapp: 1 } });
  assert.deepEqual(r.audience_no_orders, { total: 2, channels: { messenger: 1, whatsapp: 1 } });
});

test('الموظف ممنوع، والرسالة الفاضية أو الطويلة مرفوضة', async () => {
  assert.equal((await STAFF.get('/api/campaigns')).status, 403);
  assert.equal((await STAFF.post('/api/campaigns', { text: 'عرض' })).status, 403);
  assert.equal((await OWNER.post('/api/campaigns', { text: '  ' })).status, 400);
  assert.equal((await OWNER.post('/api/campaigns', { text: 'ا'.repeat(901) })).status, 400);
  assert.equal(sends.length, 0);
});

test('الإرسال: UPDATE على ماسنجر حتى بعد إعادة المحاولة، والبوت ما بيسكتش، ومفيش تكرار', async () => {
  failNext = 1;
  const r = await OWNER.post('/api/campaigns', { text: 'خصم 10% النهارده', only_no_orders: true });
  assert.equal(r.status, 200); assert.equal(r.data.total, 2);
  // ضغطة تانية قبل ما الطابور يخلص: مفيش حد يتبعتله مرتين
  assert.equal((await OWNER.post('/api/campaigns', { text: 'تاني', only_no_orders: true })).status, 400);
  await queue.drain();
  const messenger = sends.filter((s) => s.body.recipient);
  assert.equal(messenger.length, 2); // فشل مرة واتعاد
  assert.ok(messenger.every((s) => s.body.messaging_type === 'UPDATE' && s.body.recipient.id === 'fresh-m' && s.body.message.text === 'خصم 10% النهارده'));
  const wa = sends.filter((s) => s.path.endsWith('/PN1/messages'));
  assert.equal(wa.length, 1); assert.equal(wa[0].body.to, '201000000001');
  const [c] = (await OWNER.get('/api/campaigns')).data.campaigns;
  assert.deepEqual([c.sent, c.failed, c.queued, c.skipped], [2, 0, 0, 0]);

  // ميتا بترجّع رسالتنا كـ echo: ما تتحسبش رد موظف
  await inShop(() => meta.handleWebhook({ object: 'page', entry: [{ messaging: [{ sender: { id: 'PAGE' }, recipient: { id: 'fresh-m' }, message: { mid: 'echo.1', text: 'خصم 10% النهارده', is_echo: true } }] }] }));
  const row = inShop(() => db.q.get(`SELECT * FROM conversations WHERE external_id='fresh-m'`));
  assert.equal(row.paused_until, 0); assert.equal(row.bot_paused, 0);
  assert.equal(inShop(() => db.q.get(`SELECT COUNT(*) AS n FROM messages WHERE conversation_id=? AND direction='out'`, row.id)).n, 1);

  // نفس اليوم: اللي وصلهم خارج الجمهور، فاضل اللي طلب أوردر بس
  const after1 = (await OWNER.get('/api/campaigns')).data;
  assert.equal(after1.audience.total, 1); assert.equal(after1.audience_no_orders.total, 0);
});

test('الرد على العميل لسه RESPONSE', async () => {
  const id = inShop(() => db.q.get(`SELECT id FROM conversations WHERE external_id='buyer'`)).id;
  sends.length = 0;
  await OWNER.post(`/api/conversations/${id}/send`, { text: 'أهلاً' });
  assert.equal(sends[0].body.messaging_type, 'RESPONSE');
});

test('إعادة الفحص ساعة الإرسال: اللي مدته خلصت أو الاشتراك انتهى ما بيتبعتلوش', async () => {
  const late = customer('messenger', 'late'); customer('messenger', 'late-2');
  sends.length = 0;
  const r = await OWNER.post('/api/campaigns', { text: 'عرض متأخر' });
  assert.equal(r.status, 200);
  const total = r.data.total;
  // قبل ما الطابور يوصلهم: واحد عدّت مدته
  inShop(() => db.q.run(`UPDATE messages SET created_at=? WHERE conversation_id=? AND direction='in'`, Date.now() - 24 * HOUR, late));
  await queue.drain();
  assert.equal(sends.some((s) => s.body.recipient?.id === 'late'), false);
  assert.equal(sends.length, total - 1);
  const [c] = (await OWNER.get('/api/campaigns')).data.campaigns;
  assert.deepEqual([c.sent, c.skipped], [total - 1, 1]);

  customer('messenger', 'after-expiry'); sends.length = 0;
  assert.equal((await OWNER.post('/api/campaigns', { text: 'مش هتوصل' })).status, 200);
  platform.pq.run('UPDATE tenants SET trial_ends=? WHERE id=?', Date.now() - 30 * 24 * HOUR, tid); platform.invalidateTenant(tid);
  await queue.drain();
  assert.equal(sends.length, 0);
  assert.equal((await OWNER.post('/api/campaigns', { text: 'ولا دي' })).status, 402);
});
