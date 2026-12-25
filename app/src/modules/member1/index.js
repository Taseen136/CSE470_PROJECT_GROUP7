// Member 1: F1 organizations, F2 provider vault, F17 templates, F18 audit trail, F19 reports
const group = 'Tenancy & governance';

module.exports = {
  router: require('./routes'),
  nav: [
    { group, href: '/orgs', label: 'Organization', role: 'manager' },
    { group, href: '/providers', label: 'Provider vault & router', role: 'admin' },
    { group, href: '/templates', label: 'Prompt templates', role: 'employee' },
    { group, href: '/audit', label: 'Audit trail', role: 'manager' },
    { group, href: '/reports', label: 'Compliance reports', role: 'manager' },
  ],
  jobs: [],
};
