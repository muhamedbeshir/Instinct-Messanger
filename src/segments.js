import { q } from './db.js';
import { now, parseJSON } from './util.js';

/** شرائح عملاء محفوظة: شروط بسيطة بتتحول لـ SQL في الحملات */
export const listSegments = () => q.all('SELECT * FROM segments ORDER BY id DESC').map((s) => ({ ...s, rules: parseJSON(s.rules, {}) }));

export function saveSegment(b = {}, id = null) {
  const name = String(b.name || '').trim();
  if (!name) throw new Error('اكتب اسم الشريحة');
  const rules = {
    channel: b.rules?.channel || '',
    min_orders: Number(b.rules?.min_orders) || 0,
    max_orders: b.rules?.max_orders === '' || b.rules?.max_orders == null ? null : Number(b.rules.max_orders),
    last_order_days: Number(b.rules?.last_order_days) || 0,
    label_id: b.rules?.label_id ? Number(b.rules.label_id) : null,
    no_orders: Boolean(b.rules?.no_orders),
  };
  if (id) { q.run('UPDATE segments SET name=?, rules=? WHERE id=?', name, JSON.stringify(rules), id); return q.get('SELECT * FROM segments WHERE id=?', id); }
  const r = q.run('INSERT INTO segments(name,rules,created_at) VALUES(?,?,?)', name, JSON.stringify(rules), now());
  return q.get('SELECT * FROM segments WHERE id=?', r.lastInsertRowid);
}

export const deleteSegment = (id) => q.run('DELETE FROM segments WHERE id=?', id);

/** شروط SQL + args تتضاف على استعلام المحادثات (alias c) */
export function segmentWhere(segment) {
  const r = segment?.rules || {};
  const where = []; const args = [];
  if (r.channel) { where.push('c.channel=?'); args.push(r.channel); }
  const ordersSub = '(SELECT COUNT(*) FROM orders o WHERE o.conversation_id=c.id)';
  if (r.no_orders) where.push(`${ordersSub}=0`);
  if (r.min_orders) { where.push(`${ordersSub}>=?`); args.push(r.min_orders); }
  if (r.max_orders != null && r.max_orders !== '') { where.push(`${ordersSub}<=?`); args.push(r.max_orders); }
  if (r.last_order_days) {
    where.push(`NOT EXISTS (SELECT 1 FROM orders o WHERE o.conversation_id=c.id AND o.created_at > ?)`);
    args.push(now() - r.last_order_days * 86400000);
  }
  if (r.label_id) {
    where.push('EXISTS (SELECT 1 FROM conversation_labels cl WHERE cl.conversation_id=c.id AND cl.label_id=?)');
    args.push(r.label_id);
  }
  return { where, args };
}
