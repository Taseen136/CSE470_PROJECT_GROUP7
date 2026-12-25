// Creates missing tables. It never changes or deletes tables that exist.
// It also adds database triggers that protect the audit log (Feature 18), even against direct SQL.
const { sequelize, isPostgres } = require('./database');
require('../models');

async function protectAuditLog() {
  if (isPostgres) {
    await sequelize.query(`CREATE OR REPLACE FUNCTION audit_log_is_immutable() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'Audit log is immutable'; END; $$ LANGUAGE plpgsql`);
    await sequelize.query('DROP TRIGGER IF EXISTS audit_log_no_change ON "AuditLogs"');
    await sequelize.query('CREATE TRIGGER audit_log_no_change BEFORE UPDATE OR DELETE ON "AuditLogs" FOR EACH ROW EXECUTE FUNCTION audit_log_is_immutable()');
    return;
  }
  for (const action of ['UPDATE', 'DELETE']) {
    await sequelize.query(`CREATE TRIGGER IF NOT EXISTS audit_log_no_${action.toLowerCase()} BEFORE ${action} ON AuditLogs
      BEGIN SELECT RAISE(ABORT, 'Audit log is immutable'); END`);
  }
}

async function prepareDatabase({ reset = false } = {}) {
  if (!isPostgres) await sequelize.query('PRAGMA journal_mode = WAL'); // reading does not block writing
  await sequelize.sync({ force: reset });
  await protectAuditLog();
}

module.exports = { prepareDatabase };
