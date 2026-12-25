// Feature 5: PII vault. One row per hidden value, linked to the request it belongs to.
module.exports = (s, D) => s.define('VaultEntry', {
  token: { type: D.STRING, allowNull: false, unique: true },
  kind: D.STRING,
  encryptedValue: { type: D.TEXT, allowNull: false },
  requestRef: { type: D.STRING, allowNull: false },
  expiresAt: { type: D.DATE, allowNull: false },
}, { indexes: [{ fields: ['requestRef'] }, { fields: ['expiresAt'] }] });
