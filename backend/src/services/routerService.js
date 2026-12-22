// Feature 2 (priority router) + Feature 4 (failover engine).
// Providers are tried in the department's priority order. The client's proxy key never reaches upstream:
// the enterprise master key is decrypted here and used only for the outbound call.
const { Provider, DepartmentProvider } = require('../models');
const { decrypt } = require('./crypto');
const adapters = require('./providers/adapters');
const { estimateTokens } = require('./util');

async function chainFor(departmentId) {
  const links = await DepartmentProvider.findAll({ where: { departmentId }, include: Provider, order: [['priority', 'ASC']] });
  return links.map((l) => l.Provider).filter((p) => p && p.active);
}

async function complete(departmentId, messages, { preferredModel } = {}) {
  let chain = await chainFor(departmentId);
  if (preferredModel) chain = [...chain.filter((p) => p.model === preferredModel), ...chain.filter((p) => p.model !== preferredModel)];
  if (!chain.length) throw Object.assign(new Error('No upstream providers configured for this department'), { status: 503 });
  const attempts = [];
  for (const p of chain) {
    const t0 = Date.now();
    try {
      const r = await adapters[p.type](p, decrypt(p.encryptedKey), messages);
      const promptTokens = r.promptTokens ?? estimateTokens(messages.map((m) => m.content).join(' '));
      const completionTokens = r.completionTokens ?? estimateTokens(r.text);
      return { ...r, promptTokens, completionTokens, provider: p, attempts, latencyMs: Date.now() - t0 };
    } catch (e) {
      attempts.push({ provider: p.name, error: e.message, ms: Date.now() - t0 });
    }
  }
  throw Object.assign(new Error(`All providers failed: ${attempts.map((a) => `${a.provider}: ${a.error}`).join('; ')}`), { status: 502, attempts });
}

module.exports = { chainFor, complete };
