import { getSetting } from '../db.js';
import { getPlatformSettings, tenantInfo, hasFeature } from '../platform.js';
import { ENV_ANTHROPIC_KEY, IS_PROD } from '../config.js';
import { PROVIDERS } from './providers.js';

/** المزود الفعلي ومفتاحه. 'auto' معناها Claude، ومن غير مفتاح بنقع على الوضع التجريبي */
function resolve(ps, own = '') {
  let provider = ps.provider === 'auto' ? 'anthropic' : ps.provider;
  if (!Object.hasOwn(PROVIDERS, provider)) return { provider: 'mock', apiKey: '' };
  // مفتاح العميل (BYOK) مفتاح Claude، فما يتبعتش لأي مزود تاني
  const apiKey = provider === 'anthropic' ? own || ps.api_key || ENV_ANTHROPIC_KEY : ps[PROVIDERS[provider].keyField];
  if (!apiKey) provider = 'mock';
  return { provider, apiKey };
}

/**
 * إعدادات الذكاء الاصطناعي بتتحدد من المنصة (السوبر أدمن) مش من العميل:
 * المفتاح والموديل والحدود. العميل على باقة "byok" بس يقدر يستخدم مفتاحه الخاص.
 */
export function aiConfig() {
  const ps = getPlatformSettings().ai;
  const own = hasFeature(tenantInfo(), 'byok') ? getSetting('ai.api_key') : '';
  const { provider, apiKey } = resolve(ps, own);
  return {
    provider, apiKey, model: ps.model, max_tokens: ps.max_tokens, timeout_ms: ps.timeout_ms,
    allow_mock: Boolean(ps.allow_mock) || !IS_PROD, // في الإنتاج الوضع التجريبي ممنوع يرد على عملاء حقيقيين إلا بإذن صريح
    understand_images: getSetting('ai.understand_images', true),
  };
}

/** حالة الذكاء الاصطناعي على مستوى المنصة (بدون سياق عميل) للوحة الإدارة */
export function platformAiStatus() {
  const ps = getPlatformSettings().ai;
  const { provider, apiKey } = resolve(ps);
  return { provider, label: PROVIDERS[provider]?.label || 'تجريبي', key_set: Boolean(apiKey), model: ps.model, mock_allowed: Boolean(ps.allow_mock) || !IS_PROD };
}
