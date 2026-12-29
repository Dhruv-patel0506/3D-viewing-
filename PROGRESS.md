# Progress

- [x] Section 1: Project setup
- [x] Section 2: Room model (`public/assets/room.glb` generated via `tools/generate_room_glb.py` because Blender is not installed; `tools/make_room.py` also kept for Blender)
- [x] Section 3: Viewer and style packages (`public/room.html` linked from `public/index.html`, `@google/model-viewer@4.4.0` pinned on jsDelivr)
- [x] Section 4: Lead gate (`POST /api/leads`, client + server validation, rate limit 5/IP/hr, WhatsApp link with `VENDOR_NUMBER`)
- [x] Section 5: Vendor inbox (`public/vendor.html`, PIN-gated `GET /api/vendor/leads` & `PATCH /api/vendor/leads/:id`)
- [x] Section 6: Photo upload and BOQ calculator (`multer` jpg/png max 5 MB saved to `uploads/`, collapsible `"Estimate tiles"` BOQ, photo link & BOQ note shown in vendor inbox)
- [x] Section 7: Deploy and test (`render.yaml`, `express.json({ limit: '100kb' })`, `README.md` env vars + Render free tier terms, `TEST_CHECKLIST.md`)

## After MVP

- **Ephemeral storage on free hosts:** On Render Free Tier, `data/leads.json` and `uploads/` reset on every restart, redeploy, or 15-minute idle spin-down. Move leads to Postgres/SQLite/Supabase and photos to S3/R2/Cloudinary after the pilot.
- **Rate limiter behind reverse proxy:** In-memory rate limit resets on restart and shares `req.ip` behind a proxy unless `app.set('trust proxy', 1)` is enabled (verify carefully for the chosen host).
- **Uploaded photo access control:** Currently `/uploads/<uuid>.jpg` relies on unguessable UUID filenames; consider signed URLs or authenticated streaming for production privacy.
- **Real phone capture & AR:** *(Live Compare split-screen phasing view with camera/photo capture, draggable divider, Auto Phase sweep, and `Full Room` / `Floor` / `Walls` / `Sofa` part switcher added to `public/room.html`.)* Next upgrades: custom `.glb` preview via `URL.createObjectURL`, native `<model-viewer ar>` (WebXR / Scene Viewer / Quick Look), and real tile texture swaps / AI segmentation.
- **Visual room polish:** Upgrade `room.glb` using Blender (`tools/make_room.py`) or a real showroom scan (Polycam / Scaniverse) and calibrate the three style hex palettes to one real showroom's stock.
- **Browser check automation:** Visual phone-width check of `room.html` WebGL rendering and style switching still needs a quick manual tap on your phone/browser (Chrome remote debugging was not enabled in this session).
