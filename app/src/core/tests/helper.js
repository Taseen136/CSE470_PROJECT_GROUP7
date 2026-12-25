// Shared set-up for the tests. Require this file first: it chooses a new, empty test database.
// Each test file runs in its own process with its own database, so tests never touch your data.
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { after } = require('node:test');

process.env.NODE_ENV = 'test';
process.env.MASTER_KEY = 'test-master-key-0123456789-0123456789';
process.env.SESSION_SECRET = 'test-session-secret-0123456789-0123456789';
process.env.SQLITE_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'promptshield-')), 'test.sqlite');

const request = require('supertest');
const env = require('../config/env');
const db = require('../models');
const { prepareDatabase } = require('../config/prepareDatabase');
const { hashPassword } = require('../auth/password');
const { encrypt } = require('../services/crypto');
const { period } = require('../services/util');
const { app } = require('../../app');
const keys = require('../../modules/member2/services/keyService');
const limiter = require('../../modules/member2/services/rateLimiter');

const PASSWORD = 'correct-horse-battery';
const servers = [];

// Two organizations, A and B. A has two departments and one user for each role.
async function world() {
  await prepareDatabase({ reset: true });
  limiter.clearAll();
  const passwordHash = await hashPassword(PASSWORD);
  const plan = await db.Plan.create({ name: 'Test plan', maxSeats: 10, rpmCeiling: 1000, logRetentionDays: 30, monthlyPrice: 100 });
  const w = { plan };
  for (const x of ['a', 'b']) {
    const org = await db.Organization.create({ name: `Org ${x.toUpperCase()}`, slug: `org-${x}`, planId: plan.id, walletBalance: 50, lowBalanceThreshold: 5 });
    const dept = await db.Department.create({ organizationId: org.id, name: `Sales ${x}`, monthlyTokenBudget: 1_000_000, seatAllocation: 5, budgetPeriod: period() });
    const provider = await db.Provider.create({ organizationId: org.id, name: `Mock ${x}`, type: 'mock', model: 'mock-1', costPer1kTokens: 1, encryptedKey: encrypt(`sk-secret-of-${x}-1234`) });
    await db.DepartmentProvider.create({ departmentId: dept.id, providerId: provider.id, priority: 1 });
    for (const role of ['admin', 'manager', 'employee']) {
      const person = { name: `${role} ${x}`, email: `${role}@${x}.example`, role, departmentId: dept.id };
      const e = await db.Employee.create(person);
      w[`${role}_${x}`] = await db.User.create({ ...person, passwordHash, organizationId: org.id, employeeId: e.id });
    }
    w[x] = { org, dept, provider };
  }
  w.a.dept2 = await db.Department.create({ organizationId: w.a.org.id, name: 'Legal a', budgetPeriod: period() });
  await db.User.create({ name: 'Platform', email: 'platform@x.example', role: 'admin', passwordHash });
  return w;
}

// Logs in and returns a small browser: get(url), post(url, form), put(...), del(...). It adds the CSRF token itself.
async function login(email, password = PASSWORD) {
  const agent = request.agent(app);
  const token = async () => (await agent.get('/account')).text.match(/name="_csrf" value="([^"]+)"/)?.[1];
  const first = (await agent.get('/login')).text.match(/name="_csrf" value="([^"]+)"/)[1];
  const response = await agent.post('/login').type('form').send({ _csrf: first, email, password });
  let csrf = null;
  const send = (query) => async (url, form = {}) => {
    csrf = csrf || await token();
    return agent.post(url + query).type('form').send(new URLSearchParams([['_csrf', csrf], ...Object.entries(form).flatMap(([k, v]) => [].concat(v).map((x) => [k, String(x)]))]).toString());
  };
  return { agent, response, get: (url) => agent.get(url), post: send(''), put: send('?_method=PUT'), del: send('?_method=DELETE') };
}

const newKey = async (dept, options = {}) => (await keys.issue({ departmentId: dept.id, ttlSeconds: 60, rpmLimit: 1000, tpmLimit: 1e7, ...options })).raw;

// Sends a prompt through the public API. "content" is text for one user message, or a list of messages.
const chat = (key, content, extra = {}) => request(app).post('/api/v1/chat').set('authorization', `Bearer ${key}`)
  .send({ messages: typeof content === 'string' ? [{ role: 'user', content }] : content, ...extra });

// A local server that plays the role of an AI provider or a webhook receiver. It remembers every request.
async function fakeServer(reply) {
  const calls = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      const call = { path: req.url, headers: req.headers, raw, body: raw ? JSON.parse(raw) : null };
      calls.push(call);
      const { status = 200, headers = {}, json = {} } = (await reply(call, calls.length)) || {};
      res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(json));
    });
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  servers.push(server);
  const host = `127.0.0.1:${server.address().port}`;
  env.outboundAllowed.push(host); // local addresses are refused unless they are on this list
  return { url: `http://${host}`, calls };
}

after(async () => {
  servers.forEach((s) => { s.closeAllConnections(); s.close(); });
  await db.sequelize.close();
  fs.rmSync(path.dirname(process.env.SQLITE_FILE), { recursive: true, force: true, maxRetries: 5 });
});

module.exports = { app, db, env, request, world, login, newKey, chat, fakeServer, PASSWORD };
