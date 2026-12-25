// Feature 14: token budgets and ledger
const quota = require('../services/quotaService');
const { check } = require('../../../core/services/validate');
const { period } = require('../../../core/services/util');

module.exports = {
  async index(req, res) {
    const v = check(req.query);
    const month = v.month('period', { label: 'Month', fallback: period() });
    v.done();
    res.render('quotas/index', { title: 'Token Quotas & Ledger', month, ...(await quota.overview(req.org.id, month)) });
  },
  async setBudget(req, res) {
    const v = check(req.body);
    const budget = v.int('monthlyTokenBudget', { label: 'Budget', min: 1, max: 2e9 });
    v.done();
    const d = await quota.setBudget(req.actor, req.org.id, Number(req.params.deptId), budget);
    req.flash('success', `Budget for ${d.name}: ${budget.toLocaleString('en-US')} tokens.`);
    res.redirect('/quotas');
  },
};
