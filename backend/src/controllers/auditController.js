// Feature 18: immutable governance & configuration audit trail
const { Op } = require('sequelize');
const { AuditLog } = require('../models');
const audit = require('../services/auditService');

module.exports = {
  async index(req, res) {
    const where = { organizationId: req.org.id };
    if (req.query.entityType) where.entityType = req.query.entityType;
    if (req.query.action) where.action = { [Op.like]: `%${req.query.action}%` };
    const list = await AuditLog.findAll({ where, order: [['id', 'DESC']], limit: 200 });
    const broken = await audit.verifyChain();
    res.render('pages/audit/index', { title: 'Audit Trail', list, diff: audit.diff, broken, q: req.query });
  },
};
