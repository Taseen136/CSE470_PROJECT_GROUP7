// Gateway JSON API. Authenticate with "Authorization: Bearer psk_..." (an ephemeral key from /keys).
const router = require('express').Router();
const h = require('../middleware/asyncHandler');
const keys = require('../controllers/keyController');
const gw = require('../controllers/gatewayController');

router.post('/keys/refresh', h(keys.apiRefresh));     // Feature 3: rolling refresh heartbeat
router.post('/chat', h(gw.apiChat));                  // Features 4-7, 9, 16: proxied completion
router.get('/requests/:ref', h(gw.apiStatus));        // Feature 9: poll a held request
router.get('/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));
module.exports = router;
