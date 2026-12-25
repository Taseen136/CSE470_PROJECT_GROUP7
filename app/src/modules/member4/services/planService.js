// Feature 13: subscription plans. A plan limits seats (F1), requests per minute (F7) and how long logs are kept.
const { Op } = require('sequelize');
const { Plan, Organization, Department, PromptRequest, AlertEvent, Employee } = require('../../../core/models');
const { badRequest, findOr404 } = require('../../../core/services/errors');
const audit = require('../../member1/services/auditService');

const DAY_MS = 86400e3;
const list = () => Plan.findAll({ include: Organization, order: [['monthlyPrice', 'ASC']] });

async function checkName(name, exceptId = 0) {
  if (await Plan.findOne({ where: { name, id: { [Op.ne]: exceptId } } })) throw badRequest(`A plan called "${name}" already exists.`);
}

async function create(actor, data) {
  await checkName(data.name);
  const p = await Plan.create(data);
  await audit.record({ actor, action: 'plan.create', entityType: 'Plan', entityId: p.id, after: p });
  return p;
}

async function update(actor, id, data) {
  const p = await findOr404(Plan, { id }, { include: Organization });
  if (data.name) await checkName(data.name, id);
  if (data.maxSeats !== undefined) {
    for (const org of p.Organizations) {
      const used = await Employee.count({ include: { model: Department, where: { organizationId: org.id }, required: true } });
      if (used > data.maxSeats) throw badRequest(`${org.name} already uses ${used} seats on this plan.`);
    }
  }
  const before = audit.snapshot(p);
  await p.update(data);
  await audit.record({ actor, action: 'plan.update', entityType: 'Plan', entityId: id, before, after: p });
  return p;
}

const toggle = async (actor, id) => update(actor, id, { active: !(await findOr404(Plan, { id })).active });

async function remove(actor, id) {
  const p = await findOr404(Plan, { id }, { include: Organization });
  if (p.Organizations.length) throw badRequest(`"${p.name}" is used by ${p.Organizations.length} organization(s). Deactivate it instead.`);
  const before = audit.snapshot(p);
  await p.destroy();
  await audit.record({ actor, action: 'plan.delete', entityType: 'Plan', entityId: id, before });
}

// Background job: deletes request logs and alert logs that are older than the plan allows.
// Prompts that still wait for a manager stay. The audit trail, incidents, ledger and invoices stay too.
async function applyRetention(now = Date.now()) {
  const orgs = await Organization.findAll({ include: { model: Plan, required: true } });
  let deleted = 0;
  for (const org of orgs) {
    const createdAt = { [Op.lt]: new Date(now - org.Plan.logRetentionDays * DAY_MS) };
    const depts = await Department.findAll({ where: { organizationId: org.id }, attributes: ['id'] });
    deleted += await PromptRequest.destroy({ where: { departmentId: depts.map((d) => d.id), createdAt, status: { [Op.notIn]: ['pending_review', 'releasing'] } } });
    deleted += await AlertEvent.destroy({ where: { organizationId: org.id, createdAt, status: { [Op.ne]: 'pending' } } });
  }
  return deleted;
}

module.exports = { list, create, update, toggle, remove, applyRetention };
