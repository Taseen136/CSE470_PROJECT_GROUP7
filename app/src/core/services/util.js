exports.period = (d = new Date()) => d.toISOString().slice(0, 7); // YYYY-MM
exports.previousPeriod = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
// Rough token estimate (about 4 characters per token). Used when a provider does not report usage.
exports.estimateTokens = (text) => Math.max(1, Math.ceil(String(text || '').length / 4));
exports.money = (n, dp = 2) => Number(n || 0).toFixed(dp);
exports.percentile = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
// How full something is, from 0 to 100.
exports.percent = (used, limit) => (limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100);
exports.byName = [['name', 'ASC']];
