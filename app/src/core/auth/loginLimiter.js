// Slows down password guessing: 5 wrong tries per account and 30 per address in 15 minutes.
const WINDOW_MS = 15 * 60_000;
const failures = new Map(); // "account:…" or "ip:…" -> times of wrong tries

const recent = (key, now) => (failures.get(key) || []).filter((t) => now - t < WINDOW_MS);
const keysFor = (email, ip) => [[`account:${email}`, 5], [`ip:${ip}`, 30]];

const isBlocked = (email, ip, now = Date.now()) => keysFor(email, ip).some(([key, max]) => recent(key, now).length >= max);
function addFailure(email, ip, now = Date.now()) {
  for (const [key] of keysFor(email, ip)) failures.set(key, [...recent(key, now), now]);
}
const clear = (email) => failures.delete(`account:${email}`);
function cleanup(now = Date.now()) {
  for (const key of failures.keys()) if (!recent(key, now).length) failures.delete(key);
}

module.exports = { isBlocked, addFailure, clear, cleanup };
