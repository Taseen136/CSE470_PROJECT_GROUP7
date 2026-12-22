// AES-256-GCM helpers for provider master keys (Feature 2) and PII vault values (Feature 5)
const crypto = require('crypto');
const key = () => crypto.createHash('sha256').update(process.env.MASTER_KEY || 'dev-only-master-key').digest();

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
exports.randomToken = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');
exports.mask = (s) => (s ? `${s.slice(0, 4)}••••${s.slice(-4)}` : '');
