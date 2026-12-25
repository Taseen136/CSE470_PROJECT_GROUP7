// Turns every error into a clear answer. User mistakes give 4xx. Only real faults give 500, without inner details.
const crypto = require('crypto');

function describe(err) {
  if (err.name === 'SequelizeUniqueConstraintError') return { status: 400, message: `This ${err.errors?.[0]?.path || 'value'} is already in use.` };
  if (err.name === 'SequelizeValidationError') return { status: 400, message: err.errors.map((e) => e.message).join(' ') };
  if (err.name === 'SequelizeForeignKeyConstraintError') return { status: 400, message: 'This item is linked to something that does not exist, or is still in use.' };
  if (err.type === 'entity.parse.failed') return { status: 400, message: 'The request body is not valid JSON.' };
  if (err.type === 'entity.too.large') return { status: 413, message: 'The request is too large.' };
  if (err.name === 'URIError') return { status: 400, message: 'The address is not valid.' };
  if (err.status >= 400 && err.status < 500) return { status: err.status, message: err.message };
  return null;
}

const TITLES = { 400: 'Please check your input', 403: 'Not allowed', 404: 'Not found', 409: 'Already changed', 413: 'Too large', 429: 'Too many tries' };

module.exports = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  let info = describe(err);
  if (!info) {
    const id = crypto.randomUUID().slice(0, 8);
    console.error(`[error ${id}] ${req.method} ${req.path}`, err);
    info = { status: 500, message: `Something went wrong on the server. Error code: ${id}` };
  }
  res.status(info.status);
  if (req.originalUrl.startsWith('/api/')) return res.json({ error: info.message });
  return res.render('error', { title: TITLES[info.status] || 'Error', message: info.message }, (renderError, html) => {
    if (renderError) return res.type('text').send(info.message);
    return res.send(html);
  });
};
