// Draws the charts of the dashboard (feature 20). The page puts the numbers in a JSON block.
(() => {
  const data = JSON.parse(document.getElementById('dashboard-data').textContent);
  const COLORS = ['#6366f1', '#06b6d4', '#f59e0b', '#ef4444', '#10b981', '#8b5cf6', '#ec4899', '#64748b'];
  const noLegend = { plugins: { legend: { display: false } } };
  const draw = (id, config) => new window.Chart(document.getElementById(id), config);
  window.Chart.defaults.maintainAspectRatio = false;

  draw('spend', {
    type: 'bar', options: noLegend,
    data: { labels: data.spendByDept.map((d) => d.name), datasets: [{ label: 'USD', data: data.spendByDept.map((d) => d.cost.toFixed(4)), backgroundColor: COLORS[0] }] },
  });

  const days = Object.keys(data.byDay).sort();
  draw('daily', {
    data: {
      labels: days,
      datasets: [
        { type: 'line', label: 'Spend (USD)', data: days.map((k) => data.byDay[k].cost.toFixed(4)), borderColor: COLORS[0], yAxisID: 'y' },
        { type: 'bar', label: 'Blocked', data: days.map((k) => data.byDay[k].blocked), backgroundColor: COLORS[3], yAxisID: 'y1' },
      ],
    },
    options: { scales: { y: { position: 'left' }, y1: { position: 'right', grid: { drawOnChartArea: false }, ticks: { precision: 0 } } } },
  });

  const categories = Object.keys(data.attacks);
  if (categories.length) draw('attacks', { type: 'doughnut', data: { labels: categories, datasets: [{ data: Object.values(data.attacks), backgroundColor: COLORS }] } });

  const { p50, p90, p95, p99 } = data.latency;
  draw('latency', { type: 'bar', options: noLegend, data: { labels: ['p50', 'p90', 'p95', 'p99'], datasets: [{ label: 'ms', data: [p50, p90, p95, p99], backgroundColor: COLORS[1] }] } });
})();
