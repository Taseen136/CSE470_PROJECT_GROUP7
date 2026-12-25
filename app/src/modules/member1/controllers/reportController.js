// Feature 19: compliance report as a page, CSV and PDF
const { Department } = require('../../../core/models');
const reports = require('../services/reportService');
const { SEVERITIES } = require('../../member3/services/incidentService');
const { check } = require('../../../core/services/validate');
const { byName } = require('../../../core/services/util');

function build(req) {
  const v = check(req.query);
  const filter = {
    from: v.date('from', { label: 'From' }), to: v.date('to', { label: 'To' }),
    departmentId: v.id('departmentId', { label: 'Department', optional: true }), severity: v.oneOf('severity', SEVERITIES, { label: 'Severity', optional: true }),
  };
  if (filter.from && filter.to && filter.from > filter.to) v.fail('"From" must be before "To".');
  v.done();
  return reports.build(req.org.id, filter);
}
const download = (req, res, type, ext) => res.set({ 'content-type': type, 'content-disposition': `attachment; filename="compliance-${req.org.slug}.${ext}"` });

module.exports = {
  async index(req, res) {
    const r = await build(req);
    const depts = await Department.findAll({ where: { organizationId: req.org.id }, order: byName });
    const query = new URLSearchParams(Object.entries(req.query).filter(([, x]) => typeof x === 'string' && x)).toString();
    res.render('reports/index', { title: 'Compliance Reports', depts, r, q: req.query, query, SEVERITIES });
  },
  async csv(req, res) {
    const r = await build(req);
    download(req, res, 'text/csv; charset=utf-8', 'csv').send(reports.toCsv(r));
  },
  async pdf(req, res) {
    const r = await build(req);
    reports.toPdf(r, download(req, res, 'application/pdf', 'pdf'));
  },
};
