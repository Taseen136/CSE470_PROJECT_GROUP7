// Feature 12: alert channels and delivery log
const alerts = require('../services/alertService');
const { check } = require('../../../core/services/validate');

function eventsFrom(v) {
  const events = v.list('events');
  if (events.some((e) => !alerts.EVENTS.includes(e))) v.fail('Unknown event.');
  return events;
}

module.exports = {
  async index(req, res) {
    const newSecret = req.session.newWebhookSecret;
    delete req.session.newWebhookSecret; // shown once
    res.render('alerts/index', { title: 'Webhook & E-mail Alerts', ...(await alerts.overview(req.org.id)), EVENTS: alerts.EVENTS, MAX_ATTEMPTS: alerts.MAX_ATTEMPTS, newSecret });
  },
  async create(req, res) {
    const v = check(req.body);
    const type = v.oneOf('type', ['webhook', 'email'], { label: 'Type' });
    const data = {
      type, name: v.text('name', { label: 'Name', max: 100 }), target: type === 'email' ? v.email('target', { label: 'E-mail' }) : v.text('target', { label: 'URL', max: 250 }),
      events: eventsFrom(v), minThreatScore: v.int('minThreatScore', { label: 'Minimum threat score', max: 100, fallback: 0 }),
    };
    if (!data.events.length) v.fail('Choose at least one event.');
    v.done();
    const { channel, secret } = await alerts.createChannel(req.actor, req.org.id, data);
    if (secret) req.session.newWebhookSecret = { name: channel.name, secret };
    req.flash('success', `Channel "${channel.name}" created.`);
    res.redirect('/alerts');
  },
  async update(req, res) {
    const v = check(req.body);
    const data = {};
    if (v.has('active')) data.active = v.bool('active');
    if (v.has('events') || v.has('editEvents')) data.events = eventsFrom(v);
    if (v.has('minThreatScore')) data.minThreatScore = v.int('minThreatScore', { label: 'Minimum threat score', max: 100 });
    v.done();
    await alerts.updateChannel(req.actor, req.org.id, Number(req.params.id), data);
    res.redirect('/alerts');
  },
  async destroy(req, res) {
    await alerts.removeChannel(req.actor, req.org.id, Number(req.params.id));
    req.flash('success', 'Channel deleted.');
    res.redirect('/alerts');
  },
  async test(req, res) {
    const r = await alerts.testChannel(req.org.id, Number(req.params.id));
    req.flash(r.status === 'failed' ? 'error' : 'success', `Test ${r.status}: ${r.responseInfo}`);
    res.redirect('/alerts');
  },
};
