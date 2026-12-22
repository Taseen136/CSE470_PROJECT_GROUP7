// Feature 10: security incident ticket
module.exports = (s, D) => s.define('Incident', {
  title: { type: D.STRING, allowNull: false },
  severity: { type: D.ENUM('low', 'medium', 'high', 'critical'), defaultValue: 'high' },
  category: D.STRING,
  threatScore: D.INTEGER,
  status: { type: D.ENUM('Open', 'Investigating', 'False Positive', 'Resolved'), defaultValue: 'Open' },
  assignee: D.STRING,
  resolvedAt: D.DATE,
});
