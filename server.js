const path = require('path');
const os = require('os');
const fs = require('fs').promises;
const fsSync = require('fs');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');

const app = express();
const PORT = process.env.PORT || 3000;
const VENDOR_NUMBER = (process.env.VENDOR_NUMBER || '919999999999').replace(/\D/g, '');
const VENDOR_PIN = process.env.VENDOR_PIN || '1234';
const GPU_WORKER_URL = (process.env.GPU_WORKER_URL || '').trim();
const LEADS_FILE = path.join(__dirname, 'data', 'leads.json');
const UPLOADS_DIR = path.join(__dirname, 'uploads');

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
};

fsSync.mkdirSync(UPLOADS_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = ALLOWED_IMAGE_TYPES[file.mimetype] || '.jpg';
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_PHOTO_BYTES, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!Object.prototype.hasOwnProperty.call(ALLOWED_IMAGE_TYPES, file.mimetype)) {
      return cb(new Error('Only JPG and PNG images are allowed.'));
    }
    return cb(null, true);
  },
});

function optionalPhotoUpload(req, res, next) {
  if (!req.is('multipart/form-data')) {
    return next();
  }
  return upload.single('photo')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          ok: false,
          error: 'Photo must be 5 MB or smaller.',
        });
      }
      return res.status(400).json({ ok: false, error: err.message });
    }
    return res.status(400).json({ ok: false, error: err.message || 'Invalid photo upload.' });
  });
}

async function cleanupUploadedFile(file) {
  if (!file || !file.path) return;
  try {
    await fs.unlink(file.path);
  } catch (_) {
    // Ignore cleanup errors
  }
}

const PHONE_REGEX = /^[6-9]\d{9}$/;
const VALID_STATUSES = ['new', 'called', 'visited', 'won', 'lost'];
const VALID_STYLES = {
  essential: 'Essential',
  signature: 'Signature',
  luxury: 'Luxury',
};

const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const leadSubmissionsByIp = new Map();

let writeQueue = Promise.resolve();

function isRateLimited(ip) {
  const now = Date.now();
  const timestamps = (leadSubmissionsByIp.get(ip) || []).filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS
  );
  if (timestamps.length >= RATE_LIMIT_MAX) {
    leadSubmissionsByIp.set(ip, timestamps);
    return true;
  }
  timestamps.push(now);
  leadSubmissionsByIp.set(ip, timestamps);
  return false;
}

async function readLeads() {
  try {
    const raw = await fs.readFile(LEADS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code === 'ENOENT') {
      return [];
    }
    throw err;
  }
}

function writeLeads(leads) {
  return fs
    .mkdir(path.dirname(LEADS_FILE), { recursive: true })
    .then(() => fs.writeFile(LEADS_FILE, JSON.stringify(leads, null, 2) + '\n', 'utf8'));
}

function appendLead(lead) {
  const task = writeQueue.then(async () => {
    const leads = await readLeads();
    leads.push(lead);
    await writeLeads(leads);
  });
  writeQueue = task.catch(() => {});
  return task;
}

function updateLeadStatus(id, status) {
  const task = writeQueue.then(async () => {
    const leads = await readLeads();
    const lead = leads.find((item) => item.id === id);
    if (!lead) return null;
    lead.status = status;
    lead.updatedAt = new Date().toISOString();
    await writeLeads(leads);
    return lead;
  });
  writeQueue = task.catch(() => {});
  return task;
}

function requireVendorPin(req, res, next) {
  const provided = String(req.get('x-vendor-pin') || '');
  const a = Buffer.from(provided);
  const b = Buffer.from(VENDOR_PIN);
  const match = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!match) {
    return res.status(401).json({ ok: false, error: 'Invalid PIN.' });
  }
  return next();
}

app.use(express.json({ limit: '100kb' }));
app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    index: false,
    dotfiles: 'ignore',
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
    },
  })
);
app.use(express.static(path.join(__dirname, 'public')));

app.get('/walkthough.html', (req, res) => res.redirect(301, '/walkthrough.html'));

app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

const SHOWROOM_INVENTORY = {
  floor: [
    { id: 'oak-planks', name: 'Natural Oak Planks', sku: 'FLR-OAK-101', pricePerSqft: 120, chip: '#b48656', pattern: 'oak', areaSqft: 1450 },
    { id: 'walnut-herringbone', name: 'Walnut Herringbone', sku: 'FLR-WLN-204', pricePerSqft: 185, chip: '#5b3a24', pattern: 'walnut', areaSqft: 1450 },
    { id: 'calacatta-marble', name: 'Calacatta Italian Marble', sku: 'TIL-MRB-309', pricePerSqft: 240, chip: '#f2eee7', pattern: 'marble', areaSqft: 1450 },
    { id: 'terracotta-matte', name: 'Terracotta Matte Tile', sku: 'TIL-TER-118', pricePerSqft: 95, chip: '#b9694a', pattern: 'terracotta', areaSqft: 1450 },
  ],
  wall: [
    { id: 'warm-chalk', name: 'Warm Chalk Plaster', sku: 'WAL-CHK-01', pricePerSqft: 45, chip: '#efe9de', hex: '#efe9de', areaSqft: 2200 },
    { id: 'sage-mist', name: 'Sage Mist Matte', sku: 'WAL-SAG-14', pricePerSqft: 55, chip: '#889b8e', hex: '#889b8e', areaSqft: 2200 },
    { id: 'nordic-slate', name: 'Nordic Slate Blue', sku: 'WAL-SLT-22', pricePerSqft: 60, chip: '#586e7d', hex: '#586e7d', areaSqft: 2200 },
    { id: 'sandstone-lime', name: 'Sandstone Limestone', sku: 'WAL-SND-08', pricePerSqft: 75, chip: '#cbb9a0', hex: '#cbb9a0', areaSqft: 2200 },
  ],
  kitchen: [
    { id: 'sage-lacquer', name: 'Sage Green Lacquer', sku: 'CAB-SAG-05', pricePerSqft: 1450, chip: '#6f8478', hex: '#6f8478', areaSqft: 128 },
    { id: 'espresso-walnut', name: 'Espresso Walnut', sku: 'CAB-ESP-12', pricePerSqft: 1650, chip: '#4a3222', hex: '#4a3222', areaSqft: 128 },
    { id: 'matte-charcoal', name: 'Matte Charcoal', sku: 'CAB-CHR-19', pricePerSqft: 1550, chip: '#2f353d', hex: '#2f353d', areaSqft: 128 },
  ],
};

function getLanUrls(port) {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const addr of list || []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        urls.push(`http://${addr.address}:${port}`);
      }
    }
  }
  return urls;
}

const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const ALLOWED_VIDEO_TYPES = {
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
};
const videoUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOADS_DIR),
    filename: (req, file, cb) => {
      const ext = ALLOWED_VIDEO_TYPES[file.mimetype] || '.mp4';
      cb(null, `vid-${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: MAX_VIDEO_BYTES, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!Object.prototype.hasOwnProperty.call(ALLOWED_VIDEO_TYPES, file.mimetype)) {
      return cb(new Error('Only MP4, MOV, or WebM videos are allowed.'));
    }
    return cb(null, true);
  },
});

app.get('/api/inventory', (req, res) => {
  res.json({ ok: true, inventory: SHOWROOM_INVENTORY });
});

app.get('/api/hologram/status', (req, res) => {
  res.json({
    ok: true,
    cloudGpuConfigured: Boolean(GPU_WORKER_URL),
    lanUrls: getLanUrls(PORT),
  });
});

app.post('/api/hologram/upload', (req, res) => {
  videoUpload.single('video')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ ok: false, error: err.message || 'Video upload failed.' });
    }
    if (!req.file) {
      return res.status(400).json({ ok: false, error: 'Please attach an MP4/MOV/WebM video.' });
    }

    const videoUrl = `/uploads/${req.file.filename}`;

    if (GPU_WORKER_URL) {
      try {
        const videoBuf = await fs.readFile(req.file.path);
        const workerResp = await fetch(GPU_WORKER_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            video_base64: videoBuf.toString('base64'),
            max_frames: 90,
            iterations: 3000,
          }),
        });
        const data = await workerResp.json();
        if (!workerResp.ok || !data.ok) {
          return res.status(502).json({
            ok: false,
            error: data.error || 'Cloud GPU worker failed to process video.',
          });
        }
        let splatUrl = data.splat_url || null;
        if (data.splat_base64) {
          const splatName = `splat-${crypto.randomUUID()}.splat`;
          await fs.writeFile(path.join(UPLOADS_DIR, splatName), Buffer.from(data.splat_base64, 'base64'));
          splatUrl = `/uploads/${splatName}`;
        }
        return res.json({
          ok: true,
          mode: 'cloud-gpu-3dgs',
          videoUrl,
          splatUrl,
          numFrames: data.num_frames || null,
        });
      } catch (cloudErr) {
        console.error('Cloud GPU error:', cloudErr);
        return res.status(502).json({ ok: false, error: 'Could not reach Cloud GPU worker.' });
      }
    }

    return res.json({
      ok: true,
      mode: 'local-hologram',
      videoUrl,
      splatUrl: null,
      message: 'GPU_WORKER_URL not set; opened interactive 3D house hologram & live inventory swapper.',
    });
  });
});

function checkLeadRateLimit(req, res, next) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (isRateLimited(ip)) {
    return res.status(429).json({
      ok: false,
      error: 'Too many submissions. Please try again in an hour.',
    });
  }
  return next();
}

app.post('/api/leads', checkLeadRateLimit, optionalPhotoUpload, async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';
  const styleKey = typeof body.style === 'string' ? body.style.trim().toLowerCase() : '';
  const room = typeof body.room === 'string' && body.room.trim()
    ? body.room.trim().slice(0, 64)
    : 'living-room-3bhk';
  const boqNote = typeof body.boqNote === 'string' ? body.boqNote.trim().slice(0, 300) : '';

  if (!PHONE_REGEX.test(phone)) {
    await cleanupUploadedFile(req.file);
    return res.status(400).json({
      ok: false,
      error: 'Please enter a valid 10-digit Indian mobile number starting with 6–9.',
    });
  }

  if (!Object.prototype.hasOwnProperty.call(VALID_STYLES, styleKey)) {
    await cleanupUploadedFile(req.file);
    return res.status(400).json({
      ok: false,
      error: 'Please select a valid style (essential, signature, or luxury).',
    });
  }

  const rawDate = typeof body.createdAt === 'string' ? Date.parse(body.createdAt) : NaN;
  const createdAt = Number.isNaN(rawDate)
    ? new Date().toISOString()
    : new Date(rawDate).toISOString();

  const id = crypto.randomUUID();
  const lead = {
    id,
    phone,
    name,
    style: styleKey,
    room,
    status: 'new',
    createdAt,
  };

  if (req.file) {
    lead.photo = `/uploads/${req.file.filename}`;
  }
  if (boqNote) {
    lead.boqNote = boqNote;
  }

  try {
    await appendLead(lead);
  } catch (err) {
    await cleanupUploadedFile(req.file);
    console.error('Failed to save lead:', err);
    return res.status(500).json({ ok: false, error: 'Could not save your request.' });
  }

  const styleLabel = VALID_STYLES[styleKey];
  const message = `Hi, I saw the ${styleLabel} look. Please help me book a visit.`;
  const whatsappUrl = `https://wa.me/${VENDOR_NUMBER}?text=${encodeURIComponent(message)}`;

  return res.status(201).json({ ok: true, id, whatsappUrl, photo: lead.photo || null });
});

app.use('/api/vendor', requireVendorPin);

app.get('/api/vendor/leads', async (req, res) => {
  try {
    const leads = await readLeads();
    leads.sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
    return res.json({ ok: true, leads });
  } catch (err) {
    console.error('Failed to read leads:', err);
    return res.status(500).json({ ok: false, error: 'Could not load leads.' });
  }
});

app.patch('/api/vendor/leads/:id', async (req, res) => {
  const id = req.params.id;
  const status = req.body && typeof req.body.status === 'string'
    ? req.body.status.trim().toLowerCase()
    : '';

  if (!VALID_STATUSES.includes(status)) {
    return res.status(400).json({
      ok: false,
      error: `Invalid status. Use one of: ${VALID_STATUSES.join(', ')}.`,
    });
  }

  try {
    const updated = await updateLeadStatus(id, status);
    if (!updated) {
      return res.status(404).json({ ok: false, error: 'Lead not found.' });
    }
    return res.json({ ok: true, lead: updated });
  } catch (err) {
    console.error('Failed to update lead:', err);
    return res.status(500).json({ ok: false, error: 'Could not update lead.' });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`room-preview-mvp listening on http://localhost:${PORT}`);
  for (const u of getLanUrls(PORT)) {
    console.log(`  Mobile / LAN: ${u}`);
  }
});
