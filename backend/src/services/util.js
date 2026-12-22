exports.period = (d = new Date()) => d.toISOString().slice(0, 7); // YYYY-MM
// Rough token estimate (~4 characters per token) used when a provider does not report usage.
exports.estimateTokens = (text) => Math.max(1, Math.ceil(String(text || '').length / 4));
exports.money = (n, dp = 2) => Number(n || 0).toFixed(dp);
exports.percentile = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
