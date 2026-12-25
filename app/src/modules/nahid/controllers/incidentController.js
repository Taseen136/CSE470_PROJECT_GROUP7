// Feature 10: incident tickets
const incidents = require('../services/incidentService');
const { check } = require('../../../core/services/validate');

module.exports = {
  async index(req, res) {
    const v = check(req.query);
    const filter = { status: v.oneOf('status', incidents.STATUSES, { label: 'Status', optional: true }), severity: v.oneOf('severity', incidents.SEVERITIES, { label: 'Severity', optional: true }) };
    v.done();
    res.render('incidents/index', { title: 'Security Incidents', ...(await incidents.overview(req.org.id, filter)), q: filter, SEVERITIES: incidents.SEVERITIES });
  },
  async show(req, res) {
    const inc = await incidents.details(req.org.id, Number(req.params.id));
    res.render('incidents/show', { title: `Incident #${inc.id}`, inc, next: incidents.TRANSITIONS[inc.status] });
  },
  async transition(req, res) {
    const v = check(req.body);
    const status = v.oneOf('status', incidents.STATUSES, { label: 'Status' });
    const note = v.text('note', { label: 'Note', max: 2000, optional: true });
    v.done();
    await incidents.transition(req.actor, req.org.id, Number(req.params.id), status, note);
    res.redirect(`/incidents/${req.params.id}`);
  },
  async note(req, res) {
    const v = check(req.body);
    const note = v.text('note', { label: 'Note', max: 2000 });
    v.done();
    await incidents.addNote(req.actor, req.org.id, Number(req.params.id), note);
    res.redirect(`/incidents/${req.params.id}`);
  },
  async assign(req, res) {
    const v = check(req.body);
    const assignee = v.text('assignee', { label: 'Assignee', max: 100, optional: true, fallback: null });
    v.done();
    await incidents.assign(req.actor, req.org.id, Number(req.params.id), assignee);
    res.redirect(`/incidents/${req.params.id}`);
  },
};
