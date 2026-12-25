// Joins the firewall (Feature 6) and the custom rules (Feature 8) into one decision: allow, review or block.
// It only looks. It saves nothing and calls no provider, so the sandbox (Feature 11) can use it too.
const { Department } = require('../../../core/models');
const { findOr404, badRequest } = require('../../../core/services/errors');
const audit = require('../../taseen/services/auditService');
const firewall = require('./firewallService');
const policy = require('./policyService');

async function assess(dept, messages, { includeDrafts = false, ruleIds } = {}) {
  const rules = await policy.rulesFor({ organizationId: dept.organizationId, departmentId: dept.id, includeDrafts, ruleIds });
  const fw = firewall.evaluate(messages);
  const pol = policy.evaluate(messages.map((m) => m.content).join('\n'), rules);
  const score = Math.min(100, fw.score + pol.score);
  let decision = 'allow';
  if (pol.action === 'block' || score >= dept.blockThreshold) decision = 'block';
  else if (pol.action === 'review' || score >= dept.hitlThreshold) decision = 'review';
  return { score, decision, category: fw.category || (pol.triggered.length ? 'policy_violation' : null), firewall: fw, policy: pol, rules };
}

// A short list for the request log: what raised the score.
const explain = (a) => [...a.policy.triggered, ...a.firewall.signals.map((s) => ({ id: s.id, name: s.id, action: 'heuristic', weight: s.weight, role: s.role }))];

// Scores from these two numbers up go to a manager, or are blocked.
async function setThresholds(actor, organizationId, departmentId, { hitlThreshold, blockThreshold }) {
  if (hitlThreshold >= blockThreshold) throw badRequest('The review score must be lower than the block score.');
  const d = await findOr404(Department, { id: departmentId, organizationId });
  const before = audit.snapshot(d);
  await d.update({ hitlThreshold, blockThreshold });
  await audit.record({ actor, action: 'firewall.thresholds', entityType: 'Department', entityId: departmentId, before, after: d, organizationId });
  return d;
}

module.exports = { assess, explain, setThresholds };
