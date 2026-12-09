const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Task = require('../models/Task');
const Activity = require('../models/Activity');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const {
  TASK_STATUSES,
  TASK_PRIORITIES,
  TITLE_MIN,
  TITLE_MAX,
  UPLOAD_DIR,
} = require('../config/constants');

const STATUS_LABEL = { todo: 'To do', doing: 'Doing', done: 'Done' };
const UPDATABLE = ['title', 'description', 'status', 'priority', 'dueDate'];

/* ---------------------------------------------------------------- helpers */

function logActivity(userId, task, type, message) {
  // Fire-and-forget: a failed log must never break the main request
  Activity.create({ user: userId, task: task?._id, taskTitle: task?.title, type, message }).catch((e) =>
    console.error('Activity log failed:', e.message)
  );
}

function removeFile(filename) {
  if (!filename) return;
  const full = path.join(UPLOAD_DIR, path.basename(filename));
  fs.unlink(full, (err) => err && err.code !== 'ENOENT' && console.error('File delete failed:', err.message));
}

/** Accepts "yyyy-mm-dd" (HTML date input) or "dd-mm-yyyy". Returns Date | null | throws. */
function parseDueDate(value) {
  if (value === null || value === '' || value === undefined) return null;
  const s = String(value).trim();
  let y, m, d;
  let match = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) [, y, m, d] = match;
  else if ((match = s.match(/^(\d{2})-(\d{2})-(\d{4})$/))) [, d, m, y] = match;
  else throw new ApiError(400, 'Due date must be in dd-mm-yyyy format');
  const date = new Date(Date.UTC(+y, +m - 1, +d));
  if (Number.isNaN(date.getTime()) || date.getUTCDate() !== +d) throw new ApiError(400, 'Due date is not a valid date');
  return date;
}

function validatePayload(body, { partial = false } = {}) {
  const out = {};
  for (const key of UPDATABLE) if (body[key] !== undefined) out[key] = body[key];

  if (!partial || out.title !== undefined) {
    const title = typeof out.title === 'string' ? out.title.trim() : '';
    if (title.length < TITLE_MIN || title.length > TITLE_MAX) {
      throw new ApiError(400, `Title must be ${TITLE_MIN}-${TITLE_MAX} characters`);
    }
    out.title = title;
  }
  if (out.status !== undefined && !TASK_STATUSES.includes(out.status)) {
    throw new ApiError(400, `Status must be one of: ${TASK_STATUSES.join(', ')}`);
  }
  if (out.priority !== undefined && !TASK_PRIORITIES.includes(out.priority)) {
    throw new ApiError(400, `Priority must be one of: ${TASK_PRIORITIES.join(', ')}`);
  }
  if (out.description !== undefined) out.description = String(out.description);
  if (out.dueDate !== undefined) out.dueDate = parseDueDate(out.dueDate);
  return out;
}

/** Loads a task the current user may access (owner, or any task for admins). 404 otherwise. */
async function findAccessibleTask(req) {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, 'Task not found');
  const filter = { _id: id };
  if (req.user.role !== 'admin') filter.owner = req.user.id;
  const task = await Task.findOne(filter);
  if (!task) throw new ApiError(404, 'Task not found');
  return task;
}

/* ------------------------------------------------------------------- CRUD */

// GET /api/v1/tasks?status=todo&priority=high&q=report
exports.listTasks = asyncHandler(async (req, res) => {
  const { status, priority, q } = req.query;
  const filter = {};
  if (req.user.role !== 'admin' || req.query.scope !== 'all') filter.owner = req.user.id;

  if (status && status !== 'all') {
    if (!TASK_STATUSES.includes(status)) throw new ApiError(400, 'Invalid status filter');
    filter.status = status;
  }
  if (priority) {
    if (!TASK_PRIORITIES.includes(priority)) throw new ApiError(400, 'Invalid priority filter');
    filter.priority = priority;
  }
  if (q && String(q).trim()) {
    const safe = String(q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [{ title: { $regex: safe, $options: 'i' } }, { description: { $regex: safe, $options: 'i' } }];
  }

  const tasks = await Task.find(filter).sort({ createdAt: -1 }).lean();
  res.status(200).json({ success: true, count: tasks.length, data: tasks });
});

// POST /api/v1/tasks
exports.createTask = asyncHandler(async (req, res) => {
  const data = validatePayload(req.body || {});
  const task = await Task.create({ ...data, owner: req.user.id });
  logActivity(req.user.id, task, 'task_created', `Created task "${task.title}"`);
  res.status(201).json({ success: true, data: task });
});

// GET /api/v1/tasks/:id
exports.getTask = asyncHandler(async (req, res) => {
  const task = await findAccessibleTask(req);
  res.status(200).json({ success: true, data: task });
});

// PATCH /api/v1/tasks/:id
exports.updateTask = asyncHandler(async (req, res) => {
  const task = await findAccessibleTask(req);
  const updates = validatePayload(req.body || {}, { partial: true });
  if (!Object.keys(updates).length) throw new ApiError(400, 'No valid fields to update');

  const prevStatus = task.status;
  Object.assign(task, updates);
  await task.save();

  if (updates.status && updates.status !== prevStatus) {
    logActivity(
      req.user.id,
      task,
      'status_changed',
      `Moved "${task.title}" from ${STATUS_LABEL[prevStatus]} to ${STATUS_LABEL[task.status]}`
    );
  } else {
    logActivity(req.user.id, task, 'task_updated', `Updated task "${task.title}"`);
  }
  res.status(200).json({ success: true, data: task });
});

// DELETE /api/v1/tasks/:id
exports.deleteTask = asyncHandler(async (req, res) => {
  const task = await findAccessibleTask(req);
  task.attachments.forEach((a) => removeFile(a.filename)); // clean up files on disk
  await task.deleteOne();
  logActivity(req.user.id, task, 'task_deleted', `Deleted task "${task.title}"`);
  res.status(200).json({ success: true, message: 'Task deleted' });
});

/* ------------------------------------------------------------ attachments */

// POST /api/v1/tasks/:id/attachments   (multipart/form-data, field "file")
exports.addAttachment = asyncHandler(async (req, res) => {
  let task;
  try {
    task = await findAccessibleTask(req);
  } catch (err) {
    removeFile(req.file?.filename); // don't leave orphaned uploads
    throw err;
  }
  task.attachments.push({
    originalName: req.file.originalname,
    filename: req.file.filename,
    mimeType: req.file.mimetype,
    size: req.file.size,
    uploadedBy: req.user.id,
  });
  await task.save();
  const attachment = task.attachments[task.attachments.length - 1];
  logActivity(req.user.id, task, 'attachment_added', `Attached ${attachment.originalName} to "${task.title}"`);
  res.status(201).json({ success: true, data: attachment, task });
});

// DELETE /api/v1/tasks/:id/attachments/:attachmentId
exports.removeAttachment = asyncHandler(async (req, res) => {
  const task = await findAccessibleTask(req);
  const attachment = task.attachments.id(req.params.attachmentId);
  if (!attachment) throw new ApiError(404, 'Attachment not found');
  const { filename, originalName } = attachment;
  attachment.deleteOne();
  await task.save();
  removeFile(filename);
  logActivity(req.user.id, task, 'attachment_removed', `Removed ${originalName} from "${task.title}"`);
  res.status(200).json({ success: true, message: 'Attachment removed', task });
});

// GET /api/v1/tasks/:id/attachments/:attachmentId/file  (authenticated download / preview)
exports.downloadAttachment = asyncHandler(async (req, res) => {
  const task = await findAccessibleTask(req);
  const attachment = task.attachments.id(req.params.attachmentId);
  if (!attachment) throw new ApiError(404, 'Attachment not found');
  const full = path.join(UPLOAD_DIR, path.basename(attachment.filename));
  if (!fs.existsSync(full)) throw new ApiError(404, 'File missing on server');
  res.setHeader('Content-Type', attachment.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(attachment.originalName)}"`);
  res.sendFile(full);
});

/* ------------------------------------------------------- AI (simulated) */
// These run locally with simple text heuristics so the project works offline.
// Swap the body for a real LLM call later if your course allows it.

const STOP = new Set('a an the and or of to in on for with is are was were be by at as it this that from what which how when who why do does did i you we they my our your'.split(' '));
const words = (s) => (s.toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => !STOP.has(w) && w.length > 1);
const sentences = (s) => (s.match(/[^.!?\n]+[.!?]?/g) || []).map((x) => x.trim()).filter(Boolean);
const fmtSize = (b) =>
  b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : b >= 1024 ? `${Math.round(b / 1024)} KB` : `${b} B`;

// POST /api/v1/tasks/:id/summary
exports.summarise = asyncHandler(async (req, res) => {
  const task = await findAccessibleTask(req);
  const sents = sentences(task.description || '');

  // Score sentences by frequency of their keywords (classic extractive summary)
  const freq = {};
  words(task.description || '').forEach((w) => (freq[w] = (freq[w] || 0) + 1));
  const top = sents
    .map((s, i) => ({ s, i, score: words(s).reduce((a, w) => a + (freq[w] || 0), 0) / (words(s).length || 1) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.s);

  const due = task.dueDate ? new Date(task.dueDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'no due date';
  const lines = [
    `${STATUS_LABEL[task.status]} · ${task.priority[0].toUpperCase() + task.priority.slice(1)} priority · ${due}.`,
    top.length ? top.join(' ') : 'No description has been written for this task yet.',
    task.attachments.length
      ? `${task.attachments.length} attachment(s): ${task.attachments.map((a) => `${a.originalName} (${fmtSize(a.size)})`).join(', ')}.`
      : 'No attachments.',
  ];
  res.status(200).json({ success: true, data: { summary: lines.join('\n'), generatedAt: new Date() } });
});

// POST /api/v1/tasks/:id/ask   { question }
exports.ask = asyncHandler(async (req, res) => {
  const question = String(req.body?.question || '').trim();
  if (question.length < 3) throw new ApiError(400, 'Please type a question (at least 3 characters)');
  const task = await findAccessibleTask(req);
  const qWords = new Set(words(question));

  // "Documents" = the task description (split into numbered paragraphs) + attachment metadata
  const paragraphs = (task.description || '').split(/\n\s*\n/).filter((p) => p.trim());
  const scored = [];
  paragraphs.forEach((p, idx) =>
    sentences(p).forEach((s) => {
      const hits = words(s).filter((w) => qWords.has(w)).length;
      if (hits) scored.push({ text: s, hits, source: `description, para ${idx + 1}` });
    })
  );
  task.attachments.forEach((a) => {
    const hits = words(a.originalName.replace(/\.[^.]+$/, '')).filter((w) => qWords.has(w)).length;
    if (hits) scored.push({ text: `${a.originalName} is attached (${fmtSize(a.size)}).`, hits, source: a.originalName });
  });
  scored.sort((a, b) => b.hits - a.hits);
  const best = scored.slice(0, 3);

  const answer = best.length
    ? best.map((b) => b.text).join(' ')
    : "I couldn't find anything about that in this task's description or attachments.";
  const sources = [...new Set(best.map((b) => b.source))];
  res.status(200).json({ success: true, data: { question, answer, sources } });
});
