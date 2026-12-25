// Feature 12: outbox and delivery log. An alert is first saved as "pending", then sent in the background.
module.exports = (s, D) => s.define('AlertEvent', {
  event: { type: D.STRING, allowNull: false },
  payload: D.JSON,
  status: { type: D.ENUM('pending', 'sent', 'failed', 'logged'), allowNull: false, defaultValue: 'pending' },
  attempts: { type: D.INTEGER, allowNull: false, defaultValue: 0 },
  nextAttemptAt: D.DATE,
  responseInfo: D.TEXT,
}, { indexes: [{ fields: ['status', 'nextAttemptAt'] }] });
