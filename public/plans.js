// الأسعار على صفحة الهبوط بتتقري من باقات المنصة الحقيقية (من لوحة الإدارة). لو فشل الطلب، الأسعار المكتوبة في الصفحة بتفضل.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v) => Number(v).toLocaleString('en-US');
const lim = (v, unit, plural) => (v < 0 ? `${plural} بلا حد` : `${n(v)} ${unit}`);
const count = (v, one, two, few, many) => (v < 0 ? `${few} بلا حد` : v === 1 ? one : v === 2 ? two : v >= 3 && v <= 10 ? `${v} ${few}` : `${n(v)} ${many}`);
try {
  const plans = await (await fetch('/api/plans')).json();
  const list = document.querySelector('#plans');
  if (list && Array.isArray(plans) && plans.length) {
    list.innerHTML = plans.map((p, i) => {
      const parts = [lim(p.limits.ai_replies, 'رد ذكي', 'ردود ذكية'), lim(p.limits.products, 'منتج', 'منتجات'), count(p.limits.channels, 'قناة واحدة', 'قناتين', 'قنوات', 'قناة'), count(p.limits.staff, 'موظف واحد', 'موظفين اتنين', 'موظفين', 'موظف')];
      return `<li style="--i:${i}"><div><span class="rows__name">${esc(p.name)}${p.trial_days ? `<small>${p.trial_days} يوم</small>` : ''}</span><span class="rows__value">${p.price ? n(p.price) : 'مجانًا'}</span></div><p>${esc(parts.join('، '))}.</p></li>`;
    }).join('');
    // الباقات الجديدة تظهر على طول لو القسم كان ظهر قبلها
    list.querySelectorAll('p').forEach((p, i) => p.style.setProperty('--i', i));
  }
} catch { /* نسيب الأسعار المكتوبة */ }
