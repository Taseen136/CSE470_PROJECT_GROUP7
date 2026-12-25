// Feature 2: AI provider vault and priority router
const providers = require('../services/providerService');
const { check } = require('../../../core/services/validate');

function providerFrom(body, { editing = false } = {}) {
  const v = check(body);
  const data = {
    name: v.text('name', { label: 'Name', max: 100, optional: editing }),
    model: v.text('model', { label: 'Model', max: 100, optional: editing }),
    baseUrl: v.has('baseUrl') ? v.text('baseUrl', { label: 'Base URL', max: 300, optional: true, fallback: null }) : undefined,
    apiKey: v.text('apiKey', { label: 'API key', max: 500, optional: true }),
    costPer1kTokens: v.number('costPer1kTokens', { label: 'Cost per 1k tokens', max: 1000, ...(editing ? { optional: true } : { fallback: 0.002 }) }),
    timeoutMs: v.int('timeoutMs', { label: 'Timeout', min: 1000, max: 60000, ...(editing ? { optional: true } : { fallback: 15000 }) }),
  };
  if (editing) { if (v.has('active')) data.active = v.bool('active'); } else data.type = v.oneOf('type', providers.TYPES, { label: 'Type' });
  v.done();
  return Object.fromEntries(Object.entries(data).filter(([, x]) => x !== undefined));
}

module.exports = {
  async index(req, res) {
    res.render('providers/index', { title: 'Provider Vault & Router', TYPES: providers.TYPES, ...(await providers.overview(req.org.id)) });
  },
  async create(req, res) {
    const p = await providers.create(req.actor, req.org.id, providerFrom(req.body));
    req.flash('success', `Provider "${p.name}" saved. Its key is encrypted.`);
    res.redirect('/providers');
  },
  async update(req, res) {
    await providers.update(req.actor, req.org.id, Number(req.params.id), providerFrom(req.body, { editing: true }));
    req.flash('success', 'Provider saved.');
    res.redirect('/providers');
  },
  async destroy(req, res) {
    await providers.remove(req.actor, req.org.id, Number(req.params.id));
    req.flash('success', 'Provider deleted.');
    res.redirect('/providers');
  },
  async setChain(req, res) {
    const v = check(req.body);
    const ids = v.ids('providerIds', { label: 'Provider' });
    v.done();
    const d = await providers.setChain(req.actor, req.org.id, Number(req.params.deptId), ids);
    req.flash('success', `Fallback order for ${d.name} saved.`);
    res.redirect('/providers');
  },
};
