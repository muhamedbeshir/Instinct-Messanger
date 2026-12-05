/* أدوات واجهة مشتركة بين لوحة العميل ولوحة الإدارة (بدون مكتبات خارجية) */
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US');
export const when = (t) => (t ? new Date(t).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) : '—');
export const day = (t) => (t ? new Date(t).toLocaleDateString('ar-EG', { dateStyle: 'medium' }) : '—');
export const CH = { messenger: 'ماسنجر', instagram: 'إنستجرام', whatsapp: 'واتساب', simulator: 'تجربة' };

export function toast(msg, bad = false) {
  let box = $('#toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); document.body.append(box); }
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  box.append(t); setTimeout(() => t.remove(), bad ? 6000 : 3500);
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export async function api(method, path, body, raw) {
  const opt = { method, headers: {}, credentials: 'same-origin' };
  if (raw) opt.body = raw; else if (body !== undefined) { opt.headers['content-type'] = 'application/json'; opt.body = JSON.stringify(body); }
  const res = await fetch('/api' + path, opt);
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (res.status === 401 && !path.startsWith('/auth/')) { onUnauthorized(); throw new Error('سجّل الدخول'); }
  if (!res.ok) { const e = new Error(data?.error || `خطأ ${res.status}`); e.status = res.status; e.code = data?.code; if (!e.silent) toast(e.message, true); throw e; }
  return data;
}
export const get = (p) => api('GET', p);
export const post = (p, b) => api('POST', p, b ?? {});
export const put = (p, b) => api('PUT', p, b);
export const patch = (p, b) => api('PATCH', p, b);
export const del = (p, b) => api('DELETE', p, b ?? {});

/* ---------- أيقونات الواجهة (خط رفيع 16px) وعلامة المنتج ---------- */
const ICONS = {
  home: 'M2.5 7 8 2.5 13.5 7v6a.5.5 0 0 1-.5.5H9.8V9.8H6.2v3.7H3a.5.5 0 0 1-.5-.5Z',
  orders: 'M3.5 2.5h9v11l-1.8-1.2-1.8 1.2L8 12.3l-.9.7-1.8-1.2-1.8 1.2ZM5.8 5.5h4.4M5.8 8h4.4',
  chats: 'M2.5 3.5h11v8h-6L4.5 14v-2.5h-2Z',
  campaigns: 'M2.5 7.5 13.5 2.5 9.5 13.5 7.5 8.5ZM7.5 8.5l6-6',
  products: 'M8 1.8 13.8 5v6L8 14.2 2.2 11V5ZM2.4 5.1 8 8.2l5.6-3.1M8 8.2v5.8',
  categories: 'M2.5 2.5h4.2v4.2H2.5ZM9.3 2.5h4.2v4.2H9.3ZM2.5 9.3h4.2v4.2H2.5ZM9.3 9.3h4.2v4.2H9.3Z',
  import: 'M8 2v8M4.8 7 8 10.2 11.2 7M2.8 10.5v3h10.4v-3',
  shipping: 'M1.8 4h7.7v7H1.8ZM9.5 6.5H12l2.2 2.4V11H9.5M4.4 13a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4ZM11.6 13a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4Z',
  sim: 'M5 3.2 13 8l-8 4.8Z',
  persona: 'M3 13.5V11l7.6-7.6 2.5 2.5L5.5 13.5ZM9.2 4.8l2.5 2.5',
  behavior: 'M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6M10 6a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM6 13a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
  discounts: 'M3.5 12.5l9-9M4.8 6.3a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM11.2 12.7a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
  knowledge: 'M2.5 3h3.8c1 0 1.7.7 1.7 1.7V13c0-.8-.7-1.3-1.5-1.3h-4ZM13.5 3H9.7C8.7 3 8 3.7 8 4.7V13c0-.8.7-1.3 1.5-1.3h4Z',
  channels: 'M6.5 9.5l3-3M7.2 4.6l1.3-1.3a2.9 2.9 0 0 1 4.1 4.1l-1.3 1.3M8.8 11.4l-1.3 1.3a2.9 2.9 0 0 1-4.1-4.1l1.3-1.3',
  settings: 'M8 10.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6 5 5M11 11l1.4 1.4M12.4 3.6 11 5M5 11l-1.4 1.4',
  team: 'M6 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM1.8 13.5c.3-2.4 2-3.8 4.2-3.8s3.9 1.4 4.2 3.8M10.8 7.3a2.2 2.2 0 0 0 0-4.4M12.3 9.9c1.2.6 1.8 1.8 2 3.6',
  billing: 'M2 4h12v8.5H2ZM2 6.8h12M4.5 10h2.5',
  health: 'M1.8 8.5h2.700L6.200 3.500l3.100 9 1.800-4h3.100',
  account: 'M8 7.800a2.700 2.700 0 1 0 0-5.400 2.700 2.700 0 0 0 0 5.400ZM3 13.800c.4-2.600 2.400-4 5-4s4.600 1.400 5 4',
  logout: 'M9.500 2.500h3.500v11H9.500M2.500 8h7.500M5.500 5 2.500 8l3 3',
  close: 'M4 4l8 8M12 4l-8 8',
  check: 'M3.500 8.500l3 3 6-7',
  back: 'M6 3l5 5-5 5',
  stores: 'M2.500 6.500 3.500 2.800h9l1 3.700c0 1-.8 1.700-1.800 1.700s-1.800-.7-1.800-1.700c0 1-.9 1.700-1.9 1.700s-1.900-.7-1.9-1.700c0 1-.8 1.700-1.800 1.700s-1.800-.7-1.800-1.7ZM3.500 8.200v5h9v-5',
  logs: 'M4 2.500h8v11H4ZM6.200 5.500h3.600M6.200 8h3.600M6.200 10.500h2',
  admins: 'M8 1.800 13 3.800v4c0 3.200-2 5.400-5 6.400-3-1-5-3.200-5-6.400v-4Z',
};
export const icon = (name) => `<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="${ICONS[name] || ''}"/></svg>`;
/** علامة المنتج: فقاعة محادثة جواها علامة "الأوردر اتسجل" */
export const MARK = '<svg class="mark" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><path d="M6 3h20a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H15l-8 5v-5H6a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Z" fill="#141517"/><path d="m10 14.5 4.200 4.200L22.500 10" fill="none" stroke="#7db0ff" stroke-width="3.200" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export const chIcon = (ch) => (['messenger', 'instagram', 'whatsapp'].includes(ch) ? `<img class="chico" src="/assets/icons/${ch}.svg" alt="">` : icon('sim'));
export const channel = (ch) => `<span class="channel">${chIcon(ch)}${esc(CH[ch] || ch)}</span>`;

/** رأس الشاشة: عنوان واحد (h1) وتحته سطر بيقول الخلاصة. title و sub بيتبعتوا HTML آمن */
export function head(title, { sub = '', actions = '', back = '' } = {}) {
  return `<header class="pagehead"><div>${back}<h1>${title}</h1>${sub ? `<p class="lead">${sub}</p>` : ''}</div>${actions ? `<div class="actions">${actions}</div>` : ''}</header>`;
}

/* ---------- هيكل الشاشة: قائمة جانبية، وعلى الموبايل زرار يفتحها بملء الشاشة ---------- */
export function shellHtml() {
  return `<a class="skip-link" href="#main">تخطي للمحتوى</a><div class="layout"><header class="topbar"><span class="screen">${MARK}<span id="screen-name"></span></span><button type="button" class="ghost" id="menu" aria-expanded="false" aria-controls="nav">القائمة</button></header><nav class="side" id="nav" aria-label="القائمة الرئيسية"></nav><div class="column"><div id="banners"></div><main id="main" tabindex="-1"></main></div></div>`;
}
export function bindShell() {
  const layout = $('.layout'); const btn = $('#menu');
  const set = (open) => { layout.classList.toggle('menu-open', open); btn.setAttribute('aria-expanded', String(open)); btn.textContent = open ? 'إغلاق' : 'القائمة'; $('.column', layout).inert = open; };
  btn.onclick = () => set(!layout.classList.contains('menu-open'));
  $('#nav').addEventListener('click', (e) => { if (e.target.closest('a')) set(false); });
  window.addEventListener('hashchange', () => { if (layout.isConnected) set(false); });
  layout.addEventListener('keydown', (e) => { if (e.key === 'Escape' && layout.classList.contains('menu-open')) { set(false); btn.focus(); } });
  window.matchMedia('(min-width: 901px)').addEventListener('change', (e) => { if (e.matches && layout.isConnected) set(false); });
  $('.skip-link').onclick = (e) => { e.preventDefault(); $('#main').focus(); };
}

/* ---------- رسم أعمدة بسيط ---------- */
function niceMax(v) { if (v <= 0) return 4; const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 4, 5, 10].map((m) => m * p).find((x) => x >= v); }
/** points: [{ label, value, title, today }] و summary جملة بتوصف الرسم لقارئ الشاشة */
export function columnChart(points, summary) {
  const max = niceMax(Math.max(0, ...points.map((p) => p.value)));
  const cls = (p) => (p.today ? ' today' : '');
  return `<div class="chart" role="img" aria-label="${esc(summary)}"><div class="chart__y" aria-hidden="true"><span>${fmt(max)}</span><span>${fmt(max / 2)}</span><span>0</span></div>
    <div class="chart__plot" aria-hidden="true">${points.map((p) => `<div class="chart__col${cls(p)}" title="${esc(p.title)}"><i style="height:${p.value ? Math.max(2, (p.value / max) * 100) : 0}%"></i></div>`).join('')}</div>
    <div class="chart__x" aria-hidden="true">${points.map((p) => `<span class="${cls(p)}">${esc(p.label)}</span>`).join('')}</div></div>`;
}

export function modal(title, bodyHtml, { onSave, saveText = 'حفظ', wide } = {}) {
  const m = document.createElement('div'); m.className = 'modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', title);
  m.innerHTML = `<div class="box${wide ? ' wide' : ''}"><div class="modal__head"><h2>${esc(title)}</h2><button type="button" class="quiet icon" data-close aria-label="إغلاق">${icon('close')}</button></div><div class="mbody">${bodyHtml}</div>${onSave ? `<div class="modal__foot"><button data-save>${saveText}</button><button class="ghost" data-close>إلغاء</button></div>` : ''}</div>`;
  document.body.append(m);
  const close = () => m.remove();
  m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-close]')) close(); });
  m.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  $('[data-save]', m)?.addEventListener('click', async (e) => { e.target.disabled = true; try { if ((await onSave(m)) !== false) close(); } finally { e.target.disabled = false; } });
  $('input,textarea,select', m)?.focus();
  return { el: m, close };
}
export const confirmBox = (msg) => window.confirm(msg);

export function beep() { try { const c = new (window.AudioContext || window.webkitAudioContext)(); const o = c.createOscillator(); const g = c.createGain(); o.connect(g); g.connect(c.destination); o.frequency.value = 880; g.gain.value = 0.08; o.start(); o.stop(c.currentTime + 0.18); } catch { /* */ } }

/** شريط استهلاك: used من limit (-1 = بدون حد) */
export function meter(label, used, limit) {
  const unl = limit < 0; const pct = unl ? 0 : Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));
  return `<div class="meterbox"><div class="row sp"><span>${esc(label)}</span><span class="muted num">${unl ? `${fmt(used)} من غير حد` : `${fmt(used)} من ${fmt(limit)}`}</span></div><div class="meter ${!unl && used >= limit ? 'over' : ''}"><i style="width:${unl ? 4 : pct}%"></i></div></div>`;
}
