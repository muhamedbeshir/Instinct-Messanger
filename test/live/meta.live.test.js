/**
 * اختبارات حقيقية على Meta (اختيارية): بتشتغل بس لو المفاتيح موجودة.
 * META_PAGE_TOKEN + META_TEST_PSID (ماسنجر) أو META_WA_TOKEN + META_WA_PHONE_ID + META_WA_TO.
 * التشغيل: npm run test:live
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const pageToken = process.env.META_PAGE_TOKEN;
const psid = process.env.META_TEST_PSID;
const waToken = process.env.META_WA_TOKEN;
const waPhone = process.env.META_WA_PHONE_ID;
const waTo = process.env.META_WA_TO;
const v = process.env.META_GRAPH_VERSION || 'v25.0';
const skip = !(pageToken && psid) && !(waToken && waPhone && waTo);

test('Meta حقيقي: إرسال رسالة نصية', { skip: skip ? 'مفيش مفاتيح META_* في البيئة' : false }, async () => {
  if (pageToken && psid) {
    const r = await fetch(`https://graph.facebook.com/${v}/me/messages?access_token=${encodeURIComponent(pageToken)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ recipient: { id: psid }, messaging_type: 'RESPONSE', message: { text: 'اختبار Instinct Messenger' } }),
    });
    const j = await r.json();
    if (!r.ok) assert.fail(JSON.stringify(j));
    assert.ok(j.message_id || j.recipient_id);
  } else {
    const r = await fetch(`https://graph.facebook.com/${v}/${waPhone}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${waToken}` },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: waTo, type: 'text', text: { body: 'اختبار Instinct Messenger' } }),
    });
    const j = await r.json();
    if (!r.ok) assert.fail(JSON.stringify(j));
    assert.ok(j.messages?.[0]?.id);
  }
});
