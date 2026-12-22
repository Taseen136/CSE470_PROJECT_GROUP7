// Express application (no listen here – see server.js). Pages are rendered with views from the frontend package.
require('./config/database'); // loads backend/.env
const express = require('express');
const session = require('express-session');
const flash = require('connect-flash');
const methodOverride = require('method-override');
const layouts = require('express-ejs-layouts');
const frontend = require('@promptshield/frontend');

const app = express();
app.set('view engine', 'ejs');
app.set('views', frontend.viewsDir);
app.use(layouts);
app.set('layout', 'layout');
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(methodOverride('_method'));
app.use(express.static(frontend.publicDir));
app.use('/js', express.static(frontend.chartJsDir)); // Chart.js served locally (no CDN)

// Machine-to-machine gateway API (Features 3, 4, 5, 6, 7, 9, 16) – no sessions
app.use('/api/v1', require('./routes/api'));

app.use(session({ secret: process.env.SESSION_SECRET || 'dev-secret', resave: false, saveUninitialized: false }));
app.use(flash());
app.use(require('./middleware/context'));
app.use('/', require('./routes/web'));

app.use((req, res) => res.status(404).render('pages/error', { title: 'Not found', message: 'Page not found' }));
app.use((err, req, res, _next) => {
  console.error(err);
  if (req.originalUrl.startsWith('/api/')) return res.status(err.status || 500).json({ error: err.message });
  if (req.flash && req.get('referer') && (err.status === 400 || err.name?.startsWith('Sequelize'))) {
    req.flash('error', err.errors?.map((e) => e.message).join(', ') || err.message);
    return res.redirect(req.get('referer'));
  }
  res.status(err.status || 500).render('pages/error', { title: 'Error', message: err.message });
});

module.exports = { app };
