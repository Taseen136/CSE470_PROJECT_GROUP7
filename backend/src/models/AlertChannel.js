// Feature 12: webhook / e-mail notification channel
module.exports = (s, D) => s.define('AlertChannel', {
  name: { type: D.STRING, allowNull: false },
  type: { type: D.ENUM('webhook', 'email'), allowNull: false },
  target: { type: D.STRING, allowNull: false }, // URL or e-mail address
  secret: D.STRING, // HMAC signing secret for webhooks
  events: { type: D.JSON, defaultValue: ['incident.critical', 'circuit.tripped', 'budget.exhausted'] },
  minThreatScore: { type: D.INTEGER, defaultValue: 70 },
  active: { type: D.BOOLEAN, defaultValue: true },
});
