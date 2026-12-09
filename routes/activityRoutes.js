const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const ctrl = require('../controllers/activityController');

router.get('/', requireAuth, ctrl.listActivity);

module.exports = router;
