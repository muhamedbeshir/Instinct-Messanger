const key = process.env.TEST_OPENCODE_KEY;
if (!key) { console.log('NO_KEY'); process.exit(0); }
const goBase = 'https://opencode.ai/inference/go';
const model = 'deepseek-v4.1-flash';
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, 'User-Agent': 'InstinctMessenger/0.1.0', 'x-opencode-session': 'im-live-test-deepseek-v41-flash' };

// 1) هل المفتاح عليه Go؟
const m = await fetch(`${goBase}/v1/models`, { headers: { Authorization: `Bearer ${key}`, 'User-Agent': 'InstinctMessenger/0.1.0' } });
const mt = await m.text();
let mj; try { mj = JSON.parse(mt); } catch {}
console.log('models /go status', m.status, mj ? `count ${mj.data?.length ?? '?'}` : mt.slice(0, 200));
if (mj?.data) console.log('model present:', mj.data.some((x) => x.id === model));

const tools = [{ type: 'function', function: { name: 'search_products', description: 'ابحث عن منتج في الكتالوج', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } } }];
const messages = [
  { role: 'system', content: 'انت بوت مبيعات لمتجر أحذية. رد بالمصري. لو العميل سأل عن منتج استخدم search_products قبل أي رد.' },
  { role: 'user', content: 'عندك حذاء رياضي بكام؟' },
];
const send = async () => {
  const t0 = Date.now();
  const r = await fetch(`${goBase}/openai/v1/chat/completions`, { method: 'POST', headers, body: JSON.stringify({ model, max_tokens: 4096, messages, tools }) });
  const txt = await r.text();
  let j; try { j = JSON.parse(txt); } catch { j = null; }
  console.log('chat status', r.status, 'ms', Date.now() - t0, j ? '' : txt.slice(0, 250));
  if (!j || !r.ok) { if (j) console.log('error', JSON.stringify(j.error || j).slice(0, 300)); process.exit(0); }
  return j;
};
const j = await send();
const msg = j.choices?.[0]?.message;
console.log('model', j.model);
console.log('round1 content', JSON.stringify(msg?.content));
console.log('round1 tools', JSON.stringify(msg?.tool_calls?.map((c) => ({ name: c.function?.name, args: c.function?.arguments }))));
console.log('usage1', JSON.stringify(j.usage?.opencode || { p: j.usage?.prompt_tokens, c: j.usage?.completion_tokens }));
const call = msg?.tool_calls?.[0];
if (!call) { console.log('NO TOOL CALL'); process.exit(0); }
messages.push(msg, { role: 'tool', tool_call_id: call.id, content: JSON.stringify({ results: [{ name: 'حذاء رياضي', price: 900, sizes: ['40', '41', '42'] }] }) });
const j2 = await send();
console.log('round2 reply', JSON.stringify(j2.choices?.[0]?.message?.content));
console.log('usage2', JSON.stringify(j2.usage?.opencode || { p: j2.usage?.prompt_tokens, c: j2.usage?.completion_tokens }));
