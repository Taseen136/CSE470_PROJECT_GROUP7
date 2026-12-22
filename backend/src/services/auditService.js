// Feature 18: append-only, hash-chained audit log with before/after diffs
const { AuditLog } = require('../models');
const { sha256 } = require('./crypto');

const plain = (o) => (o && typeof o.get === 'function' ? o.get({ plain: true }) : o || null);
const strip = (o) => {
  if (!o) return null;
  const c = { ...o };
  for (const k of ['encryptedKey', 'keyHash', 'secret', 'createdAt', 'updatedAt']) delete c[k];
  return c;
};

exports.record = async ({ actor, action, entityType, entityId, before, after, organizationId }) => {
  const last = await AuditLog.findOne({ order: [['id', 'DESC']] });
  const prevHash = last ? last.hash : 'GENESIS';
  const b = strip(plain(before));
  const a = strip(plain(after));
  const ts = new Date().toISOString();
  const hash = sha256(JSON.stringify([prevHash, actor, action, entityType, String(entityId), b, a, ts]));
  return AuditLog.create({ actor: actor || 'system', action, entityType, entityId: String(entityId ?? ''), before: b, after: a,
    prevHash, hash, organizationId: organizationId || null, createdAt: ts });
};

// Field-level diff for display
exports.diff = (before, after) => {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  const out = [];
  for (const k of keys) {
    const x = before ? before[k] : undefined;
    const y = after ? after[k] : undefined;
    if (JSON.stringify(x) !== JSON.stringify(y)) out.push({ field: k, before: x, after: y });
  }
  return out;
};

// Recomputes the chain; returns the first broken entry id or null when intact
exports.verifyChain = async () => {
  const rows = await AuditLog.findAll({ order: [['id', 'ASC']] });
  let prev = 'GENESIS';
  for (const r of rows) {
    const ts = new Date(r.createdAt).toISOString();
    const h = sha256(JSON.stringify([prev, r.actor, r.action, r.entityType, r.entityId, r.before, r.after, ts]));
    if (r.prevHash !== prev || r.hash !== h) return r.id;
    prev = r.hash;
  }
  return null;
};
