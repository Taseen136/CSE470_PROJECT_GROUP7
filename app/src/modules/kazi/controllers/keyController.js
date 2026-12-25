// Features 3 and 7: short-lived keys, limits and the circuit breaker
const keys = require('../services/keyService');
const { departmentsFor } = require('../../../core/middleware/auth');
const { check } = require('../../../core/services/validate');

// The key travels in a header only, so it does not end up in address logs.
const bearer = (req) => (req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim() || req.get('x-api-key');
const idsOf = async (req) => (await departmentsFor(req)).map((d) => d.id);

module.exports = {
  bearer,
  async index(req, res) {
    const depts = await departmentsFor(req);
    const issued = req.session.issuedKey;
    delete req.session.issuedKey; // the raw key is shown once
    res.render('keys/index', { title: 'Short-lived Keys & Traffic Control', list: await keys.overview(depts.map((d) => d.id)), depts, issued });
  },
  async issue(req, res) {
    const v = check(req.body);
    const data = {
      departmentId: v.id('departmentId', { label: 'Department' }), label: v.text('label', { label: 'Label', max: 100, optional: true }),
      ttlSeconds: v.int('ttlSeconds', { label: 'Lifetime', min: keys.MIN_TTL, max: keys.MAX_TTL, fallback: 30 }),
    };
    if (req.user.role === 'employee') {
      data.allowDetokenize = false; // employees use the standard limits and never get original PII back
    } else {
      data.rpmLimit = v.int('rpmLimit', { label: 'Requests per minute', min: 1, max: 100000, fallback: 30 });
      data.tpmLimit = v.int('tpmLimit', { label: 'Tokens per minute', min: 1, max: 1e8, fallback: 20000 });
      data.allowDetokenize = v.bool('allowDetokenize');
    }
    v.done();
    const { raw, key } = await keys.issueFor(req.actor, req.org.id, await departmentsFor(req), data);
    req.session.issuedKey = { raw, ttl: key.ttlSeconds, session: key.sessionId };
    res.redirect('/keys');
  },
  async revoke(req, res) {
    const session = await keys.revoke(req.actor, req.org.id, await idsOf(req), Number(req.params.id));
    req.flash('success', `Session ${session} revoked.`);
    res.redirect('/keys');
  },
  async resetBreaker(req, res) {
    await keys.resetBreaker(req.actor, req.org.id, await idsOf(req), Number(req.params.id));
    req.flash('success', 'Circuit breaker reset.');
    res.redirect('/keys');
  },
  // JSON API
  async apiRefresh(req, res) {
    const r = await keys.refresh(bearer(req));
    if (r.error) return res.status(r.status).json({ error: r.error });
    return res.json({ key: r.raw, expires_at: r.key.expiresAt, ttl_seconds: r.key.ttlSeconds, session_id: r.key.sessionId });
  },
};
