// Feature 17: prompt template library
const templates = require('../services/templateService');
const { departmentsFor } = require('../../../core/middleware/auth');
const { check } = require('../../../core/services/validate');

async function scopeOf(req) {
  const depts = await departmentsFor(req);
  return { depts, scope: { organizationId: req.org.id, departmentIds: depts.map((d) => d.id) } };
}
function contentFrom(v) {
  return { name: v.text('name', { label: 'Name', max: 100 }), body: v.text('body', { label: 'Template text', max: 20000 }), shared: v.bool('shared') };
}

module.exports = {
  async index(req, res) {
    const { depts, scope } = await scopeOf(req);
    const v = check(req.query);
    const filter = { departmentId: v.id('dept', { label: 'Department', optional: true }), search: v.text('q', { label: 'Search', max: 100, optional: true }) };
    v.done();
    res.render('templates/index', { title: 'Prompt Template Library', list: await templates.list(scope, filter), depts, q: req.query });
  },
  async show(req, res) {
    const { scope } = await scopeOf(req);
    const t = await templates.find(scope, Number(req.params.id));
    const filled = req.query.render ? { text: templates.render(t.body, req.query), missing: templates.missing(t.body, req.query) } : null;
    res.render('templates/show', { title: t.name, t, history: await templates.history(t), filled, values: req.query });
  },
  async create(req, res) {
    const { scope } = await scopeOf(req);
    const v = check(req.body);
    const data = { ...contentFrom(v), departmentId: v.id('departmentId', { label: 'Department' }) };
    v.done();
    const t = await templates.create(req.actor, scope, data);
    res.redirect(`/templates/${t.id}`);
  },
  async update(req, res) {
    const { scope } = await scopeOf(req);
    const v = check(req.body);
    const data = contentFrom(v);
    v.done();
    const t = await templates.edit(req.actor, scope, Number(req.params.id), data);
    req.flash('success', `Saved as version ${t.version}.`);
    res.redirect(`/templates/${t.id}`);
  },
  async toggleLock(req, res) {
    const { scope } = await scopeOf(req);
    const t = await templates.toggleLock(req.actor, scope, Number(req.params.id));
    res.redirect(`/templates/${t.id}`);
  },
  async restore(req, res) {
    const { scope } = await scopeOf(req);
    const t = await templates.restore(req.actor, scope, Number(req.params.id));
    req.flash('success', `Restored as version ${t.version}.`);
    res.redirect(`/templates/${t.id}`);
  },
  async destroy(req, res) {
    const { scope } = await scopeOf(req);
    await templates.remove(req.actor, scope, Number(req.params.id));
    req.flash('success', 'Template deleted.');
    res.redirect('/templates');
  },
};
