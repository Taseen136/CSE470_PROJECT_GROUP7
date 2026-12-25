// Entry point: check settings, prepare the database, start the background jobs and the web server.
async function main() {
  const { app } = require('./app');
  const env = require('./core/config/env');
  const db = require('./core/models');
  const { prepareDatabase } = require('./core/config/prepareDatabase');
  const jobs = require('./core/services/jobs');

  await prepareDatabase();
  const server = app.listen(env.port, () => {
    console.log(`PromptShield is running: ${env.baseUrl}  (database: ${db.sequelize.getDialect()})`);
    jobs.start(require('./modules').jobs);
  });
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${env.port} is already in use. Stop the other program, or set another PORT in app/.env.` : e);
    process.exit(1);
  });

  const shutdown = () => {
    jobs.stop();
    server.close(async () => { await db.sequelize.close(); process.exit(0); });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((e) => {
  console.error(e.code === 'BAD_SECRETS' ? e.message : e);
  process.exit(1);
});
