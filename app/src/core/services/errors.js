// Errors that carry an HTTP status. The error handler turns them into the right page or JSON.
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const badRequest = (m) => new HttpError(400, m);
const forbidden = (m = 'You are not allowed to do this.') => new HttpError(403, m);
const notFound = (what = 'Page') => new HttpError(404, `${what} not found.`);

// Finds one row or throws a 404. Always put organizationId (or departmentId) in `where`.
async function findOr404(Model, where, options = {}) {
  const row = await Model.findOne({ where, ...options });
  if (!row) throw notFound(Model.name.replace(/([a-z])([A-Z])/g, '$1 $2'));
  return row;
}

module.exports = { HttpError, badRequest, forbidden, notFound, findOr404 };
