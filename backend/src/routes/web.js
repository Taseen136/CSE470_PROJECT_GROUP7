const router = require('express').Router();
const h = require('../middleware/asyncHandler');
const requireOrg = require('../middleware/requireOrg');
const c = (name) => require(`../controllers/${name}Controller`);
const org = c('org'), prov = c('provider'), tpl = c('template'), aud = c('audit'), rep = c('report');
const key = c('key'), gw = c('gateway');
const fw = c('firewall'), pol = c('policy'), apr = c('approval'), inc = c('incident'), sbx = c('sandbox');
const alr = c('alert'), plan = c('plan'), quo = c('quota'), wal = c('wallet'), dash = c('dashboard');

router.get('/', h(dash.index));
router.post('/actor', (req, res) => { req.session.actor = String(req.body.actor || '').slice(0, 40) || undefined; res.redirect(req.get('referer') || '/'); });

// ---- Member 1 ----
router.get('/orgs', h(org.index));                                   // F1
router.post('/orgs', h(org.create));
router.get('/orgs/:id', h(org.show));
router.put('/orgs/:id', h(org.update));
router.delete('/orgs/:id', h(org.destroy));
router.post('/orgs/:id/departments', h(org.createDept));
router.put('/departments/:deptId', h(org.updateDept));
router.delete('/departments/:deptId', h(org.destroyDept));
router.post('/departments/:deptId/employees', h(org.addEmployee));
router.delete('/employees/:empId', h(org.removeEmployee));

router.get('/providers', requireOrg, h(prov.index));                // F2
router.post('/providers', requireOrg, h(prov.create));
router.put('/providers/:id', requireOrg, h(prov.update));
router.delete('/providers/:id', requireOrg, h(prov.destroy));
router.post('/providers/chain/:deptId', requireOrg, h(prov.setChain));

router.get('/templates', requireOrg, h(tpl.index));                 // F17
router.post('/templates', requireOrg, h(tpl.create));
router.get('/templates/:id', requireOrg, h(tpl.show));
router.put('/templates/:id', requireOrg, h(tpl.update));
router.post('/templates/:id/lock', requireOrg, h(tpl.toggleLock));
router.post('/templates/:id/restore', requireOrg, h(tpl.restore));
router.delete('/templates/:id', requireOrg, h(tpl.destroy));

router.get('/audit', requireOrg, h(aud.index));                     // F18

router.get('/reports', requireOrg, h(rep.index));                   // F19
router.get('/reports/export.csv', requireOrg, h(rep.csv));
router.get('/reports/export.pdf', requireOrg, h(rep.pdf));

// ---- Member 2 ----
router.get('/keys', requireOrg, h(key.index));                      // F3, F7
router.post('/keys', requireOrg, h(key.issue));
router.post('/keys/:id/revoke', requireOrg, h(key.revoke));
router.post('/keys/:id/reset-breaker', requireOrg, h(key.resetBreaker));
router.get('/gateway', requireOrg, h(gw.index));                    // F4, F5
router.post('/gateway/playground', requireOrg, h(gw.playground));
router.get('/gateway/:ref', requireOrg, h(gw.show));
router.get('/cache', requireOrg, h(gw.cache));                      // F16
router.post('/cache/purge', requireOrg, h(gw.purgeCache));
router.post('/cache/:id/purge', requireOrg, h(gw.purgeCache));

// ---- Member 3 ----
router.get('/firewall', requireOrg, h(fw.index));                   // F6
router.post('/firewall/:deptId', requireOrg, h(fw.thresholds));
router.get('/policies', requireOrg, h(pol.index));                  // F8
router.post('/policies', requireOrg, h(pol.create));
router.put('/policies/:id', requireOrg, h(pol.update));
router.post('/policies/:id/status', requireOrg, h(pol.setStatus));
router.delete('/policies/:id', requireOrg, h(pol.destroy));
router.get('/approvals', requireOrg, h(apr.index));                 // F9
router.get('/approvals/:id', requireOrg, h(apr.show));
router.post('/approvals/:id/approve', requireOrg, h(apr.approve));
router.post('/approvals/:id/reject', requireOrg, h(apr.reject));
router.get('/incidents', requireOrg, h(inc.index));                 // F10
router.get('/incidents/:id', requireOrg, h(inc.show));
router.post('/incidents/:id/transition', requireOrg, h(inc.transition));
router.post('/incidents/:id/notes', requireOrg, h(inc.note));
router.get('/sandbox', requireOrg, h(sbx.index));                   // F11
router.post('/sandbox', requireOrg, h(sbx.run));

// ---- Member 4 ----
router.get('/alerts', requireOrg, h(alr.index));                    // F12
router.post('/alerts', requireOrg, h(alr.create));
router.put('/alerts/:id', requireOrg, h(alr.update));
router.delete('/alerts/:id', requireOrg, h(alr.destroy));
router.post('/alerts/:id/test', requireOrg, h(alr.test));
router.get('/plans', h(plan.index));                                // F13
router.post('/plans', h(plan.create));
router.put('/plans/:id', h(plan.update));
router.delete('/plans/:id', h(plan.destroy));
router.get('/quotas', requireOrg, h(quo.index));                    // F14
router.post('/quotas/:deptId', requireOrg, h(quo.setBudget));
router.get('/wallet', requireOrg, h(wal.index));                    // F15
router.post('/wallet/topup', requireOrg, h(wal.topUp));
router.post('/wallet/invoices', requireOrg, h(wal.generate));
router.get('/wallet/invoices/:id.pdf', requireOrg, h(wal.pdf));
router.get('/dashboard', h(dash.index));                            // F20
router.get('/dashboard.json', requireOrg, h(dash.json));

module.exports = router;
