// Member 4: F12 alerts, F13 plans, F14 budgets and ledger, F15 wallet and invoices, F20 dashboard
const { HOUR } = require('../../core/services/jobs');
const alerts = require('./services/alertService');
const plans = require('./services/planService');
const billing = require('./services/billingService');

const group = 'FinOps';

module.exports = {
  router: require('./routes'),
  nav: [
    { group: 'Overview', href: '/dashboard', label: 'Executive dashboard', role: 'manager' },
    { group, href: '/plans', label: 'Subscription plans', platform: true },
    { group, href: '/quotas', label: 'Token quotas & ledger', role: 'manager' },
    { group, href: '/wallet', label: 'Wallet & invoices', role: 'admin' },
    { group, href: '/alerts', label: 'Alerts & webhooks', role: 'admin' },
  ],
  jobs: [
    { name: 'send alerts', everyMs: 5_000, run: () => alerts.deliverDue() },
    { name: 'log retention', everyMs: 6 * HOUR, run: () => plans.applyRetention() },
    { name: 'monthly invoices', everyMs: 6 * HOUR, run: () => billing.invoiceLastMonth() },
  ],
};
