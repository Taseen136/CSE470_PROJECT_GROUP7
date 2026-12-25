// The seed and create-admin commands must never destroy real data by accident.
const { db, env, world, login } = require('./helper');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawnSync } = require('child_process');
const { prepareDatabase } = require('../config/prepareDatabase');

const run = (script, args = [], extra = {}) => spawnSync(process.execPath, [path.join(env.APP_DIR, 'scripts', script), ...args], { env: { ...process.env, DEMO_PASSWORD: 'demo-password-xyz', ...extra }, encoding: 'utf8', timeout: 60_000 });

test('the seed refuses to touch a database with data', async () => {
  await world();
  const refused = run('seed.js');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /already has data/);
  assert.equal(run('seed.js', ['--if-empty']).status, 0);
  const noAnswer = run('seed.js', ['--reset']);
  assert.equal(noAnswer.status, 1);
  assert.match(noAnswer.stderr, /needs a confirmation/);
  const production = run('seed.js', ['--reset', '--yes'], { NODE_ENV: 'production', SQLITE_FILE: env.sqliteFile });
  assert.equal(production.status, 1);
  assert.match(production.stderr, /not allowed/);
  assert.ok(await db.Organization.findOne({ where: { slug: 'org-a' } }));
});

test('with a confirmation it makes demo data, and the demo logins work', async () => {
  const r = run('seed.js', ['--reset', '--yes']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(await db.Organization.count({ where: { slug: 'org-a' } }), 0);
  const u = await login('tanvir@acme.example', 'demo-password-xyz');
  assert.equal((await u.get('/dashboard')).status, 200);
  const statuses = new Set((await db.PromptRequest.findAll()).map((p) => p.status));
  for (const s of ['completed', 'blocked', 'pending_review']) assert.ok(statuses.has(s), s);
  assert.equal(await db.PromptRequest.count({ where: { cacheHit: true } }), 1);
});

test('create-admin makes a platform admin with a one-time password', async () => {
  await prepareDatabase({ reset: true });
  const r = run('create-admin.js', ['boss@company.example', 'Boss']);
  assert.equal(r.status, 0, r.stderr);
  const u = await login('boss@company.example', r.stdout.match(/One-time password: (\S+)/)[1]);
  assert.equal((await u.get('/orgs')).headers.location, '/account', 'a new password is needed first');
  assert.equal(run('create-admin.js', ['boss@company.example']).status, 1);
});
