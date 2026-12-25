// Feature 15: wallet and invoices
const { db, world, login, newKey, chat } = require('../../../core/tests/helper');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const billing = require('../services/billingService');
const { period } = require('../../../core/services/util');

let w, admin;
before(async () => { w = await world(); admin = await login('admin@a.example'); });
const balance = async () => Number((await w.a.org.reload()).walletBalance);

test('a top-up is added to the balance and written down', async () => {
  await admin.post('/wallet/topup', { amount: '25.50', method: 'simulated-bank' });
  assert.equal(await balance(), 75.5);
  const tx = await db.WalletTransaction.findOne({ where: { type: 'topup' } });
  assert.deepEqual([Number(tx.amount), Number(tx.balanceAfter), tx.method], [25.5, 75.5, 'simulated-bank']);
});

test('a prompt costs exactly its tokens times the price', async () => {
  const before = await balance();
  const { usage } = (await chat(await newKey(w.a.dept), 'What does this cost?')).body;
  assert.ok(Math.abs(usage.cost_usd - (usage.prompt_tokens + usage.completion_tokens) / 1000) < 1e-6);
  assert.ok(Math.abs(before - await balance() - usage.cost_usd) < 1e-6);
});

test('changes at the same time do not lose money', async () => {
  const before = await balance();
  await Promise.all([...Array.from({ length: 10 }, () => billing.deduct(w.a.org.id, 1, 'x')), billing.topUp('t', w.a.org.id, 5)]);
  assert.ok(Math.abs(before - 5 - await balance()) < 1e-6);
});

test('an alert goes out once when the balance gets low, and an empty wallet stops prompts', async () => {
  await db.AlertChannel.create({ organizationId: w.a.org.id, name: 'c', type: 'email', target: 'x@a.example', events: ['wallet.low'], minThreatScore: 0 });
  await w.a.org.update({ walletBalance: 6 });
  for (const amount of [2, 1]) await billing.deduct(w.a.org.id, amount, 'x');
  assert.equal(await db.AlertEvent.count({ where: { event: 'wallet.low' } }), 1);
  await w.a.org.update({ walletBalance: 0 });
  const r = await chat(await newKey(w.a.dept), 'x');
  assert.equal(r.status, 402);
  assert.match(r.body.error, /wallet is empty/);
});

test('an invoice adds the plan fee and the usage, and can be downloaded as PDF', async () => {
  await db.LedgerEntry.bulkCreate([{ departmentId: w.a.dept.id, period: '2026-04', model: 'm', tokens: 100, cost: 1.25 }, { departmentId: w.a.dept.id, period: '2026-04', model: 'm', tokens: 50, cost: 2 }]);
  await admin.post('/wallet/invoices', { period: '2026-04' });
  await admin.post('/wallet/invoices', { period: '2026-04' });
  const all = await db.Invoice.findAll({ where: { period: '2026-04' } });
  assert.equal(all.length, 1, 'a second click updates the same invoice');
  assert.deepEqual([Number(all[0].planFee), Number(all[0].usageCost), Number(all[0].total), Number(all[0].totalTokens)], [100, 3.25, 103.25, 150]);
  const pdf = await admin.agent.get(`/wallet/invoices/${all[0].id}.pdf`).buffer(true).parse((res, done) => { const c = []; res.on('data', (x) => c.push(x)); res.on('end', () => done(null, Buffer.concat(c))); });
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await admin.post('/wallet/invoices', { period: '2099-01' })).status, 400);
});

test('BUG FIX: after a month ends, every organization gets one invoice without a click', async () => {
  const now = new Date();
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 3));
  assert.equal(await billing.invoiceLastMonth(nextMonth), 2);
  assert.equal(await billing.invoiceLastMonth(nextMonth), 0, 'only once');
  assert.equal(await db.Invoice.count({ where: { period: period() } }), 2);
});
