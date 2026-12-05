import crypto from 'node:crypto';
import { getSettings, updateSettings } from '../db.js';
import { getPlatformSettings, metaConfig, linkChannel, unlinkChannel, linksOf, limitOf, hasFeature, tenantInfo, allTenantIds } from '../platform.js';
import { currentTenantId, runInTenant } from '../tenancy.js';
import { graphUrl, DEFAULT_GRAPH_VERSION } from './graph.js';
import { alertOwner } from '../notify.js';
import * as logger from '../logger.js';

/**
 * ربط ماسنجر وإنستجرام وواتساب بزرار واحد (Embedded Signup / Facebook Login for Business) بتطبيق ميتا واحد للمنصة.
 * واتساب: نافذة ميتا بترجّع كود، والسيرفر بيبدّله بتوكن. ماسنجر وإنستجرام: الإعداد من نوع "توكن مستخدم"، فميتا
 * بترجّع للمتصفح توكن قصير العمر (تبديل كود النوع ده هنا اترفض بغلطة redirect_uri). السيرفر بيتأكد إنه تبع تطبيقنا
 * ويبدّله بتوكن طويل. التوكن الطويل وتوكنات الصفحات ما بتوصلش للمتصفح.
 * https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business
 */
const ver = () => metaConfig().graph_version || DEFAULT_GRAPH_VERSION;
async function graph(method, path, { token, params, body } = {}) {
  const url = new URL(graphUrl(path, ver()));
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, v);
  const res = await fetch(url, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = `Meta: ${data?.error?.message || res.status}`;
    logger.warn('connect', `${method} ${path}: ${message}`); // عشان سبب فشل الربط يبان في السجل
    throw Object.assign(new Error(message), { code: data?.error?.code });
  }
  return data;
}

export async function exchangeCode(code) {
  const m = metaConfig();
  const d = await graph('GET', '/oauth/access_token', { params: { client_id: m.app_id, client_secret: m.app_secret, code } });
  if (!d.access_token) throw new Error('ميتا ما رجّعتش توكن');
  return d.access_token;
}

/* تذاكر قصيرة العمر تحمل توكن المستخدم على السيرفر (عشان ما يمرّش على المتصفح) */
const tickets = new Map();
function putTicket(tenantId, token, pages) {
  const id = crypto.randomBytes(16).toString('hex');
  tickets.set(id, { tenantId, token, pages, exp: Date.now() + 10 * 60000 });
  for (const [k, v] of tickets) if (v.exp < Date.now()) tickets.delete(k);
  return id;
}
function takeTicket(id) {
  const t = tickets.get(id);
  if (!t || t.exp < Date.now() || t.tenantId !== currentTenantId()) throw new Error('انتهت صلاحية الجلسة، ابدأ الربط من الأول.');
  return t;
}

const PAGE_FIELDS = 'id,name,access_token,instagram_business_account{id,username}';
const PAGE_SCOPES = ['pages_show_list', 'pages_messaging', 'pages_manage_metadata'];

/**
 * يرفض أي توكن مش صادر لتطبيق المنصة، ويرجّع نسخة طويلة العمر (توكنات الصفحات اللي منها ما بتنتهيش بعد ساعة)
 * ومعاها أرقام الصفحات اللي صاحب الحساب وافق عليها واحدة واحدة (granular_scopes).
 */
async function longLivedToken(shortToken) {
  if (!shortToken) throw new Error('ميتا ما رجّعتش توكن');
  const m = metaConfig();
  const { data } = await graph('GET', '/debug_token', { token: `${m.app_id}|${m.app_secret}`, params: { input_token: shortToken } });
  if (!data?.is_valid || String(data.app_id) !== String(m.app_id)) throw new Error('توكن ميتا غير صالح، ابدأ الربط من الأول.');
  const d = await graph('GET', '/oauth/access_token', { params: { grant_type: 'fb_exchange_token', client_id: m.app_id, client_secret: m.app_secret, fb_exchange_token: shortToken } });
  if (!d.access_token) throw new Error('ميتا ما رجّعتش توكن');
  const granted = (data.granular_scopes || []).filter((s) => PAGE_SCOPES.includes(s.scope)).flatMap((s) => s.target_ids || []).map(String);
  return { token: d.access_token, granted: [...new Set(granted)].filter((id) => /^\w+$/.test(id)) };
}

/**
 * كل صفحات الحساب: /me/accounts بكل صفحاتها (pagination)، وبعدها أي صفحة وافق عليها ومش في القايمة
 * بنطلبها برقمها. ده بيحصل مع صفحات تبع Business Manager: ميتا ساعات ما بترجّعهاش في /me/accounts.
 */
async function listPages(token, granted) {
  const found = new Map();
  let after = '';
  for (let i = 0; i < 10; i++) {
    const d = await graph('GET', '/me/accounts', { token, params: { fields: PAGE_FIELDS, limit: '100', ...(after ? { after } : {}) } });
    for (const p of d.data || []) found.set(String(p.id), p);
    after = d.paging?.next ? d.paging.cursors?.after : '';
    if (!after) break;
  }
  const listed = found.size;
  const missing = granted.filter((id) => !found.has(id)).slice(0, 100);
  for (let i = 0; i < missing.length; i += 10) {
    await Promise.all(missing.slice(i, i + 10).map(async (id) => {
      try {
        const p = await graph('GET', `/${id}`, { token, params: { fields: PAGE_FIELDS } });
        if (p.access_token) found.set(id, p);
      } catch { /* graph() سجّل السبب */ }
    }));
  }
  const lost = missing.filter((id) => !found.has(id)).length;
  // أعداد بس: عشان لو صاحب متجر قال "صفحاتي ناقصة" نعرف النقص من ميتا ولا من عندنا
  logger[lost || !found.size ? 'warn' : 'info']('connect', `صفحات ميتا: في القايمة ${listed}، وافق عليها بالاسم ${granted.length}، اتجابت برقمها ${found.size - listed}، ما اتجابتش ${lost}`);
  return [...found.values()];
}

export async function pagesFromLogin(accessToken) {
  const { token, granted } = await longLivedToken(accessToken);
  const pages = (await listPages(token, granted)).map((p) => ({ id: p.id, name: p.name, access_token: p.access_token, instagram: p.instagram_business_account ? { id: p.instagram_business_account.id, username: p.instagram_business_account.username } : null }));
  if (!pages.length) {
    logger.warn('connect', 'ميتا ما رجّعتش أي صفحة للحساب');
    throw new Error('مفيش صفحات فيسبوك على الحساب ده، أو ما اديتش صلاحية الوصول للصفحة. جرّب تاني ودوس "Edit settings" في نافذة ميتا واختار الصفحة.');
  }
  const ticket = putTicket(currentTenantId(), token, pages);
  return { ticket, pages: pages.map(({ id, name, instagram }) => ({ id, name, instagram })) };
}

function checkPlan(channel, alsoEnabling = 0) {
  const info = tenantInfo(); const st = getSettings().channels;
  if (channel !== 'messenger' && !hasFeature(info, channel)) throw new Error('القناة دي مش متاحة في باقتك.');
  const on = ['messenger', 'instagram', 'whatsapp'].filter((c) => st[c].enabled && c !== channel).length + 1 + alsoEnabling;
  const lim = limitOf(info, 'channels');
  if (lim >= 0 && on > lim) throw new Error(`باقتك بتسمح بـ ${lim} قناة بس. رقّي الباقة لتفعيل المزيد.`);
}

/** يربط الصفحة (ماسنجر) ولو فيها إنستجرام بيربطه كمان لو طُلب */
export async function connectPage({ ticket, page_id, with_instagram = true }) {
  const t = takeTicket(ticket);
  const page = t.pages.find((p) => p.id === String(page_id));
  if (!page) throw new Error('الصفحة مش من اللي اخترتها');
  checkPlan('messenger');
  const tid = currentTenantId();
  linkChannel(tid, 'messenger', page.id, page.name);
  await graph('POST', `/${page.id}/subscribed_apps`, { token: page.access_token, params: { subscribed_fields: 'messages,message_echoes,messaging_postbacks' } });
  const patch = { messenger: { enabled: true, page_access_token: page.access_token, page_id: page.id, page_name: page.name } };
  let igLinked = null;
  if (with_instagram && page.instagram) {
    try { checkPlan('instagram', patch.messenger.enabled && !getSettings().channels.messenger.enabled ? 1 : 0); linkChannel(tid, 'instagram', page.instagram.id, page.instagram.username || ''); patch.instagram = { enabled: true, access_token: page.access_token, account_id: page.instagram.id, account_name: page.instagram.username || '' }; igLinked = page.instagram.username || page.instagram.id; }
    catch (e) { logger.warn('connect', `إنستجرام ما اتربطش: ${e.message}`); }
  }
  updateSettings({ channels: patch });
  tickets.delete(ticket);
  return { messenger: page.name, instagram: igLinked };
}

/**
 * عنوان استقبال واتساب بتاع المنصة، بنبعته لميتا مع كل حساب (Webhook override). من غيره ميتا بتبعت الرسايل
 * لعنوان التطبيق الأساسي، وده ممكن يكون نظام تاني شغال على نفس التطبيق. وبكده العنوان الأساسي ما بنلمسوش.
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/override/
 */
function whatsappWebhook() {
  const base = String(getPlatformSettings().public_url || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\//i.test(base)) throw new Error('ربط واتساب لسه مش جاهز: أدمن المنصة محتاج يضبط الرابط العام (https). كلّم الدعم.');
  return { override_callback_uri: `${base}/webhooks/meta`, verify_token: metaConfig().verify_code };
}

/**
 * حسابات/أرقام واتساب شغالة على نظام تاني ومينفعش البوت يلمسها (WABA ID أو Phone Number ID في PROTECTED_WHATSAPP_IDS).
 * ربطها بيحوّل رسايلها للبوت، فبنرفض قبل أي طلب لميتا.
 */
function assertNotProtected(...ids) {
  const blocked = new Set(String(process.env.PROTECTED_WHATSAPP_IDS || '').split(/[\s,]+/).filter(Boolean));
  if (ids.some((id) => blocked.has(String(id)))) throw new Error('رقم واتساب ده محمي من إدارة المنصة (شغال على نظام تاني) ومينفعش يتربط بالبوت.');
}

/** موعد انتهاء التوكن بالمللي ثانية، 0 = ما بينتهيش، null = معرفناش */
async function tokenExpiry(token) {
  const m = metaConfig();
  try {
    const { data } = await graph('GET', '/debug_token', { token: `${m.app_id}|${m.app_secret}`, params: { input_token: token } });
    return data?.is_valid && Number.isFinite(data.expires_at) ? data.expires_at * 1000 : null;
  } catch { return null; }
}

/** الخطوة الأولى: توكن + اشتراك في الرسايل. الرقم ما بيشتغلش غير بعد registerWhatsapp */
export async function connectWhatsapp({ code, waba_id, phone_number_id }) {
  if (!code || !waba_id || !phone_number_id) throw new Error('بيانات واتساب ناقصة من ميتا');
  const waba = String(waba_id); const phone = String(phone_number_id);
  if (![waba, phone].every((id) => /^\w+$/.test(id))) throw new Error('بيانات واتساب من ميتا غير صالحة');
  assertNotProtected(waba, phone);
  const webhook = whatsappWebhook();
  checkPlan('whatsapp');
  const token = await exchangeCode(code); // الكود صالح 30 ثانية بس، فمفيش أي انتظار قبله
  // الأرقام جاية من المتصفح، فبنتأكد إن الرقم فعلًا تحت الحساب ده قبل ما نحجزه للمتجر
  const { data: phones } = await graph('GET', `/${waba}/phone_numbers`, { token, params: { fields: 'id', limit: '100' } });
  if (!(phones || []).some((p) => String(p.id) === phone)) throw new Error('الرقم ده مش تبع حساب واتساب اللي اخترته. ابدأ الربط من الأول.');
  linkChannel(currentTenantId(), 'whatsapp', phone, waba);
  await graph('POST', `/${waba}/subscribed_apps`, { token, body: webhook });
  const expires = await tokenExpiry(token);
  updateSettings({ channels: { whatsapp: { enabled: true, access_token: token, phone_number_id: phone, waba_id: waba, registered: false, token_expires_at: expires } } });
  return { phone_number_id: phone, registered: false };
}

/**
 * تفعيل الرقم على Cloud API. الـ PIN هو رمز التحقق بخطوتين: لو الرقم عليه واحد لازم هو نفسه، ولو لأ بيبقى ده رمزه.
 * ما بنحفظوش عندنا. ميتا بتسمح بـ 10 محاولات للرقم كل 72 ساعة.
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/registration
 */
export async function registerWhatsapp({ pin } = {}) {
  const w = getSettings().channels.whatsapp;
  if (!w.access_token || !linksOf(currentTenantId()).some((l) => l.channel === 'whatsapp' && l.external_id === w.phone_number_id)) throw new Error('اربط واتساب الأول.');
  assertNotProtected(w.waba_id, w.phone_number_id);
  if (!/^\d{6}$/.test(String(pin || ''))) throw new Error('الـ PIN لازم يكون 6 أرقام.');
  try {
    await graph('POST', `/${w.phone_number_id}/register`, { token: w.access_token, body: { messaging_product: 'whatsapp', pin: String(pin) } });
  } catch (e) {
    if (e.code === 133005) throw new Error('الـ PIN غلط. اكتب رمز التحقق بخطوتين الحالي للرقم، أو غيّره من WhatsApp Manager وجرّب تاني.');
    if (e.code === 133016) throw new Error('محاولات كتير على الرقم ده. ميتا بتسمح بـ 10 كل 72 ساعة، استنى وجرّب بعدين.');
    throw e;
  }
  updateSettings({ channels: { whatsapp: { registered: true } } });
  return { registered: true };
}

const DAY = 86400000;
/**
 * لو إعداد ميتا بيطلّع توكن بينتهي بعد 60 يوم، بنجدّده قبل ما ينتهي بـ 20 يوم. لو التجديد فشل وفاضل أقل من
 * 10 أيام بنبلّغ صاحب المتجر. التوكن اللي ما بينتهيش ما بنلمسوش.
 * https://developers.facebook.com/docs/business-management-apis/system-users/install-apps-and-generate-tokens
 */
export async function refreshWhatsappToken() {
  const { enabled, access_token: token } = getSettings().channels.whatsapp;
  if (!enabled || !token || !linksOf(currentTenantId()).some((l) => l.channel === 'whatsapp')) return;
  const expires = await tokenExpiry(token);
  if (expires === null) return;
  const patch = { token_expires_at: expires };
  if (expires && expires - Date.now() < 20 * DAY) {
    try {
      const m = metaConfig();
      const d = await graph('GET', '/oauth/access_token', { params: { grant_type: 'fb_exchange_token', client_id: m.app_id, client_secret: m.app_secret, set_token_expires_in_60_days: 'true', fb_exchange_token: token } });
      if (!d.access_token) throw new Error('ميتا ما رجّعتش توكن');
      patch.access_token = d.access_token;
      patch.token_expires_at = (await tokenExpiry(d.access_token)) ?? (d.expires_in ? Date.now() + d.expires_in * 1000 : null);
    } catch (e) {
      logger.warn('connect', `تجديد توكن واتساب فشل: ${e.message}`);
      if (expires - Date.now() < 10 * DAY) await alertOwner('⚠️ ربط واتساب قرّب ينتهي ومقدرناش نجدّده. من صفحة القنوات: افصل واتساب واربطه تاني.');
    }
  }
  if (getSettings().channels.whatsapp.access_token !== token) return; // اتفصل أو اتربط من جديد وإحنا مستنيين ميتا
  updateSettings({ channels: { whatsapp: patch } });
}

export function startTokenScheduler() {
  const run = async () => {
    for (const tid of allTenantIds()) {
      await runInTenant(tid, () => refreshWhatsappToken()).catch((e) => logger.warn('connect', `تجديد توكن واتساب (متجر ${tid}): ${e.message}`));
    }
  };
  setTimeout(run, 60000).unref();
  setInterval(run, DAY).unref();
}

export function disconnect(channel) {
  if (!['messenger', 'instagram', 'whatsapp'].includes(channel)) throw new Error('قناة غير معروفة');
  unlinkChannel(currentTenantId(), channel);
  const clear = { messenger: { enabled: false, page_access_token: '', page_id: '', page_name: '' }, instagram: { enabled: false, access_token: '', account_id: '', account_name: '' }, whatsapp: { enabled: false, access_token: '', phone_number_id: '', waba_id: '', registered: null, token_expires_at: null } }[channel];
  updateSettings({ channels: { [channel]: clear } });
}

export function connectInfo() {
  const m = metaConfig(); const ps = getPlatformSettings();
  const w = getSettings().channels.whatsapp;
  return {
    available: Boolean(m.app_id && m.app_secret), app_id: m.app_id || null, graph_version: m.graph_version,
    config_id_whatsapp: m.config_id_whatsapp || null, config_id_messenger: m.config_id_messenger || null,
    links: linksOf(currentTenantId()), webhook_managed_by_platform: Boolean(ps.public_url),
    whatsapp: { needs_register: w.registered === false, token_expires_at: w.token_expires_at || null },
  };
}
