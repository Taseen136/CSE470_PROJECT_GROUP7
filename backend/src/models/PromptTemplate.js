// Feature 17: corporate prompt template (versioned, lockable)
module.exports = (s, D) => s.define('PromptTemplate', {
  name: { type: D.STRING, allowNull: false },
  templateKey: { type: D.STRING, allowNull: false },
  body: { type: D.TEXT, allowNull: false },
  variables: { type: D.JSON, defaultValue: [] },
  version: { type: D.INTEGER, defaultValue: 1 },
  isLatest: { type: D.BOOLEAN, defaultValue: true },
  locked: { type: D.BOOLEAN, defaultValue: false },
  shared: { type: D.BOOLEAN, defaultValue: false }, // visible to every department in the org
  author: D.STRING,
});
