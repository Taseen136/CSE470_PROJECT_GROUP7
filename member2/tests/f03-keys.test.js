// Feature 3: short-lived keys with refresh
const { app, db, request, world, login, newKey, chat } = require('../../../core/tests/helper');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const keys = require('../services/keyService');
const { sha256 } = require('../../../core/services/crypto');

let w;
before(async () => { w = await world(); });
const refresh = (raw) => request(app).post('/api/v1/keys/refresh').set('authorization', `Bearer ${raw}`);
const row = (raw) => db.ApiKey.findOne({ where: { keyHash: sha256(raw) } });

test('a missing or unknown key gives 401', async () => {
  assert.equal((await request(app).post('/api/v1/chat').send({ prompt: 'x' })).status, 401);
  assert.equal((await chat('psk_unknown', 'x')).status, 401);
});

test('only the hash of a key is stored', async () => {
  const raw = await newKey(w.a.dept);
  assert.ok(!JSON.stringify(await row(raw)).includes(raw));
});

test('a key lives 5 to 60 seconds and then stops', async () => {
  assert.deepEqual([(await keys.issue({ departmentId: w.a.dept.id, ttlSeconds: 1 })).key.ttlSeconds, (await keys.issue({ departmentId: w.a.dept.id, ttlSeconds: 999 })).key.ttlSeconds], [5, 60]);
  const raw = await newKey(w.a.dept);
  await (await row(raw)).update({ expiresAt: new Date(Date.now() - 1) });
  assert.equal((await chat(raw, 'x')).status, 401);
  assert.equal((await refresh(raw)).status, 401);
});

test('after a refresh the new key works, and the old one only for a short time', async () => {
  const old = await newKey(w.a.dept);
  const r = await refresh(old);
  assert.equal(r.status, 200);
  assert.notEqual(r.body.key, old);
  assert.equal((await chat(r.body.key, 'new key')).status, 200);
  assert.equal((await chat(old, 'request on its way')).status, 200);
  await (await row(old)).update({ graceUntil: new Date(Date.now() - 1) });
  assert.equal((await chat(old, 'too late')).status, 401);
});

test('one key can be refreshed only once, also when two requests come together', async () => {
  const raw = await newKey(w.a.dept);
  const codes = (await Promise.all([refresh(raw), refresh(raw), refresh(raw)])).map((r) => r.status).sort();
  assert.deepEqual(codes, [200, 401, 401]);
});

test('limits and PII rights move to the new key', async () => {
  const r = await refresh(await newKey(w.a.dept, { rpmLimit: 7, tpmLimit: 77, allowDetokenize: false }));
  const k = await row(r.body.key);
  assert.deepEqual([k.rpmLimit, k.tpmLimit, k.allowDetokenize], [7, 77, false]);
});

test('the Keys page shows a new key once, and revoke stops the whole session', async () => {
  const manager = await login('manager@a.example');
  await manager.post('/keys', { departmentId: w.a.dept.id, ttlSeconds: 60, allowDetokenize: 'on' });
  const raw = (await manager.get('/keys')).text.match(/psk_[\w-]{20,}/)[0];
  assert.doesNotMatch((await manager.get('/keys')).text, /psk_[\w-]{20,}/);
  const second = (await refresh(raw)).body.key;
  await manager.post(`/keys/${(await row(raw)).id}/revoke`);
  assert.equal((await chat(raw, 'x')).status, 401);
  assert.equal((await chat(second, 'x')).status, 401);
});

test('an employee gets standard limits and no original PII', async () => {
  const u = await login('employee@a.example');
  await u.post('/keys', { departmentId: w.a.dept.id, ttlSeconds: 60, rpmLimit: 99999, allowDetokenize: 'on' });
  const k = await row((await u.get('/keys')).text.match(/psk_[\w-]{20,}/)[0]);
  assert.equal(k.allowDetokenize, false);
  assert.equal(k.rpmLimit, 30);
});

test('old keys are deleted by the background job', async () => {
  await db.ApiKey.update({ expiresAt: new Date('2020-01-01'), createdAt: new Date('2020-01-01') }, { where: {}, silent: true });
  for (const job of require('..').jobs) await job.run();
  assert.equal(await db.ApiKey.count(), 0);
});
