import { q, getSetting } from './db.js';
import { now } from './util.js';
import { enqueue } from './queue.js';
import { tenantInfo } from './platform.js';
import { deliver } from './channels/index.js';
import { withTransaction } from './conversations.js';
import { segmentWhere } from './segments.js';

/**
 * إعادة المراسلة: صاحب المتجر يكتب رسالة واحدة وتتبعت للعملاء اللي كلّموه قريب.
 * ميتا بتمنع الرسايل الترويجية بعد 24 ساعة من آخر رسالة من العميل (والمخالفة ممكن تقيّد الصفحة)،
 * فالنافذة هنا 23 ساعة (هامش أمان) ومفيش أي طريقة تتخطاها من اللوحة.
 */
export const WINDOW_MS = 23 * 3600 * 1000;
export const MAX_TEXT = 900; // أقل من حد إنستجرام، فالرسالة بتوصل قطعة واحدة على كل القنوات
const REPEAT_MS = 24 * 3600 * 1000; // رسالة واحدة بالكتير لكل عميل في اليوم
const SPACING_MS = 1000; // فاصل بين رسالة والتانية عشان ردود البوت ما تستناش ورا الحملة
const CHANNELS = ['messenger', 'instagram', 'whatsapp'];

/** المحادثات اللي ينفع تتبعتلها دلوقتي. `conversationId` لإعادة الفحص ساعة الإرسال نفسه */
function targets({ onlyNoOrders = false, conversationId = null, segmentId = null } = {}) {
  const on = CHANNELS.filter((c) => getSetting(`channels.${c}.enabled`));
  if (!on.length) return [];
  const where = [
    `c.channel IN (${on.map(() => '?').join(',')})`,
    'c.needs_human=0 AND c.bot_paused=0', // مستني موظف أو الموظف موقّف فيها البوت: دي بتتتابع بالإيد
    `EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id=c.id AND m.direction='in' AND m.created_at>?)`,
    `NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id=c.id AND m.created_at>? AND json_extract(m.meta,'$.campaign') IS NOT NULL)`,
  ];
  const args = [...on, now() - WINDOW_MS, now() - REPEAT_MS];
  if (onlyNoOrders) where.push('NOT EXISTS (SELECT 1 FROM orders o WHERE o.conversation_id=c.id)');
  if (segmentId) {
    const seg = q.get('SELECT * FROM segments WHERE id=?', Number(segmentId));
    if (seg) {
      const parsed = { ...seg, rules: JSON.parse(seg.rules || '{}') };
      const sw = segmentWhere(parsed);
      where.push(...sw.where); args.push(...sw.args);
    }
  }
  if (conversationId) { where.push('c.id=?'); args.push(conversationId); }
  // العميل اللي له رسالة حملة لسه في الطابور ما يتحسبش تاني (ضغطتين ورا بعض)
  else where.push(`NOT EXISTS (SELECT 1 FROM jobs j WHERE j.conversation_id=c.id AND j.kind='campaign' AND j.status IN ('pending','running'))`);
  return q.all(`SELECT c.id, c.channel FROM conversations c WHERE ${where.join(' AND ')} ORDER BY c.last_message_at`, ...args);
}

/** العدد اللي هيوصله، متقسم بالقناة. الأقدم الأول لأن مدته أقرب تخلص */
export function audience({ onlyNoOrders = false, segmentId = null } = {}) {
  const rows = targets({ onlyNoOrders, segmentId });
  const channels = {};
  for (const r of rows) channels[r.channel] = (channels[r.channel] || 0) + 1;
  return { total: rows.length, channels };
}

export function createCampaign({ text, onlyNoOrders = false, segmentId = null }) {
  const body = String(text || '').trim();
  if (!body) throw new Error('اكتب الرسالة');
  if (body.length > MAX_TEXT) throw new Error(`الرسالة طويلة: أقصى طول ${MAX_TEXT} حرف`);
  return withTransaction(() => {
    const segId = segmentId ? Number(segmentId) : null;
    const rows = targets({ onlyNoOrders, segmentId: segId });
    if (!rows.length) throw new Error('مفيش عملاء ينفع تتبعتلهم رسالة دلوقتي');
    const id = Number(q.run('INSERT INTO campaigns(text, only_no_orders, payload, total, created_at) VALUES(?,?,?,?,?)',
      body, onlyNoOrders ? 1 : 0, JSON.stringify({ segment_id: segId }), rows.length, now()).lastInsertRowid);
    rows.forEach((r, i) => enqueue({ kind: 'campaign', payload: { campaign: id }, conversationId: r.id, delayMs: i * SPACING_MS }));
    return { id, total: rows.length };
  });
}

/** مهمة الطابور: بتتأكد تاني إن العميل لسه ينفع (المدة، الاشتراك، القناة) وبعدين تبعت */
export async function sendCampaignMessage({ campaign }, job) {
  if (tenantInfo().status !== 'active') return;
  const c = q.get('SELECT * FROM campaigns WHERE id=?', campaign);
  let payload = {}; try { payload = JSON.parse(c?.payload || '{}'); } catch { /* */ }
  if (!c || !targets({ onlyNoOrders: Boolean(c.only_no_orders), conversationId: job.conversation_id, segmentId: payload.segment_id }).length) return;
  await deliver(job.conversation_id, { text: c.text, sender: 'human', meta: { campaign: c.id } });
}

export const isCampaignMessage = (id) => Boolean(q.get(`SELECT 1 FROM messages WHERE id=? AND json_extract(meta,'$.campaign') IS NOT NULL`, id));

export function listCampaigns(limit = 20) {
  return q.all('SELECT * FROM campaigns ORDER BY id DESC LIMIT ?', limit).map((c) => {
    const by = Object.fromEntries(q.all(`SELECT status, COUNT(*) AS n FROM messages WHERE json_extract(meta,'$.campaign')=? GROUP BY status`, c.id).map((r) => [r.status, r.n]));
    const queued = q.get(`SELECT COUNT(*) AS n FROM jobs WHERE kind='campaign' AND status IN ('pending','running') AND json_extract(payload,'$.campaign')=?`, c.id).n;
    const sent = by.sent || 0; const failed = by.failed || 0;
    // اللي اتفحص ساعة الإرسال وطلع مبقاش ينفع (المدة خلصت، اتحوّل لموظف، القناة اتقفلت)
    return { ...c, sent, failed, queued, skipped: Math.max(0, c.total - sent - failed - queued - (by.pending || 0)) };
  });
}
