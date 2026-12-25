// Feature 9: approval queue
const { app, db, request, world, login, newKey, chat } = require('../../../core/tests/helper');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const approvals = require('../services/approvalService');

let w, manager;
before(async () => { w = await world(); manager = await login('manager@a.example'); });
let key, pr;
let n = 0;
beforeEach(async () => {
  await w.a.org.update({ walletBalance: 50 });
  await db.Department.update({ suspended: false, suspendReason: null, tokensUsed: 0, monthlyTokenBudget: 1_000_000 }, { where: { id: w.a.dept.id } });
  if (!n) await db.PolicyRule.create({ organizationId: w.a.org.id, name: 'codes', ruleKey: 'c', kind: 'codeword', pattern: 'Bluebird', action: 'review', weight: 45, status: 'active' });
  key = await newKey(w.a.dept);
  const r = await chat(key, `Bluebird question ${n += 1} for ana@mail.example`);
  assert.equal(r.status, 202);
  pr = await db.PromptRequest.findOne({ where: { ref: r.body.ref } });
});
const approve = () => manager.post(`/approvals/${pr.id}/approve`, { feedback: 'fine' });
const poll = async () => (await request(app).get(`/api/v1/requests/${pr.ref}`).set('authorization', `Bearer ${key}`)).body;

test('a held prompt is encrypted in the database, and a manager can read it', async () => {
  assert.doesNotMatch(JSON.stringify(pr), /ana@mail/);
  assert.match((await manager.get(`/approvals/${pr.id}`)).text, /ana@mail\.example/);
  assert.equal((await poll()).status, 'pending_review');
});

test('approve sends the prompt, books the cost and gives the answer to the client', async () => {
  const cost = await db.LedgerEntry.count();
  await approve();
  const s = await poll();
  assert.equal(s.status, 'approved');
  assert.match(s.output, /ana@mail\.example/);
  await pr.reload();
  assert.deepEqual([pr.reviewedBy, pr.encryptedPayload], ['manager@a.example', null]);
  assert.doesNotMatch(pr.sanitizedPrompt, /ana@mail/);
  assert.equal(await db.LedgerEntry.count(), cost + 1);
});

test('reject needs a reason, and the client gets it', async () => {
  assert.equal((await manager.post(`/approvals/${pr.id}/reject`)).status, 400);
  await manager.post(`/approvals/${pr.id}/reject`, { feedback: 'Not public yet' });
  assert.deepEqual(await poll(), { ref: pr.ref, status: 'rejected', threat_score: 45, feedback: 'Not public yet' });
  assert.equal((await approve()).status, 409);
});

for (const [name, breakIt, repair, reason] of [
  ['the wallet is empty', () => w.a.org.update({ walletBalance: 0 }), () => w.a.org.update({ walletBalance: 50 }), /wallet is empty/],
  ['the budget is used up', () => db.Department.update({ tokensUsed: 1_000_000 }, { where: { id: w.a.dept.id } }), () => db.Department.update({ tokensUsed: 0 }, { where: { id: w.a.dept.id } }), /budget exhausted/],
  ['the department is suspended', () => db.Department.update({ suspended: true, suspendReason: 'manual' }, { where: { id: w.a.dept.id } }), () => db.Department.update({ suspended: false }, { where: { id: w.a.dept.id } }), /suspended/],
  ['the provider is down', () => w.a.provider.update({ type: 'mock-fail' }), () => w.a.provider.update({ type: 'mock' }), /providers failed/],
]) {
  test(`BUG FIX: when ${name}, the prompt is not sent and stays in the queue`, async () => {
    await breakIt();
    const ledger = await db.LedgerEntry.count();
    await approve();
    await pr.reload();
    assert.equal(pr.status, 'pending_review');
    assert.ok(pr.encryptedPayload, 'the prompt is kept');
    assert.match(pr.releaseError, reason);
    assert.equal(await db.LedgerEntry.count(), ledger);
    assert.match((await manager.get('/approvals')).text, reason);
    await repair();
    await approve();
    assert.equal((await poll()).status, 'approved');
  });
}

test('two managers clicking at the same time release the prompt only once', async () => {
  const ledger = await db.LedgerEntry.count();
  const results = await Promise.allSettled([1, 2, 3].map(() => approvals.approve('m', w.a.org.id, pr.id)));
  assert.equal(results.filter((r) => r.status === 'fulfilled' && r.value.released).length, 1);
  assert.equal(await db.LedgerEntry.count(), ledger + 1);
});

test('a release that was cut off goes back to the queue', async () => {
  await pr.update({ status: 'releasing' });
  await approvals.recoverStuck();
  assert.equal((await pr.reload()).status, 'releasing', 'a running release is not touched');
  await approvals.recoverStuck(-1000);
  assert.equal((await pr.reload()).status, 'pending_review');
});
