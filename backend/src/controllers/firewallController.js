// Feature 6: heuristic jailbreak firewall – rule catalogue and per-department thresholds
const { Department } = require('../models');
const firewall = require('../services/firewallService');
const audit = require('../services/auditService');

module.exports = {
  async index(req, res) {
    const depts = await Department.findAll({ where: { organizationId: req.org.id }, order: [['name', 'ASC']] });
    const test = req.query.text ? firewall.evaluate(req.query.text.split(/\n---\n/).map((c) => ({ role: 'user', content: c }))) : null;
    res.render('pages/firewall/index', { title: 'Jailbreak & System-Override Firewall', rules: firewall.RULES, depts, test, text: req.query.text || '' });
  },
  async thresholds(req, res) {
    const d = await Department.findOne({ where: { id: req.params.deptId, organizationId: req.org.id } });
    const before = d.get({ plain: true });
    const hitl = Number(req.body.hitlThreshold), block = Number(req.body.blockThreshold);
    if (!(hitl >= 0 && block <= 100 && hitl < block)) { req.flash('error', 'Review threshold must be lower than block threshold (0-100).'); return res.redirect('/firewall'); }
    await d.update({ hitlThreshold: hitl, blockThreshold: block });
    await audit.record({ actor: req.actor, action: 'firewall.thresholds', entityType: 'Department', entityId: d.id, before, after: d, organizationId: req.org.id });
    req.flash('success', `Thresholds for ${d.name} saved.`);
    res.redirect('/firewall');
  },
};
