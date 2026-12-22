// Feature 14: cost-center ledger row per request
module.exports = (s, D) => s.define('LedgerEntry', {
  period: { type: D.STRING, allowNull: false }, // YYYY-MM
  model: D.STRING,
  tokens: { type: D.INTEGER, defaultValue: 0 },
  cost: { type: D.DECIMAL(12, 6), defaultValue: 0 },
  kind: { type: D.ENUM('usage', 'adjustment'), defaultValue: 'usage' },
  note: D.STRING,
});
