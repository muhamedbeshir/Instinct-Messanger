import { q } from './db.js';
import { now } from './util.js';
import { emit } from './events.js';

/** إشعار داخل اللوحة. user_id = null معناه لكل الفريق (broadcast). */
export function notify({ userId = null, kind = 'info', title, body = '', link = '' }) {
  const r = q.run('INSERT INTO notifications(user_id,kind,title,body,link,created_at) VALUES(?,?,?,?,?,?)', userId, kind, String(title || ''), String(body || ''), link, now());
  emit('notification', { id: Number(r.lastInsertRowid), kind, title });
  return Number(r.lastInsertRowid);
}

export function listNotifications(userId, limit = 50) {
  const rows = q.all('SELECT * FROM notifications WHERE user_id IS NULL OR user_id=? ORDER BY id DESC LIMIT ?', userId, limit);
  const unread = q.get('SELECT COUNT(*) AS n FROM notifications WHERE read_at IS NULL AND (user_id IS NULL OR user_id=?)', userId).n;
  return { rows, unread };
}

export function markRead(userId, id = null) {
  if (id) q.run('UPDATE notifications SET read_at=? WHERE id=? AND (user_id IS NULL OR user_id=?)', now(), id, userId);
  else q.run('UPDATE notifications SET read_at=? WHERE read_at IS NULL AND (user_id IS NULL OR user_id=?)', now(), userId);
}
