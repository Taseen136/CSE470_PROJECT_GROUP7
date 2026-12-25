// Feature 2: provider vault and fallback order
const { db, world, login, newKey, chat, fakeServer } = require('../../../core/tests/helper');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { encrypt, decrypt } = require('../../../core/services/crypto');

let w, admin;
before(async () => { w = await world(); admin = await login('admin@a.example'); });
const make = async (name, type = 'mock', extra = {}) => {
  await admin.post('/providers', { name, type, model: `model-${name}`, apiKey: `sk-key-of-${name}-9999`, ...extra });
  return db.Provider.findOne({ where: { name } });
};

test('AES-256-GCM encrypts, decrypts and notices changes', () => {
  const blob = encrypt('sk-secret');
  assert.equal(decrypt(blob), 'sk-secret');
  assert.notEqual(blob, encrypt('sk-secret'), 'each time a different text');
  const [iv, tag, data] = blob.split('.');
  const changed = Buffer.from(data, 'base64');
  changed[0] ^= 1;
  assert.throws(() => decrypt([iv, tag, changed.toString('base64')].join('.')));
});

test('the API key is stored encrypted and only shown masked', async () => {
  const p = await make('vaulted');
  assert.ok(!p.encryptedKey.includes('sk-key'));
  assert.equal(decrypt(p.encryptedKey), 'sk-key-of-vaulted-9999');
  const page = (await admin.get('/providers')).text;
  assert.ok(page.includes('sk-k••••9999'));
  assert.ok(!page.includes('sk-key-of-vaulted'));
  const log = await db.AuditLog.findOne({ where: { action: 'provider.create' } });
  assert.doesNotMatch(JSON.stringify(log.after), /encryptedKey|sk-key/);
});

test('a provider can be edited, its key rotated, and it can be deleted', async () => {
  const p = await make('rotating');
  await admin.put(`/providers/${p.id}`, { model: 'new-model', apiKey: 'sk-new-key-123456', active: 'false' });
  await p.reload();
  assert.deepEqual([p.model, p.active, decrypt(p.encryptedKey)], ['new-model', false, 'sk-new-key-123456']);
  assert.ok(await db.AuditLog.findOne({ where: { action: 'provider.rotate_key' } }));
  await admin.del(`/providers/${p.id}`);
  assert.equal(await db.Provider.findByPk(p.id), null);
});

test('a new base URL needs the key again, so a stored key cannot be sent to a stranger', async () => {
  const server = await fakeServer(() => ({}));
  const p = await make('moving', 'openai');
  assert.equal((await admin.put(`/providers/${p.id}`, { baseUrl: server.url })).status, 400);
  assert.equal((await admin.put(`/providers/${p.id}`, { baseUrl: server.url, apiKey: 'sk-again-1234567' })).status, 302);
});

test('the fallback order is saved, and the gateway follows it', async () => {
  const [one, two] = [await make('one'), await make('two')];
  await admin.post(`/providers/chain/${w.a.dept.id}`, { providerIds: [two.id, one.id, ''] });
  const links = await db.DepartmentProvider.findAll({ where: { departmentId: w.a.dept.id }, order: [['priority', 'ASC']] });
  assert.deepEqual(links.map((l) => l.providerId), [two.id, one.id]);
  assert.equal((await chat(await newKey(w.a.dept), 'Who answers?')).body.provider, 'two');
  const page = (await admin.get('/providers')).text;
  assert.match(page, new RegExp(`<option value="${two.id}" selected>`));
});

test('BUG FIX: a provider of another organization cannot be put in the order', async () => {
  const before = await db.DepartmentProvider.findAll({ where: { departmentId: w.a.dept.id }, raw: true });
  const r = await admin.post(`/providers/chain/${w.a.dept.id}`, { providerIds: w.b.provider.id });
  assert.equal(r.status, 400);
  assert.deepEqual(await db.DepartmentProvider.findAll({ where: { departmentId: w.a.dept.id }, raw: true }), before);
});

test('BUG FIX: even a wrong link in the database never uses a key of another organization', async () => {
  await db.DepartmentProvider.destroy({ where: { departmentId: w.a.dept2.id } });
  await db.DepartmentProvider.create({ departmentId: w.a.dept2.id, providerId: w.b.provider.id, priority: 1 });
  assert.equal((await chat(await newKey(w.a.dept2), 'hello')).status, 503);
});
