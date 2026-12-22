// Feature 15: prepaid wallet, top-up & automated PDF invoicing
const { WalletTransaction, Invoice, Organization } = require('../models');
const billing = require('../services/billingService');
const audit = require('../services/auditService');
const { period } = require('../services/util');

module.exports = {
  async index(req, res) {
    const org = await Organization.findByPk(req.org.id);
    const txs = await WalletTransaction.findAll({ where: { organizationId: org.id }, order: [['createdAt', 'DESC']], limit: 100 });
    const invoices = await Invoice.findAll({ where: { organizationId: org.id }, order: [['period', 'DESC']] });
    res.render('pages/wallet/index', { title: 'Wallet & Invoices', org, txs, invoices, currentPeriod: period() });
  },
  async topUp(req, res) {
    const before = { walletBalance: req.org.walletBalance };
    try {
      const tx = await billing.topUp(req.org.id, req.body.amount, req.body.method || 'simulated-card');
      await audit.record({ actor: req.actor, action: 'wallet.topup', entityType: 'Organization', entityId: req.org.id, before, after: { walletBalance: tx.balanceAfter }, organizationId: req.org.id });
      req.flash('success', `Added USD ${Number(req.body.amount).toFixed(2)}. New balance USD ${Number(tx.balanceAfter).toFixed(2)}.`);
    } catch (e) { req.flash('error', e.message); }
    res.redirect('/wallet');
  },
  async generate(req, res) {
    const p = /^\d{4}-\d{2}$/.test(req.body.period || '') ? req.body.period : period();
    const inv = await billing.generateInvoice(req.org.id, p);
    req.flash('success', `Invoice ${inv.number} generated.`);
    res.redirect('/wallet');
  },
  async pdf(req, res) {
    const inv = await Invoice.findOne({ where: { id: req.params.id, organizationId: req.org.id } });
    if (!inv) return res.redirect('/wallet');
    res.setHeader('content-type', 'application/pdf');
    res.setHeader('content-disposition', `attachment; filename="${inv.number}.pdf"`);
    await billing.invoicePdf(inv, res);
  },
};
