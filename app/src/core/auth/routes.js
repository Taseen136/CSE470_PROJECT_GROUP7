const h = require('../middleware/asyncHandler');
const { newRouter, requireLogin, platformOnly } = require('../middleware/auth');
const auth = require('./authController');

const router = newRouter();
router.get('/login', auth.loginForm);
router.post('/login', h(auth.login));
router.use(requireLogin); // everything below needs a login, in every module
router.post('/logout', auth.logout);
router.get('/account', auth.account);
router.post('/account/password', h(auth.changePassword));
router.post('/switch-org', platformOnly, h(auth.switchOrg));
// Employees have no dashboard, so their first page is the gateway.
router.get('/', (req, res) => res.redirect(req.user.role === 'employee' ? '/gateway' : '/dashboard'));

module.exports = router;
