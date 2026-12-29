# Room Preview MVP

Simple Node.js + Express app for previewing three finish styles on a sample 3BHK living room, capturing WhatsApp leads, managing them in a PIN-protected vendor inbox, uploading room photos, and estimating approximate tile quantities.

## Requirements

- Node.js 20+

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port the Express server listens on (hosts like Render inject this automatically) |
| `VENDOR_PIN` | `1234` | PIN required in the `x-vendor-pin` header for `/api/vendor/*` routes and `/vendor.html` (**change this before deploying**) |
| `VENDOR_NUMBER` | `919999999999` | Showroom WhatsApp number (country code + digits only) used in the `"Book a showroom visit"` link |

## How to run locally

```bash
npm install
npm start
```

Example with custom environment variables (PowerShell):

```powershell
$env:PORT="3000"
$env:VENDOR_NUMBER="919876543210"
$env:VENDOR_PIN="5678"
npm start
```

- Home: `http://localhost:3000/`
- 3D Room Viewer: `http://localhost:3000/room.html`
- Vendor Inbox: `http://localhost:3000/vendor.html`
- Health check: `http://localhost:3000/api/health`

## Deploy on Render (Free Tier)

This repo includes [render.yaml](render.yaml) configured for a free Render Node web service (`plan: free`, `healthCheckPath: /api/health`).

### Current Render free tier terms (checked 2026)
- **Compute:** 750 free instance hours/month per workspace (shared across free services); `0.1 CPU / 512 MB RAM`.
- **Bandwidth:** 5 GB/month outbound included on the free Hobby tier (`$0/mo`).
- **Spin-down:** Spins down after **15 minutes** of inactivity; the next request takes ~50–60 seconds to wake up.
- **Ephemeral filesystem:** Free web services **cannot** attach persistent disks. Changes written to `data/leads.json` and `uploads/` are **wiped** on every redeploy, restart, or spin-down. Use a real database and object storage after the pilot.

### Steps
1. Push this folder to a GitHub repository (`git init`, commit, push). `node_modules/` and `uploads/*` are excluded via `.gitignore`.
2. In Render, click **New → Blueprint** and connect the repository (Render reads `render.yaml`).
3. Set **`VENDOR_PIN`** (do not leave `1234`) and **`VENDOR_NUMBER`** (digits only with country code, e.g., `919876543210`) in Render's environment variables.
4. Once live, open the HTTPS `*.onrender.com` URL on your phone (works on mobile data like Jio — no shared Wi-Fi needed).
