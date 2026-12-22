// Feature 1: isolated sub-department; Feature 14: monthly token budget
module.exports = (s, D) => s.define('Department', {
  name: { type: D.STRING, allowNull: false },
  headName: D.STRING,
  headEmail: D.STRING,
  seatAllocation: { type: D.INTEGER, defaultValue: 5 },
  monthlyTokenBudget: { type: D.INTEGER, defaultValue: 100000 },
  tokensUsed: { type: D.INTEGER, defaultValue: 0 },
  budgetPeriod: { type: D.STRING }, // YYYY-MM the tokensUsed counter belongs to
  suspended: { type: D.BOOLEAN, defaultValue: false },
  suspendReason: D.STRING,
  hitlThreshold: { type: D.INTEGER, defaultValue: 40 }, // threat score that sends prompts to review
  blockThreshold: { type: D.INTEGER, defaultValue: 70 }, // threat score that blocks prompts
});
