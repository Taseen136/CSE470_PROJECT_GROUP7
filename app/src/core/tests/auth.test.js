// Login, sessions, passwords, roles and CSRF
const { app, db, request, world, login, PASSWORD } = require('./helper');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');

let w;
before(async () => { w = await world(); });

test('without a login every page sends you to /login', async () => {
  for (const url of ['/', '/dashboard', '/orgs', '/providers', '/keys', '/gateway', '/policies', '/wallet', '/audit', '/dashboard.json', '/reports/export.csv']) {
    const r = await request(app).get(url);
    assert.equal(r.status, 302, url);
    assert.equal(r.headers.location, '/login', url);
  }
});

test('a wrong password and an unknown e-mail give the same answer', async () => {
  const wrong = await login('admin@a.example', 'not-the-password');
  const unknown = await login('nobody@a.example', 'not-the-password');
  assert.equal(wrong.response.status, 401);
  assert.equal(unknown.response.status, 401);
  assert.match(wrong.response.text, /Wrong e-mail or password/);
  assert.match(unknown.response.text, /Wrong e-mail or password/);
});

test('passwords are stored as salted scrypt hashes', async () => {
  const { hashPassword, verifyPassword } = require('../auth/password');
  const [one, two] = [await hashPassword(PASSWORD), await hashPassword(PASSWORD)];
  assert.notEqual(one, two);
  assert.ok(!one.includes(PASSWORD));
  assert.equal(await verifyPassword(PASSWORD, one), true);
  assert.equal(await verifyPassword('other', one), false);
});

test('the login cookie is HttpOnly and SameSite, and the session id changes at login', async () => {
  const agent = request.agent(app);
  const page = await agent.get('/login');
  const before = page.headers['set-cookie'][0];
  const csrf = page.text.match(/name="_csrf" value="([^"]+)"/)[1];
  const r = await agent.post('/login').type('form').send({ _csrf: csrf, email: 'admin@a.example', password: PASSWORD });
  const cookie = r.headers['set-cookie'][0];
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.notEqual(cookie.split(';')[0], before.split(';')[0]);
});

test('logout ends the session on the server', async () => {
  const u = await login('manager@a.example');
  assert.equal((await u.get('/account')).status, 200);
  await u.post('/logout');
  assert.equal((await u.get('/account')).headers.location, '/login');
});

test('after 5 wrong tries the account must wait', async () => {
  for (let i = 0; i < 5; i++) await login('employee@b.example', 'wrong-password');
  const r = await login('employee@b.example');
  assert.equal(r.response.status, 429);
});

test('forms without the CSRF token are refused and change nothing', async () => {
  const u = await login('admin@a.example');
  const count = await db.Provider.count();
  for (const url of ['/providers', `/providers/${w.a.provider.id}?_method=DELETE`]) {
    const r = await u.agent.post(url).type('form').send({ name: 'x', type: 'mock', model: 'm' });
    assert.equal(r.status, 403, url);
  }
  const wrong = await u.agent.post('/wallet/topup').type('form').send({ amount: 10, _csrf: 'wrong' });
  assert.equal(wrong.status, 403);
  assert.equal(await db.Provider.count(), count);
});

test('employees only reach the pages of their role', async () => {
  const u = await login('employee@a.example');
  for (const url of ['/gateway', '/keys', '/templates', '/sandbox', '/account']) assert.equal((await u.get(url)).status, 200, url);
  for (const url of ['/dashboard', '/orgs', '/providers', '/policies', '/approvals', '/incidents', '/audit', '/reports', '/reports/export.csv', '/quotas', '/wallet', '/alerts', '/plans', '/cache', '/firewall']) {
    assert.equal((await u.get(url)).status, 403, url);
  }
});

test('managers cannot use admin pages, and admins cannot use platform pages', async () => {
  const manager = await login('manager@a.example');
  for (const url of ['/dashboard', '/policies', '/approvals', '/incidents', '/audit', '/reports', '/quotas']) assert.equal((await manager.get(url)).status, 200, url);
  for (const url of ['/providers', '/wallet', '/alerts', '/plans']) assert.equal((await manager.get(url)).status, 403, url);
  assert.equal((await manager.post(`/quotas/${w.a.dept.id}`, { monthlyTokenBudget: 5 })).status, 403);
  const admin = await login('admin@a.example');
  for (const url of ['/providers', '/wallet', '/alerts']) assert.equal((await admin.get(url)).status, 200, url);
  assert.equal((await admin.get('/plans')).status, 403);
  assert.equal((await admin.post('/orgs', { name: 'Mine' })).status, 403);
  assert.equal((await admin.post('/switch-org', { orgId: w.b.org.id })).status, 403);
});

test('the platform admin can switch between organizations', async () => {
  const u = await login('platform@x.example');
  await u.post('/switch-org', { orgId: w.b.org.id });
  assert.match((await u.get('/dashboard')).text, /Org B · last 30 days/);
  assert.equal((await u.get('/plans')).status, 200);
});

test('a password change needs the current password and logs out other devices', async () => {
  const [one, two] = [await login('manager@b.example'), await login('manager@b.example')];
  const next = 'a-completely-new-one';
  assert.equal((await one.post('/account/password', { current: 'wrong', password: next, repeat: next })).status, 400);
  assert.equal((await one.post('/account/password', { current: PASSWORD, password: 'short', repeat: 'short' })).status, 400);
  assert.equal((await one.post('/account/password', { current: PASSWORD, password: next, repeat: next })).status, 302);
  assert.equal((await one.get('/account')).status, 200);
  assert.equal((await two.get('/account')).headers.location, '/login');
  assert.equal((await login('manager@b.example')).response.status, 401);
  assert.equal((await login('manager@b.example', next)).response.status, 302);
});
