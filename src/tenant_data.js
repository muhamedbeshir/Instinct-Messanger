import fs from 'node:fs';
import path from 'node:path';
import { q, getSettings } from './db.js';
import { now } from './util.js';
import { inboundDir } from './tenancy.js';
const EXPORT_TABLES = ['categories', 'sources', 'products', 'shipping_rates', 'discount_rules', 'modes',
  'conversations', 'messages', 'orders', 'order_refunds', 'knowledge', 'unanswered', 'campaigns', 'coupons',
  'labels', 'conversation_labels', 'canned_replies', 'segments', 'notifications', 'settings'];

/** تصدير كل بيانات المتجر (JSON) — للحفاظ على البيانات/نقلها لاستضافة تانية */
export function exportTenantData() {
  const tables = {};
  for (const t of EXPORT_TABLES) tables[t] = q.all(`SELECT * FROM ${t}`);
  return { exported_at: new Date(now()).toISOString(), settings: getSettings(), tables };
}

function removeInboundFiles() {
  try {
    for (const f of fs.readdirSync(inboundDir())) fs.rmSync(path.join(inboundDir(), f), { force: true });
  } catch { /* */ }
}

/** حذف بيانات العملاء (محادثات/رسائل/أوردرات/أسئلة) مع الحفاظ على الكتالوج والإعدادات */
export function wipeCustomerData() {
  q.run('DELETE FROM order_refunds');
  q.run('DELETE FROM orders');
  q.run('DELETE FROM unanswered');
  q.run('DELETE FROM notifications');
  q.run('DELETE FROM campaigns');
  q.run('DELETE FROM conversation_labels');
  q.run('DELETE FROM conversations'); // messages بتتمسح بالـ cascade
  removeInboundFiles();
}

/** حذف كل حاجة ما عدا بيانات الحساب (لما العميل يطلب مسح كامل) */
export function wipeAllTenantData() {
  wipeCustomerData();
  for (const t of ['knowledge', 'coupons', 'segments', 'canned_replies', 'labels']) q.run(`DELETE FROM ${t}`);
}

/** الاحتفاظ بالبيانات: يمسح الرسائل/المحادثات الأقدم من عدد أيام. بيرجع عدد الصفوف الممسوحة */
export function purgeOldData(days) {
  const n = Number(days) || 0;
  if (n <= 0) return 0;
  const cutoff = now() - n * 86400000;
  const oldMsgs = q.all('SELECT id, attachments FROM messages WHERE created_at<?', cutoff);
  let removedFiles = 0;
  for (const m of oldMsgs) {
    let att = [];
    try { att = JSON.parse(m.attachments || '[]'); } catch { /* */ }
    for (const a of att) {
      if (a.local) { try { fs.rmSync(path.join(inboundDir(), path.basename(a.local)), { force: true }); removedFiles++; } catch { /* */ } }
    }
  }
  const msgCount = q.run('DELETE FROM messages WHERE created_at<?', cutoff).changes;
  const convCount = q.run(`DELETE FROM conversations WHERE last_message_at<? AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.conversation_id=conversations.id)`, cutoff).changes;
  return msgCount + convCount + removedFiles;
}
