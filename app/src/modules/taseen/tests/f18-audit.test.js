// Feature 18: audit trail
const { db, world, login } = require('../../../core/tests/helper');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const audit = require('../services/auditService');
const { prepareDatabase } = require('../../../core/config/prepareDatabase');
const { isPostgres } = require('../../../core/config/database');

const sql = (text) => db.sequelize.query(text);
// Simulates an attacker who has full access to the database file and removes the protection first.
async function unprotected(work) {
  if (isPostgres) await sql('DROP TRIGGER audit_log_no_change ON "AuditLogs"');
  else { await sql('DROP TRIGGER audit_log_no_update'); await sql('DROP TRIGGER audit_log_no_delete'); }
  await work();
}
before(() => world());
beforeEach(async () => {
  await prepareDatabase({ reset: true });
  for (let i = 1; i <= 4; i++) await audit.record({ actor: 'ana', action: `test.${i}`, entityType: 'Plan', entityId: i, before: { n: i }, after: { n: i + 1 } });
});

test('a normal chain is fine', async () => { assert.equal(await audit.verifyChain(), null); });

test('BUG FIX: the database refuses UPDATE and DELETE, also with direct SQL', async () => {
  const refused = (e) => /immutable/.test(e.parent?.message);
  await assert.rejects(sql(`UPDATE "AuditLogs" SET actor = 'x'`), refused);
  await assert.rejects(sql('DELETE FROM "AuditLogs"'), refused);
  await assert.rejects(db.AuditLog.destroy({ where: { id: 1 } }));
  assert.equal(await db.AuditLog.count(), 4);
});

test('a changed entry is found', async () => {
  await unprotected(() => sql(`UPDATE "AuditLogs" SET actor = 'somebody else' WHERE id = 2`));
  assert.deepEqual(await audit.verifyChain(), { id: 2, reason: 'this entry was changed' });
});

test('a deleted entry in the middle is found', async () => {
  await unprotected(() => sql('DELETE FROM "AuditLogs" WHERE id = 2'));
  assert.equal((await audit.verifyChain()).id, 3);
});

test('BUG FIX: deleting the newest entries is found', async () => {
  await unprotected(() => sql('DELETE FROM "AuditLogs" WHERE id >= 3'));
  assert.match((await audit.verifyChain()).reason, /newer entries were deleted/);
});

test('BUG FIX: the end marker is signed, so it cannot be changed to hide a deletion', async () => {
  const third = await db.AuditLog.findByPk(3);
  await unprotected(() => sql('DELETE FROM "AuditLogs" WHERE id = 4'));
  await db.AuditHead.update({ count: 3, hash: third.hash }, { where: { id: 1 } });
  assert.match((await audit.verifyChain()).reason, /end marker was changed/);
  await db.AuditHead.destroy({ where: { id: 1 } });
  assert.match((await audit.verifyChain()).reason, /end marker is missing/);
});

test('entries written at the same time still make one chain', async () => {
  await Promise.all(Array.from({ length: 15 }, (_, i) => audit.record({ actor: 'x', action: `parallel.${i}` })));
  assert.equal(await db.AuditLog.count(), 19);
  assert.equal(await audit.verifyChain(), null);
});

test('the page shows who changed what, before and after', async () => {
  const w = await world();
  const admin = await login('admin@a.example');
  await admin.put(`/orgs/${w.a.org.id}`, { name: 'Renamed Org' });
  const page = (await admin.get('/audit?entityType=Organization')).text;
  assert.match(page, /admin@a\.example/);
  assert.match(page, /Org A/);
  assert.match(page, /Renamed Org/);
  assert.match(page, /Hash chain verified/);
});
