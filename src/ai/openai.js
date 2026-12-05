/**
 * تشغيل الموديلات اللي بتتكلم بروتوكول OpenAI (chat/completions): Gemini و Command Code و OpenCode.
 * الرسائل والأدوات جاية بشكل Anthropic (زي ما باقي المشروع بيبنيها) وبتتحوّل هنا.
 */
import { aiConfig } from './config.js';
import { PROVIDERS, endpoint, providerHeaders, requestJson } from './providers.js';
import * as logger from '../logger.js';

const NO_VISION = '[صورة: الموديل ده مش بيشوف الصور]';
const textOf = (content) => (Array.isArray(content) ? content.filter((b) => b.type === 'text').map((b) => b.text).join('\n') : content || '').trim();
const toPart = (b) => (b.type === 'image' ? { type: 'image_url', image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } } : { type: 'text', text: b.text });
const toMessage = (m) => (typeof m.content === 'string' ? { role: m.role, content: m.content } : { role: m.role, content: m.role === 'assistant' ? textOf(m.content) : m.content.map(toPart) });

/** Gemini بيقبل جزء بس من JSON Schema: من غير additionalProperties ومن غير object فاضي */
function geminiSchema(s) {
  if (s.type === 'object' && !s.properties && s.additionalProperties) return { type: 'string', description: `${s.description ? `${s.description} ` : ''}JSON object as a string, e.g. {"key":"value"}` };
  const out = { ...s };
  delete out.additionalProperties;
  if (s.properties) out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, geminiSchema(v)]));
  if (s.items) out.items = geminiSchema(s.items);
  return out;
}
function toTool(t, gemini) {
  let parameters = t.input_schema;
  if (gemini) parameters = Object.keys(parameters.properties || {}).length ? geminiSchema(parameters) : undefined;
  return { type: 'function', function: { name: t.name, description: t.description, ...(parameters ? { parameters } : {}) } };
}

/** مدخلات الأداة: لو حقل المفروض object ووصل نص JSON بنفكه */
function parseArgs(raw, tool) {
  const input = JSON.parse(raw || '{}');
  for (const [k, s] of Object.entries(tool?.input_schema.properties || {})) {
    if (s.type === 'object' && typeof input[k] === 'string') input[k] = JSON.parse(input[k]);
  }
  return input;
}

function stripImages(convo) {
  let changed = false;
  for (const m of convo) {
    if (!Array.isArray(m.content) || !m.content.some((p) => p.type === 'image_url')) continue;
    m.content = m.content.map((p) => (p.type === 'image_url' ? { type: 'text', text: NO_VISION } : p));
    changed = true;
  }
  return changed;
}

export async function runOpenAI({ system, messages, tools, executeTool, maxRounds, session }) {
  const cfg = aiConfig();
  const { label } = PROVIDERS[cfg.provider];
  const gemini = cfg.provider === 'gemini';
  const { url } = endpoint(cfg.provider, cfg.model);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}`, ...providerHeaders(cfg.provider, session) };
  const convo = [{ role: 'system', content: `${system.stable}\n\n${system.dynamic}` }, ...messages.map(toMessage)];
  const body = {
    model: cfg.model,
    max_tokens: Math.max(cfg.max_tokens, 4096), // تفكير الموديل بيتحسب من الحد ده، والحد الصغير بيرجّع رد فاضي
    tools: tools.map((t) => toTool(t, gemini)),
    ...(gemini ? { reasoning_effort: 'low' } : {}),
  };
  const usage = { input: 0, output: 0 };

  async function send(extra) {
    try {
      return await requestJson(url, { method: 'POST', headers, body: { ...body, ...extra, messages: convo }, timeoutMs: cfg.timeout_ms, retries: 2, label, secret: cfg.apiKey });
    } catch (e) {
      if (![400, 422].includes(e.status)) throw e;
      // توافق: بعض الموديلات بترفض max_tokens أو reasoning_effort أو الصور
      if (body.max_tokens && /max_completion_tokens/.test(e.message)) { body.max_completion_tokens = body.max_tokens; delete body.max_tokens; }
      else if (body.reasoning_effort && /reasoning|thinking/i.test(e.message)) delete body.reasoning_effort;
      else if (!stripImages(convo)) throw e;
      return send(extra);
    }
  }
  async function ask(extra = {}) {
    const res = await send(extra);
    usage.input += res.usage?.prompt_tokens || 0; usage.output += res.usage?.completion_tokens || 0;
    const msg = res.choices?.[0]?.message;
    if (!msg) throw new Error(`${label}: رد فاضي`);
    return msg;
  }

  for (let round = 0; round < maxRounds; round++) {
    const msg = await ask();
    const calls = msg.tool_calls || [];
    if (!calls.length) return { text: textOf(msg.content), usage };
    calls.forEach((c, i) => { c.id ||= `call_${round}_${i}`; });
    convo.push(msg); // زي ما هو: Gemini وغيره بيبعتوا بيانات تفكير لازم ترجعلهم
    const images = [];
    for (const c of calls) {
      const name = c.function?.name;
      let content;
      try {
        const out = await executeTool(name, parseArgs(c.function?.arguments, tools.find((t) => t.name === name)));
        if (out?.__content) { content = textOf(out.__content) || 'ok'; if (out.__content.some((b) => b.type === 'image')) images.push(...out.__content); }
        else content = JSON.stringify(out);
      } catch (e) {
        logger.error('tool', `${name}: ${e.message}`);
        content = `Tool error: ${e.message}`;
      }
      convo.push({ role: 'tool', tool_call_id: c.id, content });
    }
    // رد الأداة نص بس، فالصور بتروح في رسالة بعده
    if (images.length) convo.push({ role: 'user', content: images.map(toPart) });
  }
  // وصلنا لحد الجولات: اطلب رد نهائي بدون أدوات
  return { text: textOf((await ask({ tool_choice: 'none' })).content), usage };
}
