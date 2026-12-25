// Who is logged in, which organization they see, and what they may do.
const { Op } = require('sequelize');
const { User, Organization, Department } = require('../models');
const { forbidden, notFound } = require('../services/errors');

const LEVEL = { employee: 1, manager: 2, admin: 3 };
const isPlatformAdmin = (u) => u.role === 'admin' && !u.organizationId;

// Loads the user from the database on every request, so a removed user or a changed role counts at once.
async function loadUser(req, res, next) {
  try {
    const id = req.session.userId;
    const user = id ? await User.findByPk(id) : null;
    if (user && user.active && user.sessionVersion === req.session.version) {
      req.user = user;
      req.actor = user.email;
      req.isPlatformAdmin = isPlatformAdmin(user);
      if (req.isPlatformAdmin) {
        // Only the platform admin can switch between organizations.
        req.org = (req.session.orgId && await Organization.findByPk(req.session.orgId)) || await Organization.findOne({ order: [['name', 'ASC']] });
      } else {
        req.org = await Organization.findByPk(user.organizationId);
      }
    } else if (id) {
      delete req.session.userId;
    }
    next();
  } catch (e) { next(e); }
}

function requireLogin(req, res, next) {
  if (!req.user) {
    if (req.method === 'GET' && !/\.\w+$/.test(req.path)) req.session.returnTo = req.originalUrl;
    return res.redirect('/login');
  }
  if (req.user.mustChangePassword && !['/account', '/account/password', '/logout'].includes(req.path)) {
    req.flash('error', 'Please choose your own password first.');
    return res.redirect('/account');
  }
  return next();
}

function requireOrg(req, res, next) {
  if (req.org) return next();
  if (!req.isPlatformAdmin) return next(forbidden('Your account has no organization.'));
  req.flash('error', 'Create an organization first.');
  return res.redirect('/orgs');
}

// allow('manager') lets managers and admins in.
const allow = (role) => (req, res, next) => (LEVEL[req.user?.role] >= LEVEL[role] ? next() : next(forbidden('Your role is not allowed to do this.')));
const platformOnly = (req, res, next) => (req.isPlatformAdmin ? next() : next(forbidden('Only the platform admin can do this.')));

// Departments the user may see: all of the organization's, or only their own for employees.
function departmentsFor(req, options = {}) {
  const where = { organizationId: req.org.id };
  if (req.user.role === 'employee') where.id = req.user.departmentId || { [Op.is]: null };
  return Department.findAll({ where, order: [['name', 'ASC']], ...options });
}

// An id in the address must be a positive whole number. Anything else is a 404.
const numericId = (req, res, next, value) => (/^[1-9]\d{0,8}$/.test(value) ? next() : next(notFound()));

// A router where "/x/:id" only accepts numbers.
function newRouter(...params) {
  const router = require('express').Router();
  for (const p of ['id', ...params]) router.param(p, numericId);
  return router;
}

module.exports = { loadUser, requireLogin, requireOrg, allow, platformOnly, departmentsFor, newRouter, isPlatformAdmin, LEVEL };
