// Feature 9: approval queue
const approvals = require('../services/approvalService');
const { check } = require('../../../core/services/validate');

function feedbackFrom(body) {
  const v = check(body);
  const feedback = v.text('feedback', { label: 'Feedback', max: 1000, optional: true });
  v.done();
  return feedback;
}

module.exports = {
  async index(req, res) {
    res.render('approvals/index', { title: 'Approval Queue', ...(await approvals.overview(req.org.id)) });
  },
  async show(req, res) {
    const { pr, payload } = await approvals.open(req.org.id, Number(req.params.id));
    res.render('approvals/show', { title: `Review ${pr.ref}`, pr, payload });
  },
  async approve(req, res) {
    const r = await approvals.approve(req.actor, req.org.id, Number(req.params.id), feedbackFrom(req.body));
    if (r.released) req.flash('success', 'Approved. The prompt was sent to the AI.');
    else req.flash('error', `Not sent: ${r.reason}. The prompt is still in the queue.`);
    res.redirect('/approvals');
  },
  async reject(req, res) {
    const pr = await approvals.reject(req.actor, req.org.id, Number(req.params.id), feedbackFrom(req.body));
    req.flash('success', `Rejected ${pr.ref}.`);
    res.redirect('/approvals');
  },
};
