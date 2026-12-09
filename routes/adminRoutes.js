const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');
const ctrl = require('../controllers/adminController');

// API-level RBAC: everything under /admin is admin-only (403 for members)
router.use(requireAuth, requireRole('admin'));

router.get('/users', ctrl.listUsers);

module.exports = router;
