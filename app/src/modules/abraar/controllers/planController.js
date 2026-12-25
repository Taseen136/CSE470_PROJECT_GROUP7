// Feature 13: subscription plans
const plans = require('../services/planService');
const { check } = require('../../../core/services/validate');

function planFrom(body) {
  const v = check(body);
  const data = {
    name: v.text('name', { label: 'Name', max: 60 }), maxSeats: v.int('maxSeats', { label: 'Seats', min: 1, max: 1e6 }), rpmCeiling: v.int('rpmCeiling', { label: 'Requests per minute', min: 1, max: 1e6 }),
    logRetentionDays: v.int('logRetentionDays', { label: 'Log days', min: 1, max: 3650 }), monthlyPrice: v.number('monthlyPrice', { label: 'Price', max: 1e6 }),
    description: v.text('description', { label: 'Description', max: 500, optional: true, fallback: null }),
  };
  v.done();
  return data;
}

module.exports = {
  async index(req, res) {
    const list = await plans.list();
    res.render('plans/index', { title: 'Subscription Plans', plans: list, edit: list.find((p) => p.id === Number(req.query.edit)) || null });
  },
  async create(req, res) {
    const p = await plans.create(req.actor, planFrom(req.body));
    req.flash('success', `Plan "${p.name}" created.`);
    res.redirect('/plans');
  },
  async update(req, res) {
    const p = await plans.update(req.actor, Number(req.params.id), planFrom(req.body));
    req.flash('success', `Plan "${p.name}" saved.`);
    res.redirect('/plans');
  },
  async toggle(req, res) {
    const p = await plans.toggle(req.actor, Number(req.params.id));
    req.flash('success', `Plan "${p.name}" is now ${p.active ? 'active' : 'inactive'}.`);
    res.redirect('/plans');
  },
  async destroy(req, res) {
    await plans.remove(req.actor, Number(req.params.id));
    req.flash('success', 'Plan deleted.');
    res.redirect('/plans');
  },
};
