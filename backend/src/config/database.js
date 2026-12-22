// Database connection. PostgreSQL is the production target (DATABASE_URL in backend/.env).
// If DATABASE_URL is not set, a local SQLite file (backend/data/) is used so the app runs with zero setup.
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
const { Sequelize } = require('sequelize');

const logging = process.env.DB_LOG === 'true' ? console.log : false;
// Tests never touch your real database: they use TEST_DATABASE_URL, or an in-memory SQLite database.
const url = process.env.NODE_ENV === 'test' ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL;
let sequelize;
if (url) {
  sequelize = new Sequelize(url, { dialect: 'postgres', logging });
} else {
  const file = process.env.NODE_ENV === 'test' ? ':memory:' : path.resolve(__dirname, '../..', process.env.SQLITE_FILE || 'data/promptshield.sqlite');
  if (file !== ':memory:') require('fs').mkdirSync(path.dirname(file), { recursive: true });
  sequelize = new Sequelize({ dialect: 'sqlite', storage: file, logging });
}
module.exports = sequelize;
