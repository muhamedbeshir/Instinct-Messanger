import { CSV } from './helpers.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

/** سيرفر مزيّف بيمثّل Gemini و Command Code و OpenCode: بيسجّل العناوين والهيدرز وجسم الطلب */
const calls = [];
const chatCalls = () => calls.filter((c) => c.path.endsWith('/chat/completions'));
const behaviour = { rejectImages: false, rejectMaxTokens: false };
const fake = http.createServer(async (req, res) => {
  let raw = ''; for await (const chunk of req) raw += chunk;
  const url = new URL(req.url, 'http://x');
  const body = raw ? JSON.parse(raw) : null;
  calls.push({ path: url.pathname, query: url.search, headers: req.headers, body });
  const send = (obj, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  const model = (id, extra = {}) => ({ id, name: id.toUpperCase(), type: 'chat', capabilities: { tools: { supported: true } }, cost: { text: { input: { price: 1 }, output: { price: 2 } } }, ...extra });

  if (url.pathname === '/gemini/models') {
    if (req.headers['x-goog-api-key'] !== 'g-key') return send([{ error: { message: 'API key g-bad not valid' } }], 400);
    return url.searchParams.get('pageToken')
      ? send({ models: [{ name: 'models/gemini-b-flash', displayName: 'B', supportedGenerationMethods: ['generateContent'] }] })
      : send({ nextPageToken: 'p2', models: [
        { name: 'models/gemini-a-pro', displayName: 'A', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-a-image', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
      ] });
  }
  if (url.pathname === '/opencode/v1/models') {
    return send({ data: [model('glm-9'), model('claude-haiku-9'), model('big-free-one', { cost: { text: { input: { price: 0 }, output: { price: 0 } } } }), model('x-free'),
      model('embed-1', { type: 'embedding' }), model('no-tools', { capabilities: { tools: { supported: false } } })] });
  }
  if (url.pathname === '/go/v1/models') {
    return send({ data: [model('glm-go'), model('claude-haiku-9'), model('go-free', { cost: { text: { input: { price: 0 }, output: { price: 0 } } } })] });
  }
  if (url.pathname === '/cmd/v1/models') return send({ data: [{ id: 'claude-sonnet-9', name: 'Sonnet', supported_endpoints: ['/messages'] }, { id: 'gpt-9', name: 'GPT', supported_endpoints: ['/chat/completions'] }] });

  if (url.pathname.endsWith('/chat/completions')) {
    if (behaviour.rejectMaxTokens && body.max_tokens) return send({ error: { message: "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead." } }, 400);
    if (behaviour.rejectImages && JSON.stringify(body.messages).includes('image_url')) return send({ error: { message: 'this model does not accept image input' } }, 400);
    if (body.model === 'bad-model') return send({ error: { message: `no access for ${req.headers.authorization}` } }, 401);
    const done = !body.tools || body.messages.at(-1).role === 'tool';
    const message = done
      ? { role: 'assistant', content: 'حذاء رياضي بـ 900 جنيه 👟' }
      : { role: 'assistant', content: null, tool_calls: [{ id: 'call_a', type: 'function', function: { name: 'search_products', arguments: '{"query":"حذاء"}' }, extra_content: { google: { thought_signature: 'sig-123' } } }] };
    return send({ choices: [{ message }], usage: { prompt_tokens: 11, completion_tokens: 7 } });
  }
  if (url.pathname.endsWith('/v1/messages')) {
    const last = body.messages.at(-1);
    const done = !body.tools || Array.isArray(last.content) && last.content.some((b) => b.type === 'tool_result');
    return send({ id: 'm', type: 'message', role: 'assistant', model: body.model, stop_reason: done ? 'end_turn' : 'tool_use', usage: { input_tokens: 3, output_tokens: 2 },
      content: done ? [{ type: 'text', text: 'رد من Claude' }] : [{ type: 'tool_use', id: 'tu_1', name: 'search_products', input: { query: 'حذاء' } }] });
  }
  send({ error: { message: 'unexpected ' + url.pathname } }, 404);
});

let m; let server; let base; let cookie = '';
const http_ = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, data: await r.json() };
};

before(async () => {
  await new Promise((r) => fake.listen(0, r));
  const f = `http://127.0.0.1:${fake.address().port}`;
  Object.assign(process.env, { GEMINI_BASE_URL: `${f}/gemini`, OPENCODE_BASE_URL: `${f}/opencode`, OPENCODE_GO_BASE_URL: `${f}/go`, COMMANDCODE_BASE_URL: `${f}/cmd/v1` });
  const db = await import('../src/db.js');
  const importer = await import('../src/importer.js');
  const server_ = await import('../src/server.js');
  const queue = await import('../src/queue.js');
  const convs = await import('../src/conversations.js');
  const platform = await import('../src/platform.js');
  const auth = await import('../src/auth.js');
  const config = await import('../src/ai/config.js');
  m = { ...db, ...importer, ...server_, ...queue, ...convs, ...platform, ...auth, ...config };
  m.registerJobs();
  const table = await m.parseBuffer(Buffer.from(CSV), 'x.csv');
  const sid = Number(m.q.run(`INSERT INTO sources(name,type) VALUES('t','file')`).lastInsertRowid);
  m.applyImport({ id: sid, mapping: m.autoMapping(table.headers), deactivate_missing: 1 }, table);
  m.updateSettings({ bot: { debounce_ms: 0 } });
  server = m.createApp().listen(0); base = `http://127.0.0.1:${server.address().port}`;
  m.createUser({ email: 'root@ai.test', role: 'superadmin', password: 'rootpass123' });
  await http_('POST', '/api/auth/login', { email: 'root@ai.test', password: 'rootpass123' });
});
after(() => { server.close(); fake.close(); });

async function talk(externalId, text = 'عايز حذاء', extra = {}) {
  calls.length = 0;
  m.startWorker();
  const conv = m.findOrCreateConversation('simulator', externalId, 'x');
  m.addMessage(conv.id, { direction: 'in', sender: 'customer', text, ...extra });
  m.enqueueReply(conv.id, 0); await m.drain(); m.stopWorker();
  return m.listMessages(conv.id).filter((x) => x.direction === 'out').at(-1);
}

test('لوحة الأدمن: حفظ المفاتيح مخفية، وجلب الموديلات لكل مزود', async () => {
  // مفتاح غلط: رسالة واضحة من غير ما المفتاح يظهر فيها
  const bad = await http_('POST', '/api/admin/ai/models', { provider: 'gemini', api_key: 'g-bad' });
  assert.equal(bad.status, 400); assert.match(bad.data.error, /Gemini 400/); assert.doesNotMatch(bad.data.error, /g-bad/);
  assert.equal((await http_('POST', '/api/admin/ai/models', { provider: 'gemini' })).status, 400); // من غير مفتاح
  assert.equal((await http_('POST', '/api/admin/ai/models', { provider: 'constructor' })).status, 400);

  // مفتاح مكتوب ولسه ما اتحفظش
  const g = await http_('POST', '/api/admin/ai/models', { provider: 'gemini', api_key: 'g-key' });
  assert.deepEqual(g.data.models.map((x) => x.id), ['gemini-a-pro', 'gemini-b-flash']);

  assert.equal((await http_('PUT', '/api/admin/settings', { ai: { provider: 'gemini', model: 'claude-sonnet-5-5' } })).status, 400);
  assert.equal((await http_('PUT', '/api/admin/settings', { ai: { provider: 'opencode', model: '' } })).status, 400);
  const saved = await http_('PUT', '/api/admin/settings', { ai: { provider: 'gemini', model: 'gemini-a-pro', gemini_api_key: ' g-key ', opencode_api_key: 'o-key', opencodego_api_key: 'og-key', commandcode_api_key: 'c-key' } });
  assert.equal(saved.status, 200);
  const s = (await http_('GET', '/api/admin/settings')).data;
  assert.deepEqual([s.ai.gemini_api_key, s.ai.opencode_api_key, s.ai.opencodego_api_key, s.ai.commandcode_api_key], ['__set__', '__set__', '__set__', '__set__']);
  assert.equal(s.ai_status.label, 'Gemini');
  await http_('PUT', '/api/admin/settings', { ai: { gemini_api_key: '__set__' } });
  assert.equal(m.getPlatformSettings().ai.gemini_api_key, 'g-key');

  const o = await http_('POST', '/api/admin/ai/models', { provider: 'opencode', api_key: '__set__' });
  assert.deepEqual(o.data.models.map((x) => x.id), ['big-free-one', 'claude-haiku-9', 'glm-9', 'x-free']); // من غير الـ embedding واللي من غير أدوات، والمجاني ظاهر
  assert.equal(o.data.models.find((x) => x.id === 'big-free-one').free, true);
  assert.equal(o.data.models.find((x) => x.id === 'glm-9').free, false);
  const og = await http_('POST', '/api/admin/ai/models', { provider: 'opencodego', api_key: '__set__' });
  assert.deepEqual(og.data.models.map((x) => x.id), ['claude-haiku-9', 'glm-go', 'go-free']); // نفس القايمة للمجاني
  assert.equal(og.data.models.find((x) => x.id === 'go-free').free, true);
  assert.equal(calls.at(-1).path, '/go/v1/models');
  assert.equal(calls.at(-1).headers.authorization, 'Bearer og-key');
  const c = await http_('POST', '/api/admin/ai/models', { provider: 'commandcode' });
  assert.deepEqual(c.data.models.map((x) => x.id), ['claude-sonnet-9', 'gpt-9']);
  assert.equal(calls.at(-1).headers.authorization, 'Bearer c-key');
  assert.equal(calls.at(-1).headers['user-agent'], 'InstinctMessenger/0.1.0');
});

test('Gemini: حلقة الأدوات، شكل الطلب، وإرجاع توقيع التفكير', async () => {
  m.setPlatformSettings({ ai: { provider: 'gemini', model: 'gemini-a-pro', gemini_api_key: 'g-key' } });
  const reply = await talk('g1');
  assert.equal(reply.text, 'حذاء رياضي بـ 900 جنيه 👟');
  assert.equal(reply.meta.provider, 'gemini');
  assert.deepEqual(reply.meta.usage, { input: 22, output: 14 });
  const [r1, r2] = chatCalls();
  assert.equal(r1.path, '/gemini/openai/chat/completions');
  assert.equal(r1.headers.authorization, 'Bearer g-key');
  assert.equal(r1.headers['x-opencode-session'], undefined);
  assert.equal(r1.body.model, 'gemini-a-pro'); assert.equal(r1.body.reasoning_effort, 'low'); assert.ok(r1.body.max_tokens >= 4096);
  assert.equal(r1.body.messages[0].role, 'system'); assert.match(r1.body.messages[0].content, /HARD RULES/);
  assert.doesNotMatch(JSON.stringify(r1.body.tools), /additionalProperties/);
  assert.equal('parameters' in r1.body.tools.find((t) => t.function.name === 'cart_view').function, false);
  assert.equal(r1.body.tools.find((t) => t.function.name === 'save_customer_details').function.parameters.properties.fields.type, 'string');
  const [assistant, result] = r2.body.messages.slice(-2);
  assert.equal(assistant.tool_calls[0].extra_content.google.thought_signature, 'sig-123');
  assert.equal(result.role, 'tool'); assert.equal(result.tool_call_id, 'call_a'); assert.match(result.content, /900/);
});

test('OpenCode: هيدر x-opencode-session ثابت لكل محادثة ومختلف بين المحادثات', async () => {
  m.setPlatformSettings({ ai: { provider: 'opencode', model: 'glm-9', opencode_api_key: 'o-key' } });
  await talk('o1');
  const first = chatCalls();
  assert.equal(first.length, 2);
  assert.equal(first[0].path, '/opencode/openai/v1/chat/completions');
  assert.equal(first[0].headers.authorization, 'Bearer o-key');
  assert.equal(first[0].headers['user-agent'], 'InstinctMessenger/0.1.0');
  const session = first[0].headers['x-opencode-session'];
  assert.match(session, /^im-[0-9a-f]{32}$/);
  assert.equal(first[1].headers['x-opencode-session'], session);
  assert.match(first[0].body.tools.find((t) => t.function.name === 'cart_add').function.parameters.properties.options.type, /object/);
  await talk('o1', 'والمقاسات؟');
  assert.equal(chatCalls()[0].headers['x-opencode-session'], session);
  await talk('o2');
  assert.notEqual(chatCalls()[0].headers['x-opencode-session'], session);
});

test('OpenCode Go: عنوان /inference/go وهيدر x-opencode-session إجباري وBearer', async () => {
  m.setPlatformSettings({ ai: { provider: 'opencodego', model: 'glm-go', opencodego_api_key: 'og-key' } });
  const reply = await talk('og1');
  assert.equal(reply.text, 'حذاء رياضي بـ 900 جنيه 👟');
  assert.equal(reply.meta.provider, 'opencodego');
  const first = chatCalls();
  assert.equal(first.length, 2);
  assert.equal(first[0].path, '/go/openai/v1/chat/completions');
  assert.equal(first[0].headers.authorization, 'Bearer og-key');
  assert.equal(first[0].headers['user-agent'], 'InstinctMessenger/0.1.0');
  const session = first[0].headers['x-opencode-session'];
  assert.match(session, /^im-[0-9a-f]{32}$/);
  assert.equal(first[1].headers['x-opencode-session'], session);
  await talk('og1', 'والمقاسات؟');
  assert.equal(chatCalls()[0].headers['x-opencode-session'], session);
  await talk('og2');
  assert.notEqual(chatCalls()[0].headers['x-opencode-session'], session);

  // موديل Claude من Go بيروح /go/anthropic/v1/messages بنفس الهيدرز (Bearer مش x-api-key)
  m.setPlatformSettings({ ai: { provider: 'opencodego', model: 'claude-haiku-9' } });
  assert.equal((await talk('ogc')).text, 'رد من Claude');
  const r = calls.filter((c) => c.path === '/go/anthropic/v1/messages');
  assert.equal(r.length, 2);
  assert.equal(r[0].headers.authorization, 'Bearer og-key');
  assert.equal(r[0].headers['x-api-key'], undefined);
  assert.equal(r[0].headers['user-agent'], 'InstinctMessenger/0.1.0');
  assert.match(r[0].headers['x-opencode-session'], /^im-/);
});

test('موديلات Claude من OpenCode و Command Code بتروح على /messages بنفس الهيدرز', async () => {
  m.setPlatformSettings({ ai: { provider: 'opencode', model: 'claude-haiku-9' } });
  assert.equal((await talk('oc')).text, 'رد من Claude');
  let r = calls.filter((c) => c.path === '/opencode/anthropic/v1/messages');
  assert.equal(r.length, 2);
  assert.equal(r[0].headers.authorization, 'Bearer o-key');
  assert.equal(r[0].headers['x-api-key'], undefined);
  assert.equal(r[0].headers['user-agent'], 'InstinctMessenger/0.1.0');
  assert.match(r[1].headers['x-opencode-session'], /^im-/);

  m.setPlatformSettings({ ai: { provider: 'commandcode', model: 'claude-sonnet-9', commandcode_api_key: 'c-key' } });
  await talk('cc');
  r = calls.filter((c) => c.path === '/cmd/v1/messages');
  assert.equal(r.length, 2);
  assert.equal(r[0].headers['x-api-key'], 'c-key');
  assert.equal(r[0].headers['x-opencode-session'], undefined);

  m.setPlatformSettings({ ai: { model: 'gpt-9' } });
  await talk('cc2');
  assert.equal(chatCalls()[0].path, '/cmd/v1/chat/completions');
});

test('زرار "جرّب الرد": بنفس العنوان والهيدرز، من غير حفظ، والغلط بيظهر من غير المفتاح', async () => {
  m.setPlatformSettings({ ai: { provider: 'gemini', model: 'gemini-a-pro', gemini_api_key: 'g-key', opencode_api_key: 'o-key' } });
  calls.length = 0;
  const ok = await http_('POST', '/api/admin/ai/test', { provider: 'opencode', api_key: '__set__', model: 'glm-9' });
  assert.equal(ok.status, 200); assert.match(ok.data.reply, /900/);
  assert.equal(calls[0].path, '/opencode/openai/v1/chat/completions');
  assert.equal(calls[0].headers.authorization, 'Bearer o-key');
  assert.match(calls[0].headers['x-opencode-session'], /^im-[0-9a-f]{32}$/);
  assert.equal(calls[0].headers['user-agent'], 'InstinctMessenger/0.1.0');
  assert.equal(m.getPlatformSettings().ai.provider, 'gemini');

  calls.length = 0;
  assert.equal((await http_('POST', '/api/admin/ai/test', { provider: 'opencode', model: 'claude-haiku-9' })).data.reply, 'رد من Claude');
  assert.equal(calls[0].path, '/opencode/anthropic/v1/messages');
  assert.equal(calls[0].headers.authorization, 'Bearer o-key');
  assert.equal(calls[0].headers['x-api-key'], undefined);
  assert.match(calls[0].headers['x-opencode-session'], /^im-/);

  assert.equal((await http_('POST', '/api/admin/ai/test', { provider: 'opencode', model: '' })).status, 400);
  const bad = await http_('POST', '/api/admin/ai/test', { provider: 'opencode', model: 'bad-model' });
  assert.equal(bad.status, 400); assert.match(bad.data.error, /OpenCode 401/); assert.doesNotMatch(bad.data.error, /o-key/);
});

test('التبديل بين المشغّلين بيفتكر موديل كل واحد', async () => {
  m.setPlatformSettings({ ai: { provider: 'gemini', model: 'gemini-a-pro', gemini_api_key: 'g-key', opencode_api_key: 'o-key' } });
  await http_('PUT', '/api/admin/settings', { ai: { provider: 'opencode', model: 'glm-9' } });
  await http_('PUT', '/api/admin/settings', { ai: { provider: 'gemini', model: 'gemini-b-flash' } });
  const { ai } = (await http_('GET', '/api/admin/settings')).data;
  assert.equal(ai.models.opencode, 'glm-9');
  assert.equal(ai.models.gemini, 'gemini-b-flash');
});

test('توافق: موديل بيرفض max_tokens أو الصور بيتعاد الطلب بالشكل اللي يقبله', async () => {
  m.setPlatformSettings({ ai: { provider: 'commandcode', model: 'gpt-9' } });
  behaviour.rejectMaxTokens = true; behaviour.rejectImages = true;
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const reply = await talk('img', '', { attachments: [{ type: 'image', url: png }] });
  behaviour.rejectMaxTokens = false; behaviour.rejectImages = false;
  assert.equal(reply.text, 'حذاء رياضي بـ 900 جنيه 👟');
  assert.ok(chatCalls().some((c) => JSON.stringify(c.body.messages).includes('"image_url"')), 'الصورة المفروض تتبعت الأول');
  const ok = chatCalls().at(-1).body;
  assert.ok(ok.max_completion_tokens >= 4096); assert.equal(ok.max_tokens, undefined);
  assert.doesNotMatch(JSON.stringify(ok.messages), /image_url/);
});

test('مفتاح العميل (BYOK) ما بيتبعتش لمزود غير Claude، ومن غير مفتاح المزود مفيش رد حقيقي', async () => {
  const { runInTenant } = await import('../src/tenancy.js');
  const plan = m.listPlans().find((p) => p.slug === 'trial');
  m.savePlan({ ...plan, features: { ...plan.features, byok: true } }, plan.id);
  m.createTenant({ name: 'متجر BYOK', planSlug: 'trial' });
  runInTenant(1, () => {
    m.invalidateTenant(1);
    m.updateSettings({ ai: { api_key: 'tenant-claude-key' } });
    m.setPlatformSettings({ ai: { provider: 'gemini', model: 'gemini-a-pro', gemini_api_key: 'g-key' } });
    assert.equal(m.aiConfig().apiKey, 'g-key');
    m.setPlatformSettings({ ai: { gemini_api_key: '' } });
    assert.equal(m.aiConfig().provider, 'mock'); assert.equal(m.aiConfig().apiKey, '');
    m.setPlatformSettings({ ai: { provider: 'auto', model: 'claude-sonnet-5-5' } });
    assert.equal(m.aiConfig().apiKey, 'tenant-claude-key');
  });
});
