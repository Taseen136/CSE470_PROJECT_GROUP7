// Values and small helpers that every page can use.
const env = require('../config/env');
const { Organization } = require('../models');
const { money } = require('../services/util');
const { LEVEL } = require('./auth');

module.exports = (navGroups) => async (req, res, next) => {
  try {
    const level = LEVEL[req.user?.role] || 0;
    const isActive = (href) => req.path === href || req.path.startsWith(`${href}/`);
    Object.assign(res.locals, {
      user: req.user || null,
      isPlatformAdmin: Boolean(req.isPlatformAdmin),
      can: (role) => level >= LEVEL[role],
      currentOrg: req.org || null,
      orgs: req.isPlatformAdmin ? await Organization.findAll({ order: [['name', 'ASC']] }) : [],
      nav: req.user ? navGroups.map((g) => ({
        title: g.title,
        items: g.items.filter((i) => (i.platform ? req.isPlatformAdmin : level >= LEVEL[i.role])).map((i) => ({ ...i, active: isActive(i.href) })),
      })).filter((g) => g.items.length) : [],
      baseUrl: env.baseUrl,
      money,
      flash: { success: req.flash('success'), error: req.flash('error') },
      fmt: (d) => (d ? new Date(d).toISOString().slice(0, 16).replace('T', ' ') : '—'),
      json: (o) => JSON.stringify(o, null, 2),
      // JSON that is safe inside a <script> tag: "<" is escaped, so "</script>" cannot end the tag.
      scriptJson: (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029'),
    });
    next();
  } catch (e) { next(e); }
};
