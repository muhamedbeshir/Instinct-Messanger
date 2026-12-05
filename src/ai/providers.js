/**
 * مزودين الذكاء الاصطناعي: العناوين، الهيدرز، وجلب قائمة الموديلات.
 * العناوين ممكن تتغير من البيئة (*_BASE_URL) عشان الاختبارات.
 */
import crypto from 'node:crypto';

export const USER_AGENT = 'InstinctMessenger/0.1.0';

export const PROVIDERS = {
  anthropic: { label: 'Claude', keyField: 'api_key', base: () => process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com' },
  gemini: { label: 'Gemini', keyField: 'gemini_api_key', base: () => process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta' },
  commandcode: { label: 'Command Code', keyField: 'commandcode_api_key', base: () => process.env.COMMANDCODE_BASE_URL || 'https://api.commandcode.ai/provider/v1' },
  // الرصيد (الدفع حسب الاستخدام) وباقة Go لهم نفس البروتوكول بس عنوانين مختلفين.
  // باقة Go بترفض الطلبات من غير هيدر x-opencode-session، عشان كده session: true.
  // والاتنين بيتأكدوا بالهيدر Authorization: Bearer حتى على /messages (مش x-api-key).
  opencode: { label: 'OpenCode', keyField: 'opencode_api_key', session: true, auth: 'bearer', base: () => process.env.OPENCODE_BASE_URL || 'https://opencode.ai/inference' },
  opencodego: { label: 'OpenCode Go', keyField: 'opencodego_api_key', session: true, auth: 'bearer', base: () => process.env.OPENCODE_GO_BASE_URL || 'https://opencode.ai/inference/go' },
};
export const KEY_FIELDS = Object.values(PROVIDERS).map((p) => p.keyField);

/** رقم جلسة ثابت لكل محادثة ومفيهوش أي بيانات عن العميل */
export const sessionId = (tenantId, convId) => `im-${crypto.createHash('sha256').update(`${tenantId}:${convId}`).digest('hex').slice(0, 32)}`;

/** بنعرّف نفسنا باسمنا. OpenCode و OpenCode Go بيطلبوا كمان x-opencode-session ثابت لكل محادثة (Go بترفض من غيره) */
export function providerHeaders(provider, session) {
  return { 'User-Agent': USER_AGENT, ...(PROVIDERS[provider]?.session && session ? { 'x-opencode-session': session } : {}) };
}

/** OpenCode بيتأكد بالهيدر Authorization: Bearer على كل المسارات، حتى بروتوكول Anthropic */
export const usesBearer = (provider) => PROVIDERS[provider]?.auth === 'bearer';

/** موديلات Claude بتتكلم بروتوكول Anthropic (/messages)، والباقي بروتوكول OpenAI (/chat/completions) */
export function endpoint(provider, model) {
  if (provider === 'anthropic') return { protocol: 'anthropic' };
  const base = PROVIDERS[provider].base();
  if (provider === 'gemini') return { protocol: 'openai', url: `${base}/openai/chat/completions` };
  const claude = /(^|\/)claude/i.test(model);
  if (provider === 'commandcode') return claude ? { protocol: 'anthropic', baseURL: base.replace(/\/v1$/, '') } : { protocol: 'openai', url: `${base}/chat/completions` };
  return claude ? { protocol: 'anthropic', baseURL: `${base}/anthropic` } : { protocol: 'openai', url: `${base}/openai/v1/chat/completions` };
}

const RETRY_STATUS = [429, 500, 502, 503, 504, 529];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function requestJson(url, { method = 'GET', headers, body, timeoutMs = 30000, retries = 0, label, secret }) {
  for (let attempt = 0; ; attempt++) {
    let res; let text;
    try {
      // redirect: 'error' عشان المفتاح ما يتبعتش لعنوان تاني
      res = await fetch(url, { method, headers, body: body && JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
      text = await res.text();
    } catch (e) {
      if (attempt < retries && e.name !== 'TimeoutError') { await sleep(500 * 2 ** attempt); continue; }
      throw new Error(`${label}: تعذّر الاتصال (${e.cause?.code || e.name})`);
    }
    let json; try { json = JSON.parse(text); } catch { /* رد مش JSON */ }
    if (res.ok) { if (json === undefined) throw new Error(`${label}: رد غير مفهوم`); return json; }
    if (attempt < retries && RETRY_STATUS.includes(res.status)) { await sleep(500 * 2 ** attempt); continue; }
    const one = Array.isArray(json) ? json[0] : json;
    let msg = String(one?.error?.message || one?.message || text);
    if (secret) msg = msg.split(secret).join('***');
    throw Object.assign(new Error(`${label} ${res.status}: ${msg.slice(0, 300)}`), { status: res.status });
  }
}

/** رسالة صغيرة حقيقية بنفس العنوان والهيدرز اللي البوت بيستخدمهم، عشان المفتاح والموديل يتأكدوا من لوحة الأدمن */
export async function testModel(provider, apiKey, model) {
  const { base, label } = PROVIDERS[provider];
  const { protocol, url, baseURL } = endpoint(provider, model);
  const headers = { 'Content-Type': 'application/json', ...providerHeaders(provider, sessionId('platform', 'admin-test')) };
  const messages = [{ role: 'user', content: 'رد بكلمة واحدة: تمام' }];
  const claude = protocol === 'anthropic';
  const auth = claude && !usesBearer(provider) ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' } : { Authorization: `Bearer ${apiKey}` };
  const r = await requestJson(claude ? `${baseURL || base()}/v1/messages` : url, {
    method: 'POST', label, secret: apiKey,
    headers: { ...headers, ...auth },
    body: claude ? { model, max_tokens: 1024, messages } : { model, messages },
  });
  const text = claude ? r.content?.filter((b) => b.type === 'text').map((b) => b.text).join('') : r.choices?.[0]?.message?.content;
  if (!text?.trim()) throw new Error(`${label}: رد فاضي`);
  return text.trim().slice(0, 200);
}

/** قائمة الموديلات اللي تنفع للبوت: [{ id, name }] */
export async function listModels(provider, apiKey) {
  const { base, label } = PROVIDERS[provider];
  const get = (url, auth) => requestJson(url, { headers: { ...providerHeaders(provider), ...auth }, label, secret: apiKey });
  const bearer = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
  let models = [];
  if (provider === 'anthropic') {
    const r = await get(`${base()}/v1/models?limit=1000`, { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' });
    models = (r.data || []).map((m) => ({ id: m.id, name: m.display_name }));
  } else if (provider === 'gemini') {
    let page = '';
    for (let i = 0; i < 5; i++) {
      const r = await get(`${base()}/models?pageSize=1000${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`, { 'x-goog-api-key': apiKey });
      models.push(...(r.models || []).filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => ({ id: String(m.name).replace(/^models\//, ''), name: m.displayName }))
        .filter((m) => /^gemini/.test(m.id) && !/image|tts|audio|live|embedding|robotics|computer-use/.test(m.id)));
      page = r.nextPageToken; if (!page) break;
    }
  } else if (provider === 'commandcode') {
    const r = await get(`${base()}/models`, bearer);
    models = (r.data || []).map((m) => ({ id: m.id, name: m.name }));
  } else {
    const r = await get(`${base()}/v1/models`, bearer);
    // بنعرض الموديلات المجانية كمان (بيتعلّموا free) لأن Go فيها موديلات مجانية شغالة،
    // لكن المجاني في رصيد Console غالبًا محدود/بيشتغل جوه OpenCode بس.
    const free = (m) => /-free$/.test(m.id) || (m.cost?.text?.input?.price === 0 && m.cost?.text?.output?.price === 0);
    models = (r.data || []).filter((m) => (m.type || 'chat') === 'chat' && m.capabilities?.tools?.supported !== false)
      .map((m) => ({ id: m.id, name: m.name, free: free(m) }));
  }
  return models.map((m) => ({ id: m.id, name: m.name || m.id, free: Boolean(m.free) })).sort((a, b) => a.id.localeCompare(b.id));
}
