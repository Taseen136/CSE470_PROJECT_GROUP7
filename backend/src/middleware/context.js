// Loads the tenant switcher, acting user and view helpers for every page (login/sign-up are out of scope).
const { Organization } = require('../models');
const { money } = require('../services/util');

module.exports = async (req, res, next) => {
  try {
    const orgs = await Organization.findAll({ order: [['name', 'ASC']] });
    if (req.query.org) req.session.orgId = Number(req.query.org);
    let current = orgs.find((o) => o.id === req.session.orgId) || orgs[0] || null;
    req.session.orgId = current?.id;
    req.org = current;
    req.actor = req.session.actor || process.env.ADMIN_NAME || 'admin';
    Object.assign(res.locals, {
      orgs, currentOrg: current, actor: req.actor, path: req.path, money,
      flash: { success: req.flash('success'), error: req.flash('error') },
      fmt: (d) => (d ? new Date(d).toISOString().slice(0, 16).replace('T', ' ') : '—'),
      json: (o) => JSON.stringify(o, null, 2),
    });
    next();
  } catch (e) { next(e); }
};
