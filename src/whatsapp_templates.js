import { q, hydrate, hydrateAll, getSetting } from './db.js';
import { graphUrl, DEFAULT_GRAPH_VERSION } from './channels/graph.js';
import { now } from './util.js';

/**
 * قوالب واتساب (Message Templates): إنشاء/مزامنة من Meta، وإرسال خارج نافذة 24 ساعة.
 * التوكن والـ WABA ID من إعدادات القناة (بعد الربط بزرار أو يدويًا).
 */
export function waConfig() {
  const w = getSetting('channels.whatsapp', {});
  return {
    token: w.access_token || '',
    waba: w.waba_id || '',
    phone: w.phone_number_id || '',
    version: getSetting('channels.graph_version', DEFAULT_GRAPH_VERSION),
  };
}

async function graph(method, path, body) {
  const c = waConfig();
  if (!c.token) throw new Error('واتساب مش مربوط (مفيش Access Token)');
  const res = await fetch(graphUrl(path, c.version), {
    method,
    headers: { Authorization: `Bearer ${c.token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { /* */ }
  if (!res.ok) throw new Error(`ميتا ${res.status}: ${(json?.error?.message || text || '').slice(0, 300)}`);
  return json || {};
}

const PLACEHOLDERS = /\{\{\s*(\d+)\s*\}\}/g;
export const countParams = (text) => {
  const n = [...String(text || '').matchAll(PLACEHOLDERS)].map((m) => Number(m[1]));
  return n.length ? Math.max(...n) : 0;
};

/** شكل مكوّنات القالب من Meta → صف مبسّط للواجهة */
export function parseComponents(components = []) {
  const out = { header: '', body: '', footer: '', buttons: [] };
  for (const c of components) {
    const t = String(c.type || '').toUpperCase();
    if (t === 'HEADER' && c.format === 'TEXT') out.header = c.text || '';
    else if (t === 'BODY') out.body = c.text || '';
    else if (t === 'FOOTER') out.footer = c.text || '';
    else if (t === 'BUTTONS') out.buttons = (c.buttons || []).map((b) => ({ type: b.type, text: b.text || '', url: b.url || '' }));
  }
  out.params = countParams(out.body);
  return out;
}

export const listTemplates = () => hydrateAll('wa_templates', q.all('SELECT * FROM wa_templates ORDER BY name, language'));

export function validateTemplate({ name, language, body }) {
  if (!/^[a-z0-9_]{1,64}$/.test(String(name || ''))) throw new Error('اسم القالب: حروف إنجليزية صغيرة وأرقام و _ فقط');
  if (!/^[a-z]{2}(_[A-Z]{2})?$/.test(String(language || ''))) throw new Error('كود اللغة غير صحيح (مثال: ar أو en_US)');
  if (!String(body || '').trim()) throw new Error('نص القالب مطلوب');
  if (String(body).length > 1024) throw new Error('نص القالب أطول من 1024 حرف');
}

function componentsPayload({ header, body, footer, buttons }) {
  const comps = [];
  if (String(header || '').trim()) comps.push({ type: 'HEADER', format: 'TEXT', text: String(header).slice(0, 60) });
  comps.push({ type: 'BODY', text: String(body) });
  if (String(footer || '').trim()) comps.push({ type: 'FOOTER', text: String(footer).slice(0, 60) });
  const btns = (buttons || []).filter((b) => b && b.text).slice(0, 3).map((b) => (b.type === 'URL' ? { type: 'URL', text: String(b.text).slice(0, 25), url: String(b.url || '') } : { type: 'QUICK_REPLY', text: String(b.text).slice(0, 25) }));
  if (btns.length) comps.push({ type: 'BUTTONS', buttons: btns });
  return comps;
}

export function saveLocal(t, remote = {}) {
  const parsed = parseComponents(remote.components || []);
  const row = {
    meta_id: String(remote.id || t.meta_id || ''), name: t.name, language: t.language,
    category: remote.category || t.category || 'MARKETING', status: remote.status || t.status || 'PENDING',
    header: t.header ?? parsed.header, body: t.body || parsed.body, footer: t.footer ?? parsed.footer,
    buttons: JSON.stringify(t.buttons || parsed.buttons), params: countParams(t.body || parsed.body), synced_at: now(),
  };
  q.run(`INSERT INTO wa_templates(meta_id,name,language,category,status,header,body,footer,buttons,params,created_at,synced_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(name,language) DO UPDATE SET
    meta_id=excluded.meta_id,category=excluded.category,status=excluded.status,header=excluded.header,body=excluded.body,
    footer=excluded.footer,buttons=excluded.buttons,params=excluded.params,synced_at=excluded.synced_at`,
  row.meta_id, row.name, row.language, row.category, row.status, row.header, row.body, row.footer, row.buttons, row.params, now(), row.synced_at);
  return hydrate('wa_templates', q.get('SELECT * FROM wa_templates WHERE name=? AND language=?', row.name, row.language));
}

export async function createTemplate(b = {}) {
  const c = waConfig();
  if (!c.waba) throw new Error('مفيش WABA ID. اربط واتساب تاني أو حدّث الإعدادات.');
  validateTemplate(b);
  const payload = {
    name: b.name, language: b.language, category: String(b.category || 'MARKETING').toUpperCase(),
    components: componentsPayload(b),
  };
  const r = await graph('POST', `/${c.waba}/message_templates`, payload);
  return saveLocal({ ...b, meta_id: r.id || '', status: r.status || 'PENDING' }, r);
}

export async function syncTemplates() {
  const c = waConfig();
  if (!c.waba) throw new Error('مفيش WABA ID. اربط واتساب تاني أو حدّث الإعدادات.');
  const r = await graph('GET', `/${c.waba}/message_templates?fields=id,name,status,language,category,components&limit=200`);
  let n = 0;
  for (const t of r.data || []) { saveLocal({ name: t.name, language: t.language, category: t.category }, t); n++; }
  return { synced: n, templates: listTemplates() };
}

export async function deleteTemplate(id) {
  const row = q.get('SELECT * FROM wa_templates WHERE id=?', Number(id));
  if (!row) throw new Error('القالب مش موجود');
  const c = waConfig();
  if (row.meta_id && c.waba) {
    try { await graph('DELETE', `/${c.waba}/message_templates?name=${encodeURIComponent(row.name)}`); } catch { /* بنمسحه محليًا برضو */ }
  }
  q.run('DELETE FROM wa_templates WHERE id=?', row.id);
  return { ok: true };
}

/** إرسال قالب لعميل (مسموح خارج نافذة 24 ساعة لو القالب معتمد) */
export async function sendTemplate(conv, { name, language, params = [], header_params = [] }) {
  if (conv.channel !== 'whatsapp') throw new Error('القوالب على واتساب بس');
  const c = waConfig();
  if (!c.phone) throw new Error('رقم واتساب مش مضبوط');
  const tpl = q.get('SELECT * FROM wa_templates WHERE name=? AND language=?', name, language);
  if (tpl && !['APPROVED', 'PENDING'].includes(String(tpl.status).toUpperCase())) throw new Error(`القالب حالته ${tpl.status} ومش جاهز للإرسال`);
  const components = [];
  if (header_params.length) components.push({ type: 'header', parameters: header_params.map((x) => ({ type: 'text', text: String(x) })) });
  if (params.length) components.push({ type: 'body', parameters: params.map((x) => ({ type: 'text', text: String(x) })) });
  const r = await graph('POST', `/${c.phone}/messages`, {
    messaging_product: 'whatsapp', to: conv.external_id, type: 'template',
    template: { name, language: { code: language }, ...(components.length ? { components } : {}) },
  });
  return r.messages?.[0]?.id || null;
}
