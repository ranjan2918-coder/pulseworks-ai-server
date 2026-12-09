const Activity = require('../models/Activity');
const asyncHandler = require('../utils/asyncHandler');

// GET /api/v1/activity?limit=20  -> latest events for the signed-in user
// Admins may pass ?scope=all to see the whole workspace.
exports.listActivity = asyncHandler(async (req, res) => {
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const filter = req.user.role === 'admin' && req.query.scope === 'all' ? {} : { user: req.user.id };
  const items = await Activity.find(filter)
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate('user', 'name email')
    .lean();
  res.status(200).json({ success: true, data: items });
});
