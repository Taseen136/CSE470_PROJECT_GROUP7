// Feature 5: PII vault
const { app, db, request, world, newKey, chat, fakeServer } = require('../../../core/tests/helper');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const pii = require('../services/piiService');
const { encrypt } = require('../../../core/services/crypto');

let w, server;
before(async () => {
  w = await world();
  // A fake AI that repeats the last message, so its answer contains the tokens.
  server = await fakeServer((call) => ({ json: { choices: [{ message: { content: `You said: ${call.body.messages.at(-1).content}` } }] } }));
  await w.a.provider.update({ type: 'openai', baseUrl: server.url, encryptedKey: encrypt('k') });
});

test('it finds e-mails, phone numbers and real card numbers', () => {
  const r = pii.detect('Mail a.b@x.com, call +1 415 555 0134 or 01712-345678, card 4111 1111 1111 1111, not a card 1234 5678 9012 3456');
  assert.deepEqual(r.found.map((f) => f.kind).sort(), ['CARD', 'EMAIL', 'PHONE', 'PHONE']);
  assert.ok(r.text.includes('1234 5678 9012 3456'));
  assert.doesNotMatch(r.text, /a\.b@x|0134|345678|4111/);
});

test('normal numbers and dates are left alone', () => {
  for (const text of ['Version 1.2.3', 'on 2026-12-25 at 10:30', 'order 12345', 'we sold 1,234,567 units']) assert.equal(pii.detect(text).text, text);
});

test('BUG FIX: PII is masked in system, assistant and user messages', async () => {
  const r = await chat(await newKey(w.a.dept), [
    { role: 'system', content: 'The boss is sys@mail.example' }, { role: 'user', content: 'Hi' }, { role: 'assistant', content: 'I wrote to asst@mail.example' }, { role: 'user', content: 'Write to user@mail.example' },
  ]);
  assert.equal(r.status, 200);
  assert.equal(r.body.pii_redactions, 3);
  assert.doesNotMatch(server.calls.at(-1).raw, /mail\.example/);
  assert.equal(r.body.output, 'You said: Write to user@mail.example', 'the caller gets the original back');
  const pr = await db.PromptRequest.findOne({ where: { ref: r.body.ref } });
  assert.doesNotMatch(JSON.stringify(pr), /mail\.example/);
  const rows = await db.VaultEntry.findAll({ where: { requestRef: r.body.ref }, raw: true });
  assert.equal(rows.length, 3);
  assert.doesNotMatch(JSON.stringify(rows), /mail\.example/, 'the vault is encrypted');
});

test('a key without the right gets tokens, not the original PII', async () => {
  const key = await newKey(w.a.dept, { allowDetokenize: false });
  const r = await chat(key, 'Write to user@mail.example');
  assert.match(r.body.output, /\[\[PII_EMAIL_[a-z]+\]\]/);
  const s = await request(app).get(`/api/v1/requests/${r.body.ref}`).set('authorization', `Bearer ${key}`);
  assert.match(s.body.output, /\[\[PII_EMAIL_/);
});

test('BUG FIX: an expired vault entry is not restored, and the job deletes it', async () => {
  const key = await newKey(w.a.dept);
  const { ref } = (await chat(key, 'Write to late@mail.example')).body;
  const read = async () => (await request(app).get(`/api/v1/requests/${ref}`).set('authorization', `Bearer ${key}`)).body.output;
  assert.match(await read(), /late@mail\.example/);
  await db.VaultEntry.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { requestRef: ref } });
  assert.doesNotMatch(await read(), /late@mail/);
  await pii.purgeExpired();
  assert.equal(await db.VaultEntry.count({ where: { requestRef: ref } }), 0);
});

test('a copied token from another request is not restored', async () => {
  const first = (await chat(await newKey(w.a.dept), 'Write to victim@mail.example')).body.ref;
  const { token } = await db.VaultEntry.findOne({ where: { requestRef: first } });
  const r = await chat(await newKey(w.a.dept), `What is ${token}?`);
  assert.doesNotMatch(r.body.output, /victim/);
});
