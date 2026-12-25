// Runs small background jobs: cleaning old data, retrying alerts, making invoices.
// Each module lists its jobs in its index.js as { name, everyMs, run }.
const timers = [];

function start(jobs) {
  for (const job of jobs) {
    let busy = false;
    const tick = async () => {
      if (busy) return; // the last run has not finished yet
      busy = true;
      try { await job.run(); } catch (e) { console.error(`Job "${job.name}" failed:`, e.message); } finally { busy = false; }
    };
    tick();
    const t = setInterval(tick, job.everyMs);
    t.unref();
    timers.push(t);
  }
}
const stop = () => timers.splice(0).forEach(clearInterval);

module.exports = { start, stop, MINUTE: 60_000, HOUR: 3600_000 };
