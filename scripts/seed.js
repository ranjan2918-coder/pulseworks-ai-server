/**
 * Seeds one admin + one member and a few sample tasks.
 *   npm run seed
 * admin@college.edu / Admin@1234   (role: admin)
 * member@college.edu / Member@1234 (role: member)
 */
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');
const Task = require('../models/Task');
const Activity = require('../models/Activity');

const days = (n) => new Date(Date.now() + n * 86400000);

(async () => {
  await connectDB();
  await Promise.all([User.deleteMany({}), Task.deleteMany({}), Activity.deleteMany({})]);

  const admin = await User.create({ name: 'Admin User', email: 'admin@college.edu', password: 'Admin@1234', role: 'admin' });
  const member = await User.create({ name: 'Member User', email: 'member@college.edu', password: 'Member@1234' });

  const samples = [
    ['Prepare Q4 report', 'Compile revenue, churn and hiring numbers for Q4.\n\nThe report is due to the leadership team before the board meeting. Include charts for revenue by region.', 'doing', 'urgent', 3],
    ['Design onboarding flow', 'Sketch the 3-step onboarding for new workspace members.', 'todo', 'high', 7],
    ['Fix login bug on Safari', 'Cookies are not persisted on Safari private mode.', 'todo', 'medium', 2],
    ['Write API docs', 'Document every /api/v1 endpoint with examples.', 'done', 'low', -1],
    ['Plan sprint 12', 'Groom backlog and estimate stories.', 'doing', 'medium', 5],
    ['Update team wiki', 'Add the new deployment checklist.', 'todo', 'low', 10],
  ];
  for (const owner of [member, admin]) {
    for (const [title, description, status, priority, due] of samples) {
      const t = await Task.create({ title, description, status, priority, dueDate: days(due), owner: owner._id });
      await Activity.create({ user: owner._id, task: t._id, taskTitle: t.title, type: 'task_created', message: `Created task "${t.title}"` });
    }
  }

  console.log('Seeded:\n  admin@college.edu / Admin@1234\n  member@college.edu / Member@1234');
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
