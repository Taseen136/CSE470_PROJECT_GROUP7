// Feature 1: organizations, departments and employees
const orgs = require('../services/organizationService');
const { ROLES } = require('../../../core/auth/userService');
const { check } = require('../../../core/services/validate');
const { notFound } = require('../../../core/services/errors');

// People may only open their own organization. For others we answer 404, so ids tell nothing.
function ownOrgId(req) {
  const id = Number(req.params.id);
  if (!req.isPlatformAdmin && id !== req.org.id) throw notFound('Organization');
  return id;
}

function profileFrom(req) {
  const v = check(req.body);
  const data = {
    name: v.text('name', { label: 'Name', max: 100 }),
    industry: v.text('industry', { label: 'Industry', max: 100, optional: true, fallback: null }),
    contactEmail: v.email('contactEmail', { label: 'Contact e-mail', optional: true, fallback: null }),
  };
  if (v.has('lowBalanceThreshold')) data.lowBalanceThreshold = v.number('lowBalanceThreshold', { label: 'Low-balance alert', max: 100000 });
  // Plan and status decide what a customer pays for, so only the platform admin may set them.
  if (req.isPlatformAdmin) {
    data.planId = v.id('planId', { label: 'Plan', optional: true, fallback: null });
    if (v.has('status')) data.status = v.oneOf('status', ['active', 'suspended'], { label: 'Status' });
  }
  return { v, data };
}

function employeeFrom(body, { passwordOptional = false } = {}) {
  const v = check(body);
  const data = {
    name: v.text('name', { label: 'Name', max: 100 }), email: v.email('email', { label: 'E-mail' }), role: v.oneOf('role', ROLES, { label: 'Role' }),
    password: v.text('password', { label: 'Password', trim: false, optional: passwordOptional }),
  };
  v.done();
  return data;
}

module.exports = {
  async index(req, res) {
    if (!req.isPlatformAdmin) return res.redirect(`/orgs/${req.org.id}`);
    return res.render('orgs/index', { title: 'Organizations', list: await orgs.listAll(), plans: await orgs.activePlans() });
  },
  async create(req, res) {
    const { v, data } = profileFrom(req);
    data.slug = v.text('slug', { label: 'Short name', max: 40, optional: true });
    v.done();
    const org = await orgs.create(req.actor, data);
    req.session.orgId = org.id;
    req.flash('success', `Organization "${org.name}" created. Now add a department and its first admin.`);
    res.redirect(`/orgs/${org.id}`);
  },
  async show(req, res) {
    const { org, seatsUsed } = await orgs.details(ownOrgId(req));
    if (req.isPlatformAdmin) { req.session.orgId = org.id; res.locals.currentOrg = org; }
    res.render('orgs/show', { title: org.name, org, seatsUsed, plans: await orgs.activePlans(), ROLES });
  },
  async update(req, res) {
    const id = ownOrgId(req);
    const { v, data } = profileFrom(req);
    v.done();
    await orgs.update(req.actor, id, data);
    req.flash('success', 'Organization saved.');
    res.redirect(`/orgs/${id}`);
  },
  async destroy(req, res) {
    await orgs.remove(req.actor, ownOrgId(req));
    req.session.orgId = null;
    req.flash('success', 'Organization deleted.');
    res.redirect('/orgs');
  },

  async createDept(req, res) {
    const id = ownOrgId(req);
    const v = check(req.body);
    const data = {
      name: v.text('name', { label: 'Department name', max: 100 }),
      headName: v.text('headName', { label: 'Head', max: 100, optional: true, fallback: null }),
      headEmail: v.email('headEmail', { label: 'Head e-mail', optional: true, fallback: null }),
      seatAllocation: v.int('seatAllocation', { label: 'Seats', max: 100000, fallback: 5 }),
      monthlyTokenBudget: v.int('monthlyTokenBudget', { label: 'Token budget', min: 1, max: 2e9, fallback: 100000 }),
    };
    v.done();
    const d = await orgs.createDepartment(req.actor, id, data);
    req.flash('success', `Department "${d.name}" created.`);
    res.redirect(`/orgs/${id}`);
  },
  async updateDept(req, res) {
    const v = check(req.body);
    const data = {
      name: v.text('name', { label: 'Department name', max: 100 }),
      headName: v.text('headName', { label: 'Head', max: 100, optional: true, fallback: null }),
      headEmail: v.email('headEmail', { label: 'Head e-mail', optional: true, fallback: null }),
      seatAllocation: v.int('seatAllocation', { label: 'Seats', max: 100000 }),
      suspended: v.has('suspended') ? v.bool('suspended') : undefined,
    };
    v.done();
    await orgs.updateDepartment(req.actor, req.org.id, Number(req.params.deptId), data);
    req.flash('success', 'Department saved.');
    res.redirect(`/orgs/${req.org.id}`);
  },
  async destroyDept(req, res) {
    await orgs.removeDepartment(req.actor, req.org.id, Number(req.params.deptId));
    req.flash('success', 'Department deleted.');
    res.redirect(`/orgs/${req.org.id}`);
  },

  async addEmployee(req, res) {
    const e = await orgs.addEmployee(req.actor, req.org.id, Number(req.params.deptId), employeeFrom(req.body));
    req.flash('success', `${e.name} can now log in and must choose a new password.`);
    res.redirect(`/orgs/${req.org.id}`);
  },
  async updateEmployee(req, res) {
    await orgs.updateEmployee(req.user, req.org.id, Number(req.params.empId), employeeFrom(req.body, { passwordOptional: true }));
    req.flash('success', 'Employee saved.');
    res.redirect(`/orgs/${req.org.id}`);
  },
  async removeEmployee(req, res) {
    await orgs.removeEmployee(req.user, req.org.id, Number(req.params.empId));
    req.flash('success', 'Employee removed. The login no longer works.');
    res.redirect(`/orgs/${req.org.id}`);
  },
};
