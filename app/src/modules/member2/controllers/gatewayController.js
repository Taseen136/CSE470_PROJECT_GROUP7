// Features 4, 5 and 16: gateway API, playground, request log and cache page
const gateway = require('../services/gatewayService');
const keys = require('../services/keyService');
const cache = require('../services/cacheService');
const audit = require('../../member1/services/auditService');
const { bearer } = require('./keyController');
const { departmentsFor } = require('../../../core/middleware/auth');
const { check } = require('../../../core/services/validate');

const idsOf = async (req) => (await departmentsFor(req)).map((d) => d.id);

module.exports = {
  // JSON API
  async apiChat(req, res) {
    const r = await gateway.handle(bearer(req), req.body);
    if (r.headers) res.set(r.headers);
    res.status(r.status).json(r.body);
  },
  async apiStatus(req, res) {
    const v = await keys.validate(bearer(req));
    if (v.error) return res.status(v.status).json({ error: v.error });
    return res.json(await gateway.statusOf(v.key, req.params.ref));
  },

  // Pages
  async index(req, res) {
    const v = check(req.query);
    const status = v.oneOf('status', gateway.STATUSES, { label: 'Status', optional: true });
    v.done();
    const result = req.session.playground;
    delete req.session.playground;
    res.render('gateway/index', { title: 'Gateway: Proxy, Failover & PII Vault', ...(await gateway.log(await idsOf(req), status)), result, status, STATUSES: gateway.STATUSES });
  },
  // Sends a prompt through the real pipeline with a client key.
  async playground(req, res) {
    const v = check(req.body);
    const key = v.text('key', { label: 'Key', max: 200 });
    const system = v.text('system', { label: 'System message', max: 20000, optional: true });
    const prompt = v.text('prompt', { label: 'Prompt', max: 100000 });
    v.done();
    const messages = prompt.split(/\r?\n---\r?\n/).filter((p) => p.trim()).map((p) => ({ role: 'user', content: p.trim() }));
    if (system) messages.unshift({ role: 'system', content: system });
    const r = await gateway.handle(key, { messages });
    req.session.playground = { status: r.status, body: r.body };
    res.redirect('/gateway');
  },
  async show(req, res) {
    const pr = await gateway.findByRef(await idsOf(req), req.params.ref);
    res.render('gateway/show', { title: pr.ref, pr });
  },
  async cache(req, res) {
    res.render('gateway/cache', { title: 'Response Cache', list: await cache.list(req.org.id) });
  },
  async purgeCache(req, res) {
    const id = req.params.id ? Number(req.params.id) : null;
    const deleted = await cache.purge(req.org.id, id);
    await audit.record({ actor: req.actor, action: 'cache.purge', entityType: 'CacheEntry', entityId: id ?? 'all', after: { deleted }, organizationId: req.org.id });
    req.flash('success', `${deleted} cache ${deleted === 1 ? 'entry' : 'entries'} deleted.`);
    res.redirect('/cache');
  },
};
