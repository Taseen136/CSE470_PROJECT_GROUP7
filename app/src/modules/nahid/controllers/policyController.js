// Feature 8: rule builder
const { Department } = require('../../../core/models');
const policy = require('../services/policyService');
const { check } = require('../../../core/services/validate');
const { byName } = require('../../../core/services/util');

function ruleFrom(body) {
  const v = check(body);
  const data = {
    name: v.text('name', { label: 'Name', max: 100 }), kind: v.oneOf('kind', policy.KINDS, { label: 'Kind' }), pattern: v.text('pattern', { label: 'Pattern', max: 1000 }),
    flags: v.text('flags', { label: 'Flags', max: 4, optional: true, fallback: '' }), action: v.oneOf('action', policy.ACTIONS, { label: 'Action' }),
    weight: v.int('weight', { label: 'Weight', max: 100, fallback: 20 }), description: v.text('description', { label: 'Description', max: 500, optional: true, fallback: null }),
    departmentId: v.id('departmentId', { label: 'Department', optional: true, fallback: null }),
  };
  v.done();
  return data;
}

module.exports = {
  async index(req, res) {
    const depts = await Department.findAll({ where: { organizationId: req.org.id }, order: byName });
    const { rules, all } = await policy.overview(req.org.id);
    const edit = all.find((r) => r.id === Number(req.query.edit)) || null;
    res.render('policies/index', { title: 'Compliance Policy Builder', rules, depts, edit, ACTIONS: policy.ACTIONS });
  },
  async create(req, res) {
    const r = await policy.create(req.actor, req.org.id, ruleFrom(req.body), { activate: check(req.body).bool('activate') });
    req.flash('success', `Rule "${r.name}" saved as ${r.status}.`);
    res.redirect('/policies');
  },
  async update(req, res) {
    const r = await policy.edit(req.actor, req.org.id, Number(req.params.id), ruleFrom(req.body));
    req.flash('success', `Draft version ${r.version} saved. Activate it to use it.`);
    res.redirect('/policies');
  },
  async setStatus(req, res) {
    const v = check(req.body);
    const status = v.oneOf('status', ['active', 'inactive'], { label: 'Status' });
    v.done();
    await policy.setStatus(req.actor, req.org.id, Number(req.params.id), status);
    res.redirect('/policies');
  },
  async destroy(req, res) {
    await policy.remove(req.actor, req.org.id, Number(req.params.id));
    req.flash('success', 'Rule deleted, with all of its versions.');
    res.redirect('/policies');
  },
};
