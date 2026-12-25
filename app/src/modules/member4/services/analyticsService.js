// Feature 20: numbers for the dashboard
const { Op } = require('sequelize');
const { Department, PromptRequest, CacheEntry, Incident } = require('../../../core/models');
const { percentile, percent } = require('../../../core/services/util');
const { rollPeriod } = require('./quotaService');

const COLUMNS = ['id', 'ref', 'departmentId', 'status', 'cost', 'promptTokens', 'completionTokens', 'threatScore', 'threatCategory', 'latencyMs', 'cacheHit', 'piiRedactions', 'failoverCount', 'createdAt'];
const ATTACK_STATUSES = ['blocked', 'pending_review', 'rejected', 'rate_limited'];
const sum = (rows, f) => rows.reduce((a, r) => a + Number(f(r)), 0);
const tokensOf = (r) => r.promptTokens + r.completionTokens;

async function overview(org, days = 30) {
  const depts = await Department.findAll({ where: { organizationId: org.id }, order: [['name', 'ASC']] });
  for (const d of depts) await rollPeriod(d);
  const reqs = await PromptRequest.findAll({
    where: { departmentId: depts.map((d) => d.id), createdAt: { [Op.gte]: new Date(Date.now() - days * 86400e3) } }, attributes: COLUMNS, order: [['id', 'ASC']],
  });

  const byDay = {};
  const attacks = {};
  for (const r of reqs) {
    const day = r.createdAt.toISOString().slice(0, 10);
    byDay[day] = byDay[day] || { cost: 0, requests: 0, blocked: 0 };
    byDay[day].cost += Number(r.cost);
    byDay[day].requests += 1;
    if (r.status === 'blocked') byDay[day].blocked += 1;
    if (r.threatCategory && ATTACK_STATUSES.includes(r.status)) attacks[r.threatCategory] = (attacks[r.threatCategory] || 0) + 1;
  }

  const answered = reqs.filter((r) => ['completed', 'approved'].includes(r.status));
  const latencies = answered.filter((r) => !r.cacheHit).map((r) => r.latencyMs);
  return {
    orgName: org.name, days,
    totals: {
      requests: reqs.length, cost: sum(reqs, (r) => r.cost), tokens: sum(reqs, tokensOf), blocked: reqs.filter((r) => r.status === 'blocked').length,
      pending: reqs.filter((r) => r.status === 'pending_review').length, piiRedactions: sum(reqs, (r) => r.piiRedactions), failovers: sum(reqs, (r) => r.failoverCount),
      openIncidents: await Incident.count({ where: { organizationId: org.id, status: ['Open', 'Investigating'] } }),
      cacheHitPercent: answered.length ? percent(answered.filter((r) => r.cacheHit).length, answered.length) : 0,
      cacheSavings: Number(await CacheEntry.sum('costSaved', { where: { organizationId: org.id } }) || 0),
    },
    latency: { p50: percentile(latencies, 50), p90: percentile(latencies, 90), p95: percentile(latencies, 95), p99: percentile(latencies, 99) },
    spendByDept: depts.map((d) => {
      const own = reqs.filter((r) => r.departmentId === d.id);
      return { name: d.name, cost: sum(own, (r) => r.cost), tokens: sum(own, tokensOf), usedPercent: percent(d.tokensUsed, d.monthlyTokenBudget), suspended: d.suspended };
    }),
    byDay, attacks,
    recentThreats: reqs.filter((r) => r.threatScore >= 40).slice(-10).reverse()
      .map((r) => ({ ref: r.ref, createdAt: r.createdAt, threatCategory: r.threatCategory, threatScore: r.threatScore, status: r.status })),
  };
}

module.exports = { overview };
