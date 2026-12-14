// processing-service/server.js
// Node.js Evidence Processing Service: metadata stripping, compression, SHA-256 hashing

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

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in processing-service/.env');
  process.exit(1);
}

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

app.use(helmet());
app.use(
  cors({
    origin: process.env.ALLOWED_ORIGIN || 'http://localhost:3000',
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
  'audio/mpeg': { fileType: 'audio', ext: 'mp3' },
  'audio/wav': { fileType: 'audio', ext: 'wav' },
  'audio/ogg': { fileType: 'audio', ext: 'ogg' },
  'video/mp4': { fileType: 'video', ext: 'mp4' },
  'video/webm': { fileType: 'video', ext: 'webm' },
  'application/pdf': { fileType: 'document', ext: 'pdf' },
};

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
    const reportId = req.body.report_id;

    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Missing authentication token.' });
    }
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

    const { data: report, error: reportError } = await supabase
      .from('reports')
      .select('report_id, victim_id')
      .eq('report_id', reportId)
      .single();

    if (reportError || !report || report.victim_id !== userId) {
      return res.status(403).json({ error: 'Access denied for this report.' });
    }

    const mapping = MIME_TO_TYPE[req.file.mimetype];
    let sanitizedBuffer = req.file.buffer;
    let outputContentType = req.file.mimetype;
    let verificationNote = 'Original filename discarded; file hashed.';

    if (mapping.fileType === 'photo') {
      sanitizedBuffer = await sharp(req.file.buffer)
        .rotate()
        .resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 82, mozjpeg: true })
        .toBuffer();

      outputContentType = 'image/jpeg';
      verificationNote = 'EXIF/GPS/device metadata stripped and image compressed via sharp.';
    }

    const sha256 = crypto.createHash('sha256').update(sanitizedBuffer).digest('hex');
    const randomId = crypto.randomUUID();
    const storagePath = `${reportId}/${randomId}.${mapping.ext}`;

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
      throw new Error('Evidence record could not be saved.');
    }

    return res.status(201).json({
      message: 'Evidence sanitized, hashed, and stored securely.',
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

app.listen(PORT, () => {
  console.log(`Evidence processing service running on port ${PORT}`);
});
