// Server-side login sessions, so people stay logged in when the server restarts.
module.exports = (s, D) => s.define('Session', {
  sid: { type: D.STRING, primaryKey: true },
  data: { type: D.TEXT, allowNull: false },
  expiresAt: { type: D.DATE, allowNull: false },
}, { timestamps: false });
