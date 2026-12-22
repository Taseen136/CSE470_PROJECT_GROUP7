module.exports = (req, res, next) => {
  if (!req.org) { req.flash('error', 'Create an organization first.'); return res.redirect('/orgs'); }
  next();
};
