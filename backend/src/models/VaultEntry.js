// Feature 5: PII de-tokenization vault
module.exports = (s, D) => s.define('VaultEntry', {
  token: { type: D.STRING, allowNull: false, unique: true },
  kind: D.STRING,
  encryptedValue: { type: D.TEXT, allowNull: false },
  requestRef: D.STRING,
  expiresAt: D.DATE,
});
