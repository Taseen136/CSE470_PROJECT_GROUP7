// Feature 3: ephemeral client keys with rolling refresh.
// A key lives ttlSeconds. The client calls POST /api/v1/keys/refresh before expiry; it gets a new key
// in the same session, and the old key keeps working for a short grace window so in-flight requests don't drop.
const { Op } = require('sequelize');
const { ApiKey, Department } = require('../models');
const { sha256, randomToken } = require('./crypto');

const MIN_TTL = 5, MAX_TTL = 60;
const GRACE_MS = Number(process.env.KEY_GRACE_MS || 10000);
const clampTtl = (t) => Math.min(MAX_TTL, Math.max(MIN_TTL, Number(t) || 30));

async function issue({ departmentId, ttlSeconds, label, rpmLimit, tpmLimit, sessionId }) {
  const raw = `psk_${randomToken(24)}`;
  const ttl = clampTtl(ttlSeconds);
  const key = await ApiKey.create({
    departmentId, label, ttlSeconds: ttl, prefix: raw.slice(0, 10), keyHash: sha256(raw),
    sessionId: sessionId || `ses_${randomToken(9)}`, expiresAt: new Date(Date.now() + ttl * 1000),
    ...(rpmLimit ? { rpmLimit } : {}), ...(tpmLimit ? { tpmLimit } : {}),
  });
  return { raw, key };
}

// Returns { key } or { error, status }
async function validate(raw) {
  if (!raw) return { error: 'Missing API key', status: 401 };
  const key = await ApiKey.findOne({ where: { keyHash: sha256(raw) }, include: Department });
  if (!key || key.revoked) return { error: 'Invalid or revoked API key', status: 401 };
  const now = Date.now();
  const alive = key.expiresAt.getTime() > now || (key.graceUntil && key.graceUntil.getTime() > now);
  if (!alive) return { error: 'API key expired; call /api/v1/keys/refresh', status: 401 };
  return { key };
}

async function refresh(raw) {
  const v = await validate(raw);
  if (v.error) return v;
  const old = v.key;
  const { raw: newRaw, key } = await issue({
    departmentId: old.departmentId, ttlSeconds: old.ttlSeconds, label: old.label,
    rpmLimit: old.rpmLimit, tpmLimit: old.tpmLimit, sessionId: old.sessionId,
  });
  // carry circuit-breaker state forward so a refresh can't be used to escape a lock
  if (old.circuitOpenUntil) await key.update({ circuitOpenUntil: old.circuitOpenUntil });
  const graceUntil = new Date(Math.min(old.expiresAt.getTime(), Date.now()) + GRACE_MS);
  await old.update({ graceUntil, expiresAt: new Date(Math.min(old.expiresAt.getTime(), Date.now())) });
  return { raw: newRaw, key };
}

async function revokeSession(sessionId) {
  return ApiKey.update({ revoked: true }, { where: { sessionId } });
}

async function purgeExpired(olderThanMs = 3600e3) {
  return ApiKey.destroy({ where: { expiresAt: { [Op.lt]: new Date(Date.now() - olderThanMs) } } });
}

module.exports = { issue, validate, refresh, revokeSession, purgeExpired, clampTtl, MIN_TTL, MAX_TTL };
