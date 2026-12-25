// Feature 17: prompt templates with versions and a lock. Placeholders look like {{variable_name}}.
const { Op } = require('sequelize');
const { PromptTemplate, Department, inTransaction } = require('../../../core/models');
const { randomToken } = require('../../../core/services/crypto');
const { badRequest, findOr404 } = require('../../../core/services/errors');
const audit = require('./auditService');

const PLACEHOLDER = /\{\{\s*([a-zA-Z_]\w*)\s*\}\}/g;
const extract = (body) => [...new Set([...String(body).matchAll(PLACEHOLDER)].map((m) => m[1]))];
const valueOf = (values, k) => (Object.hasOwn(values, k) && values[k] !== '' && values[k] != null ? String(values[k]) : null);
const render = (body, values = {}) => String(body).replace(PLACEHOLDER, (m, k) => valueOf(values, k) ?? m);
const missing = (body, values = {}) => extract(body).filter((k) => valueOf(values, k) === null);

// Templates a person may see: those of their departments, plus shared ones from the same organization.
function visibleTo({ organizationId, departmentIds }) {
  return {
    include: { model: Department, where: { organizationId }, required: true },
    where: { [Op.or]: [{ departmentId: departmentIds }, { shared: true }] },
  };
}

function list(scope, { departmentId, search } = {}) {
  const { include, where } = visibleTo(scope);
  const all = [where, { isLatest: true }];
  if (departmentId) all.push({ [Op.or]: [{ departmentId }, { shared: true }] });
  if (search) all.push({ name: { [Op.substring]: search } });
  return PromptTemplate.findAll({ where: { [Op.and]: all }, include, order: [['name', 'ASC']] });
}

function find(scope, id) {
  const { include, where } = visibleTo(scope);
  return findOr404(PromptTemplate, { [Op.and]: [where, { id }] }, { include });
}
const history = (t) => PromptTemplate.findAll({ where: { templateKey: t.templateKey }, order: [['version', 'DESC']] });

async function create(actor, scope, data) {
  if (!scope.departmentIds.includes(data.departmentId)) throw badRequest('Unknown department.');
  const t = await PromptTemplate.create({ ...data, variables: extract(data.body), templateKey: `tpl_${randomToken(6)}`, author: actor });
  await audit.record({ actor, action: 'template.create', entityType: 'PromptTemplate', entityId: t.id, after: t, organizationId: scope.organizationId });
  return t;
}

// Editing never changes an old version. It saves a new one, and the old one stays in the history.
async function addVersion(actor, scope, latest, data, action) {
  if (latest.locked) throw badRequest('This template is locked. Unlock it before you change it.');
  const before = audit.snapshot(latest);
  const next = await inTransaction(async (t) => {
    const [changed] = await PromptTemplate.update({ isLatest: false }, { where: { id: latest.id, isLatest: true, locked: false }, transaction: t });
    if (!changed) throw badRequest('Only the latest version can be edited. Reload the page.');
    return PromptTemplate.create({
      ...data, variables: extract(data.body), departmentId: latest.departmentId, templateKey: latest.templateKey, version: latest.version + 1, author: actor,
    }, { transaction: t });
  });
  await audit.record({ actor, action, entityType: 'PromptTemplate', entityId: next.id, before, after: next, organizationId: scope.organizationId });
  return next;
}

const edit = async (actor, scope, id, data) => addVersion(actor, scope, await find(scope, id), data, 'template.new_version');

async function restore(actor, scope, id) {
  const old = await find(scope, id);
  const latest = await findOr404(PromptTemplate, { templateKey: old.templateKey, isLatest: true });
  return addVersion(actor, scope, latest, { name: old.name, body: old.body, shared: old.shared }, 'template.restore');
}

async function toggleLock(actor, scope, id) {
  const t = await find(scope, id);
  if (!t.isLatest) throw badRequest('Only the latest version can be locked.');
  const before = audit.snapshot(t);
  await t.update({ locked: !t.locked });
  await audit.record({ actor, action: t.locked ? 'template.lock' : 'template.unlock', entityType: 'PromptTemplate', entityId: t.id, before, after: t, organizationId: scope.organizationId });
  return t;
}

async function remove(actor, scope, id) {
  const t = await find(scope, id);
  if (await PromptTemplate.count({ where: { templateKey: t.templateKey, locked: true } })) throw badRequest('Locked templates cannot be deleted.');
  const before = audit.snapshot(t);
  await PromptTemplate.destroy({ where: { templateKey: t.templateKey } });
  await audit.record({ actor, action: 'template.delete', entityType: 'PromptTemplate', entityId: id, before, organizationId: scope.organizationId });
}

module.exports = { extract, render, missing, list, find, history, create, edit, restore, toggleLock, remove };
