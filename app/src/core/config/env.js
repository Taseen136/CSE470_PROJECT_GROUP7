// Reads settings from app/.env and checks them. Every other file gets its settings from here.
const path = require('path');
const crypto = require('crypto');

const APP_DIR = path.resolve(__dirname, '../../..');
const isTest = process.env.NODE_ENV === 'test';
if (!isTest) require('dotenv').config({ path: path.join(APP_DIR, '.env'), quiet: true });

const num = (name, fallback) => {
  const n = Number(process.env[name]);
  return process.env[name] !== undefined && process.env[name] !== '' && Number.isFinite(n) ? n : fallback;
};
const flag = (name, fallback) => (process.env[name] ? process.env[name] === 'true' : fallback);

const isProduction = process.env.NODE_ENV === 'production';
const port = num('PORT', 3000);

const env = {
  APP_DIR,
  isTest,
  isProduction,
  port,
  baseUrl: (process.env.BASE_URL || `http://localhost:${port}`).replace(/\/$/, ''),
  masterKey: process.env.MASTER_KEY || '',
  sessionSecret: process.env.SESSION_SECRET || '',
  // Tests use their own database, never the real one.
  databaseUrl: isTest ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL,
  sqliteFile: path.resolve(APP_DIR, process.env.SQLITE_FILE || 'data/promptshield.sqlite'),
  logSql: flag('DB_LOG', false),
  cookieSecure: flag('COOKIE_SECURE', isProduction), // true = the login cookie is sent over HTTPS only
  trustProxy: num('TRUST_PROXY', 0), // how many reverse proxies stand in front of the app
  sessionHours: num('SESSION_HOURS', 8),
  // Private addresses that webhooks and providers may use, for example "localhost:11434". Empty = none.
  outboundAllowed: (process.env.OUTBOUND_ALLOWED_HOSTS || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean),
  keyGraceMs: num('KEY_GRACE_MS', 10_000),
  cacheTtlMs: num('CACHE_TTL_MS', 24 * 3600e3),
  vaultTtlMs: num('VAULT_TTL_MS', 3600e3),
  breakerTripFactor: num('BREAKER_TRIP_FACTOR', 1.5),
  breakerLockMs: num('BREAKER_LOCK_MS', 120_000),
  smtp: {
    host: process.env.SMTP_HOST, port: num('SMTP_PORT', 587), user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS, from: process.env.SMTP_FROM || 'alerts@promptshield.local',
  },
};

// Returns a list of problems with the two secrets. An empty list means they are fine.
function secretProblems({ masterKey, sessionSecret } = env) {
  const problems = [];
  for (const [name, value] of [['MASTER_KEY', masterKey], ['SESSION_SECRET', sessionSecret]]) {
    if (!value) problems.push(`${name} is missing`);
    else if (value.length < 32) problems.push(`${name} is too short (use 32 characters or more)`);
    else if (/change-?(this|me)/i.test(value)) problems.push(`${name} still has the example value`);
  }
  if (masterKey && masterKey === sessionSecret) problems.push('MASTER_KEY and SESSION_SECRET must be different');
  return problems;
}

// Stops the program when a secret is missing. There is no built-in default on purpose.
function requireSecrets() {
  const problems = secretProblems();
  if (problems.length) {
    const e = new Error(`PromptShield cannot start:\n  - ${problems.join('\n  - ')}\nRun "npm run setup" to create app/.env with safe random secrets.`);
    e.code = 'BAD_SECRETS';
    throw e;
  }
}

const newSecret = () => crypto.randomBytes(32).toString('hex');

module.exports = Object.assign(env, { secretProblems, requireSecrets, newSecret });
