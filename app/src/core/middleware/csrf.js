// CSRF protection. Every form carries a secret token from the user's session.
// Another website cannot read the token, so it cannot send forms in the user's name.
const crypto = require('crypto');
const { HttpError } = require('../services/errors');

module.exports = (req, res, next) => {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(32).toString('base64url');
  const token = req.session.csrf;
  res.locals.csrf = `<input type="hidden" name="_csrf" value="${token}">`;
  // Check the method the browser really sent: ?_method=... can change req.method.
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.originalMethod || req.method)) return next();
  const sent = req.body?._csrf || req.get('x-csrf-token');
  const ok = typeof sent === 'string' && sent.length === token.length && crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(token));
  return ok ? next() : next(new HttpError(403, 'This form has expired. Go back, reload the page and try again.'));
};
