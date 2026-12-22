const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const names = ['Plan', 'Organization', 'Department', 'Employee', 'Provider', 'DepartmentProvider', 'ApiKey',
  'VaultEntry', 'PolicyRule', 'PromptRequest', 'Incident', 'IncidentNote', 'CacheEntry', 'PromptTemplate',
  'AuditLog', 'AlertChannel', 'AlertEvent', 'LedgerEntry', 'WalletTransaction', 'Invoice'];
const db = {};
for (const n of names) db[n] = require(`./${n}`)(sequelize, DataTypes);
const m = db;

// Every foreign key is named explicitly in camelCase (organizationId, departmentId, ...)
const fk = (M) => M.name[0].toLowerCase() + M.name.slice(1) + 'Id';
const many = (A, B, opts = {}) => { A.hasMany(B, { foreignKey: fk(A), ...opts }); B.belongsTo(A, { foreignKey: fk(A) }); };
const one = (A, B, opts = {}) => { A.hasOne(B, { foreignKey: fk(A), ...opts }); B.belongsTo(A, { foreignKey: fk(A) }); };
const cascade = { onDelete: 'CASCADE' };

many(m.Plan, m.Organization);
many(m.Organization, m.Department, cascade);
many(m.Department, m.Employee, cascade);
many(m.Organization, m.Provider, cascade);
m.Department.belongsToMany(m.Provider, { through: m.DepartmentProvider, foreignKey: 'departmentId', otherKey: 'providerId' });
m.Provider.belongsToMany(m.Department, { through: m.DepartmentProvider, foreignKey: 'providerId', otherKey: 'departmentId' });
many(m.Department, m.DepartmentProvider, cascade);
many(m.Provider, m.DepartmentProvider, cascade);
many(m.Department, m.ApiKey, cascade);
many(m.Organization, m.PolicyRule, cascade);
many(m.Department, m.PolicyRule, cascade); // null departmentId = org-wide rule
many(m.Department, m.PromptRequest, cascade);
many(m.ApiKey, m.PromptRequest);
many(m.Organization, m.Incident, cascade);
many(m.Department, m.Incident);
one(m.PromptRequest, m.Incident);
many(m.Incident, m.IncidentNote, cascade);
many(m.Department, m.PromptTemplate, cascade);
many(m.Organization, m.AuditLog, { constraints: false }); // audit rows outlive deleted orgs
many(m.Organization, m.AlertChannel, cascade);
many(m.AlertChannel, m.AlertEvent, cascade);
many(m.Organization, m.AlertEvent, cascade);
many(m.Department, m.LedgerEntry, cascade);
one(m.PromptRequest, m.LedgerEntry);
many(m.Organization, m.WalletTransaction, cascade);
many(m.Organization, m.Invoice, cascade);
many(m.Organization, m.CacheEntry, cascade);

db.sequelize = sequelize;
module.exports = db;
