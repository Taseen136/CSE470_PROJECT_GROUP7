// Feature 8: custom compliance rules (regex or code-word lists) with versioning
const { Op } = require('sequelize');
const { PolicyRule } = require('../models');

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(rule) {
  if (rule.kind === 'codeword') {
    const words = rule.pattern.split(/[,\n]/).map((w) => w.trim()).filter(Boolean).map(esc);
    return new RegExp(`\\b(${words.join('|')})\\b`, 'gi');
  }
  const flags = [...new Set(((rule.flags || '') + 'g').split(''))].filter((f) => 'gimsuy'.includes(f)).join('');
  return new RegExp(rule.pattern, flags);
}

function validatePattern(kind, pattern, flags) {
  try { compile({ kind, pattern, flags }); return null; } catch (e) { return e.message; }
}

// Rules that apply to a department: org-wide + department-specific, active only (or explicit ids for dry runs)
async function rulesFor({ organizationId, departmentId, includeDrafts = false, ruleIds }) {
  if (ruleIds && ruleIds.length) return PolicyRule.findAll({ where: { id: ruleIds } });
  return PolicyRule.findAll({
    where: {
      organizationId,
      status: includeDrafts ? { [Op.in]: ['active', 'draft'] } : 'active',
      [Op.or]: [{ departmentId: null }, { departmentId: departmentId || null }],
    },
  });
}

// Evaluate text against rules. Returns triggered rules, combined score, strongest action, redacted text.
function evaluate(text, rules) {
  const order = { flag: 1, redact: 2, review: 3, block: 4 };
  let redacted = String(text || '');
  const triggered = [];
  for (const r of rules) {
    let re;
    try { re = compile(r); } catch { continue; }
    const matches = redacted.match(re);
    if (matches && matches.length) {
      triggered.push({ id: r.id, name: r.name, action: r.action, weight: r.weight, version: r.version, matches: matches.length });
      if (r.action === 'redact') redacted = redacted.replace(compile(r), '[REDACTED]');
    }
  }
  const action = triggered.reduce((a, t) => ((order[t.action] || 0) > (order[a] || 0) ? t.action : a), 'allow');
  return {
    triggered,
    score: Math.min(100, triggered.reduce((a, t) => a + t.weight, 0)),
    action,
    redactedText: redacted,
  };
}

module.exports = { compile, validatePattern, rulesFor, evaluate };
