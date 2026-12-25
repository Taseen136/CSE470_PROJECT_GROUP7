// Feature 8: custom rules (regular expressions or code-word lists) with versions.
const vm = require('vm');
const { Op } = require('sequelize');
const { PolicyRule, Department, inTransaction } = require('../../../core/models');
const { randomToken } = require('../../../core/services/crypto');
const { badRequest, findOr404 } = require('../../../core/services/errors');
const audit = require('../../taseen/services/auditService');

const KINDS = ['regex', 'codeword'];
const ACTIONS = ['flag', 'redact', 'review', 'block']; // from weak to strong
const MAX_REGEX_MS = 50;

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Every code word needs a letter or a number. A list like "," would otherwise match any text.
const wordsOf = (pattern) => pattern.split(/[,\n]/).map((w) => w.trim()).filter((w) => /[\p{L}\p{N}]/u.test(w));

function compile(rule) {
  if (rule.kind === 'codeword') {
    const words = wordsOf(rule.pattern);
    if (!words.length) throw new Error('write at least one word');
    return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${words.map(escapeRegex).join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
  }
  return new RegExp(rule.pattern, `${rule.flags || ''}g`);
}

// Some regular expressions can run almost forever on a long text and freeze the server.
// So rules run in a small sandbox that stops them after 50 ms.
const sandbox = vm.createContext(Object.create(null));
const matcher = new vm.Script('(text.match(new RegExp(source, flags)) || []).length');
const replacer = new vm.Script('text.replace(new RegExp(source, flags), "[REDACTED]")');
function runSafely(script, re, text) {
  Object.assign(sandbox, { text, source: re.source, flags: re.flags });
  return script.runInContext(sandbox, { timeout: MAX_REGEX_MS });
}

// Returns a message when the pattern is not usable, otherwise null.
function patternProblem({ kind, pattern, flags }) {
  if (kind === 'regex' && !/^[imsu]*$/.test(flags || '')) return 'only the flags i, m, s and u are allowed';
  let re;
  try { re = compile({ kind, pattern, flags }); } catch (e) { return e.message; }
  if (kind === 'codeword') return null;
  if (new RegExp(re.source, re.flags).test('')) return 'it matches empty text, so it would match every prompt';
  try {
    for (const c of ['a', '0', ' ', 'a1 ']) runSafely(matcher, re, `${c.repeat(3000)}!`);
  } catch { return 'it is too slow on long text. Avoid nested repeats like (a+)+'; }
  return null;
}

// Rules for one department: its own rules plus the rules for the whole organization.
function rulesFor({ organizationId, departmentId, includeDrafts = false, ruleIds }) {
  if (ruleIds?.length) return PolicyRule.findAll({ where: { id: ruleIds, organizationId } });
  return PolicyRule.findAll({
    where: { organizationId, status: includeDrafts ? ['active', 'draft'] : 'active', departmentId: { [Op.or]: [{ [Op.is]: null }, departmentId] } },
    order: [['id', 'ASC']],
  });
}

// Checks a text against rules. Returns the rules that matched, their total weight and the strongest action.
function evaluate(text, rules) {
  const triggered = [];
  for (const r of rules) {
    let matches;
    let { action } = r;
    try {
      matches = runSafely(matcher, compile(r), text);
    } catch {
      matches = 1; // the rule could not finish: a person must look at this prompt
      if (action !== 'block') action = 'review';
    }
    if (matches) triggered.push({ id: r.id, name: r.name, action, weight: r.weight, version: r.version, matches });
  }
  const action = triggered.reduce((best, t) => (ACTIONS.indexOf(t.action) > ACTIONS.indexOf(best) ? t.action : best), 'allow');
  return { triggered, action, score: Math.min(100, triggered.reduce((sum, t) => sum + t.weight, 0)) };
}

// Applies the "redact" rules to every message.
function redact(messages, rules) {
  const active = rules.filter((r) => r.action === 'redact');
  return messages.map((m) => ({
    ...m,
    content: active.reduce((text, r) => {
      try { return runSafely(replacer, compile(r), text); } catch { return '[REDACTED]'; }
    }, m.content),
  }));
}

// ---- used by the Policies page ----
async function overview(organizationId) {
  const all = await PolicyRule.findAll({ where: { organizationId }, include: Department, order: [['ruleKey', 'ASC'], ['version', 'DESC']] });
  const rules = [];
  for (const r of all) {
    const last = rules[rules.length - 1];
    if (last?.latest.ruleKey === r.ruleKey) last.older.push(r); else rules.push({ latest: r, older: [] });
  }
  return { rules, all };
}

async function checkRule(organizationId, data) {
  const problem = patternProblem(data);
  if (problem) throw badRequest(`The pattern cannot be used: ${problem}.`);
  if (data.departmentId) await findOr404(Department, { id: data.departmentId, organizationId });
}

async function create(actor, organizationId, data, { activate }) {
  await checkRule(organizationId, data);
  const r = await PolicyRule.create({ ...data, ruleKey: `rule_${randomToken(6)}`, status: activate ? 'active' : 'draft', organizationId });
  await audit.record({ actor, action: 'policy.create', entityType: 'PolicyRule', entityId: r.id, after: r, organizationId });
  return r;
}

// A draft is changed in place. Any other rule stays as it is, and the change becomes a new draft version.
async function edit(actor, organizationId, id, data) {
  const current = await findOr404(PolicyRule, { id, organizationId });
  await checkRule(organizationId, data);
  const before = audit.snapshot(current);
  const isDraft = current.status === 'draft';
  const r = isDraft
    ? await current.update(data)
    : await PolicyRule.create({ ...data, ruleKey: current.ruleKey, organizationId, status: 'draft', version: 1 + await PolicyRule.max('version', { where: { ruleKey: current.ruleKey, organizationId } }) });
  await audit.record({ actor, action: isDraft ? 'policy.edit_draft' : 'policy.new_version', entityType: 'PolicyRule', entityId: r.id, before, after: r, organizationId });
  return r;
}

// Only one version of a rule is active at a time.
async function setStatus(actor, organizationId, id, status) {
  const r = await findOr404(PolicyRule, { id, organizationId });
  const before = audit.snapshot(r);
  await inTransaction(async (t) => {
    if (status === 'active') await PolicyRule.update({ status: 'superseded' }, { where: { ruleKey: r.ruleKey, organizationId, status: 'active' }, transaction: t });
    await r.update({ status }, { transaction: t });
  });
  await audit.record({ actor, action: `policy.${status === 'active' ? 'activate' : 'deactivate'}`, entityType: 'PolicyRule', entityId: id, before, after: r, organizationId });
  return r;
}

async function remove(actor, organizationId, id) {
  const r = await findOr404(PolicyRule, { id, organizationId });
  const before = audit.snapshot(r);
  const deletedVersions = await PolicyRule.destroy({ where: { ruleKey: r.ruleKey, organizationId } });
  await audit.record({ actor, action: 'policy.delete', entityType: 'PolicyRule', entityId: id, before, after: { deletedVersions }, organizationId });
}

module.exports = { KINDS, ACTIONS, patternProblem, rulesFor, evaluate, redact, overview, create, edit, setStatus, remove };
