/**
 * إصدار Graph API الافتراضي. كل إصدار بيتلغي بعد حوالي سنتين، فراجعه من
 * https://developers.facebook.com/docs/graph-api/changelog/versions (v25.0 متاح لحد 29 يوليو 2028).
 */
export const DEFAULT_GRAPH_VERSION = 'v25.0';

/** عنوان Graph API (قابل للتبديل بـ META_GRAPH_BASE للاختبارات) */
export const graphUrl = (p, version = DEFAULT_GRAPH_VERSION) => `${process.env.META_GRAPH_BASE || 'https://graph.facebook.com'}/${version}${p}`;
