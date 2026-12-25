// Feature 16: response cache
const { db, world, login, newKey, chat } = require('../../../core/tests/helper');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const cache = require('../services/cacheService');

let w;
before(async () => { w = await world(); });
const keyOf = (content, model = 'm', org = 1, role = 'user') => cache.keyFor([{ role, content }], model, org);

test('case and extra spaces do not matter', () => { assert.equal(keyOf('What is  a Mutex?'), keyOf(' what is a mutex? ')); });

test('BUG FIX: symbols matter, so "C++" and "C" are different questions', () => {
  const texts = ['What is C?', 'What is C++?', 'What is C#?', '5+3', '5-3', '5*3', '53', '$5', '5%', 'a<b', 'a>b', 'yes', 'yes!'];
  assert.equal(new Set(texts.map((t) => keyOf(t))).size, texts.length);
});

test('organization, model and role are part of the key; code is compared exactly', () => {
  assert.notEqual(keyOf('x', 'm', 1), keyOf('x', 'm', 2));
  assert.notEqual(keyOf('x', 'm'), keyOf('x', 'n'));
  assert.notEqual(keyOf('x', 'm', 1, 'user'), keyOf('x', 'm', 1, 'system'));
  assert.notEqual(keyOf('```\nif x:\n  A\n```'), keyOf('```\nif x: a\n```'));
});

test('a repeated question costs nothing and saves tokens', async () => {
  const key = await newKey(w.a.dept);
  const first = await chat(key, 'Name three sorting algorithms.');
  const second = await chat(key, 'name three  SORTING algorithms.');
  assert.deepEqual([first.body.cached, second.body.cached], [false, true]);
  assert.equal(second.body.usage.cost_usd, 0);
  assert.equal(second.body.output, first.body.output);
  const e = await db.CacheEntry.findOne({ where: { organizationId: w.a.org.id } });
  assert.equal(e.hits, 1);
  assert.ok(e.tokensSaved > 0 && Number(e.costSaved) > 0);
  assert.equal((await chat(await newKey(w.b.dept), 'Name three sorting algorithms.')).body.cached, false, 'another organization does not get it');
});

test('C++ does not get the answer of C, through the whole gateway', async () => {
  const key = await newKey(w.a.dept);
  await chat(key, 'Explain C');
  const r = await chat(key, 'Explain C++');
  assert.equal(r.body.cached, false);
  assert.match(r.body.output, /C\+\+/);
});

test('answers with PII are not cached', async () => {
  const key = await newKey(w.a.dept);
  const n = await db.CacheEntry.count();
  await chat(key, 'Write to ana@mail.example');
  assert.equal(await db.CacheEntry.count(), n);
});

test('expired entries are not used, and a manager can delete entries', async () => {
  const key = await newKey(w.a.dept);
  await chat(key, 'Short lived question');
  await db.CacheEntry.update({ expiresAt: new Date(Date.now() - 1) }, { where: {} });
  assert.equal((await chat(key, 'Short lived question')).body.cached, false);
  const manager = await login('manager@a.example');
  await manager.post('/cache/purge');
  assert.equal(await db.CacheEntry.count({ where: { organizationId: w.a.org.id } }), 0);
  assert.equal(await db.CacheEntry.count({ where: { organizationId: w.b.org.id } }), 1);
});
