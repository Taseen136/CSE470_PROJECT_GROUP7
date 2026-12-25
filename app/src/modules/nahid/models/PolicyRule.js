// Feature 8: custom compliance rule (versioned)
module.exports = (s, D) => s.define('PolicyRule', {
  name: { type: D.STRING, allowNull: false },
  ruleKey: { type: D.STRING, allowNull: false }, // shared by every version of the same rule
  kind: { type: D.ENUM('regex', 'codeword'), defaultValue: 'regex' },
  pattern: { type: D.TEXT, allowNull: false },
  flags: { type: D.STRING, defaultValue: 'i' },
  action: { type: D.ENUM('block', 'review', 'redact', 'flag'), defaultValue: 'flag' },
  weight: { type: D.INTEGER, defaultValue: 20 },
  version: { type: D.INTEGER, defaultValue: 1 },
  status: { type: D.ENUM('draft', 'active', 'inactive', 'superseded'), defaultValue: 'draft' },
  description: D.TEXT,
});
