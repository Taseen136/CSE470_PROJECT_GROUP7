// Login account. An admin without an organization is the platform admin (runs the whole service).
module.exports = (s, D) => s.define('User', {
  name: { type: D.STRING, allowNull: false },
  email: { type: D.STRING, allowNull: false, unique: true },
  passwordHash: { type: D.STRING, allowNull: false },
  role: { type: D.ENUM('employee', 'manager', 'admin'), allowNull: false, defaultValue: 'employee' },
  active: { type: D.BOOLEAN, allowNull: false, defaultValue: true },
  mustChangePassword: { type: D.BOOLEAN, allowNull: false, defaultValue: false },
  // Goes up when the password or role changes. Older sessions then stop working.
  sessionVersion: { type: D.INTEGER, allowNull: false, defaultValue: 1 },
  lastLoginAt: D.DATE,
});
