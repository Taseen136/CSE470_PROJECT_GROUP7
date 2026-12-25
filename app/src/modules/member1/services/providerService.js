// Feature 2: AI provider vault and the fallback order of each department.
const { Provider, Department, DepartmentProvider, inTransaction } = require('../../../core/models');
const { encrypt, decrypt, mask } = require('../../../core/services/crypto');
const { assertPublicUrl } = require('../../../core/services/safeRequest');
const { badRequest, findOr404 } = require('../../../core/services/errors');
const audit = require('./auditService');

const TYPES = ['openai', 'anthropic', 'groq', 'mock', 'mock-fail'];
const MAX_CHAIN = 3;
const byPriority = (a, b) => a.priority - b.priority;

function maskedKey(p) {
  try { return mask(decrypt(p.encryptedKey)); } catch { return 'unreadable: MASTER_KEY has changed'; }
}
const cleanUrl = async (url) => (url ? (await assertPublicUrl(url)).replace(/\/+$/, '') : null);

async function overview(organizationId) {
  const providers = await Provider.findAll({ where: { organizationId }, order: [['name', 'ASC']] });
  const depts = await Department.findAll({ where: { organizationId }, include: DepartmentProvider, order: [['name', 'ASC']] });
  return {
    providers: providers.map((p) => ({ ...p.get({ plain: true }), encryptedKey: undefined, maskedKey: maskedKey(p) })),
    chains: depts.map((d) => ({ id: d.id, name: d.name, providerIds: [...d.DepartmentProviders].sort(byPriority).map((x) => x.providerId) })),
    slots: Array.from({ length: MAX_CHAIN }, (_, i) => i),
  };
}

async function create(actor, organizationId, { apiKey, baseUrl, ...data }) {
  if (!data.type.startsWith('mock') && !apiKey && !baseUrl) throw badRequest('This provider needs an API key.');
  const p = await Provider.create({ ...data, baseUrl: await cleanUrl(baseUrl), encryptedKey: apiKey ? encrypt(apiKey) : null, organizationId });
  await audit.record({ actor, action: 'provider.create', entityType: 'Provider', entityId: p.id, after: p, organizationId });
  return p;
}

async function update(actor, organizationId, id, { apiKey, baseUrl, ...data }) {
  const p = await findOr404(Provider, { id, organizationId });
  const before = audit.snapshot(p);
  if (baseUrl !== undefined) {
    data.baseUrl = await cleanUrl(baseUrl);
    // Otherwise a stored key could be sent to a new, untrusted address.
    if (data.baseUrl !== p.baseUrl && p.encryptedKey && !apiKey) throw badRequest('Enter the API key again when you change the base URL.');
  }
  if (apiKey) data.encryptedKey = encrypt(apiKey);
  await p.update(data);
  await audit.record({ actor, action: apiKey ? 'provider.rotate_key' : 'provider.update', entityType: 'Provider', entityId: id, before, after: p, organizationId });
  return p;
}

async function remove(actor, organizationId, id) {
  const p = await findOr404(Provider, { id, organizationId });
  const before = audit.snapshot(p);
  await p.destroy();
  await audit.record({ actor, action: 'provider.delete', entityType: 'Provider', entityId: id, before, organizationId });
}

// Saves the fallback order of a department. Every provider must belong to the same organization.
async function setChain(actor, organizationId, departmentId, providerIds) {
  const d = await findOr404(Department, { id: departmentId, organizationId }, { include: DepartmentProvider });
  if (providerIds.length > MAX_CHAIN) throw badRequest(`Choose at most ${MAX_CHAIN} providers.`);
  if (await Provider.count({ where: { id: providerIds, organizationId } }) !== providerIds.length) throw badRequest('Unknown provider.');
  const before = { chain: [...d.DepartmentProviders].sort(byPriority).map((x) => x.providerId) };
  await inTransaction(async (t) => {
    await DepartmentProvider.destroy({ where: { departmentId }, transaction: t });
    await DepartmentProvider.bulkCreate(providerIds.map((providerId, i) => ({ departmentId, providerId, priority: i + 1 })), { transaction: t });
  });
  await audit.record({ actor, action: 'router.set_chain', entityType: 'Department', entityId: departmentId, before, after: { chain: providerIds }, organizationId });
  return d;
}

// The active providers of a department, best first. The gateway (Feature 4) tries them in this order.
// The organization is checked here again, so a wrong link in the database can never leak another tenant's key.
async function chainFor(dept) {
  const links = await DepartmentProvider.findAll({
    where: { departmentId: dept.id }, order: [['priority', 'ASC']],
    include: { model: Provider, where: { organizationId: dept.organizationId, active: true }, required: true },
  });
  return links.map((l) => l.Provider);
}

module.exports = { TYPES, overview, create, update, remove, setChain, chainFor };
