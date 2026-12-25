// Pages of Abraar's module
const h = require('../../../core/middleware/asyncHandler');
const { newRouter, requireOrg, allow, platformOnly } = require('../../../core/middleware/auth');
const alert = require('../controllers/alertController');
const plan = require('../controllers/planController');
const quota = require('../controllers/quotaController');
const wallet = require('../controllers/walletController');
const dashboard = require('../controllers/dashboardController');

const router = newRouter('deptId');
const manager = [requireOrg, allow('manager')];
const admin = [requireOrg, allow('admin')];

// F20 dashboard
router.get('/dashboard', manager, h(dashboard.index));
router.get('/dashboard.json', manager, h(dashboard.json));

// F12 alerts
router.get('/alerts', admin, h(alert.index));
router.post('/alerts', admin, h(alert.create));
router.put('/alerts/:id', admin, h(alert.update));
router.delete('/alerts/:id', admin, h(alert.destroy));
router.post('/alerts/:id/test', admin, h(alert.test));

// F13 plans belong to the whole service, so only the platform admin changes them
router.get('/plans', platformOnly, h(plan.index));
router.post('/plans', platformOnly, h(plan.create));
router.put('/plans/:id', platformOnly, h(plan.update));
router.post('/plans/:id/toggle', platformOnly, h(plan.toggle));
router.delete('/plans/:id', platformOnly, h(plan.destroy));

// F14 budgets: managers can look, admins can change
router.get('/quotas', manager, h(quota.index));
router.post('/quotas/:deptId', admin, h(quota.setBudget));

// F15 wallet
router.get('/wallet', admin, h(wallet.index));
router.post('/wallet/topup', admin, h(wallet.topUp));
router.post('/wallet/invoices', admin, h(wallet.generate));
router.get('/wallet/invoices/:id.pdf', admin, h(wallet.pdf));

module.exports = router;
