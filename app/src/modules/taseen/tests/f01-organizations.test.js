// Feature 1: organizations, departments, employees and seats
const { db, world, login, PASSWORD } = require('../../../core/tests/helper');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');

let w, admin, platform;
before(async () => { w = await world(); admin = await login('admin@a.example'); platform = await login('platform@x.example'); });
const add = (dept, name, role = 'employee') => admin.post(`/departments/${dept.id}/employees`, { name, email: `${name}@a.example`, role, password: 'first-password-1' });

test('the platform admin creates and deletes an organization', async () => {
  await platform.post('/orgs', { name: 'New Company', planId: w.plan.id });
  const org = await db.Organization.findOne({ where: { slug: 'new-company' } });
  assert.equal(org.planId, w.plan.id);
  assert.equal((await platform.post('/orgs', { name: 'New Company' })).status, 400, 'short name is taken');
  await platform.post(`/orgs/${org.id}/departments`, { name: 'First' });
  await platform.del(`/orgs/${org.id}`);
  assert.equal(await db.Organization.findByPk(org.id), null);
  assert.equal(await db.Department.count({ where: { organizationId: org.id } }), 0);
});

test('an admin changes the profile, but not the plan or the status', async () => {
  await admin.put(`/orgs/${w.a.org.id}`, { name: 'Org A2', industry: 'Tea', planId: '', status: 'suspended' });
  await w.a.org.reload();
  assert.deepEqual([w.a.org.name, w.a.org.industry, w.a.org.planId, w.a.org.status], ['Org A2', 'Tea', w.plan.id, 'active']);
});

test('departments can be created, changed and deleted', async () => {
  await admin.post(`/orgs/${w.a.org.id}/departments`, { name: 'Research', headName: 'Ana', seatAllocation: 1, monthlyTokenBudget: 500 });
  const d = await db.Department.findOne({ where: { name: 'Research' } });
  await admin.put(`/departments/${d.id}`, { name: 'Lab', seatAllocation: 2, suspended: 'true' });
  await d.reload();
  assert.deepEqual([d.name, d.seatAllocation, d.suspended, d.suspendReason], ['Lab', 2, true, 'manual']);
  await admin.del(`/departments/${d.id}`);
  assert.equal(await db.Department.findByPk(d.id), null);
});

test('a new employee can log in and must choose a new password', async () => {
  assert.equal((await add(w.a.dept2, 'nina')).status, 302);
  const u = await login('nina@a.example', 'first-password-1');
  assert.equal(u.response.status, 302);
  assert.equal((await u.get('/gateway')).headers.location, '/account');
  await u.post('/account/password', { current: 'first-password-1', password: 'my-own-password', repeat: 'my-own-password' });
  assert.equal((await u.get('/gateway')).status, 200);
});

test('an employee can be edited, and a new role works at once', async () => {
  const e = await db.Employee.findOne({ where: { email: 'employee@a.example' } });
  const u = await login('employee@a.example');
  assert.equal((await u.get('/dashboard')).status, 403);
  await admin.put(`/employees/${e.id}`, { name: 'Emma', email: 'emma@a.example', role: 'manager' });
  await e.reload();
  assert.deepEqual([e.name, e.email, e.role], ['Emma', 'emma@a.example', 'manager']);
  assert.equal((await u.get('/account')).headers.location, '/login', 'the old session ends');
  assert.equal((await (await login('emma@a.example', PASSWORD)).get('/dashboard')).status, 200);
});

test('a removed employee is logged out', async () => {
  const u = await login('manager@a.example');
  const e = await db.Employee.findOne({ where: { email: 'manager@a.example' } });
  await admin.del(`/employees/${e.id}`);
  assert.equal((await u.get('/dashboard')).headers.location, '/login');
  assert.equal((await login('manager@a.example')).response.status, 401);
});

test('admins cannot remove themselves or lower their own role', async () => {
  const e = await db.Employee.findOne({ where: { email: 'admin@a.example' } });
  assert.equal((await admin.del(`/employees/${e.id}`)).status, 400);
  assert.equal((await admin.put(`/employees/${e.id}`, { name: 'x', email: 'admin@a.example', role: 'employee' })).status, 400);
});

test('seat limits of the department and of the plan are enforced', async () => {
  await w.a.dept2.update({ seatAllocation: await db.Employee.count({ where: { departmentId: w.a.dept2.id } }) + 1 });
  assert.equal((await add(w.a.dept2, 'seat1')).status, 302);
  const full = await add(w.a.dept2, 'seat2');
  assert.equal(full.status, 400);
  assert.match(full.text, /has used all of its/);
  assert.equal((await admin.put(`/departments/${w.a.dept2.id}`, { name: 'Legal a', seatAllocation: 0 })).status, 400);
  await w.a.dept2.update({ seatAllocation: 100 });
  await w.plan.update({ maxSeats: 4 });
  const planFull = await add(w.a.dept2, 'seat3');
  assert.equal(planFull.status, 400);
  assert.match(planFull.text, /allows 4 seats/);
});
