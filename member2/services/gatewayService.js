// Feature 4: the gateway pipeline. Every prompt goes through these steps, and each step belongs to a feature:
//   key (F3) -> rate limit (F7, F13) -> budget (F14) and wallet (F15) -> threat score (F6 + F8)
//   -> block (F10) | hold for a manager (F9) | forward: redact (F8), mask PII (F5), cache (F16), providers (F2, F4)
//   -> restore PII (F5) -> ledger (F14) and wallet (F15)
const { PromptRequest, Organization, Plan, Department } = require('../../../core/models');
const { encrypt, randomToken } = require('../../../core/services/crypto');
const { estimateTokens } = require('../../../core/services/util');
const { findOr404, badRequest } = require('../../../core/services/errors');
const { chainFor } = require('../../member1/services/providerService');
const threat = require('../../member3/services/threatService');
const policy = require('../../member3/services/policyService');
const incidents = require('../../member3/services/incidentService');
const quota = require('../../member4/services/quotaService');
const billing = require('../../member4/services/billingService');
const alerts = require('../../member4/services/alertService');
const keys = require('./keyService');
const limiter = require('./rateLimiter');
const pii = require('./piiService');
const cache = require('./cacheService');
const failover = require('./failoverService');

const ROLES = ['system', 'assistant', 'user'];
const MAX_MESSAGES = 100, MAX_CHARS = 200_000, LOG_CHARS = 4000;
const STATUSES = ['completed', 'approved', 'blocked', 'pending_review', 'rejected', 'failed', 'rate_limited', 'over_budget'];
const asLog = (messages) => messages.map((m) => `${m.role}: ${m.content}`).join('\n').slice(0, LOG_CHARS);

// Checks the request body. Throws a 400 error that says what is wrong.
function readMessages(body) {
  const b = body && typeof body === 'object' ? body : {};
  if (b.model !== undefined && b.model !== null && (typeof b.model !== 'string' || b.model.length > 100)) throw badRequest('"model" must be text (100 characters at most).');
  const list = b.messages ?? (b.prompt === undefined ? undefined : [{ role: 'user', content: b.prompt }]);
  if (!Array.isArray(list) || !list.length) throw badRequest('Send "messages" (a list) or "prompt" (text).');
  if (list.length > MAX_MESSAGES) throw badRequest(`At most ${MAX_MESSAGES} messages are allowed.`);
  const messages = list.map((m, i) => {
    if (!ROLES.includes(m?.role)) throw badRequest(`messages[${i}].role must be one of: ${ROLES.join(', ')}.`);
    if (typeof m.content !== 'string' || !m.content.trim()) throw badRequest(`messages[${i}].content must be text and cannot be empty.`);
    return { role: m.role, content: m.content };
  });
  if (!messages.some((m) => m.role === 'user')) throw badRequest('At least one message needs the role "user".');
  if (messages.reduce((n, m) => n + m.content.length, 0) > MAX_CHARS) throw badRequest(`The prompt is too long (${MAX_CHARS} characters at most).`);
  return messages;
}

// May this department spend now? Used for new prompts and again when a held prompt is released (F9).
async function checkFunds(org, dept) {
  if (org.status !== 'active') return { ok: false, status: 403, reason: 'Organization suspended' };
  const budget = await quota.checkBudget(dept);
  if (!budget.ok) return { ok: false, status: 402, reason: budget.reason, overBudget: true };
  if (!(await billing.hasFunds(org.id))) return { ok: false, status: 402, reason: 'Organization wallet is empty. Top up to continue.', overBudget: true };
  return { ok: true };
}

async function handle(rawKey, body) {
  const v = await keys.validate(rawKey);
  if (v.error) return { status: v.status, body: { error: v.error } };
  const apiKey = v.key;
  const dept = apiKey.Department;
  const messages = readMessages(body);
  const org = await Organization.findByPk(dept.organizationId, { include: Plan });
  const ref = `req_${randomToken(9)}`;
  const base = { ref, departmentId: dept.id, apiKeyId: apiKey.id };
  await apiKey.update({ lastUsedAt: new Date() });

  const tokens = estimateTokens(messages.map((m) => m.content).join(' '));
  const limit = await limiter.check(apiKey, tokens, { organizationId: org.id, planRpm: org.Plan?.rpmCeiling });
  if (!limit.ok) {
    await PromptRequest.create({ ...base, status: 'rate_limited', threatCategory: limit.tripped ? 'traffic_anomaly' : null });
    if (limit.tripped) await alerts.dispatch(org.id, 'circuit.tripped', { department: dept.name, keyPrefix: apiKey.prefix, reason: limit.reason });
    return { status: 429, headers: { 'retry-after': String(limit.retryAfter) }, body: { error: limit.reason, ref } };
  }

  const funds = await checkFunds(org, dept);
  if (!funds.ok) {
    if (funds.overBudget) await PromptRequest.create({ ...base, status: 'over_budget' });
    return { status: funds.status, body: { error: funds.reason, ref } };
  }

  const a = await threat.assess(dept, messages);
  Object.assign(base, { threatScore: a.score, threatCategory: a.category, triggeredRules: threat.explain(a), model: body.model || null });

  if (a.decision !== 'allow') {
    // The log keeps a masked copy only. Masked values are counted, so reports (F19) are complete.
    const masked = pii.maskMessages(policy.redact(messages, a.rules));
    Object.assign(base, { sanitizedPrompt: asLog(masked.messages), piiRedactions: masked.count });
  }
  if (a.decision === 'block') {
    const pr = await PromptRequest.create({ ...base, status: 'blocked' });
    const incident = await incidents.fromBlockedRequest(pr, dept);
    return { status: 403, body: { error: 'Request blocked by PromptShield security policy', ref, threatScore: a.score, incidentId: incident.id } };
  }
  if (a.decision === 'review') {
    // Managers see the full prompt, so it is stored encrypted until they decide.
    const payload = { messages, model: body.model, allowDetokenize: apiKey.allowDetokenize };
    await PromptRequest.create({ ...base, status: 'pending_review', encryptedPayload: encrypt(JSON.stringify(payload)) });
    await alerts.dispatch(org.id, 'hitl.pending', { ref, department: dept.name, threatScore: a.score });
    return { status: 202, body: { status: 'pending_review', ref, message: `Held for manager approval. Poll GET /api/v1/requests/${ref}` } };
  }

  const r = await forward({ ref, dept, org, messages, model: body.model, allowDetokenize: apiKey.allowDetokenize, rules: a.rules });
  await PromptRequest.create({ ...base, ...r.log, status: r.ok ? 'completed' : 'failed' }).then((pr) => settle(r, pr, dept, org));
  if (r.ok) limiter.adjust(limit.entry, r.log.promptTokens + r.log.completionTokens);
  return { status: r.status, body: r.ok ? { ...r.body, threat_score: a.score } : r.body };
}

// Sends an allowed prompt to a provider (or answers from the cache). It writes no request log and no costs:
// the caller does that, because a new prompt and a released prompt (F9) are logged in different ways.
async function forward({ ref, dept, org, messages, model, allowDetokenize, rules }) {
  const started = Date.now();
  const safe = await pii.sanitize(policy.redact(messages, rules), ref);
  const log = { sanitizedPrompt: asLog(safe.messages), piiRedactions: safe.count };
  try {
    const hit = await cache.lookup(safe.messages, model, org.id);
    let text;
    if (hit) {
      text = hit.responseText;
      const saved = estimateTokens(log.sanitizedPrompt) + estimateTokens(text);
      await cache.recordHit(hit, saved, billing.costOf(saved, (await chainFor(dept))[0]?.costPer1kTokens || 0));
      Object.assign(log, { providerName: 'cache', model: hit.model || model || null, promptTokens: 0, completionTokens: 0, cost: 0, cacheHit: true, failoverCount: 0 });
    } else {
      const r = await failover.complete(dept, safe.messages, { preferredModel: model });
      text = r.text;
      Object.assign(log, {
        providerName: r.provider.name, model: r.provider.model, promptTokens: r.promptTokens, completionTokens: r.completionTokens,
        cost: billing.costOf(r.promptTokens + r.completionTokens, r.provider.costPer1kTokens), cacheHit: false, failoverCount: r.attempts.length,
      });
      // Tokens are random for each request, so a prompt with PII could never be found again.
      if (!safe.count) await cache.store(safe.messages, model, text, org.id);
    }
    Object.assign(log, { responseText: text, latencyMs: Date.now() - started });
    const body = {
      ref, provider: log.providerName, model: log.model, cached: log.cacheHit, failovers: log.failoverCount,
      usage: { prompt_tokens: log.promptTokens, completion_tokens: log.completionTokens, cost_usd: Number(log.cost.toFixed(6)) },
      pii_redactions: safe.count, output: allowDetokenize ? await pii.detokenize(text, ref) : text,
    };
    return { ok: true, status: 200, log, body };
  } catch (e) {
    if (!e.status) console.error('[gateway]', e);
    const reason = e.attempts ? `${e.message}: ${e.attempts.map((x) => `${x.provider}: ${x.error}`).join('; ')}` : e.status ? e.message : 'Internal gateway error';
    return { ok: false, status: e.status || 502, reason, log: { ...log, responseText: reason, latencyMs: Date.now() - started }, body: { error: e.status ? e.message : 'Internal gateway error', ref } };
  }
}

// Books the tokens and the cost of an answered prompt.
async function settle(r, pr, dept, org) {
  if (!r.ok) return;
  const tokens = r.log.promptTokens + r.log.completionTokens;
  if (tokens) await quota.recordUsage(dept, { tokens, cost: r.log.cost, model: r.log.model, promptRequestId: pr.id });
  if (r.log.cost) await billing.deduct(org.id, r.log.cost, pr.ref);
}

// ---- used by the API and the Gateway page ----
async function statusOf(apiKey, ref) {
  const pr = await findOr404(PromptRequest, { ref, departmentId: apiKey.departmentId });
  const body = { ref, status: pr.status === 'releasing' ? 'pending_review' : pr.status, threat_score: pr.threatScore };
  if (['approved', 'completed'].includes(pr.status)) body.output = apiKey.allowDetokenize ? await pii.detokenize(pr.responseText, ref) : pr.responseText;
  if (pr.status === 'rejected') body.feedback = pr.reviewFeedback;
  return body;
}

async function log(departmentIds, status) {
  const list = await PromptRequest.findAll({ where: { departmentId: departmentIds, ...(status ? { status } : {}) }, include: Department, order: [['id', 'DESC']], limit: 100 });
  return { list, vaultCount: await pii.countLive(list.map((r) => r.ref)) };
}
const findByRef = (departmentIds, ref) => findOr404(PromptRequest, { ref: String(ref), departmentId: departmentIds }, { include: Department });

module.exports = { handle, forward, settle, checkFunds, readMessages, statusOf, log, findByRef, STATUSES };
