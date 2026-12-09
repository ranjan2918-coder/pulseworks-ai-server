const User = require('../models/User');
const Task = require('../models/Task');
const asyncHandler = require('../utils/asyncHandler');

// GET /api/v1/admin/users?page=1&limit=10
exports.listUsers = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));

  const [users, total] = await Promise.all([
    User.find().sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    User.countDocuments(),
  ]);

  // Task counts per user for the admin table
  const counts = await Task.aggregate([
    { $match: { owner: { $in: users.map((u) => u._id) } } },
    { $group: { _id: '$owner', count: { $sum: 1 } } },
  ]);
  const countMap = Object.fromEntries(counts.map((c) => [String(c._id), c.count]));

  res.status(200).json({
    success: true,
    data: users.map((u) => ({ ...u.toJSON(), taskCount: countMap[String(u._id)] || 0 })),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
  });
});
