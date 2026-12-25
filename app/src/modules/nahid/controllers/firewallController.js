// Feature 6: firewall rules, quick test and limits for each department
const { Department } = require('../../../core/models');
const firewall = require('../services/firewallService');
const threat = require('../services/threatService');
const { check } = require('../../../core/services/validate');
const { byName } = require('../../../core/services/util');

async function page(req, res, text) {
  const depts = await Department.findAll({ where: { organizationId: req.org.id }, order: byName });
  const messages = (text || '').split(/\r?\n---\r?\n/).filter((t) => t.trim()).map((content) => ({ role: 'user', content }));
  res.render('firewall/index', { title: 'Jailbreak & System-Override Firewall', rules: firewall.RULES, depts, test: messages.length ? firewall.evaluate(messages) : null, text: text || '' });
}

module.exports = {
  index: (req, res) => page(req, res),
  // POST, so the tested text does not end up in address logs.
  test(req, res) {
    const v = check(req.body);
    const text = v.text('text', { label: 'Text', max: 20000 });
    v.done();
    return page(req, res, text);
  },
  async thresholds(req, res) {
    const v = check(req.body);
    const limits = { hitlThreshold: v.int('hitlThreshold', { label: 'Review score', max: 100 }), blockThreshold: v.int('blockThreshold', { label: 'Block score', max: 100 }) };
    v.done();
    const d = await threat.setThresholds(req.actor, req.org.id, Number(req.params.deptId), limits);
    req.flash('success', `Limits for ${d.name} saved.`);
    res.redirect('/firewall');
  },
};
