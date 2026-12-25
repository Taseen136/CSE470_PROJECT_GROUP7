// Feature 4: gateway and failover, with real HTTP calls to a local fake provider
const { db, world, newKey, chat, fakeServer } = require('../../../core/tests/helper');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { encrypt } = require('../../../core/services/crypto');

let w;
before(async () => { w = await world(); });

// Gives department 2 exactly these providers, in this order.
async function chain(...list) {
  await db.DepartmentProvider.destroy({ where: { departmentId: w.a.dept2.id } });
  for (const [i, p] of list.entries()) {
    const provider = await db.Provider.create({ organizationId: w.a.org.id, model: 'model-x', costPer1kTokens: 2, encryptedKey: encrypt('sk-real-master-key'), name: `p${i + 1}`, ...p });
    await db.DepartmentProvider.create({ departmentId: w.a.dept2.id, providerId: provider.id, priority: i + 1 });
  }
  return newKey(w.a.dept2);
}
const openaiAnswer = (text) => ({ json: { choices: [{ message: { content: text } }], usage: { prompt_tokens: 30, completion_tokens: 20 } } });

test('OpenAI and Groq format: the master key goes out, the client key does not', async () => {
  const server = await fakeServer(() => openaiAnswer('hello from openai'));
  for (const type of ['openai', 'groq']) {
    const key = await chain({ type, baseUrl: `${server.url}/v1` });
    const r = await chat(key, [{ role: 'system', content: 'Be short.' }, { role: 'user', content: `Hi ${type}` }]);
    assert.equal(r.status, 200);
    assert.equal(r.body.output, 'hello from openai');
    assert.deepEqual(r.body.usage, { prompt_tokens: 30, completion_tokens: 20, cost_usd: 0.1 });
    const call = server.calls.at(-1);
    assert.equal(call.path, '/v1/chat/completions');
    assert.equal(call.headers.authorization, 'Bearer sk-real-master-key');
    assert.deepEqual(call.body, { model: 'model-x', messages: [{ role: 'system', content: 'Be short.' }, { role: 'user', content: `Hi ${type}` }] });
    assert.ok(!JSON.stringify(call).includes(key));
    assert.ok(!JSON.stringify(r.body).includes('sk-real'));
  }
});

test('Anthropic format: the system text is a separate field', async () => {
  const server = await fakeServer(() => ({ json: { content: [{ type: 'text', text: 'hello from ' }, { type: 'text', text: 'anthropic' }], usage: { input_tokens: 5, output_tokens: 6 } } }));
  const r = await chat(await chain({ type: 'anthropic', baseUrl: server.url }), [{ role: 'system', content: 'Be short.' }, { role: 'user', content: 'Hi' }]);
  assert.equal(r.body.output, 'hello from anthropic');
  const [call] = server.calls;
  assert.equal(call.path, '/messages');
  assert.equal(call.headers['x-api-key'], 'sk-real-master-key');
  assert.ok(call.headers['anthropic-version']);
  assert.equal(call.body.system, 'Be short.');
  assert.deepEqual(call.body.messages, [{ role: 'user', content: 'Hi' }]);
});

test('an error, a slow answer and an empty answer all move on to the next provider', async () => {
  const broken = await fakeServer(() => ({ status: 500, json: { error: { message: 'overloaded' } } }));
  const slow = await fakeServer(() => new Promise((resolve) => { setTimeout(resolve, 3000, openaiAnswer('too late')); }));
  const empty = await fakeServer(() => openaiAnswer(''));
  const started = Date.now();
  const key = await chain({ type: 'openai', baseUrl: broken.url }, { type: 'openai', baseUrl: slow.url, timeoutMs: 200 }, { type: 'openai', baseUrl: empty.url }, { type: 'mock', name: 'backup' });
  const r = await chat(key, 'Please answer');
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.provider, r.body.failovers], ['backup', 3]);
  assert.ok(Date.now() - started < 2500, 'it does not wait for the slow provider');
});

test('when every provider fails the client gets 502 and pays nothing', async () => {
  const before = Number((await w.a.org.reload()).walletBalance);
  const r = await chat(await chain({ type: 'mock-fail' }, { type: 'mock-fail' }), 'Nobody can answer this');
  assert.equal(r.status, 502);
  assert.equal((await db.PromptRequest.findOne({ where: { ref: r.body.ref } })).status, 'failed');
  assert.equal(Number((await w.a.org.reload()).walletBalance), before);
});

test('a provider with the wanted model goes first, and inactive providers are skipped', async () => {
  const key = await chain({ type: 'mock', name: 'first' }, { type: 'mock', name: 'wanted', model: 'special' }, { type: 'mock', name: 'off', model: 'other', active: false });
  assert.equal((await chat(key, 'a', { model: 'special' })).body.provider, 'wanted');
  assert.equal((await chat(key, 'b', { model: 'other' })).body.provider, 'first');
});
