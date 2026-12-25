// Feature 13: subscription plans
const { db, world, login, newKey, chat } = require('../../../core/tests/helper');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const plans = require('../services/planService');

let w, platform;
const form = { name: 'Gold', maxSeats: 20, rpmCeiling: 60, logRetentionDays: 7, monthlyPrice: 10.5 };
before(async () => { w = await world(); platform = await login('platform@x.example'); });

test('the platform admin can create, change, switch off and delete a plan', async () => {
  await platform.post('/plans', form);
  const p = await db.Plan.findOne({ where: { name: 'Gold' } });
  assert.equal((await platform.post('/plans', form)).status, 400, 'the name is taken');
  assert.equal((await platform.post('/plans', { ...form, name: 'Bad', maxSeats: 0 })).status, 400);
  await platform.put(`/plans/${p.id}`, { ...form, monthlyPrice: 12 });
  assert.equal(Number((await p.reload()).monthlyPrice), 12);
  await platform.post(`/plans/${p.id}/toggle`);
  assert.equal((await p.reload()).active, false);
  await platform.del(`/plans/${p.id}`);
  assert.equal(await db.Plan.findByPk(p.id), null);
});

test('a plan in use cannot be deleted or made smaller than the used seats', async () => {
  assert.equal((await platform.del(`/plans/${w.plan.id}`)).status, 400);
  assert.equal((await platform.put(`/plans/${w.plan.id}`, { ...form, name: 'Test plan', maxSeats: 2 })).status, 400);
  const small = await db.Plan.create({ name: 'Tiny', maxSeats: 1, rpmCeiling: 1, logRetentionDays: 1, monthlyPrice: 1 });
  assert.equal((await platform.put(`/orgs/${w.a.org.id}`, { name: 'Org A', planId: small.id })).status, 400);
});

test('BUG FIX: logs older than the plan allows are deleted, everything else stays', async () => {
  const key = await newKey(w.a.dept);
  const ref = async (text) => (await chat(key, text)).body.ref;
  const [old, fresh, held] = [await ref('old'), await ref('fresh'), await ref('held')];
  const old40 = { createdAt: new Date(Date.now() - 40 * 86400e3) }; // the plan keeps logs for 30 days
  await db.PromptRequest.update(old40, { where: { ref: [old, held] }, silent: true });
  await db.PromptRequest.update({ status: 'pending_review' }, { where: { ref: held } });
  const [ledger, audit] = [await db.LedgerEntry.count(), await db.AuditLog.count()];
  assert.equal(await plans.applyRetention(), 1);
  assert.deepEqual((await db.PromptRequest.findAll({ order: [['id', 'ASC']] })).map((r) => r.ref), [fresh, held]);
  assert.equal(await db.LedgerEntry.count(), ledger, 'cost records stay');
  assert.equal(await db.AuditLog.count(), audit);
});
