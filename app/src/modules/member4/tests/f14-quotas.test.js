// Feature 14: token budgets and ledger
const { db, world, login, newKey, chat } = require('../../../core/tests/helper');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const quota = require('../services/quotaService');
const { period } = require('../../../core/services/util');

let w, admin;
before(async () => {
  w = await world();
  admin = await login('admin@a.example');
  await db.AlertChannel.create({ organizationId: w.a.org.id, name: 'all', type: 'email', target: 'x@a.example', events: ['budget.warning', 'budget.exhausted'], minThreatScore: 0 });
});
beforeEach(async () => {
  await db.AlertEvent.destroy({ where: {} });
  await w.a.dept.reload();
  await w.a.dept.update({ monthlyTokenBudget: 1000, tokensUsed: 0, suspended: false, suspendReason: null, budgetPeriod: period() });
});
const use = (tokens) => quota.recordUsage(w.a.dept, { tokens, cost: tokens / 1000, model: 'm' });
const events = async () => (await db.AlertEvent.findAll({ order: [['id', 'ASC']] })).map((e) => e.event);

test('one warning at 80%, one stop at 100%', async () => {
  await use(700);
  assert.deepEqual(await events(), []);
  await use(150);
  await use(50);
  assert.deepEqual(await events(), ['budget.warning']);
  await use(200);
  assert.deepEqual(await events(), ['budget.warning', 'budget.exhausted']);
  assert.deepEqual([w.a.dept.suspended, w.a.dept.suspendReason], [true, 'budget']);
  assert.equal((await chat(await newKey(w.a.dept), 'x')).status, 402);
});

test('a bigger budget lifts the stop; a manual stop stays', async () => {
  await use(1200);
  await admin.post(`/quotas/${w.a.dept.id}`, { monthlyTokenBudget: 1100 });
  assert.equal((await w.a.dept.reload()).suspended, true, 'still not enough');
  await admin.post(`/quotas/${w.a.dept.id}`, { monthlyTokenBudget: 5000 });
  assert.equal((await w.a.dept.reload()).suspended, false);
  await w.a.dept.update({ suspended: true, suspendReason: 'manual' });
  await admin.post(`/quotas/${w.a.dept.id}`, { monthlyTokenBudget: 9000 });
  assert.equal((await w.a.dept.reload()).suspended, true);
});

test('a new month starts at zero', async () => {
  await use(1200);
  await w.a.dept.update({ budgetPeriod: '2020-01' });
  assert.deepEqual(await quota.checkBudget(w.a.dept), { ok: true });
  assert.deepEqual([w.a.dept.tokensUsed, w.a.dept.budgetPeriod], [0, period()]);
});

test('parallel requests are all counted', async () => {
  await Promise.all(Array.from({ length: 10 }, async () => quota.recordUsage(await db.Department.findByPk(w.a.dept.id), { tokens: 10, cost: 0, model: 'm' })));
  assert.equal((await w.a.dept.reload()).tokensUsed, 100);
});

test('BUG FIX: totals use every ledger row, not only the newest 200', async () => {
  await db.LedgerEntry.destroy({ where: {} });
  await db.LedgerEntry.bulkCreate(Array.from({ length: 350 }, () => ({ departmentId: w.a.dept.id, period: '2026-03', model: 'big', tokens: 10, cost: 0.5 })));
  const o = await quota.overview(w.a.org.id, '2026-03');
  assert.deepEqual(o.total, { tokens: 3500, cost: 175, requests: 350 });
  assert.equal(o.byModel[0].requests, 350);
  assert.equal(o.ledger.length, 200);
  const page = (await admin.get('/quotas?period=2026-03')).text;
  assert.match(page, /3,500/);
  assert.match(page, /\$175\.0000/);
});
