// Feature 2: upstream AI provider vault & priority router
const { Provider, Department, DepartmentProvider } = require('../models');
const { encrypt, decrypt, mask } = require('../services/crypto');
const audit = require('../services/auditService');

module.exports = {
  async index(req, res) {
    const providers = await Provider.findAll({ where: { organizationId: req.org.id }, order: [['name', 'ASC']] });
    const depts = await Department.findAll({ where: { organizationId: req.org.id }, include: { model: DepartmentProvider, include: Provider }, order: [['name', 'ASC']] });
    depts.forEach((d) => d.DepartmentProviders.sort((a, b) => a.priority - b.priority));
    res.render('pages/providers/index', { title: 'Provider Vault & Router', providers, depts, masked: (p) => mask(decrypt(p.encryptedKey) || '') });
  },
  async create(req, res) {
    const { name, type, baseUrl, model, apiKey, costPer1kTokens, timeoutMs } = req.body;
    const p = await Provider.create({ name, type, baseUrl: baseUrl || null, model, costPer1kTokens: costPer1kTokens || 0.002, timeoutMs: timeoutMs || 15000,
      encryptedKey: apiKey ? encrypt(apiKey) : null, organizationId: req.org.id });
    await audit.record({ actor: req.actor, action: 'provider.create', entityType: 'Provider', entityId: p.id, after: p, organizationId: req.org.id });
    req.flash('success', `Provider "${p.name}" stored. The master key is encrypted at rest.`);
    res.redirect('/providers');
  },
  async update(req, res) {
    const p = await Provider.findOne({ where: { id: req.params.id, organizationId: req.org.id } });
    const before = p.get({ plain: true });
    const data = {};
    for (const k of ['name', 'baseUrl', 'model', 'costPer1kTokens', 'timeoutMs']) if (req.body[k] !== undefined && req.body[k] !== '') data[k] = req.body[k];
    if (req.body.active !== undefined) data.active = req.body.active === 'true';
    if (req.body.apiKey) data.encryptedKey = encrypt(req.body.apiKey); // key rotation
    await p.update(data);
    await audit.record({ actor: req.actor, action: req.body.apiKey ? 'provider.rotate_key' : 'provider.update', entityType: 'Provider', entityId: p.id, before, after: p, organizationId: req.org.id });
    req.flash('success', 'Provider updated.');
    res.redirect('/providers');
  },
  async destroy(req, res) {
    const p = await Provider.findOne({ where: { id: req.params.id, organizationId: req.org.id } });
    await audit.record({ actor: req.actor, action: 'provider.delete', entityType: 'Provider', entityId: p.id, before: p, organizationId: req.org.id });
    await p.destroy();
    res.redirect('/providers');
  },
  // Replace a department's fallback chain. Body: providerIds[] in priority order.
  async setChain(req, res) {
    const d = await Department.findOne({ where: { id: req.params.deptId, organizationId: req.org.id }, include: DepartmentProvider });
    const before = { chain: d.DepartmentProviders.sort((a, b) => a.priority - b.priority).map((x) => x.providerId) };
    const ids = [].concat(req.body.providerIds || []).filter(Boolean).map(Number);
    const unique = [...new Set(ids)];
    await DepartmentProvider.destroy({ where: { departmentId: d.id } });
    await DepartmentProvider.bulkCreate(unique.map((providerId, i) => ({ departmentId: d.id, providerId, priority: i + 1 })));
    await audit.record({ actor: req.actor, action: 'router.set_chain', entityType: 'Department', entityId: d.id, before, after: { chain: unique }, organizationId: req.org.id });
    req.flash('success', `Fallback order for ${d.name} saved.`);
    res.redirect('/providers');
  },
};
