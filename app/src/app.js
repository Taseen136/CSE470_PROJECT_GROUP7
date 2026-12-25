// Builds the Express application. server.js starts it. Order matters: each line below runs for every request.
const path = require('path');
const express = require('express');
const session = require('express-session');
const flash = require('connect-flash');
const helmet = require('helmet');
const methodOverride = require('method-override');
const layouts = require('express-ejs-layouts');
const env = require('./core/config/env');

env.requireSecrets(); // no secrets, no server

const { sequelize } = require('./core/models');
const SessionStore = require('./core/auth/sessionStore');
const { loadUser } = require('./core/middleware/auth');
const { notFound } = require('./core/services/errors');
const modules = require('./modules');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', env.trustProxy);
app.set('query parser', 'simple');
app.set('view engine', 'ejs');
app.set('views', [path.join(__dirname, 'core/views'), ...modules.viewDirs]);
app.set('layout', 'layout');
app.use(layouts);

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'],
      frameAncestors: ["'none'"], upgradeInsecureRequests: env.cookieSecure ? [] : null,
    },
  },
  strictTransportSecurity: env.cookieSecure,
}));
app.use(express.static(path.join(__dirname, 'core/public')));
app.use('/js', express.static(path.dirname(require.resolve('chart.js')))); // Chart.js from node_modules, no CDN

// Health check for monitoring tools: 200 when the database answers, 503 when it does not.
app.get('/health', async (req, res) => {
  try {
    await sequelize.authenticate();
    res.json({ status: 'ok', database: sequelize.getDialect(), uptime_seconds: Math.round(process.uptime()) });
  } catch {
    res.status(503).json({ status: 'error', database: 'unavailable' });
  }
});

app.use(express.json({ limit: '1mb' }));
app.use('/api/v1', modules.api); // JSON API for programs. It uses API keys, so it needs no session or CSRF token.

app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(methodOverride('_method'));
app.use(session({
  name: 'ps.sid', secret: env.sessionSecret, store: new SessionStore(), resave: false, saveUninitialized: false, rolling: true,
  cookie: { httpOnly: true, sameSite: 'lax', secure: env.cookieSecure, maxAge: env.sessionHours * 3600e3 },
}));
app.use(flash());
app.use(loadUser);
app.use(require('./core/middleware/viewHelpers')(modules.nav));
app.use(require('./core/middleware/csrf'));

app.use(require('./core/auth/routes'));
modules.routers.forEach((r) => app.use(r));

app.use((req, res, next) => next(notFound()));
app.use(require('./core/middleware/errorHandler'));

module.exports = { app };
