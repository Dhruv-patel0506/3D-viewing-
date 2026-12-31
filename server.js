const path = require('path');
const os = require('os');
const fs = require('fs').promises;
const fsSync = require('fs');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');

const app = express();
const PORT = process.env.PORT || 3000;
function normalizeWorkerUrl(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  return clean.endsWith('/process_video') ? clean : `${clean.replace(/\/+$/, '')}/process_video`;
}

let runtimeGpuWorkerUrl = normalizeWorkerUrl(process.env.GPU_WORKER_URL);
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const CATALOG_FILE = path.join(__dirname, 'data', 'catalog.json');

fsSync.mkdirSync(UPLOADS_DIR, { recursive: true });
fsSync.mkdirSync(path.dirname(CATALOG_FILE), { recursive: true });

let CATALOG = { collections: [], categories: {} };
try {
  CATALOG = JSON.parse(fsSync.readFileSync(CATALOG_FILE, 'utf8'));
} catch (err) {
  console.warn('Could not load data/catalog.json:', err.message);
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

function getWorkerBaseUrl() {
  return runtimeGpuWorkerUrl.replace(/\/process_video\/?$/, '');
}

app.get('/api/inventory', (req, res) => {
  // Backward-compatible endpoint + full decor catalog & collections
  const categories = CATALOG.categories || {};
  res.json({
    ok: true,
    inventory: {
      floor: (categories.floor || []).map((x) => ({ ...x, pricePerSqft: x.price })),
      wall: (categories.wall || []).map((x) => ({ ...x, pricePerSqft: x.price })),
      kitchen: (categories.cabinet || []).map((x) => ({ ...x, pricePerSqft: x.price })),
    },
    categories,
    collections: CATALOG.collections || [],
  });
});

app.get('/api/catalog', (req, res) => {
  res.json({ ok: true, collections: CATALOG.collections || [], categories: CATALOG.categories || {} });
});

app.post('/api/vendor/import', async (req, res) => {
  const { category, item } = req.body || {};
  if (!category || !item || !item.id || !item.name || typeof item.price !== 'number') {
    return res.status(400).json({ ok: false, error: 'Provide { category, item: { id, name, price, sku?, chip?, hex?, dims? } }.' });
  }
  if (!CATALOG.categories[category]) CATALOG.categories[category] = [];
  const existingIdx = CATALOG.categories[category].findIndex((x) => x.id === item.id);
  const cleanItem = {
    id: String(item.id).slice(0, 64),
    name: String(item.name).slice(0, 80),
    sku: String(item.sku || `VND-${item.id}`).slice(0, 40),
    price: Number(item.price),
    unit: String(item.unit || 'pc').slice(0, 16),
    chip: String(item.chip || item.hex || '#94a3b8').slice(0, 16),
    hex: item.hex ? String(item.hex).slice(0, 16) : undefined,
    pattern: item.pattern ? String(item.pattern).slice(0, 24) : undefined,
    areaSqft: item.areaSqft ? Number(item.areaSqft) : undefined,
    dims: item.dims ? String(item.dims).slice(0, 40) : '',
  };
  if (existingIdx >= 0) CATALOG.categories[category][existingIdx] = cleanItem;
  else CATALOG.categories[category].push(cleanItem);
  await fs.writeFile(CATALOG_FILE, JSON.stringify(CATALOG, null, 2) + '\n', 'utf8');
  return res.json({ ok: true, category, count: CATALOG.categories[category].length, item: cleanItem });
});

app.post('/api/package/quote', (req, res) => {
  const { selections = {}, collectionId = null } = req.body || {};
  const lines = [];
  let subtotal = 0;
  for (const [cat, itemId] of Object.entries(selections)) {
    const item = (CATALOG.categories[cat] || []).find((x) => x.id === itemId);
    if (!item) continue;
    const lineTotal = item.areaSqft ? item.price * item.areaSqft : item.price;
    subtotal += lineTotal;
    lines.push({
      category: cat,
      id: item.id,
      name: item.name,
      sku: item.sku,
      unitPrice: item.price,
      unit: item.unit,
      areaSqft: item.areaSqft || null,
      lineTotal,
    });
  }
  const col = (CATALOG.collections || []).find((c) => c.id === collectionId);
  const discountPct = col ? col.bundleDiscountPct || 0 : (lines.length >= 5 ? 8 : 0);
  const discount = Math.round((subtotal * discountPct) / 100);
  return res.json({
    ok: true,
    collection: col ? col.name : 'Custom Package',
    lines,
    subtotal,
    discountPct,
    discount,
    total: subtotal - discount,
  });
});

app.get('/api/hologram/status', (req, res) => {
  res.json({
    ok: true,
    cloudGpuConfigured: Boolean(runtimeGpuWorkerUrl),
    workerHost: runtimeGpuWorkerUrl ? new URL(runtimeGpuWorkerUrl).host : null,
    lanUrls: getLanUrls(PORT),
  });
});

app.get('/api/hologram/ping-gpu', async (req, res) => {
  if (!runtimeGpuWorkerUrl) {
    return res.json({ ok: false, error: 'GPU_WORKER_URL not set' });
  }
  const healthUrl = `${getWorkerBaseUrl()}/health`;
  try {
    const r = await fetch(healthUrl, { signal: AbortSignal.timeout(8000) });
    const text = await r.text();
    return res.json({ ok: r.ok, status: r.status, healthUrl, body: text.slice(0, 200) });
  } catch (err) {
    return res.status(502).json({ ok: false, healthUrl, error: err.cause?.code || err.message });
  }
});

app.post('/api/hologram/worker', (req, res) => {
  const raw = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  if (!raw || !/^https?:\/\/[a-zA-Z0-9.-]+/.test(raw)) {
    return res.status(400).json({ ok: false, error: 'Provide a valid http(s)://... worker URL.' });
  }
  runtimeGpuWorkerUrl = normalizeWorkerUrl(raw);
  return res.json({ ok: true, cloudGpuConfigured: true, workerUrl: runtimeGpuWorkerUrl });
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

    if (runtimeGpuWorkerUrl) {
      try {
        const videoBuf = await fs.readFile(req.file.path);
        const rawIter = parseInt(req.body?.iterations, 10);
        const iterations = Number.isFinite(rawIter) ? Math.min(48000, Math.max(4000, rawIter)) : 30000;
        const rawFrames = parseInt(req.body?.maxFrames, 10);
        const maxFrames = Number.isFinite(rawFrames) ? Math.min(180, Math.max(40, rawFrames)) : 120;
        const workerResp = await fetch(runtimeGpuWorkerUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            video_base64: videoBuf.toString('base64'),
            max_frames: maxFrames,
            iterations,
          }),
          signal: AbortSignal.timeout(45000),
        });
        const rawText = await workerResp.text();
        let data;
        try {
          data = JSON.parse(rawText);
        } catch {
          return res.status(502).json({
            ok: false,
            error: `Cloud GPU returned HTTP ${workerResp.status} (non-JSON): ${rawText.slice(0, 140)}`,
          });
        }
        if (!workerResp.ok || !data.ok) {
          return res.status(502).json({
            ok: false,
            error: data.error || 'Cloud GPU worker failed to start job.',
          });
        }

        // Async job mode (Colab/Cloudflare)
        if (data.status === 'running' && data.job_id) {
          return res.json({
            ok: true,
            mode: 'cloud-gpu-async',
            jobId: data.job_id,
            videoUrl,
          });
        }

        // Synchronous response fallback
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
        return res.status(502).json({
          ok: false,
          error: `Could not reach Cloud GPU worker (${cloudErr.cause?.code || cloudErr.message}). Verify Colab Cell 2 is running and GPU_WORKER_URL is updated.`,
        });
      }
    }

    return res.json({
      ok: true,
      mode: 'local-hologram',
      videoUrl,
      splatUrl: null,
      message: 'GPU_WORKER_URL not set; opened interactive 3D house hologram.',
    });
  });
});

app.get('/api/hologram/job/:jobId', async (req, res) => {
  if (!runtimeGpuWorkerUrl) {
    return res.status(400).json({ ok: false, error: 'GPU_WORKER_URL not configured.' });
  }
  const jobId = String(req.params.jobId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!jobId) {
    return res.status(400).json({ ok: false, error: 'Invalid jobId.' });
  }
  try {
    const resp = await fetch(`${getWorkerBaseUrl()}/job/${jobId}`);
    const data = await resp.json();
    if (data.status === 'done' && data.splat_base64) {
      const splatName = `splat-${jobId}.splat`;
      await fs.writeFile(path.join(UPLOADS_DIR, splatName), Buffer.from(data.splat_base64, 'base64'));
      return res.json({
        ok: true,
        status: 'done',
        splatUrl: `/uploads/${splatName}`,
        numFrames: data.num_frames || null,
        numSplats: data.num_splats || null,
        trainerMode: data.trainer_mode || null,
      });
    }
    return res.json({
      ok: data.status !== 'error',
      status: data.status || 'running',
      stage: data.stage || 'Processing on Cloud GPU...',
      error: data.error || null,
    });
  } catch (err) {
    console.error('Job poll error:', err);
    return res.status(502).json({ ok: false, status: 'error', error: 'Lost connection to Cloud GPU worker.' });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`3d-hologram-app listening on http://localhost:${PORT}`);
  for (const u of getLanUrls(PORT)) {
    console.log(`  Mobile / LAN: ${u}`);
  }
});
