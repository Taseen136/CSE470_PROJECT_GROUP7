// Feature 2: upstream AI provider with encrypted master key
module.exports = (s, D) => s.define('Provider', {
  name: { type: D.STRING, allowNull: false },
  type: { type: D.ENUM('openai', 'anthropic', 'groq', 'mock', 'mock-fail'), allowNull: false },
  baseUrl: D.STRING,
  model: { type: D.STRING, allowNull: false },
  encryptedKey: D.TEXT,
  costPer1kTokens: { type: D.DECIMAL(10, 6), defaultValue: 0.002 },
  timeoutMs: { type: D.INTEGER, defaultValue: 15000 },
  active: { type: D.BOOLEAN, defaultValue: true },
});
