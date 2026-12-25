// Feature 18: append-only audit log. Each row holds the hash of the row before it (a hash chain).
const { Op } = require('sequelize');
const { AuditLog, AuditHead, inTransaction } = require('../../../core/models');
const { sha256, hmac } = require('../../../core/services/crypto');

const HIDDEN = new Set(['encryptedKey', 'keyHash', 'secret', 'encryptedSecret', 'passwordHash', 'encryptedPayload', 'sessionVersion', 'createdAt', 'updatedAt']);

// A plain copy of a row, taken before a change. Secrets are removed.
function snapshot(row) {
  if (!row) return null;
  return JSON.parse(JSON.stringify(row, (key, value) => (HIDDEN.has(key) ? undefined : value)));
}

const rowHash = (prev, r, time) => sha256(JSON.stringify([prev, r.actor, r.action, r.entityType, r.entityId, r.before, r.after, time]));
const headMac = (count, hash) => hmac(`${count}|${hash}`);

async function record({ actor, action, entityType, entityId, before, after, organizationId }) {
  const entry = {
    actor: actor || 'system', action, entityType: entityType || null, entityId: String(entityId ?? ''),
    before: snapshot(before), after: snapshot(after), organizationId: organizationId || null,
  };
  return inTransaction(async (t) => {
    let head = await AuditHead.findByPk(1, { transaction: t, lock: t.LOCK.UPDATE });
    if (!head) {
      // A missing head with existing rows means somebody removed it. The chain then shows a break here.
      const count = await AuditLog.count({ transaction: t });
      const start = count ? 'HEAD-MISSING' : 'GENESIS';
      head = await AuditHead.create({ id: 1, count, hash: start, mac: headMac(count, start) }, { transaction: t });
    }
    const createdAt = new Date();
    const hash = rowHash(head.hash, entry, createdAt.toISOString());
    const row = await AuditLog.create({ ...entry, prevHash: head.hash, hash, createdAt }, { transaction: t });
    await head.update({ count: head.count + 1, hash, mac: headMac(head.count + 1, hash) }, { transaction: t });
    return row;
  });
}

// Checks the whole chain. Returns null when it is fine, or { id, reason } for the first problem.
async function verifyChain() {
  let prev = 'GENESIS';
  let count = 0;
  let lastId = 0;
  for (;;) {
    const rows = await AuditLog.findAll({ where: { id: { [Op.gt]: lastId } }, order: [['id', 'ASC']], limit: 500 });
    for (const r of rows) {
      if (r.prevHash !== prev) return { id: r.id, reason: 'an entry before this one is missing' };
      if (r.hash !== rowHash(prev, r, new Date(r.createdAt).toISOString())) return { id: r.id, reason: 'this entry was changed' };
      prev = r.hash;
      lastId = r.id;
      count += 1;
    }
    if (rows.length < 500) break;
  }
  const head = await AuditHead.findByPk(1);
  if (!head) return count ? { id: lastId, reason: 'the signed end marker is missing' } : null;
  if (head.mac !== headMac(head.count, head.hash)) return { id: lastId, reason: 'the signed end marker was changed' };
  if (head.count !== count || head.hash !== prev) return { id: lastId, reason: 'newer entries were deleted' };
  return null;
}

// Field by field difference, for the page.
function diff(before, after) {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  const out = [];
  for (const field of keys) {
    const x = before?.[field];
    const y = after?.[field];
    if (JSON.stringify(x) !== JSON.stringify(y)) out.push({ field, before: x === undefined ? '∅' : JSON.stringify(x), after: y === undefined ? '∅' : JSON.stringify(y) });
  }
  return out;
}

const ENTITY_TYPES = ['Organization', 'Department', 'Employee', 'Provider', 'ApiKey', 'PolicyRule', 'PromptTemplate', 'Plan', 'AlertChannel', 'Incident', 'PromptRequest', 'CacheEntry'];

async function list(organizationId, { entityType, action }) {
  const where = { organizationId };
  if (entityType) where.entityType = entityType;
  if (action) where.action = { [Op.substring]: action };
  const rows = await AuditLog.findAll({ where, order: [['id', 'DESC']], limit: 200 });
  return rows.map((r) => ({ ...r.get({ plain: true }), changes: diff(r.before, r.after) }));
}

module.exports = { record, snapshot, verifyChain, diff, list, ENTITY_TYPES };
