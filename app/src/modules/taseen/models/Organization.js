// Feature 1: tenant organization (walletBalance is used by Feature 15)
module.exports = (s, D) => s.define('Organization', {
  name: { type: D.STRING, allowNull: false },
  slug: { type: D.STRING, allowNull: false, unique: true },
  industry: D.STRING,
  contactEmail: D.STRING,
  status: { type: D.ENUM('active', 'suspended'), defaultValue: 'active' },
  walletBalance: { type: D.DECIMAL(14, 6), defaultValue: 0 },
  lowBalanceThreshold: { type: D.DECIMAL(12, 2), defaultValue: 5 },
});
