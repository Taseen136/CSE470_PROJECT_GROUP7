// Feature 15: monthly invoice
module.exports = (s, D) => s.define('Invoice', {
  number: { type: D.STRING, allowNull: false, unique: true },
  period: { type: D.STRING, allowNull: false },
  planFee: { type: D.DECIMAL(12, 2), defaultValue: 0 },
  usageCost: { type: D.DECIMAL(12, 6), defaultValue: 0 },
  totalTokens: { type: D.INTEGER, defaultValue: 0 },
  topups: { type: D.DECIMAL(12, 2), defaultValue: 0 },
  total: { type: D.DECIMAL(12, 2), defaultValue: 0 },
  lines: { type: D.JSON, defaultValue: [] },
}, { indexes: [{ unique: true, fields: ['organizationId', 'period'] }] });
