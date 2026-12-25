// Feature 17: prompt templates
const { db, world, login, newKey } = require('../../../core/tests/helper');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const templates = require('../services/templateService');

let w, manager, t;
before(async () => { w = await world(); manager = await login('manager@a.example'); });
const latest = () => db.PromptTemplate.findOne({ where: { templateKey: t.templateKey, isLatest: true } });

test('placeholders are found and filled in', () => {
  assert.deepEqual(templates.extract('Hi {{name}}, about {{ topic }} {{name}}'), ['name', 'topic']);
  assert.equal(templates.render('Hi {{name}} {{x}}', { name: 'Ana' }), 'Hi Ana {{x}}');
  assert.equal(templates.render('{{a}}', { a: '$& {{b}}', b: 'no' }), '$& {{b}}', 'a value is never read as a pattern');
  assert.deepEqual(templates.missing('{{a}} {{constructor}}', { a: 1 }), ['constructor']);
});

test('editing makes a new version, and an old version can be restored', async () => {
  await manager.post('/templates', { name: 'Letter', body: 'Dear {{name}}', departmentId: w.a.dept.id });
  t = await db.PromptTemplate.findOne({ where: { name: 'Letter' } });
  await manager.put(`/templates/${t.id}`, { name: 'Letter', body: 'Hello {{name}}' });
  let l = await latest();
  assert.deepEqual([l.version, l.body], [2, 'Hello {{name}}']);
  assert.equal((await manager.put(`/templates/${t.id}`, { name: 'x', body: 'x' })).status, 400, 'an old version cannot be edited');
  await manager.post(`/templates/${t.id}/restore`);
  l = await latest();
  assert.deepEqual([l.version, l.body], [3, 'Dear {{name}}']);
  assert.equal(await db.PromptTemplate.count({ where: { templateKey: t.templateKey, isLatest: true } }), 1);
});

test('a locked template cannot be changed, restored or deleted', async () => {
  const l = await latest();
  await manager.post(`/templates/${l.id}/lock`);
  assert.equal((await manager.put(`/templates/${l.id}`, { name: 'x', body: 'x' })).status, 400);
  assert.equal((await manager.post(`/templates/${t.id}/restore`)).status, 400);
  assert.equal((await manager.del(`/templates/${l.id}`)).status, 400);
  await manager.post(`/templates/${l.id}/lock`);
  assert.equal((await manager.put(`/templates/${l.id}`, { name: 'Letter', body: 'Dear {{name}} {{city}}' })).status, 302);
});

test('BUG FIX: a filled template can be sent to the gateway', async () => {
  const l = await latest();
  const half = (await manager.get(`/templates/${l.id}?render=1&name=Ana`)).text;
  assert.match(half, /Still empty: city/);
  assert.doesNotMatch(half, /action="\/gateway\/playground"/);
  const full = (await manager.get(`/templates/${l.id}?render=1&name=Ana&city=Dhaka`)).text;
  assert.match(full, /action="\/gateway\/playground"/);
  assert.match(full, /name="prompt" value="Dear Ana Dhaka"/);
  await manager.post('/gateway/playground', { key: await newKey(w.a.dept), prompt: 'Dear Ana Dhaka' });
  assert.match((await manager.get('/gateway')).text, /HTTP <b>200<\/b>/);
});

test('employees read shared templates of their organization but cannot change them', async () => {
  const mine = await db.PromptTemplate.create({ departmentId: w.a.dept2.id, name: 'Shared one', body: 'x', templateKey: 's1', shared: true });
  const hidden = await db.PromptTemplate.create({ departmentId: w.a.dept2.id, name: 'Private one', body: 'x', templateKey: 's2' });
  const u = await login('employee@a.example');
  assert.equal((await u.get(`/templates/${mine.id}`)).status, 200);
  assert.equal((await u.get(`/templates/${hidden.id}`)).status, 404);
  assert.equal((await u.post('/templates', { name: 'x', body: 'x', departmentId: w.a.dept.id })).status, 403);
  assert.equal((await u.post(`/templates/${mine.id}/lock`)).status, 403);
});
