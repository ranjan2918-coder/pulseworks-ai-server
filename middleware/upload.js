const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { UPLOAD_DIR, MAX_FILE_SIZE, ALLOWED_MIME_TYPES } = require('../config/constants');
const ApiError = require('../utils/ApiError');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const EXT_BY_MIME = { 'image/png': '.png', 'image/jpeg': '.jpg' };

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  // Random server-side name: never trust the client filename on disk
  filename: (_req, file, cb) =>
    cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${EXT_BY_MIME[file.mimetype]}`),
});

function fileFilter(_req, file, cb) {
  const ext = path.extname(file.originalname).toLowerCase();
  const okExt = ['.png', '.jpg', '.jpeg'].includes(ext);
  if (!ALLOWED_MIME_TYPES.includes(file.mimetype) || !okExt) {
    return cb(new ApiError(400, 'Only PNG and JPG images are allowed'));
  }
  cb(null, true);
}

const multerUpload = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_FILE_SIZE, files: 1 },
}).single('file');

/** Check magic bytes so a renamed .exe can't pass as image/png */
function hasImageSignature(filePath, mime) {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(8);
  fs.readSync(fd, buf, 0, 8, 0);
  fs.closeSync(fd);
  if (mime === 'image/png') return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  return false;
}

// Wrap multer so its errors become clean 400 JSON responses
function uploadSingle(req, res, next) {
  multerUpload(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') return next(new ApiError(400, 'File exceeds the 5 MB limit'));
      return next(new ApiError(400, err.message));
    }
    if (err) return next(err);
    if (!req.file) return next(new ApiError(400, 'No file uploaded (field name must be "file")'));
    if (!hasImageSignature(req.file.path, req.file.mimetype)) {
      fs.unlink(req.file.path, () => {});
      return next(new ApiError(400, 'File content is not a valid PNG or JPG image'));
    }
    next();
  });
}

module.exports = uploadSingle;
