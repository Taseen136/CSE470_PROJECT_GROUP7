// Feature 10: a blocked prompt becomes an incident ticket. Auditors move it through fixed steps and add notes.
const { Incident, IncidentNote, Department, PromptRequest } = require('../../../core/models');
const { badRequest, findOr404 } = require('../../../core/services/errors');
const audit = require('../../taseen/services/auditService');
const alerts = require('../../abraar/services/alertService');

const TRANSITIONS = {
  Open: ['Investigating', 'False Positive', 'Resolved'],
  Investigating: ['False Positive', 'Resolved', 'Open'],
  'False Positive': ['Open'],
  Resolved: ['Open'],
};
const STATUSES = Object.keys(TRANSITIONS);
const SEVERITIES = ['low', 'medium', 'high', 'critical'];
const severityFor = (score) => (score >= 90 ? 'critical' : score >= 70 ? 'high' : score >= 40 ? 'medium' : 'low');

async function fromBlockedRequest(pr, dept) {
  const severity = severityFor(pr.threatScore);
  const names = (pr.triggeredRules || []).map((r) => r.name);
  const { organizationId } = dept;
  const inc = await Incident.create({
    title: `${pr.threatCategory || 'policy'} blocked in ${dept.name}: ${names[0] || 'threat score'}`.slice(0, 250), severity,
    category: pr.threatCategory || 'policy_violation', threatScore: pr.threatScore, organizationId, departmentId: dept.id, promptRequestId: pr.id,
  });
  await IncidentNote.create({ incidentId: inc.id, author: 'system', note: `Created from request ${pr.ref}. Triggered: ${names.join(', ') || 'heuristics'}`, toStatus: 'Open' });
  await alerts.dispatch(organizationId, severity === 'critical' ? 'incident.critical' : 'incident.created', { incidentId: inc.id, title: inc.title, severity, threatScore: pr.threatScore, department: dept.name });
  return inc;
}

async function overview(organizationId, { status, severity }) {
  const list = await Incident.findAll({ where: { organizationId, ...(status ? { status } : {}), ...(severity ? { severity } : {}) }, include: Department, order: [['id', 'DESC']], limit: 200 });
  const counts = {};
  for (const s of STATUSES) counts[s] = await Incident.count({ where: { organizationId, status: s } });
  return { list, counts };
}

const details = (organizationId, id) => findOr404(Incident, { id, organizationId }, { include: [Department, PromptRequest, IncidentNote], order: [[IncidentNote, 'id', 'ASC']] });

async function transition(actor, organizationId, id, toStatus, note) {
  const inc = await findOr404(Incident, { id, organizationId });
  const from = inc.status;
  if (!TRANSITIONS[from].includes(toStatus)) throw badRequest(`An incident cannot go from "${from}" to "${toStatus}".`);
  const before = audit.snapshot(inc);
  await inc.update({ status: toStatus, resolvedAt: ['Resolved', 'False Positive'].includes(toStatus) ? new Date() : null });
  await IncidentNote.create({ incidentId: id, author: actor, note: note || `Status changed to ${toStatus}`, fromStatus: from, toStatus });
  await audit.record({ actor, action: 'incident.transition', entityType: 'Incident', entityId: id, before, after: inc, organizationId });
  return inc;
}

async function addNote(actor, organizationId, id, note) {
  await findOr404(Incident, { id, organizationId });
  return IncidentNote.create({ incidentId: id, author: actor, note });
}

async function assign(actor, organizationId, id, assignee) {
  const inc = await findOr404(Incident, { id, organizationId });
  const before = { assignee: inc.assignee };
  await inc.update({ assignee });
  await audit.record({ actor, action: 'incident.assign', entityType: 'Incident', entityId: id, before, after: { assignee }, organizationId });
  return inc;
}

module.exports = { TRANSITIONS, STATUSES, SEVERITIES, severityFor, fromBlockedRequest, overview, details, transition, addNote, assign };
