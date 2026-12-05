import { pq, pnotify, tenantInfo, getPlatformSettings } from './platform.js';
import { runInTenant } from './tenancy.js';
import { openTenantDb, getSetting, q } from './db.js';
import { notify } from './notifications.js';
import { purgeOldData } from './tenant_data.js';
import { enqueue } from './queue.js';
import * as logger from './logger.js';

/** تنبيهات تجديد/انتهاء الاشتراك (Dunning) — مرة واحدة لكل مرحلة لكل متجر */
export function runDunning() {
  const sent = [];
  for (const t of pq.all('SELECT * FROM tenants')) {
    const inf = tenantInfo(t.id);
    let kind = null; let days = inf.days_left;
    if (inf.status === 'expired') kind = 'expired';
    else if (inf.status === 'active' && days != null && days <= 7) kind = `t${[7, 3, 1, 0].find((d) => days <= d) ?? 7}`;
    if (!kind) continue;
    if (pq.get('SELECT 1 FROM reminders WHERE tenant_id=? AND kind=?', t.id, kind)) continue;
    pq.run('INSERT INTO reminders(tenant_id,kind,sent_at) VALUES(?,?,?)', t.id, kind, Date.now());
    const title = kind === 'expired' ? `الاشتراك انتهى: ${t.name}` : `اشتراك ${t.name} بيخلص خلال ${days} يوم`;
    pnotify({ tenantId: t.id, kind: 'billing', title, body: `الباقة: ${inf.plan?.name || ''}`, link: `/admin/#/tenants/${t.id}` });
    try {
      runInTenant(t.id, () => {
        openTenantDb(t.id);
        notify({ kind: 'billing', title, body: kind === 'expired' ? 'جدّد الباقة عشان البوت يكمل شغل.' : 'لو عايز تكمل من غير انقطاع، جدّد من صفحة الاشتراك.', link: '/app/#/billing' });
      });
    } catch { /* */ }
    sent.push({ tenant: t.slug, kind });
  }
  return sent;
}

const GRACE = 0;
void GRACE;
/** حذف البيانات القديمة حسب سياسة الاحتفاظ */
export function runRetention() {
  let total = 0;
  for (const t of pq.all('SELECT id FROM tenants')) {
    try {
      runInTenant(t.id, () => {
        openTenantDb(t.id);
        const days = Number(getSetting('data.retention_days', 0)) || Number(getPlatformSettings().data?.retention_days || 0);
        if (days > 0) total += purgeOldData(days);
      });
    } catch { /* */ }
  }
  return total;
}

/** متابعة السلة المتروكة: رسالة واحدة لطيفة لو العميل ساب المنتجات ورجع تاني */
export function runAbandonedCarts() {
  let queued = 0;
  for (const t of pq.all('SELECT id FROM tenants')) {
    try {
      runInTenant(t.id, () => {
        openTenantDb(t.id);
        const cfg = getSetting('bot.abandoned_cart', {});
        if (!cfg.enabled) return;
        const minutes = Math.max(5, Number(cfg.minutes) || 60);
        const cutoff = Date.now() - minutes * 60000;
        const window = Date.now() - 23 * 3600000;
        const rows = q.all(`SELECT c.* FROM conversations c WHERE c.cart<>'[]' AND c.last_message_at<? AND c.last_message_at>?
          AND c.needs_human=0 AND c.bot_paused=0 AND json_extract(c.state,'$.cart_reminded_at') IS NULL
          AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.conversation_id=c.id AND o.created_at>?) LIMIT 50`,
        cutoff, window, Date.now() - 24 * 3600000);
        for (const c of rows) {
          enqueue({ kind: 'cart_nudge', payload: { conversation_id: c.id }, conversationId: c.id });
          q.run(`UPDATE conversations SET state=json_set(state,'$.cart_reminded_at',?) WHERE id=?`, Date.now(), c.id);
          queued++;
        }
      });
    } catch (e) { logger.warn('maintenance', `carts ${t.id}: ${e.message}`); }
  }
  return queued;
}

let started = false;
export function startMaintenance() {
  if (started) return; started = true;
  const safe = (fn, label) => { try { fn(); } catch (e) { logger.error('maintenance', `${label}: ${e.message}`); } };
  setTimeout(() => safe(runDunning, 'dunning'), 30000);
  setTimeout(() => safe(runRetention, 'retention'), 90000);
  setInterval(() => safe(runAbandonedCarts, 'carts'), 5 * 60000);
  setInterval(() => safe(runDunning, 'dunning'), 6 * 3600000);
  setInterval(() => safe(runRetention, 'retention'), 24 * 3600000);
}
