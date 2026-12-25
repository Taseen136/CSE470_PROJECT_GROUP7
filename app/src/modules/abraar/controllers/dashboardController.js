// Feature 20: dashboard as a page and as JSON
const analytics = require('../services/analyticsService');
const { badRequest } = require('../../../core/services/errors');

const RANGES = [7, 30, 90];
function daysFrom(req) {
  const days = req.query.days === undefined ? 30 : Number(req.query.days);
  if (!RANGES.includes(days)) throw badRequest(`Days must be one of: ${RANGES.join(', ')}.`);
  return days;
}

module.exports = {
  async index(req, res) {
    res.render('dashboard/index', { title: 'Executive Dashboard', RANGES, d: await analytics.overview(req.org, daysFrom(req)) });
  },
  async json(req, res) {
    res.json(await analytics.overview(req.org, daysFrom(req)));
  },
};
