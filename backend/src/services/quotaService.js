// Feature 14: departmental token quota & cost-center ledger.
// Budgets reset each calendar month. At 80% a warning alert fires; at 100% the department is auto-suspended.
const { Department, LedgerEntry } = require('../models');
const { period } = require('./util');
const alerts = require('./alertService');
const audit = require('./auditService');

async function rollPeriod(dept) {
  const p = period();
  if (dept.budgetPeriod !== p) {
    const wasBudgetSuspended = dept.suspended && dept.suspendReason === 'budget';
    await dept.update({ budgetPeriod: p, tokensUsed: 0, ...(wasBudgetSuspended ? { suspended: false, suspendReason: null } : {}) });
  }
  return dept;
}

async function checkBudget(dept, estTokens = 0) {
  await rollPeriod(dept);
  if (dept.suspended) return { ok: false, reason: `Department suspended (${dept.suspendReason || 'manual'})` };
  // The request that crosses 100% is allowed to finish; recordUsage() then suspends the department.
  if (dept.tokensUsed >= dept.monthlyTokenBudget) return { ok: false, reason: 'Monthly token budget exhausted' };
  return { ok: true };
}

async function recordUsage(dept, { tokens, cost, model, promptRequestId }) {
  await rollPeriod(dept);
  const before = dept.tokensUsed;
  await dept.increment('tokensUsed', { by: tokens });
  await dept.reload();
  await LedgerEntry.create({ departmentId: dept.id, period: dept.budgetPeriod, model, tokens, cost, promptRequestId });
  const pctBefore = before / dept.monthlyTokenBudget;
  const pct = dept.tokensUsed / dept.monthlyTokenBudget;
  if (pctBefore < 0.8 && pct >= 0.8 && pct < 1) {
    await alerts.dispatch(dept.organizationId, 'budget.warning', { department: dept.name, usedPct: Math.round(pct * 100) });
  }
  if (pct >= 1 && !dept.suspended) {
    const b = dept.get({ plain: true });
    await dept.update({ suspended: true, suspendReason: 'budget' });
    await audit.record({ actor: 'system', action: 'department.auto_suspend', entityType: 'Department', entityId: dept.id, before: b, after: dept, organizationId: dept.organizationId });
    await alerts.dispatch(dept.organizationId, 'budget.exhausted', { department: dept.name, tokensUsed: dept.tokensUsed, budget: dept.monthlyTokenBudget });
  }
  return dept;
}

module.exports = { checkBudget, recordUsage, rollPeriod };
