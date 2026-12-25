// Feature 1: organizations, departments and employee seats. Every employee also gets a login account.
const { Organization, Department, Employee, Plan, User, inTransaction } = require('../../../core/models');
const { badRequest, findOr404 } = require('../../../core/services/errors');
const { period } = require('../../../core/services/util');
const users = require('../../../core/auth/userService');
const audit = require('./auditService');

const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const seatsUsed = (organizationId, transaction) => Employee.count({ include: { model: Department, where: { organizationId }, required: true }, transaction });

const listAll = () => Organization.findAll({ include: [Plan, Department], order: [['name', 'ASC']] });
const activePlans = () => Plan.findAll({ where: { active: true }, order: [['monthlyPrice', 'ASC']] });

async function details(id) {
  const org = await findOr404(Organization, { id }, { include: [Plan, { model: Department, include: [Employee] }], order: [[Department, 'name', 'ASC'], [Department, Employee, 'name', 'ASC']] });
  return { org, seatsUsed: org.Departments.reduce((sum, d) => sum + d.Employees.length, 0) };
}

async function checkPlanFits(planId, organizationId) {
  if (!planId) return;
  const plan = await Plan.findByPk(planId);
  if (!plan) throw badRequest('Unknown plan.');
  const used = organizationId ? await seatsUsed(organizationId) : 0;
  if (used > plan.maxSeats) throw badRequest(`Plan "${plan.name}" allows ${plan.maxSeats} seats, but ${used} are in use.`);
}

async function create(actor, data) {
  const slug = slugify(data.slug || data.name);
  if (!slug) throw badRequest('The name needs at least one letter or number (a-z, 0-9).');
  if (await Organization.findOne({ where: { slug } })) throw badRequest(`The short name "${slug}" is already used.`);
  await checkPlanFits(data.planId);
  const org = await Organization.create({ ...data, slug });
  await audit.record({ actor, action: 'organization.create', entityType: 'Organization', entityId: org.id, after: org, organizationId: org.id });
  return org;
}

async function update(actor, id, data) {
  const org = await findOr404(Organization, { id });
  await checkPlanFits(data.planId, id);
  const before = audit.snapshot(org);
  await org.update(data);
  await audit.record({ actor, action: 'organization.update', entityType: 'Organization', entityId: id, before, after: org, organizationId: id });
  return org;
}

async function remove(actor, id) {
  const org = await findOr404(Organization, { id });
  const before = audit.snapshot(org);
  await org.destroy();
  await audit.record({ actor, action: 'organization.delete', entityType: 'Organization', entityId: id, before, organizationId: id });
}

async function createDepartment(actor, organizationId, data) {
  const d = await Department.create({ ...data, organizationId, budgetPeriod: period() });
  await audit.record({ actor, action: 'department.create', entityType: 'Department', entityId: d.id, after: d, organizationId });
  return d;
}

async function updateDepartment(actor, organizationId, id, { suspended, ...data }) {
  const d = await findOr404(Department, { id, organizationId });
  const seats = await Employee.count({ where: { departmentId: id } });
  if (data.seatAllocation !== undefined && data.seatAllocation < seats) throw badRequest(`${d.name} already uses ${seats} seats.`);
  if (suspended !== undefined && suspended !== d.suspended) Object.assign(data, { suspended, suspendReason: suspended ? 'manual' : null });
  const before = audit.snapshot(d);
  await d.update(data);
  await audit.record({ actor, action: 'department.update', entityType: 'Department', entityId: id, before, after: d, organizationId });
  return d;
}

async function removeDepartment(actor, organizationId, id) {
  const d = await findOr404(Department, { id, organizationId });
  const before = audit.snapshot(d);
  await d.destroy();
  await audit.record({ actor, action: 'department.delete', entityType: 'Department', entityId: id, before, organizationId });
}

// Checks both limits: seats of the department and seats of the plan.
async function addEmployee(actor, organizationId, departmentId, { password, ...data }) {
  const employee = await inTransaction(async (t) => {
    const org = await Organization.findByPk(organizationId, { transaction: t, lock: t.LOCK.UPDATE });
    const d = await findOr404(Department, { id: departmentId, organizationId }, { transaction: t });
    const inDepartment = await Employee.count({ where: { departmentId }, transaction: t });
    if (inDepartment >= d.seatAllocation) throw badRequest(`${d.name} has used all of its ${d.seatAllocation} seats.`);
    const plan = org.planId ? await Plan.findByPk(org.planId, { transaction: t }) : null;
    if (plan && await seatsUsed(organizationId, t) >= plan.maxSeats) throw badRequest(`Plan "${plan.name}" allows ${plan.maxSeats} seats, and all are used.`);
    const e = await Employee.create({ ...data, departmentId }, { transaction: t });
    await users.createUser({ ...data, password, organizationId, departmentId, employeeId: e.id, mustChangePassword: true }, t);
    return e;
  });
  await audit.record({ actor, action: 'employee.add', entityType: 'Employee', entityId: employee.id, after: employee, organizationId });
  return employee;
}

const findEmployee = (organizationId, id) => findOr404(Employee, { id }, { include: [{ model: Department, where: { organizationId }, required: true }, User] });

async function updateEmployee(actingUser, organizationId, id, { password, ...data }) {
  const e = await findEmployee(organizationId, id);
  if (e.User?.id === actingUser.id && data.role !== e.role) throw badRequest('You cannot change your own role.');
  if (await User.findOne({ where: { email: data.email } }).then((u) => u && u.id !== e.User?.id)) throw badRequest('This e-mail already has an account.');
  const before = audit.snapshot({ name: e.name, email: e.email, role: e.role });
  await inTransaction(async (t) => {
    await e.update(data, { transaction: t });
    if (!e.User) return;
    const roleChanged = e.User.role !== data.role;
    await e.User.update({ ...data, sessionVersion: e.User.sessionVersion + (roleChanged ? 1 : 0) }, { transaction: t });
    if (password) await users.setPassword(e.User, password, { mustChangePassword: true }, t);
  });
  await audit.record({ actor: actingUser.email, action: 'employee.update', entityType: 'Employee', entityId: id, before, after: { ...data, ...(password ? { passwordReset: true } : {}) }, organizationId });
  return e;
}

async function removeEmployee(actingUser, organizationId, id) {
  const e = await findEmployee(organizationId, id);
  if (e.User?.id === actingUser.id) throw badRequest('You cannot remove your own account.');
  const before = audit.snapshot({ name: e.name, email: e.email, role: e.role, departmentId: e.departmentId });
  await e.destroy();
  await audit.record({ actor: actingUser.email, action: 'employee.remove', entityType: 'Employee', entityId: id, before, organizationId });
}

module.exports = { slugify, listAll, activePlans, details, create, update, remove, createDepartment, updateDepartment, removeDepartment, addEmployee, updateEmployee, removeEmployee };
