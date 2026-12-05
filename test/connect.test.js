import './helpers.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { DEFAULT_GRAPH_VERSION } from '../src/channels/graph.js';

/** سيرفر Graph API مزيّف: بيسجّل الطلبات ويرد زي ميتا (تبديل الكود، الصفحات، الاشتراك في الـ webhook) */
const calls = [];
const subscribeBodies = []; // جسم طلبات subscribed_apps (فيه عنوان الـ webhook اللي بنبعته لميتا)
const pageListAuth = []; // التوكن اللي طلبنا بيه الصفحات (لازم يكون الطويل)
const sends = []; let failSend = false; // طلبات Send API
const phonesOf = { WABA1: ['PN1'], WABA2: ['PN2'], WABA3: ['PN1'], W2: ['PN1'] }; // أرقام كل حساب واتساب
const registers = []; // طلبات تفعيل الرقم
const expiryOf = {}; // expires_at (بالثواني) لكل توكن، 0 = ما بينتهيش
const fake = http.createServer(async (req, res) => {
  let raw = ''; for await (const chunk of req) raw += chunk;
  const url = new URL(req.url, 'http://x'); calls.push(`${req.method} ${url.pathname}${url.search}`);
  const send = (obj, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (url.pathname.endsWith('/me/messages')) {
    sends.push({ type: req.headers['content-type'] || '', auth: req.headers.authorization, raw });
    return failSend ? send({ error: { message: '(#100) Upload failed' } }, 400) : send({ message_id: `m.out.${sends.length}` });
  }
  if (url.pathname.endsWith('/debug_token')) {
    if (req.headers.authorization !== 'Bearer 1234|app-secret') return send({ error: { message: 'bad app token' } }, 400);
    const t = url.searchParams.get('input_token');
    const granular_scopes = t === 'biz' ? [{ scope: 'pages_show_list', target_ids: ['PG1', 'PGBIZ', 'PGNO'] }, { scope: 'pages_messaging', target_ids: ['PGBIZ'] }, { scope: 'instagram_basic', target_ids: ['IG9'] }] : undefined;
    return send({ data: { is_valid: t !== 'bad', app_id: t === 'other-app' ? '999' : '1234', expires_at: expiryOf[t] ?? 0, granular_scopes } });
  }
  if (url.pathname.endsWith('/oauth/access_token')) {
    const code = url.searchParams.get('code');
    if (url.searchParams.get('client_secret') !== 'app-secret') return send({ error: { message: 'bad secret' } }, 400);
    const old = url.searchParams.get('fb_exchange_token');
    if (url.searchParams.get('set_token_expires_in_60_days') === 'true') return old.includes('stuck') ? send({ error: { message: 'cannot refresh' } }, 400) : send({ access_token: `new-${old}`, expires_in: 5184000 });
    if (url.searchParams.get('grant_type') === 'fb_exchange_token') return send({ access_token: `long-${old}` });
    return code === 'bad' ? send({ error: { message: 'Invalid verification code' } }, 400) : send({ access_token: `tok-${code}` });
  }
  if (url.pathname.endsWith('/me/accounts')) {
    pageListAuth.push(req.headers.authorization);
    if (req.headers.authorization === 'Bearer long-biz') {
      return url.searchParams.get('after') === 'c1'
        ? send({ data: [{ id: 'PG4', name: 'تانية صفحة', access_token: 't4' }], paging: { cursors: { after: 'c2' } } })
        : send({ data: [{ id: 'PG1', name: 'أول صفحة', access_token: 't1' }], paging: { cursors: { after: 'c1' }, next: 'https://graph.example/next' } });
    }
    return send({ data: [{ id: 'PG1', name: 'صفحة الأناقة', access_token: 'page-token-1', instagram_business_account: { id: 'IG1', username: 'elegance_eg' } }, { id: 'PG2', name: 'صفحة تانية', access_token: 'page-token-2' }] });
  }
  if (url.pathname.endsWith('/PGBIZ')) return send({ id: 'PGBIZ', name: 'صفحة البيزنس', access_token: 'page-token-biz' });
  if (url.pathname.endsWith('/PGNO')) return send({ error: { message: '(#10) needs business_management' } }, 400);
  if (url.pathname.endsWith('/phone_numbers')) return send({ data: (phonesOf[url.pathname.split('/').at(-2)] || []).map((id) => ({ id })) });
  if (url.pathname.endsWith('/register')) {
    const body = JSON.parse(raw);
    registers.push({ path: url.pathname, auth: req.headers.authorization, body });
    const code = { '000000': 133005, 111111: 133016 }[body.pin];
    return code ? send({ error: { message: `(#${code}) register failed`, code } }, 400) : send({ success: true });
  }
  if (url.pathname.endsWith('/subscribed_apps')) {
    subscribeBodies.push({ path: url.pathname, body: raw ? JSON.parse(raw) : null });
    return send({ success: true });
  }
  send({ error: { message: 'unexpected ' + url.pathname } }, 404);
});

let server; let base;
class Client {
  constructor() { this.cookie = ''; }
  async call(method, path, body, headers = {}) {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: this.cookie, ...headers }, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
    const sc = res.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, data: type.includes('json') ? await res.json() : await res.text() };
  }
  get = (p) => this.call('GET', p); post = (p, b) => this.call('POST', p, b ?? {});
}
const A = new Client(); const B = new Client(); const SA = new Client();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sign = (body) => 'sha256=' + crypto.createHmac('sha256', 'app-secret').update(body).digest('hex');

before(async () => {
  await new Promise((r) => fake.listen(0, r));
  process.env.META_GRAPH_BASE = `http://127.0.0.1:${fake.address().port}`;
  const { createApp, registerJobs } = await import('../src/server.js');
  const { createUser } = await import('../src/auth.js');
  const { setPlatformSettings } = await import('../src/platform.js');
  registerJobs();
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}`;
  createUser({ email: 'root@platform.test', role: 'superadmin', password: 'rootpass123' });
  setPlatformSettings({ ai: { provider: 'mock' } });
  const { listPlans, savePlan } = await import('../src/platform.js');
  const trial = listPlans().find((p) => p.slug === 'trial'); savePlan({ ...trial, limits: { ...trial.limits, channels: 3 } }, trial.id);
  await SA.post('/api/auth/login', { email: 'root@platform.test', password: 'rootpass123' });
  await A.post('/api/auth/signup', { businessName: 'متجر أ', email: 'a@c.test', password: 'password-a1' });
  await B.post('/api/auth/signup', { businessName: 'متجر ب', email: 'b@c.test', password: 'password-b1' });
});
after(() => { server.close(); fake.close(); });

test('الربط السريع مقفول لحد ما الأدمن يضبط تطبيق ميتا، وإعدادات ميتا مخفية عن العميل', async () => {
  assert.equal((await A.get('/api/connect/info')).data.available, false);
  assert.equal((await A.post('/api/connect/pages', { access_token: 'x' })).status, 400);
  assert.equal((await SA.call('PUT', '/api/admin/settings', { meta: { app_id: '1234', app_secret: 'app-secret', config_id_whatsapp: 'cfgW', config_id_messenger: 'cfgM' } })).status, 200);
  const info = (await A.get('/api/connect/info')).data;
  assert.equal(info.available, true); assert.equal(info.app_id, '1234'); assert.equal(info.config_id_whatsapp, 'cfgW');
  assert.equal(JSON.stringify(info).includes('app-secret'), false); // السر ما بيوصلش للعميل
  const admin = (await SA.get('/api/admin/settings')).data;
  assert.equal(admin.meta.app_secret, '__set__'); assert.ok(admin.meta.verify_code);
  await SA.call('PUT', '/api/admin/settings', admin); // حفظ بدون تغيير ما يمسحش السر
  assert.equal((await A.get('/api/connect/info')).data.available, true);
});

test('ماسنجر + إنستجرام: توكن المستخدم ← صفحات ← ربط، وتوكنات الصفحات ما بتوصلش للمتصفح', async () => {
  for (const access_token of ['', 'bad', 'other-app']) assert.equal((await A.post('/api/connect/pages', { access_token })).status, 400);
  assert.equal(pageListAuth.length, 0); // توكن باطل أو تبع تطبيق تاني ما بيوصلش لقائمة الصفحات
  const pg = (await A.post('/api/connect/pages', { access_token: 'u1' })).data;
  assert.deepEqual(pageListAuth, ['Bearer long-u1']); // الصفحات بالتوكن الطويل، فتوكناتها ما بتنتهيش بعد ساعة
  assert.equal(JSON.stringify(pg).includes('long-u1'), false);
  assert.equal(pg.pages.length, 2); assert.equal(pg.pages[0].instagram.username, 'elegance_eg');
  assert.equal(JSON.stringify(pg).includes('page-token'), false);
  assert.equal((await B.post('/api/connect/page', { ticket: pg.ticket, page_id: 'PG1' })).status, 400); // تذكرة متجر تاني ممنوعة
  const r = await A.post('/api/connect/page', { ticket: pg.ticket, page_id: 'PG1' });
  assert.equal(r.status, 200); assert.equal(r.data.messenger, 'صفحة الأناقة'); assert.equal(r.data.instagram, 'elegance_eg');
  assert.ok(calls.some((c) => c.startsWith(`POST /${DEFAULT_GRAPH_VERSION}/PG1/subscribed_apps`) && c.includes('messages')));
  const links = (await A.get('/api/connect/info')).data.links.map((l) => l.channel).sort();
  assert.deepEqual(links, ['instagram', 'messenger']);
  const st = (await A.get('/api/settings')).data.channels;
  assert.equal(st.messenger.enabled, true); assert.equal(st.messenger.page_access_token, '__set__'); // مخفي حتى عن العميل نفسه
  assert.equal((await A.post('/api/connect/page', { ticket: pg.ticket, page_id: 'PG1' })).status, 400); // التذكرة اتحرقت
});

test('كل الصفحات: بتتجمع من كل صفحات القايمة، واللي وافق عليها ومش فيها بتتجاب برقمها', async () => {
  const before = calls.length;
  const r = await B.post('/api/connect/pages', { access_token: 'biz' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.pages.map((p) => p.id), ['PG1', 'PG4', 'PGBIZ']); // PGNO ميتا رفضتها، والباقي ما بيقعش
  assert.equal(JSON.stringify(r.data).includes('page-token'), false);
  const asked = calls.slice(before).map((c) => c.split('?')[0].split('/').at(-1));
  assert.equal(asked.includes('IG9'), false); // أرقام إنستجرام مش صفحات
  assert.equal(asked.filter((x) => x === 'PGBIZ').length, 1);
});

test('نفس الصفحة ما تتربطش بمتجرين (مفيش خطف)', async () => {
  const pg = (await B.post('/api/connect/pages', { access_token: 'u2' })).data;
  const r = await B.post('/api/connect/page', { ticket: pg.ticket, page_id: 'PG1' });
  assert.equal(r.status, 400); assert.match(r.data.error, /متجر تاني/);
  assert.equal((await B.get('/api/connect/info')).data.links.length, 0);
});

test('واتساب: من غير رابط عام https الربط بيترفض قبل ما نكلّم ميتا (عشان الرسايل ما تروحش لعنوان التطبيق الأساسي)', async () => {
  for (const public_url of ['', 'http://bot.example.test']) {
    await SA.call('PUT', '/api/admin/settings', { public_url });
    const before = calls.length;
    const r = await A.post('/api/connect/whatsapp', { code: 'w0', waba_id: 'WABA0', phone_number_id: 'PN0' });
    assert.equal(r.status, 400); assert.match(r.data.error, /https/);
    assert.equal(calls.length, before); // لا تبديل كود ولا اشتراك
    assert.equal((await A.get('/api/connect/info')).data.links.some((l) => l.channel === 'whatsapp'), false);
  }
  await SA.call('PUT', '/api/admin/settings', { public_url: 'https://bot.example.test/' });
});

test('واتساب: Embedded Signup ← تبديل الكود وربط الرقم والاشتراك', async () => {
  assert.equal((await A.post('/api/connect/whatsapp', { code: 'w1' })).status, 400); // بيانات ناقصة
  const r = await A.post('/api/connect/whatsapp', { code: 'w1', waba_id: 'WABA1', phone_number_id: 'PN1' });
  assert.equal(r.status, 200);
  assert.ok(calls.some((c) => c.startsWith(`POST /${DEFAULT_GRAPH_VERSION}/WABA1/subscribed_apps`)));
  // بنبعت لميتا عنوان البوت الخاص بالحساب ده، فعنوان التطبيق الأساسي ما بيتأثرش
  const { metaConfig } = await import('../src/platform.js');
  assert.deepEqual(subscribeBodies.find((s) => s.path.endsWith('/WABA1/subscribed_apps')).body,
    { override_callback_uri: 'https://bot.example.test/webhooks/meta', verify_token: metaConfig().verify_code });
  const taken = await B.post('/api/connect/whatsapp', { code: 'w2', waba_id: 'W2', phone_number_id: 'PN1' });
  assert.equal(taken.status, 400); assert.match(taken.data.error, /متجر تاني/); // الرقم مربوط بمتجر أ
  assert.equal((await B.post('/api/connect/whatsapp', { code: 'w2', waba_id: 'WABA2', phone_number_id: 'PN2' })).status, 200);
});

test('واتساب: رقم مش تبع الحساب المختار ما يتحجزش ولا يتعمل اشتراك', async () => {
  const subs = subscribeBodies.length;
  for (const [waba_id, phone_number_id] of [['WABA2', 'PN-OTHER'], ['WABA2/x', 'PN2']]) {
    assert.equal((await B.post('/api/connect/whatsapp', { code: 'w5', waba_id, phone_number_id })).status, 400);
  }
  assert.equal(subscribeBodies.length, subs);
  assert.equal((await B.get('/api/connect/info')).data.links.some((l) => l.external_id === 'PN-OTHER'), false);
});

test('واتساب: تفعيل الرقم (register) بالـ PIN، ومن غيره اللوحة بتقول إنه محتاج تفعيل', async () => {
  assert.equal((await A.get('/api/connect/info')).data.whatsapp.needs_register, true);
  const before = calls.length;
  assert.equal((await A.post('/api/connect/whatsapp/register', { pin: '12ab' })).status, 400);
  assert.equal(calls.length, before); // PIN شكله غلط: ما بنستهلكش محاولة عند ميتا
  for (const [pin, message] of [['000000', /الـ PIN غلط/], ['111111', /72 ساعة/]]) {
    const r = await A.post('/api/connect/whatsapp/register', { pin });
    assert.equal(r.status, 400); assert.match(r.data.error, message);
  }
  assert.equal((await A.get('/api/connect/info')).data.whatsapp.needs_register, true);
  assert.equal((await A.post('/api/connect/whatsapp/register', { pin: '482913' })).status, 200);
  assert.deepEqual(registers.at(-1), { path: `/${DEFAULT_GRAPH_VERSION}/PN1/register`, auth: 'Bearer tok-w1', body: { messaging_product: 'whatsapp', pin: '482913' } });
  assert.equal((await A.get('/api/connect/info')).data.whatsapp.needs_register, false);
  assert.equal(JSON.stringify((await A.get('/api/settings')).data).includes('482913'), false); // الـ PIN ما بيتحفظش
});

test('واتساب: الأرقام المحمية (PROTECTED_WHATSAPP_IDS) مرفوضة قبل أي طلب لميتا', async () => {
  process.env.PROTECTED_WHATSAPP_IDS = 'LIVEWABA, LIVEPN,PN1';
  try {
    const before = calls.length;
    for (const [waba_id, phone_number_id] of [['LIVEWABA', 'PN7'], ['WABA7', 'LIVEPN']]) {
      const r = await B.post('/api/connect/whatsapp', { code: 'w6', waba_id, phone_number_id });
      assert.equal(r.status, 400); assert.match(r.data.error, /محمي/);
    }
    const reg = await A.post('/api/connect/whatsapp/register', { pin: '482913' }); // رقم اتربط قبل ما يتحمي
    assert.equal(reg.status, 400); assert.match(reg.data.error, /محمي/);
    assert.equal(calls.length, before);
  } finally { delete process.env.PROTECTED_WHATSAPP_IDS; }
});

test('واتساب: توكن الـ 60 يوم بيتجدد قبل ما ينتهي، واللي ما بينتهيش ما بنلمسوش', async () => {
  const { runInTenant } = await import('../src/tenancy.js');
  const { getSetting, updateSettings } = await import('../src/db.js');
  const { pq } = await import('../src/platform.js');
  const { refreshWhatsappToken } = await import('../src/channels/connect.js');
  const tA = pq.get(`SELECT id FROM tenants WHERE name='متجر أ'`).id;
  const days = (n) => Math.floor(Date.now() / 1000) + n * 86400;
  const run = () => runInTenant(tA, async () => { await refreshWhatsappToken(); return { token: getSetting('channels.whatsapp.access_token'), expires: getSetting('channels.whatsapp.token_expires_at') }; });
  const exchanges = () => calls.filter((c) => c.includes('set_token_expires_in_60_days')).length;

  assert.deepEqual(await run(), { token: 'tok-w1', expires: 0 });
  expiryOf['tok-w1'] = days(40);
  assert.deepEqual(await run(), { token: 'tok-w1', expires: expiryOf['tok-w1'] * 1000 });
  assert.equal(exchanges(), 0);

  expiryOf['tok-w1'] = days(5); expiryOf['new-tok-w1'] = days(60);
  assert.deepEqual(await run(), { token: 'new-tok-w1', expires: expiryOf['new-tok-w1'] * 1000 });
  assert.equal((await A.get('/api/connect/info')).data.whatsapp.token_expires_at, expiryOf['new-tok-w1'] * 1000);

  // التجديد فشل: التوكن القديم يفضل شغال لحد ميعاده
  runInTenant(tA, () => updateSettings({ channels: { whatsapp: { access_token: 'stuck' } } }));
  expiryOf.stuck = days(5);
  assert.deepEqual(await run(), { token: 'stuck', expires: expiryOf.stuck * 1000 });
  assert.equal(exchanges(), 2);
});

test('الـ Webhook المركزي: بيوزّع على المتجر الصح، ويرفض التوقيع الغلط، ويتجاهل الحسابات غير المربوطة', async () => {
  const { runInTenant } = await import('../src/tenancy.js');
  const { q } = await import('../src/db.js');
  const { pq, metaConfig } = await import('../src/platform.js');
  const tA = pq.get(`SELECT id FROM tenants WHERE name='متجر أ'`).id; const tB = pq.get(`SELECT id FROM tenants WHERE name='متجر ب'`).id;
  for (const id of [tA, tB]) runInTenant(id, () => q.run(`INSERT OR REPLACE INTO settings(key,value) VALUES('bot','{"enabled":false}')`));
  const { getSettings } = await import('../src/db.js'); void getSettings;

  const raw = new Client();
  const vc = metaConfig().verify_code;
  assert.equal((await raw.get(`/webhooks/meta?hub.mode=subscribe&hub.verify_token=${vc}&hub.challenge=99`)).data, '99');
  assert.equal((await raw.get('/webhooks/meta?hub.mode=subscribe&hub.verify_token=bad&hub.challenge=99')).status, 403);

  const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: 'WABA1', changes: [
    { field: 'messages', value: { metadata: { phone_number_id: 'PN1' }, contacts: [{ wa_id: '201011111111', profile: { name: 'منى' } }], messages: [{ from: '201011111111', id: 'wamid.A', type: 'text', text: { body: 'مرحبا من أ' } }] } },
    { field: 'messages', value: { metadata: { phone_number_id: 'PN2' }, contacts: [{ wa_id: '201022222222', profile: { name: 'سارة' } }], messages: [{ from: '201022222222', id: 'wamid.B', type: 'text', text: { body: 'مرحبا من ب' } }] } },
    { field: 'messages', value: { metadata: { phone_number_id: 'UNKNOWN' }, messages: [{ from: '2010', id: 'wamid.C', type: 'text', text: { body: 'غريب' } }] } },
  ] }] });
  assert.equal((await raw.call('POST', '/webhooks/meta', body, { 'x-hub-signature-256': 'sha256=bad' })).status, 401);
  assert.equal((await raw.call('POST', '/webhooks/meta', body, { 'x-hub-signature-256': sign(body) })).status, 200);
  await sleep(500);
  const inA = runInTenant(tA, () => q.all(`SELECT text FROM messages`)).map((m) => m.text);
  const inB = runInTenant(tB, () => q.all(`SELECT text FROM messages`)).map((m) => m.text);
  assert.deepEqual(inA, ['مرحبا من أ']); assert.deepEqual(inB, ['مرحبا من ب']); // كل متجر شاف رسالته بس

  const fb = JSON.stringify({ object: 'page', entry: [{ id: 'PG1', messaging: [{ sender: { id: 'PSID1' }, recipient: { id: 'PG1' }, message: { mid: 'm.1', text: 'ماسنجر' } }] }] });
  assert.equal((await raw.call('POST', '/webhooks/meta', fb, { 'x-hub-signature-256': sign(fb) })).status, 200);
  await sleep(400);
  assert.ok(runInTenant(tA, () => q.get(`SELECT 1 FROM conversations WHERE channel='messenger' AND external_id='PSID1'`)));
});

test('صورة المنتج على ماسنجر بتترفع كملف، ولو فشلت نهائيًا البوت يقدر يبعتها تاني', async () => {
  const fs = await import('node:fs'); const path = await import('node:path');
  const { runInTenant, uploadDir } = await import('../src/tenancy.js');
  const { deliver } = await import('../src/channels/index.js');
  const { findOrCreateConversation, saveConversation, getConversation } = await import('../src/conversations.js');
  const { drain } = await import('../src/queue.js');
  const { q } = await import('../src/db.js');
  const { pq } = await import('../src/platform.js');
  const tA = pq.get(`SELECT id FROM tenants WHERE name='متجر أ'`).id;
  await runInTenant(tA, async () => {
    fs.writeFileSync(path.join(uploadDir(), 'shirt.png'), 'PNG-BYTES');
    const url = `/media/${tA}/shirt.png`;
    const conv = findOrCreateConversation('messenger', 'PSID-IMG', '');

    const [ok] = await deliver(conv.id, { images: [{ url, caption: 'تيشرت' }] });
    assert.equal(ok.ok, true);
    const s = sends.at(-1);
    assert.match(s.type, /^multipart\/form-data/); assert.equal(s.auth, 'Bearer page-token-1');
    for (const part of ['name="filedata"; filename="shirt.png"', 'Content-Type: image/png', 'PNG-BYTES', '{"id":"PSID-IMG"}']) assert.ok(s.raw.includes(part), part);
    assert.equal(s.raw.includes('/media/'), false); // مفيش رابط ميتا محتاجة تنزّله

    // صورة من رابط خارجي لسه بتتبعت بالرابط
    await deliver(conv.id, { images: [{ url: 'https://img.example.test/a.jpg' }] });
    assert.equal(JSON.parse(sends.at(-1).raw).message.attachment.payload.url, 'https://img.example.test/a.jpg');

    saveConversation(conv.id, { state: { sent_images: [`1|${url}`, '2|/media/x/other.png'] } });
    q.run(`INSERT OR REPLACE INTO settings(key,value) VALUES('bot','{"enabled":false,"max_attempts":1}')`);
    failSend = true;
    const [bad] = await deliver(conv.id, { images: [{ url }] });
    assert.equal(bad.ok, false);
    q.run(`UPDATE jobs SET run_at=0 WHERE kind='send' AND status='pending'`);
    await drain();
    failSend = false;
    assert.deepEqual(getConversation(conv.id).state.sent_images, ['2|/media/x/other.png']);
  });
});

test('سحب الرسالة (Unsend) ومسح المحادثة: النص وصور العميل بيتمسحوا من السيرفر', async () => {
  const fs = await import('node:fs'); const path = await import('node:path');
  const { runInTenant, inboundDir } = await import('../src/tenancy.js');
  const { findOrCreateConversation, addMessage } = await import('../src/conversations.js');
  const { q } = await import('../src/db.js');
  const { pq } = await import('../src/platform.js');
  const tA = pq.get(`SELECT id FROM tenants WHERE name='متجر أ'`).id;
  const { conv, files } = runInTenant(tA, () => {
    const conv = findOrCreateConversation('instagram', 'IGSID-DEL', '');
    const files = ['unsent.jpg', 'kept.jpg'].map((n) => { const f = path.join(inboundDir(), n); fs.writeFileSync(f, 'x'); return f; });
    addMessage(conv.id, { direction: 'in', sender: 'customer', text: 'هتتسحب', attachments: [{ type: 'image', local: 'unsent.jpg' }], external_id: 'ig.m.1' });
    addMessage(conv.id, { direction: 'in', sender: 'customer', text: 'هتفضل', attachments: [{ type: 'image', local: 'kept.jpg' }], external_id: 'ig.m.2' });
    q.run(`INSERT INTO unanswered(conversation_id,question,created_at) VALUES(?,?,?)`, conv.id, 'سؤال', Date.now());
    return { conv, files };
  });
  const texts = () => runInTenant(tA, () => q.all('SELECT text FROM messages WHERE conversation_id=? ORDER BY id', conv.id)).map((m) => m.text);

  const body = JSON.stringify({ object: 'instagram', entry: [{ id: 'IG1', messaging: [{ sender: { id: 'IGSID-DEL' }, recipient: { id: 'IG1' }, message: { mid: 'ig.m.1', is_deleted: true } }] }] });
  assert.equal((await new Client().call('POST', '/webhooks/meta', body, { 'x-hub-signature-256': sign(body) })).status, 200);
  await sleep(300);
  assert.deepEqual(texts(), ['هتفضل']); // ولا رسالة فاضية جديدة
  assert.deepEqual(files.map((f) => fs.existsSync(f)), [false, true]);

  assert.equal((await A.call('DELETE', `/api/conversations/${conv.id}`)).status, 200);
  assert.deepEqual(texts(), []);
  assert.equal(fs.existsSync(files[1]), false);
  assert.equal(runInTenant(tA, () => q.get('SELECT COUNT(*) AS n FROM unanswered WHERE question=?', 'سؤال')).n, 0);
});

test('صفحتين الخصوصية وحذف البيانات متاحين من غير دخول', async () => {
  for (const [p, text] of [['/privacy', 'Privacy Policy'], ['/data-deletion', 'Data Deletion']]) {
    const r = await new Client().get(p);
    assert.equal(r.status, 200); assert.ok(r.data.includes(text), p);
  }
});

test('فصل القناة: بيمسح التوكن والربط، وبعدها الرسائل بتتجاهل', async () => {
  assert.equal((await A.post('/api/connect/disconnect', { channel: 'whatsapp' })).status, 200);
  assert.equal((await A.get('/api/connect/info')).data.links.some((l) => l.channel === 'whatsapp'), false);
  assert.equal((await A.get('/api/settings')).data.channels.whatsapp.enabled, false);
  assert.equal((await A.post('/api/connect/disconnect', { channel: 'bogus' })).status, 400);
  // الرقم بقى حر: متجر ب يقدر يربطه
  assert.equal((await B.post('/api/connect/whatsapp', { code: 'w3', waba_id: 'WABA3', phone_number_id: 'PN1' })).status, 200);
});

test('الموظف ما يقدرش يربط ولا يفصل', async () => {
  await A.post('/api/team', { email: 's@c.test', name: 's', password: 'staff-pass-1' });
  const S = new Client(); await S.post('/api/auth/login', { email: 's@c.test', password: 'staff-pass-1' });
  assert.equal((await S.get('/api/connect/info')).status, 403);
  assert.equal((await S.post('/api/connect/disconnect', { channel: 'messenger' })).status, 403);
});

test('حد القنوات في الباقة: لو الباقة بتسمح بقناة واحدة، ماسنجر بيتربط وإنستجرام بيتخطّى', async () => {
  const { listPlans, savePlan, invalidateTenant, allTenantIds } = await import('../src/platform.js');
  const trial = listPlans().find((p) => p.slug === 'trial'); savePlan({ ...trial, limits: { ...trial.limits, channels: 1 } }, trial.id);
  for (const id of allTenantIds()) invalidateTenant(id);
  const C = new Client(); await C.post('/api/auth/signup', { businessName: 'متجر ج', email: 'c@c.test', password: 'password-c1' });
  const pg = (await C.post('/api/connect/pages', { access_token: 'u3' })).data;
  const r = await C.post('/api/connect/page', { ticket: pg.ticket, page_id: 'PG2' });
  assert.equal(r.status, 200); assert.equal(r.data.instagram, null);
  assert.deepEqual((await C.get('/api/connect/info')).data.links.map((l) => l.channel), ['messenger']);
  const w = await C.post('/api/connect/whatsapp', { code: 'w4', waba_id: 'WABA9', phone_number_id: 'PN9' });
  assert.equal(w.status, 400); assert.match(w.data.error, /قناة/);
});

test('إصدار Graph الافتراضي: مش الإصدار اللي ميتا بتلغيه في يناير 2027، وموحّد في كل مكان', async () => {
  const { PLATFORM_DEFAULTS } = await import('../src/platform.js');
  const { runInTenant } = await import('../src/tenancy.js');
  const { getSetting } = await import('../src/db.js');
  const { pq } = await import('../src/platform.js');
  assert.ok(Number(DEFAULT_GRAPH_VERSION.slice(1)) >= 25);
  assert.equal(PLATFORM_DEFAULTS.meta.graph_version, DEFAULT_GRAPH_VERSION);
  const tid = pq.get(`SELECT id FROM tenants WHERE name='متجر ب'`).id;
  assert.equal(runInTenant(tid, () => getSetting('channels.graph_version')), DEFAULT_GRAPH_VERSION);
});

test('FB.login: الكولباك دالة عادية (مكتبة ميتا بترفض async)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../public/app/app.js', import.meta.url), 'utf8');
  const calls = src.match(/FB\.login\(\s*[^,]{0,40}/g) || [];
  assert.equal(calls.length, 2); // ماسنجر وواتساب
  for (const c of calls) assert.doesNotMatch(c, /FB\.login\(\s*async\b/);
  // Embedded Signup v2 و v3 اتلغوا (أكتوبر 2026): النسخة بتيجي من الإعداد، من غير معاملات قديمة
  assert.doesNotMatch(src, /sessionInfoVersion|featureType/);
});
