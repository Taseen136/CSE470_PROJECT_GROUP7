// Feature 16: prompt response cache. Prompts are normalized (case, whitespace, punctuation) and hashed
// together with the model, so identical recurring questions are answered without an upstream call.
const { CacheEntry } = require('../models');
const { sha256 } = require('./crypto');

const TTL_MS = Number(process.env.CACHE_TTL_MS || 24 * 3600e3);

function normalize(messages) {
  const arr = typeof messages === 'string' ? [{ role: 'user', content: messages }] : messages;
  return arr.map((m) => `${m.role || 'user'}:${String(m.content || '').toLowerCase().replace(/[^\p{L}\p{N}\s[\]_]/gu, ' ').replace(/\s+/g, ' ').trim()}`).join('\n');
}
// Scoped per organization so one tenant can never receive another tenant's cached answer
const keyFor = (messages, model, orgId) => sha256(`${orgId}|${model || '*'}|${normalize(messages)}`);

async function lookup(messages, model, orgId) {
  const e = await CacheEntry.findOne({ where: { hash: keyFor(messages, model, orgId) } });
  if (!e) return null;
  if (e.expiresAt && e.expiresAt.getTime() < Date.now()) { await e.destroy(); return null; }
  return e;
}

async function recordHit(entry, tokens, cost) {
  await entry.update({ hits: entry.hits + 1, tokensSaved: entry.tokensSaved + tokens, costSaved: Number(entry.costSaved) + Number(cost) });
}

async function store(messages, model, responseText, orgId) {
  const hash = keyFor(messages, model, orgId);
  const [e] = await CacheEntry.findOrCreate({ where: { hash }, defaults: { hash, model, organizationId: orgId, normalizedPrompt: normalize(messages), responseText, expiresAt: new Date(Date.now() + TTL_MS) } });
  return e;
}

module.exports = { normalize, keyFor, lookup, store, recordHit };
