import { q } from './db.js';
import { now } from './util.js';

const norm = (c) => String(c || '').trim().toLowerCase();

export const listCoupons = () => q.all('SELECT * FROM coupons ORDER BY active DESC, id DESC');

export function saveCoupon(b = {}, id = null) {
  const code = String(b.code || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{2,30}$/.test(code)) throw new Error('كود الكوبون: حروف إنجليزية وأرقام من 2 لـ 30');
  const type = b.type === 'fixed' ? 'fixed' : 'percent';
  const value = Number(b.value) || 0;
  if (!(value > 0) || (type === 'percent' && value > 100)) throw new Error('قيمة الكوبون مش صحيحة');
  const row = [code, type, value, Number(b.min_total) || 0, Number(b.max_uses) || 0,
    b.expires_at ? Number(b.expires_at) : 0, b.active === false || b.active === 0 ? 0 : 1];
  try {
    if (id) { q.run('UPDATE coupons SET code=?,type=?,value=?,min_total=?,max_uses=?,expires_at=?,active=? WHERE id=?', ...row, id); return q.get('SELECT * FROM coupons WHERE id=?', id); }
    const r = q.run('INSERT INTO coupons(code,type,value,min_total,max_uses,expires_at,active,created_at) VALUES(?,?,?,?,?,?,?,?)', ...row, now());
    return q.get('SELECT * FROM coupons WHERE id=?', r.lastInsertRowid);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new Error('الكود ده مستخدم قبل كده');
    throw e;
  }
}

export const deleteCoupon = (id) => q.run('DELETE FROM coupons WHERE id=?', id);

export function findCoupon(code) {
  const c = q.get('SELECT * FROM coupons WHERE code=?', String(code || '').trim().toUpperCase());
  if (!c || !c.active) return null;
  if (c.expires_at && c.expires_at < now()) return null;
  if (c.max_uses > 0 && c.uses >= c.max_uses) return null;
  return c;
}

/** شكل الكوبون زي قاعدة خصم عشان يحسب بنفس منطق cart/amountFor */
export const couponAsRule = (c) => ({ id: `coupon:${c.id}`, coupon_id: c.id, name: `كوبون ${c.code}`, type: c.type, value: c.value, max_discount: 0, source: 'coupon', code: c.code });

export const redeemCoupon = (couponId) => q.run('UPDATE coupons SET uses=uses+1 WHERE id=?', couponId);
