// Feature 1: employee seat. The login account of this person is the linked User row.
module.exports = (s, D) => s.define('Employee', {
  name: { type: D.STRING, allowNull: false },
  email: { type: D.STRING, allowNull: false },
  role: { type: D.ENUM('employee', 'manager', 'admin'), allowNull: false, defaultValue: 'employee' },
});
