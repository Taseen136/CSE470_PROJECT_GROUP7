// Pages of Kazi's module
const h = require('../../../core/middleware/asyncHandler');
const { newRouter, requireOrg, allow } = require('../../../core/middleware/auth');
const keys = require('../controllers/keyController');
const gateway = require('../controllers/gatewayController');

const router = newRouter();
const manager = [requireOrg, allow('manager')];

// F3 and F7: keys and limits. Employees only see and use their own department.
router.get('/keys', requireOrg, h(keys.index));
router.post('/keys', requireOrg, h(keys.issue));
router.post('/keys/:id/revoke', manager, h(keys.revoke));
router.post('/keys/:id/reset-breaker', manager, h(keys.resetBreaker));

// F4 and F5: gateway
router.get('/gateway', requireOrg, h(gateway.index));
router.post('/gateway/playground', requireOrg, h(gateway.playground));
router.get('/gateway/:ref', requireOrg, h(gateway.show));

// F16: cache
router.get('/cache', manager, h(gateway.cache));
router.post('/cache/purge', manager, h(gateway.purgeCache));
router.post('/cache/:id/purge', manager, h(gateway.purgeCache));

module.exports = router;
