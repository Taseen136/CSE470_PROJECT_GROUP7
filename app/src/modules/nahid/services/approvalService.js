// Feature 9: held prompts. A manager reads the prompt, then approves it (it goes to the AI) or rejects it.
const { Op } = require('sequelize');
const { PromptRequest, Department, Organization } = require('../../../core/models');
const { decrypt } = require('../../../core/services/crypto');
const { HttpError, badRequest, findOr404 } = require('../../../core/services/errors');
const audit = require('../../taseen/services/auditService');
const gateway = require('../../kazi/services/gatewayService');
const policy = require('./policyService');

const inOrg = (organizationId) => ({ include: { model: Department, where: { organizationId }, required: true } });
const alreadyDone = () => new HttpError(409, 'Somebody already handled this prompt.');

async function overview(organizationId) {
  const pending = await PromptRequest.findAll({ where: { status: ['pending_review', 'releasing'] }, ...inOrg(organizationId), order: [['createdAt', 'ASC']] });
  const recent = await PromptRequest.findAll({ where: { status: ['approved', 'rejected'], reviewedBy: { [Op.ne]: null } }, ...inOrg(organizationId), order: [['reviewedAt', 'DESC']], limit: 20 });
  return { pending, recent };
}

async function open(organizationId, id) {
  const pr = await findOr404(PromptRequest, { id }, inOrg(organizationId));
  return { pr, payload: pr.encryptedPayload ? JSON.parse(decrypt(pr.encryptedPayload)) : null };
}

// Sends the held prompt to the AI. If the budget, the wallet or the provider says no, the prompt stays in the queue.
async function approve(actor, organizationId, id, feedback) {
  const { pr, payload } = await open(organizationId, id);
  // Two managers may click at the same time. Only one of them can change the status to "releasing".
  const [claimed] = await PromptRequest.update({ status: 'releasing', releaseError: null }, { where: { id, status: 'pending_review' } });
  if (!claimed) throw alreadyDone();
  const keep = async (reason) => {
    await PromptRequest.update({ status: 'pending_review', releaseError: reason }, { where: { id } });
    await audit.record({ actor, action: 'hitl.release_failed', entityType: 'PromptRequest', entityId: id, after: { reason }, organizationId });
    return { released: false, reason };
  };

  try {
    const dept = pr.Department;
    const org = await Organization.findByPk(organizationId);
    const funds = await gateway.checkFunds(org, dept); // time has passed, so check again
    if (!funds.ok) return await keep(funds.reason);
    const rules = await policy.rulesFor({ organizationId, departmentId: dept.id });
    const r = await gateway.forward({ ref: pr.ref, dept, org, messages: payload.messages, model: payload.model, allowDetokenize: payload.allowDetokenize, rules });
    if (!r.ok) return await keep(r.reason);
    await pr.update({ ...r.log, status: 'approved', reviewedBy: actor, reviewedAt: new Date(), reviewFeedback: feedback || null, encryptedPayload: null, releaseError: null });
    await gateway.settle(r, pr, dept, org);
  } catch (e) {
    // If the answer is already saved, only the bookkeeping failed: do not send the prompt a second time.
    if ((await PromptRequest.findByPk(id)).status === 'releasing') await keep('Internal error');
    throw e;
  }
  await audit.record({ actor, action: 'hitl.approve', entityType: 'PromptRequest', entityId: id, before: { status: 'pending_review' }, after: { status: 'approved', feedback: feedback || null }, organizationId });
  return { released: true };
}

async function reject(actor, organizationId, id, feedback) {
  const { pr } = await open(organizationId, id);
  if (!feedback) throw badRequest('Write a short reason for the person who sent the prompt.');
  const [done] = await PromptRequest.update(
    { status: 'rejected', reviewedBy: actor, reviewedAt: new Date(), reviewFeedback: feedback, encryptedPayload: null, releaseError: null },
    { where: { id, status: 'pending_review' } },
  );
  if (!done) throw alreadyDone();
  await audit.record({ actor, action: 'hitl.reject', entityType: 'PromptRequest', entityId: id, before: { status: 'pending_review' }, after: { status: 'rejected', feedback }, organizationId });
  return pr;
}

// Background job: if the server stopped in the middle of a release, the prompt goes back to the queue.
const recoverStuck = (olderThanMs = 10 * 60_000) => PromptRequest.update(
  { status: 'pending_review', releaseError: 'The server stopped during the release. Please try again.' },
  { where: { status: 'releasing', updatedAt: { [Op.lt]: new Date(Date.now() - olderThanMs) } } },
);

module.exports = { overview, open, approve, reject, recoverStuck };
