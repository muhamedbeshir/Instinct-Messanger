import { parseJSON } from './util.js';

/** الصلاحيات الدقيقة للموظفين. المالك دايمًا عنده كل حاجة. */
export const CAPS = {
  orders: 'الأوردرات',
  chats: 'المحادثات والرد',
  knowledge: 'المعرفة والأسئلة',
  products: 'المنتجات والكتالوج',
  campaigns: 'الحملات والشرائح',
  reports: 'التقارير',
  coupons: 'الكوبونات والخصومات',
  settings: 'إعدادات المتجر',
  team: 'فريق العمل',
  billing: 'الاشتراك والدفع',
  integrations: 'الربط والتكامل (API/Webhooks)',
};
export const STAFF_DEFAULT = { orders: true, chats: true, knowledge: true, reports: true };

export function permsFor(auth) {
  if (!auth) return {};
  if (auth.role !== 'staff') return Object.fromEntries(Object.keys(CAPS).map((k) => [k, true]));
  return { ...STAFF_DEFAULT, ...parseJSON(auth.user?.perms, {}) };
}
export const can = (auth, cap) => permsFor(auth)[cap] === true;

/** أي صلاحية محتاجة لمسار معيّن. null = متاح لأي موظف مسجّل. */
export function capFor(method, rawPath) {
  const p = String(rawPath || '').replace(/^\/api(?=\/)/, '');
  if (/^\/(me|overview|events|notifications|health|prompt-preview)/.test(p)) return null;
  if (/^\/orders/.test(p)) return 'orders';
  if (/^\/(conversations|unanswered|sim)\b/.test(p)) return 'chats';
  if (/^\/(knowledge|prompt-preview)/.test(p)) return 'knowledge';
  if (/^\/(products|categories-with-counts|sources|upload|shipping|inbound)\b/.test(p)) return 'products';
  if (/^\/(campaigns|segments)\b/.test(p)) return 'campaigns';
  if (/^\/whatsapp/.test(p)) return method === 'GET' ? 'chats' : 'integrations';
  if (/^\/reports/.test(p)) return 'reports';
  if (/^\/coupons/.test(p)) return 'coupons';
  if (/^\/(team|billing)\b/.test(p)) return 'billing';
  if (/^\/(keys|webhooks|integrations|connect|channels)\b/.test(p)) return 'integrations';
  if (/^\/settings/.test(p)) return 'settings';
  if (method === 'GET') return null;      // قراءة آمنة
  return 'settings';                       // أي تعديل جديد: إعدادات (للمالك افتراضيًا)
}
