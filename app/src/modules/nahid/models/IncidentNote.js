// Feature 10: auditor review note
module.exports = (s, D) => s.define('IncidentNote', {
  author: D.STRING,
  note: { type: D.TEXT, allowNull: false },
  fromStatus: D.STRING,
  toStatus: D.STRING,
});
