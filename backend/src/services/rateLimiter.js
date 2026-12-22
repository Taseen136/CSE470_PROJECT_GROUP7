// Feature 7: sliding-window rate limiter + circuit breaker (per API key session).
// Windows are kept in memory; the breaker state is persisted on the ApiKey row so it survives refreshes/restarts.
const WINDOW_MS = 60_000;
const windows = new Map(); // sessionId -> [{ t, tokens }]
const TRIP_FACTOR = Number(process.env.BREAKER_TRIP_FACTOR || 1.5); // spike = 150% of limit
const LOCK_MS = Number(process.env.BREAKER_LOCK_MS || 120_000);

function prune(list, now) {
  while (list.length && now - list[0].t > WINDOW_MS) list.shift();
  return list;
}

function stats(sessionId, now = Date.now()) {
  const list = prune(windows.get(sessionId) || [], now);
  return { rpm: list.length, tpm: list.reduce((a, e) => a + e.tokens, 0) };
}

// Check before forwarding. Returns { ok } or { ok:false, reason, tripped }
async function check(apiKey, estTokens, now = Date.now()) {
  if (apiKey.circuitOpenUntil && apiKey.circuitOpenUntil.getTime() > now) {
    return { ok: false, reason: `Circuit breaker open until ${apiKey.circuitOpenUntil.toISOString()}`, retryAfter: Math.ceil((apiKey.circuitOpenUntil - now) / 1000) };
  }
  const list = prune(windows.get(apiKey.sessionId) || [], now);
  windows.set(apiKey.sessionId, list);
  list.push({ t: now, tokens: estTokens });
  const s = stats(apiKey.sessionId, now);
  if (s.rpm > apiKey.rpmLimit * TRIP_FACTOR || s.tpm > apiKey.tpmLimit * TRIP_FACTOR) {
    const until = new Date(now + LOCK_MS);
    await apiKey.update({ circuitOpenUntil: until });
    return { ok: false, tripped: true, reason: `Anomalous spike (${s.rpm} rpm / ${s.tpm} tpm). Circuit breaker tripped.`, stats: s, retryAfter: LOCK_MS / 1000 };
  }
  if (s.rpm > apiKey.rpmLimit) return { ok: false, reason: `Rate limit exceeded (${s.rpm}/${apiKey.rpmLimit} rpm)`, stats: s, retryAfter: 60 };
  if (s.tpm > apiKey.tpmLimit) return { ok: false, reason: `Token velocity exceeded (${s.tpm}/${apiKey.tpmLimit} tpm)`, stats: s, retryAfter: 60 };
  return { ok: true, stats: s };
}

// Correct the token count after the real usage is known
function adjust(sessionId, delta) {
  const list = windows.get(sessionId);
  if (list && list.length) list[list.length - 1].tokens += delta;
}

async function reset(apiKey) {
  windows.delete(apiKey.sessionId);
  await apiKey.update({ circuitOpenUntil: null });
}

module.exports = { check, adjust, stats, reset, _windows: windows };
