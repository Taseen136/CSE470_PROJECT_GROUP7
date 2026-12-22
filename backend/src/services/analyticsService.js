// Feature 20: executive FinOps & threat telemetry aggregates
const { Op } = require('sequelize');
const { Department, PromptRequest, CacheEntry, Incident, Organization } = require('../models');
const { percentile } = require('./util');

async function overview(orgId, days = 30) {
  const since = new Date(Date.now() - days * 86400e3);
  const org = await Organization.findByPk(orgId);
  const depts = await Department.findAll({ where: { organizationId: orgId } });
  const ids = depts.map((d) => d.id);
  const reqs = await PromptRequest.findAll({ where: { departmentId: ids, createdAt: { [Op.gte]: since } }, order: [['createdAt', 'ASC']] });

  const spendByDept = depts.map((d) => {
    const r = reqs.filter((x) => x.departmentId === d.id);
    return { name: d.name, cost: r.reduce((a, x) => a + Number(x.cost), 0), tokens: r.reduce((a, x) => a + x.promptTokens + x.completionTokens, 0),
      budget: d.monthlyTokenBudget, used: d.tokensUsed, suspended: d.suspended };
  });

  const byDay = {};
  for (const r of reqs) {
    const k = new Date(r.createdAt).toISOString().slice(0, 10);
    byDay[k] = byDay[k] || { cost: 0, requests: 0, blocked: 0 };
    byDay[k].cost += Number(r.cost); byDay[k].requests += 1; if (r.status === 'blocked') byDay[k].blocked += 1;
  }

  const attacks = {};
  for (const r of reqs.filter((x) => x.threatCategory && ['blocked', 'pending_review', 'rejected', 'rate_limited'].includes(x.status))) {
    attacks[r.threatCategory] = (attacks[r.threatCategory] || 0) + 1;
  }

  const lat = reqs.filter((r) => r.latencyMs > 0 && !r.cacheHit).map((r) => r.latencyMs);
  const cacheRows = await CacheEntry.findAll({ where: { organizationId: orgId } });
  const hits = reqs.filter((r) => r.cacheHit).length;
  const served = reqs.filter((r) => ['completed', 'approved'].includes(r.status)).length;
  const recentThreats = reqs.filter((r) => r.threatScore >= 40).slice(-10).reverse();
  const openIncidents = await Incident.count({ where: { organizationId: orgId, status: ['Open', 'Investigating'] } });

  return {
    org, days,
    totals: {
      requests: reqs.length, cost: reqs.reduce((a, r) => a + Number(r.cost), 0),
      tokens: reqs.reduce((a, r) => a + r.promptTokens + r.completionTokens, 0),
      blocked: reqs.filter((r) => r.status === 'blocked').length, pending: reqs.filter((r) => r.status === 'pending_review').length,
      piiRedactions: reqs.reduce((a, r) => a + r.piiRedactions, 0), openIncidents,
      cacheHitRate: served ? hits / served : 0,
      cacheSavings: cacheRows.reduce((a, c) => a + Number(c.costSaved), 0),
      failovers: reqs.reduce((a, r) => a + r.failoverCount, 0),
    },
    latency: { p50: percentile(lat, 50), p90: percentile(lat, 90), p95: percentile(lat, 95), p99: percentile(lat, 99) },
    spendByDept, byDay, attacks, recentThreats,
  };
}

module.exports = { overview };
