const mongoose = require('mongoose');

const activitySchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    task: { type: mongoose.Schema.Types.ObjectId, ref: 'Task' },
    taskTitle: { type: String, default: '' },
    type: {
      type: String,
      enum: [
        'task_created',
        'task_updated',
        'status_changed',
        'task_deleted',
        'attachment_added',
        'attachment_removed',
      ],
      required: true,
    },
    message: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

module.exports = mongoose.model('Activity', activitySchema);
