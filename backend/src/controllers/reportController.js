// Feature 19: regulatory compliance & redaction report exporter
const { Department } = require('../models');
const reports = require('../services/reportService');

module.exports = {
  async index(req, res) {
    const depts = await Department.findAll({ where: { organizationId: req.org.id } });
    const r = await reports.build(req.org.id, req.query);
    res.render('pages/reports/index', { title: 'Compliance Reports', depts, r, q: req.query });
  },
  async csv(req, res) {
    const r = await reports.build(req.org.id, req.query);
    res.setHeader('content-type', 'text/csv');
    res.setHeader('content-disposition', `attachment; filename="compliance-${req.org.slug}.csv"`);
    res.send(reports.toCsv(r));
  },
  async pdf(req, res) {
    const r = await reports.build(req.org.id, req.query);
    res.setHeader('content-type', 'application/pdf');
    res.setHeader('content-disposition', `attachment; filename="compliance-${req.org.slug}.pdf"`);
    reports.toPdf(r, res);
  },
};
