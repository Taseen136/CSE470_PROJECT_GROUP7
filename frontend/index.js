// The frontend package: server-rendered EJS views, Tailwind styles and static assets.
// The backend imports these paths to render pages; no frontend code runs on its own.
const path = require('path');

module.exports = {
  viewsDir: path.join(__dirname, 'views'),
  publicDir: path.join(__dirname, 'public'),
  chartJsDir: path.dirname(require.resolve('chart.js')), // node_modules/chart.js/dist
};
