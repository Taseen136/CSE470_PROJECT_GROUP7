// Joins the four member modules into one app: pages, API, menu and background jobs.
const path = require('path');
const jobs = require('../core/services/jobs');
const SessionStore = require('../core/auth/sessionStore');
const loginLimiter = require('../core/auth/loginLimiter');

const names = ['member1', 'member2', 'member3', 'member4'];
const parts = names.map((n) => require(`./${n}`));

// Menu groups in the order people use them. Each module says which group its pages belong to.
const GROUPS = ['Overview', 'Tenancy & governance', 'Gateway', 'Security', 'FinOps'];
const items = parts.flatMap((p) => p.nav);

module.exports = {
  viewDirs: names.map((n) => path.join(__dirname, n, 'views')),
  routers: parts.map((p) => p.router),
  api: parts.find((p) => p.api).api,
  nav: GROUPS.map((title) => ({ title, items: items.filter((i) => i.group === title) })),
  jobs: [
    { name: 'clean sessions', everyMs: jobs.HOUR, run: async () => { await SessionStore.purgeExpired(); loginLimiter.cleanup(); } },
    ...parts.flatMap((p) => p.jobs),
  ],
};
