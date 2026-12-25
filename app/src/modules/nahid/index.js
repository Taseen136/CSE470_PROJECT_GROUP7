// Nahid: F6 firewall, F8 custom rules, F9 approvals, F10 incidents, F11 sandbox
const { MINUTE } = require('../../core/services/jobs');
const approvals = require('./services/approvalService');

const group = 'Security';

module.exports = {
  router: require('./routes'),
  nav: [
    { group, href: '/firewall', label: 'Jailbreak firewall', role: 'manager' },
    { group, href: '/policies', label: 'Policy rule builder', role: 'manager' },
    { group, href: '/approvals', label: 'Approval queue', role: 'manager' },
    { group, href: '/incidents', label: 'Incidents', role: 'manager' },
    { group, href: '/sandbox', label: 'Red-team sandbox', role: 'employee' },
  ],
  jobs: [{ name: 'recover stuck approvals', everyMs: 5 * MINUTE, run: () => approvals.recoverStuck() }],
};
