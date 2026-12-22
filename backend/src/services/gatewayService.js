// The request pipeline that ties the gateway features together:
// key check (3) -> rate limit / breaker (7) -> budget (14) & wallet (15) -> firewall (6) + policies (8)
// -> block + incident (10) | hold for review (9) | forward: PII scrub (5) -> cache (16) -> router/failover (2,4)
// -> restore PII (5) -> ledger (14), wallet deduction (15), alerts (12)
const { PromptRequest, Organization, Plan } = require('../models');
const keys = require('./keyService');
const limiter = require('./rateLimiter');
const firewall = require('./firewallService');
const policy = require('./policyService');
const pii = require('./piiService');
const cache = require('./cacheService');
const router = require('./routerService');
const quota = require('./quotaService');
const billing = require('./billingService');
const incidents = require('./incidentService');
const alerts = require('./alertService');
const { encrypt, decrypt, randomToken } = require('./crypto');
const { estimateTokens } = require('./util');

const normalizeMessages = (body) => {
  if (Array.isArray(body.messages)) return body.messages.map((m) => ({ role: ['system', 'assistant', 'user'].includes(m.role) ? m.role : 'user', content: String(m.content ?? '') }));
  if (body.prompt) return [{ role: 'user', content: String(body.prompt) }];
  return [];
};

// Security decision only (no side effects). Shared by the live gateway and the sandbox.
async function assess(dept, messages, { includeDrafts = false, ruleIds } = {}) {
  const fw = firewall.evaluate(messages);
  const rules = await policy.rulesFor({ organizationId: dept.organizationId, departmentId: dept.id, includeDrafts, ruleIds });
  const userText = messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
  const pol = policy.evaluate(userText, rules);
  const score = Math.min(100, fw.score + pol.score);
  let decision = 'allow';
  if (pol.action === 'block' || score >= dept.blockThreshold) decision = 'block';
  else if (pol.action === 'review' || score >= dept.hitlThreshold) decision = 'review';
  return { score, decision, category: fw.category || (pol.triggered.length ? 'policy_violation' : null), firewall: fw, policy: pol, rules };
}

function applyRedactions(messages, rules) {
  const redactRules = rules.filter((r) => r.action === 'redact');
  if (!redactRules.length) return messages;
  return messages.map((m) => (m.role === 'user' ? { ...m, content: policy.evaluate(m.content, redactRules).redactedText } : m));
}

async function handle(rawKey, body) {
  const v = await keys.validate(rawKey);
  if (v.error) return { status: v.status, body: { error: v.error } };
  const apiKey = v.key;
  const dept = apiKey.Department;
  const org = await Organization.findByPk(dept.organizationId, { include: Plan });
  if (org.status !== 'active') return { status: 403, body: { error: 'Organization suspended' } };

  const messages = normalizeMessages(body);
  if (!messages.length) return { status: 400, body: { error: 'Provide "messages" (array) or "prompt" (string)' } };
  const est = estimateTokens(messages.map((m) => m.content).join(' '));
  const ref = `req_${randomToken(9)}`;
  await apiKey.update({ lastUsedAt: new Date() });

  // Feature 13: the plan's RPM ceiling caps every key in the org
  if (org.Plan) apiKey.rpmLimit = Math.min(apiKey.rpmLimit, org.Plan.rpmCeiling);
  const rl = await limiter.check(apiKey, est);
  if (!rl.ok) {
    await PromptRequest.create({ ref, status: 'rate_limited', departmentId: dept.id, apiKeyId: apiKey.id, threatCategory: rl.tripped ? 'traffic_anomaly' : null });
    if (rl.tripped) await alerts.dispatch(org.id, 'circuit.tripped', { department: dept.name, keyPrefix: apiKey.prefix, reason: rl.reason });
    return { status: 429, headers: { 'retry-after': String(rl.retryAfter || 60) }, body: { error: rl.reason, ref } };
  }

  const b = await quota.checkBudget(dept, est);
  if (!b.ok) {
    await PromptRequest.create({ ref, status: 'over_budget', departmentId: dept.id, apiKeyId: apiKey.id });
    return { status: 402, body: { error: b.reason, ref } };
  }
  if (!(await billing.hasFunds(org.id))) return { status: 402, body: { error: 'Organization wallet balance is empty. Top up to continue.', ref } };

  const a = await assess(dept, messages);
  const base = {
    ref, departmentId: dept.id, apiKeyId: apiKey.id, threatScore: a.score, threatCategory: a.category, model: body.model || null,
    triggeredRules: [...a.firewall.signals.map((s) => ({ id: s.id, name: s.id, action: 'heuristic', weight: s.weight })), ...a.policy.triggered],
  };

  if (a.decision === 'block') {
    const pr = await PromptRequest.create({ ...base, status: 'blocked', sanitizedPrompt: (await pii.detect(messages.map((m) => m.content).join('\n'))).text.slice(0, 4000) });
    const inc = await incidents.fromBlockedRequest(pr, dept, { reason: a.policy.triggered[0]?.name || a.category || 'threat score' });
    return { status: 403, body: { error: 'Request blocked by PromptShield security policy', ref, threatScore: a.score, incidentId: inc.id } };
  }

  if (a.decision === 'review') {
    const pr = await PromptRequest.create({ ...base, status: 'pending_review', encryptedPayload: encrypt(JSON.stringify({ messages, model: body.model, allowDetokenize: apiKey.allowDetokenize })),
      sanitizedPrompt: pii.detect(messages.map((m) => `${m.role}: ${m.content}`).join('\n')).text.slice(0, 4000) });
    await alerts.dispatch(org.id, 'hitl.pending', { ref, department: dept.name, threatScore: a.score });
    return { status: 202, body: { status: 'pending_review', ref, message: 'Held for manager approval. Poll GET /api/v1/requests/' + ref } };
  }

  const pr = await PromptRequest.create({ ...base, status: 'completed' });
  return forward(pr, dept, org, messages, { model: body.model, allowDetokenize: apiKey.allowDetokenize, rules: a.rules, sessionId: apiKey.sessionId });
}

// Sends an allowed (or manager-approved) request upstream and records usage.
async function forward(pr, dept, org, messages, { model, allowDetokenize = true, rules = [], sessionId } = {}) {
  const t0 = Date.now();
  let msgs = applyRedactions(messages, rules);
  let redactions = 0;
  msgs = await Promise.all(msgs.map(async (m) => {
    if (m.role !== 'user') return m;
    const s = await pii.sanitize(m.content, pr.ref);
    redactions += s.count;
    return { ...m, content: s.text };
  }));
  const sanitizedPrompt = msgs.map((m) => `${m.role}: ${m.content}`).join('\n').slice(0, 4000);

  try {
    let text, promptTokens, completionTokens, providerName, providerModel, cost = 0, cacheHit = false, failoverCount = 0;
    const hit = await cache.lookup(msgs, model, org.id);
    if (hit) {
      cacheHit = true;
      text = hit.responseText; providerName = 'cache'; providerModel = hit.model;
      promptTokens = 0; completionTokens = 0;
      const chain = await router.chainFor(dept.id);
      const saved = estimateTokens(sanitizedPrompt) + estimateTokens(text);
      await cache.recordHit(hit, saved, billing.costOf(saved, chain[0]?.costPer1kTokens || 0));
    } else {
      const r = await router.complete(dept.id, msgs, { preferredModel: model });
      text = r.text; promptTokens = r.promptTokens; completionTokens = r.completionTokens;
      providerName = r.provider.name; providerModel = r.provider.model; failoverCount = r.attempts.length;
      cost = billing.costOf(promptTokens + completionTokens, r.provider.costPer1kTokens);
      await cache.store(msgs, model, text, org.id);
    }
    const tokens = promptTokens + completionTokens;
    if (sessionId) limiter.adjust(sessionId, tokens - estimateTokens(messages.map((m) => m.content).join(' ')));
    await pr.update({ status: pr.status === 'pending_review' ? 'approved' : pr.status, sanitizedPrompt, responseText: text.slice(0, 8000), providerName, model: providerModel,
      promptTokens, completionTokens, cost, cacheHit, failoverCount, piiRedactions: redactions, latencyMs: Date.now() - t0 });
    if (tokens) await quota.recordUsage(dept, { tokens, cost, model: providerModel, promptRequestId: pr.id });
    if (cost) await billing.deduct(org.id, cost, pr.ref);
    const output = allowDetokenize ? await pii.detokenize(text) : text;
    return { status: 200, body: { ref: pr.ref, provider: providerName, model: providerModel, cached: cacheHit, failovers: failoverCount,
      usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, cost_usd: Number(cost.toFixed(6)) }, pii_redactions: redactions, threat_score: pr.threatScore, output } };
  } catch (e) {
    await pr.update({ status: 'failed', sanitizedPrompt, responseText: e.message, latencyMs: Date.now() - t0 });
    return { status: e.status || 502, body: { error: e.message, ref: pr.ref } };
  }
}

// Feature 9: manager approves a held request -> release to the LLM
async function release(pr, dept) {
  const org = await Organization.findByPk(dept.organizationId);
  const payload = JSON.parse(decrypt(pr.encryptedPayload));
  const rules = await policy.rulesFor({ organizationId: dept.organizationId, departmentId: dept.id });
  const res = await forward(pr, dept, org, payload.messages, { model: payload.model, allowDetokenize: payload.allowDetokenize, rules });
  await pr.update({ encryptedPayload: null });
  return res;
}

module.exports = { handle, forward, release, assess, normalizeMessages };
