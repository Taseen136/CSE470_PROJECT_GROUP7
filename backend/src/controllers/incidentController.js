// Feature 10: security incident ticketing & triage workflow
const { Incident, IncidentNote, Department, PromptRequest } = require('../models');
const incidents = require('../services/incidentService');
const audit = require('../services/auditService');

module.exports = {
  async index(req, res) {
    const where = { organizationId: req.org.id };
    if (req.query.status) where.status = req.query.status;
    if (req.query.severity) where.severity = req.query.severity;
    const list = await Incident.findAll({ where, include: Department, order: [['createdAt', 'DESC']], limit: 200 });
    const counts = {};
    for (const s of ['Open', 'Investigating', 'False Positive', 'Resolved']) counts[s] = await Incident.count({ where: { organizationId: req.org.id, status: s } });
    res.render('pages/incidents/index', { title: 'Security Incidents', list, counts, q: req.query });
  },
  async show(req, res) {
    const inc = await Incident.findOne({ where: { id: req.params.id, organizationId: req.org.id }, include: [Department, PromptRequest, { model: IncidentNote }], order: [[IncidentNote, 'createdAt', 'ASC']] });
    if (!inc) return res.redirect('/incidents');
    res.render('pages/incidents/show', { title: `Incident #${inc.id}`, inc, next: incidents.TRANSITIONS[inc.status] });
  },
  async transition(req, res) {
    const inc = await Incident.findOne({ where: { id: req.params.id, organizationId: req.org.id } });
    const before = inc.get({ plain: true });
    try {
      await incidents.transition(inc, req.body.status, req.actor, req.body.note);
      await audit.record({ actor: req.actor, action: 'incident.transition', entityType: 'Incident', entityId: inc.id, before, after: inc, organizationId: req.org.id });
    } catch (e) { req.flash('error', e.message); }
    res.redirect(`/incidents/${inc.id}`);
  },
  async note(req, res) {
    const inc = await Incident.findOne({ where: { id: req.params.id, organizationId: req.org.id } });
    if (req.body.note) await IncidentNote.create({ incidentId: inc.id, author: req.actor, note: req.body.note });
    if (req.body.assignee !== undefined) await inc.update({ assignee: req.body.assignee || null });
    res.redirect(`/incidents/${inc.id}`);
  },
};
