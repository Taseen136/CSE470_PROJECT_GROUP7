// Upstream adapters. Each returns { text, promptTokens, completionTokens }.
const { estimateTokens } = require('../util');

async function post(url, headers, body, timeoutMs) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${json.error?.message || JSON.stringify(json).slice(0, 200)}`);
    return json;
  } finally { clearTimeout(t); }
}

// OpenAI and Groq share the chat-completions format
async function openaiCompatible(p, apiKey, messages, defaultBase) {
  const j = await post(`${p.baseUrl || defaultBase}/chat/completions`, { authorization: `Bearer ${apiKey}` }, { model: p.model, messages }, p.timeoutMs);
  return { text: j.choices?.[0]?.message?.content || '', promptTokens: j.usage?.prompt_tokens, completionTokens: j.usage?.completion_tokens };
}

const adapters = {
  openai: (p, k, m) => openaiCompatible(p, k, m, 'https://api.openai.com/v1'),
  groq: (p, k, m) => openaiCompatible(p, k, m, 'https://api.groq.com/openai/v1'),
  async anthropic(p, apiKey, messages) {
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n') || undefined;
    const j = await post(`${p.baseUrl || 'https://api.anthropic.com/v1'}/messages`, { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      { model: p.model, max_tokens: 1024, system, messages: messages.filter((m) => m.role !== 'system') }, p.timeoutMs);
    return { text: (j.content || []).map((c) => c.text || '').join(''), promptTokens: j.usage?.input_tokens, completionTokens: j.usage?.output_tokens };
  },
  // Offline demo provider: answers deterministically and echoes vault tokens so de-tokenization can be seen.
  async mock(p, _k, messages) {
    const last = messages.filter((m) => m.role === 'user').pop()?.content || '';
    const text = `[${p.name}/${p.model}] Acknowledged. Summary of your request: "${last.slice(0, 160)}"`;
    return { text, promptTokens: estimateTokens(messages.map((m) => m.content).join(' ')), completionTokens: estimateTokens(text) };
  },
  // Always fails: used to demonstrate automatic failover.
  async 'mock-fail'(p) { throw new Error(`${p.name} is unavailable (simulated outage)`); },
};

module.exports = adapters;
