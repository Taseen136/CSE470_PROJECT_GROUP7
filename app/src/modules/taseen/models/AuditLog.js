// Feature 18: immutable, hash-chained audit trail. Updates and deletes are refused.
module.exports = (s, D) => {
  const AuditLog = s.define('AuditLog', {
    actor: D.STRING,
    action: { type: D.STRING, allowNull: false },
    entityType: D.STRING,
    entityId: D.STRING,
    before: D.JSON,
    after: D.JSON,
    prevHash: D.STRING,
    hash: { type: D.STRING, allowNull: false },
  }, { updatedAt: false });
  const deny = () => { throw new Error('Audit log is immutable'); };
  AuditLog.addHook('beforeUpdate', deny);
  AuditLog.addHook('beforeDestroy', deny);
  AuditLog.addHook('beforeBulkUpdate', deny);
  AuditLog.addHook('beforeBulkDestroy', deny);
  return AuditLog;
};
