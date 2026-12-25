// One adapter per provider type. Each returns { text, promptTokens, completionTokens }.
const { estimateTokens } = require('../../../../core/services/util');
const { safeRequest } = require('../../../../core/services/safeRequest');

async function post(url, headers, body, timeoutMs) {
  const res = await safeRequest(url, { headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), timeoutMs });
  let json = null;
  try { json = JSON.parse(res.text); } catch { /* handled below */ }
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${String(json?.error?.message || 'no details').slice(0, 200)}`);
  if (!json) throw new Error('The provider did not answer with JSON');
  return json;
}
// An empty answer counts as a failure, so the next provider gets a chance.
function answer(text, promptTokens, completionTokens) {
  if (!text) throw new Error('The provider sent an empty answer');
  return { text, promptTokens, completionTokens };
}

// OpenAI and Groq share the chat-completions format
async function openaiCompatible(p, apiKey, messages, defaultBase) {
  const j = await post(`${p.baseUrl || defaultBase}/chat/completions`, apiKey ? { authorization: `Bearer ${apiKey}` } : {}, { model: p.model, messages }, p.timeoutMs);
  return answer(j.choices?.[0]?.message?.content, j.usage?.prompt_tokens, j.usage?.completion_tokens);
}

const adapters = {
  openai: (p, k, m) => openaiCompatible(p, k, m, 'https://api.openai.com/v1'),
  groq: (p, k, m) => openaiCompatible(p, k, m, 'https://api.groq.com/openai/v1'),
  async anthropic(p, apiKey, messages) {
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n') || undefined;
    const j = await post(`${p.baseUrl || 'https://api.anthropic.com/v1'}/messages`, { 'x-api-key': apiKey || '', 'anthropic-version': '2023-06-01' },
      { model: p.model, max_tokens: 1024, system, messages: messages.filter((m) => m.role !== 'system') }, p.timeoutMs);
    return answer((j.content || []).map((c) => c.text || '').join(''), j.usage?.input_tokens, j.usage?.output_tokens);
  },
  // Offline demo provider. It repeats the prompt, so you can see vault tokens being restored.
  async mock(p, _k, messages) {
    const last = messages.filter((m) => m.role === 'user').pop()?.content || '';
    const text = `[${p.name}/${p.model}] Acknowledged. Summary of your request: "${last.slice(0, 400)}"`;
    return { text, promptTokens: estimateTokens(messages.map((m) => m.content).join(' ')), completionTokens: estimateTokens(text) };
  },
  // Always fails: used to demonstrate automatic failover.
  async 'mock-fail'(p) { throw new Error(`${p.name} is unavailable (simulated outage)`); },
};

module.exports = adapters;
