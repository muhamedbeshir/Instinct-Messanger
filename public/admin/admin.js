/* لوحة إدارة المنصة (السوبر أدمن): العملاء، الباقات، الإيرادات، الإعدادات، السجلات */
import { $, $$, esc, fmt, when, day, toast, get, post, put, patch, del, modal, confirmBox, meter, setUnauthorizedHandler, icon, MARK, head, shellHtml, bindShell } from '/shared/ui.js';

const STATUS = { active: ['فعّال', 'ok'], expired: ['منتهي', 'bad'], suspended: ['موقوف', 'bad'] };
const tag = (st) => `<span class="tag ${STATUS[st]?.[1] || ''}">${STATUS[st]?.[0] || esc(st)}</span>`;
const pages = {}; let ME = null; let currentPage = '';
const empty = (text) => `<div class="empty">${text}</div>`;
const table = (cols, rows, none) => (rows.length ? `<div class="tablebox"><div class="tablewrap"><table class="stack">${cols ? `<thead><tr>${cols}</tr></thead>` : ''}<tbody>${rows.join('')}</tbody></table></div></div>` : `<div class="tablebox">${empty(none)}</div>`);
const section = (title, body, action = '') => `<section class="section"><div class="cardhead"><h2>${title}</h2>${action}</div>${body}</section>`;
const kpi = (label, value, { cls = '', href = '' } = {}) => {
  const body = `<span>${label}</span><b class="${cls}${Number(value) === 0 ? ' zero' : ''}">${value}</b>`;
  return href ? `<a class="kpi" href="${href}">${body}</a>` : `<div class="kpi">${body}</div>`;
};

/* ---------- نظرة عامة ---------- */
pages.home = async (el) => {
  const [s, reqs, notes] = await Promise.all([get('/admin/stats'), get('/admin/upgrade-requests'), get('/admin/notifications')]);
  const list = (rows, none) => (rows.length ? `<div class="list">${rows.join('')}</div>` : empty(none));
  el.innerHTML = head('نظرة عامة', { sub: `طلبات ترقية مستنية: <b>${reqs.length}</b>. اشتراكات بتنتهي قريب: <b>${s.expiring_soon.length}</b>.`, actions: '<a class="btn" href="#/tenants">المتاجر</a>' })
  + (notes.unread ? `<div class="note warn"><b>${notes.unread} تنبيه جديد:</b> ${esc(notes.rows[0]?.title || '')} <button class="ghost small" id="rdnotes">تحديد كمقروء</button></div>` : '')
  + `<div class="kpis" style="--cols:4;--cols-m:4">
    ${kpi('المتاجر', s.tenants_total, { href: '#/tenants' })}
    ${kpi('فعّالة', s.by_status.active || 0)}
    ${kpi('اشتراكها منتهي', s.by_status.expired || 0)}
    ${kpi('تسجيلات آخر 7 أيام', s.signups_7d)}
    ${kpi(`الإيراد الشهري المتكرر (${esc(s.currency)})`, fmt(s.mrr), { cls: 'money' })}
    ${kpi('ردود ذكية الشهر ده', fmt(s.usage.ai))}
    ${kpi('أوردرات الشهر ده', fmt(s.usage.orders))}
    ${kpi('أخطاء آخر 24 ساعة', s.errors_24h, { href: '#/logs' })}
  </div>
  <div class="grid g2 even">
    <section class="card"><h2>طلبات الترقية</h2>${list(reqs.map((r) => `<div class="li"><div class="grow"><a href="#/tenants/${r.tenant_id}"><b>${esc(r.tenant_name)}</b></a><div class="sub">${esc([r.plan_name, r.note].filter(Boolean).join(' · '))}</div></div><button class="ghost small" data-dis="${r.id}">تجاهل</button></div>`), 'مفيش طلبات.')}</section>
    <section class="card"><h2>اشتراكات بتنتهي قريب</h2>${list(s.expiring_soon.map((t) => `<div class="li"><div class="grow"><a href="#/tenants/${t.id}"><b>${esc(t.name)}</b></a><div class="sub">${esc(t.plan)}</div></div><span class="tag warn">باقي ${t.days_left} يوم</span></div>`), 'مفيش.')}</section>
    <section class="card"><h2>الأكثر استهلاكًا الشهر ده</h2>${list(s.top_tenants.map((t) => `<div class="li"><a class="grow" href="#/tenants/${t.tenant_id}">${esc(t.name)}</a><span class="sub">ردود: ${fmt(t.ai_replies)} · أوردرات: ${fmt(t.orders)}</span></div>`), 'لسه مفيش استهلاك.')}</section>
    <section class="card"><h2>توزيع الباقات</h2>${list(Object.entries(s.by_plan).map(([k, v]) => `<div class="li"><span>${esc(k)}</span><b class="num">${v}</b></div>`), 'مفيش متاجر لسه.')}</section>
  </div>`;
  $$('[data-dis]', el).forEach((b) => { b.onclick = async () => { await post(`/admin/upgrade-requests/${b.dataset.dis}/dismiss`); pages.home(el); }; });
  $('#rdnotes')?.addEventListener('click', async () => { await post('/admin/notifications/read'); pages.home(el); });
};

/* ---------- العملاء ---------- */
pages.tenants = async (el, id) => {
  if (id) return tenantPage(el, Number(id));
  let status = ''; let text = '';
  el.innerHTML = head('المتاجر', { sub: 'كل متجر وباقته واستهلاكه.', actions: '<button id="add">متجر جديد</button>' })
  + '<div class="toolbar"><input id="q" type="search" placeholder="بحث بالاسم أو الإيميل" aria-label="بحث في المتاجر"><select id="st" aria-label="الحالة"><option value="">كل الحالات</option><option value="active">فعّال</option><option value="expired">منتهي</option><option value="suspended">موقوف</option></select></div><div id="list"></div>';
  const load = async () => {
    const rows = await get(`/admin/tenants?q=${encodeURIComponent(text)}&status=${status}`);
    $('#list', el).innerHTML = table('<th>المتجر</th><th>المالك</th><th>الباقة</th><th>الحالة</th><th>استهلاك الشهر</th><th>آخر نشاط</th><th></th>', rows.map((t) => `<tr>
      <td class="full"><a href="#/tenants/${t.id}"><b>${esc(t.name)}</b></a><div class="sub mono"><bdi>${esc(t.slug)}</bdi></div></td>
      <td class="full"><bdi dir="ltr">${esc(t.owner?.email || '—')}</bdi></td><td>${esc(t.plan.name)}</td>
      <td>${tag(t.status)}${t.days_left !== null ? `<div class="sub">باقي ${t.days_left} يوم</div>` : ''}</td>
      <td class="num">${fmt(t.usage.ai_replies)} من ${t.limits.ai_replies < 0 ? 'غير حد' : fmt(t.limits.ai_replies)}<div class="sub">أوردرات: ${fmt(t.usage.orders)}</div></td><td class="muted num" data-label="آخر نشاط">${when(t.last_seen)}</td>
      <td class="end push"><button class="ghost small" data-imp="${t.id}">دخول كعميل</button></td></tr>`), status || text ? 'مفيش متاجر بالشكل ده.' : 'لسه مفيش متاجر.');
    $$('[data-imp]', el).forEach((b) => { b.onclick = () => impersonate(b.dataset.imp); });
  };
  $('#q', el).oninput = (e) => { text = e.target.value; clearTimeout(pages.tenants.t); pages.tenants.t = setTimeout(load, 250); };
  $('#st', el).onchange = (e) => { status = e.target.value; load(); };
  $('#add', el).onclick = async () => {
    const plans = await get('/admin/plans');
    modal('متجر جديد', `<label>اسم المتجر</label><input id="n"><label>إيميل المالك</label><input id="e" type="email" dir="ltr"><label>كلمة سر المالك (8 حروف على الأقل)</label><input id="p" dir="ltr"><label>الباقة</label><select id="pl">${plans.map((p) => `<option value="${esc(p.slug)}">${esc(p.name)}</option>`).join('')}</select>`, {
      onSave: async (m) => { const t = await post('/admin/tenants', { name: $('#n', m.el).value, owner_email: $('#e', m.el).value, owner_password: $('#p', m.el).value, plan_slug: $('#pl', m.el).value }); location.hash = `#/tenants/${t.id}`; } });
  };
  await load();
};
async function impersonate(id) { const r = await post(`/admin/tenants/${id}/impersonate`); location.href = r.home; }

async function tenantPage(el, id) {
  const [t, plans] = await Promise.all([get(`/admin/tenants/${id}`), get('/admin/plans')]);
  const lim = t.limits; const u = t.usage;
  const date = (v) => (v ? new Date(v).toISOString().slice(0, 10) : '');
  el.innerHTML = head(esc(t.name), { back: `<a class="back" href="#/tenants">${icon('back')}المتاجر</a>`, sub: `${tag(t.status)} <bdi class="mono">${esc(t.slug)}</bdi> · اتعمل ${day(t.created_at)} · آخر نشاط ${when(t.last_seen)}`,
    actions: `<button id="imp">دخول كعميل</button><button class="ghost" id="susp">${t.raw_status === 'suspended' ? 'إعادة تفعيل' : 'إيقاف الحساب'}</button><button class="danger" id="rm">حذف المتجر</button>` })
  + `<div class="grid g2">
    <div class="card"><h2>الاشتراك</h2><label for="plan">الباقة</label><select id="plan">${plans.map((p) => `<option value="${p.id}" ${p.id === t.plan.id ? 'selected' : ''}>${esc(p.name)} (${fmt(p.price)})</option>`).join('')}</select>
      <label for="paid">ينتهي الاشتراك المدفوع</label><input type="date" id="paid" value="${date(t.paid_until)}">
      <label for="trial">تنتهي التجربة</label><input type="date" id="trial" value="${date(t.trial_ends)}">
      <label for="notes">ملاحظات داخلية</label><textarea id="notes">${esc(t.notes)}</textarea><div class="modal__foot"><button id="save" class="ghost">حفظ</button></div></div>
    <div class="cards-col"><div class="card"><h2>الاستهلاك والمحتوى</h2>${meter('ردود ذكية الشهر ده', u.ai_replies, lim.ai_replies ?? -1)}
      <div class="list"><div class="li"><span>المنتجات</span><b class="num">${t.counts.products}</b></div><div class="li"><span>الأوردرات</span><b class="num">${t.counts.orders}</b></div><div class="li"><span>المحادثات</span><b class="num">${t.counts.conversations}</b></div></div>
      ${t.counts.failed_jobs || t.counts.failed_messages ? `<div class="note bad">مهام فاشلة: ${t.counts.failed_jobs} · رسايل ما اتبعتتش: ${t.counts.failed_messages}</div>` : ''}</div>
    <div class="card"><h2>تسجيل دفعة</h2><div class="fields"><div><label for="pa">المبلغ</label><input id="pa" type="number"></div><div><label for="pm">الوسيلة</label><input id="pm" placeholder="InstaPay / فودافون كاش"></div><div><label for="pr">مرجع</label><input id="pr"></div><div><label for="pmo">عدد الشهور</label><input id="pmo" type="number" value="1" min="1"></div></div>
    <div class="hint">بيمدّد الاشتراك بعدد الشهور، وبيفعّل الحساب، وبيضبط الباقة المختارة فوق.</div><div class="modal__foot"><button id="pay" class="ghost">سجّل ومدّد</button></div></div></div>
  </div>
  ${t.payments.length ? section('المدفوعات', table('<th>التاريخ</th><th class="end">المبلغ</th><th>الوسيلة</th><th>المرجع</th><th class="end">الشهور</th><th>الفاتورة</th>', t.payments.map((p) => `<tr><td>${day(p.created_at)}</td><td class="end"><b>${fmt(p.amount)}</b> ${esc(p.currency)}${p.tax ? `<div class="sub">ضريبة ${fmt(p.tax)}</div>` : ''}</td><td>${esc(p.method)}</td><td>${esc(p.reference)}</td><td class="end" data-label="الشهور">${p.months}</td><td><a class="ghost small btn" href="/api/admin/payments/${p.id}/invoice" target="_blank" rel="noopener">${esc(p.invoice_no || 'فاتورة')}</a></td></tr>`), '')) : ''}
  ${section('المستخدمين', table('<th>الإيميل</th><th>الدور</th><th>آخر دخول</th><th></th>', t.users.map((x) => `<tr><td class="full"><bdi dir="ltr">${esc(x.email)}</bdi></td><td>${x.role === 'owner' ? 'مالك' : 'موظف'}${x.active ? '' : ' <span class="tag bad">معطّل</span>'}</td><td class="muted num" data-label="آخر دخول">${when(x.last_login)}</td><td class="full"><div class="actions"><button class="ghost small" data-pw="${x.id}">كلمة سر جديدة</button><button class="ghost small" data-tg="${x.id}" data-a="${x.active ? 0 : 1}">${x.active ? 'تعطيل' : 'تفعيل'}</button></div></td></tr>`), 'مفيش مستخدمين.'))}
  ${section('سجل الإجراءات', table('', t.audit.map((a) => `<tr><td class="muted num">${when(a.at)}</td><td>${esc(a.actor)}</td><td>${esc(a.action)}</td><td class="muted full" dir="auto">${esc(a.detail)}</td></tr>`), 'لسه مفيش إجراءات.'))}`;
  const toMs = (v) => (v ? new Date(v + 'T23:59:59').getTime() : null);
  $('#imp', el).onclick = () => impersonate(id);
  $('#save', el).onclick = async () => { await patch(`/admin/tenants/${id}`, { plan_id: Number($('#plan', el).value), paid_until: toMs($('#paid', el).value), trial_ends: toMs($('#trial', el).value), notes: $('#notes', el).value }); toast('اتحفظ'); tenantPage(el, id); };
  $('#susp', el).onclick = async () => { await patch(`/admin/tenants/${id}`, { status: t.raw_status === 'suspended' ? 'active' : 'suspended' }); tenantPage(el, id); };
  $('#rm', el).onclick = async () => { const c = prompt(`للحذف النهائي (كل بياناته هتتمسح) اكتب: ${t.slug}`); if (c) { await del(`/admin/tenants/${id}`, { confirm: c }); location.hash = '#/tenants'; } };
  $('#pay', el).onclick = async () => { await post(`/admin/tenants/${id}/payments`, { amount: Number($('#pa', el).value), method: $('#pm', el).value, reference: $('#pr', el).value, months: Number($('#pmo', el).value), plan_id: Number($('#plan', el).value) }); toast('اتسجّلت'); tenantPage(el, id); };
  $$('[data-pw]', el).forEach((b) => { b.onclick = async () => { const p = prompt('كلمة السر الجديدة (8+ حروف):'); if (p) { await post(`/admin/users/${b.dataset.pw}/password`, { password: p }); toast('اتغيّرت'); } }; });
  $$('[data-tg]', el).forEach((b) => { b.onclick = async () => { await patch(`/admin/users/${b.dataset.tg}`, { active: b.dataset.a === '1' }); tenantPage(el, id); }; });
}

/* ---------- الباقات ---------- */
pages.plans = async (el) => {
  const plans = await get('/admin/plans');
  const cap = (n) => (n < 0 ? 'بلا حد' : fmt(n));
  el.innerHTML = head('الباقات', { sub: 'في الحدود: -1 يعني بدون حد.', actions: '<button id="add">باقة جديدة</button>' })
  + table('<th>الباقة</th><th class="end">السعر في الشهر</th><th class="end">المنتجات</th><th class="end">ردود ذكية</th><th class="end">القنوات</th><th class="end">الموظفين</th><th class="end">المتاجر</th><th></th>', plans.map((p) => `<tr><td class="full"><b>${esc(p.name)}</b> <bdi class="sub mono">${esc(p.slug)}</bdi>${p.active ? '' : ' <span class="tag bad">متوقفة</span>'}${p.public ? '' : ' <span class="tag">مخفية</span>'}</td><td class="end" data-label="السعر"><b>${fmt(p.price)}</b> ${esc(p.currency)}</td><td class="end" data-label="المنتجات">${cap(p.limits.products)}</td><td class="end" data-label="ردود ذكية">${cap(p.limits.ai_replies)}</td><td class="end" data-label="القنوات">${cap(p.limits.channels)}</td><td class="end" data-label="الموظفين">${cap(p.limits.staff)}</td><td class="end" data-label="المتاجر">${p.tenants}</td><td class="end push"><button class="ghost small" data-e="${p.id}">تعديل</button></td></tr>`), 'مفيش باقات.');
  const edit = (p = { limits: { products: 100, ai_replies: 1000, channels: 3, staff: 2 }, features: { auto_sync: true, byok: false, instagram: true, whatsapp: true }, price: 0 }) => modal(p.id ? `تعديل باقة ${p.name}` : 'باقة جديدة', `<div class="fields"><div><label>الاسم</label><input id="pn" value="${esc(p.name)}"></div><div><label>المعرّف (slug)</label><input id="ps" dir="ltr" value="${esc(p.slug)}" ${p.id ? 'readonly' : ''}></div>
    <div><label>السعر / شهر</label><input id="pp" type="number" value="${p.price}"></div><div><label>أيام التجربة (0 = مدفوعة)</label><input id="pt" type="number" value="${p.trial_days || 0}"></div>
    <div><label>حد المنتجات</label><input id="l1" type="number" value="${p.limits.products}"></div><div><label>حد الردود الذكية / شهر</label><input id="l2" type="number" value="${p.limits.ai_replies}"></div>
    <div><label>عدد القنوات</label><input id="l3" type="number" value="${p.limits.channels}"></div><div><label>عدد الموظفين</label><input id="l4" type="number" value="${p.limits.staff}"></div></div>
    <label>وصف قصير</label><input id="pd" value="${esc(p.description)}">
    <label class="chk"><input type="checkbox" id="f1" ${p.features.auto_sync ? 'checked' : ''}> مزامنة تلقائية للشيت</label><label class="chk"><input type="checkbox" id="f2" ${p.features.byok ? 'checked' : ''}> مفتاح Claude خاص بالعميل (BYOK)</label>
    <label class="chk"><input type="checkbox" id="f3" ${p.features.instagram !== false ? 'checked' : ''}> إنستجرام</label><label class="chk"><input type="checkbox" id="f4" ${p.features.whatsapp !== false ? 'checked' : ''}> واتساب</label>
    <label class="chk"><input type="checkbox" id="pub" ${p.public === 0 ? '' : 'checked'}> ظاهرة للعملاء</label><label class="chk"><input type="checkbox" id="act" ${p.active === 0 ? '' : 'checked'}> متاحة</label>`, {
    onSave: async (m) => { const v = (i) => $(i, m.el); const body = { name: v('#pn').value, slug: v('#ps').value, price: Number(v('#pp').value), trial_days: Number(v('#pt').value), description: v('#pd').value, sort: p.sort || plans.length + 1, limits: { products: Number(v('#l1').value), ai_replies: Number(v('#l2').value), channels: Number(v('#l3').value), staff: Number(v('#l4').value) }, features: { auto_sync: v('#f1').checked, byok: v('#f2').checked, instagram: v('#f3').checked, whatsapp: v('#f4').checked }, public: v('#pub').checked, active: v('#act').checked }; p.id ? await put(`/admin/plans/${p.id}`, body) : await post('/admin/plans', body); pages.plans(el); } });
  $('#add', el).onclick = () => edit(); $$('[data-e]', el).forEach((b) => { b.onclick = () => edit(plans.find((p) => p.id == b.dataset.e)); });
};

/* ---------- إعدادات المنصة ---------- */
// [المعرّف، الاسم، حقل المفتاح، شكل المفتاح، ملاحظة]
const AI_PROVIDERS = [
  ['anthropic', 'Claude', 'api_key', 'sk-ant-...', 'المفتاح من console.anthropic.com'],
  ['gemini', 'Gemini', 'gemini_api_key', '', 'المفتاح من Google AI Studio (aistudio.google.com).'],
  ['commandcode', 'Command Code', 'commandcode_api_key', '', 'استخدام الـ API محتاج باقة أو رصيد في حسابك على commandcode.ai.'],
  ['opencode', 'OpenCode', 'opencode_api_key', '', 'مفتاح من OpenCode Console برصيد (الدفع حسب الاستخدام). عندك اشتراك Go؟ استخدم OpenCode Go بدل ده. هيدر x-opencode-session بيتبعت لوحده.'],
  ['opencodego', 'OpenCode Go', 'opencodego_api_key', '', 'مفتاح اشتراك OpenCode Go (Go / Go Plus / Go Teams). الطلبات بتروح على /inference/go وبيتبعت معاها هيدر x-opencode-session ثابت لكل محادثة، وهو شرط الباقة.'],
];
const aiOf = (p) => (p === 'auto' ? 'anthropic' : p);
pages.settings = async (el) => {
  const s = await get('/admin/settings'); const plans = await get('/admin/plans'); const ai = s.ai; const st = s.ai_status;
  const group = (title, hint, body) => `<section class="fgroup"><div class="fgroup__about"><h2>${title}</h2>${hint ? `<div class="hint">${hint}</div>` : ''}</div><div class="fgroup__fields">${body}</div></section>`;
  el.innerHTML = head('إعدادات المنصة', { sub: 'الإعدادات المشتركة لكل المتاجر.' })
  + group('الذكاء الاصطناعي', `مشترك لكل المتاجر. الحالة الحالية: <b>${st.provider === 'mock' ? 'تجريبي (مفيش مفتاح)' : `${esc(st.label)} (<bdi>${esc(st.model)}</bdi>)`}</b>. العملاء ما بيشوفوش المفتاح ولا الموديل.`,
    `<label for="a_p">المشغّل</label><select id="a_p">${[['auto', 'تلقائي (Claude)'], ...AI_PROVIDERS, ['mock', 'تجريبي']].map(([id, name]) => `<option value="${id}" ${ai.provider === id ? 'selected' : ''}>${name}</option>`).join('')}</select>
    ${AI_PROVIDERS.map(([id, name, f, ph, note]) => `<div data-ai="${id}"><label for="a_k_${id}">مفتاح ${name} (API Key)</label><input id="a_k_${id}" type="password" dir="ltr" autocomplete="new-password" value="${ai[f] === '__set__' ? '__set__' : ''}" placeholder="${ai[f] === '__set__' ? 'محفوظ' : ph}"><div class="hint">${note}</div></div>`).join('')}
    <div id="a_mw"><label for="a_m">الموديل</label><div class="row"><input id="a_m" dir="ltr" value="${esc(ai.model)}" style="flex:1"><button type="button" class="ghost" id="a_f">هات الموديلات</button></div><select id="a_ml" dir="ltr" aria-label="قايمة الموديلات" hidden></select><div style="margin-top:8px"><button type="button" class="ghost" id="a_test">جرّب الرد</button><div class="hint" id="a_res" role="status" dir="auto">بيبعت رسالة صغيرة بالمشغّل والمفتاح والموديل اللي فوق، من غير حفظ.</div></div></div>
    <div class="fields"><div><label for="a_t">أقصى طول رد (tokens)</label><input id="a_t" type="number" value="${ai.max_tokens}"></div><div><label for="a_o">مهلة الرد (ms)</label><input id="a_o" type="number" value="${ai.timeout_ms}"></div></div>
    <label class="chk"><input type="checkbox" id="a_mock" ${ai.allow_mock ? 'checked' : ''}> اسمح بالوضع التجريبي في الإنتاج (مش مفضّل: بيرد برد مبسّط على عملاء حقيقيين)</label>`)
  + group('الفواتير وفترة السماح', 'بتتحكم في فواتير الاشتراكات والضريبة، وعدد الأيام بعد انتهاء الاشتراك قبل ما البوت يقف.', `<div class="fields"><div><label for="b_g">أيام السماح بعد انتهاء الاشتراك</label><input id="b_g" type="number" min="0" value="${s.billing?.grace_days ?? 3}"></div><div><label for="b_t">الضريبة على الاشتراك (%)</label><input id="b_t" type="number" min="0" step="any" value="${s.billing?.tax_percent ?? 0}"></div><div><label for="b_p">بداية رقم الفاتورة</label><input id="b_p" dir="ltr" value="${esc(s.billing?.invoice_prefix || 'INV-')}"></div><div><label for="b_n">رقم الفاتورة الجاي</label><input id="b_n" type="number" value="${s.billing?.next_invoice ?? 1001}"></div></div><div class="hint">أيام الاحتفاظ ببيانات العملاء على مستوى المنصة (0 = بدون حذف) — كل متجر يقدر يعدّلها من إعداداته كمان.</div><div class="fields"><div><label for="b_r">الاحتفاظ بالبيانات (أيام)</label><input id="b_r" type="number" min="0" value="${s.data?.retention_days ?? 0}"></div></div>`)
  + group('المراقبة والتنبيهات', 'فحص دوري للطابور والرسائل الفاشلة والذكاء الاصطناعي والقرص. التنبيهات بتوصل تليجرام + جرس الإدارة.', `<div class="fields"><div><label for="mo_e">المراقبة شغالة</label><label class="chk"><input type="checkbox" id="mo_e" ${s.monitor?.enabled !== false ? 'checked' : ''}> مفعّلة</label></div><div><label for="mo_i">كل كام دقيقة</label><input id="mo_i" type="number" min="1" value="${s.monitor?.interval_min ?? 5}"></div>
    <div><label for="mo_t">Telegram Bot Token</label><input id="mo_t" type="password" dir="ltr" autocomplete="new-password" value="${s.monitor?.telegram_bot_token === '__set__' ? '__set__' : ''}" placeholder="${s.monitor?.telegram_bot_token === '__set__' ? 'محفوظ' : ''}"></div><div><label for="mo_c">Telegram Chat ID</label><input id="mo_c" dir="ltr" value="${esc(s.monitor?.telegram_chat_id || '')}"></div>
    <div><label for="mo_p">Ping URL (healthchecks.io اختياري)</label><input id="mo_p" dir="ltr" value="${esc(s.monitor?.ping_url || '')}"></div><div><label for="mo_q">تنبيه لو الطابور اتأخر (دقايق)</label><input id="mo_q" type="number" value="${s.monitor?.queue_minutes ?? 15}"></div>
    <div><label for="mo_j">حد المهام الفاشلة</label><input id="mo_j" type="number" value="${s.monitor?.failed_jobs ?? 5}"></div><div><label for="mo_m">حد الرسائل الفاشلة</label><input id="mo_m" type="number" value="${s.monitor?.failed_messages ?? 5}"></div>
    <div><label for="mo_d">حد القرص %</label><input id="mo_d" type="number" value="${s.monitor?.disk_percent ?? 90}"></div><div><label for="mo_r">حد الأخطاء/ساعة</label><input id="mo_r" type="number" value="${s.monitor?.error_alerts_per_hour ?? 20}"></div></div>
    <div class="actions"><button type="button" class="ghost" id="mo_test">جرّب تنبيه تليجرام</button><button type="button" class="ghost" id="mo_run">شغّل فحص دلوقتي</button></div><p class="hint" id="mo_out" role="status"></p>`)
  + group('الربط المركزي مع ميتا', 'تطبيق ميتا واحد للمنصة كلها، والعميل بيربط بزرار واحد من غير ما يعمل تطبيق. محتاج تطبيق معتمد (Tech Provider و App Review). من غير القيم دي العملاء بيستخدموا الربط اليدوي.',
    `<div class="fields two"><div><label for="m_i">App ID</label><input id="m_i" dir="ltr" value="${esc(s.meta.app_id)}"></div><div><label for="m_s">App Secret</label><input id="m_s" type="password" dir="ltr" autocomplete="new-password" value="${s.meta.app_secret === '__set__' ? '__set__' : ''}" placeholder="${s.meta.app_secret === '__set__' ? 'محفوظ' : ''}"></div>
    <div><label for="m_w">Config ID لواتساب (Embedded Signup)</label><input id="m_w" dir="ltr" value="${esc(s.meta.config_id_whatsapp)}"></div><div><label for="m_m">Config ID لماسنجر وإنستجرام</label><input id="m_m" dir="ltr" value="${esc(s.meta.config_id_messenger)}"></div></div>
    <label>Callback URL للـ Webhook (حطه مرة واحدة في تطبيق ميتا)</label><input readonly dir="ltr" value="${esc((s.public_url || location.origin).replace(/\/$/, ''))}/webhooks/meta" onclick="this.select()"><label>Verify Token</label><input readonly dir="ltr" value="${esc(s.meta.verify_code)}" onclick="this.select()">
    <div class="hint">لو واتساب في تطبيقك متوصل بنظام تاني، ما تغيرش الـ Callback URL بتاعه: البوت بيبعت لميتا عنوانه مع كل حساب واتساب بيتربط (محتاج الرابط العام https تحت).</div>`)
  + group('التسجيل والعلامة', '', `<div class="fields"><div><label for="b_n">اسم المنصة</label><input id="b_n" value="${esc(s.brand.name)}"></div><div><label for="s_p">الباقة الافتراضية للتسجيل</label><select id="s_p">${plans.map((p) => `<option value="${esc(p.slug)}" ${p.slug === s.signup.default_plan ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div></div>
    <label class="chk"><input type="checkbox" id="s_o" ${s.signup.open ? 'checked' : ''}> التسجيل الذاتي مفتوح</label>
    <label for="pu">الرابط العام للمنصة (https)</label><input id="pu" dir="ltr" value="${esc(s.public_url)}" placeholder="https://"><div class="hint">بيستخدم في صور المنتجات وروابط الـ webhook.</div>`)
  + group('الدعم والدفع', 'بيظهروا للعميل في صفحة الاشتراك.', `<div class="fields"><div><label for="su_e">إيميل الدعم</label><input id="su_e" dir="ltr" value="${esc(s.support.email)}"></div><div><label for="su_w">واتساب الدعم</label><input id="su_w" dir="ltr" value="${esc(s.support.whatsapp)}"></div></div>
    <label for="pi">تعليمات الدفع</label><textarea id="pi" placeholder="تحويل InstaPay على ... أو فودافون كاش ...">${esc(s.payment_instructions)}</textarea>`)
  + group('إعلان لكل العملاء', '', `<label for="an_t">النص (فاضي = بدون إعلان)</label><input id="an_t" value="${esc(s.announcement.text)}"><label for="an_l">النوع</label><select id="an_l"><option value="info" ${s.announcement.level === 'info' ? 'selected' : ''}>معلومة</option><option value="warn" ${s.announcement.level === 'warn' ? 'selected' : ''}>تحذير</option></select>`)
  + '<div class="savebar"><button id="save">حفظ الإعدادات</button></div>';
  const showProvider = () => {
    const p = aiOf($('#a_p', el).value);
    $$('[data-ai]', el).forEach((d) => { d.hidden = d.dataset.ai !== p; });
    $('#a_mw', el).hidden = p === 'mock';
    $('#a_ml', el).hidden = true;
  };
  $('#a_p', el).onchange = () => {
    const p = aiOf($('#a_p', el).value);
    // كل مزود له أسماء موديلات مختلفة: رجّع المحفوظ لو هو نفس المزود، وإلا اختار من جديد
    if (p !== 'mock') $('#a_m', el).value = p === aiOf(ai.provider) ? ai.model : (ai.models?.[p] || (p === 'anthropic' ? 'claude-sonnet-5-5' : ''));
    showProvider();
    $('#a_res', el).textContent = '';
  };
  $('#a_ml', el).onchange = (e) => { if (e.target.value) $('#a_m', el).value = e.target.value; };
  $('#a_f', el).onclick = async () => {
    const provider = aiOf($('#a_p', el).value); const btn = $('#a_f', el);
    btn.disabled = true;
    try {
      const { models } = await post('/admin/ai/models', { provider, api_key: $(`#a_k_${provider}`, el).value });
      if (aiOf($('#a_p', el).value) !== provider) return; // المشغّل اتغيّر أثناء التحميل
      const cur = $('#a_m', el).value; const list = $('#a_ml', el);
      const opts = (arr) => arr.map((m) => `<option value="${esc(m.id)}" ${m.id === cur ? 'selected' : ''}>${esc(m.name)} — ${esc(m.id)}${m.free ? ' (مجاني)' : ''}</option>`).join('');
      const free = models.filter((m) => m.free); const paid = models.filter((m) => !m.free);
      list.innerHTML = `<option value="">اختار موديل (${models.length}${free.length ? `، فيهم ${free.length} مجاني` : ''})</option>`
        + (free.length ? `<optgroup label="مجاني">${opts(free)}</optgroup>` : '')
        + (paid.length ? `<optgroup label="مدفوع">${opts(paid)}</optgroup>` : '');
      list.hidden = false;
    } finally { btn.disabled = false; }
  };
  $('#a_test', el).onclick = async () => {
    const provider = aiOf($('#a_p', el).value); const btn = $('#a_test', el); const out = $('#a_res', el);
    btn.disabled = true; out.textContent = 'بنجرّب...';
    try {
      const { reply } = await post('/admin/ai/test', { provider, api_key: $(`#a_k_${provider}`, el).value, model: $('#a_m', el).value });
      out.textContent = `شغال ✓ رد الموديل: ${reply}`;
    } catch (e) { out.textContent = `ما اشتغلش: ${e.message}`; }
    finally { btn.disabled = false; }
  };
  showProvider();
  $('#mo_test', el).onclick = async () => {
    const out = $('#mo_out', el); out.textContent = 'بنجرّب...';
    try { await post('/admin/monitor/test'); out.textContent = 'وصل التنبيه على تليجرام ✓'; } catch (e) { out.textContent = `ما وصلش: ${e.message}`; }
  };
  $('#mo_run', el).onclick = async () => {
    const out = $('#mo_out', el); out.textContent = 'بنفحص...';
    try { const r = await post('/admin/monitor/run', { force: true }); out.textContent = r.issues?.length ? `فيه ${r.issues.length} مشكلة — شوف صفحة صحة النظام` : 'كله تمام ✓'; } catch (e) { out.textContent = e.message; }
  };
  $('#save', el).onclick = async () => {
    const v = (i) => $(i, el);
    const keys = Object.fromEntries(AI_PROVIDERS.map(([id, , f]) => [f, v(`#a_k_${id}`).value.trim()]).filter(([, k]) => k && k !== '__set__'));
    await put('/admin/settings', { ai: { provider: v('#a_p').value, model: v('#a_m').value.trim(), ...keys, max_tokens: Number(v('#a_t').value), timeout_ms: Number(v('#a_o').value), allow_mock: v('#a_mock').checked },
      billing: { grace_days: Number(v('#b_g').value), tax_percent: Number(v('#b_t').value), invoice_prefix: v('#b_p').value.trim(), next_invoice: Number(v('#b_n').value) }, data: { retention_days: Number(v('#b_r').value) },
      monitor: { enabled: v('#mo_e').checked, interval_min: Number(v('#mo_i').value), ...(v('#mo_t').value && v('#mo_t').value !== '__set__' ? { telegram_bot_token: v('#mo_t').value.trim() } : {}), telegram_chat_id: v('#mo_c').value.trim(), ping_url: v('#mo_p').value.trim(), queue_minutes: Number(v('#mo_q').value), failed_jobs: Number(v('#mo_j').value), failed_messages: Number(v('#mo_m').value), disk_percent: Number(v('#mo_d').value), error_alerts_per_hour: Number(v('#mo_r').value) },
      meta: { app_id: v('#m_i').value.trim(), ...(v('#m_s').value && v('#m_s').value !== '__set__' ? { app_secret: v('#m_s').value.trim() } : {}), config_id_whatsapp: v('#m_w').value.trim(), config_id_messenger: v('#m_m').value.trim() },
      brand: { name: v('#b_n').value }, signup: { open: v('#s_o').checked, default_plan: v('#s_p').value }, public_url: v('#pu').value.trim(), support: { email: v('#su_e').value, whatsapp: v('#su_w').value }, payment_instructions: v('#pi').value, announcement: { text: v('#an_t').value, level: v('#an_l').value } });
    toast('اتحفظ'); pages.settings(el);
  };
};

/* ---------- سجلات وتدقيق وصحة وأدمنز ---------- */
pages.logs = async (el) => {
  let level = '';
  const load = async () => {
    const [logs, audit] = await Promise.all([get(`/admin/logs${level ? `?level=${level}` : ''}`), get('/admin/audit')]);
    el.innerHTML = head('السجلات', { sub: 'أخطاء النظام وإجراءات الإدارة.', actions: `<select id="lv" aria-label="المستوى"><option value="">كل المستويات</option><option value="error" ${level === 'error' ? 'selected' : ''}>أخطاء فقط</option><option value="warn" ${level === 'warn' ? 'selected' : ''}>تحذيرات</option></select>` })
    + section('أخطاء النظام', table('<th>الوقت</th><th>المتجر</th><th>المستوى</th><th>المصدر</th><th>الرسالة</th>', logs.map((l) => `<tr><td class="muted num">${when(l.created_at)}</td><td>${esc(l.tenant_name || '—')}</td><td><span class="tag ${l.level === 'error' ? 'bad' : 'warn'}">${esc(l.level)}</span></td><td>${esc(l.scope)}</td><td class="full" dir="auto">${esc(l.message)}</td></tr>`), 'مفيش أخطاء.'))
    + section('سجل إجراءات الإدارة', table('<th>الوقت</th><th>بواسطة</th><th>المتجر</th><th>الإجراء</th><th>تفاصيل</th>', audit.map((a) => `<tr><td class="muted num">${when(a.at)}</td><td>${esc(a.actor)}</td><td>${esc(a.tenant_name || '')}</td><td>${esc(a.action)}</td><td class="muted full" dir="auto">${esc(a.detail)}</td></tr>`), 'لسه مفيش إجراءات.'));
    $('#lv', el).onchange = (e) => { level = e.target.value; load(); };
  };
  await load();
};
pages.health = async (el) => {
  const [h, mon] = await Promise.all([get('/admin/health'), get('/admin/monitor')]);
  const mock = h.ai.provider === 'mock';
  const st = mon.status;
  const issues = st?.issues || [];
  el.innerHTML = head('صحة النظام', { sub: mock ? 'البوت شغال في الوضع التجريبي.' : `الذكاء الاصطناعي: <b>${esc(h.ai.label)}</b> (<bdi>${esc(h.ai.model)}</bdi>)` })
  + (mock ? '<div class="note bad">مفيش مفتاح ذكاء اصطناعي: ضيفه من إعدادات المنصة، وإلا البوت مش هيرد على العملاء في الإنتاج.</div>' : '')
  + (h.public_url ? '' : '<div class="note warn">الرابط العام للمنصة مش مضبوط (من إعدادات المنصة): صور المنتجات وروابط الـ webhook محتاجينه.</div>')
  + `<div class="kpis" style="--cols:3;--cols-m:3">
    ${kpi('رسايل في الطابور', h.queue_pending)}
    ${kpi('مهام فاشلة', h.failed_jobs)}
    ${kpi('رسايل ما اتبعتتش', h.failed_messages)}
    ${kpi('ذاكرة السيرفر (MB)', h.memory_mb)}
    ${kpi('حجم قواعد المتاجر (MB)', h.tenants_db_mb)}
    ${kpi('دقايق التشغيل', Math.round(h.uptime_s / 60))}</div>
  <section class="section"><div class="cardhead"><h2>المراقبة التلقائية</h2><div class="actions"><button class="ghost small" id="mrun">فحص دلوقتي</button><button class="ghost small" id="mtest">جرّب تليجرام</button></div></div>
    <div class="card"><div class="list">
      <div class="li"><span>آخر فحص</span><b>${st?.at ? when(st.at) : 'لسه ما اشتغلتش'}</b></div>
      <div class="li"><span>القرص</span><b class="num">${st ? `${st.disk.used_pct}% (فاضي ${st.disk.free_gb}GB)` : '—'}</b></div>
      <div class="li"><span>ذكاء اصطناعي</span><b>${st?.ai?.key_set ? `مفتاح موجود (${esc(st.ai.provider)})` : 'مفيش مفتاح'}</b></div>
      <div class="li"><span>أخطاء آخر ساعة</span><b class="num">${st?.errors_hour ?? '—'}</b></div>
    </div>
    ${issues.length ? `<div class="note bad"><b>${issues.length} مشكلة:</b> ${issues.map((i) => esc(i.message)).join(' · ')}</div>` : '<div class="note">مفيش مشاكل حاليًا.</div>'}
    <p class="hint" id="mout" role="status"></p></div>
    ${mon.events?.length ? `<div class="tablebox section">${table('<th>الوقت</th><th>المستوى</th><th>التنبيه</th>', mon.events.slice(0, 12).map((e) => `<tr><td class="muted num">${when(e.created_at)}</td><td><span class="tag ${e.level === 'critical' ? 'bad' : e.level === 'warn' ? 'warn' : ''}">${esc(e.level)}</span></td><td class="full" dir="auto">${esc(e.message)}</td></tr>`), '')}</div>` : ''}
  </section>`;
  $('#mrun', el).onclick = async () => { $('#mout', el).textContent = 'بنفحص...'; try { const r = await post('/admin/monitor/run', { force: true }); toast(r.issues.length ? `${r.issues.length} مشكلة` : 'كله تمام'); pages.health(el); } catch (e) { $('#mout', el).textContent = e.message; } };
  $('#mtest', el).onclick = async () => { try { await post('/admin/monitor/test'); toast('وصل التنبيه على تليجرام'); } catch (e) { toast(e.message, true); } };
};
pages.admins = async (el) => {
  const a = await get('/admin/admins');
  el.innerHTML = head('المديرون', { sub: 'اللي معاهم صلاحية على المنصة كلها.', actions: '<button id="add">مدير جديد</button>' })
  + table('<th>الإيميل</th><th>الاسم</th><th>آخر دخول</th>', a.map((u) => `<tr><td class="full"><bdi dir="ltr">${esc(u.email)}</bdi></td><td>${esc(u.name)}</td><td class="muted num" data-label="آخر دخول">${when(u.last_login)}</td></tr>`), 'مفيش.')
  + '<div class="card section" style="max-width:520px"><h2>كلمة سري</h2><label for="pw0">الحالية</label><input type="password" id="pw0" autocomplete="current-password"><label for="pw1">الجديدة (8 حروف على الأقل)</label><input type="password" id="pw1" autocomplete="new-password"><div class="modal__foot"><button id="chpw" class="ghost">تغيير</button></div></div>';
  $('#add', el).onclick = () => modal('مدير جديد', `<label>الإيميل</label><input id="e" dir="ltr"><label>الاسم</label><input id="n"><label>كلمة السر (8 حروف على الأقل)</label><input id="p" dir="ltr">`, { onSave: async (m) => { await post('/admin/admins', { email: $('#e', m.el).value, name: $('#n', m.el).value, password: $('#p', m.el).value }); pages.admins(el); } });
  $('#chpw', el).onclick = async () => { await post('/auth/change-password', { current: $('#pw0', el).value, password: $('#pw1', el).value }); toast('اتغيّرت'); };
};

/* ---------- الإطار ---------- */
const NAV = [['home', 'نظرة عامة', 'home'], ['tenants', 'المتاجر', 'stores'], ['plans', 'الباقات', 'billing'], ['settings', 'إعدادات المنصة', 'settings'], ['logs', 'السجلات', 'logs'], ['health', 'صحة النظام', 'health'], ['admins', 'المديرون', 'admins']];
function drawNav() {
  $('#nav').innerHTML = `<div class="brand">${MARK}<span><b>إدارة المنصة</b><small>Instinct Messenger</small></span></div>${NAV.map(([k, l, i]) => `<a href="#/${k}" ${currentPage === k ? 'aria-current="page"' : ''}>${icon(i)}${l}</a>`).join('')}<div class="foot"><div class="who" dir="ltr">${esc(ME.user.email)}</div><a href="#" id="logout">${icon('logout')}تسجيل خروج</a></div>`;
  $('#screen-name').textContent = NAV.find((n) => n[0] === currentPage)?.[1] || 'إدارة المنصة';
  $('#logout').onclick = async (e) => { e.preventDefault(); await post('/auth/logout'); location.hash = '#/'; auth(); };
}
async function route() {
  const [, page = 'home', arg] = location.hash.split('/');
  if (!pages[page]) return (location.hash = '#/home');
  currentPage = page; drawNav();
  const el = $('#main'); el.innerHTML = '<div class="empty" role="status">جاري التحميل...</div>';
  try { await pages[page](el, arg); } catch (e) { el.innerHTML = `<div class="note bad" role="alert">حصل خطأ: ${esc(e.message)}</div>`; }
}
async function shell() {
  const st = await fetch('/api/auth/status').then((r) => r.json());
  ME = { user: { email: st.email || 'admin' } };
  $('#app').innerHTML = shellHtml(); bindShell();
  route();
}
async function auth() {
  const st = await fetch('/api/auth/status').then((r) => r.json());
  if (st.authed && st.role === 'superadmin') return shell();
  if (st.authed) { location.href = '/app/'; return; }
  const setup = st.setup_needed;
  $('#app').innerHTML = `<div class="auth auth--single"><main class="form"><form id="f" novalidate><div class="brand">${MARK}<span><b>Instinct Messenger</b></span></div>
    <h1>${setup ? 'إعداد أول مدير' : 'دخول المدير'}</h1><p class="muted">المتاجر والباقات والاشتراكات والإعدادات المشتركة.</p>
    ${setup ? '<label for="cd">كود الإعداد (ظاهر في سجل السيرفر)</label><input id="cd" dir="ltr" autocomplete="off">' : ''}
    <label for="em">الإيميل</label><input id="em" type="email" dir="ltr" autocomplete="email"><label for="pw">كلمة السر</label><input id="pw" type="password" autocomplete="${setup ? 'new-password' : 'current-password'}">
    <p class="err" id="err" role="alert"></p><button class="primary" id="go" type="submit">${setup ? 'إنشاء ودخول' : 'دخول'}</button></form></main></div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); $('#err').textContent = '';
    try {
      const r = await post(setup ? '/auth/setup-admin' : '/auth/login', { email: $('#em').value, password: $('#pw').value, code: $('#cd')?.value });
      if (r.home && !r.home.startsWith('/admin')) { location.href = r.home; return; }
      shell();
    } catch (err) { $('#err').textContent = err.message; }
  };
}
window.addEventListener('hashchange', () => { if ($('#main')) route(); });
setUnauthorizedHandler(() => auth());
auth();
