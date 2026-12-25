// Gateway JSON API. Programs send "Authorization: Bearer psk_..." with a key from the Keys page.
const router = require('express').Router();
const h = require('../../../core/middleware/asyncHandler');
const keys = require('../controllers/keyController');
const gateway = require('../controllers/gatewayController');

router.post('/keys/refresh', h(keys.apiRefresh)); // F3: get the next key
router.post('/chat', h(gateway.apiChat)); // F4 to F9 and F16: send a prompt
router.get('/requests/:ref', h(gateway.apiStatus)); // F9: ask for the result of a held prompt

// Errors and unknown addresses under /api/v1 answer with JSON.
router.use((req, res) => res.status(404).json({ error: 'Not found.' }));
router.use(require('../../../core/middleware/errorHandler'));

module.exports = router;
