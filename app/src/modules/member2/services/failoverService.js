// Feature 4: failover. It tries the department's providers in order (Feature 2) until one answers.
// The client's short-lived key never leaves PromptShield. The real provider key is decrypted here, for one call.
const { chainFor } = require('../../member1/services/providerService');
const { decrypt } = require('../../../core/services/crypto');
const { estimateTokens } = require('../../../core/services/util');
const { HttpError } = require('../../../core/services/errors');
const adapters = require('./providers/adapters');

async function complete(dept, messages, { preferredModel } = {}) {
  let chain = await chainFor(dept);
  // A client may ask for a model. Providers with that model go first, the others stay as backup.
  if (preferredModel) chain = [...chain.filter((p) => p.model === preferredModel), ...chain.filter((p) => p.model !== preferredModel)];
  if (!chain.length) throw new HttpError(503, 'No AI provider is set up for this department');
  const attempts = [];
  for (const provider of chain) {
    try {
      const r = await adapters[provider.type](provider, decrypt(provider.encryptedKey), messages);
      return {
        text: r.text, provider, attempts,
        promptTokens: r.promptTokens ?? estimateTokens(messages.map((m) => m.content).join(' ')), completionTokens: r.completionTokens ?? estimateTokens(r.text),
      };
    } catch (e) {
      attempts.push({ provider: provider.name, error: e.message });
    }
  }
  throw Object.assign(new HttpError(502, 'All AI providers failed'), { attempts });
}

module.exports = { complete };
