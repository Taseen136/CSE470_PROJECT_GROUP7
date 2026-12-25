// Feature 3: short-lived client keys with rolling refresh.
// A key lives 5 to 60 seconds. The client calls POST /api/v1/keys/refresh before it ends and gets a new key in the
// same session. The old key keeps working for a short grace time, so requests on their way are not dropped.
const { Op } = require('sequelize');
const { ApiKey, Department } = require('../../../core/models');
const { sha256, randomToken } = require('../../../core/services/crypto');
const { findOr404, badRequest } = require('../../../core/services/errors');
const env = require('../../../core/config/env');
const audit = require('../../member1/services/auditService');
const limiter = require('./rateLimiter');

const MIN_TTL = 5, MAX_TTL = 60;
const RECENT_MS = 600e3; // the page also shows keys that ended in the last 10 minutes
const clampTtl = (t) => Math.min(MAX_TTL, Math.max(MIN_TTL, Number(t) || 30));

async function issue({ departmentId, ttlSeconds, label, rpmLimit, tpmLimit, sessionId, allowDetokenize = true, circuitOpenUntil = null }) {
  const raw = `psk_${randomToken(24)}`;
  const ttl = clampTtl(ttlSeconds);
  const key = await ApiKey.create({
    departmentId, label, ttlSeconds: ttl, prefix: raw.slice(0, 10), keyHash: sha256(raw), allowDetokenize, circuitOpenUntil,
    sessionId: sessionId || `ses_${randomToken(9)}`, expiresAt: new Date(Date.now() + ttl * 1000),
    ...(rpmLimit ? { rpmLimit } : {}), ...(tpmLimit ? { tpmLimit } : {}),
  });
  return { raw, key }; // the raw key is shown once and never stored
}

// Returns { key } or { error, status }.
async function validate(raw) {
  if (!raw) return { error: 'Missing API key', status: 401 };
  const key = await ApiKey.findOne({ where: { keyHash: sha256(raw) }, include: Department });
  if (!key || key.revoked) return { error: 'Invalid or revoked API key', status: 401 };
  const now = Date.now();
  if (key.expiresAt.getTime() <= now && !(key.graceUntil?.getTime() > now)) return { error: 'API key expired', status: 401 };
  return { key };
}

async function refresh(raw) {
  const v = await validate(raw);
  if (v.error) return v;
  const old = v.key;
  const now = Date.now();
  // Only one request can rotate a key. Without this check one key could be turned into many.
  const [won] = await ApiKey.update({ graceUntil: new Date(now + env.keyGraceMs), expiresAt: new Date(now) }, { where: { id: old.id, graceUntil: null, revoked: false } });
  if (!won) return { error: 'This key was already refreshed. Use the newer key.', status: 401 };
  // Limits, PII rights and an open circuit breaker move to the new key, so a refresh is no way around them.
  return issue({
    departmentId: old.departmentId, ttlSeconds: old.ttlSeconds, label: old.label, rpmLimit: old.rpmLimit, tpmLimit: old.tpmLimit,
    sessionId: old.sessionId, allowDetokenize: old.allowDetokenize, circuitOpenUntil: old.circuitOpenUntil,
  });
}

// ---- used by the Keys page ----
async function overview(departmentIds, now = Date.now()) {
  const rows = await ApiKey.findAll({
    where: { departmentId: departmentIds, [Op.or]: [{ expiresAt: { [Op.gt]: new Date(now - RECENT_MS) } }, { circuitOpenUntil: { [Op.gt]: new Date(now) } }] },
    include: Department, order: [['createdAt', 'DESC']], limit: 100,
  });
  return rows.map((k) => {
    const secondsLeft = Math.round((k.expiresAt.getTime() - now) / 1000);
    const state = k.revoked ? 'revoked' : secondsLeft > 0 ? 'live' : k.graceUntil?.getTime() > now ? 'grace' : 'expired';
    return { ...k.get({ plain: true }), keyHash: undefined, secondsLeft, state, breakerOpen: k.circuitOpenUntil?.getTime() > now, traffic: limiter.stats(k.sessionId, now) };
  });
}

async function issueFor(actor, organizationId, departments, { departmentId, ...options }) {
  const dept = departments.find((d) => d.id === departmentId);
  if (!dept) throw badRequest('Unknown department.');
  const made = await issue({ departmentId, ...options });
  await audit.record({ actor, action: 'key.issue', entityType: 'ApiKey', entityId: made.key.id, after: made.key, organizationId });
  return made;
}

const find = (departmentIds, id) => findOr404(ApiKey, { id, departmentId: departmentIds });

async function revoke(actor, organizationId, departmentIds, id) {
  const { sessionId } = await find(departmentIds, id);
  await ApiKey.update({ revoked: true }, { where: { sessionId } });
  await audit.record({ actor, action: 'key.revoke_session', entityType: 'ApiKey', entityId: id, before: { sessionId, revoked: false }, after: { sessionId, revoked: true }, organizationId });
  return sessionId;
}

async function resetBreaker(actor, organizationId, departmentIds, id) {
  const { sessionId, circuitOpenUntil } = await find(departmentIds, id);
  await ApiKey.update({ circuitOpenUntil: null }, { where: { sessionId } });
  limiter.forget(sessionId);
  await audit.record({ actor, action: 'breaker.reset', entityType: 'ApiKey', entityId: id, before: { circuitOpenUntil }, after: { circuitOpenUntil: null }, organizationId });
}

// Background job: old keys are useless, so they are deleted after one hour.
const purgeExpired = (olderThanMs = 3600e3) => ApiKey.destroy({
  where: { expiresAt: { [Op.lt]: new Date(Date.now() - olderThanMs) }, [Op.or]: [{ circuitOpenUntil: null }, { circuitOpenUntil: { [Op.lt]: new Date() } }] },
});

module.exports = { issue, validate, refresh, overview, issueFor, revoke, resetBreaker, purgeExpired, clampTtl, MIN_TTL, MAX_TTL };
