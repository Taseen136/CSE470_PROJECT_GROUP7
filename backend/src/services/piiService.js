// Feature 5: bidirectional PII sanitization. Values are swapped for vault tokens like [[PII_EMAIL_ab12cd]]
// before the prompt leaves the gateway, and restored in the response for authorized callers.
const { VaultEntry } = require('../models');
const { encrypt, decrypt, randomToken } = require('./crypto');

const DETECTORS = [
  { kind: 'EMAIL', re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi },
  { kind: 'CARD', re: /\b(?:\d[ -]?){13,19}\b/g, check: luhn },
  // Bangladesh mobile numbers: 01XXX-XXXXXX or +8801XXXXXXXXX
  { kind: 'PHONE', re: /(?<!\d)(?:\+?880[ -]?)?01[3-9]\d{2}[ -]?\d{6}(?!\d)/g },
  // phone: optional country code, then 2-4 / 3-4 / 3-4 digit groups; must not be part of a longer number
  { kind: 'PHONE', re: /(?<!\d[ .-]?)(?:\+\d{1,3}[ .-]?)?(?:\(\d{2,4}\)[ .-]?|\d{2,4}[ .-]?)\d{3,4}[ .-]?\d{3,4}(?![ .-]?\d)/g, check: (v) => { const n = v.replace(/\D/g, '').length; return n >= 9 && n <= 14; } },
];

function luhn(v) {
  const d = v.replace(/\D/g, '');
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

// Pure detection (no DB). Used by the sandbox.
function detect(text) {
  const found = [];
  let out = String(text || '');
  for (const d of DETECTORS) {
    out = out.replace(d.re, (m) => {
      if (d.check && !d.check(m)) return m;
      const token = `[[PII_${d.kind}_${randomToken(4)}]]`;
      found.push({ kind: d.kind, value: m, token });
      return token;
    });
  }
  return { text: out, found };
}

// Sanitize and persist tokens to the vault
async function sanitize(text, requestRef, ttlMs = 3600e3) {
  const r = detect(text);
  if (r.found.length) {
    await VaultEntry.bulkCreate(r.found.map((f) => ({ token: f.token, kind: f.kind, encryptedValue: encrypt(f.value), requestRef, expiresAt: new Date(Date.now() + ttlMs) })));
  }
  return { text: r.text, count: r.found.length, kinds: r.found.map((f) => f.kind) };
}

async function detokenize(text) {
  const tokens = [...new Set(String(text || '').match(/\[\[PII_[A-Z]+_[A-Za-z0-9_-]+\]\]/g) || [])];
  if (!tokens.length) return text;
  const rows = await VaultEntry.findAll({ where: { token: tokens } });
  let out = text;
  for (const r of rows) out = out.split(r.token).join(decrypt(r.encryptedValue));
  return out;
}

module.exports = { detect, sanitize, detokenize, luhn };
