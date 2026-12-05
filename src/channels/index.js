import { addMessage, getConversation, saveConversation } from '../conversations.js';
import { q, getSetting } from '../db.js';
import { enqueue } from '../queue.js';
import { absoluteUrl, localMedia } from '../images.js';
import { emit } from '../events.js';
import * as meta from './meta.js';
import { sendTemplate } from '../whatsapp_templates.js';
import * as logger from '../logger.js';

const LIMITS = { messenger: 1900, instagram: 950, whatsapp: 3800, simulator: 4000 };

export function splitText(text, limit) {
  const out = []; let rest = String(text).trim();
  while (rest.length > limit) {
    let cut = rest.lastIndexOf('\n\n', limit); if (cut < limit * 0.4) cut = rest.lastIndexOf('\n', limit);
    if (cut < limit * 0.4) cut = rest.lastIndexOf(' ', limit); if (cut < limit * 0.4) cut = limit;
    out.push(rest.slice(0, cut).trim()); rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** شات بدون ماركداون (ماسنجر وواتساب مش بيعرضوه) */
export function plainText(s) {
  return String(s ?? '')
    .replace(/\*\*(.*?)\*\*/gs, '$1').replace(/__(.*?)__/gs, '$1').replace(/^#{1,6}\s*/gm, '').replace(/`([^`]*)`/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '• ').replace(/\n{3,}/g, '\n\n').trim();
}

async function transmit(conv, msg) {
  if (conv.channel === 'simulator') return null;
  if (msg.meta?.template) return sendTemplate(conv, msg.meta.template);
  if (msg.attachments?.[0]?.type === 'image') {
    const { url } = msg.attachments[0];
    // ماسنجر: صورنا المرفوعة بتتبعت كملف، عشان الإرسال ما يقعش لو ميتا ما قدرتش تنزّلها من رابطنا ("Upload failed")
    const file = conv.channel === 'messenger' ? localMedia(url) : null;
    return meta.sendImage(conv, file ? { file } : { url: absoluteUrl(url) }, msg.text);
  }
  // رسالة الحملة إحنا اللي بادئينها: ماسنجر ليه نوع مختلف عن الرد (إنستجرام زي ما هو)
  const proactive = conv.channel === 'messenger' && msg.meta?.campaign;
  return meta.sendText(conv, msg.text, { ...(proactive ? { messagingType: 'UPDATE' } : {}), quickReplies: msg.meta?.quick_replies || [] });
}

/** صورة فشل إرسالها نهائيًا ما تتحسبش "اتبعتت"، عشان البوت يقدر يبعتها تاني لما العميل يطلبها */
export function forgetFailedImage(messageId) {
  const row = q.get('SELECT conversation_id, attachments FROM messages WHERE id=?', messageId);
  const url = row && JSON.parse(row.attachments || '[]').find((a) => a.type === 'image')?.url;
  if (!url) return;
  const { state } = getConversation(row.conversation_id);
  saveConversation(row.conversation_id, { state: { ...state, sent_images: (state?.sent_images || []).filter((k) => !k.endsWith(`|${url}`)) } });
}

async function sendOne(conv, { text = '', attachments = [], sender, metaInfo }) {
  const msg = addMessage(conv.id, { direction: 'out', sender, text, attachments, meta: metaInfo || {}, status: 'pending' });
  try {
    const externalId = await transmit(conv, msg);
    q.run(`UPDATE messages SET status='sent', external_id=COALESCE(?, external_id) WHERE id=?`, externalId, msg.id);
    return { ok: true, id: msg.id };
  } catch (e) {
    logger.error('send', `فشل إرسال رسالة ${msg.id} على ${conv.channel}: ${e.message}`);
    q.run(`UPDATE messages SET status='failed' WHERE id=?`, msg.id);
    enqueue({ kind: 'send', payload: { message_id: msg.id }, conversationId: conv.id, delayMs: 5000 });
    return { ok: false, id: msg.id, error: e.message };
  } finally { emit('message_status', { id: msg.id, conversation_id: conv.id }); }
}

/** يبعت للعميل: صور الأول ثم النص (مقسّم حسب حد القناة) */
export async function deliver(convId, { text = '', images = [], sender = 'bot', meta: metaInfo, quickReplies = [] } = {}) {
  const conv = getConversation(convId);
  const results = [];
  for (const img of images) results.push(await sendOne(conv, { text: img.caption || '', attachments: [{ type: 'image', url: img.url }], sender }));
  const chunks = text ? splitText(plainText(text), LIMITS[conv.channel] || 1900) : [];
  for (let i = 0; i < chunks.length; i++) {
    const last = i === chunks.length - 1;
    const extra = last ? { ...(metaInfo || {}), ...(quickReplies.length ? { quick_replies: quickReplies } : {}) } : (metaInfo || undefined);
    results.push(await sendOne(conv, { text: chunks[i], sender, metaInfo: extra }));
  }
  return results;
}

/** إرسال قالب واتساب (مسموح خارج نافذة 24 ساعة) وتسجيله في المحادثة */
export async function deliverTemplate(convId, { name, language, params = [], header_params = [], sender = 'human', meta: metaInfo } = {}) {
  const conv = getConversation(convId);
  const label = `قالب: ${name}`;
  const msg = addMessage(conv.id, { direction: 'out', sender, text: label, meta: { ...(metaInfo || {}), template: { name, language, params, header_params } }, status: 'pending' });
  try {
    const externalId = await sendTemplate(conv, { name, language, params, header_params });
    q.run(`UPDATE messages SET status='sent', external_id=COALESCE(?, external_id) WHERE id=?`, externalId, msg.id);
    return { ok: true, id: msg.id };
  } catch (e) {
    logger.error('send', `فشل إرسال قالب ${name} على ${conv.channel}: ${e.message}`);
    q.run(`UPDATE messages SET status='failed' WHERE id=?`, msg.id);
    enqueue({ kind: 'send', payload: { message_id: msg.id }, conversationId: conv.id, delayMs: 5000 });
    return { ok: false, id: msg.id, error: e.message };
  } finally { emit('message_status', { id: msg.id, conversation_id: conv.id }); }
}

/** إعادة محاولة إرسال رسالة فشلت */
export async function retrySend({ message_id }) {
  const row = q.get('SELECT * FROM messages WHERE id=?', message_id);
  if (!row || row.status === 'sent') return;
  const conv = getConversation(row.conversation_id);
  const msg = { ...row, attachments: JSON.parse(row.attachments || '[]'), meta: JSON.parse(row.meta || '{}') };
  const externalId = await transmit(conv, msg);
  q.run(`UPDATE messages SET status='sent', external_id=COALESCE(?, external_id) WHERE id=?`, externalId, row.id);
}

export async function typing(convId) {
  const conv = getConversation(convId);
  if (conv && conv.channel !== 'simulator' && getSetting('bot.typing_indicator', true)) await meta.sendTyping(conv);
}
