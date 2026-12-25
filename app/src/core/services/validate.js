// Small form checker. It collects every problem, then done() throws one 400 error that lists them.
//   const v = check(req.body);
//   const data = { name: v.text('name', { max: 100 }), seats: v.int('seats', { min: 1 }) };
//   v.done();
const { badRequest } = require('./errors');

const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

function check(body) {
  const src = body && typeof body === 'object' ? body : {};
  const errors = [];
  const get = (k) => (Object.hasOwn(src, k) ? src[k] : undefined);
  const missing = (k, label, optional, fallback) => {
    if (!optional && fallback === undefined) errors.push(`${label} is required.`);
    return fallback;
  };

  const v = {
    has: (k) => get(k) !== undefined,
    fail: (message) => errors.push(message),
    text(k, { label = k, min = 1, max = 200, optional = false, fallback, trim = true } = {}) {
      let x = get(k);
      if (x !== undefined && typeof x !== 'string') { errors.push(`${label} must be text.`); return undefined; }
      if (x !== undefined && trim) x = x.trim();
      if (!x) return missing(k, label, optional, fallback);
      if (x.length < min) errors.push(`${label} needs at least ${min} characters.`);
      if (x.length > max) errors.push(`${label} can have at most ${max} characters.`);
      return x;
    },
    number(k, { label = k, min = 0, max = 1e9, optional = false, fallback, whole = false } = {}) {
      const x = get(k);
      if (x === undefined || x === '') return missing(k, label, optional, fallback);
      const n = typeof x === 'string' || typeof x === 'number' ? Number(x) : NaN;
      if (!Number.isFinite(n) || (whole && !Number.isInteger(n))) { errors.push(`${label} must be a ${whole ? 'whole ' : ''}number.`); return undefined; }
      if (n < min || n > max) errors.push(`${label} must be between ${min} and ${max}.`);
      return n;
    },
    int: (k, opts = {}) => v.number(k, { ...opts, whole: true }),
    id: (k, opts = {}) => v.number(k, { min: 1, max: 2147483647, ...opts, whole: true }),
    oneOf(k, allowed, { label = k, optional = false, fallback } = {}) {
      const x = get(k);
      if (x === undefined || x === '') return missing(k, label, optional, fallback);
      if (!allowed.includes(x)) { errors.push(`${label} must be one of: ${allowed.join(', ')}.`); return undefined; }
      return x;
    },
    email(k, opts = {}) {
      const x = v.text(k, { max: 200, ...opts });
      if (x && !EMAIL.test(x)) errors.push(`${opts.label || k} must be a valid e-mail address.`);
      return x ? x.toLowerCase() : x;
    },
    bool: (k) => ['true', 'on', '1', true].includes(get(k)),
    // A list from checkboxes or repeated fields. Empty values are dropped.
    list: (k) => [].concat(get(k) ?? []).filter((x) => typeof x === 'string' && x !== ''),
    ids(k, { label = k } = {}) {
      const ids = v.list(k).map(Number);
      if (ids.some((n) => !Number.isInteger(n) || n < 1 || n > 2147483647)) { errors.push(`${label} has an invalid choice.`); return []; }
      return [...new Set(ids)];
    },
    date(k, { label = k } = {}) {
      const x = v.text(k, { label, optional: true, max: 10 });
      if (!x) return undefined;
      const d = new Date(`${x}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(x) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== x) { errors.push(`${label} must be a real date (YYYY-MM-DD).`); return undefined; }
      return d;
    },
    month(k, { label = k, fallback } = {}) {
      const x = v.text(k, { label, optional: true, max: 7, fallback });
      if (x && !/^20\d{2}-(0[1-9]|1[0-2])$/.test(x)) { errors.push(`${label} must look like 2026-12.`); return undefined; }
      return x;
    },
    done() { if (errors.length) throw badRequest(errors.join(' ')); },
  };
  return v;
}

module.exports = { check, EMAIL };
