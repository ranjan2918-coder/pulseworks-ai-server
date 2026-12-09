const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { AUTH_COOKIE } = require('../config/constants');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');

/**
 * Verifies the JWT from the HTTP-only cookie (preferred) or a Bearer header.
 * On success attaches req.user = { id, role, email, name }.
 */
async function requireAuth(req, _res, next) {
  try {
    let token = req.cookies?.[AUTH_COOKIE];
    const header = req.headers.authorization || '';
    if (!token && header.startsWith('Bearer ')) token = header.slice(7);
    if (!token) throw new ApiError(401, 'Authentication required');

    let payload;
    try {
      payload = jwt.verify(token, env.jwtSecret);
    } catch {
      throw new ApiError(401, 'Invalid or expired session');
    }

    // Confirm the account still exists (and pick up role changes)
    const user = await User.findById(payload.sub).lean();
    if (!user) throw new ApiError(401, 'Account no longer exists');

    req.user = { id: String(user._id), role: user.role, email: user.email, name: user.name };
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = requireAuth;
