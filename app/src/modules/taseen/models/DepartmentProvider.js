// Feature 2: per-department priority fallback order (1 = primary)
module.exports = (s, D) => s.define('DepartmentProvider', {
  priority: { type: D.INTEGER, allowNull: false, defaultValue: 1 },
});
