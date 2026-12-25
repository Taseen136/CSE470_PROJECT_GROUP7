// Feature 11: sandbox page
const sandbox = require('../services/sandboxService');
const { departmentsFor } = require('../../../core/middleware/auth');
const { check } = require('../../../core/services/validate');
const { badRequest } = require('../../../core/services/errors');

async function page(req, res, input, result) {
  res.render('sandbox/index', {
    title: 'Policy Dry-Run & Red-Team Sandbox', depts: await departmentsFor(req), rules: await sandbox.testableRules(req.org.id), samples: sandbox.SAMPLES, input, result,
  });
}

module.exports = {
  index: (req, res) => page(req, res, { ruleIds: [] }, null),
  async run(req, res) {
    const v = check(req.body);
    const input = {
      departmentId: v.id('departmentId', { label: 'Department' }), text: v.text('text', { label: 'Prompt', max: 100000 }),
      system: v.text('system', { label: 'System message', max: 20000, optional: true }), ruleIds: v.ids('ruleIds', { label: 'Rule' }), includeDrafts: v.bool('includeDrafts'),
    };
    v.done();
    const dept = (await departmentsFor(req)).find((d) => d.id === input.departmentId);
    if (!dept) throw badRequest('Unknown department.');
    const messages = input.text.split(/\r?\n---\r?\n/).filter((t) => t.trim()).map((t) => ({ role: 'user', content: t.trim() }));
    if (input.system) messages.unshift({ role: 'system', content: input.system });
    await page(req, res, input, await sandbox.run(dept, messages, input));
  },
};
