// Feature 13: SaaS subscription tier & plan configurator
const { Plan, Organization } = require('../models');
const audit = require('../services/auditService');

const fields = (b) => ({ name: b.name, maxSeats: Number(b.maxSeats), rpmCeiling: Number(b.rpmCeiling), logRetentionDays: Number(b.logRetentionDays), monthlyPrice: Number(b.monthlyPrice), description: b.description });

module.exports = {
  async index(req, res) {
    const plans = await Plan.findAll({ include: Organization, order: [['monthlyPrice', 'ASC']] });
    res.render('pages/plans/index', { title: 'Subscription Plans', plans, edit: req.query.edit ? plans.find((p) => p.id === Number(req.query.edit)) : null });
  },
  async create(req, res) {
    const p = await Plan.create(fields(req.body));
    await audit.record({ actor: req.actor, action: 'plan.create', entityType: 'Plan', entityId: p.id, after: p, organizationId: req.org?.id });
    req.flash('success', `Plan "${p.name}" created.`);
    res.redirect('/plans');
  },
  async update(req, res) {
    const p = await Plan.findByPk(req.params.id);
    const before = p.get({ plain: true });
    await p.update(req.body.toggle ? { active: !p.active } : fields(req.body));
    await audit.record({ actor: req.actor, action: 'plan.update', entityType: 'Plan', entityId: p.id, before, after: p, organizationId: req.org?.id });
    req.flash('success', `Plan "${p.name}" updated.`);
    res.redirect('/plans');
  },
  async destroy(req, res) {
    const p = await Plan.findByPk(req.params.id, { include: Organization });
    if (p.Organizations.length) { req.flash('error', `"${p.name}" is used by ${p.Organizations.length} organization(s). Deactivate it instead.`); return res.redirect('/plans'); }
    await audit.record({ actor: req.actor, action: 'plan.delete', entityType: 'Plan', entityId: p.id, before: p, organizationId: req.org?.id });
    await p.destroy();
    res.redirect('/plans');
  },
};
