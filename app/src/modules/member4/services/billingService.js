// Feature 15: prepaid wallet, top-ups, a cost for each request, and monthly PDF invoices
const PDFDocument = require('pdfkit');
const { Op } = require('sequelize');
const { Organization, WalletTransaction, Invoice, Department, LedgerEntry, Plan, inTransaction } = require('../../../core/models');
const { badRequest } = require('../../../core/services/errors');
const { money, period, previousPeriod } = require('../../../core/services/util');
const { randomToken } = require('../../../core/services/crypto');
const audit = require('../../member1/services/auditService');
const alerts = require('./alertService');

const METHODS = ['simulated-card', 'simulated-bank'];
const costOf = (tokens, per1k) => (Number(tokens) / 1000) * Number(per1k);

// Changes the balance and writes the matching wallet row together. The organization row is locked meanwhile.
function move(organizationId, change, row) {
  return inTransaction(async (t) => {
    const org = await Organization.findByPk(organizationId, { transaction: t, lock: t.LOCK.UPDATE });
    const before = Number(org.walletBalance);
    const balanceAfter = Number((before + change).toFixed(6));
    await org.update({ walletBalance: balanceAfter }, { transaction: t });
    const tx = await WalletTransaction.create({ organizationId, amount: Math.abs(change), balanceAfter, ...row }, { transaction: t });
    return { org, before, after: balanceAfter, tx };
  });
}

async function topUp(actor, organizationId, amount, method = METHODS[0]) {
  if (!(amount >= 1 && amount <= 100000)) throw badRequest('The amount must be between 1 and 100000.');
  const m = await move(organizationId, Number(amount.toFixed(2)), { type: 'topup', method, reference: `TOP-${randomToken(6)}` });
  await audit.record({ actor, action: 'wallet.topup', entityType: 'Organization', entityId: organizationId, before: { walletBalance: m.before }, after: { walletBalance: m.after }, organizationId });
  return m.tx;
}

const hasFunds = async (organizationId) => Number((await Organization.findByPk(organizationId)).walletBalance) > 0;

async function deduct(organizationId, amount, reference) {
  const m = await move(organizationId, -Number(amount), { type: 'deduction', reference });
  const limit = Number(m.org.lowBalanceThreshold);
  if (m.before >= limit && m.after < limit) await alerts.dispatch(organizationId, 'wallet.low', { balance: money(m.after, 4) });
  return m.tx;
}

const monthRange = (p) => {
  const [y, m] = p.split('-').map(Number);
  return { [Op.gte]: new Date(Date.UTC(y, m - 1, 1)), [Op.lt]: new Date(Date.UTC(y, m, 1)) };
};

// Makes the invoice of a month, or updates it when it exists.
async function generateInvoice(organizationId, month) {
  if (month > period()) throw badRequest('This month has not started yet.');
  const org = await Organization.findByPk(organizationId, { include: Plan });
  const depts = new Map((await Department.findAll({ where: { organizationId } })).map((d) => [d.id, d.name]));
  const lines = {};
  for (const l of await LedgerEntry.findAll({ where: { period: month, departmentId: [...depts.keys()] }, raw: true })) {
    const key = `${l.departmentId}|${l.model}`;
    lines[key] = lines[key] || { department: depts.get(l.departmentId), model: l.model || 'unknown', tokens: 0, cost: 0 };
    lines[key].tokens += l.tokens;
    lines[key].cost += Number(l.cost);
  }
  const rows = Object.values(lines);
  const usageCost = rows.reduce((sum, l) => sum + l.cost, 0);
  const planFee = Number(org.Plan?.monthlyPrice || 0);
  const topups = await WalletTransaction.sum('amount', { where: { organizationId, type: 'topup', createdAt: monthRange(month) } }) || 0;
  const data = { planFee, usageCost, topups, lines: rows, totalTokens: rows.reduce((sum, l) => sum + l.tokens, 0), total: Number((planFee + usageCost).toFixed(2)) };
  const existing = await Invoice.findOne({ where: { organizationId, period: month } });
  if (existing) return existing.update(data);
  return Invoice.create({ ...data, organizationId, period: month, number: `INV-${org.slug.toUpperCase()}-${month.replace('-', '')}` });
}

// Background job: after a month ends, every organization gets its invoice without a click.
async function invoiceLastMonth(now = new Date()) {
  const month = previousPeriod(now);
  const monthEnd = monthRange(month)[Op.lt];
  let made = 0;
  for (const org of await Organization.findAll({ where: { createdAt: { [Op.lt]: monthEnd } } })) {
    if (await Invoice.count({ where: { organizationId: org.id, period: month } })) continue;
    const invoice = await generateInvoice(org.id, month);
    await audit.record({ actor: 'system', action: 'invoice.auto_create', entityType: 'Invoice', entityId: invoice.id, after: { number: invoice.number, total: invoice.total }, organizationId: org.id });
    made += 1;
  }
  return made;
}

async function overview(organizationId) {
  const org = await Organization.findByPk(organizationId);
  return {
    org, isLow: Number(org.walletBalance) < Number(org.lowBalanceThreshold), currentPeriod: period(), METHODS,
    txs: await WalletTransaction.findAll({ where: { organizationId }, order: [['id', 'DESC']], limit: 100 }),
    invoices: await Invoice.findAll({ where: { organizationId }, order: [['period', 'DESC']] }),
  };
}

// Streams a formatted PDF invoice into `out` (an HTTP response or file stream)
async function invoicePdf(invoice, out) {
  const org = await Organization.findByPk(invoice.organizationId, { include: Plan });
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  doc.pipe(out);
  doc.fontSize(22).fillColor('#4f46e5').text('PromptShield', { continued: true }).fillColor('#111').fontSize(12).text('   Invoice', { align: 'left' });
  doc.moveDown().fontSize(10).fillColor('#444')
    .text(`Invoice No: ${invoice.number}`).text(`Billing period: ${invoice.period}`).text(`Issued: ${invoice.updatedAt.toISOString().slice(0, 10)}`)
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

module.exports = { METHODS, costOf, topUp, deduct, hasFunds, generateInvoice, invoiceLastMonth, overview, invoicePdf };
