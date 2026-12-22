// Feature 13: SaaS subscription tier
module.exports = (s, D) => s.define('Plan', {
  name: { type: D.STRING, allowNull: false, unique: true },
  maxSeats: { type: D.INTEGER, allowNull: false, defaultValue: 10 },
  rpmCeiling: { type: D.INTEGER, allowNull: false, defaultValue: 60 },
  logRetentionDays: { type: D.INTEGER, allowNull: false, defaultValue: 30 },
  monthlyPrice: { type: D.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
  description: D.TEXT,
  active: { type: D.BOOLEAN, defaultValue: true },
});
