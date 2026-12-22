// Feature 10: turns blocked high-risk requests into incident tickets
const { Incident, IncidentNote } = require('../models');
const alerts = require('./alertService');

const TRANSITIONS = {
  Open: ['Investigating', 'False Positive', 'Resolved'],
  Investigating: ['False Positive', 'Resolved', 'Open'],
  'False Positive': ['Open'],
  Resolved: ['Open'],
};

const severityFor = (score) => (score >= 90 ? 'critical' : score >= 70 ? 'high' : score >= 40 ? 'medium' : 'low');

async function fromBlockedRequest(pr, dept, { reason }) {
  const severity = severityFor(pr.threatScore);
  const inc = await Incident.create({
    title: `${pr.threatCategory || 'policy'} blocked in ${dept.name}: ${reason}`.slice(0, 250),
    severity, category: pr.threatCategory || 'policy_violation', threatScore: pr.threatScore,
    organizationId: dept.organizationId, departmentId: dept.id, promptRequestId: pr.id,
  });
  await IncidentNote.create({ incidentId: inc.id, author: 'system', note: `Auto-created from request ${pr.ref}. Triggered: ${(pr.triggeredRules || []).map((r) => r.name || r.id).join(', ') || 'heuristics'}`, toStatus: 'Open' });
  await alerts.dispatch(dept.organizationId, severity === 'critical' ? 'incident.critical' : 'incident.created', { incidentId: inc.id, title: inc.title, severity, threatScore: pr.threatScore, department: dept.name });
  return inc;
}

async function transition(inc, toStatus, author, note) {
  if (!TRANSITIONS[inc.status]?.includes(toStatus)) throw Object.assign(new Error(`Cannot move from ${inc.status} to ${toStatus}`), { status: 400 });
  const from = inc.status;
  await inc.update({ status: toStatus, resolvedAt: ['Resolved', 'False Positive'].includes(toStatus) ? new Date() : null });
  await IncidentNote.create({ incidentId: inc.id, author, note: note || `Status changed to ${toStatus}`, fromStatus: from, toStatus });
  return inc;
}

module.exports = { fromBlockedRequest, transition, TRANSITIONS, severityFor };
