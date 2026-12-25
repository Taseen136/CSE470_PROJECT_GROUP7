// Gateway request log used by Features 4-11, 14-16, 19, 20
module.exports = (s, D) => s.define('PromptRequest', {
  ref: { type: D.STRING, allowNull: false, unique: true },
  status: { type: D.ENUM('completed', 'blocked', 'pending_review', 'approved', 'rejected', 'failed', 'rate_limited', 'over_budget', 'releasing'), allowNull: false },
  model: D.STRING,
  providerName: D.STRING,
  sanitizedPrompt: D.TEXT,
  encryptedPayload: D.TEXT, // original messages, encrypted, so HITL approval can release them
  responseText: D.TEXT,
  threatScore: { type: D.INTEGER, defaultValue: 0 },
  threatCategory: D.STRING,
  triggeredRules: { type: D.JSON, defaultValue: [] },
  piiRedactions: { type: D.INTEGER, defaultValue: 0 },
  promptTokens: { type: D.INTEGER, defaultValue: 0 },
  completionTokens: { type: D.INTEGER, defaultValue: 0 },
  cost: { type: D.DECIMAL(12, 6), defaultValue: 0 },
  latencyMs: { type: D.INTEGER, defaultValue: 0 },
  cacheHit: { type: D.BOOLEAN, defaultValue: false },
  failoverCount: { type: D.INTEGER, defaultValue: 0 },
  releaseError: D.TEXT, // Feature 9: why the last release attempt failed (the prompt is kept)
  reviewedBy: D.STRING,
  reviewFeedback: D.TEXT,
  reviewedAt: D.DATE,
});
