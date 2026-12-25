// Secrets, input checks, private addresses and error pages
const { app, db, request, world, login, newKey, fakeServer } = require('./helper');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawnSync } = require('child_process');
const { secretProblems } = require('../config/env');
const { isPrivateAddress, assertPublicUrl, safeRequest } = require('../services/safeRequest');

let w, admin;
before(async () => { w = await world(); admin = await login('admin@a.example'); });

test('the app does not start when a secret is missing, short or an example', () => {
  const good = 'x'.repeat(32), other = 'y'.repeat(32);
  assert.deepEqual(secretProblems({ masterKey: good, sessionSecret: other }), []);
  for (const bad of ['', 'short', 'change-me-change-me-change-me-change-me', good]) assert.ok(secretProblems({ masterKey: good, sessionSecret: bad }).length, bad);
  for (const name of ['MASTER_KEY', 'SESSION_SECRET']) {
    const r = spawnSync(process.execPath, [path.join(__dirname, '../../server.js')], { env: { ...process.env, [name]: '' }, encoding: 'utf8', timeout: 20_000 });
    assert.equal(r.status, 1);
    assert.match(r.stderr, new RegExp(`${name} is missing`));
  }
});

test('the health check answers without a login', async () => {
  const r = await request(app).get('/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'ok');
});

test('private and special network addresses are recognized', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::']) assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(isPrivateAddress(ip), false, ip);
});

test('webhook and provider addresses inside the network are refused', async () => {
  const urls = ['http://localhost/x', 'http://127.0.0.1:5432', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data', 'http://db.internal/x', 'http://intranet/', 'ftp://example.com', 'file:///etc/passwd', 'http://user:pass@example.com/', 'nonsense'];
  for (const url of urls) {
    await assert.rejects(assertPublicUrl(url), { status: 400 }, url);
    assert.equal((await admin.post('/alerts', { name: 'x', type: 'webhook', target: url, events: 'incident.created' })).status, 400, url);
    assert.equal((await admin.post('/providers', { name: 'x', type: 'openai', model: 'm', apiKey: 'k', baseUrl: url })).status, 400, url);
  }
  assert.equal(await db.AlertChannel.count(), 0);
});

test('a redirect is not followed', async () => {
  const inside = await fakeServer(() => ({}));
  const outside = await fakeServer(() => ({ status: 302, headers: { location: inside.url } }));
  assert.equal((await safeRequest(outside.url, { body: '{}' })).status, 302);
  assert.equal(inside.calls.length, 0);
});

test('bad ids and bad input give 400 or 404, never 500', async () => {
  for (const url of ['/incidents/abc', '/incidents/999999', '/incidents/-1', '/templates/1e3', '/gateway/nope', '/orgs/99999999999999', '/approvals/0', '/wallet/invoices/x.pdf', '/nowhere']) assert.equal((await admin.get(url)).status, 404, url);
  for (const url of ['/reports?from=2026-99-99', '/reports?from=2026-02-01&to=2026-01-01', '/reports?departmentId=x', '/quotas?period=abc', '/dashboard?days=abc', '/dashboard?days=0', '/gateway?status=zzz', '/incidents?severity=x', '/audit?entityType=x']) assert.equal((await admin.get(url)).status, 400, url);
  const D = w.a.dept.id;
  const forms = [
    ['/providers', { name: '' }], ['/providers', { name: 'x', type: 'zzz', model: 'm' }], ['/wallet/topup', { amount: -5 }], ['/wallet/topup', { amount: 'abc' }], ['/wallet/topup', { amount: 'Infinity' }], ['/wallet/invoices', { period: '2026-13' }],
    [`/quotas/${D}`, { monthlyTokenBudget: 0 }], [`/firewall/${D}`, { hitlThreshold: 90, blockThreshold: 50 }], [`/firewall/${D}`, { hitlThreshold: 'x', blockThreshold: 50 }], ['/policies', { name: 'x', kind: 'regex', pattern: '([', action: 'flag' }],
    ['/keys', { departmentId: 'x' }], ['/keys', { departmentId: D, ttlSeconds: 9999 }], ['/templates', { name: 'x' }], ['/sandbox', { departmentId: D }], [`/orgs/${w.a.org.id}/departments`, { name: '' }], [`/departments/${D}/employees`, { name: 'x', email: 'bad', role: 'employee', password: 'long-enough-pass' }],
    ['/alerts', { name: 'x', type: 'email', target: 'not-an-email', events: 'incident.created' }], ['/alerts', { name: 'x', type: 'email', target: 'a@b.example' }],
  ];
  for (const [url, form] of forms) assert.equal((await admin.post(url, form)).status, 400, `${url} ${JSON.stringify(form)}`);
});

test('the API gives a clear 400 for a wrong body', async () => {
  const key = await newKey(w.a.dept);
  const send = (body, type = 'application/json') => request(app).post('/api/v1/chat').set('authorization', `Bearer ${key}`).set('content-type', type).send(body);
  for (const body of ['{bad json', '{}', '{"messages":[]}', '{"messages":"hi"}', '{"messages":[{"role":"user"}]}', '{"messages":[{"role":"tool","content":"x"}]}', '{"messages":[{"role":"user","content":5}]}', '{"messages":[null]}', '{"prompt":"x","model":5}', '[]', '{"messages":[{"role":"system","content":"only system"}]}']) {
    const r = await send(body);
    assert.equal(r.status, 400, body);
    assert.ok(r.body.error, body);
  }
  const missing = await request(app).get('/api/v1/nowhere');
  assert.equal(missing.status, 404);
  assert.ok(missing.body.error);
});

test('pages send a strict content security policy and contain no inline scripts', async () => {
  for (const url of ['/dashboard', '/policies', '/sandbox', '/wallet', '/keys', '/gateway', '/orgs/1', '/providers']) {
    const r = await admin.get(url);
    assert.match(r.headers['content-security-policy'], /script-src 'self'(;|$)/);
    assert.doesNotMatch(r.text, /<script(?![^>]*(src=|type="application\/json"))|\son(click|change|submit|load)=/i, url);
  }
});
