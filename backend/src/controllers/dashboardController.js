// Feature 20: executive FinOps & threat telemetry dashboard
const analytics = require('../services/analyticsService');

module.exports = {
  async index(req, res) {
    if (!req.org) return res.redirect('/orgs');
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    const data = await analytics.overview(req.org.id, days);
    res.render('pages/dashboard', { title: 'Executive Dashboard', d: data });
  },
  async json(req, res) {
    res.json(await analytics.overview(req.org.id, Number(req.query.days) || 30));
  },
};
