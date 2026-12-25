// Feature 16: response cache. The same question is answered from the database, without calling a provider.
// "Same" means equal after small clean-up: upper/lower case and extra spaces do not matter.
// Symbols always matter: "C++" is not "C", and "5+3" is not "5-3".
const { Op } = require('sequelize');
const { CacheEntry } = require('../../../core/models');
const { sha256 } = require('../../../core/services/crypto');
const env = require('../../../core/config/env');

// Text with a code block is compared exactly, because case and spaces can change what code does.
function normalizeText(text) {
  const t = String(text ?? '').normalize('NFC').trim();
  return t.includes('```') ? t : t.toLowerCase().replace(/\s+/g, ' ');
}
const normalize = (messages) => messages.map((m) => ({ role: m.role, content: normalizeText(m.content) }));

// The organization is part of the key, so one tenant never gets an answer made for another.
const keyFor = (messages, model, organizationId) => sha256(JSON.stringify([organizationId, model || '*', normalize(messages)]));

async function lookup(messages, model, organizationId) {
  const e = await CacheEntry.findOne({ where: { hash: keyFor(messages, model, organizationId) } });
  if (!e) return null;
  if (e.expiresAt.getTime() > Date.now()) return e;
  await e.destroy();
  return null;
}

const recordHit = (entry, tokens, cost) => entry.increment({ hits: 1, tokensSaved: tokens, costSaved: cost });

async function store(messages, model, responseText, organizationId) {
  const normalizedPrompt = normalize(messages).map((m) => `${m.role}: ${m.content}`).join('\n').slice(0, 4000);
  await CacheEntry.upsert({
    hash: keyFor(messages, model, organizationId), model, organizationId, normalizedPrompt, responseText, expiresAt: new Date(Date.now() + env.cacheTtlMs),
  }, { conflictFields: ['hash'] });
}

const list = (organizationId) => CacheEntry.findAll({ where: { organizationId, expiresAt: { [Op.gt]: new Date() } }, order: [['hits', 'DESC'], ['id', 'DESC']], limit: 100 });
const purge = (organizationId, id) => CacheEntry.destroy({ where: { organizationId, ...(id ? { id } : {}) } });
const purgeExpired = () => CacheEntry.destroy({ where: { expiresAt: { [Op.lte]: new Date() } } });

module.exports = { normalize, keyFor, lookup, store, recordHit, list, purge, purgeExpired };
