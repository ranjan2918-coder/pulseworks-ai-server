const path = require('path');

module.exports = {
  ROLES: ['member', 'admin'],
  TASK_STATUSES: ['todo', 'doing', 'done'],
  TASK_PRIORITIES: ['low', 'medium', 'high', 'urgent'],
  TITLE_MIN: 3,
  TITLE_MAX: 120,
  MAX_FILE_SIZE: 5 * 1024 * 1024, // 5 MB
  ALLOWED_MIME_TYPES: ['image/png', 'image/jpeg'],
  UPLOAD_DIR: path.join(__dirname, '..', 'uploads'),
  AUTH_COOKIE: 'pw_token',
};
