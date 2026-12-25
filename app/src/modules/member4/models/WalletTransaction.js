// Feature 15: prepaid wallet movement
module.exports = (s, D) => s.define('WalletTransaction', {
  type: { type: D.ENUM('topup', 'deduction', 'refund'), allowNull: false },
  amount: { type: D.DECIMAL(12, 6), allowNull: false },
  balanceAfter: { type: D.DECIMAL(12, 6), allowNull: false },
  reference: D.STRING,
  method: D.STRING,
});
