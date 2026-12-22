// Feature 12: automated webhook & escalation alert engine
const { AlertChannel, AlertEvent } = require('../models');
const alerts = require('../services/alertService');
const audit = require('../services/auditService');
const { randomToken } = require('../services/crypto');

module.exports = {
  async index(req, res) {
    const channels = await AlertChannel.findAll({ where: { organizationId: req.org.id }, order: [['name', 'ASC']] });
    const events = await AlertEvent.findAll({ where: { organizationId: req.org.id }, include: AlertChannel, order: [['createdAt', 'DESC']], limit: 50 });
    res.render('pages/alerts/index', { title: 'Webhook & Escalation Alerts', channels, events, EVENTS: alerts.EVENTS });
  },
  async create(req, res) {
    const { name, type, target, minThreatScore } = req.body;
    if (type === 'webhook' && !/^https?:\/\//i.test(target)) { req.flash('error', 'Webhook target must be an http(s) URL.'); return res.redirect('/alerts'); }
    const c = await AlertChannel.create({ name, type, target, minThreatScore: Number(minThreatScore) || 0, events: [].concat(req.body.events || []),
      secret: type === 'webhook' ? `whsec_${randomToken(18)}` : null, organizationId: req.org.id });
    await audit.record({ actor: req.actor, action: 'alert.channel_create', entityType: 'AlertChannel', entityId: c.id, after: c, organizationId: req.org.id });
    req.flash('success', `Channel "${c.name}" created.`);
    res.redirect('/alerts');
  },
  async update(req, res) {
    const c = await AlertChannel.findOne({ where: { id: req.params.id, organizationId: req.org.id } });
    const before = c.get({ plain: true });
    const data = {};
    if (req.body.active !== undefined) data.active = req.body.active === 'true';
    if (req.body.events !== undefined || req.body.editEvents) data.events = [].concat(req.body.events || []);
    if (req.body.minThreatScore !== undefined) data.minThreatScore = Number(req.body.minThreatScore) || 0;
    await c.update(data);
    await audit.record({ actor: req.actor, action: 'alert.channel_update', entityType: 'AlertChannel', entityId: c.id, before, after: c, organizationId: req.org.id });
    res.redirect('/alerts');
  },
  async destroy(req, res) {
    const c = await AlertChannel.findOne({ where: { id: req.params.id, organizationId: req.org.id } });
    await audit.record({ actor: req.actor, action: 'alert.channel_delete', entityType: 'AlertChannel', entityId: c.id, before: c, organizationId: req.org.id });
    await c.destroy();
    res.redirect('/alerts');
  },
  async test(req, res) {
    const c = await AlertChannel.findOne({ where: { id: req.params.id, organizationId: req.org.id } });
    const ev = await alerts.deliver(c, 'test.ping', { message: 'Test alert from PromptShield', threatScore: 100 });
    req.flash(ev.status === 'failed' ? 'error' : 'success', `Test ${ev.status}: ${ev.responseInfo}`);
    res.redirect('/alerts');
  },
};
