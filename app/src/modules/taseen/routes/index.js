// Pages of Taseen's module. allow('manager') means managers and admins.
const h = require('../../../core/middleware/asyncHandler');
const { newRouter, requireOrg, allow, platformOnly } = require('../../../core/middleware/auth');
const org = require('../controllers/orgController');
const provider = require('../controllers/providerController');
const template = require('../controllers/templateController');
const audit = require('../controllers/auditController');
const report = require('../controllers/reportController');

const router = newRouter('deptId', 'empId');
const manager = [requireOrg, allow('manager')];
const admin = [requireOrg, allow('admin')];

// F1 organizations, departments, employees
router.get('/orgs', allow('manager'), h(org.index));
router.post('/orgs', platformOnly, h(org.create));
router.get('/orgs/:id', manager, h(org.show));
router.put('/orgs/:id', admin, h(org.update));
router.delete('/orgs/:id', platformOnly, h(org.destroy));
router.post('/orgs/:id/departments', admin, h(org.createDept));
router.put('/departments/:deptId', admin, h(org.updateDept));
router.delete('/departments/:deptId', admin, h(org.destroyDept));
router.post('/departments/:deptId/employees', admin, h(org.addEmployee));
router.put('/employees/:empId', admin, h(org.updateEmployee));
router.delete('/employees/:empId', admin, h(org.removeEmployee));

// F2 provider vault and fallback order
router.get('/providers', admin, h(provider.index));
router.post('/providers', admin, h(provider.create));
router.put('/providers/:id', admin, h(provider.update));
router.delete('/providers/:id', admin, h(provider.destroy));
router.post('/providers/chain/:deptId', admin, h(provider.setChain));

// F17 templates: everybody can read and fill them, managers can change them
router.get('/templates', requireOrg, h(template.index));
router.get('/templates/:id', requireOrg, h(template.show));
router.post('/templates', manager, h(template.create));
router.put('/templates/:id', manager, h(template.update));
router.post('/templates/:id/lock', manager, h(template.toggleLock));
router.post('/templates/:id/restore', manager, h(template.restore));
router.delete('/templates/:id', manager, h(template.destroy));

// F18 audit trail
router.get('/audit', manager, h(audit.index));

// F19 reports
router.get('/reports', manager, h(report.index));
router.get('/reports/export.csv', manager, h(report.csv));
router.get('/reports/export.pdf', manager, h(report.pdf));

module.exports = router;
