// Feature 8: custom compliance policy & regex rule builder (author, version, activate, delete)
const { PolicyRule, Department } = require('../models');
const policy = require('../services/policyService');
const audit = require('../services/auditService');
const { randomToken } = require('../services/crypto');

const fields = (b) => ({ name: b.name, kind: b.kind, pattern: b.pattern, flags: b.flags || 'i', action: b.action, weight: Number(b.weight) || 20,
  description: b.description, departmentId: b.departmentId ? Number(b.departmentId) : null });

module.exports = {
  async index(req, res) {
    const depts = await Department.findAll({ where: { organizationId: req.org.id } });
    const list = await PolicyRule.findAll({ where: { organizationId: req.org.id }, include: Department, order: [['ruleKey', 'ASC'], ['version', 'DESC']] });
    const latest = {}; const history = {};
    for (const r of list) { if (!latest[r.ruleKey]) latest[r.ruleKey] = r; else (history[r.ruleKey] = history[r.ruleKey] || []).push(r); }
    res.render('pages/policies/index', { title: 'Compliance Policy Builder', rules: Object.values(latest), history, depts, edit: req.query.edit ? list.find((r) => r.id === Number(req.query.edit)) : null });
  },
  async create(req, res) {
    const f = fields(req.body);
    const err = policy.validatePattern(f.kind, f.pattern, f.flags);
    if (err) { req.flash('error', `Invalid pattern: ${err}`); return res.redirect('/policies'); }
    const r = await PolicyRule.create({ ...f, ruleKey: `rule_${randomToken(6)}`, status: req.body.activate ? 'active' : 'draft', organizationId: req.org.id });
    await audit.record({ actor: req.actor, action: 'policy.create', entityType: 'PolicyRule', entityId: r.id, after: r, organizationId: req.org.id });
    req.flash('success', `Rule "${r.name}" saved as ${r.status}.`);
    res.redirect('/policies');
  },
  // Editing an active rule creates a new draft version; the active one keeps enforcing until the draft is activated.
  async update(req, res) {
    const cur = await PolicyRule.findOne({ where: { id: req.params.id, organizationId: req.org.id } });
    const f = fields(req.body);
    const err = policy.validatePattern(f.kind, f.pattern, f.flags);
    if (err) { req.flash('error', `Invalid pattern: ${err}`); return res.redirect('/policies'); }
    let r;
    if (cur.status === 'draft') { const before = cur.get({ plain: true }); r = await cur.update(f); await audit.record({ actor: req.actor, action: 'policy.edit_draft', entityType: 'PolicyRule', entityId: r.id, before, after: r, organizationId: req.org.id }); }
    else {
      const maxV = await PolicyRule.max('version', { where: { ruleKey: cur.ruleKey } });
      r = await PolicyRule.create({ ...f, ruleKey: cur.ruleKey, version: maxV + 1, status: 'draft', organizationId: req.org.id });
      await audit.record({ actor: req.actor, action: 'policy.new_version', entityType: 'PolicyRule', entityId: r.id, before: cur, after: r, organizationId: req.org.id });
    }
    req.flash('success', `Saved draft v${r.version}. Activate it to enforce.`);
    res.redirect('/policies');
  },
  async setStatus(req, res) {
    const r = await PolicyRule.findOne({ where: { id: req.params.id, organizationId: req.org.id } });
    const before = r.get({ plain: true });
    const status = req.body.status;
    if (!['active', 'inactive', 'draft'].includes(status)) return res.redirect('/policies');
    if (status === 'active') await PolicyRule.update({ status: 'superseded' }, { where: { ruleKey: r.ruleKey, status: 'active' } });
    await r.update({ status });
    await audit.record({ actor: req.actor, action: `policy.${status === 'active' ? 'activate' : status}`, entityType: 'PolicyRule', entityId: r.id, before, after: r, organizationId: req.org.id });
    res.redirect('/policies');
  },
  async destroy(req, res) {
    const r = await PolicyRule.findOne({ where: { id: req.params.id, organizationId: req.org.id } });
    const all = await PolicyRule.findAll({ where: { ruleKey: r.ruleKey } });
    await audit.record({ actor: req.actor, action: 'policy.delete', entityType: 'PolicyRule', entityId: r.id, before: r, after: { deletedVersions: all.length }, organizationId: req.org.id });
    await PolicyRule.destroy({ where: { ruleKey: r.ruleKey } });
    req.flash('success', 'Rule and all its versions deleted.');
    res.redirect('/policies');
  },
};
