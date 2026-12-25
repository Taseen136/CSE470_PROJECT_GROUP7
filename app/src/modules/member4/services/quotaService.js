// Feature 14: monthly token budget of each department, and the ledger of all usage.
// At 80% an alert goes out. At 100% the department is suspended until the budget is raised or a new month starts.
const { Op, fn, col } = require('sequelize');
const { Department, LedgerEntry } = require('../../../core/models');
const { period, percent } = require('../../../core/services/util');
const { findOr404 } = require('../../../core/services/errors');
const audit = require('../../member1/services/auditService');
const alerts = require('./alertService');

const WARN_AT = 0.8;

// A new month starts at zero. A suspension because of the budget ends; a manual one stays.
async function rollPeriod(dept) {
  const now = period();
  if (dept.budgetPeriod === now) return dept;
  const old = { id: dept.id, budgetPeriod: { [Op.or]: [{ [Op.is]: null }, { [Op.ne]: now }] } };
  await Department.update({ suspended: false, suspendReason: null }, { where: { ...old, suspended: true, suspendReason: 'budget' } });
  await Department.update({ budgetPeriod: now, tokensUsed: 0 }, { where: old });
  return dept.reload();
}

async function checkBudget(dept) {
  await rollPeriod(dept);
  if (dept.suspended) return { ok: false, reason: `Department suspended (${dept.suspendReason || 'manual'})` };
  // The request that crosses 100% may finish. recordUsage() then suspends the department.
  if (dept.tokensUsed >= dept.monthlyTokenBudget) return { ok: false, reason: 'Monthly token budget exhausted' };
  return { ok: true };
}

async function recordUsage(dept, { tokens, cost, model, promptRequestId }) {
  await rollPeriod(dept);
  await dept.increment('tokensUsed', { by: tokens }); // done by the database, so parallel requests are all counted
  await dept.reload();
  await LedgerEntry.create({ departmentId: dept.id, period: dept.budgetPeriod, model, tokens, cost, promptRequestId });
  const now = dept.tokensUsed / dept.monthlyTokenBudget;
  const before = (dept.tokensUsed - tokens) / dept.monthlyTokenBudget;
  if (before < WARN_AT && now >= WARN_AT && now < 1) await alerts.dispatch(dept.organizationId, 'budget.warning', { department: dept.name, usedPct: Math.round(now * 100) });
  if (now >= 1) await suspend(dept);
}

async function suspend(dept) {
  const before = audit.snapshot(dept);
  const [changed] = await Department.update({ suspended: true, suspendReason: 'budget' }, { where: { id: dept.id, suspended: false } });
  if (!changed) return; // another request was faster
  await dept.reload();
  await audit.record({ actor: 'system', action: 'department.auto_suspend', entityType: 'Department', entityId: dept.id, before, after: dept, organizationId: dept.organizationId });
  await alerts.dispatch(dept.organizationId, 'budget.exhausted', { department: dept.name, tokensUsed: dept.tokensUsed, budget: dept.monthlyTokenBudget });
}

// ---- used by the Quotas page ----
// The database adds up every ledger row of the month. Only the raw list is limited to the newest 200.
async function overview(organizationId, month) {
  const depts = await Department.findAll({ where: { organizationId }, order: [['name', 'ASC']] });
  for (const d of depts) await rollPeriod(d);
  const nameOf = new Map(depts.map((d) => [d.id, d.name]));
  const where = { departmentId: [...nameOf.keys()], period: month };
  const totals = await LedgerEntry.findAll({
    where, raw: true, group: ['departmentId', 'model'],
    attributes: ['departmentId', 'model', [fn('SUM', col('tokens')), 'tokens'], [fn('SUM', col('cost')), 'cost'], [fn('COUNT', col('id')), 'requests']],
  });
  const byModel = totals.map((t) => ({ department: nameOf.get(t.departmentId), model: t.model, tokens: Number(t.tokens), cost: Number(t.cost), requests: Number(t.requests) }))
    .sort((a, b) => a.department.localeCompare(b.department) || b.tokens - a.tokens);
  return {
    depts: depts.map((d) => ({ ...d.get({ plain: true }), usedPercent: percent(d.tokensUsed, d.monthlyTokenBudget) })),
    byModel,
    total: byModel.reduce((sum, r) => ({ tokens: sum.tokens + r.tokens, cost: sum.cost + r.cost, requests: sum.requests + r.requests }), { tokens: 0, cost: 0, requests: 0 }),
    ledger: await LedgerEntry.findAll({ where, include: Department, order: [['id', 'DESC']], limit: 200 }),
  };
}

async function setBudget(actor, organizationId, departmentId, budget) {
  const d = await rollPeriod(await findOr404(Department, { id: departmentId, organizationId }));
  const before = audit.snapshot(d);
  const lift = d.suspended && d.suspendReason === 'budget' && budget > d.tokensUsed;
  await d.update({ monthlyTokenBudget: budget, ...(lift ? { suspended: false, suspendReason: null } : {}) });
  await audit.record({ actor, action: 'budget.change', entityType: 'Department', entityId: departmentId, before, after: d, organizationId });
  return d;
}

module.exports = { checkBudget, recordUsage, rollPeriod, overview, setBudget };
