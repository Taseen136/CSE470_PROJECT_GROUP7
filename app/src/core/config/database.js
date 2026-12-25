// Database connection. SQLite (a local file) is the default.
// Set DATABASE_URL in app/.env to use PostgreSQL instead.
const path = require('path');
const fs = require('fs');
const { Sequelize, Transaction } = require('sequelize');
const env = require('./env');

const logging = env.logSql ? console.log : false;
const isPostgres = Boolean(env.databaseUrl);

let sequelize;
if (isPostgres) {
  sequelize = new Sequelize(env.databaseUrl, { dialect: 'postgres', logging });
} else {
  fs.mkdirSync(path.dirname(env.sqliteFile), { recursive: true });
  sequelize = new Sequelize({ dialect: 'sqlite', storage: env.sqliteFile, logging });
}

// Runs fn(t) in one transaction: all changes are saved, or none.
// SQLite allows one writer at a time, so there we also wait in line.
// Rules: pass { transaction: t } to every query inside fn, and never call inTransaction inside fn.
let line = Promise.resolve();
function inTransaction(fn) {
  if (isPostgres) return sequelize.transaction(fn);
  const run = line.then(() => sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, fn));
  line = run.catch(() => {});
  return run;
}

module.exports = { sequelize, inTransaction, isPostgres };
