// Feature 14: departmental token quota & cost-center ledger
const { Department, LedgerEntry } = require('../models');
const quota = require('../services/quotaService');
const audit = require('../services/auditService');
const { period } = require('../services/util');

module.exports = {
  async index(req, res) {
    const depts = await Department.findAll({ where: { organizationId: req.org.id }, order: [['name', 'ASC']] });
    for (const d of depts) await quota.rollPeriod(d);
    const p = req.query.period || period();
    const ledger = await LedgerEntry.findAll({ where: { departmentId: depts.map((d) => d.id), period: p }, include: Department, order: [['createdAt', 'DESC']], limit: 200 });
    const byModel = {};
    for (const l of ledger) {
      const k = `${l.Department.name}|${l.model}`;
      byModel[k] = byModel[k] || { dept: l.Department.name, model: l.model, tokens: 0, cost: 0, n: 0 };
      byModel[k].tokens += l.tokens; byModel[k].cost += Number(l.cost); byModel[k].n += 1;
    }
    res.render('pages/quotas/index', { title: 'Token Quotas & Cost-Center Ledger', depts, ledger, byModel: Object.values(byModel), period: p });
  },
  async setBudget(req, res) {
    const d = await Department.findOne({ where: { id: req.params.deptId, organizationId: req.org.id } });
    const before = d.get({ plain: true });
    const budget = Number(req.body.monthlyTokenBudget);
    if (!(budget > 0)) { req.flash('error', 'Budget must be positive.'); return res.redirect('/quotas'); }
    const data = { monthlyTokenBudget: budget };
    // raising the budget above usage lifts a budget suspension automatically
    if (d.suspended && d.suspendReason === 'budget' && budget > d.tokensUsed) Object.assign(data, { suspended: false, suspendReason: null });
    await d.update(data);
    await audit.record({ actor: req.actor, action: 'budget.change', entityType: 'Department', entityId: d.id, before, after: d, organizationId: req.org.id });
    req.flash('success', `Budget for ${d.name} set to ${budget.toLocaleString()} tokens.`);
    res.redirect('/quotas');
  },
};
