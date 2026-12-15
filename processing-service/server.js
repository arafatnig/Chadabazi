// processing-service/server.js
// Node.js Evidence Processing Service: metadata stripping, compression, SHA-256 hashing.
// Only image formats are accepted. Audio/video/PDF containers are rejected rather
// than stored with their embedded metadata intact.

require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const sharp = require('sharp');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const PORT = process.env.PORT || 4001;

const ascii = (buffer, start, end) => buffer.toString('ascii', start, end);
function hasMatchingSignature(buffer, declaredMime) {
  const mime = String(declaredMime || '').split(';')[0].trim().toLowerCase();
  const checks = {
    'image/jpeg': () => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
    'image/png': () => buffer[0] === 0x89 && ascii(buffer, 1, 4) === 'PNG',
    'image/gif': () => ascii(buffer, 0, 3) === 'GIF',
    'image/webp': () => ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 12) === 'WEBP',
    'audio/mpeg': () => ascii(buffer, 0, 3) === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0),
    'audio/mp3': () => ascii(buffer, 0, 3) === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0),
    'audio/wav': () => ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 12) === 'WAVE',
    'audio/x-wav': () => ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 12) === 'WAVE',
    'audio/ogg': () => ascii(buffer, 0, 4) === 'OggS',
    'video/mp4': () => ascii(buffer, 4, 8) === 'ftyp',
    'video/webm': () => buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3,
    'application/pdf': () => ascii(buffer, 0, 5) === '%PDF-',
  };
  return typeof checks[mime] === 'function' && checks[mime]();
}

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in processing-service/.env');
  process.exit(1);
}

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

app.use(helmet());
const allowedOrigins = (process.env.ALLOWED_ORIGIN || 'http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
if (process.env.NODE_ENV === 'production' && !process.env.ALLOWED_ORIGIN) {
  console.error('ALLOWED_ORIGIN must be set in production.');
  process.exit(1);
}
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error('Origin not allowed.'));
    },
    methods: ['GET', 'POST'],
  })
);

// Middleware: verify Supabase JWT and attach user ID before rate-limiting.
// This runs ONLY on the evidence upload route so it can key the limiter by user.
async function attachAuthUser(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return next(); // Let the route handler return 401
  }
  const token = authHeader.slice(7);
  try {
    const { data: userData } = await supabase.auth.getUser(token);
    if (userData?.user) {
      req.authenticatedUserId = userData.user.id;
    }
  } catch (err) {
    console.error('[AUTH_MIDDLEWARE_ERROR]', err.message);
    return next(err);
  }
  next();
}

const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  // Rate-limit by authenticated user ID rather than IP so shared NAT
  // environments (offices, universities) don't get collectively throttled.
  keyGenerator: (req) => {
    // The user ID is attached after JWT verification in the route handler.
    // Fall back to IP only if the user ID is not yet known (pre-auth requests
    // are rejected by the auth check anyway, so this is a safety net only).
    return req.authenticatedUserId || req.ip;
  },
  message: { error: 'Too many evidence uploads. Please wait before retrying.' },
});

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MIME_TO_TYPE = {
  'image/jpeg': { fileType: 'photo', ext: 'jpg' },
  'image/png': { fileType: 'photo', ext: 'jpg' },
  'image/webp': { fileType: 'photo', ext: 'jpg' },
  'image/gif': { fileType: 'photo', ext: 'jpg' },
  'audio/mpeg': { fileType: 'audio', ext: 'mp3' },
  'audio/wav': { fileType: 'audio', ext: 'wav' },
  'audio/ogg': { fileType: 'audio', ext: 'ogg' },
  'video/mp4': { fileType: 'video', ext: 'mp4' },
  'video/webm': { fileType: 'video', ext: 'webm' },
  'application/pdf': { fileType: 'document', ext: 'pdf' },
};

// These are the only formats we can sanitize safely with the installed
// tooling (sharp). Everything else is rejected before any bytes are stored.
const SANITIZABLE_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!MIME_TO_TYPE[file.mimetype]) {
      return cb(new Error('Unsupported file type.'));
    }
    cb(null, true);
  },
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'evidence-processing-service' });
});

app.post('/api/evidence/process', attachAuthUser, uploadLimiter, upload.single('file'), async (req, res) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Missing authentication token.' });
    }
    // req.body is undefined when the request carried no multipart body at all,
    // so read it defensively after the auth check.
    const reportId = req.body?.report_id;
    if (!reportId || !req.file) {
      return res.status(400).json({ error: 'Both report_id and file are required.' });
    }

    // Re-use the already-verified user from middleware; avoid a second round-trip
    const token = authHeader.slice(7);
    const userId = req.authenticatedUserId;
    if (!userId) {
      // Token was present but invalid — verify properly to get the error
      const { error: authError } = await supabase.auth.getUser(token);
      if (authError) console.error('[PROCESSING_AUTH_ERROR]', authError.message);
      return res.status(401).json({ error: 'Invalid or expired session.' });
    }

    if (!hasMatchingSignature(req.file.buffer, req.file.mimetype)) {
      return res.status(400).json({ error: 'File does not match its declared type.' });
    }

    const { data: report, error: reportError } = await supabase
      .from('reports')
      .select('report_id, victim_id')
      .eq('report_id', reportId)
      .single();

    if (reportError || !report || report.victim_id !== userId) {
      return res.status(403).json({ error: 'Access denied for this report.' });
    }

    const mapping = MIME_TO_TYPE[req.file.mimetype];

    // Fail closed. Audio, video and PDF files carry metadata in container
    // structures that cannot be reliably stripped without a remux/parser
    // (ffmpeg/qpdf), neither of which is available in this deployment.
    // Reject them instead of storing metadata-bearing original bytes.
    if (!SANITIZABLE_IMAGE_TYPES.has(req.file.mimetype)) {
      return res.status(415).json({
        error:
          'Only JPEG, PNG, WebP, and GIF images can be safely sanitized. ' +
          'Audio, video, and PDF files are rejected.',
      });
    }

    // sharp re-encodes the pixels, dropping every ancillary chunk (EXIF, GPS,
    // device info, comments, XMP). rotate() applies orientation before the
    // orientation tag itself is discarded.
    const sanitizedBuffer = await sharp(req.file.buffer)
      .rotate()
      .resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();

    const outputContentType = 'image/jpeg';
    const verificationNote = 'EXIF/GPS/device metadata stripped and image re-encoded via sharp.';

    // The hash is generated from the sanitized bytes, never the upload bytes.
    const sha256 = crypto.createHash('sha256').update(sanitizedBuffer).digest('hex');
    const randomId = crypto.randomUUID();
    const storagePath = `${reportId}/${randomId}.jpg`;

    const { error: uploadError } = await supabase.storage
      .from('evidence-private')
      .upload(storagePath, sanitizedBuffer, {
        contentType: outputContentType,
        upsert: false,
      });

    if (uploadError) {
      console.error('[PROCESSING_UPLOAD_ERROR]', uploadError.message);
      throw new Error('Evidence storage failed.');
    }

    // Verify the stored object is byte-for-byte the data we hashed. Storage is
    // the source of truth; if it differs, discard it and fail the upload.
    const { data: storedBlob, error: downloadError } = await supabase.storage
      .from('evidence-private')
      .download(storagePath);
    if (downloadError || !storedBlob) {
      await supabase.storage.from('evidence-private').remove([storagePath]);
      console.error('[PROCESSING_VERIFY_DOWNLOAD_ERROR]', downloadError?.message);
      throw new Error('Could not verify stored evidence.');
    }
    const storedBytes = Buffer.from(await storedBlob.arrayBuffer());
    const storedHash = crypto.createHash('sha256').update(storedBytes).digest('hex');
    if (storedHash !== sha256) {
      await supabase.storage.from('evidence-private').remove([storagePath]);
      console.error('[PROCESSING_HASH_MISMATCH]', storagePath);
      throw new Error('Stored evidence hash mismatch.');
    }

    const { data: evidenceRow, error: insertError } = await supabase
      .from('evidence')
      .insert({
        report_id: reportId,
        storage_path: storagePath,
        file_type: mapping.fileType,
        sha256,
        verification_note: verificationNote,
      })
      .select('evidence_id, storage_path, file_type, sha256, uploaded_at')
      .single();

    if (insertError) {
      console.error('[PROCESSING_DB_ERROR]', insertError.message);
      await supabase.storage.from('evidence-private').remove([storagePath]);
      throw new Error('Evidence record could not be saved.');
    }

    return res.status(201).json({
      message: 'Evidence stored with a SHA-256 fingerprint.',
      evidence: evidenceRow,
    });
  } catch (err) {
    console.error('[PROCESSING_ERROR]', err.message);
    return res.status(500).json({ error: 'Evidence processing failed. Please try again.' });
  }
});

// Convert Multer / Express errors into clean JSON responses
app.use((err, _req, res, _next) => {
  const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
  console.error('[UPLOAD_VALIDATION_ERROR]', err.message);
  res.status(status).json({
    error: status === 413 ? 'File exceeds the 25 MB limit.' : 'Upload validation failed.',
  });
});

// Only listen when run directly (`node server.js`). When the file is imported
// as a serverless handler (e.g. Vercel), the exported app is invoked per request.
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Evidence processing service running on port ${PORT}`);
  });
}

module.exports = app;
