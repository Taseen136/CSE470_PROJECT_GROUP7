// Feature 4 (proxy & failover) entry points, plus the request log / playground UI
const { Op } = require('sequelize');
const { PromptRequest, Department, VaultEntry, CacheEntry } = require('../models');
const gateway = require('../services/gatewayService');
const keys = require('../services/keyService');
const { bearer } = require('./keyController');

module.exports = {
  async apiChat(req, res) {
    const r = await gateway.handle(bearer(req), req.body || {});
    if (r.headers) res.set(r.headers);
    res.status(r.status).json(r.body);
  },
  // Poll a held (HITL) request. Only keys from the same department may read it.
  async apiStatus(req, res) {
    const v = await keys.validate(bearer(req));
    if (v.error) return res.status(v.status).json({ error: v.error });
    const pr = await PromptRequest.findOne({ where: { ref: req.params.ref, departmentId: v.key.departmentId } });
    if (!pr) return res.status(404).json({ error: 'Not found' });
    const body = { ref: pr.ref, status: pr.status, threat_score: pr.threatScore };
    if (['approved', 'completed'].includes(pr.status)) body.output = v.key.allowDetokenize ? await require('../services/piiService').detokenize(pr.responseText) : pr.responseText;
    if (pr.status === 'rejected') body.feedback = pr.reviewFeedback;
    res.json(body);
  },

  async index(req, res) {
    const depts = await Department.findAll({ where: { organizationId: req.org.id } });
    const where = { departmentId: depts.map((d) => d.id) };
    if (req.query.status) where.status = req.query.status;
    const list = await PromptRequest.findAll({ where, include: Department, order: [['createdAt', 'DESC']], limit: 100 });
    const vaultCount = await VaultEntry.count({ where: { expiresAt: { [Op.gt]: new Date() } } });
    res.render('pages/gateway/index', { title: 'Gateway: Proxy, Failover & PII Vault', list, vaultCount, result: req.session.playground, q: req.query });
    delete req.session.playground;
  },
  // Playground: send a prompt through the real pipeline with a client key
  async playground(req, res) {
    const messages = [];
    if (req.body.system) messages.push({ role: 'system', content: req.body.system });
    String(req.body.prompt || '').split(/\n---\n/).forEach((p) => p.trim() && messages.push({ role: 'user', content: p.trim() }));
    const r = await gateway.handle(String(req.body.key || '').trim(), { messages, model: req.body.model || undefined });
    req.session.playground = { status: r.status, body: r.body, key: req.body.key, prompt: req.body.prompt };
    res.redirect('/gateway');
  },
  async show(req, res) {
    const pr = await PromptRequest.findOne({ where: { ref: req.params.ref }, include: Department });
    if (!pr || pr.Department.organizationId !== req.org.id) return res.redirect('/gateway');
    res.render('pages/gateway/show', { title: pr.ref, pr });
  },
  async cache(req, res) {
    const list = await CacheEntry.findAll({ where: { organizationId: req.org.id }, order: [['hits', 'DESC']], limit: 100 });
    res.render('pages/gateway/cache', { title: 'Semantic Response Cache', list });
  },
  async purgeCache(req, res) {
    if (req.params.id) await CacheEntry.destroy({ where: { id: req.params.id, organizationId: req.org.id } });
    else await CacheEntry.destroy({ where: { organizationId: req.org.id } });
    req.flash('success', 'Cache purged.');
    res.redirect('/cache');
  },
};
