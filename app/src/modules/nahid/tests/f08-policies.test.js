// Feature 8: custom rules
const { db, world, login, newKey, chat, fakeServer } = require('../../../core/tests/helper');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const policy = require('../services/policyService');
const { encrypt } = require('../../../core/services/crypto');

let w, manager;
before(async () => { w = await world(); manager = await login('manager@a.example'); });
const rule = (extra) => ({ id: 1, name: 'r', kind: 'regex', flags: 'i', action: 'flag', weight: 10, version: 1, ...extra });
const words = (pattern) => rule({ kind: 'codeword', pattern });
const hits = (text, r) => policy.evaluate(text, [r]).triggered.length;
const save = (form) => manager.post('/policies', { name: 'r', kind: 'codeword', action: 'block', weight: 0, activate: 'on', ...form });

test('code words match whole words, in every alphabet', () => {
  assert.equal(hits('Status of project falcon?', words('Project Falcon, Orion')), 1);
  assert.equal(hits('Orionid meteors', words('Project Falcon, Orion')), 0);
  assert.equal(hits('Is this about C++ code', words('C++')), 1);
  assert.equal(hits('এটি গোপন প্রকল্প', words('গোপন')), 1);
});

test('BUG FIX: a word list like "," is refused and never matches', async () => {
  for (const pattern of [',', ' , , ', '\n', '!!!']) {
    assert.ok(policy.patternProblem({ kind: 'codeword', pattern }), JSON.stringify(pattern));
    assert.equal((await save({ pattern })).status, 400);
  }
  assert.equal(hits('any normal text', words('Falcon,,')), 0);
});

test('patterns that match everything, are broken or are too slow are refused', () => {
  for (const pattern of ['([', '', 'a*', '(a+)+$', '(x|x)*y|(\\w+\\s?)+$']) assert.ok(policy.patternProblem({ kind: 'regex', pattern, flags: '' }), pattern);
  assert.equal(policy.patternProblem({ kind: 'regex', pattern: '\\bproject\\s+x\\b', flags: 'i' }), null);
});

test('a slow rule cannot freeze the server: the prompt goes to a person', () => {
  const started = Date.now();
  const r = policy.evaluate(`${'a'.repeat(5000)}!`, [rule({ pattern: '(a+)+$' })]);
  assert.ok(Date.now() - started < 1000);
  assert.equal(r.action, 'review');
});

test('the strongest action wins, and the weights are added', () => {
  const r = policy.evaluate('alpha beta', [rule({ pattern: 'alpha', action: 'review', weight: 40 }), rule({ id: 2, pattern: 'beta', action: 'redact', weight: 10 })]);
  assert.deepEqual([r.action, r.score], ['review', 50]);
});

test('block, review, redact and flag work in the gateway', async () => {
  const server = await fakeServer(() => ({ json: { choices: [{ message: { content: 'ok' } }] } }));
  await w.a.provider.update({ type: 'openai', baseUrl: server.url, encryptedKey: encrypt('k') });
  for (const action of ['block', 'review', 'redact', 'flag']) await save({ name: action, pattern: `word${action}`, action });
  const send = async (action) => (await chat(await newKey(w.a.dept), [{ role: 'system', content: `system wordredact` }, { role: 'user', content: `this has word${action} inside` }])).status;
  assert.deepEqual([await send('block'), await send('review'), await send('redact'), await send('flag')], [403, 202, 200, 200]);
  assert.doesNotMatch(server.calls.map((c) => c.raw).join(), /wordredact/, 'redacted in every role');
  assert.match(server.calls[0].raw, /\[REDACTED\]/);
});

test('drafts do nothing, a change makes a new version, and old versions can come back', async () => {
  await save({ name: 'versioned', pattern: 'mango', activate: '' });
  const v1 = await db.PolicyRule.findOne({ where: { name: 'versioned' } });
  const status = async (text) => (await chat(await newKey(w.a.dept), text)).status;
  assert.equal(v1.status, 'draft');
  assert.equal(await status('mango'), 200);
  await manager.post(`/policies/${v1.id}/status`, { status: 'active' });
  assert.equal(await status('mango 1'), 403);
  await manager.put(`/policies/${v1.id}`, { name: 'versioned', kind: 'codeword', pattern: 'papaya', action: 'block', weight: 0 });
  const v2 = await db.PolicyRule.findOne({ where: { ruleKey: v1.ruleKey, version: 2 } });
  assert.deepEqual([await status('mango 2'), await status('papaya 2')], [403, 200], 'the draft does not count yet');
  await manager.post(`/policies/${v2.id}/status`, { status: 'active' });
  assert.deepEqual([await status('mango 3'), await status('papaya 3')], [200, 403]);
  await manager.post(`/policies/${v1.id}/status`, { status: 'active' });
  assert.deepEqual([await status('mango 4'), await status('papaya 4')], [403, 200]);
  await manager.del(`/policies/${v1.id}`);
  assert.equal(await db.PolicyRule.count({ where: { ruleKey: v1.ruleKey } }), 0);
});

test('a rule for one department does not touch another department', async () => {
  await db.DepartmentProvider.create({ departmentId: w.a.dept2.id, providerId: w.a.provider.id, priority: 1 });
  await save({ name: 'only legal', pattern: 'kiwi', departmentId: w.a.dept2.id });
  assert.equal((await chat(await newKey(w.a.dept), 'kiwi')).status, 200);
  assert.equal((await chat(await newKey(w.a.dept2), 'kiwi')).status, 403);
});
