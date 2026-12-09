const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { AUTH_COOKIE } = require('../config/constants');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function signToken(user) {
  // Payload carries only the persistent id and role — no secrets
  return jwt.sign({ sub: String(user._id), role: user.role }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
}

const cookieOptions = () => ({
  httpOnly: true, // not readable from JS -> XSS can't steal it
  secure: env.nodeEnv === 'production',
  sameSite: 'lax',
  maxAge: 7 * 24 * 60 * 60 * 1000,
  path: '/',
});

function sendSession(res, status, user) {
  const token = signToken(user);
  res.cookie(AUTH_COOKIE, token, cookieOptions());
  // Token is ALSO returned so API clients (Postman, mobile) can use a Bearer header.
  res.status(status).json({ success: true, token, user: user.toJSON() });
}

// POST /api/v1/auth/signup
exports.signup = asyncHandler(async (req, res) => {
  const { name = '', email = '', password = '' } = req.body || {};
  if (!EMAIL_RE.test(email)) throw new ApiError(400, 'Please enter a valid email');
  if (typeof password !== 'string' || password.length < 8) {
    throw new ApiError(400, 'Password must be at least 8 characters');
  }

  const normalized = email.trim().toLowerCase();
  if (await User.exists({ email: normalized })) {
    throw new ApiError(400, 'An account with that email already exists');
  }

  const role = env.adminEmails.includes(normalized) ? 'admin' : 'member';
  const user = await User.create({ name: String(name).trim(), email: normalized, password, role });
  sendSession(res, 201, user);
});

// POST /api/v1/auth/login
exports.login = asyncHandler(async (req, res) => {
  const { email = '', password = '' } = req.body || {};
  if (!email || !password) throw new ApiError(400, 'Email and password are required');

  const user = await User.findOne({ email: String(email).trim().toLowerCase() }).select('+password');
  // Same message for unknown email and wrong password: don't leak which accounts exist
  if (!user || !(await user.comparePassword(password))) {
    throw new ApiError(401, 'Invalid email or password');
  }
  sendSession(res, 200, user);
});

// POST /api/v1/auth/logout
exports.logout = (_req, res) => {
  res.clearCookie(AUTH_COOKIE, { ...cookieOptions(), maxAge: undefined });
  res.status(200).json({ success: true, message: 'Logged out' });
};

// GET /api/v1/auth/me
exports.me = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) throw new ApiError(404, 'User not found');
  res.status(200).json({ success: true, user });
});
