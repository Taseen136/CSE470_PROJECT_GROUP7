// Feature 17: corporate prompt template library (versioned, shareable, lockable)
const { Op } = require('sequelize');
const { PromptTemplate, Department } = require('../models');
const tpl = require('../services/templateService');
const audit = require('../services/auditService');
const { randomToken } = require('../services/crypto');

async function visible(orgId) {
  const depts = await Department.findAll({ where: { organizationId: orgId } });
  return { depts, ids: depts.map((d) => d.id) };
}

module.exports = {
  async index(req, res) {
    const { depts, ids } = await visible(req.org.id);
    const where = { departmentId: ids, isLatest: true };
    if (req.query.dept) where[Op.or] = [{ departmentId: Number(req.query.dept) }, { shared: true }];
    if (req.query.q) where.name = { [Op.like]: `%${req.query.q}%` };
    const list = await PromptTemplate.findAll({ where, include: Department, order: [['name', 'ASC']] });
    res.render('pages/templates/index', { title: 'Prompt Template Library', list, depts, q: req.query });
  },
  async show(req, res) {
    const { depts, ids } = await visible(req.org.id);
    const t = await PromptTemplate.findOne({ where: { id: req.params.id, departmentId: ids }, include: Department });
    const history = await PromptTemplate.findAll({ where: { templateKey: t.templateKey }, order: [['version', 'DESC']] });
    const rendered = req.query.render ? tpl.render(t.body, req.query) : null;
    res.render('pages/templates/show', { title: t.name, t, history, depts, rendered, values: req.query });
  },
  async create(req, res) {
    const { ids } = await visible(req.org.id);
    if (!ids.includes(Number(req.body.departmentId))) throw Object.assign(new Error('Unknown department'), { status: 400 });
    const t = await PromptTemplate.create({ name: req.body.name, body: req.body.body, variables: tpl.extract(req.body.body), departmentId: req.body.departmentId,
      shared: req.body.shared === 'on', templateKey: `tpl_${randomToken(6)}`, author: req.actor });
    await audit.record({ actor: req.actor, action: 'template.create', entityType: 'PromptTemplate', entityId: t.id, after: t, organizationId: req.org.id });
    res.redirect(`/templates/${t.id}`);
  },
  // Editing creates a new version; the previous one is kept for history.
  async update(req, res) {
    const { ids } = await visible(req.org.id);
    const cur = await PromptTemplate.findOne({ where: { id: req.params.id, departmentId: ids } });
    if (cur.locked) { req.flash('error', 'This template is locked (approved). Unlock it before editing.'); return res.redirect(`/templates/${cur.id}`); }
    if (!cur.isLatest) { req.flash('error', 'Only the latest version can be edited.'); return res.redirect(`/templates/${cur.id}`); }
    await cur.update({ isLatest: false });
    const t = await PromptTemplate.create({ name: req.body.name || cur.name, body: req.body.body, variables: tpl.extract(req.body.body), departmentId: cur.departmentId,
      shared: req.body.shared === 'on', templateKey: cur.templateKey, version: cur.version + 1, author: req.actor });
    await audit.record({ actor: req.actor, action: 'template.new_version', entityType: 'PromptTemplate', entityId: t.id, before: cur, after: t, organizationId: req.org.id });
    req.flash('success', `Saved as version ${t.version}.`);
    res.redirect(`/templates/${t.id}`);
  },
  async toggleLock(req, res) {
    const { ids } = await visible(req.org.id);
    const t = await PromptTemplate.findOne({ where: { id: req.params.id, departmentId: ids } });
    const before = t.get({ plain: true });
    await t.update({ locked: !t.locked });
    await audit.record({ actor: req.actor, action: t.locked ? 'template.lock' : 'template.unlock', entityType: 'PromptTemplate', entityId: t.id, before, after: t, organizationId: req.org.id });
    res.redirect(`/templates/${t.id}`);
  },
  async restore(req, res) {
    const { ids } = await visible(req.org.id);
    const old = await PromptTemplate.findOne({ where: { id: req.params.id, departmentId: ids } });
    const latest = await PromptTemplate.findOne({ where: { templateKey: old.templateKey, isLatest: true } });
    if (latest.locked) { req.flash('error', 'Latest version is locked.'); return res.redirect(`/templates/${latest.id}`); }
    await latest.update({ isLatest: false });
    const t = await PromptTemplate.create({ name: old.name, body: old.body, variables: old.variables, departmentId: old.departmentId, shared: old.shared,
      templateKey: old.templateKey, version: latest.version + 1, author: req.actor });
    await audit.record({ actor: req.actor, action: 'template.restore', entityType: 'PromptTemplate', entityId: t.id, before: latest, after: t, organizationId: req.org.id });
    res.redirect(`/templates/${t.id}`);
  },
  async destroy(req, res) {
    const { ids } = await visible(req.org.id);
    const t = await PromptTemplate.findOne({ where: { id: req.params.id, departmentId: ids } });
    if (t.locked) { req.flash('error', 'Locked templates cannot be deleted.'); return res.redirect(`/templates/${t.id}`); }
    await audit.record({ actor: req.actor, action: 'template.delete', entityType: 'PromptTemplate', entityId: t.id, before: t, organizationId: req.org.id });
    await PromptTemplate.destroy({ where: { templateKey: t.templateKey } });
    res.redirect('/templates');
  },
};
