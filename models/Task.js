const mongoose = require('mongoose');
const { TASK_STATUSES, TASK_PRIORITIES, TITLE_MIN, TITLE_MAX } = require('../config/constants');

const attachmentSchema = new mongoose.Schema(
  {
    originalName: { type: String, required: true },
    filename: { type: String, required: true }, // stored name on disk
    mimeType: { type: String, required: true },
    size: { type: Number, required: true }, // bytes
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

const taskSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
      minlength: [TITLE_MIN, `Title must be ${TITLE_MIN}-${TITLE_MAX} characters`],
      maxlength: [TITLE_MAX, `Title must be ${TITLE_MIN}-${TITLE_MAX} characters`],
    },
    description: { type: String, trim: true, maxlength: 5000, default: '' },
    status: { type: String, enum: TASK_STATUSES, default: 'todo' },
    priority: { type: String, enum: TASK_PRIORITIES, default: 'medium' },
    dueDate: { type: Date, default: null },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    attachments: [attachmentSchema],
  },
  { timestamps: true }
);

taskSchema.index({ owner: 1, status: 1, priority: 1 });

taskSchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('Task', taskSchema);
