// Entry point: create tables if missing, then start the HTTP server.
const { app } = require('./app');
const db = require('./models');

(async () => {
  await db.sequelize.sync();
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`PromptShield running on http://localhost:${port}`));
})().catch((e) => { console.error(e); process.exit(1); });
