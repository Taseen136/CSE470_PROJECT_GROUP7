// Feature 3 (ephemeral keys & rolling refresh) + Feature 7 (limits & circuit breaker controls)
const { Op } = require('sequelize');
const { ApiKey, Department } = require('../models');
const keys = require('../services/keyService');
const limiter = require('../services/rateLimiter');
const audit = require('../services/auditService');

const bearer = (req) => (req.get('authorization') || '').replace(/^Bearer\s+/i, '') || req.get('x-api-key') || req.body?.key;

module.exports = {
  // ---- web UI ----
  async index(req, res) {
    const depts = await Department.findAll({ where: { organizationId: req.org.id } });
    const list = await ApiKey.findAll({ where: { departmentId: depts.map((d) => d.id), [Op.or]: [{ expiresAt: { [Op.gt]: new Date(Date.now() - 600e3) } }, { circuitOpenUntil: { [Op.gt]: new Date() } }] },
      include: Department, order: [['createdAt', 'DESC']], limit: 100 });
    const stats = Object.fromEntries(list.map((k) => [k.id, limiter.stats(k.sessionId)]));
    res.render('pages/keys/index', { title: 'Ephemeral Keys & Traffic Control', list, depts, stats, issued: req.session.issuedKey, now: Date.now() });
    delete req.session.issuedKey;
  },
  async issue(req, res) {
    const d = await Department.findOne({ where: { id: req.body.departmentId, organizationId: req.org.id } });
    const { raw, key } = await keys.issue({ departmentId: d.id, ttlSeconds: req.body.ttlSeconds, label: req.body.label, rpmLimit: Number(req.body.rpmLimit) || undefined, tpmLimit: Number(req.body.tpmLimit) || undefined });
    await audit.record({ actor: req.actor, action: 'key.issue', entityType: 'ApiKey', entityId: key.id, after: key, organizationId: req.org.id });
    req.session.issuedKey = { raw, ttl: key.ttlSeconds, session: key.sessionId };
    res.redirect('/keys');
  },
  async revoke(req, res) {
    const k = await ApiKey.findByPk(req.params.id, { include: Department });
    if (k.Department.organizationId !== req.org.id) return res.redirect('/keys');
    await keys.revokeSession(k.sessionId);
    await audit.record({ actor: req.actor, action: 'key.revoke_session', entityType: 'ApiKey', entityId: k.id, before: { sessionId: k.sessionId, revoked: false }, after: { sessionId: k.sessionId, revoked: true }, organizationId: req.org.id });
    req.flash('success', `Session ${k.sessionId} revoked.`);
    res.redirect('/keys');
  },
  async resetBreaker(req, res) {
    const k = await ApiKey.findByPk(req.params.id, { include: Department });
    if (k.Department.organizationId !== req.org.id) return res.redirect('/keys');
    const before = { circuitOpenUntil: k.circuitOpenUntil };
    await ApiKey.update({ circuitOpenUntil: null }, { where: { sessionId: k.sessionId } });
    await limiter.reset(k);
    await audit.record({ actor: req.actor, action: 'breaker.reset', entityType: 'ApiKey', entityId: k.id, before, after: { circuitOpenUntil: null }, organizationId: req.org.id });
    req.flash('success', 'Circuit breaker reset.');
    res.redirect('/keys');
  },

  // ---- JSON API ----
  async apiRefresh(req, res) {
    const r = await keys.refresh(bearer(req));
    if (r.error) return res.status(r.status).json({ error: r.error });
    res.json({ key: r.raw, expires_at: r.key.expiresAt, ttl_seconds: r.key.ttlSeconds, session_id: r.key.sessionId });
  },
  bearer,
};
