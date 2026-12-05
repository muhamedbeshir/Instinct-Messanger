// صفحة الهبوط: المحادثة اللي الزائر بيتحكم فيها، تبديل الصور، وحركة ظهور الأقسام.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const n = (v) => v.toLocaleString('en-US');

/* ---------- المحادثة (مثال: أسعار متجر تجريبي) ---------- */
const PRODUCTS = {
  shoe: { name: 'حذاء رياضي', ask: 'الحذاء الرياضي متاح بكام؟', price: 900, info: 'مقاسات من 40 لـ 45' },
  shirt: { name: 'تيشيرت قطن', ask: 'التيشيرت القطن متاح بكام؟', price: 250, info: 'مقاسات S وM وL' },
  bag: { name: 'شنطة جلد', ask: 'شنطة الجلد متاحة بكام؟', price: 650, info: 'أسود وبني' },
};
const GOVS = { cairo: ['القاهرة', 45], alex: ['الإسكندرية', 60], assiut: ['أسيوط', 75] };
const QTY = { 1: 'قطعة', 2: 'قطعتين', 3: '3 قطع' };
const state = { product: 'shoe', gov: 'cairo', qty: 2, confirmed: false, human: false };

function messages() {
  const p = PRODUCTS[state.product];
  const [gov, ship] = GOVS[state.gov];
  const sub = p.price * state.qty;
  const off = state.qty >= 2 ? Math.round(sub * 0.1) : 0;
  const total = sub - off + ship;
  const row = (dt, dd, cls = '') => `<div class="${cls}"><dt>${dt}</dt><dd>${dd}</dd></div>`;
  const list = [
    ['in', p.ask],
    ['out', `متاح بـ ${n(p.price)} جنيه، ${p.info}.`],
    ['in', `عايزة ${QTY[state.qty]} على ${gov}`],
    ['out sum', `<dl>${row(`${p.name} × ${state.qty}`, n(sub))}${off ? row('خصم 10%', `<bdi dir="ltr">−${n(off)}</bdi>`) : ''}${row(`شحن ${gov}`, ship)}${row('الإجمالي', `${n(total)} جنيه`, 'sum__total')}</dl><span>أأكد الأوردر؟</span>`],
  ];
  if (state.confirmed) list.push(['in', 'تمام، أكّد'], ['out', 'اتسجل أوردرك برقم ORD-1042. هيوصلك على العنوان اللي بعتيه.']);
  if (state.human) list.push(['note', 'إنت دخلت المحادثة، والبوت ساكت'], ['you', 'أنا معاكي، تحبي تضيفي حاجة على الأوردر؟']);
  return { list, row: `<span>ORD-1042 · منى · ${gov}</span><span>${n(total)} جنيه</span>` };
}

const chat = $('#chat');
let shown = [];
function render() {
  const { list, row } = messages();
  const html = list.map(([kind, body]) => {
    if (kind === 'note') return `<p class="note">${body}</p>`;
    const tag = kind.includes('sum') ? 'div' : 'p';
    return `<${tag} class="msg ${kind.split(' ').map((k, i) => (i ? k : `msg--${k}`)).join(' ')}">${body}</${tag}>`;
  });
  chat.innerHTML = html.join('');
  [...chat.children].forEach((el, i) => {
    if (!shown.length || shown[i] === html[i]) return;
    el.classList.add(i >= shown.length ? 'msg--new' : 'flash');
  });
  shown = html;
  const out = $('#sheet-row');
  out.innerHTML = state.confirmed ? row : 'مستني تأكيد العميل';
  out.classList.toggle('is-empty', !state.confirmed);
  $('#bot-state').textContent = state.human ? 'البوت متوقف' : 'البوت بيرد';
}
render();

$$('.seg').forEach((seg) => seg.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  $$('button', seg).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  state[seg.dataset.key] = seg.dataset.key === 'qty' ? Number(b.dataset.v) : b.dataset.v;
  render();
}));
$$('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
  const key = b.dataset.toggle; state[key] = !state[key];
  b.setAttribute('aria-pressed', String(state[key]));
  render();
}));

/* ---------- النص الثابت: صورة في البداية، والمحادثة مع المزايا ---------- */
const stage = $('.stage');
new IntersectionObserver(([e]) => stage.classList.toggle('show-output', e.isIntersecting || e.boundingClientRect.top < 0),
  { rootMargin: '0px 0px -45% 0px' }).observe($('#features'));

const photos = $$('.photos img');
if (!still && photos.length > 1) {
  let i = 0;
  setInterval(() => {
    if (document.hidden || photos[(i + 1) % photos.length].complete === false) return;
    photos[i].classList.remove('on'); i = (i + 1) % photos.length; photos[i].classList.add('on');
  }, 6000);
  // الصور المؤجلة تتحمل بعد ما الصفحة تخلص
  addEventListener('load', () => photos.forEach((img) => { img.loading = 'eager'; }), { once: true });
}

/* ---------- ظهور الأقسام ---------- */
$$('[data-reveal="rows"]').forEach((box) => $$('li, p, h3', box).forEach((el, i) => el.style.setProperty('--i', i)));
const seen = new IntersectionObserver((entries) => entries.forEach((e) => {
  if (e.isIntersecting || e.boundingClientRect.top < 0) { e.target.classList.add('in'); seen.unobserve(e.target); }
}), { rootMargin: '0px 0px -8% 0px' });
$$('[data-reveal]').forEach((el) => seen.observe(el));
