# Cloud GPU 3DGS Worker (Free Colab T4 or Modal)

Because Render's free tier and local machines without NVIDIA GPUs cannot compile CUDA kernels (`gsplat` / `diff-gaussian-rasterization`), you can run the **Video → COLMAP → 3D Gaussian Splatting** pipeline on either:

## Option A: 100% Free, No Card Required — Google Colab T4 + Cloudflare Tunnel
1. Open this notebook directly in Google Colab:
   `https://colab.research.google.com/github/Dhruv-patel0506/3D-viewing-/blob/main/cloud/colab_3dgs_worker.ipynb`
2. Select **Runtime → Change runtime type → T4 GPU**.
3. Run **Cell 1** and **Cell 2**. Cell 2 prints:
   `GPU_WORKER_URL = https://<random>.trycloudflare.com/process_video`
4. Paste that URL into **`GPU_WORKER_URL`** on Render (`threed-viewing-1`) and save.

## Option B: Modal Serverless GPU (Requires Billing Card)

## Deploy in 3 commands

```bash
pip install modal
modal setup
modal deploy cloud/modal_3dgs_worker.py
```

Modal will print a public HTTPS URL for `process_video`. Set that URL as `GPU_WORKER_URL` when starting the Node server:

```powershell
$env:GPU_WORKER_URL="https://<your-modal-workspace>--room-preview-3dgs-worker-process-video.modal.run"
npm start
```

When `GPU_WORKER_URL` is not set, `/api/hologram/upload` still works in **local preview mode**, saving your uploaded video and opening the interactive 3D House Hologram + Live Showroom Inventory app on desktop and mobile.
