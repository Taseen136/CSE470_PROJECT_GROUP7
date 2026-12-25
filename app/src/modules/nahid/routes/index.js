// Pages of Nahid's module. Managers and admins only, except the sandbox.
const h = require('../../../core/middleware/asyncHandler');
const { newRouter, requireOrg, allow } = require('../../../core/middleware/auth');
const firewall = require('../controllers/firewallController');
const policy = require('../controllers/policyController');
const approval = require('../controllers/approvalController');
const incident = require('../controllers/incidentController');
const sandbox = require('../controllers/sandboxController');

const router = newRouter('deptId');
const manager = [requireOrg, allow('manager')];

// F6 firewall
router.get('/firewall', manager, h(firewall.index));
router.post('/firewall/test', manager, h(firewall.test));
router.post('/firewall/:deptId', manager, h(firewall.thresholds));

// F8 rules
router.get('/policies', manager, h(policy.index));
router.post('/policies', manager, h(policy.create));
router.put('/policies/:id', manager, h(policy.update));
router.post('/policies/:id/status', manager, h(policy.setStatus));
router.delete('/policies/:id', manager, h(policy.destroy));

// F9 approvals
router.get('/approvals', manager, h(approval.index));
router.get('/approvals/:id', manager, h(approval.show));
router.post('/approvals/:id/approve', manager, h(approval.approve));
router.post('/approvals/:id/reject', manager, h(approval.reject));

// F10 incidents
router.get('/incidents', manager, h(incident.index));
router.get('/incidents/:id', manager, h(incident.show));
router.post('/incidents/:id/transition', manager, h(incident.transition));
router.post('/incidents/:id/notes', manager, h(incident.note));
router.post('/incidents/:id/assign', manager, h(incident.assign));

// F11 sandbox: everybody can try prompts for their own department
router.get('/sandbox', requireOrg, h(sandbox.index));
router.post('/sandbox', requireOrg, h(sandbox.run));

module.exports = router;
