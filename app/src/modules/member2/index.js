// Member 2: F3 short-lived keys, F4 gateway and failover, F5 PII vault, F7 rate limiter, F16 cache
const { HOUR, MINUTE } = require('../../core/services/jobs');
const keys = require('./services/keyService');
const pii = require('./services/piiService');
const cache = require('./services/cacheService');
const limiter = require('./services/rateLimiter');

const group = 'Gateway';

module.exports = {
  router: require('./routes'),
  api: require('./routes/api'),
  nav: [
    { group, href: '/keys', label: 'Short-lived keys & limits', role: 'employee' },
    { group, href: '/gateway', label: 'Proxy, failover & PII', role: 'employee' },
    { group, href: '/cache', label: 'Response cache', role: 'manager' },
  ],
  jobs: [
    { name: 'clean keys and cache', everyMs: HOUR, run: async () => { await keys.purgeExpired(); await cache.purgeExpired(); limiter.cleanup(); } },
    { name: 'clean PII vault', everyMs: 5 * MINUTE, run: () => pii.purgeExpired() },
  ],
};
