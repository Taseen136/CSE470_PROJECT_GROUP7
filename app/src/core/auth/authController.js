// Login, logout and "my account".
const users = require('./userService');
const limiter = require('./loginLimiter');
const { check } = require('../services/validate');

// Gives the browser a new session id, so an id known before login is useless after it.
const newSession = (req) => new Promise((resolve, reject) => { req.session.regenerate((e) => (e ? reject(e) : resolve())); });
// Only paths inside this app. "//other.site" would leave it.
const safePath = (p) => (typeof p === 'string' && /^\/(?![/\\])/.test(p) ? p : '/');

async function logIn(req, user, extra = {}) {
  await newSession(req);
  Object.assign(req.session, { userId: user.id, version: user.sessionVersion, ...extra });
}

module.exports = {
  loginForm(req, res) {
    if (req.user) return res.redirect('/');
    return res.render('auth/login', { title: 'Log in', email: '', problem: null });
  },
  async login(req, res) {
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 200);
    const again = (status, problem) => res.status(status).render('auth/login', { title: 'Log in', email, problem });
    if (limiter.isBlocked(email, req.ip)) return again(429, 'Too many wrong tries. Please wait 15 minutes.');
    const user = await users.authenticate(email, String(req.body.password || ''));
    if (!user) {
      limiter.addFailure(email, req.ip);
      return again(401, 'Wrong e-mail or password.');
    }
    limiter.clear(email);
    const next = safePath(req.session.returnTo);
    await logIn(req, user);
    return res.redirect(next);
  },
  logout(req, res, next) {
    req.session.destroy((e) => {
      if (e) return next(e);
      res.clearCookie('ps.sid');
      return res.redirect('/login');
    });
  },
  account: (req, res) => res.render('auth/account', { title: 'My account' }),
  async changePassword(req, res) {
    const v = check(req.body);
    const current = v.text('current', { label: 'Current password', trim: false });
    const next = v.text('password', { label: 'New password', trim: false });
    if (next !== req.body.repeat) v.fail('The two new passwords are not the same.');
    v.done();
    await users.changeOwnPassword(req.user, current, next);
    await logIn(req, req.user, { orgId: req.session.orgId }); // other devices are logged out, this one stays
    req.flash('success', 'Your password is changed. Other devices are logged out.');
    res.redirect('/account');
  },
  // Platform admin only: choose which organization to look at.
  async switchOrg(req, res) {
    const v = check(req.body);
    const id = v.id('orgId', { label: 'Organization' });
    v.done();
    req.session.orgId = id;
    res.redirect('/dashboard');
  },
};
