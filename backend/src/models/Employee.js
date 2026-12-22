// Feature 1: employee seat
module.exports = (s, D) => s.define('Employee', {
  name: { type: D.STRING, allowNull: false },
  email: { type: D.STRING, allowNull: false },
  role: { type: D.ENUM('member', 'manager', 'auditor'), defaultValue: 'member' },
});
