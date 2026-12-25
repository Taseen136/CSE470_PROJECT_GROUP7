// AES-256-GCM helpers for provider keys (Feature 2), PII vault values (Feature 5) and webhook secrets (Feature 12).
const crypto = require('crypto');
const env = require('../config/env');

const key = () => {
  if (!env.masterKey) throw new Error('MASTER_KEY is missing');
  return crypto.createHash('sha256').update(env.masterKey).digest();
};

exports.encrypt = (plain) => {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
};
exports.decrypt = (blob) => {
  if (!blob) return null;
  const [iv, tag, enc] = blob.split('.').map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
};
exports.sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
// Like sha256, but only someone who knows MASTER_KEY can make it.
exports.hmac = (s) => crypto.createHmac('sha256', key()).update(String(s)).digest('hex');
exports.randomToken = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');
// Letters only, so number detectors never match part of it.
exports.randomLetters = (n = 12) => Array.from({ length: n }, () => String.fromCharCode(97 + crypto.randomInt(26))).join('');
exports.mask = (s) => (!s ? '' : s.length < 12 ? '••••' : `${s.slice(0, 4)}••••${s.slice(-4)}`);
