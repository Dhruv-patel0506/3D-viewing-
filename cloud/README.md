# Cloud GPU 3DGS Worker (Modal)

Because Render's free tier and local machines without NVIDIA GPUs cannot compile CUDA kernels (`gsplat` / `diff-gaussian-rasterization`), [modal_3dgs_worker.py](modal_3dgs_worker.py) runs the heavy **Video → COLMAP → 3D Gaussian Splatting** pipeline on an **NVIDIA A10G** serverless GPU on [Modal](https://modal.com).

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
