// Feature 5: bidirectional PII sanitization. Values are swapped for vault tokens like [[PII_EMAIL_ab12cd]]
// before the prompt leaves the gateway, and restored in the response for authorized callers.
const { Op } = require('sequelize');
const { VaultEntry } = require('../../../core/models');
const { encrypt, decrypt, randomLetters } = require('../../../core/services/crypto');
const env = require('../../../core/config/env');

const DETECTORS = [
  { kind: 'EMAIL', re: /[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,255}\.[A-Z]{2,}/gi },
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

// Finds PII in a text and swaps it for tokens. It does not touch the database.
// Pass the same `known` map for all messages of a request, so the same value always gets the same token.
function detect(text, known = new Map()) {
  const found = [];
  let out = String(text || '');
  for (const d of DETECTORS) {
    out = out.replace(d.re, (value) => {
      if (d.check && !d.check(value)) return value;
      if (!known.has(value)) known.set(value, { kind: d.kind, value, token: `[[PII_${d.kind}_${randomLetters()}]]` });
      found.push(known.get(value));
      return known.get(value).token;
    });
  }
  return { text: out, found };
}

// Masks every message, whatever its role (system, assistant or user). Still no database.
function maskMessages(messages) {
  const known = new Map();
  let count = 0;
  const masked = messages.map((m) => {
    const r = detect(m.content, known);
    count += r.found.length;
    return { ...m, content: r.text };
  });
  return { messages: masked, count, entries: [...known.values()] };
}

// Masks the messages and keeps the original values, encrypted, in the vault for a limited time.
async function sanitize(messages, requestRef, ttlMs = env.vaultTtlMs) {
  const r = maskMessages(messages);
  const expiresAt = new Date(Date.now() + ttlMs);
  await VaultEntry.bulkCreate(r.entries.map((e) => ({ token: e.token, kind: e.kind, encryptedValue: encrypt(e.value), requestRef, expiresAt })));
  return r;
}

// Puts the original values back. Only tokens of this same request that have not expired are restored,
// so nobody can read another person's data by sending a copied token.
async function detokenize(text, requestRef) {
  const tokens = [...new Set(String(text || '').match(/\[\[PII_[A-Z]+_[a-z]+\]\]/g) || [])];
  if (!tokens.length || !requestRef) return text;
  const rows = await VaultEntry.findAll({ where: { token: tokens, requestRef, expiresAt: { [Op.gt]: new Date() } } });
  return rows.reduce((out, r) => out.split(r.token).join(decrypt(r.encryptedValue)), text);
}

const countLive = (requestRefs) => VaultEntry.count({ where: { requestRef: requestRefs, expiresAt: { [Op.gt]: new Date() } } });
const purgeExpired = () => VaultEntry.destroy({ where: { expiresAt: { [Op.lte]: new Date() } } });

module.exports = { detect, maskMessages, sanitize, detokenize, countLive, purgeExpired, luhn };
