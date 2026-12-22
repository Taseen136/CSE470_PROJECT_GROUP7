// Feature 9: human-in-the-loop prompt approval queue
const { PromptRequest, Department } = require('../models');
const gateway = require('../services/gatewayService');
const audit = require('../services/auditService');
const { decrypt } = require('../services/crypto');

async function load(req) {
  const pr = await PromptRequest.findOne({ where: { id: req.params.id }, include: Department });
  if (!pr || pr.Department.organizationId !== req.org.id) throw Object.assign(new Error('Request not found'), { status: 404 });
  return pr;
}

module.exports = {
  async index(req, res) {
    const depts = await Department.findAll({ where: { organizationId: req.org.id } });
    const pending = await PromptRequest.findAll({ where: { departmentId: depts.map((d) => d.id), status: 'pending_review' }, include: Department, order: [['createdAt', 'ASC']] });
    const recent = await PromptRequest.findAll({ where: { departmentId: depts.map((d) => d.id), status: ['approved', 'rejected'], reviewedBy: { [require('sequelize').Op.ne]: null } }, include: Department, order: [['reviewedAt', 'DESC']], limit: 20 });
    res.render('pages/approvals/index', { title: 'HITL Approval Queue', pending, recent });
  },
  async show(req, res) {
    const pr = await load(req);
    const payload = pr.encryptedPayload ? JSON.parse(decrypt(pr.encryptedPayload)) : null;
    res.render('pages/approvals/show', { title: `Review ${pr.ref}`, pr, payload });
  },
  async approve(req, res) {
    const pr = await load(req);
    if (pr.status !== 'pending_review') { req.flash('error', 'Already reviewed.'); return res.redirect('/approvals'); }
    await pr.update({ reviewedBy: req.actor, reviewedAt: new Date(), reviewFeedback: req.body.feedback || null });
    const r = await gateway.release(pr, pr.Department);
    await audit.record({ actor: req.actor, action: 'hitl.approve', entityType: 'PromptRequest', entityId: pr.id, before: { status: 'pending_review' }, after: { status: r.status === 200 ? 'approved' : 'failed' }, organizationId: req.org.id });
    req.flash(r.status === 200 ? 'success' : 'error', r.status === 200 ? `Released ${pr.ref} to the LLM.` : `Upstream failed: ${r.body.error}`);
    res.redirect('/approvals');
  },
  async reject(req, res) {
    const pr = await load(req);
    if (pr.status !== 'pending_review') { req.flash('error', 'Already reviewed.'); return res.redirect('/approvals'); }
    if (!req.body.feedback) { req.flash('error', 'Rejection needs feedback for the requester.'); return res.redirect(`/approvals/${pr.id}`); }
    await pr.update({ status: 'rejected', reviewedBy: req.actor, reviewedAt: new Date(), reviewFeedback: req.body.feedback, encryptedPayload: null });
    await audit.record({ actor: req.actor, action: 'hitl.reject', entityType: 'PromptRequest', entityId: pr.id, before: { status: 'pending_review' }, after: { status: 'rejected', feedback: req.body.feedback }, organizationId: req.org.id });
    req.flash('success', `Rejected ${pr.ref}.`);
    res.redirect('/approvals');
  },
};
