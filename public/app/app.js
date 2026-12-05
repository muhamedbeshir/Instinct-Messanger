/* لوحة تحكم المتجر (العميل): عربي RTL، بدون مكتبات. التصميم من shared/base.css */
import { $, $$, esc, fmt, when, day, CH, toast, api, get, post, put, patch, del, modal, confirmBox, beep, meter, setUnauthorizedHandler, icon, MARK, chIcon, channel, head, shellHtml, bindShell, columnChart } from '/shared/ui.js';

/* ---------------- مولّد حقول الإعدادات ---------------- */
function getPath(o, p) { return p.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
function setPath(o, p, v) { const ks = p.split('.'); let c = o; ks.slice(0, -1).forEach((k) => { c = c[k] ??= {}; }); c[ks.at(-1)] = v; }

function fieldHtml(f, values) {
  const v = getPath(values, f.path);
  const id = `f_${f.path.replace(/\W/g, '_')}`;
  const hint = f.hint ? `<div class="hint">${esc(f.hint)}</div>` : '';
  const attr = `data-path="${esc(f.path)}" data-type="${f.type}" id="${id}"`;
  switch (f.type) {
    case 'bool': return `<label class="chk"><input type="checkbox" ${attr} ${v ? 'checked' : ''}> ${esc(f.label)}</label>${hint}`;
    case 'textarea': return `<label for="${id}">${esc(f.label)}</label><textarea ${attr} ${f.rows ? `style="min-height:${f.rows * 24}px"` : ''}>${esc(v)}</textarea>${hint}`;
    case 'select': return `<label for="${id}">${esc(f.label)}</label><select ${attr}>${f.options.map(([val, lab]) => `<option value="${esc(val)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(lab)}</option>`).join('')}</select>${hint}`;
    case 'list': return `<label for="${id}">${esc(f.label)}</label><input ${attr} value="${esc((v || []).join('، '))}">${hint || '<div class="hint">افصل بين العناصر بفاصلة</div>'}`;
    case 'number': return `<label for="${id}">${esc(f.label)}</label><input type="number" step="any" ${attr} value="${esc(v)}">${hint}`;
    case 'secret': return `<label for="${id}">${esc(f.label)}</label><input type="password" autocomplete="new-password" ${attr} value="${v === '__set__' ? '__set__' : esc(v)}" placeholder="${v === '__set__' ? 'محفوظ (اكتب قيمة جديدة لتغييره)' : ''}">${hint}`;
    case 'rows': {
      const rows = f.asMap ? Object.entries(v || {}).map(([k, val]) => ({ [f.cols[0].k]: k, [f.cols[1].k]: val })) : (v || []);
      const cols = f.cols.map((c) => `<th>${esc(c.label)}</th>`).join('');
      const body = rows.map((r) => rowHtml(f, r)).join('');
      return `<label>${esc(f.label)}</label><div class="tablewrap"><table data-rows="${esc(f.path)}" ${attr} data-asmap="${f.asMap ? 1 : 0}"><thead><tr>${cols}<th></th></tr></thead><tbody>${body}</tbody></table></div><button type="button" class="ghost small" data-addrow="${esc(f.path)}">إضافة سطر</button>${hint}`;
    }
    default: return `<label for="${id}">${esc(f.label)}</label><input ${attr} value="${esc(v)}" ${f.dir ? `dir="${f.dir}"` : ''}>${hint}`;
  }
}
function rowHtml(f, r) {
  return `<tr>${f.cols.map((c) => c.type === 'bool'
    ? `<td><input type="checkbox" data-k="${c.k}" ${r[c.k] ? 'checked' : ''}></td>`
    : `<td><input data-k="${c.k}" value="${esc(r[c.k] ?? '')}" ${c.dir ? `dir="${c.dir}"` : ''}></td>`).join('')}<td><button type="button" class="quiet icon" data-delrow aria-label="شيل السطر">${icon('close')}</button></td></tr>`;
}
function bindRows(root, fieldsByPath) {
  root.addEventListener('click', (e) => {
    const add = e.target.closest('[data-addrow]'); const delb = e.target.closest('[data-delrow]');
    if (add) { const f = fieldsByPath[add.dataset.addrow]; $(`[data-rows="${add.dataset.addrow}"] tbody`, root).insertAdjacentHTML('beforeend', rowHtml(f, f.defaults || {})); }
    if (delb) delb.closest('tr').remove();
  });
}
function readFields(root, fields) {
  const out = {};
  for (const f of fields) {
    const el = $(`[data-path="${f.path}"]`, root); if (!el) continue;
    let v;
    if (f.type === 'bool') v = el.checked;
    else if (f.type === 'number') v = el.value === '' ? 0 : Number(el.value);
    else if (f.type === 'list') v = el.value.split(/[,،\n]/).map((s) => s.trim()).filter(Boolean);
    else if (f.type === 'rows') {
      const rows = $$('tbody tr', el).map((tr) => Object.fromEntries($$('[data-k]', tr).map((i) => [i.dataset.k, i.type === 'checkbox' ? i.checked : i.value.trim()])));
      v = f.asMap ? Object.fromEntries(rows.filter((r) => r[f.cols[0].k]).map((r) => [r[f.cols[0].k], r[f.cols[1].k]])) : rows.filter((r) => Object.values(r).some((x) => x !== '' && x !== false));
    } else v = el.value;
    setPath(out, f.path, v);
  }
  return out;
}

/* ---------------- تعريف إعدادات النظام (كلها قابلة للتعديل) ---------------- */
const T = (path, label, type = 'text', extra = {}) => ({ path, label, type, ...extra });
const GROUPS = {
  business: { title: 'بيانات المتجر والسياسات', hint: 'البوت بيستخدم المعلومات دي في الرد. اكتب اللي تحب العميل يعرفه.', fields: [
    T('business.name', 'اسم المتجر'), T('business.description', 'نبذة عن المتجر', 'textarea'), T('business.phone', 'تليفون المتجر'), T('business.address', 'العنوان'),
    T('business.working_hours_text', 'مواعيد العمل (نص يظهر للبوت)'),
    T('business.policies.return', 'سياسة الإرجاع', 'textarea'), T('business.policies.exchange', 'سياسة الاستبدال', 'textarea'), T('business.policies.warranty', 'الضمان', 'textarea'),
    T('business.policies.delivery', 'معلومات التوصيل', 'textarea'), T('business.policies.other', 'سياسات أخرى', 'textarea')] },
  persona: { title: 'شخصية البوت وتعليماته', hint: 'ده البرومبت اللي بتتحكم فيه. القواعد الأمنية الأساسية (عدم اختراع أسعار، تأكيد الأوردر قبل التسجيل...) مقفولة ومضافة تلقائيًا فوق كلامك.', fields: [
    T('persona.instructions', 'التعليمات الأساسية (شخصية البوت وهدفه)', 'textarea', { rows: 6 }),
    T('persona.style', 'الأسلوب واللهجة', 'textarea', { rows: 4 }), T('persona.greeting', 'رسالة الترحيب', 'text', { hint: 'ممكن تستخدم {business_name}' }),
    T('persona.extra_instructions', 'تعليمات إضافية (عروض، حاجات تركز عليها...)', 'textarea', { rows: 6, hint: 'أي حاجة جديدة عايز البوت يعرفها تحطها هنا وتتطبق فورًا' }),
    T('persona.forbidden_topics', 'مواضيع ممنوع البوت يتكلم فيها')] },
  ai: { title: 'الذكاء الاصطناعي', fields: [
    T('ai.provider', 'المشغّل', 'select', { options: [['auto', 'تلقائي (Claude لو فيه مفتاح، وإلا تجريبي)'], ['anthropic', 'Claude فقط'], ['mock', 'تجريبي (قواعد بسيطة، للاختبار فقط)']] }),
    T('ai.api_key', 'مفتاح Claude (Anthropic API Key)', 'secret', { hint: 'من console.anthropic.com (بيشتغل لما المنصة تكون شغالة على Claude)' }), T('ai.model', 'اسم الموديل', 'text', { dir: 'ltr' }),
    T('ai.max_tokens', 'أقصى طول للرد (tokens)', 'number'), T('ai.timeout_ms', 'مهلة الرد (ميلي ثانية)', 'number'), T('ai.understand_images', 'يفهم الصور اللي العميل يبعتها', 'bool')] },
  bot: { title: 'سلوك البوت', fields: [
    T('bot.enabled', 'البوت شغال (إيقاف كامل لو ألغيته)', 'bool'),
    T('bot.debounce_ms', 'استنى قبل الرد (ميلي ثانية) لتجميع رسائل العميل', 'number'), T('bot.history_limit', 'عدد الرسائل اللي يفتكرها', 'number'),
    T('bot.max_tool_rounds', 'أقصى خطوات تفكير للرد الواحد', 'number'),
    T('bot.human_takeover_minutes', 'لو رديت أنت بنفسك، البوت يسكت كام دقيقة؟', 'number', { hint: '0 = ما يسكتش' }), T('bot.typing_indicator', 'إظهار "بيكتب..." للعميل', 'bool'),
    T('bot.max_attempts', 'عدد محاولات إعادة الرد عند الفشل', 'number'), T('bot.fallback_message', 'رسالة الاعتذار لو البوت فشل', 'textarea'),
    T('bot.fallback_message_en', 'رسالة الاعتذار بالإنجليزي (اختياري)', 'textarea'),
    T('bot.language', 'لغة ردود البوت', 'select', { options: [['auto', 'يكلم العميل بنفس لغته'], ['ar', 'عربي مصري دايمًا'], ['en', 'إنجليزي دايمًا']] }),
    T('bot.abandoned_cart.enabled', 'متابعة السلة المتروكة (رسالة واحدة لطيفة)', 'bool'),
    T('bot.abandoned_cart.minutes', 'بعد كام دقيقة من غير كلام تتبعت المتابعة؟', 'number'),
    T('bot.abandoned_cart.message', 'رسالة متابعة السلة', 'textarea'),
    T('handoff.keywords', 'كلمات تحوّل العميل لموظف فورًا', 'list'), T('handoff.message', 'رسالة التحويل لموظف', 'textarea'), T('handoff.pause_bot', 'يوقف البوت بعد التحويل', 'bool'),
    T('learning.mode', 'التعلم من ردودك', 'select', { options: [['review', 'يحفظ الردود ويستنى موافقتك'], ['auto', 'يحفظ الردود تلقائيًا'], ['off', 'بدون تعلم']], hint: 'لما ترد على سؤال البوت ما عرفوش، الإجابة بتتحفظ في قاعدة المعرفة ويستخدمها بعد كده' })] },
  hours: { title: 'مواعيد العمل', fields: [
    T('working_hours.enabled', 'فعّل مواعيد العمل', 'bool'), T('working_hours.start', 'من (HH:MM)', 'text', { dir: 'ltr' }), T('working_hours.end', 'إلى (HH:MM)', 'text', { dir: 'ltr' }),
    T('working_hours.timezone', 'المنطقة الزمنية', 'text', { dir: 'ltr' }), T('working_hours.off_hours_message', 'رسالة خارج المواعيد', 'textarea'), T('working_hours.bot_replies_off_hours', 'البوت يكمل رد برضو خارج المواعيد', 'bool')] },
  orders: { title: 'الأوردرات', fields: [
    T('orders.customer_fields', 'البيانات المطلوبة من العميل', 'rows', { cols: [{ k: 'key', label: 'المفتاح (name/phone/governorate/address أو جديد)', dir: 'ltr' }, { k: 'label', label: 'الاسم الظاهر' }, { k: 'hint', label: 'سؤال/توضيح' }, { k: 'required', label: 'إجباري', type: 'bool' }], defaults: { required: true }, hint: 'تقدر تضيف أي حقل (مثلًا: ملاحظات، موعد التسليم). name و phone و governorate و address ليهم معاملة خاصة.' }),
    T('orders.phone_regex', 'شكل رقم الموبايل المقبول (Regex، فاضي = أي رقم)', 'text', { dir: 'ltr' }),
    T('orders.require_confirmation', 'لازم تأكيد صريح من العميل قبل تسجيل الأوردر', 'bool'), T('orders.decrement_stock', 'ينقّص المخزون عند تسجيل الأوردر', 'bool'),
    T('orders.statuses', 'حالات الأوردر', 'list'), T('orders.default_status', 'الحالة الأولى للأوردر'), T('orders.number_prefix', 'بداية رقم الأوردر', 'text', { dir: 'ltr' }), T('orders.next_number', 'رقم الأوردر الجاي', 'number'),
    T('orders.invoice_prefix', 'بداية رقم الفاتورة', 'text', { dir: 'ltr' }), T('orders.next_invoice', 'رقم الفاتورة الجاي', 'number'),
    T('orders.tax_percent', 'نسبة الضريبة % (0 = مفيش)', 'number'), T('orders.currency', 'العملة', 'text', { dir: 'ltr' }),
    T('orders.payment_methods', 'طرق الدفع', 'rows', { cols: [{ k: 'name', label: 'الاسم' }, { k: 'instructions', label: 'تعليمات (رقم المحفظة مثلًا)' }] })] },
  shipping: { title: 'الشحن والخصومات (إعدادات عامة)', hint: 'أسعار كل محافظة من صفحة "الشحن". الخصومات والأوضاع من صفحة "الخصومات والأوضاع".', fields: [
    T('shipping.default_price', 'سعر الشحن الافتراضي', 'number'), T('shipping.free_over', 'شحن مجاني لو المبلغ فوق (0 = معطل)', 'number'),
    T('shipping.unknown_governorate', 'لو المحافظة مش في الجدول', 'select', { options: [['ask', 'يرجع يسأل العميل'], ['default_price', 'يطبق السعر الافتراضي']] }),
    T('shipping.integration.provider', 'شركة الشحن', 'select', { options: [['', 'بدون ربط (تتبع يدوي)'], ['bosta', 'Bosta'], ['custom', 'شركة تانية (API متوافق)']] }),
    T('shipping.integration.api_key', 'مفتاح شركة الشحن', 'secret'), T('shipping.integration.base_url', 'Base URL للشركة (اختياري)', 'text', { dir: 'ltr' }),
    T('shipping.integration.tracking_url', 'رابط التتبع ({tracking} = رقم الشحنة)', 'text', { dir: 'ltr' }),
    T('data.retention_days', 'الاحتفاظ بالرسائل (أيام، 0 = بدون حذف)', 'number', { hint: 'بيحذف الرسائل والمحادثات القديمة تلقائيًا حسب سياسة الخصوصية' }),
    T('discounts.max_percent_cap', 'أقصى خصم مسموح (% من المجموع) مهما كانت القواعد', 'number')] },
  notifications: { title: 'الإشعارات والربط بالشيت', fields: [
    T('notifications.order_webhook_url', 'رابط Webhook للأوردرات (Google Apps Script)', 'text', { dir: 'ltr', hint: 'كل أوردر جديد بيتبعت هنا ويتضاف لشيتك. اقرأ docs/SETUP.md' }), T('notifications.order_webhook_secret', 'كلمة سر الـ Webhook (اختياري)', 'secret'),
    T('notifications.telegram_bot_token', 'Telegram Bot Token (للتنبيهات على موبايلك)', 'secret'), T('notifications.telegram_chat_id', 'Telegram Chat ID', 'text', { dir: 'ltr' }),
    T('notifications.notify_customer_on_status', 'ابعت للعميل رسالة لما تتغير حالة أوردره', 'bool'),
    T('notifications.status_messages', 'رسائل الحالات', 'rows', { asMap: true, cols: [{ k: 'status', label: 'الحالة' }, { k: 'message', label: 'الرسالة ({number} = رقم الأوردر)' }] })] },
  channels: { title: 'ربط القنوات (Meta)', fields: [
    T('channels.public_base_url', 'الرابط العام للسيرفر (https)', 'text', { dir: 'ltr', hint: 'لازم عشان ميتا تبعت صور المنتجات.' }),
    T('channels.app_secret', 'Meta App Secret (للتحقق من الرسائل)', 'secret'),
    T('channels.messenger.enabled', 'تفعيل ماسنجر', 'bool'), T('channels.messenger.page_access_token', 'Page Access Token', 'secret'),
    T('channels.instagram.enabled', 'تفعيل إنستجرام', 'bool'), T('channels.instagram.access_token', 'Instagram Access Token (سيبه فاضي لو بنفس توكن الصفحة)', 'secret'),
    T('channels.whatsapp.enabled', 'تفعيل واتساب', 'bool'), T('channels.whatsapp.phone_number_id', 'WhatsApp Phone Number ID', 'text', { dir: 'ltr' }), T('channels.whatsapp.waba_id', 'WhatsApp Business Account ID (WABA) — مطلوب للقوالب', 'text', { dir: 'ltr' }), T('channels.whatsapp.access_token', 'WhatsApp Access Token', 'secret'),
    T('channels.graph_version', 'إصدار Graph API', 'text', { dir: 'ltr' })] },
  messenger_tools: { title: 'أدوات ماسنجر (القائمة والأسئلة السريعة)', hint: 'بعد الحفظ دوس "مزامنة مع ماسنجر" في نفس الصفحة عشان تتفعّل على الصفحة.', fields: [
    T('channels.menu.enabled', 'القائمة الثابتة في ماسنجر', 'bool'), T('channels.menu.items', 'عناصر القائمة (٣ كحد أقصى)', 'rows', { cols: [{ k: 'title', label: 'العنوان' }, { k: 'payload', label: 'المعرّف' }] }),
    T('channels.ice_breakers.enabled', 'أسئلة سريعة عند بداية الشات (Ice Breakers)', 'bool'), T('channels.ice_breakers.items', 'الأسئلة (٤ كحد أقصى)', 'rows', { cols: [{ k: 'question', label: 'السؤال' }, { k: 'payload', label: 'المعرّف' }] }),
    T('channels.quick_replies', 'أزرار رد سريعة في أول رسالة للعميل', 'rows', { cols: [{ k: 'title', label: 'العنوان' }, { k: 'payload', label: 'المعرّف' }] })] },
};

async function settingsForm(root, groupKeys, { onSaved, flat } = {}) {
  const s = await get('/settings');
  const groups = groupKeys.map((k) => ({ ...GROUPS[k], fields: GROUPS[k].fields.filter((f) => getPath(s, f.path) !== undefined) })).filter((g) => g.fields.length);
  const fields = groups.flatMap((g) => g.fields);
  const byPath = Object.fromEntries(fields.map((f) => [f.path, f]));
  const inputs = (g) => g.fields.map((f) => fieldHtml(f, s)).join('');
  root.innerHTML = flat
    ? `${groups.map(inputs).join('')}<div class="modal__foot"><button data-savesettings>حفظ التغييرات</button></div>`
    : `${groups.map((g) => `<section class="fgroup"><div class="fgroup__about"><h2>${esc(g.title)}</h2>${g.hint ? `<div class="hint">${esc(g.hint)}</div>` : ''}</div><div class="fgroup__fields">${inputs(g)}</div></section>`).join('')}
      <div class="savebar"><button data-savesettings>حفظ التغييرات</button><span class="sub">التغييرات بتتطبق على البوت فورًا</span></div>`;
  bindRows(root, byPath);
  $('[data-savesettings]', root).onclick = async () => { await put('/settings', readFields(root, fields)); toast('اتحفظ وبيتطبق فورًا'); onSaved?.(); };
}

/* ---------------- الصفحات ---------------- */
const pages = {};
let currentPage = ''; let cleanup = null;
const main = () => $('#main');

const STATUS_TAG = { 'جديد': 'data', 'ملغي': 'bad', 'تم التسليم': 'ok' };
const statusTag = (st) => `<span class="tag ${STATUS_TAG[st] || ''}">${esc(st)}</span>`;
const empty = (text) => `<div class="empty">${text}</div>`;

/* قيمة الأوردرات لكل يوم في آخر 14 يوم (من غير الملغي). القايمة بترجع 300 أوردر بحد أقصى، فبنعرض الأيام الكاملة بس */
function salesByDay(orders) {
  const oldest = orders.length >= 300 ? Math.min(...orders.map((o) => o.created_at)) : 0;
  const points = [];
  for (let i = 13; i >= 0; i--) {
    const from = new Date(); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - i);
    const to = new Date(from); to.setDate(to.getDate() + 1);
    if (from.getTime() <= oldest) continue;
    const rows = orders.filter((o) => o.created_at >= from.getTime() && o.created_at < to.getTime() && o.status !== 'ملغي');
    const value = rows.reduce((a, o) => a + (Number(o.total) || 0), 0);
    points.push({ value, count: rows.length, today: i === 0, label: String(from.getDate()), title: `${day(from.getTime())}: ${fmt(value)} جنيه، عدد الأوردرات ${rows.length}` });
  }
  return points;
}

pages.home = async (el) => {
  const [o, orders, convs, health] = await Promise.all([get('/overview'), get('/orders?status='), get('/conversations?filter=needs_human'), get('/health')]);
  const checks = [
    [o.products > 0, 'ضيف منتجاتك (من شيت أو يدويًا)', '#/import'],
    [Object.values(health.channels).some((c) => c.enabled && c.configured), 'اربط قناة واحدة على الأقل (ماسنجر / إنستجرام / واتساب)', '#/channels'],
    [Boolean(ME.tenant.name && ME.tenant.name !== 'متجرنا'), 'اكتب بيانات المتجر وسياساته', '#/persona'],
  ];
  const owner = ME.role === 'owner';
  const points = salesByDay(orders);
  const total = points.reduce((a, p) => a + p.value, 0);
  const finding = `${o.needs_human ? `محادثات مستنية ردك: <b>${o.needs_human}</b>.` : 'مفيش محادثات مستنياك.'} أوردرات النهارده: <b>${o.orders_today}</b>${o.orders_today ? ` بقيمة <b>${fmt(o.sales_today)}</b> جنيه` : ''}.`;
  const kpi = (label, value, { href, cls = '' } = {}) => {
    const body = `<span>${label}</span><b class="${cls}${Number(value) === 0 ? ' zero' : ''}">${value}</b>`;
    return href ? `<a class="kpi" href="${href}">${body}</a>` : `<div class="kpi">${body}</div>`;
  };
  el.innerHTML = head('نظرة عامة', { sub: finding, actions: o.needs_human ? '<a class="btn" href="#/chats">رد على المحادثات</a>' : '<a class="btn" href="#/sim">تجربة البوت</a>' })
  + (owner && checks.some((c) => !c[0]) ? `<div class="card"><h2>خطوات التشغيل</h2><ul class="steps-list">${checks.map(([ok, t, h]) => `<li class="${ok ? 'done' : ''}"><span class="check">${ok ? icon('check') : ''}</span>${ok ? `<span>${esc(t)}</span>` : `<a href="${h}">${esc(t)}</a>`}</li>`).join('')}</ul></div>` : '')
  + `<div class="kpis" style="--cols:6;--cols-m:3">
    ${kpi('أوردرات النهارده', o.orders_today)}
    ${kpi('مبيعات النهارده (جنيه)', fmt(o.sales_today), { cls: 'money' })}
    ${kpi('أوردرات لسه جديدة', o.new_orders, { href: '#/orders' })}
    ${kpi('محادثات محتاجاك', o.needs_human, { href: '#/chats', cls: o.needs_human ? 'data' : '' })}
    ${kpi('أسئلة من غير إجابة', o.open_questions, { href: '#/knowledge' })}
    ${kpi('منتجات فعّالة', o.products, { href: owner ? '#/products' : '' })}
  </div>
  <div class="grid split">
    <section class="card"><div class="cardhead"><h2>قيمة الأوردرات يوم بيوم</h2><span class="sub">${orders.length ? `آخر ${points.length} يوم: ${fmt(total)} جنيه، من غير الملغي` : ''}</span></div>
      ${orders.length && points.length ? columnChart(points, `قيمة الأوردرات في آخر ${points.length} يوم، الإجمالي ${fmt(total)} جنيه`) : empty('لسه مفيش أوردرات. أول ما البوت يسجّل أوردر هيظهر هنا.')}</section>
    <section class="card"><div class="cardhead"><h2>محتاجين تدخلك</h2>${convs.length ? '<a class="sub" href="#/chats">كل المحادثات</a>' : ''}</div>
      <div class="list">${convs.slice(0, 5).map((c) => `<div class="li"><div class="grow"><a class="channel" href="#/chats/${c.id}">${chIcon(c.channel)}<b>${esc(c.display_name || c.external_id)}</b></a><br><span class="quote" dir="auto">${esc(c.last_text || 'من غير رسايل')}</span></div><span class="tag warn">${esc(REASONS[c.needs_human_reason] || c.needs_human_reason || 'محتاج رد')}</span></div>`).join('') || empty('مفيش حاجة مستنياك. البوت بيرد على الباقي لوحده.')}</div></section>
  </div>
  <section class="tablebox section"><div class="cardhead" style="padding:14px 16px 0"><h2>آخر الأوردرات</h2><a class="sub" href="#/orders">كل الأوردرات</a></div>
    ${orders.length ? `<div class="tablewrap"><table class="stack"><thead><tr><th>رقم</th><th>العميل</th><th>القناة</th><th>الوقت</th><th>الحالة</th><th class="end">الإجمالي</th></tr></thead><tbody>${orders.slice(0, 6).map((x) => `<tr><td><a href="#/orders"><bdi>${esc(x.number)}</bdi></a></td><td>${esc(x.customer_name)}</td><td>${channel(x.channel)}</td><td class="muted num">${when(x.created_at)}</td><td>${statusTag(x.status)}</td><td class="end push"><b>${fmt(x.total)}</b></td></tr>`).join('')}</tbody></table></div>` : empty('لسه مفيش أوردرات.')}</section>`;
};
const REASONS = { quota: 'خلصت حصة الردود', human_requested: 'طلب موظف', complaint: 'شكوى', refund: 'استرجاع', payment_proof: 'إيصال دفع', unknown_answer: 'سؤال بدون إجابة', bot_error: 'عطل مؤقت', other: 'محتاج رد' };

/* --- الأوردرات --- */
pages.orders = async (el) => {
  const settings = await get('/settings'); const statuses = settings.orders.statuses;
  let status = ''; let q = '';
  el.innerHTML = head('الأوردرات', { sub: 'كل أوردر البوت سجّله من محادثاتك. غيّر الحالة من الجدول.', actions: '<a class="btn ghost" href="/api/orders/export.xlsx">تصدير Excel</a><a class="btn ghost" href="/api/orders/export.csv">تصدير CSV</a>' })
  + `<div class="tabs" id="st" role="group" aria-label="الحالة">${['', ...statuses].map((x) => `<button type="button" data-v="${esc(x)}" aria-pressed="${x === ''}">${esc(x || 'الكل')}</button>`).join('')}</div>
  <div class="toolbar"><input id="sq" type="search" placeholder="بحث برقم الأوردر أو الاسم أو الموبايل" aria-label="بحث في الأوردرات"></div><div id="list"></div>`;
  const load = async () => {
    const rows = await get(`/orders?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`);
    $('#list', el).innerHTML = `<div class="tablebox">${rows.length ? `<div class="tablewrap"><table class="stack"><thead><tr><th>رقم</th><th>العميل</th><th>المنتجات</th><th>القناة</th><th class="end">الإجمالي</th><th>الحالة</th><th></th></tr></thead><tbody>${rows.map((o) => `<tr>
      <td><b><bdi>${esc(o.number)}</bdi></b><div class="sub num">${when(o.created_at)}</div></td><td class="full">${esc(o.customer_name)}<div class="sub"><bdi dir="ltr">${esc(o.phone)}</bdi><br>${esc(o.governorate)} - ${esc(o.address)}</div></td>
      <td class="full">${o.items.map((i) => `<div>${i.qty}× ${esc(i.name)}${Object.values(i.options || {}).length ? ` <span class="sub">(${esc(Object.values(i.options).join(' / '))})</span>` : ''}</div>`).join('')}</td><td>${channel(o.channel)}</td>
      <td class="end push"><b>${fmt(o.total)}</b><div class="sub">شحن ${fmt(o.shipping)}${o.discount_total ? ` · خصم ${fmt(o.discount_total)}` : ''}</div></td>
      <td><select data-st="${o.id}" aria-label="حالة الأوردر ${esc(o.number)}">${statuses.map((s) => `<option ${s === o.status ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>${o.tracking_number ? `<div class="sub" dir="ltr">${esc(o.shipping_company)} · ${esc(o.tracking_number)}</div>` : ''}${o.refund_total ? `<div class="sub">استرداد: ${fmt(o.refund_total)}</div>` : ''}${o.exported ? '<div class="sub">اتبعت للشيت</div>' : ''}</td>
      <td><div class="actions"><button class="ghost small" data-edit="${o.id}">تعديل</button>${o.conversation_id ? `<a class="btn quiet small ghost" href="#/chats/${o.conversation_id}">المحادثة</a>` : ''}</div></td></tr>`).join('')}</tbody></table></div>` : empty(status || q ? 'مفيش أوردرات بالشكل ده.' : 'لسه مفيش أوردرات. أول ما البوت يسجّل أوردر هيظهر هنا.')}</div>`;
    $$('[data-st]', el).forEach((s) => { s.onchange = async () => { await api('PATCH', `/orders/${s.dataset.st}`, { status: s.value }); toast('اتغيّرت الحالة'); }; });
    $$('[data-edit]', el).forEach((b) => { b.onclick = () => editOrder(rows.find((x) => x.id == b.dataset.edit)); });
  };
  const editOrder = (o) => {
    modal(`أوردر ${o.number}`, `<label>الاسم</label><input id="o_n" value="${esc(o.customer_name)}"><label>الموبايل</label><input id="o_p" value="${esc(o.phone)}"><label>المحافظة</label><input id="o_g" value="${esc(o.governorate)}"><label>العنوان</label><textarea id="o_a">${esc(o.address)}</textarea><label>ملاحظات</label><textarea id="o_t">${esc(o.notes)}</textarea>
      <div class="fields two"><div><label>شركة الشحن</label><input id="o_sc" value="${esc(o.shipping_company)}"></div><div><label>رقم التتبع</label><input id="o_tn" dir="ltr" value="${esc(o.tracking_number)}"></div></div>
      <div class="actions" style="margin-top:8px"><a class="btn ghost small" href="/api/orders/${o.id}/invoice" target="_blank" rel="noopener">فاتورة</a><button type="button" class="ghost small" id="o_ship">شحن مع الشركة</button><button type="button" class="danger small" id="o_ref">استرداد</button><button type="button" class="ghost small" id="o_r">إعادة إرسال للشيت</button></div>`, {
      onSave: async (m) => { await api('PATCH', `/orders/${o.id}`, { customer_name: $('#o_n', m.el).value, phone: $('#o_p', m.el).value, governorate: $('#o_g', m.el).value, address: $('#o_a', m.el).value, notes: $('#o_t', m.el).value, shipping_company: $('#o_sc', m.el).value, tracking_number: $('#o_tn', m.el).value }); load(); },
    });
    const m = $('.modal');
    $('#o_r', m).onclick = async () => { await post(`/orders/${o.id}/resend`); toast('اتجدول الإرسال'); };
    $('#o_ship', m).onclick = async () => { try { const r = await post(`/orders/${o.id}/ship`); toast(`اتعملت شحنة ${r.order.tracking_number}`); m.remove(); load(); } catch (e) { toast(e.message); } };
    $('#o_ref', m).onclick = () => modal('استرداد', `<label>المبلغ</label><input id="r_a" type="number" value="${Math.max(0, (o.total || 0) - (o.refund_total || 0))}"><label>السبب</label><input id="r_r"><label class="chk"><input type="checkbox" id="r_s" checked> رجّع المخزون</label>`, { saveText: 'استرداد', onSave: async (mm) => { await post(`/orders/${o.id}/refund`, { amount: Number($('#r_a', mm.el).value), reason: $('#r_r', mm.el).value, restock: $('#r_s', mm.el).checked }); m.remove(); load(); } });
  };
  $('#st', el).onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; status = b.dataset.v; $$('#st [data-v]', el).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); load(); };
  $('#sq', el).oninput = (e) => { q = e.target.value; clearTimeout(pages.orders.t); pages.orders.t = setTimeout(load, 300); };
  await load();
  window.onOrderEvent = load;
  cleanup = () => { window.onOrderEvent = null; };
};

/* --- المحادثات --- */
function threadHtml(messages, { trace } = {}) {
  return messages.map((m) => {
    const img = (m.attachments || []).filter((a) => a.type === 'image').map((a) => `<img src="${a.local ? `/api/inbound/${esc(a.local)}` : esc(a.url)}" alt="صورة من العميل">`).join('');
    const steps = m.meta?.steps?.length ? `<div class="steps">${[...new Set(m.meta.steps)].map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : '';
    const tr = trace && m.meta?.trace?.length ? `<details><summary class="sub">الأدوات (${m.meta.trace.length}) · ${esc(m.meta.provider || '')}</summary><div class="trace">${esc(m.meta.trace.map((t) => `${t.tool}(${JSON.stringify(t.input)})\n→ ${JSON.stringify(t.output).slice(0, 400)}`).join('\n\n'))}</div></details>` : '';
    return `<div class="m ${m.sender} ${m.status === 'failed' ? 'failed' : ''}">${img}${esc(m.text)}${steps}${tr}<small>${m.sender === 'bot' ? 'البوت' : m.sender === 'human' ? 'أنت' : 'العميل'} · ${when(m.created_at)}${m.status === 'failed' ? ' · ما اتبعتش' : ''}</small></div>`;
  }).join('');
}

pages.chats = async (el, arg) => {
  let selected = arg ? Number(arg) : null; let filter = pages.chats.filter || '';
  const FILTERS = [['', 'الكل'], ['needs_human', 'محتاجة تدخلي'], ['paused', 'البوت موقوف فيها']];
  let team = []; let labels = []; let canned = []; let templates = [];
  try { team = (await get('/team')).users.filter((u) => u.active); } catch { team = []; }
  try { [labels, canned] = await Promise.all([get('/labels'), get('/canned-replies')]); } catch { /* */ }
  try { templates = (await get('/whatsapp/templates')).filter((t) => ['APPROVED', 'PENDING'].includes(String(t.status).toUpperCase())); } catch { /* */ }
  el.innerHTML = head('المحادثات', { sub: 'رد بنفسك على أي عميل، أو سيب البوت يكمل.' })
  + `<div class="tabs" id="flt" role="group" aria-label="تصفية المحادثات">${FILTERS.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${v === filter}">${l}</button>`).join('')}</div>
  <div class="chat${selected ? ' has-thread' : ''}"><div class="clist" id="clist"></div><div class="thread" id="thread"><div class="msgs placeholder">اختار محادثة من القايمة</div></div></div>`;
  const loadList = async () => {
    const convs = await get(`/conversations?filter=${filter}`);
    const flag = (c) => {
      if (c.needs_human) return '<span class="tag warn">محتاج تدخل</span>';
      if (c.bot_paused || c.paused_until > Date.now()) return '<span class="tag bad">البوت موقوف</span>';
      return c.orders_count ? `<span class="tag ok">أوردرات: ${c.orders_count}</span>` : '';
    };
    $('#clist', el).innerHTML = convs.map((c) => `<button type="button" class="citem ${c.id === selected ? 'on' : ''}" data-id="${c.id}"><span class="top">${chIcon(c.channel)}<b>${esc(c.display_name || c.external_id)}</b>${c.unread ? `<span class="badge">${c.unread}</span>` : ''}</span><span class="t" dir="auto">${esc(c.last_text || '')}</span><span class="tags">${flag(c)}</span></button>`).join('') || empty(filter ? 'مفيش محادثات بالشكل ده.' : 'لسه مفيش محادثات. أول رسالة من عميل هتظهر هنا.');
    $$('.citem[data-id]', el).forEach((i) => { i.onclick = () => { selected = Number(i.dataset.id); location.hash = `#/chats/${selected}`; }; });
  };
  const loadThread = async () => {
    if (!selected) return;
    const d = await get(`/conversations/${selected}`); const c = d.conversation;
    const th = $('#thread', el); const prev = $('.msgs', th); const atBottom = !prev || prev.scrollHeight - prev.scrollTop - prev.clientHeight < 80;
    const draft = $('#reply', th)?.value || '';
    th.innerHTML = `<div class="thread__head"><div class="row"><a class="btn ghost small back" href="#/chats">${icon('back')}المحادثات</a><div><div class="channel">${chIcon(c.channel)}<b>${esc(c.display_name || c.external_id)}</b></div><div class="sub">${esc([CH[c.channel] || c.channel, ...Object.values(c.customer || {})].join(' · '))}</div><div class="tags">${labels.filter((l) => (c.labels || []).includes(l.id)).map((l) => `<span class="tag" style="border-color:${esc(l.color)}">${esc(l.name)}</span>`).join('')}${c.assigned_to ? `<span class="tag data">مسندة لـ ${esc(team.find((u) => u.id === c.assigned_to)?.name || 'موظف')}</span>` : '<span class="tag">غير مسندة</span>'}</div></div></div>
      <div class="actions">${team.length || ME.role === 'owner' ? `<select id="asg" aria-label="إسناد المحادثة"><option value="">غير مسندة</option>${team.map((u) => `<option value="${u.id}" ${u.id === c.assigned_to ? 'selected' : ''}>${esc(u.name || u.email)}</option>`).join('')}</select>` : ''}<button class="small ghost" id="lbl">تاجات</button>${c.channel === 'whatsapp' && templates.length ? '<button class="small ghost" id="tpl">قالب واتساب</button>' : ''}<button class="small ${c.bot_active ? 'ghost' : ''}" id="tg">${c.bot_active ? 'إيقاف البوت' : 'تشغيل البوت'}</button>${c.needs_human ? '<button class="small ghost" id="rs">تم الحل</button>' : ''}<button class="small danger" id="delc">مسح المحادثة</button></div></div>
      ${d.unanswered.map((u) => `<div class="ask"><b>سؤال البوت ما عرفش يجاوبه:</b> ${esc(u.question)}<div class="row"><textarea data-ua="${u.id}" placeholder="اكتب الإجابة، هتتبعت للعميل وتتحفظ في قاعدة المعرفة" aria-label="إجابة السؤال"></textarea><button class="small" data-uans="${u.id}">رد وتعلّم</button></div></div>`).join('')}
      <div class="msgs" id="msgs">${threadHtml(d.messages, { trace: ME?.platform_admin })}</div>
      <div class="composer">${canned.length ? `<select id="canned" aria-label="رد جاهز"><option value="">رد جاهز…</option>${canned.map((x) => `<option value="${x.id}">${esc(x.title)}</option>`).join('')}</select>` : ''}<textarea id="reply" aria-label="ردك على العميل" placeholder="ردك (البوت هيسكت شوية)">${esc(draft)}</textarea><button id="send">إرسال</button></div>`;
    $('#asg', th)?.addEventListener('change', async (e) => { await post(`/conversations/${selected}/assign`, { user_id: e.target.value || null }); toast('اتسندت'); loadThread(); loadList(); });
    $('#lbl', th).onclick = () => modal('تاجات المحادثة', `<div class="list">${labels.map((l) => `<label class="chk"><input type="checkbox" data-lb="${l.id}" ${(c.labels || []).includes(l.id) ? 'checked' : ''}> ${esc(l.name)}</label>`).join('') || '<p class="sub">مفيش تاجات. اضغط "تاج جديد".</p>'}</div><div class="row"><input id="nl" placeholder="تاج جديد"><button type="button" class="ghost small" id="nladd">إضافة</button></div>`, {
      onSave: async (m) => { const ids = $$('[data-lb]', m.el).filter((i) => i.checked).map((i) => Number(i.dataset.lb)); await post(`/conversations/${selected}/labels`, { label_ids: ids }); labels = await get('/labels'); loadThread(); },
    }).el.querySelector('#nladd').onclick = async (e) => { const name = e.target.closest('.modal').querySelector('#nl').value.trim(); if (!name) return; await post('/labels', { name }); labels = await get('/labels'); toast('اتضاف التاج، اقفل وافتح تاني'); };
    $('#canned', th)?.addEventListener('change', (e) => { const x = canned.find((i) => i.id == e.target.value); if (x) $('#reply', th).value = x.text; });
    $('#tpl', th)?.addEventListener('click', () => {
      const m = modal('إرسال قالب واتساب', `<label>القالب</label><select id="wt"><option value="">اختار…</option>${templates.map((t) => `<option value="${esc(t.name)}|${esc(t.language)}">${esc(t.name)} — ${esc(t.language)}</option>`).join('')}</select><div id="wtp" class="fields two"></div><div class="hint">القوالب بتوصل برّه نافذة 24 ساعة لو معتمدة من ميتا.</div>`, {
        saveText: 'إرسال', onSave: async (mm) => {
          const [name, language] = $('#wt', mm.el).value.split('|');
          if (!name) { toast('اختار القالب', true); return false; }
          const params = $$('[data-bp]', mm.el).map((i) => i.value.trim());
          const header_params = $$('[data-hp]', mm.el).map((i) => i.value.trim());
          const r = await post(`/conversations/${selected}/template`, { name, language, params, header_params });
          if (!r.ok) { toast(r.error || 'ما اتبعتش', true); return false; }
          toast('اتبعت القالب'); loadThread(); loadList();
        },
      });
      const fill = () => {
        const t = templates.find((x) => `${x.name}|${x.language}` === $('#wt', m.el).value);
        if (!t) { $('#wtp', m.el).innerHTML = ''; return; }
        const hn = (String(t.header || '').match(/\{\{\s*\d+\s*\}\}/g) || []).length; const bn = Number(t.params) || 0;
        $('#wtp', m.el).innerHTML = [...Array.from({ length: hn }, (_, i) => `<div><label>عنوان {{${i + 1}}}</label><input data-hp="${i}"></div>`), ...Array.from({ length: bn }, (_, i) => `<div><label>متغير {{${i + 1}}}</label><input data-bp="${i}"></div>`)].join('') || '<div class="sub">القالب من غير متغيرات.</div>';
      };
      $('#wt', m.el).onchange = fill;
    });
    const ms = $('#msgs', th); if (atBottom || !prev) ms.scrollTop = ms.scrollHeight; else ms.scrollTop = prev.scrollTop;
    $('#tg', th).onclick = async () => { await post(`/conversations/${selected}/pause`, { paused: c.bot_active }); loadThread(); loadList(); };
    $('#rs', th)?.addEventListener('click', async () => { await post(`/conversations/${selected}/resolve`); loadThread(); loadList(); });
    $('#delc', th).onclick = async () => { if (!confirmBox('مسح المحادثة برسايلها وصورها نهائيًا؟ الأوردرات بتفضل.')) return; await del(`/conversations/${selected}`); toast('اتمسحت المحادثة'); location.hash = '#/chats'; };
    const send = async () => { const t = $('#reply', th).value.trim(); if (!t) return; $('#reply', th).value = ''; await post(`/conversations/${selected}/send`, { text: t }); loadThread(); loadList(); };
    $('#send', th).onclick = send;
    $('#reply', th).onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(); };
    $$('[data-uans]', th).forEach((b) => { b.onclick = async () => { const a = $(`[data-ua="${b.dataset.uans}"]`, th).value.trim(); if (!a) return; await post(`/unanswered/${b.dataset.uans}/answer`, { answer: a }); toast('اتبعت واتحفظ في قاعدة المعرفة'); loadThread(); loadList(); }; });
    await loadList();
  };
  $('#flt', el).onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; filter = pages.chats.filter = b.dataset.v; $$('#flt [data-v]', el).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); loadList(); };
  await loadList(); await loadThread();
  window.onMsgEvent = (ev) => { loadList(); if (ev.data.conversation_id === selected) loadThread(); };
  cleanup = () => { window.onMsgEvent = null; };
};

/* --- إعادة المراسلة --- */
pages.campaigns = async (el) => {
  el.innerHTML = head('إعادة المراسلة', { sub: 'رسالة واحدة تتبعت للي كلموك قريب: عرض، منتج جديد، أو تفكير بأوردر ما كملش.' })
  + `<div class="card"><div class="fields two"><div><label for="ckind">نوع الحملة</label><select id="ckind"><option value="text">رسالة نصية (داخل نافذة 24 ساعة)</option><option value="template">قالب واتساب (خارج 24 ساعة)</option></select></div><div><label for="cseg">شريحة عملاء (اختياري)</label><select id="cseg"><option value="">كل العملاء المتاحين</option></select></div></div>
    <div id="textbox"><label for="ctext">الرسالة</label><textarea id="ctext" dir="auto" placeholder="مثال: خصم 10% على الهوديز لحد بالليل، تحب أحجزلك مقاسك؟"></textarea><div class="hint num" id="clen"></div>
    <label class="chk"><input type="checkbox" id="cnew"> ابعت بس للي لسه ما طلبوش أوردر</label></div>
    <div id="tplbox" hidden><label for="ctpl">قالب واتساب</label><select id="ctpl"></select><div class="hint">القوالب لازم تكون معتمدة من ميتا. المتغيرات {{1}} {{2}} هتتبعت بالقيم اللي تحت.</div><div id="cparams" class="fields two"></div></div>
    <div class="row" style="margin-top:8px"><button type="button" class="ghost small" id="segnew">شريحة جديدة</button></div>
    <p id="caud" role="status"></p><button id="csend" disabled>إرسال</button>
    <div class="hint">الرسائل النصية بتوصل بس للي كلموك خلال آخر 23 ساعة (سياسة ميتا). قوالب واتساب المعتمدة بتوصل برّه النافذة. كل عميل بياخد رسالة واحدة في اليوم، واللي مستني موظف أو البوت موقوف عنده مش بيتبعتله.</div></div>
  <section class="section"><div class="cardhead"><h2>اللي اتبعت قبل كده</h2></div><div id="clist"></div></section>`;
  const text = $('#ctext', el); const onlyNew = $('#cnew', el); const btn = $('#csend', el); const segSel = $('#cseg', el);
  const kind = $('#ckind', el); const tplBox = $('#tplbox', el); const tplSel = $('#ctpl', el); const paramsBox = $('#cparams', el);
  let data = null; let timer = null; let alive = true;
  const selectedTpl = () => (data?.templates || []).find((t) => `${t.name}|${t.language}` === tplSel.value);
  const reach = () => (kind.value === 'template' ? data.audience_template : (onlyNew.checked ? data.audience_no_orders : data.audience));
  const renderParams = () => {
    const t = selectedTpl(); if (!t) { paramsBox.innerHTML = ''; return; }
    const headerN = (String(t.header || '').match(/\{\{\s*\d+\s*\}\}/g) || []).length;
    const bodyN = Number(t.params) || 0;
    paramsBox.innerHTML = [
      ...Array.from({ length: headerN }, (_, i) => `<div><label>عنوان {{${i + 1}}}</label><input data-hp="${i}"></div>`),
      ...Array.from({ length: bodyN }, (_, i) => `<div><label>متغير {{${i + 1}}}</label><input data-bp="${i}"></div>`),
    ].join('') || '<div class="sub">القالب من غير متغيرات.</div>';
  };
  const draw = () => {
    if (!data) return;
    const a = reach();
    const isTpl = kind.value === 'template';
    tplBox.hidden = !isTpl; $('#textbox', el).hidden = isTpl;
    if (isTpl) {
      $('#clen', el).textContent = '';
      const t = selectedTpl();
      const missing = $$('[data-hp],[data-bp]', paramsBox).some((i) => !i.value.trim());
      $('#caud', el).innerHTML = a.total ? `هتوصل دلوقتي لـ <b>${a.total}</b> عميل واتساب <span class="sub">(خارج نافذة 24 ساعة)</span>` : 'مفيش عملاء واتساب ينفع تتبعتلهم القالب دلوقتي.';
      btn.disabled = !a.total || !t || missing;
    } else {
      text.maxLength = data.max_text;
      $('#clen', el).textContent = `${text.value.length} من ${data.max_text} حرف`;
      $('#caud', el).innerHTML = a.total ? `هتوصل دلوقتي لـ <b>${a.total}</b> عميل <span class="sub">(${Object.entries(a.channels).map(([k, n]) => `${esc(CH[k])} ${n}`).join('، ')})</span>` : 'مفيش عملاء ينفع تتبعتلهم رسالة دلوقتي.';
      btn.disabled = !a.total || !text.value.trim();
    }
  };
  const load = async () => {
    clearTimeout(timer);
    const sid = segSel.value; segSel.disabled = true;
    const fresh = await get(`/campaigns${sid ? `?segment_id=${sid}` : ''}`);
    segSel.disabled = false;
    if (!alive) return;
    data = fresh; draw();
    const cur = segSel.value;
    segSel.innerHTML = `<option value="">كل العملاء المتاحين</option>${(data.segments || []).map((s) => `<option value="${s.id}" ${String(s.id) === cur ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}`;
    const curT = tplSel.value;
    tplSel.innerHTML = `<option value="">اختار قالب…</option>${(data.templates || []).map((t) => `<option value="${esc(t.name)}|${esc(t.language)}" ${`${t.name}|${t.language}` === curT ? 'selected' : ''}>${esc(t.name)} — ${esc(t.language)}${t.status === 'APPROVED' ? '' : ` (${esc(t.status)})`}</option>`).join('')}`;
    if (kind.value === 'template') renderParams();
    const rows = data.campaigns;
    $('#clist', el).innerHTML = `<div class="tablebox">${rows.length ? `<div class="tablewrap"><table class="stack"><thead><tr><th>الرسالة</th><th>الوقت</th><th>النتيجة</th></tr></thead><tbody>${rows.map((c) => `<tr><td class="full" dir="auto">${esc(c.text)}${c.only_no_orders ? '<div class="sub">للي ما طلبوش أوردر بس</div>' : ''}</td><td class="muted num">${when(c.created_at)}</td>
      <td><span class="tag ok">اتبعتت ${c.sent} من ${c.total}</span>${c.queued ? ` <span class="tag">في الطريق ${c.queued}</span>` : ''}${c.failed ? ` <span class="tag bad">ما اتبعتتش ${c.failed}</span>` : ''}${c.skipped ? ` <span class="tag warn" title="مدتهم خلصت أو اتحولوا لموظف قبل ما دورهم ييجي">اتشالوا ${c.skipped}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>` : empty('لسه ما بعتش أي رسالة.')}</div>`;
    if (rows.some((c) => c.queued)) timer = setTimeout(() => load().catch(() => {}), 3000);
  };
  text.oninput = draw; onlyNew.onchange = draw;
  kind.onchange = () => { renderParams(); draw(); };
  tplSel.onchange = () => { renderParams(); draw(); };
  paramsBox.oninput = draw;
  segSel.onchange = () => load();
  $('#segnew', el).onclick = () => modal('شريحة عملاء جديدة', `<label>الاسم</label><input id="sg_n" placeholder="مثال: عملاء ما طلبوش من شهر"><div class="fields two"><div><label>أقل عدد أوردرات</label><input id="sg_min" type="number" value="0"></div><div><label>آخر أوردر من كام يوم</label><input id="sg_days" type="number" value="0"></div></div><label>القناة</label><select id="sg_ch"><option value="">كل القنوات</option><option value="messenger">ماسنجر</option><option value="instagram">إنستجرام</option><option value="whatsapp">واتساب</option></select><label class="chk"><input type="checkbox" id="sg_no"> عملاء لسه ما طلبوش</label>`, {
    onSave: async (m) => {
      await post('/segments', { name: $('#sg_n', m.el).value, rules: { min_orders: Number($('#sg_min', m.el).value), last_order_days: Number($('#sg_days', m.el).value), channel: $('#sg_ch', m.el).value, no_orders: $('#sg_no', m.el).checked } });
      toast('اتعملت الشريحة'); await load();
    },
  });
  btn.onclick = async () => {
    const n = reach().total;
    if (!confirmBox(`الرسالة هتتبعت لـ ${n} عميل ومينفعش ترجع. تأكيد؟`)) return;
    btn.disabled = true;
    try {
      if (kind.value === 'template') {
        const t = selectedTpl();
        if (!t) return;
        const params = $$('[data-bp]', paramsBox).map((i) => i.value.trim());
        const header_params = $$('[data-hp]', paramsBox).map((i) => i.value.trim());
        const r = await post('/campaigns', { kind: 'template', template: { name: t.name, language: t.language, params, header_params }, segment_id: segSel.value || null });
        toast(`القالب في الطريق لـ ${r.total} عميل`);
      } else {
        const r = await post('/campaigns', { text: text.value, only_no_orders: onlyNew.checked, segment_id: segSel.value || null });
        text.value = ''; toast(`الرسالة في الطريق لـ ${r.total} عميل`);
      }
    } catch (e) { toast(e.message, true); } finally { await load(); }
  };
  cleanup = () => { alive = false; clearTimeout(timer); };
  await load();
};

/* --- تجربة البوت --- */
pages.sim = async (el) => {
  const key = 'im_sim_session'; let session = localStorage.getItem(key) || 'default'; let img = null;
  const hint = 'اكتب كأنك عميل. الرد بيمشي على إعداداتك ومنتجاتك الحقيقية، والأوردر اللي تعمله هنا بيتسجّل فعلًا.';
  const blank = 'ابعت رسالة، مثلًا: «عندكم إيه؟»';
  el.innerHTML = head('تجربة البوت', { sub: hint, actions: '<button class="ghost" id="newchat">محادثة جديدة</button><button class="ghost" id="seeprompt">شوف البرومبت الكامل</button>' })
  + `<div class="thread boxed"><div class="msgs placeholder" id="msgs">${blank}</div><div class="composer"><input type="file" id="file" accept="image/*" hidden><button class="ghost" id="att">إرفاق صورة</button><textarea id="txt" placeholder="اكتب كأنك عميل..." aria-label="رسالتك"></textarea><button id="send">إرسال</button></div></div>`;
  let convId = null;
  const refresh = async () => {
    if (!convId) { const list = await get('/conversations'); convId = list.find((c) => c.channel === 'simulator' && c.external_id === session)?.id || null; }
    if (!convId) return;
    const d = await get(`/conversations/${convId}`); const ms = $('#msgs', el);
    if (!d.messages.length) return;
    ms.classList.remove('placeholder'); ms.innerHTML = threadHtml(d.messages, { trace: ME?.platform_admin }); ms.scrollTop = ms.scrollHeight;
  };
  const send = async () => {
    const text = $('#txt', el).value.trim(); if (!text && !img) return;
    $('#txt', el).value = '';
    const r = await post('/sim/message', { session, text, image: img }); convId = r.conversation_id; img = null; $('#att', el).textContent = 'إرفاق صورة';
    await refresh(); const t0 = Date.now();
    const poll = setInterval(async () => { await refresh().catch(() => {}); if (Date.now() - t0 > 40000) clearInterval(poll); }, 1200);
    pages.sim.poll = poll;
  };
  $('#send', el).onclick = send; $('#txt', el).onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  $('#att', el).onclick = () => $('#file', el).click();
  $('#file', el).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; const r = await api('POST', `/sim/upload?name=${encodeURIComponent(f.name)}`, undefined, f); img = r.file; $('#att', el).textContent = 'صورة مرفقة'; };
  $('#newchat', el).onclick = async () => { await post('/sim/reset', { session }); session = 's' + Date.now().toString(36); localStorage.setItem(key, session); convId = null; const ms = $('#msgs', el); ms.classList.add('placeholder'); ms.textContent = blank; };
  $('#seeprompt', el).onclick = async () => { const p = await get('/prompt-preview'); modal(`البرومبت الكامل (وضع: ${p.mode} · المشغّل: ${p.provider})`, `<pre class="prompt">${esc(p.prompt)}</pre>`, { wide: true }); };
  await refresh();
  window.onMsgEvent = (ev) => { if (ev.data.conversation_id === convId) refresh(); };
  cleanup = () => { window.onMsgEvent = null; clearInterval(pages.sim.poll); };
};

/* --- المنتجات --- */
pages.products = async (el) => {
  let cats = await get('/categories-with-counts'); const state = { category: '', q: '', active: '', offset: 0 }; const LIMIT = 50; let sel = new Set();
  el.innerHTML = head('المنتجات', { sub: 'البوت بيعرض على العملاء المنتجات الفعّالة بس، بالسعر والمخزون اللي هنا.', actions: '<a href="#/import" class="btn ghost">استيراد من شيت أو إكسل</a><button id="add">إضافة منتج</button>' })
  + `<div class="toolbar"><select id="fc" aria-label="القسم"><option value="">كل الأقسام</option>${cats.map((c) => `<option value="${c.id}">${esc(c.name)} (${c.product_count})</option>`).join('')}</select><select id="fa" aria-label="الحالة"><option value="">فعّال ومتوقف</option><option value="1">فعّال</option><option value="0">متوقف</option></select><input id="fq" type="search" placeholder="بحث باسم المنتج أو الكود" aria-label="بحث في المنتجات"><span id="bulk" class="row"></span></div><div id="list"></div>`;
  const stockCell = (v) => { if (v === null) return '<span class="muted">غير محدود</span>'; return v > 0 ? v : '<span class="tag bad">خلص</span>'; };
  const load = async () => {
    const r = await get(`/products?category=${state.category}&active=${state.active}&q=${encodeURIComponent(state.q)}&limit=${LIMIT}&offset=${state.offset}`);
    $('#list', el).innerHTML = `<div class="tablebox"><div class="tablewrap"><table class="stack catalog"><thead><tr><th><input type="checkbox" id="all" aria-label="تحديد الكل"></th><th>المنتج</th><th>القسم</th><th class="end">السعر</th><th class="end">المخزون</th><th>الخصائص</th><th></th></tr></thead><tbody>${r.items.map((p) => `<tr class="${p.active ? '' : 'off'}"><td><input type="checkbox" data-sel="${p.id}" aria-label="تحديد ${esc(p.name)}" ${sel.has(p.id) ? 'checked' : ''}></td>
      <td><div class="media">${p.images[0] ? `<img class="thumb" src="${esc(p.images[0])}" alt="" loading="lazy" onerror="this.remove()">` : `<span class="thumb" aria-hidden="true">${esc([...String(p.name || ' ')][0])}</span>`}<div><b>${esc(p.name)}</b>${p.active ? '' : ' <span class="tag">متوقف</span>'}<div class="sub"><bdi>${esc(p.sku || '')}</bdi></div></div></div></td><td class="drop">${esc(p.category_name || '—')}</td><td class="end" data-label="السعر"><b>${fmt(p.price)}</b></td><td class="end" data-label="المخزون">${stockCell(p.stock)}</td>
      <td class="drop">${Object.entries(p.attributes).slice(0, 4).map(([k, v]) => `<div class="sub">${esc(k)}: ${esc(String(v).slice(0, 32))}</div>`).join('')}</td><td class="end push"><button class="ghost small" data-edit="${p.id}">تعديل</button></td></tr>`).join('') || `<tr><td colspan="7" class="full">${empty(state.category || state.active || state.q ? 'مفيش منتجات بالشكل ده.' : 'لسه مفيش منتجات. استورد من شيت أو ضيف يدويًا.')}</td></tr>`}</tbody></table></div>
      <div class="tfoot"><span>إجمالي المنتجات: ${r.total}</span><div class="row"><button class="ghost small" id="prev" ${state.offset ? '' : 'disabled'}>السابق</button><button class="ghost small" id="next" ${state.offset + LIMIT < r.total ? '' : 'disabled'}>التالي</button></div></div></div>`;
    $$('[data-edit]', el).forEach((b) => { b.onclick = async () => productModal(await get(`/products/${b.dataset.edit}`)); });
    $$('[data-sel]', el).forEach((c) => { c.onchange = () => { c.checked ? sel.add(Number(c.dataset.sel)) : sel.delete(Number(c.dataset.sel)); bulk(); }; });
    $('#all', el).onchange = (e) => { $$('[data-sel]', el).forEach((c) => { c.checked = e.target.checked; c.onchange(); }); };
    $('#prev', el).onclick = () => { state.offset = Math.max(0, state.offset - LIMIT); load(); }; $('#next', el).onclick = () => { state.offset += LIMIT; load(); };
    bulk();
  };
  const bulk = () => {
    $('#bulk', el).innerHTML = sel.size ? `<span class="sub">المحدد: ${sel.size}</span><button class="ghost small" data-b="activate">تفعيل</button><button class="ghost small" data-b="deactivate">إيقاف</button><button class="ghost small" data-b="set_category">نقل لقسم</button><button class="danger small" data-b="delete">حذف</button>` : '';
    $$('[data-b]', el).forEach((b) => { b.onclick = async () => {
      let category_id; if (b.dataset.b === 'set_category') { const n = prompt('اسم القسم (من الأقسام الموجودة):'); category_id = cats.find((c) => c.name === n)?.id; if (!category_id) return toast('القسم مش موجود', true); }
      if (b.dataset.b === 'delete' && !confirmBox('متأكد من حذف المنتجات المحددة؟')) return;
      await post('/products/bulk', { ids: [...sel], action: b.dataset.b, category_id }); sel = new Set(); load();
    }; });
  };
  const productModal = (p = {}) => {
    const attrs = Object.entries(p.attributes || {});
    const row = (k = '', v = '') => `<div class="row attr"><input placeholder="الخاصية (مقاس، لون...)" aria-label="اسم الخاصية" value="${esc(k)}" style="flex:1"><input placeholder="القيم (افصل بفاصلة لو أكتر من اختيار)" aria-label="قيم الخاصية" value="${esc(v)}" style="flex:2"><button type="button" class="quiet icon" data-x aria-label="شيل الخاصية">${icon('close')}</button></div>`;
    const m = modal(p.id ? 'تعديل منتج' : 'منتج جديد', `<div class="fields"><div><label>الاسم</label><input id="p_name" value="${esc(p.name)}"></div><div><label>الكود (SKU)</label><input id="p_sku" value="${esc(p.sku)}"></div>
      <div><label>القسم</label><select id="p_cat"><option value="">— بدون —</option>${cats.map((c) => `<option value="${c.id}" ${c.id === p.category_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div><div><label>السعر</label><input type="number" id="p_price" value="${esc(p.price ?? '')}"></div>
      <div><label>السعر قبل الخصم (اختياري)</label><input type="number" id="p_cmp" value="${esc(p.compare_price ?? '')}"></div><div><label>المخزون (فاضي = غير محدود)</label><input type="number" id="p_stock" value="${p.stock ?? ''}"></div></div>
      <label>الوصف</label><textarea id="p_desc">${esc(p.description)}</textarea><label>تعليمات للبوت خاصة بالمنتج ده</label><textarea id="p_notes" placeholder="مثلًا: ما تعرضش خصم على المنتج ده / المقاس بيصغر نمرة">${esc(p.notes)}</textarea>
      <label>صور المنتج</label><div class="row"><input type="file" id="p_file" accept="image/*" multiple hidden><button type="button" class="ghost small" id="p_up">رفع صور (تقدر تختار كذا صورة)</button><select id="p_upopt" aria-label="لون الصور اللي هترفعها" style="max-width:230px" hidden></select><span class="muted" id="p_upstate" aria-live="polite"></span></div>
      <div id="p_gallery" class="gallery"></div><div class="hint" id="p_imghint"></div>
      <details style="margin-top:8px"><summary class="sub">روابط الصور (لو عندك روابط جاهزة، واحد في كل سطر)</summary><textarea id="p_imgs" style="min-height:70px" dir="ltr">${esc((p.images || []).join('\n'))}</textarea></details>
      <label>الخصائص (مقاس، لون، خامة...)</label><div id="attrs">${attrs.map(([k, v]) => row(k, v)).join('')}</div><button type="button" class="ghost small" id="addattr">إضافة خاصية</button>
      <label class="chk"><input type="checkbox" id="p_act" ${p.active === 0 ? '' : 'checked'}> فعّال (ظاهر للبوت)</label>${p.id ? '<div class="danger-zone"><button type="button" class="danger small" id="p_del">حذف المنتج</button></div>' : ''}`, {
      onSave: async (mm) => {
        const attributes = {}; $$('.attr', mm.el).forEach((r) => { const [k, v] = $$('input', r); if (k.value.trim() && v.value.trim()) attributes[k.value.trim()] = v.value.trim(); });
        const images = imageList();
        const image_options = Object.fromEntries(images.filter((u) => tags[u]).map((u) => [u, tags[u]]));
        const body = { name: $('#p_name', mm.el).value, sku: $('#p_sku', mm.el).value, category_id: $('#p_cat', mm.el).value || null, price: $('#p_price', mm.el).value, compare_price: $('#p_cmp', mm.el).value, stock: $('#p_stock', mm.el).value, description: $('#p_desc', mm.el).value, notes: $('#p_notes', mm.el).value, images, image_options, attributes, active: $('#p_act', mm.el).checked ? 1 : 0 };
        p.id ? await put(`/products/${p.id}`, body) : await post('/products', body); toast('اتحفظ'); load();
      } });
    /* الصور: خانة الروابط هي الأصل، والمعرض بيتبني منها. tags = { رابط الصورة: اللون } */
    const tags = { ...(p.image_options || {}) };
    const imageList = () => [...new Set($('#p_imgs', m.el).value.split('\n').map((s) => s.trim()).filter(Boolean))];
    // اختيارات خاصية اللون، ولو مفيش: أي خاصية ليها أكتر من اختيار
    const choices = () => {
      const list = $$('.attr', m.el).map((r) => { const [k, v] = $$('input', r); return { name: k.value.trim(), values: v.value.split(/[,،/|؛;\n]+/).map((s) => s.trim()).filter(Boolean) }; });
      const colors = list.filter((a) => /لون|[اأ]لوان|colou?r/i.test(a.name));
      return [...new Set((colors.length ? colors : list.filter((a) => a.values.length > 1)).flatMap((a) => a.values))];
    };
    const options = (values, current, empty) => `<option value="">${empty}</option>${[...new Set([...values, current].filter(Boolean))].map((v) => `<option value="${esc(v)}" ${v === current ? 'selected' : ''}>${esc(v)}</option>`).join('')}`;
    const drawImages = () => {
      const values = choices(); const urls = imageList(); const up = $('#p_upopt', m.el); const picked = values.includes(up.value) ? up.value : '';
      up.innerHTML = options(values, picked, 'الصور الجديدة: من غير لون'); up.hidden = !values.length;
      $('#p_gallery', m.el).innerHTML = urls.map((u, i) => `<figure><img src="${esc(u)}" alt="صورة ${i + 1}" loading="lazy">
        ${values.length || tags[u] ? `<select data-tag="${i}" aria-label="لون صورة ${i + 1}">${options(values, tags[u], 'من غير لون')}</select>` : ''}<button type="button" class="ghost small" data-rm="${i}">شيل</button></figure>`).join('');
      $('#p_imghint', m.el).textContent = values.length ? 'اختار تحت كل صورة هي بتاعة أنهي لون، عشان البوت يبعت للعميل صورة اللون اللي طلبه.' : 'عشان تربط الصور بالألوان: ضيف تحت خاصية اسمها «اللون» واكتب الألوان مفصولة بفاصلة (أسود، أبيض).';
    };
    m.el.addEventListener('click', (e) => {
      if (e.target.closest('[data-x]')) { e.target.closest('.attr').remove(); drawImages(); }
      const rm = e.target.closest('[data-rm]');
      if (rm) { const urls = imageList(); const [gone] = urls.splice(Number(rm.dataset.rm), 1); delete tags[gone]; $('#p_imgs', m.el).value = urls.join('\n'); drawImages(); }
    });
    $('#p_gallery', m.el).onchange = (e) => { if (e.target.dataset.tag !== undefined) tags[imageList()[Number(e.target.dataset.tag)]] = e.target.value; };
    $('#attrs', m.el).oninput = drawImages;
    $('#p_imgs', m.el).onchange = drawImages;
    $('#addattr', m.el).onclick = () => $('#attrs', m.el).insertAdjacentHTML('beforeend', row());
    $('#p_up', m.el).onclick = () => $('#p_file', m.el).click();
    $('#p_file', m.el).onchange = async (e) => {
      const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
      const tag = $('#p_upopt', m.el).value; const state = $('#p_upstate', m.el); const busy = [$('#p_up', m.el), $('[data-save]', m.el)];
      busy.forEach((b) => { b.disabled = true; }); let done = 0;
      for (const [i, f] of files.entries()) {
        state.textContent = `بيرفع ${i + 1} من ${files.length}...`;
        try {
          const r = await api('POST', `/upload?name=${encodeURIComponent(f.name)}`, undefined, f);
          const ta = $('#p_imgs', m.el); ta.value = [...imageList(), r.url].join('\n'); if (tag) tags[r.url] = tag; done++; drawImages();
        } catch { /* رسالة الخطأ ظهرت، ونكمل باقي الصور */ }
      }
      busy.forEach((b) => { b.disabled = false; }); state.textContent = '';
      if (done) toast(`اترفع ${done} من ${files.length}. دوس حفظ`);
    };
    drawImages();
    $('#p_del', m.el)?.addEventListener('click', async () => { if (confirmBox('حذف المنتج؟')) { await del(`/products/${p.id}`); m.close(); load(); } });
  };
  $('#add', el).onclick = () => productModal();
  $('#fc', el).onchange = (e) => { state.category = e.target.value; state.offset = 0; load(); };
  $('#fa', el).onchange = (e) => { state.active = e.target.value; state.offset = 0; load(); };
  $('#fq', el).oninput = (e) => { state.q = e.target.value; state.offset = 0; clearTimeout(pages.products.t); pages.products.t = setTimeout(load, 300); };
  await load();
};

/* --- الأقسام --- */
pages.categories = async (el) => {
  const load = async () => {
    const cats = await get('/categories-with-counts');
    el.innerHTML = head('الأقسام', { sub: 'الأقسام بتتعمل لوحدها من الشيت. هنا بتحدد تعليمات البوت لكل قسم، وإيه اللي يسأل عنه العميل قبل الأوردر (مثلًا مقاس الأحذية).', actions: '<button id="add">إضافة قسم</button>' })
    + `<div class="tablebox">${cats.length ? `<div class="tablewrap"><table class="stack"><thead><tr><th>القسم</th><th>البوت يسأل عن</th><th class="end">المنتجات</th><th></th></tr></thead><tbody>${cats.map((c) => `<tr><td class="full"><b>${esc(c.name)}</b>${c.active ? '' : ' <span class="tag bad">متوقف</span>'}${c.instructions ? `<div class="sub">${esc(c.instructions)}</div>` : ''}</td><td>${c.required_fields.length ? esc(c.required_fields.join('، ')) : '<span class="muted">—</span>'}</td><td class="end" data-label="المنتجات">${c.product_count}</td><td class="end push"><button class="ghost small" data-edit="${c.id}">تعديل</button></td></tr>`).join('')}</tbody></table></div>` : empty('مفيش أقسام لسه.')}</div>`;
    const edit = (c = {}) => modal(c.id ? 'تعديل قسم' : 'قسم جديد', `<label>الاسم</label><input id="c_n" value="${esc(c.name)}"><label>وصف</label><input id="c_d" value="${esc(c.description)}">
      <label>تعليمات للبوت في القسم ده</label><textarea id="c_i" placeholder="مثلًا: اسأل دايمًا عن المقاس الأوروبي، وانصح بمقاس أكبر لو العميل عنده قدم عريضة">${esc(c.instructions)}</textarea>
      <label>حقول لازم يسأل عنها قبل الإضافة للسلة</label><input id="c_f" value="${esc((c.required_fields || []).join('، '))}"><div class="hint">لازم تطابق أسماء أعمدة الشيت (مثلًا: المقاس، اللون). افصل بفاصلة.</div>
      <label>سياسة القسم (إرجاع/ضمان...)</label><textarea id="c_p">${esc(c.policy)}</textarea><label class="chk"><input type="checkbox" id="c_a" ${c.active === 0 ? '' : 'checked'}> فعّال</label>${c.id ? '<div class="danger-zone"><button class="danger small" id="c_del" type="button">حذف القسم</button></div>' : ''}`, {
      onSave: async (m) => { const b = { name: $('#c_n', m.el).value, description: $('#c_d', m.el).value, instructions: $('#c_i', m.el).value, required_fields: $('#c_f', m.el).value.split(/[,،]/).map((s) => s.trim()).filter(Boolean), policy: $('#c_p', m.el).value, active: $('#c_a', m.el).checked }; c.id ? await put(`/categories/${c.id}`, b) : await post('/categories', b); toast('اتحفظ'); load(); } });
    $('#add', el).onclick = () => edit();
    $$('[data-edit]', el).forEach((b) => { b.onclick = () => { const m = edit(cats.find((c) => c.id == b.dataset.edit)); $('#c_del', m.el)?.addEventListener('click', async () => { if (confirmBox('حذف القسم؟ المنتجات هتفضل بدون قسم.')) { await del(`/categories/${b.dataset.edit}`); m.close(); load(); } }); }; });
  };
  await load();
};

/* --- الاستيراد --- */
pages.import = async (el) => {
  const MAPF = [['name', 'اسم المنتج'], ['price', 'السعر'], ['category', 'القسم'], ['stock', 'الكمية'], ['description', 'الوصف'], ['images', 'الصور (روابط)'], ['sku', 'الكود'], ['compare_price', 'السعر قبل الخصم'], ['notes', 'ملاحظات للبوت'], ['active', 'فعّال؟']];
  const load = async () => {
    const sources = await get('/sources');
    el.innerHTML = head('استيراد من شيت', { sub: 'الصق رابط Google Sheet (مشارك «أي شخص معاه الرابط») أو ارفع ملف Excel أو CSV. أي عمود غير الاسم والسعر والقسم بيتحول لخاصية للمنتج، وممكن التحديث يبقى تلقائي.', actions: '<button id="add">مصدر جديد</button>' })
    + (sources.map((s) => `<div class="card"><div class="cardhead"><div class="row"><h2>${esc(s.name)}</h2><span class="tag">${{ google_sheet: 'Google Sheet', url: 'رابط', file: 'ملف' }[s.type]}</span><span class="sub">عدد المنتجات: ${s.product_count}</span></div><div class="actions"><button class="ghost small" data-sync="${s.id}">تحديث دلوقتي</button><button class="ghost small" data-map="${s.id}">ربط الأعمدة</button><button class="ghost small" data-cfg="${s.id}">إعدادات</button></div></div>
      ${s.url ? `<div class="sub ltr">${esc(s.url)}</div>` : ''}<div class="sub">${s.last_sync ? `آخر تحديث ${when(s.last_sync)} · ${esc(s.last_status)}` : 'لسه ما اتحدّثش'}${s.sync_minutes ? ` · تحديث تلقائي كل ${s.sync_minutes} دقيقة` : ''}</div></div>`).join('') || `<div class="tablebox">${empty('لسه مفيش مصادر. دوس «مصدر جديد».')}</div>`);
    $('#add', el).onclick = () => srcModal();
    $$('[data-sync]', el).forEach((b) => { b.onclick = async () => { b.disabled = true; b.textContent = 'بيحدّث...'; try { const r = await post(`/sources/${b.dataset.sync}/sync`); toast(`تم: ${r.created} جديد، ${r.updated} تحديث، ${r.deactivated} متوقف${r.errors.length ? `، ${r.errors.length} تحذير` : ''}`); if (r.categories_created.length) toast(`أقسام جديدة: ${r.categories_created.join('، ')}. راجع تعليماتها من صفحة الأقسام`); if (r.errors.length) modal('تحذيرات الاستيراد', `<ul>${r.errors.slice(0, 50).map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`); } catch {} load(); }; });
    $$('[data-cfg]', el).forEach((b) => { b.onclick = () => srcModal(sources.find((s) => s.id == b.dataset.cfg)); });
    $$('[data-map]', el).forEach((b) => { b.onclick = () => mapModal(sources.find((s) => s.id == b.dataset.map)); });
  };
  const srcModal = (s = {}) => {
    const m = modal(s.id ? 'إعدادات المصدر' : 'مصدر جديد', `<label>اسم المصدر</label><input id="s_n" value="${esc(s.name || '')}" placeholder="مثلًا: منتجات الملابس">
      <label>النوع</label><select id="s_t" ${s.id ? 'disabled' : ''}><option value="google_sheet" ${s.type === 'google_sheet' ? 'selected' : ''}>رابط Google Sheet</option><option value="file" ${s.type === 'file' ? 'selected' : ''}>ملف Excel / CSV</option><option value="url" ${s.type === 'url' ? 'selected' : ''}>رابط مباشر لـ CSV/XLSX</option></select>
      <div id="s_url_w"><label>الرابط</label><input id="s_u" dir="ltr" value="${esc(s.url || '')}" placeholder="https://docs.google.com/spreadsheets/d/..."></div>
      <div id="s_file_w"><label>الملف</label><input type="file" id="s_f" accept=".xlsx,.csv"></div>
      <label>القسم الافتراضي (لو الشيت مفيهوش عمود قسم)</label><input id="s_c" value="${esc(s.default_category || '')}" placeholder="مثلًا: أحذية">
      <label>تحديث تلقائي كل (دقيقة، 0 = يدوي)</label><input type="number" id="s_m" value="${s.sync_minutes ?? 0}">
      <label class="chk"><input type="checkbox" id="s_d" ${s.deactivate_missing === 0 ? '' : 'checked'}> المنتج اللي يتشال من الشيت يتوقف عند البوت</label>${s.id ? '<div class="danger-zone"><button class="danger small" id="s_del" type="button">حذف المصدر</button></div>' : ''}`, {
      saveText: s.id ? 'حفظ' : 'حفظ واستيراد', onSave: async (mm) => {
        const type = $('#s_t', mm.el).value; const body = { name: $('#s_n', mm.el).value, type, url: $('#s_u', mm.el).value.trim(), default_category: $('#s_c', mm.el).value, sync_minutes: Number($('#s_m', mm.el).value) || 0, deactivate_missing: $('#s_d', mm.el).checked };
        if (!body.name) { toast('اكتب اسم', true); return false; }
        const file = $('#s_f', mm.el).files[0];
        const src = s.id ? await put(`/sources/${s.id}`, body) : await post('/sources', body);
        if (type === 'file' && file) await api('POST', `/sources/${src.id}/file?name=${encodeURIComponent(file.name)}`, undefined, file);
        if (!s.id) { try { const r = await post(`/sources/${src.id}/sync`); toast(`اتستورد ${r.created} منتج`); if (r.categories_created.length) toast(`أقسام جديدة: ${r.categories_created.join('، ')}`); } catch { /* الخطأ ظهر */ } }
        load();
      } });
    const sync = () => { const t = $('#s_t', m.el).value; $('#s_url_w', m.el).style.display = t === 'file' ? 'none' : ''; $('#s_file_w', m.el).style.display = t === 'file' ? '' : 'none'; };
    $('#s_t', m.el).onchange = sync; sync();
    $('#s_del', m.el)?.addEventListener('click', async () => { const withP = confirmBox('تحذف المنتجات المستوردة من المصدر ده كمان؟ (OK = احذفها، Cancel = سيبها)'); if (confirmBox('تأكيد حذف المصدر؟')) { await del(`/sources/${s.id}?delete_products=${withP ? 1 : 0}`); m.close(); load(); } });
  };
  const mapModal = async (s) => {
    let prev; try { prev = await get(`/sources/${s.id}/preview`); } catch { return; }
    const cur = Object.keys(s.mapping).length ? s.mapping : prev.suggested_mapping;
    const opts = (sel) => `<option value="">— مفيش —</option>${prev.headers.map((h) => `<option ${h === sel ? 'selected' : ''}>${esc(h)}</option>`).join('')}`;
    modal('ربط أعمدة الشيت', `<div class="hint">حددنا الأعمدة تلقائيًا. عدّل لو في غلط. الأعمدة غير المربوطة بتتحول لخصائص.</div><div class="fields">${MAPF.map(([k, l]) => `<div><label>${l}</label><select data-m="${k}">${opts(cur[k])}</select></div>`).join('')}</div>
      <label>الأعمدة اللي تتحول لخصائص (مقاس، لون...)</label><div>${prev.headers.map((h) => `<label class="chk" style="display:inline-flex;margin-inline-end:12px"><input type="checkbox" data-a="${esc(h)}" ${(cur.attributes || []).includes(h) ? 'checked' : ''}> ${esc(h)}</label>`).join('')}</div>
      <h3 style="margin:20px 0 8px">أول صفوف من الشيت (عدد الصفوف: ${prev.total_rows})</h3><div class="tablewrap"><table><thead><tr>${prev.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${prev.sample.map((r) => `<tr>${prev.headers.map((h) => `<td>${esc(r[h])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`, {
      wide: true, saveText: 'حفظ وتحديث', onSave: async (mm) => {
        const mapping = {}; $$('[data-m]', mm.el).forEach((x) => { if (x.value) mapping[x.dataset.m] = x.value; });
        if (!mapping.name) { toast('لازم تحدد عمود اسم المنتج', true); return false; }
        mapping.attributes = $$('[data-a]', mm.el).filter((x) => x.checked).map((x) => x.dataset.a);
        await put(`/sources/${s.id}`, { mapping }); const r = await post(`/sources/${s.id}/sync`); toast(`تم: ${r.created} جديد، ${r.updated} تحديث`); load();
      } });
  };
  await load();
};

/* --- الشحن --- */
pages.shipping = async (el) => {
  const load = async () => {
    const [rates, s] = await Promise.all([get('/shipping'), get('/settings')]);
    el.innerHTML = head('الشحن', { sub: 'البوت بيحسب إجمالي الأوردر من الأسعار دي. أي تعديل في الجدول بيتحفظ لوحده.', actions: '<button id="add">إضافة محافظة</button>' })
    + `<div class="tablebox">${rates.length ? `<div class="tablewrap"><table class="stack edit"><thead><tr><th>المحافظة</th><th>السعر</th><th>مدة التوصيل</th><th>أسماء بديلة</th><th>فعّال</th><th></th></tr></thead><tbody>${rates.map((r) => `<tr data-id="${r.id}"><td data-label="المحافظة"><input data-f="governorate" aria-label="المحافظة" value="${esc(r.governorate)}"></td><td data-label="السعر"><input data-f="price" aria-label="سعر الشحن" type="number" value="${r.price}" style="max-width:110px"></td><td data-label="مدة التوصيل"><input data-f="eta" aria-label="مدة التوصيل" value="${esc(r.eta)}"></td><td data-label="أسماء بديلة"><input data-f="aliases" aria-label="أسماء بديلة" value="${esc(r.aliases)}" dir="ltr"></td><td class="shrink" data-label="فعّال"><input data-f="active" aria-label="فعّال" type="checkbox" ${r.active ? 'checked' : ''}></td><td class="end shrink push"><button class="danger small" data-del="${r.id}">حذف</button></td></tr>`).join('')}</tbody></table></div>` : empty('لسه مفيش محافظات. ضيف واحدة، أو الصق القايمة كلها تحت.')}</div>
    <div class="grid g2 section"><div class="card"><h2>أسعار عامة</h2><label for="def">سعر الشحن الافتراضي</label><input type="number" id="def" value="${s.shipping.default_price}"><label for="free">شحن مجاني لو المبلغ فوق (0 = معطل)</label><input type="number" id="free" value="${s.shipping.free_over}"><div class="modal__foot"><button id="savegen" class="ghost">حفظ</button></div></div>
    <div class="card"><h2>لصق سريع</h2><label for="bulk">سطر لكل محافظة: الاسم,السعر,مدة التوصيل</label><textarea id="bulk" placeholder="القاهرة,45,1-2 يوم&#10;أسيوط,75,3-4 أيام" style="min-height:112px"></textarea><div class="modal__foot"><button id="dobulk" class="ghost">تطبيق</button></div></div></div>`;
    $$('tr[data-id] [data-f]', el).forEach((i) => { i.onchange = async () => { const tr = i.closest('tr'); const b = {}; $$('[data-f]', tr).forEach((x) => { b[x.dataset.f] = x.type === 'checkbox' ? x.checked : x.value; }); await put(`/shipping/${tr.dataset.id}`, b); toast('اتحفظ'); }; });
    $$('[data-del]', el).forEach((b) => { b.onclick = async () => { if (confirmBox('حذف؟')) { await del(`/shipping/${b.dataset.del}`); load(); } }; });
    $('#savegen', el).onclick = async () => { await put('/settings', { shipping: { default_price: Number($('#def', el).value), free_over: Number($('#free', el).value) } }); toast('اتحفظ'); };
    $('#dobulk', el).onclick = async () => { const r = await post('/shipping/bulk', { text: $('#bulk', el).value }); toast(`اتحدّث ${r.updated} محافظة`); load(); };
    $('#add', el).onclick = async () => { const n = prompt('اسم المحافظة/المنطقة:'); if (!n) return; const p = prompt('سعر الشحن:', s.shipping.default_price); await post('/shipping', { governorate: n, price: Number(p) || 0 }); load(); };
  };
  await load();
};

/* --- الخصومات والأوضاع --- */
pages.discounts = async (el) => {
  const load = async () => {
    const [rules, modes, s] = await Promise.all([get('/discounts'), get('/modes'), get('/settings')]);
    const TR = { retention: 'لما العميل يتردد/هيمشي', min_order: 'تلقائي فوق حد معين', coupon: 'كوبون', manual: 'يدوي فقط' };
    const flags = (m) => [m.take_orders ? 'ياخد أوردرات' : 'من غير أوردرات', m.allow_retention_discount ? 'يعرض خصم للمتردد' : '', m.allow_upsell ? 'يقترح منتجات مكمّلة' : '', m.send_images ? 'يبعت صور' : ''].filter(Boolean).join(' · ');
    el.innerHTML = head('الخصومات والأوضاع', { sub: 'البوت ما بيطلّعش خصم من دماغه: بيستخدم القواعد دي بس، وبأقصى حد من الإعدادات العامة.', actions: '<button id="addrule">قاعدة خصم جديدة</button>' })
    + `<div class="tablebox">${rules.length ? `<div class="tablewrap"><table class="stack"><thead><tr><th>الاسم</th><th class="end">الخصم</th><th>متى</th><th>شروط</th><th>الحالة</th><th></th></tr></thead><tbody>${rules.map((r) => `<tr><td class="full"><b>${esc(r.name)}</b>${r.coupon_code ? `<div class="sub">كوبون <bdi>${esc(r.coupon_code)}</bdi></div>` : ''}</td><td class="end"><b>${r.type === 'percent' ? r.value + '%' : fmt(r.value) + ' جنيه'}</b>${r.max_discount ? `<div class="sub">حد أقصى ${fmt(r.max_discount)}</div>` : ''}</td><td>${TR[r.trigger]}</td><td>${r.min_order ? `فوق ${fmt(r.min_order)}` : ''}<div class="sub">${esc(r.instructions)}</div></td><td>${r.active ? '<span class="tag ok">فعّالة</span>' : '<span class="tag">متوقفة</span>'}</td><td class="end push"><button class="ghost small" data-redit="${r.id}">تعديل</button></td></tr>`).join('')}</tbody></table></div>` : empty('مفيش قواعد خصم. من غيرها البوت ما بيعرضش أي خصم.')}</div>
    <section class="section"><div class="cardhead"><div><h2>أوضاع البوت</h2><div class="sub">الوضع بيحدد طريقة شغل البوت، وتقدر تبدّله في أي وقت.</div></div><button id="addmode" class="ghost small">وضع جديد</button></div>
    <div class="grid g2 modes">${modes.map((m) => `<div class="card${m.id === s.active_mode_id ? ' current' : ''}"><div class="cardhead"><h3>${esc(m.name)}</h3>${m.id === s.active_mode_id ? '<span class="tag data">الوضع الحالي</span>' : `<button class="ghost small" data-use="${m.id}">تفعيل</button>`}</div><div>${esc(m.description)}</div>
      <div class="sub">${flags(m)}</div><div class="row modes__foot"><button class="ghost small" data-medit="${m.id}">تعديل</button></div></div>`).join('')}</div></section>`;
    $$('[data-use]', el).forEach((b) => { b.onclick = async () => { await put('/settings', { active_mode_id: Number(b.dataset.use) }); toast('اتفعّل الوضع'); load(); }; });
    const modeModal = (m = {}) => { const mm = modal(m.id ? 'تعديل وضع' : 'وضع جديد', `<label>الاسم</label><input id="m_n" value="${esc(m.name)}"><label>وصف</label><input id="m_d" value="${esc(m.description)}"><label>تعليمات الوضع للبوت</label><textarea id="m_i">${esc(m.instructions)}</textarea>
      <label class="chk"><input type="checkbox" id="m_o" ${m.take_orders === 0 ? '' : 'checked'}> ياخد أوردرات</label><label class="chk"><input type="checkbox" id="m_r" ${m.allow_retention_discount ? 'checked' : ''}> يقدر يعرض خصم لو العميل متردد/هيمشي (من قواعد الخصم)</label><label class="chk"><input type="checkbox" id="m_u" ${m.allow_upsell ? 'checked' : ''}> يقترح منتجات مكمّلة</label><label class="chk"><input type="checkbox" id="m_s" ${m.send_images === 0 ? '' : 'checked'}> يبعت صور المنتجات</label>${m.id ? '<div class="danger-zone"><button class="danger small" id="m_del" type="button">حذف الوضع</button></div>' : ''}`, {
      onSave: async (x) => { const b = { name: $('#m_n', x.el).value, description: $('#m_d', x.el).value, instructions: $('#m_i', x.el).value, take_orders: $('#m_o', x.el).checked, allow_retention_discount: $('#m_r', x.el).checked, allow_upsell: $('#m_u', x.el).checked, send_images: $('#m_s', x.el).checked }; m.id ? await put(`/modes/${m.id}`, b) : await post('/modes', b); load(); } });
      $('#m_del', mm.el)?.addEventListener('click', async () => { if (m.id === s.active_mode_id) return toast('ما ينفعش تحذف الوضع الحالي', true); await del(`/modes/${m.id}`); mm.close(); load(); }); };
    $('#addmode', el).onclick = () => modeModal(); $$('[data-medit]', el).forEach((b) => { b.onclick = () => modeModal(modes.find((m) => m.id == b.dataset.medit)); });
    const ruleModal = (r = {}) => { const mm = modal(r.id ? 'تعديل خصم' : 'قاعدة خصم جديدة', `<label>الاسم</label><input id="r_n" value="${esc(r.name)}"><div class="fields"><div><label>النوع</label><select id="r_t"><option value="percent" ${r.type !== 'fixed' ? 'selected' : ''}>نسبة %</option><option value="fixed" ${r.type === 'fixed' ? 'selected' : ''}>مبلغ ثابت</option></select></div><div><label>القيمة</label><input type="number" id="r_v" value="${r.value ?? 10}"></div>
      <div><label>متى يتطبق</label><select id="r_g">${Object.entries(TR).map(([k, v]) => `<option value="${k}" ${r.trigger === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div><div><label>حد أدنى للطلب</label><input type="number" id="r_m" value="${r.min_order || 0}"></div><div><label>أقصى مبلغ خصم (0 = بدون)</label><input type="number" id="r_x" value="${r.max_discount || 0}"></div><div><label>كود الكوبون (لو كوبون)</label><input id="r_c" dir="ltr" value="${esc(r.coupon_code)}"></div></div>
      <label>متى البوت يعرضه (تعليمات)</label><textarea id="r_i">${esc(r.instructions)}</textarea><label class="chk"><input type="checkbox" id="r_a" ${r.active === 0 ? '' : 'checked'}> فعّال</label>${r.id ? '<div class="danger-zone"><button class="danger small" id="r_del" type="button">حذف القاعدة</button></div>' : ''}`, {
      onSave: async (x) => { const b = { name: $('#r_n', x.el).value, type: $('#r_t', x.el).value, value: Number($('#r_v', x.el).value), trigger: $('#r_g', x.el).value, min_order: Number($('#r_m', x.el).value), max_discount: Number($('#r_x', x.el).value), coupon_code: $('#r_c', x.el).value, instructions: $('#r_i', x.el).value, active: $('#r_a', x.el).checked }; r.id ? await put(`/discounts/${r.id}`, b) : await post('/discounts', b); load(); } });
      $('#r_del', mm.el)?.addEventListener('click', async () => { await del(`/discounts/${r.id}`); mm.close(); load(); }); };
    $('#addrule', el).onclick = () => ruleModal(); $$('[data-redit]', el).forEach((b) => { b.onclick = () => ruleModal(rules.find((r) => r.id == b.dataset.redit)); });
  };
  await load();
};

/* --- المعرفة والأسئلة --- */
pages.knowledge = async (el) => {
  const load = async () => {
    const [kn, un] = await Promise.all([get('/knowledge'), get('/unanswered?status=open')]);
    el.innerHTML = head(ME.role === 'owner' ? 'قاعدة المعرفة' : 'أسئلة البوت', { sub: un.length ? `أسئلة مستنية إجابة: <b>${un.length}</b>. جاوب مرة، والبوت يعرفها بعد كده.` : 'مفيش أسئلة مستنية. البوت بيستخدم المعلومات المحفوظة هنا في ردوده.', actions: '<button id="addk" class="ghost">إضافة معلومة</button>' })
    + `${un.map((u) => `<div class="card"><div class="cardhead"><h3>${esc(u.question)}</h3><span class="sub">${esc([u.display_name, CH[u.channel], when(u.created_at)].filter(Boolean).join(' · '))}</span></div><textarea data-a="${u.id}" aria-label="الإجابة" placeholder="اكتب الإجابة مرة واحدة، والبوت هيعرفها بعد كده"></textarea><div class="row" style="margin-top:8px"><button class="small" data-send="${u.id}">رد على العميل وتعلّم</button><button class="ghost small" data-learn="${u.id}">تعلّم من غير إرسال</button><button class="quiet small" data-dis="${u.id}">تجاهل</button>${u.conversation_id ? `<a href="#/chats/${u.conversation_id}">المحادثة</a>` : ''}</div></div>`).join('')}
    <section class="section"><div class="cardhead"><h2>المعلومات المحفوظة (${kn.length})</h2></div>
    <div class="tablebox">${kn.length ? `<div class="tablewrap"><table class="stack"><thead><tr><th>السؤال</th><th>الإجابة</th><th>الحالة</th><th></th></tr></thead><tbody>${kn.map((k) => `<tr><td class="full"><b>${esc(k.question)}</b></td><td class="full">${esc(k.answer)}</td><td>${k.status === 'approved' ? '<span class="tag ok">معتمدة</span>' : '<span class="tag warn">تستنى موافقتك</span>'}<div class="sub">${k.source === 'learned' ? 'متعلّمة · ' : ''}مرات الاستخدام: ${k.uses}</div></td><td class="push"><div class="actions">${k.status !== 'approved' ? `<button class="small" data-ok="${k.id}">اعتماد</button>` : ''}<button class="ghost small" data-kedit="${k.id}">تعديل</button><button class="danger small" data-kdel="${k.id}">حذف</button></div></td></tr>`).join('')}</tbody></table></div>` : empty('لسه مفيش معلومات محفوظة.')}</div></section>`;
    const act = (sel, fn) => $$(sel, el).forEach((b) => { b.onclick = () => fn(b); });
    act('[data-send]', async (b) => { const a = $(`[data-a="${b.dataset.send}"]`, el).value.trim(); if (!a) return; await post(`/unanswered/${b.dataset.send}/answer`, { answer: a, send: true }); toast('اتبعت واتحفظ'); load(); });
    act('[data-learn]', async (b) => { const a = $(`[data-a="${b.dataset.learn}"]`, el).value.trim(); if (!a) return; await post(`/unanswered/${b.dataset.learn}/answer`, { answer: a, send: false }); toast('اتحفظ'); load(); });
    act('[data-dis]', async (b) => { await post(`/unanswered/${b.dataset.dis}/dismiss`); load(); });
    act('[data-ok]', async (b) => { await put(`/knowledge/${b.dataset.ok}`, { status: 'approved' }); load(); });
    act('[data-kdel]', async (b) => { if (confirmBox('حذف؟')) { await del(`/knowledge/${b.dataset.kdel}`); load(); } });
    const kmodal = (k = {}) => modal(k.id ? 'تعديل معلومة' : 'معلومة جديدة', `<label>السؤال / الموضوع</label><input id="k_q" value="${esc(k.question)}" placeholder="مثلًا: الضمان على الأحذية"><label>الإجابة</label><textarea id="k_a">${esc(k.answer)}</textarea>`, { onSave: async (m) => { const b = { question: $('#k_q', m.el).value, answer: $('#k_a', m.el).value, status: 'approved' }; if (!b.question || !b.answer) { toast('املأ الاتنين', true); return false; } k.id ? await put(`/knowledge/${k.id}`, b) : await post('/knowledge', { ...b, source: 'manual' }); load(); } });
    $('#addk', el).onclick = () => kmodal(); act('[data-kedit]', (b) => kmodal(kn.find((k) => k.id == b.dataset.kedit)));
  };
  await load();
};

/* --- الإعدادات / الشخصية / القنوات --- */
pages.persona = async (el) => {
  el.innerHTML = head('الشخصية والتعليمات', { sub: 'إزاي البوت يكلم عملاءك، وإيه اللي يعرفه عن متجرك.', actions: '<button class="ghost" id="seeprompt">شوف البرومبت الكامل</button>' }) + '<div id="form"></div>';
  await settingsForm($('#form', el), ['persona', 'business']);
  $('#seeprompt', el).onclick = async () => { const p = await get('/prompt-preview'); modal(`البرومبت الكامل (وضع: ${p.mode})`, `<pre class="prompt">${esc(p.prompt)}</pre>`, { wide: true }); };
};
pages.behavior = async (el) => { el.innerHTML = head('سلوك البوت', { sub: 'سرعة الرد، التحويل لموظف، التعلّم، ومواعيد العمل.' }) + '<div id="form"></div>'; await settingsForm($('#form', el), ['ai', 'bot', 'hours']); };
pages.settings = async (el) => {
  el.innerHTML = head('إعدادات عامة', { sub: 'الأوردرات والشحن والإشعارات.' }) + '<div id="form"></div>';
  await settingsForm($('#form', el), ['orders', 'shipping', 'notifications']);
};
pages.account = async (el) => {
  el.innerHTML = head('حسابي', { sub: `<bdi>${esc(ME.user.email)}</bdi> · ${ME.role === 'owner' ? 'مالك' : 'موظف'}` })
  + `<div class="card" style="max-width:520px"><h2>تغيير كلمة السر</h2><label for="pw0">الحالية</label><input type="password" id="pw0" autocomplete="current-password"><label for="pw1">الجديدة (8 حروف على الأقل)</label><input type="password" id="pw1" autocomplete="new-password"><div class="modal__foot"><button id="chpw">تغيير</button></div></div>`;
  $('#chpw', el).onclick = async () => { await post('/auth/change-password', { current: $('#pw0', el).value, password: $('#pw1', el).value }); toast('اتغيّرت'); $('#pw0', el).value = ''; $('#pw1', el).value = ''; };
};
/* --- ربط القنوات --- */
function loadFB(appId, version) {
  return new Promise((resolve, reject) => {
    if (window.FB) return resolve();
    window.fbAsyncInit = () => { window.FB.init({ appId, cookie: true, xfbml: false, version }); resolve(); };
    const sc = document.createElement('script'); sc.src = 'https://connect.facebook.net/en_US/sdk.js'; sc.async = true;
    sc.onerror = () => reject(new Error('تعذّر تحميل ميتا، اتأكد من الاتصال أو من مانع الإعلانات.'));
    document.head.append(sc);
  });
}
const CH_NAMES = { messenger: 'ماسنجر', instagram: 'إنستجرام', whatsapp: 'واتساب' };
pages.channels = async (el) => {
  const [info, ci] = await Promise.all([get('/channels/info'), get('/connect/info')]);
  const linked = Object.fromEntries(ci.links.map((l) => [l.channel, l]));
  const needsPin = Boolean(linked.whatsapp && ci.whatsapp?.needs_register);
  const expiry = linked.whatsapp ? ci.whatsapp?.token_expires_at : null;
  const expiryNote = !expiry || expiry - Date.now() > 14 * 86400000 ? '' : `<div class="hint warn">${expiry < Date.now() ? 'ربط واتساب انتهى' : `ربط واتساب بينتهي ${new Date(expiry).toLocaleDateString('ar-EG')}`}. افصل واتساب واربطه تاني.</div>`;
  const status = (c) => (c === 'whatsapp' && needsPin
    ? '<span class="tag warn">محتاج تفعيل الرقم</span> <button class="small" data-pin>فعّل الرقم</button>'
    : `<span class="tag ok">متوصل${linked[c].label ? ` · ${esc(linked[c].label)}` : ''}</span>`);
  const row = (c) => `<div class="li"><span class="channel">${chIcon(c)}<b>${CH_NAMES[c]}</b></span>${linked[c]
    ? `<span class="row">${status(c)} <button class="ghost small" data-off="${c}">فصل</button></span>`
    : (c === 'instagram' ? '<span class="sub">بيتربط مع ماسنجر لو الصفحة عليها حساب إنستجرام تجاري</span>' : `<button class="small${c === 'whatsapp' ? ' ghost' : ''}" data-on="${c}">اربط ${CH_NAMES[c]}</button>`)}</div>${c === 'whatsapp' ? expiryNote : ''}`;
  const quick = ci.available ? `<div class="card"><h2>الربط السريع</h2><p class="sub">اضغط، سجّل دخولك في نافذة ميتا، ووافق. مفيش توكنات تنسخها ولا تطبيق تعمله.</p><div class="list">${['messenger', 'instagram', 'whatsapp'].map(row).join('')}</div><div id="qres" class="hint" role="status"></div></div>` : '';
  el.innerHTML = head('القنوات', { sub: 'اربط صفحتك ورقمك عشان البوت يرد على عملائك.' }) + `${quick}
  <div class="card"><div class="cardhead"><h2>اختبار الاتصال</h2><div class="actions"><button class="ghost small" data-t="messenger">ماسنجر</button><button class="ghost small" data-t="instagram">إنستجرام</button><button class="ghost small" data-t="whatsapp">واتساب</button></div></div><div id="tres" class="hint" role="status">اختار قناة عشان تتأكد إنها شغالة.</div></div>
  <details class="card" ${ci.available ? '' : 'open'}><summary><b>${ci.available ? 'ربط يدوي (متقدم)' : 'الربط اليدوي'}</b></summary>
  <h3 style="margin-top:16px">بيانات تحطها في Meta for Developers</h3><label>Callback URL (Webhook) الخاص بمتجرك</label><input readonly dir="ltr" value="${esc(info.webhook_url)}" onclick="this.select()">${info.base_is_public ? '' : '<div class="hint warn">ده رابط محلي. ميتا محتاجة رابط https عام.</div>'}<label>Verify Token</label><input readonly dir="ltr" value="${esc(info.verify_code)}" onclick="this.select()"><div id="form" style="margin-top:14px"></div></details>`;
  await settingsForm($('#form', el), ['channels'], { flat: true });
  $$('[data-t]', el).forEach((b) => { b.onclick = async () => { const r = await post(`/channels/${b.dataset.t}/test`); $('#tres', el).innerHTML = r.ok ? `<span class="tag ok">شغالة</span> <bdi dir="ltr">${esc(JSON.stringify(r.info))}</bdi>` : `<span class="tag bad">فيه مشكلة</span> ${esc(r.error)}`; }; });
  if (!ci.available) return;
  const say = (m, bad) => { const r = $('#qres', el); r.textContent = m; r.style.color = bad ? 'var(--bad)' : ''; };
  $$('[data-off]', el).forEach((b) => { b.onclick = async () => { if (!confirmBox(`فصل ${CH_NAMES[b.dataset.off]}؟ البوت هيبطل يرد على القناة دي.`)) return; await post('/connect/disconnect', { channel: b.dataset.off }); pages.channels(el); }; });

  $('[data-on="messenger"]', el)?.addEventListener('click', async () => {
    try {
      await loadFB(ci.app_id, ci.graph_version);
      say('في انتظار موافقتك في نافذة ميتا...');
      // إعداد "توكن مستخدم": من غير response_type=code، وإلا تبديل الكود بيترفض (redirect_uri)
      const opts = ci.config_id_messenger ? { config_id: ci.config_id_messenger } : { scope: 'pages_show_list,pages_messaging,pages_manage_metadata,instagram_basic,instagram_manage_messages' };
      const done = async (r) => {
        if (!r.authResponse?.accessToken) return say('اتلغى الربط.', true);
        try {
          const { ticket, pages: list } = await post('/connect/pages', { access_token: r.authResponse.accessToken });
          const pick = async (page) => {
            try { const x = await post('/connect/page', { ticket, page_id: page.id }); toast(`اتربط ${x.messenger}${x.instagram ? ` و ${x.instagram}` : ''}`); pages.channels(el); } catch (e) { say(e.message, true); }
          };
          if (list.length === 1) return pick(list[0]);
          const m = modal('اختار الصفحة', `<div class="list">${list.map((pg) => `<div class="li"><span><b>${esc(pg.name)}</b>${pg.instagram ? `<div class="sub">إنستجرام <bdi dir="ltr">@${esc(pg.instagram.username || '')}</bdi></div>` : ''}</span><button class="small" data-pg="${esc(pg.id)}">اربط</button></div>`).join('')}</div>`, {});
          m.el.addEventListener('click', (e) => { const b = e.target.closest('[data-pg]'); if (b) { m.close(); pick(list.find((x) => x.id === b.dataset.pg)); } });
        } catch (e) { say(e.message, true); }
      };
      // مكتبة ميتا بترفض دالة async ككولباك ("Expression is of type asyncfunction, not function")
      window.FB.login((r) => { done(r); }, opts);
    } catch (e) { say(e.message, true); }
  });

  // تفعيل الرقم على ميتا بـ PIN التاجر. من غيره الرقم مربوط بس ما بيبعتش ولا بيستقبل
  const askPin = () => modal('فعّل رقم واتساب', `<p class="muted">اكتب رمز من 6 أرقام. لو الرقم عليه <b>التحقق بخطوتين</b> اكتب نفس الرمز، ولو مفيش اختار رمز جديد واحفظه عندك.</p>
    <label>الرمز (PIN)</label><input id="wa_pin" dir="ltr" inputmode="numeric" maxlength="6" autocomplete="off">`, { saveText: 'فعّل', onSave: async (box) => {
    const pin = $('#wa_pin', box).value.trim();
    if (!/^\d{6}$/.test(pin)) { toast('اكتب 6 أرقام', true); return false; }
    await post('/connect/whatsapp/register', { pin });
    toast('الرقم اتفعّل'); await pages.channels(el);
    say('آخر خطوة: ضيف وسيلة دفع لحساب واتساب من WhatsApp Manager (business.facebook.com/wa/manage) عشان ميتا تحاسبك على الرسايل المدفوعة.');
  } });
  $('[data-pin]', el)?.addEventListener('click', askPin);

  $('[data-on="whatsapp"]', el)?.addEventListener('click', async () => {
    try {
      if (!ci.config_id_whatsapp) return say('الربط السريع لواتساب لسه مش مفعّل من إدارة المنصة.', true);
      await loadFB(ci.app_id, ci.graph_version);
      let signup = null; // آخر رسالة من نافذة ميتا: { event, data }
      const onMsg = (ev) => {
        try { if (!/(^|\.)facebook\.com$/.test(new URL(ev.origin).hostname)) return; const d = JSON.parse(ev.data); if (d.type === 'WA_EMBEDDED_SIGNUP') signup = d; } catch { /* */ }
      };
      window.addEventListener('message', onMsg);
      say('في انتظار موافقتك في نافذة ميتا...');
      const done = async (r) => {
        try {
          if (!r.authResponse?.code) return say(signup?.data?.error_message ? `ميتا: ${signup.data.error_message}` : 'اتلغى الربط.', true);
          for (let i = 0; i < 30 && !signup; i++) await new Promise((x) => setTimeout(x, 200)); // الرسالة بتوصل مع/بعد الكود
          if (!signup) return say('ميتا ما بعتتش بيانات الرقم. جرّب تاني.', true);
          if (signup.event === 'FINISH_ONLY_WABA') return say('حساب واتساب اتعمل من غير رقم. ابدأ الربط تاني وضيف رقم في نافذة ميتا.', true);
          if (signup.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING') return say('ربط رقم شغال على تطبيق WhatsApp Business لسه مش مدعوم.', true);
          if (signup.event !== 'FINISH') return say(signup.data?.error_message ? `ميتا: ${signup.data.error_message}` : 'الربط ما اكتملش. جرّب تاني.', true);
          await post('/connect/whatsapp', { code: r.authResponse.code, waba_id: signup.data.waba_id, phone_number_id: signup.data.phone_number_id });
          await pages.channels(el); askPin();
        } catch (e) { say(e.message, true); } finally { window.removeEventListener('message', onMsg); }
      };
      // نسخة الربط (v4) بتتحدد من الإعداد نفسه في ميتا (Config ID)، و v2/v3 اتلغوا
      window.FB.login((r) => { done(r); }, { config_id: ci.config_id_whatsapp, response_type: 'code', override_default_response_type: true, extras: { setup: {} } });
    } catch (e) { say(e.message, true); }
  });
};

/* --- الاشتراك والاستهلاك --- */
pages.billing = async (el) => {
  const b = await get('/billing'); const u = b.usage; const lim = b.limits; const t = b.tenant;
  const st = { active: ['فعّال', 'ok'], expired: ['منتهي', 'bad'], suspended: ['موقوف', 'bad'] }[t.status] || [t.status, ''];
  const left = t.days_left !== null ? (t.days_left >= 0 ? `باقي ${t.days_left} يوم` : 'انتهت') : 'من غير تاريخ انتهاء';
  const limit = (n, unit) => (n < 0 ? `${unit} بلا حد` : `${fmt(n)} ${unit}`);
  el.innerHTML = head('الاشتراك', { sub: `باقة ${esc(t.plan.name)} · ${left}${t.plan.price ? ` · ${fmt(t.plan.price)} جنيه في الشهر` : ''}` })
  + `<div class="card"><div class="cardhead"><h2>استهلاك الشهر ده</h2><span class="tag ${st[1]}">${st[0]}</span></div>
  ${meter('ردود البوت الذكية', u.ai_replies, lim.ai_replies ?? -1)}${meter('المنتجات', ME.usage.products, lim.products ?? -1)}</div>
  ${b.open_request ? '<div class="note">طلب الترقية اتسجّل وهنتواصل معاك لتأكيد الدفع.</div>' : ''}
  <section class="section"><div class="cardhead"><h2>الباقات</h2></div><div class="kpis plans" style="--cols:${Math.min(b.plans.length, 4) || 1};--cols-s:1">${b.plans.map((p) => `<div class="kpi ${p.slug === t.plan.slug ? 'current' : ''}"><h3>${esc(p.name)}</h3><div class="price"><b>${p.price ? fmt(p.price) : 'مجانًا'}</b><span>${p.price ? 'جنيه في الشهر' : ''}</span></div><span>${esc(p.description)}</span>
    <ul><li>${limit(p.limits.ai_replies, 'رد ذكي في الشهر')}</li><li>${limit(p.limits.products, 'منتج')}</li><li>عدد القنوات: ${p.limits.channels}</li><li>عدد الموظفين: ${p.limits.staff}</li></ul>
    ${p.slug === t.plan.slug ? '<span class="tag data">باقتك الحالية</span>' : `<button class="ghost small" data-up="${p.id}">اطلب الترقية</button>`}</div>`).join('')}</div></section>
  ${b.payment_instructions ? `<div class="card"><h2>طريقة الدفع</h2><div style="white-space:pre-wrap">${esc(b.payment_instructions)}</div></div>` : ''}
  ${b.support?.whatsapp || b.support?.email ? `<div class="hint">للدعم: <bdi>${esc(b.support.whatsapp || '')}</bdi> <bdi>${esc(b.support.email || '')}</bdi></div>` : ''}
  ${b.payments.length ? `<section class="section"><div class="cardhead"><h2>المدفوعات</h2></div><div class="tablebox tablewrap"><table><thead><tr><th>التاريخ</th><th class="end">المبلغ</th><th>الطريقة</th><th class="end">الشهور</th></tr></thead><tbody>${b.payments.map((p) => `<tr><td>${day(p.created_at)}</td><td class="end"><b>${fmt(p.amount)}</b> ${esc(p.currency)}</td><td>${esc(p.method)}</td><td class="end">${p.months}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
  $$('[data-up]', el).forEach((x) => { x.onclick = async () => { const note = prompt('ملاحظة (اختياري):') ?? ''; await post('/billing/upgrade', { plan_id: Number(x.dataset.up), note }); toast('اتسجّل طلبك'); pages.billing(el); }; });
};

/* --- فريق العمل --- */
pages.team = async (el) => {
  const load = async () => {
    const d = await get('/team'); const users = d.users; const caps = d.caps;
    el.innerHTML = head('فريق العمل', { sub: 'كل موظف بتحدد صلاحياته بدقة. المالك عنده كل الصلاحيات دايمًا.', actions: '<button id="add">إضافة موظف</button>' })
    + `<div class="tablebox"><div class="tablewrap"><table class="stack"><thead><tr><th>الاسم</th><th>الإيميل</th><th>الدور</th><th>الصلاحيات</th><th>آخر دخول</th><th></th></tr></thead><tbody>${users.map((u) => `<tr><td><b>${esc(u.name || '—')}</b></td><td><bdi dir="ltr">${esc(u.email)}</bdi></td><td>${u.role === 'owner' ? 'مالك' : 'موظف'}${u.active ? '' : ' <span class="tag bad">معطّل</span>'}</td><td class="full">${u.role === 'owner' ? '<span class="tag data">كل الصلاحيات</span>' : Object.entries(caps).filter(([k]) => u.perms?.[k] || (k === 'orders' && u.perms?.orders === undefined)).map(([, l]) => `<span class="tag">${esc(l)}</span>`).join(' ') || '<span class="sub">مفيش</span>'}</td><td class="muted num" data-label="آخر دخول">${when(u.last_login)}</td><td class="full">${u.role === 'staff' ? `<div class="actions"><button class="ghost small" data-perm="${u.id}">الصلاحيات</button><button class="ghost small" data-pw="${u.id}">كلمة سر</button><button class="ghost small" data-tg="${u.id}" data-a="${u.active ? 0 : 1}">${u.active ? 'تعطيل' : 'تفعيل'}</button><button class="danger small" data-rm="${u.id}">حذف</button></div>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
    $('#add', el).onclick = () => modal('موظف جديد', `<label>الاسم</label><input id="u_n"><label>الإيميل</label><input id="u_e" type="email" dir="ltr"><label>كلمة السر (8+ حروف)</label><input id="u_p" type="text" dir="ltr"><div class="hint">سلّمها للموظف بنفسك. يقدر يغيّرها بعد الدخول.</div>`, { onSave: async (m) => { await post('/team', { name: $('#u_n', m.el).value, email: $('#u_e', m.el).value, password: $('#u_p', m.el).value }); load(); } });
    $$('[data-pw]', el).forEach((b) => { b.onclick = async () => { const p = prompt('كلمة السر الجديدة (8+ حروف):'); if (p) { await patch(`/team/${b.dataset.pw}`, { password: p }); toast('اتغيّرت'); } }; });
    $$('[data-tg]', el).forEach((b) => { b.onclick = async () => { await patch(`/team/${b.dataset.tg}`, { active: b.dataset.a === '1' }); load(); }; });
    $$('[data-rm]', el).forEach((b) => { b.onclick = async () => { if (confirmBox('حذف الموظف؟')) { await del(`/team/${b.dataset.rm}`); load(); } }; });
    $$('[data-perm]', el).forEach((b) => {
      b.onclick = () => {
        const u = users.find((x) => x.id == b.dataset.perm);
        modal(`صلاحيات ${u.name || u.email}`, `<div class="list">${Object.entries(caps).map(([k, l]) => `<label class="chk"><input type="checkbox" data-cap="${k}" ${u.perms?.[k] ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div>`, {
          onSave: async (m) => { const perms = Object.fromEntries($$('[data-cap]', m.el).map((i) => [i.dataset.cap, i.checked])); await patch(`/team/${u.id}`, { perms }); load(); },
        });
      };
    });
  };
  await load();
};

/* --- التقارير --- */
pages.reports = async (el) => {
  let days = pages.reports.days || 30;
  el.innerHTML = head('التقارير', { sub: 'أرقام حقيقية من محادثاتك وأوردراتك.', actions: `<select id="rd" aria-label="الفترة">${[7, 30, 90].map((d) => `<option value="${d}" ${d === days ? 'selected' : ''}>آخر ${d} يوم</option>`).join('')}</select>` }) + '<div id="rep"></div>';
  const load = async () => {
    const r = await get(`/reports?days=${days}`);
    const kpi = (label, value, cls = '') => `<div class="kpi"><span>${label}</span><b class="${cls}">${value}</b></div>`;
    const pts = r.series.map((s) => ({ value: s.revenue, label: String(new Date(s.day).getDate()), title: `${s.day}: ${fmt(s.revenue)}، أوردرات ${s.orders}`, today: s.day === new Date().toISOString().slice(0, 10) }));
    $('#rep', el).innerHTML = `<div class="kpis" style="--cols:4;--cols-m:2">
      ${kpi('الإيرادات', `${fmt(r.revenue)} جنيه`, 'money')} ${kpi('الاسترداد', `${fmt(r.refunds)} جنيه`)} ${kpi('صافي الإيراد', `${fmt(r.net)} جنيه`, 'money')} ${kpi('متوسط الأوردر', `${fmt(r.aov)} جنيه`)}
      ${kpi('عدد الأوردرات', fmt(r.orders))} ${kpi('نسبة التحويل', `${r.conversion}%`)} ${kpi('محادثات', fmt(r.conversations))} ${kpi('أول رد (ثانية)', r.first_response_s == null ? '—' : fmt(r.first_response_s))}
    </div>
    <section class="card section"><div class="cardhead"><h2>الإيرادات يوم بيوم</h2></div>${columnChart(pts, `إيرادات آخر ${days} يوم`)}</section>
    <div class="grid split">
      <section class="card"><h2>أفضل المنتجات</h2><div class="list">${r.top_products.map((p) => `<div class="li"><span>${esc(p.name)}</span><span class="num"><b>${fmt(p.revenue)}</b> · ${p.qty} قطعة</span></div>`).join('') || empty('مفيش مبيعات في الفترة دي.')}</div></section>
      <section class="card"><h2>أكثر الأسئلة اللي البوت ما عرفهاش</h2><div class="list">${r.top_questions.map((q) => `<div class="li"><span dir="auto">${esc(q.question)}</span><b class="num">${q.n}</b></div>`).join('') || empty('مفيش أسئلة معلّقة.')}</div></section>
    </div>
    <section class="card section"><h2>حالات الأوردرات</h2><div class="list">${Object.entries(r.by_status).map(([st, v]) => `<div class="li"><span>${esc(st)}</span><span class="num">${v.n} أوردر · ${fmt(v.total)}</span></div>`).join('') || empty('مفيش أوردرات.')}</div></section>`;
    $('#rd', el).onchange = (e) => { days = pages.reports.days = Number(e.target.value); load(); };
  };
  await load();
};

/* --- الكوبونات والشرائح --- */
pages.coupons = async (el) => {
  const load = async () => {
    const rows = await get('/coupons');
    el.innerHTML = head('الكوبونات', { sub: 'أكواد خصم بحد استخدام وتاريخ انتهاء. البوت بيقبلها من العميل.', actions: '<button id="add">كوبون جديد</button>' })
    + `<div class="tablebox">${rows.length ? `<div class="tablewrap"><table><thead><tr><th>الكود</th><th>القيمة</th><th class="end">أقل مبلغ</th><th class="end">الاستخدام</th><th>الانتهاء</th><th>الحالة</th><th></th></tr></thead><tbody>${rows.map((c) => `<tr><td><b><bdi dir="ltr">${esc(c.code)}</bdi></b></td><td>${c.type === 'fixed' ? `${fmt(c.value)} جنيه` : `${c.value}%`}</td><td class="end">${c.min_total ? fmt(c.min_total) : '—'}</td><td class="end">${c.uses}${c.max_uses ? ` / ${c.max_uses}` : ''}</td><td class="muted">${c.expires_at ? day(c.expires_at) : 'بدون'}</td><td>${c.active ? '<span class="tag ok">شغال</span>' : '<span class="tag">موقوف</span>'}</td><td><div class="actions"><button class="ghost small" data-e="${c.id}">تعديل</button><button class="danger small" data-rm="${c.id}">حذف</button></div></td></tr>`).join('')}</tbody></table></div>` : empty('مفيش كوبونات.')}</div>`;
    $('#add', el).onclick = () => edit();
    $$('[data-e]', el).forEach((b) => { b.onclick = () => edit(rows.find((c) => c.id == b.dataset.e)); });
    $$('[data-rm]', el).forEach((b) => { b.onclick = async () => { if (confirmBox('حذف الكوبون؟')) { await del(`/coupons/${b.dataset.rm}`); load(); } }; });
  };
  const edit = (c = { type: 'percent', active: 1 }) => modal(c.id ? `كوبون ${c.code}` : 'كوبون جديد', `<div class="fields two"><div><label>الكود</label><input id="c_c" dir="ltr" value="${esc(c.code || '')}"></div><div><label>النوع</label><select id="c_t"><option value="percent" ${c.type === 'percent' ? 'selected' : ''}>نسبة %</option><option value="fixed" ${c.type === 'fixed' ? 'selected' : ''}>مبلغ ثابت</option></select></div>
    <div><label>القيمة</label><input id="c_v" type="number" value="${c.value ?? ''}"></div><div><label>أقل مبلغ للسلة</label><input id="c_m" type="number" value="${c.min_total || 0}"></div>
    <div><label>أقصى عدد استخدام (0 = بلا حد)</label><input id="c_u" type="number" value="${c.max_uses || 0}"></div><div><label>ينتهي في</label><input id="c_x" type="date" value="${c.expires_at ? new Date(c.expires_at).toISOString().slice(0, 10) : ''}"></div></div>
    <label class="chk"><input type="checkbox" id="c_a" ${c.active ? 'checked' : ''}> شغال</label>`, {
    onSave: async (m) => {
      const x = $('#c_x', m.el).value;
      const body = { code: $('#c_c', m.el).value, type: $('#c_t', m.el).value, value: Number($('#c_v', m.el).value), min_total: Number($('#c_m', m.el).value), max_uses: Number($('#c_u', m.el).value), active: $('#c_a', m.el).checked, expires_at: x ? new Date(`${x}T23:59:59`).getTime() : 0 };
      if (c.id) await put(`/coupons/${c.id}`, body); else await post('/coupons', body);
      load();
    },
  });
  await load();
};

/* --- الربط والتكامل --- */
pages.integrations = async (el) => {
  el.innerHTML = head('الربط والتكامل', { sub: 'API للعملاء، Webhook لنظامك، وأدوات ماسنجر.' })
  + `<section class="card"><div class="cardhead"><h2>مفاتيح API</h2><button id="addkey">مفتاح جديد</button></div><div id="keys"></div><div class="hint" dir="ltr">GET /api/v1/products · /api/v1/orders · PATCH /api/v1/orders/:number — Authorization: Bearer &lt;key&gt;</div></section>
  <section class="card section"><h2>أدوات ماسنجر</h2><p class="sub">القائمة الثابتة وأسئلة البداية والأزرار السريعة بتتظبط من هنا، وبعد الحفظ زامنها مع ميتا.</p><div id="mtools"></div><button class="ghost" id="msync">مزامنة مع ماسنجر</button><p class="hint" id="mout" role="status"></p></section>
  <section class="card section"><h2>بياناتك وخصوصيتك</h2><p class="sub">تصدير كل البيانات JSON، أو حذف بيانات العملاء نهائيًا.</p><div class="actions"><a class="btn ghost" href="/api/export">تصدير البيانات</a><button class="danger" id="wipe">حذف بيانات العملاء</button></div><div class="hint">الحذف بيمسح المحادثات والرسائل والأوردرات وبيانات العملاء. الكتالوج والإعدادات بيفضلوا.</div></section>
  <div id="hook"></div>`;
  const loadKeys = async () => {
    const rows = await get('/keys');
    $('#keys', el).innerHTML = `<div class="list">${rows.map((k) => `<div class="li"><span><b>${esc(k.name || 'مفتاح')}</b> <bdi class="sub mono" dir="ltr">${esc(k.prefix)}…</bdi><div class="sub">آخر استخدام: ${k.last_used ? when(k.last_used) : '—'}</div></span>${k.revoked ? '<span class="tag">ملغي</span>' : `<button class="danger small" data-krm="${k.id}">إلغاء</button>`}</div>`).join('') || empty('مفيش مفاتيح.')}</div>`;
    $$('[data-krm]', el).forEach((b) => { b.onclick = async () => { if (confirmBox('إلغاء المفتاح؟ أي نظام بيستخدمه هيقف.')) { await del(`/keys/${b.dataset.krm}`); loadKeys(); } }; });
  };
  $('#addkey', el).onclick = () => modal('مفتاح API جديد', '<label>الاسم (للتذكر)</label><input id="kn" placeholder="مثال: نظام المخزون">', { onSave: async (m) => { const k = await post('/keys', { name: $('#kn', m.el).value }); loadKeys(); modal('المفتاح الجديد', `<p>انسخه الآن، مش هيظهر تاني:</p><input readonly dir="ltr" value="${esc(k.key)}" onclick="this.select()">`); } });
  $('#msync', el).onclick = async () => { try { const r = await post('/channels/messenger-profile'); $('#mout', el).textContent = `تم: ${r.synced.join('، ')}`; } catch (e) { $('#mout', el).textContent = `ما اتعملش: ${e.message}`; } };
  $('#wipe', el).onclick = () => modal('حذف بيانات العملاء', '<p>ده نهائي. اكتب <b>DELETE</b> وكلمة سرك.</p><label>التأكيد</label><input id="wc" dir="ltr"><label>كلمة السر</label><input id="wp" type="password">', { saveText: 'حذف نهائي', onSave: async (m) => { await post('/wipe-data', { confirm: $('#wc', m.el).value, password: $('#wp', m.el).value }); toast('اتمسحت بيانات العملاء'); } });
  await loadKeys();
  await settingsForm($('#mtools', el), ['messenger_tools'], { flat: true });
  await settingsForm($('#hook', el), ['notifications'], { flat: true });
};

/* --- الردود الجاهزة --- */
pages.canned = async (el) => {
  const load = async () => {
    const rows = await get('/canned-replies');
    el.innerHTML = head('الردود الجاهزة', { sub: 'رسايل جاهزة تدرجها في المحادثة بضغطة.', actions: '<button id="add">رد جديد</button>' })
    + `<div class="tablebox">${rows.length ? `<div class="tablewrap"><table><thead><tr><th>العنوان</th><th>النص</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr><td><b>${esc(r.title)}</b>${r.shortcut ? `<div class="sub" dir="ltr">/${esc(r.shortcut)}</div>` : ''}</td><td class="full" dir="auto">${esc(r.text)}</td><td><div class="actions"><button class="ghost small" data-e="${r.id}">تعديل</button><button class="danger small" data-rm="${r.id}">حذف</button></div></td></tr>`).join('')}</tbody></table></div>` : empty('مفيش ردود جاهزة.')}</div>`;
    $('#add', el).onclick = () => edit();
    $$('[data-e]', el).forEach((b) => { b.onclick = () => edit(rows.find((r) => r.id == b.dataset.e)); });
    $$('[data-rm]', el).forEach((b) => { b.onclick = async () => { if (confirmBox('حذف الرد؟')) { await del(`/canned-replies/${b.dataset.rm}`); load(); } }; });
  };
  const edit = (r = {}) => modal(r.id ? 'تعديل رد' : 'رد جديد', `<label>العنوان</label><input id="r_t" value="${esc(r.title || '')}"><label>اختصار (اختياري)</label><input id="r_s" dir="ltr" value="${esc(r.shortcut || '')}" placeholder="welcome"><label>النص</label><textarea id="r_x">${esc(r.text || '')}</textarea>`, {
    onSave: async (m) => { const body = { title: $('#r_t', m.el).value, shortcut: $('#r_s', m.el).value, text: $('#r_x', m.el).value }; if (r.id) await put(`/canned-replies/${r.id}`, body); else await post('/canned-replies', body); load(); },
  });
  await load();
};

/* --- قوالب واتساب --- */
pages.templates = async (el) => {
  const load = async () => {
    const [rows, s] = await Promise.all([get('/whatsapp/templates'), get('/settings')]);
    const wa = s.channels.whatsapp;
    el.innerHTML = head('قوالب واتساب', { sub: 'قوالب معتمدة من ميتا للإرسال برّه نافذة 24 ساعة. لازم واتساب يكون مربوط.', actions: '<button class="ghost" id="sync">مزامنة القوالب</button><button id="add">قالب جديد</button>' })
    + (!wa.enabled || !wa.waba_id ? '<div class="note warn">واتساب مش مربوط أو مفيش WABA ID. اربط واتساب الأول من صفحة القنوات.</div>' : '')
    + `<div class="tablebox">${rows.length ? `<div class="tablewrap"><table><thead><tr><th>الاسم</th><th>اللغة</th><th>النوع</th><th>الحالة</th><th>المتغيرات</th><th></th></tr></thead><tbody>${rows.map((t) => `<tr><td><b><bdi dir="ltr">${esc(t.name)}</bdi></b><div class="sub" dir="auto">${esc(t.body)}</div></td><td><bdi dir="ltr">${esc(t.language)}</bdi></td><td>${esc(t.category)}</td><td>${t.status === 'APPROVED' ? '<span class="tag ok">معتمد</span>' : t.status === 'REJECTED' ? '<span class="tag bad">مرفوض</span>' : `<span class="tag warn">${esc(t.status)}</span>`}</td><td class="num">${t.params || 0}</td><td><button class="danger small" data-rm="${t.id}">حذف</button></td></tr>`).join('')}</tbody></table></div>` : empty('مفيش قوالب. اعمل قالب جديد أو زامن من ميتا.')}</div>`;
    $('#sync', el).onclick = async () => { try { const r = await post('/whatsapp/templates/sync'); toast(`اتزامن ${r.synced} قالب`); load(); } catch (e) { toast(e.message, true); } };
    $('#add', el).onclick = () => modal('قالب واتساب جديد', `<div class="fields two"><div><label>الاسم (إنجليزي)</label><input id="t_n" dir="ltr" placeholder="order_update"></div><div><label>اللغة</label><select id="t_l"><option value="ar">ar</option><option value="en_US">en_US</option><option value="en">en</option></select></div>
      <div><label>النوع</label><select id="t_c"><option value="MARKETING">تسويقي</option><option value="UTILITY">خدمي</option></select></div><div><label>عنوان (اختياري)</label><input id="t_h"></div></div>
      <label>نص القالب (استخدم {{1}} {{2}} للمتغيرات)</label><textarea id="t_b" dir="auto" placeholder="أهلاً {{1}}، عندنا عرض جديد..."></textarea>
      <label>تذييل (اختياري)</label><input id="t_f">
      <label>أزرار (كل سطر: نص | رابط — أو نص لو رد سريع)</label><textarea id="t_btn" dir="auto" placeholder="تسوق الآن | https://example.com"></textarea>`, {
      onSave: async (m) => {
        const buttons = $('#t_btn', m.el).value.split('\n').map((x) => x.trim()).filter(Boolean).map((line) => { const [text, url] = line.split('|').map((x) => x.trim()); return url ? { type: 'URL', text, url } : { type: 'QUICK_REPLY', text: line }; });
        await post('/whatsapp/templates', { name: $('#t_n', m.el).value.trim(), language: $('#t_l', m.el).value, category: $('#t_c', m.el).value, header: $('#t_h', m.el).value, body: $('#t_b', m.el).value, footer: $('#t_f', m.el).value, buttons });
        toast('اتعمل القالب ومستني موافقة ميتا'); load();
      },
    });
    $$('[data-rm]', el).forEach((b) => { b.onclick = async () => { if (confirmBox('حذف القالب من ميتا ومن هنا؟')) { try { await del(`/whatsapp/templates/${b.dataset.rm}`); load(); } catch (e) { toast(e.message, true); } } }; });
  };
  await load();
};

pages.health = async (el) => {
  const h = await get('/health');
  const on = h.bot_enabled && h.status === 'active';
  const state = (c) => { if (!c.enabled) return '<span class="tag">مقفولة</span>'; return c.configured ? '<span class="tag ok">متوصلة</span>' : '<span class="tag warn">محتاجة ربط</span>'; };
  el.innerHTML = head('حالة الخدمة', { sub: on ? 'البوت شغال وبيستقبل الرسايل.' : 'البوت متوقف دلوقتي.' })
  + `<div class="kpis" style="--cols:3;--cols-m:3;--cols-s:1">
    <div class="kpi"><span>البوت</span><b class="word">${on ? 'شغال' : 'متوقف'}</b></div>
    <div class="kpi"><span>رسايل في الطابور</span><b class="${h.queue_pending ? '' : 'zero'}">${h.queue_pending}</b></div>
    <div class="kpi"><span>رسايل ما اتبعتتش</span><b class="${h.failed_messages ? '' : 'zero'}">${h.failed_messages}</b></div></div>
  <div class="card"><h2>القنوات</h2><div class="list">${Object.entries(h.channels).map(([k, c]) => `<div class="li">${channel(k)}${state(c)}</div>`).join('')}</div>
  <div class="hint ${h.webhook_signature_check ? '' : 'warn'}">${h.webhook_signature_check ? 'التحقق من توقيع ميتا شغال.' : 'App Secret مش مضبوط: حطه من صفحة القنوات عشان الـ webhook يرفض أي طلب مش جاي من ميتا.'}</div></div>
  ${h.recent_errors ? `<section class="section"><div class="cardhead"><h2>آخر الأخطاء (للإدارة فقط)</h2></div><div class="tablebox">${h.recent_errors.length ? `<div class="tablewrap"><table class="stack"><tbody>${h.recent_errors.map((l) => `<tr><td class="muted num">${when(l.created_at)}</td><td>${esc(l.scope)}</td><td class="full" dir="auto">${esc(l.message)}</td></tr>`).join('')}</tbody></table></div>` : empty('مفيش أخطاء.')}</div></section>` : ''}`;
};

/* ---------------- الإطار + التوجيه ---------------- */
let ME = null;
const NAV_OWNER = [
  ['', [['home', 'نظرة عامة'], ['orders', 'الأوردرات', 'ordersBadge'], ['chats', 'المحادثات', 'chatsBadge'], ['campaigns', 'إعادة المراسلة'], ['reports', 'التقارير']]],
  ['الكتالوج', [['products', 'المنتجات'], ['categories', 'الأقسام'], ['import', 'استيراد من شيت'], ['shipping', 'الشحن'], ['coupons', 'الكوبونات']]],
  ['البوت', [['sim', 'تجربة البوت'], ['persona', 'الشخصية والتعليمات'], ['behavior', 'سلوك البوت'], ['discounts', 'الخصومات والأوضاع'], ['canned', 'ردود جاهزة'], ['knowledge', 'قاعدة المعرفة', 'qBadge']]],
  ['الحساب', [['channels', 'القنوات'], ['templates', 'قوالب واتساب'], ['integrations', 'الربط والتكامل'], ['settings', 'إعدادات عامة'], ['team', 'فريق العمل'], ['billing', 'الاشتراك'], ['health', 'حالة الخدمة']]],
];
const NAV_STAFF = [['', [['home', 'نظرة عامة'], ['orders', 'الأوردرات', 'ordersBadge'], ['chats', 'المحادثات', 'chatsBadge'], ['knowledge', 'أسئلة البوت', 'qBadge'], ['sim', 'تجربة البوت']]]];
const allowed = () => new Set((ME.role === 'owner' ? NAV_OWNER : NAV_STAFF).flatMap(([, items]) => items.map((i) => i[0])).concat(['account']));
let badges = {};

async function refreshBadges() {
  try { const o = await get('/overview'); badges = { ordersBadge: o.new_orders, chatsBadge: o.needs_human, qBadge: o.open_questions + o.pending_knowledge }; drawNav(); } catch { /* */ }
}
function drawNav() {
  const nav = $('#nav'); if (!nav) return;
  const groups = ME.role === 'owner' ? NAV_OWNER : NAV_STAFF;
  const link = (k, l, b) => `<a href="#/${k}" ${currentPage === k ? 'aria-current="page"' : ''}>${icon(k)}${l}${badges[b] ? `<span class="badge">${badges[b]}</span>` : ''}</a>`;
  nav.innerHTML = `<div class="brand">${MARK}<span><b>${esc(ME.tenant.name)}</b><small>${esc(ME.brand || 'Instinct Messenger')}</small></span></div>`
    + groups.map(([g, items]) => `${g ? `<div class="group">${g}</div>` : ''}${items.map(([k, l, b]) => link(k, l, b)).join('')}`).join('')
    + `<div class="foot"><a href="#/account" ${currentPage === 'account' ? 'aria-current="page"' : ''}>${icon('account')}<span class="who">${esc(ME.user.name || ME.user.email)}</span></a><a href="#" id="logout">${icon('logout')}تسجيل خروج</a></div>`;
  const current = groups.flatMap(([, items]) => items).find((i) => i[0] === currentPage);
  $('#screen-name').textContent = current ? current[1] : (currentPage === 'account' ? 'حسابي' : ME.tenant.name);
  $('#logout').onclick = async (e) => { e.preventDefault(); await post('/auth/logout'); location.hash = '#/'; renderAuth('login'); };
}
function banners() {
  const out = [];
  const t = ME.tenant;
  if (ME.impersonating) out.push(`<div class="banner admin"><span>أنت داخل كمدير للمنصة على متجر "${esc(t.name)}". كل حاجة هنا حقيقية.</span><button class="small" id="stopimp">رجوع للوحة الإدارة</button></div>`);
  if (ME.announcement) out.push(`<div class="banner ${ME.announcement.level === 'warn' ? 'warn' : ''}"><span>${esc(ME.announcement.text)}</span></div>`);
  if (t.status === 'suspended') out.push(`<div class="banner bad"><span>الحساب موقوف: البوت متوقف والتعديل مقفول. تواصل مع الدعم.</span></div>`);
  else if (t.status === 'expired') out.push(`<div class="banner bad"><span>الاشتراك انتهى: البوت متوقف ولا يرد على عملائك.</span>${ME.role === 'owner' ? '<a class="btn small" href="#/billing">جدّد دلوقتي</a>' : ''}</div>`);
  else if (t.days_left !== null && t.days_left <= 5) out.push(`<div class="banner warn"><span>${t.plan.price ? 'اشتراكك' : 'فترتك التجريبية'} بتخلص خلال ${Math.max(t.days_left, 0)} يوم.</span>${ME.role === 'owner' ? '<a class="btn small" href="#/billing">الباقات</a>' : ''}</div>`);
  const q = ME.limits.ai_replies;
  if (t.status === 'active' && q >= 0 && ME.usage.ai_replies >= q) out.push(`<div class="banner bad"><span>خلصت حصة الردود الذكية لهذا الشهر: البوت بيحوّلك المحادثات الجديدة.</span>${ME.role === 'owner' ? '<a class="btn small" href="#/billing">رقّي الباقة</a>' : ''}</div>`);
  else if (t.status === 'active' && q >= 0 && ME.usage.ai_replies >= q * 0.85) out.push(`<div class="banner warn"><span>استهلكت ${Math.round((ME.usage.ai_replies / q) * 100)}% من ردود الشهر.</span></div>`);
  return out.join('');
}
async function route() {
  const [, page = 'home', arg] = location.hash.split('/');
  const ok = allowed();
  if (!pages[page] || !ok.has(page)) return (location.hash = '#/home');
  cleanup?.(); cleanup = null; currentPage = page; drawNav();
  const el = main(); el.innerHTML = '<div class="empty" role="status">جاري التحميل...</div>';
  try { await pages[page](el, arg); } catch (e) { if (!$('.auth')) el.innerHTML = `<div class="note bad" role="alert">حصل خطأ: ${esc(e.message)}</div>`; }
}
let es;
function startEvents() {
  es?.close(); es = new EventSource('/api/events');
  es.onmessage = (m) => {
    const ev = JSON.parse(m.data);
    if (ev.type === 'order') { toast(`أوردر جديد ${ev.data.number}`); beep(); window.onOrderEvent?.(); refreshBadges(); }
    else if (ev.type === 'order_updated') window.onOrderEvent?.();
    else if (ev.type === 'alert') { toast(`عميل محتاج تدخلك: ${String(ev.data.question || '').slice(0, 60)}`); beep(); refreshBadges(); }
    else if (ev.type === 'notification') { toast(ev.data.title); window.__bellRefresh?.(); }
    else if (ev.type === 'conversation_updated') { window.onMsgEvent?.({ data: ev.data }); }
    else if (ev.type === 'message' || ev.type === 'message_status' || ev.type === 'conversation') { window.onMsgEvent?.(ev); if (ev.type === 'message') refreshBadges(); }
  };
}

async function renderShell() {
  ME = await get('/me');
  $('#app').innerHTML = shellHtml(); $('#banners').innerHTML = banners(); bindShell(); initBell();
  $('#stopimp')?.addEventListener('click', async () => { const r = await post('/auth/stop-impersonating'); location.href = r.home; });
  startEvents(); refreshBadges(); route();
}

/* جرس الإشعارات الداخلية (بديل الاعتماد على تليجرام لوحده) */
let bellTimer;
async function initBell() {
  const bar = $('.topbar'); if (!bar) return;
  bar.insertAdjacentHTML('beforeend', '<button type="button" class="ghost bell" id="bell" aria-label="الإشعارات">🔔<span class="badge" id="belln" hidden></span></button>');
  const refresh = async () => {
    try {
      const d = await get('/notifications'); const n = $('#belln'); if (!n) return;
      n.textContent = d.unread > 9 ? '9+' : String(d.unread); n.hidden = !d.unread;
    } catch { /* */ }
  };
  window.__bellRefresh = refresh;
  $('#bell').onclick = async () => {
    const d = await get('/notifications');
    modal('الإشعارات', `<div class="list">${d.rows.map((x) => `<div class="li"><div class="grow"><b>${esc(x.title)}</b><div class="sub" dir="auto">${esc(x.body || '')}</div></div><span class="sub num">${when(x.created_at)}</span></div>`).join('') || '<div class="empty">مفيش إشعارات.</div>'}</div><div class="modal__foot"><button type="button" id="rdall">تحديد الكل كمقروء</button></div>`);
    $('#rdall').onclick = async () => { await post('/notifications/read-all'); $('.modal')?.remove(); refresh(); };
    await post('/notifications/read-all').catch(() => {}); refresh();
  };
  await refresh(); clearInterval(bellTimer); bellTimer = setInterval(refresh, 60000);
}

function renderAuth(mode = 'login') {
  es?.close();
  const signup = mode === 'signup';
  $('#app').innerHTML = `<div class="auth"><main class="form"><form id="f" novalidate><a class="brand" href="/">${MARK}<span><b>Instinct Messenger</b></span></a>
    <h1>${signup ? 'تجربة مجانية' : 'تسجيل الدخول'}</h1><p class="muted">${signup ? '14 يوم من غير كارت. دقيقة واحدة وبوتك يبقى جاهز للتجربة.' : 'ادخل بإيميلك وكلمة السر.'}</p>
    ${signup ? '<label for="bn">اسم المتجر</label><input id="bn" autocomplete="organization">' : ''}
    <label for="em">الإيميل</label><input id="em" type="email" dir="ltr" autocomplete="email" autofocus>
    <label for="pw">كلمة السر</label><input id="pw" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" placeholder="${signup ? '8 حروف على الأقل' : ''}">
    <p class="err" id="err" role="alert"></p>
    <button class="primary" id="go" type="submit">${signup ? 'إنشاء الحساب' : 'دخول'}</button>
    <p class="alt">${signup ? 'عندك حساب؟ <a href="#/login">سجّل دخولك</a>' : 'متجر جديد؟ <a href="#/signup">ابدأ تجربة مجانية</a>'}</p></form></main>
    <aside class="auth__side"><h2>بوت بيرد على عملائك ويقفل الأوردر</h2>
    <div class="demo" data-ui role="img" aria-label="مثال: العميل بيسأل عن مقاس، البوت يرد بالسعر، والأوردر بيتسجل"><div class="m customer">عندكم الحذاء الأسود مقاس 42؟</div><div class="m bot">أيوه متاح، بـ 900 جنيه والشحن للقاهرة 45. أسجّلك أوردر؟</div><div class="m customer">أيوه سجّل</div>
      <div class="slip"><div class="row sp"><b>أوردر اتسجّل</b><span class="tag data">مثال</span></div><div class="li"><span>حذاء رياضي أسود، مقاس 42</span><b class="num">900</b></div><div class="li"><span>الشحن، القاهرة</span><b class="num">45</b></div><div class="li"><span>الإجمالي</span><b class="num">945 جنيه</b></div></div></div>
    <p class="sub">ماسنجر وإنستجرام وواتساب في مكان واحد.</p></aside></div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); $('#err').textContent = ''; $('#go').disabled = true;
    try {
      const body = { email: $('#em').value, password: $('#pw').value };
      if (signup) body.businessName = $('#bn').value;
      const r = await post(signup ? '/auth/signup' : '/auth/login', body);
      if (r.home && !r.home.startsWith('/app')) { location.href = r.home; return; }
      location.hash = '#/home'; renderShell();
    } catch (err) { $('#err').textContent = err.message; } finally { $('#go').disabled = false; }
  };
}

window.addEventListener('hashchange', () => {
  if ($('#main')) return route();
  if ($('.auth')) renderAuth(location.hash.includes('signup') ? 'signup' : 'login');
});
setUnauthorizedHandler(() => renderAuth('login'));
(async () => {
  const s = await fetch('/api/auth/status').then((r) => r.json());
  if (!s.authed) return renderAuth(location.hash.includes('signup') ? 'signup' : 'login');
  if (s.role === 'superadmin') { location.href = '/admin/'; return; }
  renderShell();
})();
