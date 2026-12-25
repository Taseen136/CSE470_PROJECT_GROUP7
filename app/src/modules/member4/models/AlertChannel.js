// Feature 12: where alerts go (a webhook or an e-mail address)
module.exports = (s, D) => s.define('AlertChannel', {
  name: { type: D.STRING, allowNull: false },
  type: { type: D.ENUM('webhook', 'email'), allowNull: false },
  target: { type: D.STRING, allowNull: false },
  encryptedSecret: D.TEXT, // signing secret of a webhook
  events: { type: D.JSON, defaultValue: [] },
  minThreatScore: { type: D.INTEGER, defaultValue: 70 },
  active: { type: D.BOOLEAN, defaultValue: true },
});
