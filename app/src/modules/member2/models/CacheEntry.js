// Feature 16: prompt response cache
module.exports = (s, D) => s.define('CacheEntry', {
  hash: { type: D.STRING, allowNull: false, unique: true },
  model: D.STRING,
  normalizedPrompt: D.TEXT,
  responseText: { type: D.TEXT, allowNull: false },
  tokensSaved: { type: D.INTEGER, defaultValue: 0 },
  costSaved: { type: D.DECIMAL(12, 6), defaultValue: 0 },
  hits: { type: D.INTEGER, defaultValue: 0 },
  expiresAt: D.DATE,
});
