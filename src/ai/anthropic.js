import Anthropic from '@anthropic-ai/sdk';
import { aiConfig } from './config.js';
import { PROVIDERS } from './providers.js';
import * as logger from '../logger.js';

const clients = new Map();
/** baseURL: لما موديل Claude يكون جاي من مزود وسيط (Command Code / OpenCode).
 *  OpenCode بيتأكد بهيدر Authorization: Bearer، فبنستخدم authToken بدل apiKey. */
function getClient(cfg, baseURL, bearer) {
  const k = `${baseURL || ''}|${bearer ? 'b' : 'k'}|${cfg.apiKey}|${cfg.timeout_ms}`;
  if (!clients.has(k)) clients.set(k, new Anthropic({
    apiKey: bearer ? null : cfg.apiKey,
    authToken: bearer ? cfg.apiKey : null,
    timeout: cfg.timeout_ms, maxRetries: 2,
    ...(baseURL ? { baseURL } : {}),
  }));
  return clients.get(k);
}

const toolResultContent = (out) => (out && out.__content ? out.__content : JSON.stringify(out));

export async function runAnthropic({ system, messages, tools, executeTool, maxRounds, baseURL, headers }) {
  const cfg = aiConfig();
  const bearer = PROVIDERS[cfg.provider]?.auth === 'bearer';
  const create = (params) => getClient(cfg, baseURL, bearer).messages.create(params, headers ? { headers } : undefined);
  const { model, max_tokens } = cfg;
  const convo = [...messages];
  const sys = [
    { type: 'text', text: system.stable, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: system.dynamic },
  ];
  let usage = { input: 0, output: 0 };
  for (let round = 0; round < maxRounds; round++) {
    const res = await create({ model, max_tokens, system: sys, tools, messages: convo });
    usage.input += res.usage?.input_tokens || 0; usage.output += res.usage?.output_tokens || 0;
    convo.push({ role: 'assistant', content: res.content });
    if (res.stop_reason !== 'tool_use') {
      return { text: res.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim(), usage };
    }
    const results = [];
    for (const block of res.content.filter((b) => b.type === 'tool_use')) {
      try {
        const out = await executeTool(block.name, block.input);
        results.push({ type: 'tool_result', tool_use_id: block.id, content: toolResultContent(out) });
      } catch (e) {
        logger.error('tool', `${block.name}: ${e.message}`);
        results.push({ type: 'tool_result', tool_use_id: block.id, is_error: true, content: `Tool error: ${e.message}` });
      }
    }
    convo.push({ role: 'user', content: results });
  }
  // وصلنا لحد الجولات: اطلب رد نهائي بدون أدوات
  const res = await create({ model, max_tokens, system: sys, tools, tool_choice: { type: 'none' }, messages: convo });
  return { text: res.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim(), usage };
}
