// Feature 15: wallet and invoices
const { Invoice } = require('../../../core/models');
const billing = require('../services/billingService');
const { check } = require('../../../core/services/validate');
const { findOr404 } = require('../../../core/services/errors');
const { period, money } = require('../../../core/services/util');

module.exports = {
  async index(req, res) {
    res.render('wallet/index', { title: 'Wallet & Invoices', ...(await billing.overview(req.org.id)) });
  },
  async topUp(req, res) {
    const v = check(req.body);
    const amount = v.number('amount', { label: 'Amount', min: 1, max: 100000 });
    const method = v.oneOf('method', billing.METHODS, { label: 'Method', fallback: billing.METHODS[0] });
    v.done();
    const tx = await billing.topUp(req.actor, req.org.id, amount, method);
    req.flash('success', `Added $${money(tx.amount)}. New balance: $${money(tx.balanceAfter)}.`);
    res.redirect('/wallet');
  },
  async generate(req, res) {
    const v = check(req.body);
    const month = v.month('period', { label: 'Month', fallback: period() });
    v.done();
    const invoice = await billing.generateInvoice(req.org.id, month);
    req.flash('success', `Invoice ${invoice.number} is ready.`);
    res.redirect('/wallet');
  },
  async pdf(req, res) {
    const invoice = await findOr404(Invoice, { id: Number(req.params.id), organizationId: req.org.id });
    res.set({ 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${invoice.number}.pdf"` });
    await billing.invoicePdf(invoice, res);
  },
};
