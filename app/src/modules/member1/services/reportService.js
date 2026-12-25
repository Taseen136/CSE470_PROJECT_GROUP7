// Feature 19: compliance & redaction report exporter (CSV + PDF)
const PDFDocument = require('pdfkit');
const { Op } = require('sequelize');
const { Department, PromptRequest, Incident, Organization } = require('../../../core/models');

const DAY_MS = 86400e3;
const day = (d) => d.toISOString().slice(0, 10);

// from and to are dates (both days are included). Without them the report covers the last 30 days.
async function build(organizationId, { from, to, departmentId, severity } = {}) {
  const lastDay = to || new Date(`${day(new Date())}T00:00:00Z`);
  const start = from || new Date(lastDay.getTime() - 30 * DAY_MS);
  const range = { [Op.gte]: start, [Op.lt]: new Date(lastDay.getTime() + DAY_MS) };
  const depts = await Department.findAll({ where: { organizationId, ...(departmentId ? { id: departmentId } : {}) }, order: [['name', 'ASC']] });
  const ids = depts.map((d) => d.id);
  const incidents = await Incident.findAll({ where: { organizationId, departmentId: ids, createdAt: range, ...(severity ? { severity } : {}) }, include: Department, order: [['createdAt', 'DESC']] });
  const reqs = await PromptRequest.findAll({ where: { departmentId: ids, createdAt: range }, attributes: ['departmentId', 'status', 'piiRedactions', 'promptTokens', 'completionTokens', 'cost'], raw: true });
  const usage = depts.map((d) => {
    const r = reqs.filter((x) => x.departmentId === d.id);
    const sum = (f) => r.reduce((a, x) => a + Number(f(x)), 0);
    return {
      department: d.name, requests: r.length, blocked: r.filter((x) => x.status === 'blocked').length,
      reviewed: r.filter((x) => ['approved', 'rejected'].includes(x.status)).length,
      piiRedactions: sum((x) => x.piiRedactions), tokens: sum((x) => x.promptTokens + x.completionTokens), cost: sum((x) => x.cost),
    };
  });
  return { org: await Organization.findByPk(organizationId), start, end: lastDay, incidents, usage };
}

const csvCell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stops formulas from running in Excel
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function toCsv(r) {
  const lines = ['# Departmental usage', 'department,requests,blocked,reviewed,pii_redactions,tokens,cost_usd'];
  for (const u of r.usage) lines.push([u.department, u.requests, u.blocked, u.reviewed, u.piiRedactions, u.tokens, u.cost.toFixed(4)].map(csvCell).join(','));
  lines.push('', '# Security incidents', 'id,created_at,department,severity,category,threat_score,status,title');
  for (const i of r.incidents) lines.push([i.id, i.createdAt.toISOString(), i.Department?.name, i.severity, i.category, i.threatScore, i.status, i.title].map(csvCell).join(','));
  return lines.join('\n');
}

function toPdf(r, out) {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  doc.pipe(out);
  doc.fontSize(20).fillColor('#4f46e5').text('PromptShield Compliance Report').fillColor('#111');
  doc.fontSize(10).text(`${r.org.name}  |  ${r.start.toISOString().slice(0, 10)} to ${r.end.toISOString().slice(0, 10)}  |  generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`);
  const tot = r.usage.reduce((a, u) => ({ req: a.req + u.requests, blk: a.blk + u.blocked, pii: a.pii + u.piiRedactions, cost: a.cost + u.cost }), { req: 0, blk: 0, pii: 0, cost: 0 });
  doc.moveDown().fontSize(13).text('Executive summary').fontSize(10)
    .text(`Requests processed: ${tot.req}`).text(`Requests blocked: ${tot.blk}`).text(`PII values redacted: ${tot.pii}`)
    .text(`Security incidents: ${r.incidents.length} (${r.incidents.filter((i) => ['Open', 'Investigating'].includes(i.status)).length} still open)`)
    .text(`AI spend: USD ${tot.cost.toFixed(2)}`);
  doc.moveDown().fontSize(13).text('Departmental usage').fontSize(9);
  for (const u of r.usage) doc.text(`${u.department}: ${u.requests} requests, ${u.blocked} blocked, ${u.reviewed} reviewed, ${u.piiRedactions} PII redactions, ${u.tokens} tokens, USD ${u.cost.toFixed(4)}`);
  doc.moveDown().fontSize(13).text('Security incidents').fontSize(9);
  if (!r.incidents.length) doc.text('None in this period.');
  for (const i of r.incidents.slice(0, 200)) doc.text(`#${i.id}  ${i.createdAt.toISOString().slice(0, 10)}  [${i.severity.toUpperCase()}] ${i.status}  score ${i.threatScore}  ${i.Department?.name || ''}: ${i.title}`);
  doc.end();
}

module.exports = { build, toCsv, toPdf };
