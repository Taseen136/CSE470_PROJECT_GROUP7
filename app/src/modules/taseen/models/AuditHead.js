// Feature 18: one row that remembers the newest audit entry and how many entries exist.
// It is signed with MASTER_KEY, so deleting the newest audit rows is noticed.
module.exports = (s, D) => s.define('AuditHead', {
  id: { type: D.INTEGER, primaryKey: true },
  count: { type: D.INTEGER, allowNull: false },
  hash: { type: D.STRING, allowNull: false },
  mac: { type: D.STRING, allowNull: false },
}, { timestamps: false });
