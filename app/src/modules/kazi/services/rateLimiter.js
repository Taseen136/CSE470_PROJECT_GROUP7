// Feature 7: sliding-window rate limiter and circuit breaker.
// It counts requests and tokens of the last 60 seconds for each key session, and requests for each organization.
// The windows live in memory (one server process). An open breaker is stored on the key, so a restart does not close it.
const { ApiKey } = require('../../../core/models');
const env = require('../../../core/config/env');

const WINDOW_MS = 60_000;
const windows = new Map(); // "session" or "org:1" -> [{ t: time, tokens }]

function recent(name, now) {
  const list = windows.get(name) || [];
  while (list.length && now - list[0].t >= WINDOW_MS) list.shift();
  if (!list.length) windows.delete(name);
  return list;
}
function add(name, tokens, now) {
  const list = recent(name, now);
  const entry = { t: now, tokens };
  list.push(entry);
  windows.set(name, list);
  return entry;
}
function stats(name, now = Date.now()) {
  const list = recent(name, now);
  return { rpm: list.length, tpm: list.reduce((sum, e) => sum + e.tokens, 0) };
}

// Called before a prompt is forwarded. planRpm is the plan limit of the whole organization (Feature 13).
// Returns { ok: true, entry } or { ok: false, reason, tripped, retryAfter }.
async function check(apiKey, tokens, { organizationId, planRpm = Infinity } = {}, now = Date.now()) {
  const openUntil = apiKey.circuitOpenUntil?.getTime() || 0;
  if (openUntil > now) return { ok: false, reason: `Circuit breaker open until ${apiKey.circuitOpenUntil.toISOString()}`, retryAfter: Math.ceil((openUntil - now) / 1000) };

  const entry = add(apiKey.sessionId, tokens, now);
  const s = stats(apiKey.sessionId, now);
  const rpmLimit = Math.min(apiKey.rpmLimit, planRpm);
  if (s.rpm > rpmLimit * env.breakerTripFactor || s.tpm > apiKey.tpmLimit * env.breakerTripFactor) {
    // Lock every key of the session, also keys made by a refresh.
    await ApiKey.update({ circuitOpenUntil: new Date(now + env.breakerLockMs) }, { where: { sessionId: apiKey.sessionId } });
    return { ok: false, tripped: true, reason: `Unusual traffic (${s.rpm} requests and ${s.tpm} tokens per minute). Circuit breaker tripped.`, retryAfter: Math.ceil(env.breakerLockMs / 1000) };
  }
  if (s.rpm > rpmLimit) return { ok: false, reason: `Rate limit exceeded (${s.rpm}/${rpmLimit} requests per minute)`, retryAfter: 60 };
  if (s.tpm > apiKey.tpmLimit) return { ok: false, reason: `Token limit exceeded (${s.tpm}/${apiKey.tpmLimit} tokens per minute)`, retryAfter: 60 };

  // The plan limit counts all keys of the organization together, so more keys do not give more traffic.
  const orgWindow = `org:${organizationId}`;
  if (stats(orgWindow, now).rpm >= planRpm) return { ok: false, reason: `Your organization's plan allows ${planRpm} requests per minute`, retryAfter: 60 };
  add(orgWindow, tokens, now);
  return { ok: true, entry };
}

// Replaces the estimate with the real number of tokens.
const adjust = (entry, realTokens) => { if (entry) entry.tokens = realTokens; };
const forget = (name) => windows.delete(name);
const cleanup = (now = Date.now()) => { for (const name of [...windows.keys()]) recent(name, now); };
const clearAll = () => windows.clear();

module.exports = { check, adjust, stats, forget, cleanup, clearAll };
