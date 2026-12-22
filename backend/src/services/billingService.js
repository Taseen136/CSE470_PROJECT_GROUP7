// Feature 15: prepaid wallet, top-ups, per-request deductions and PDF invoices
const PDFDocument = require('pdfkit');
const { Op } = require('sequelize');
const { Organization, WalletTransaction, Invoice, Department, LedgerEntry, Plan, sequelize } = require('../models');
const alerts = require('./alertService');
const { money } = require('./util');

const costOf = (tokens, per1k) => (Number(tokens) / 1000) * Number(per1k);

async function topUp(orgId, amount, method = 'simulated-card', reference) {
  amount = Number(amount);
  if (!(amount > 0) || amount > 100000) throw Object.assign(new Error('Top-up amount must be between 0 and 100000'), { status: 400 });
  return sequelize.transaction(async (t) => {
    const org = await Organization.findByPk(orgId, { transaction: t, lock: t.LOCK?.UPDATE });
    const balanceAfter = Number(org.walletBalance) + amount;
    await org.update({ walletBalance: balanceAfter }, { transaction: t });
    return WalletTransaction.create({ organizationId: orgId, type: 'topup', amount, balanceAfter, method, reference: reference || `TOP-${Date.now()}` }, { transaction: t });
  });
}

async function hasFunds(orgId) {
  const org = await Organization.findByPk(orgId);
  return Number(org.walletBalance) > 0;
}

async function deduct(orgId, amount, reference) {
  amount = Number(amount);
  if (!amount) return null;
  const tx = await sequelize.transaction(async (t) => {
    const org = await Organization.findByPk(orgId, { transaction: t, lock: t.LOCK?.UPDATE });
    const balanceAfter = Number(org.walletBalance) - amount;
    await org.update({ walletBalance: balanceAfter }, { transaction: t });
    return { org, row: await WalletTransaction.create({ organizationId: orgId, type: 'deduction', amount, balanceAfter, reference }, { transaction: t }) };
  });
  const before = Number(tx.row.balanceAfter) + amount;
  if (before >= Number(tx.org.lowBalanceThreshold) && Number(tx.row.balanceAfter) < Number(tx.org.lowBalanceThreshold)) {
    await alerts.dispatch(orgId, 'wallet.low', { balance: money(tx.row.balanceAfter, 4) });
  }
  return tx.row;
}

// Build (or rebuild) the invoice for a YYYY-MM period
async function generateInvoice(orgId, period) {
  const org = await Organization.findByPk(orgId, { include: Plan });
  const depts = await Department.findAll({ where: { organizationId: orgId } });
  const ledger = await LedgerEntry.findAll({ where: { period, departmentId: depts.map((d) => d.id) } });
  const lines = {};
  for (const l of ledger) {
    const d = depts.find((x) => x.id === l.departmentId);
    const k = `${d.name}|${l.model || 'unknown'}`;
    lines[k] = lines[k] || { department: d.name, model: l.model || 'unknown', tokens: 0, cost: 0 };
    lines[k].tokens += l.tokens; lines[k].cost += Number(l.cost);
  }
  const [y, m] = period.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1)), end = new Date(Date.UTC(y, m, 1));
  const topups = await WalletTransaction.sum('amount', { where: { organizationId: orgId, type: 'topup', createdAt: { [Op.gte]: start, [Op.lt]: end } } }) || 0;
  const usageCost = Object.values(lines).reduce((a, l) => a + l.cost, 0);
  const planFee = Number(org.Plan?.monthlyPrice || 0);
  const data = { organizationId: orgId, period, planFee, usageCost, topups, totalTokens: Object.values(lines).reduce((a, l) => a + l.tokens, 0),
    total: Number((planFee + usageCost).toFixed(2)), lines: Object.values(lines) };
  const existing = await Invoice.findOne({ where: { organizationId: orgId, period } });
  if (existing) return existing.update(data);
  return Invoice.create({ ...data, number: `INV-${org.slug.toUpperCase()}-${period.replace('-', '')}` });
}

// Streams a formatted PDF invoice into `out` (an HTTP response or file stream)
async function invoicePdf(invoice, out) {
  const org = await Organization.findByPk(invoice.organizationId, { include: Plan });
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  doc.pipe(out);
  doc.fontSize(22).fillColor('#4f46e5').text('PromptShield', { continued: true }).fillColor('#111').fontSize(12).text('   Invoice', { align: 'left' });
  doc.moveDown().fontSize(10).fillColor('#444')
    .text(`Invoice No: ${invoice.number}`).text(`Billing period: ${invoice.period}`).text(`Issued: ${new Date().toISOString().slice(0, 10)}`)
    .moveDown().fillColor('#111').text(`Bill to: ${org.name}`).text(org.contactEmail || '').text(`Plan: ${org.Plan?.name || 'None'}`);
  doc.moveDown();
  const cols = [50, 210, 360, 460];
  const row = (vals, bold) => {
    const y = doc.y;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica');
    vals.forEach((v, i) => doc.text(String(v), cols[i], y, { width: i === 0 ? 150 : 100, align: i >= 2 ? 'right' : 'left' }));
    doc.moveDown(0.4);
  };
  row(['Department', 'Model', 'Tokens', 'Cost (USD)'], true);
  doc.moveTo(50, doc.y).lineTo(545, doc.y).stroke();
  doc.moveDown(0.3);
  for (const l of invoice.lines || []) row([l.department, l.model, l.tokens.toLocaleString(), money(l.cost, 4)]);
  doc.moveDown().moveTo(50, doc.y).lineTo(545, doc.y).stroke().moveDown(0.5);
  row(['Subscription fee', '', '', money(invoice.planFee)], false);
  row(['Usage', '', Number(invoice.totalTokens).toLocaleString(), money(invoice.usageCost, 4)], false);
  row(['Total due', '', '', money(invoice.total)], true);
  doc.moveDown().font('Helvetica').fontSize(9).fillColor('#666')
    .text(`Prepaid top-ups received this period: USD ${money(invoice.topups)}. Usage is deducted from the prepaid wallet per request.`, 50);
  doc.end();
}

module.exports = { costOf, topUp, deduct, hasFunds, generateInvoice, invoicePdf };
