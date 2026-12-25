// Feature 18: audit trail
const audit = require('../services/auditService');
const { check } = require('../../../core/services/validate');

module.exports = {
  async index(req, res) {
    const v = check(req.query);
    const filter = { entityType: v.oneOf('entityType', audit.ENTITY_TYPES, { label: 'Entity', optional: true }), action: v.text('action', { label: 'Action', max: 100, optional: true }) };
    v.done();
    const [list, broken] = [await audit.list(req.org.id, filter), await audit.verifyChain()];
    res.render('audit/index', { title: 'Audit Trail', list, broken, entityTypes: audit.ENTITY_TYPES, q: req.query });
  },
};
