// Feature 3: short-lived client key; Feature 7: per-key limits & circuit breaker
module.exports = (s, D) => s.define('ApiKey', {
  label: D.STRING,
  prefix: { type: D.STRING, allowNull: false },
  keyHash: { type: D.STRING, allowNull: false, unique: true },
  sessionId: { type: D.STRING, allowNull: false }, // stays the same across refreshes
  ttlSeconds: { type: D.INTEGER, defaultValue: 30 },
  expiresAt: { type: D.DATE, allowNull: false },
  graceUntil: D.DATE, // after a refresh the old key works until this moment
  revoked: { type: D.BOOLEAN, defaultValue: false },
  rpmLimit: { type: D.INTEGER, defaultValue: 30 },
  tpmLimit: { type: D.INTEGER, defaultValue: 20000 },
  circuitOpenUntil: D.DATE,
  lastUsedAt: D.DATE,
  allowDetokenize: { type: D.BOOLEAN, defaultValue: true }, // Feature 5: may this caller see original PII values?
});
