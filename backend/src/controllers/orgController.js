// Feature 1: multi-tenant organization & department hierarchy
const { Organization, Department, Employee, Plan, sequelize } = require('../models');
const audit = require('../services/auditService');

const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const pick = (b, keys) => Object.fromEntries(keys.filter((k) => b[k] !== undefined && b[k] !== '').map((k) => [k, b[k]]));

async function seatCheck(org, deptId, extra) {
  const plan = org.planId ? await Plan.findByPk(org.planId) : null;
  if (!plan) return null;
  const used = await Employee.count({ include: { model: Department, where: { organizationId: org.id }, required: true } });
  if (used + extra > plan.maxSeats) return `Plan "${plan.name}" allows ${plan.maxSeats} seats; ${used} already used.`;
  return null;
}

module.exports = {
  async index(req, res) {
    const orgs = await Organization.findAll({ include: [Plan, Department], order: [['name', 'ASC']] });
    res.render('pages/orgs/index', { title: 'Organizations', list: orgs, plans: await Plan.findAll({ where: { active: true } }) });
  },
  async create(req, res) {
    const data = pick(req.body, ['name', 'industry', 'contactEmail', 'planId']);
    data.slug = slugify(req.body.slug || data.name);
    const org = await Organization.create(data);
    await audit.record({ actor: req.actor, action: 'organization.create', entityType: 'Organization', entityId: org.id, after: org, organizationId: org.id });
    req.session.orgId = org.id;
    req.flash('success', `Organization "${org.name}" registered.`);
    res.redirect(`/orgs/${org.id}`);
  },
  async show(req, res) {
    const org = await Organization.findByPk(req.params.id, { include: [Plan, { model: Department, include: [Employee] }] });
    if (!org) return res.redirect('/orgs');
    req.session.orgId = org.id;
    const seatsUsed = org.Departments.reduce((a, d) => a + d.Employees.length, 0);
    res.render('pages/orgs/show', { title: org.name, org, seatsUsed, plans: await Plan.findAll({ where: { active: true } }) });
  },
  async update(req, res) {
    const org = await Organization.findByPk(req.params.id);
    const before = org.get({ plain: true });
    await org.update(pick(req.body, ['name', 'industry', 'contactEmail', 'planId', 'status', 'lowBalanceThreshold']));
    await audit.record({ actor: req.actor, action: 'organization.update', entityType: 'Organization', entityId: org.id, before, after: org, organizationId: org.id });
    req.flash('success', 'Organization updated.');
    res.redirect(`/orgs/${org.id}`);
  },
  async destroy(req, res) {
    const org = await Organization.findByPk(req.params.id);
    await audit.record({ actor: req.actor, action: 'organization.delete', entityType: 'Organization', entityId: org.id, before: org, organizationId: null });
    await org.destroy();
    req.session.orgId = null;
    req.flash('success', 'Organization deleted.');
    res.redirect('/orgs');
  },

  async createDept(req, res) {
    const org = await Organization.findByPk(req.params.id);
    const d = await Department.create({ ...pick(req.body, ['name', 'headName', 'headEmail', 'seatAllocation', 'monthlyTokenBudget']), organizationId: org.id });
    await audit.record({ actor: req.actor, action: 'department.create', entityType: 'Department', entityId: d.id, after: d, organizationId: org.id });
    req.flash('success', `Department "${d.name}" created.`);
    res.redirect(`/orgs/${org.id}`);
  },
  async updateDept(req, res) {
    const d = await Department.findByPk(req.params.deptId);
    const before = d.get({ plain: true });
    const data = pick(req.body, ['name', 'headName', 'headEmail', 'seatAllocation']);
    if (req.body.suspended !== undefined) Object.assign(data, { suspended: req.body.suspended === 'true', suspendReason: req.body.suspended === 'true' ? 'manual' : null });
    await d.update(data);
    await audit.record({ actor: req.actor, action: 'department.update', entityType: 'Department', entityId: d.id, before, after: d, organizationId: d.organizationId });
    req.flash('success', 'Department updated.');
    res.redirect(`/orgs/${d.organizationId}`);
  },
  async destroyDept(req, res) {
    const d = await Department.findByPk(req.params.deptId);
    await audit.record({ actor: req.actor, action: 'department.delete', entityType: 'Department', entityId: d.id, before: d, organizationId: d.organizationId });
    await d.destroy();
    req.flash('success', 'Department deleted.');
    res.redirect(`/orgs/${d.organizationId}`);
  },
  async addEmployee(req, res) {
    const d = await Department.findByPk(req.params.deptId, { include: [Employee, Organization] });
    if (d.Employees.length >= d.seatAllocation) { req.flash('error', `${d.name} has used all ${d.seatAllocation} allocated seats.`); return res.redirect(`/orgs/${d.organizationId}`); }
    const err = await seatCheck(d.Organization, d.id, 1);
    if (err) { req.flash('error', err); return res.redirect(`/orgs/${d.organizationId}`); }
    const e = await Employee.create({ ...pick(req.body, ['name', 'email', 'role']), departmentId: d.id });
    await audit.record({ actor: req.actor, action: 'employee.add', entityType: 'Employee', entityId: e.id, after: e, organizationId: d.organizationId });
    res.redirect(`/orgs/${d.organizationId}`);
  },
  async removeEmployee(req, res) {
    const e = await Employee.findByPk(req.params.empId, { include: Department });
    await audit.record({ actor: req.actor, action: 'employee.remove', entityType: 'Employee', entityId: e.id, before: e, organizationId: e.Department.organizationId });
    await e.destroy();
    res.redirect(`/orgs/${e.Department.organizationId}`);
  },
  slugify,
};
