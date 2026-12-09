const ApiError = require('../utils/ApiError');

/**
 * RBAC guard. Must run after requireAuth.
 * Usage: router.get('/users', requireAuth, requireRole('admin'), handler)
 * Non-matching roles are rejected with 403 Forbidden.
 */
const requireRole =
  (...roles) =>
  (req, _res, next) => {
    if (!req.user) return next(new ApiError(401, 'Authentication required'));
    if (!roles.includes(req.user.role)) {
      return next(new ApiError(403, 'Forbidden: insufficient permissions'));
    }
    next();
  };

module.exports = requireRole;
