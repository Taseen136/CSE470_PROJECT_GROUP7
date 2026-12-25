// Feature 7: rate limiter and circuit breaker
const { app, db, request, world, login, newKey, chat } = require('../../../core/tests/helper');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const limiter = require('../services/rateLimiter');
const { sha256 } = require('../../../core/services/crypto');

let w;
before(async () => { w = await world(); });
beforeEach(() => limiter.clearAll());
const many = async (key, n) => { const codes = []; for (let i = 0; i < n; i++) codes.push((await chat(key, `ping ${i}`)).status); return codes; };

test('requests above the limit get 429 with Retry-After', async () => {
  const key = await newKey(w.a.dept, { rpmLimit: 4 });
  assert.deepEqual(await many(key, 5), [200, 200, 200, 200, 429]);
  const r = await chat(key, 'again');
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers['retry-after']) > 0);
});

test('150% of the limit trips the breaker, and a refresh does not reset it', async () => {
  const key = await newKey(w.a.dept, { rpmLimit: 2 });
  assert.deepEqual(await many(key, 4), [200, 200, 429, 429]);
  const row = await db.ApiKey.findOne({ where: { keyHash: sha256(key) } });
  assert.ok(row.circuitOpenUntil > new Date());
  limiter.clearAll(); // even with empty windows the breaker stays open
  assert.match((await chat(key, 'x')).body.error, /Circuit breaker open/);
  const next = (await request(app).post('/api/v1/keys/refresh').set('authorization', `Bearer ${key}`)).body.key;
  assert.equal((await chat(next, 'x')).status, 429);
  const manager = await login('manager@a.example');
  await manager.post(`/keys/${row.id}/reset-breaker`);
  assert.equal((await chat(next, 'x')).status, 200);
});

test('tokens per minute are limited too', async () => {
  const key = await newKey(w.a.dept, { tpmLimit: 100 });
  const r = await chat(key, 'a word '.repeat(70)); // about 122 tokens: over the limit, under the breaker
  assert.equal(r.status, 429);
  assert.match(r.body.error, /Token limit/);
});

test('BUG FIX: the plan limits all keys of an organization together', async () => {
  await w.plan.update({ rpmCeiling: 3 });
  const keys = [await newKey(w.a.dept), await newKey(w.a.dept), await newKey(w.a.dept2)];
  const codes = [];
  for (const k of [...keys, keys[1]]) codes.push(await chat(k, 'x'));
  assert.equal(codes.at(-1).status, 429);
  assert.match(codes.at(-1).body.error, /plan allows 3 requests/);
  assert.equal((await chat(await newKey(w.b.dept), 'x')).status, 200, 'another organization is not affected');
  await w.plan.update({ rpmCeiling: 1000 });
});

test('old requests leave the 60-second window', async () => {
  const key = { sessionId: 's', rpmLimit: 1, tpmLimit: 100 };
  assert.equal((await limiter.check(key, 1, { organizationId: 9 }, 1_000)).ok, true);
  assert.equal((await limiter.check(key, 1, { organizationId: 9 }, 61_000)).ok, true);
  limiter.cleanup(200_000);
  assert.deepEqual(limiter.stats('s', 200_000), { rpm: 0, tpm: 0 });
});
