// Feature 12: delivery log of each alert
module.exports = (s, D) => s.define('AlertEvent', {
  event: { type: D.STRING, allowNull: false },
  payload: D.JSON,
  status: { type: D.ENUM('sent', 'failed', 'logged'), allowNull: false },
  responseInfo: D.TEXT,
});
