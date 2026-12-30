"""
Modal Serverless GPU Worker: Video (.mp4) -> COLMAP + 3D Gaussian Splatting (.ply / .splat)

Deploy:
  pip install modal
  modal setup
  modal deploy cloud/modal_3dgs_worker.py

Then set GPU_WORKER_URL in your Node server environment to the printed
`process_video` endpoint URL.
"""

import os
import shutil
import subprocess
import tempfile
import uuid
from pathlib import Path

import modal

app = modal.App("room-preview-3dgs-worker")

# Persistent volume for storing generated .ply / .splat outputs
outputs_vol = modal.Volume.from_name("room-preview-3dgs-outputs", create_if_missing=True)
OUTPUT_DIR = "/outputs"

# Container image with CUDA, ffmpeg, COLMAP, and gsplat
image = (
    modal.Image.from_registry("nvidia/cuda:12.1.1-devel-ubuntu22.04", add_python="3.10")
    .apt_install(
        "git",
        "ffmpeg",
        "colmap",
        "cmake",
        "ninja-build",
        "libgl1-mesa-glx",
        "libglib2.0-0",
    )
    .pip_install(
        "torch==2.3.1",
        "torchvision==0.18.1",
        "gsplat==1.3.0",
        "numpy<2.0",
        "pillow",
        "plyfile",
        "fastapi[standard]",
        "python-multipart",
    )
)


def _run(cmd: list[str], cwd: str | None = None) -> None:
    print("RUN:", " ".join(cmd))
    subprocess.run(cmd, cwd=cwd, check=True)


def _ply_to_splat(ply_path: Path, splat_path: Path) -> None:
    """Convert standard 3DGS .ply to compact antimatter15 .splat binary format."""
    import numpy as np
    from plyfile import PlyData

    ply = PlyData.read(str(ply_path))["vertex"]
    N = len(ply)
    # Sort by importance (scale * opacity)
    scales = np.exp(np.vstack([ply["scale_0"], ply["scale_1"], ply["scale_2"]]).T)
    opacities = 1.0 / (1.0 + np.exp(-np.asarray(ply["opacity"])))
    order = np.argsort(-(scales.prod(axis=1) * opacities))

    SH_C0 = 0.28209479177387814
    with open(splat_path, "wb") as f:
        for idx in order:
            pos = np.array([ply["x"][idx], ply["y"][idx], ply["z"][idx]], dtype=np.float32)
            sc = scales[idx].astype(np.float32)
            rgb = np.clip(
                np.array([
                    0.5 + SH_C0 * ply["f_dc_0"][idx],
                    0.5 + SH_C0 * ply["f_dc_1"][idx],
                    0.5 + SH_C0 * ply["f_dc_2"][idx],
                ]) * 255.0,
                0,
                255,
            ).astype(np.uint8)
            alpha = np.uint8(np.clip(opacities[idx] * 255.0, 0, 255))
            rot = np.array(
                [ply["rot_0"][idx], ply["rot_1"][idx], ply["rot_2"][idx], ply["rot_3"][idx]],
                dtype=np.float32,
            )
            norm = np.linalg.norm(rot) or 1.0
            rot_u8 = np.clip(((rot / norm) * 128.0 + 128.0), 0, 255).astype(np.uint8)

            f.write(pos.tobytes())
            f.write(sc.tobytes())
            f.write(rgb.tobytes())
            f.write(bytes([alpha]))
            f.write(rot_u8.tobytes())


@app.function(
    image=image,
    gpu="A10G",
    timeout=1800,
    volumes={OUTPUT_DIR: outputs_vol},
)
@modal.fastapi_endpoint(method="POST")
async def process_video(request: dict):
    """
    POST JSON: { "video_base64": "...", "max_frames": 90, "iterations": 3000 }
    Returns:   { "ok": true, "job_id": "...", "splat_url": "...", "num_frames": ... }
    """
    import base64

    video_b64 = request.get("video_base64")
    if not video_b64:
        return {"ok": False, "error": "Missing video_base64"}

    max_frames = int(request.get("max_frames", 90))
    iterations = int(request.get("iterations", 3000))
    job_id = str(uuid.uuid4())[:12]

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        video_file = tmp_path / "input.mp4"
        frames_dir = tmp_path / "images"
        colmap_dir = tmp_path / "colmap"
        sparse_dir = colmap_dir / "sparse"
        frames_dir.mkdir(parents=True)
        sparse_dir.mkdir(parents=True)

        video_file.write_bytes(base64.b64decode(video_b64))

        # 1. Extract evenly spaced frames (~2 fps capped at max_frames)
        _run([
            "ffmpeg", "-y", "-i", str(video_file),
            "-vf", "fps=2,scale=960:-1",
            "-frames:v", str(max_frames),
            str(frames_dir / "frame_%04d.jpg"),
        ])
        num_frames = len(list(frames_dir.glob("*.jpg")))
        if num_frames < 8:
            return {"ok": False, "error": f"Too few frames extracted ({num_frames})."}

        # 2. COLMAP SfM (feature extraction -> sequential matcher -> mapper)
        db_path = colmap_dir / "database.db"
        _run([
            "colmap", "feature_extractor",
            "--database_path", str(db_path),
            "--image_path", str(frames_dir),
            "--ImageReader.single_camera", "1",
            "--ImageReader.camera_model", "PINHOLE",
            "--SiftExtraction.use_gpu", "0",
        ])
        _run([
            "colmap", "sequential_matcher",
            "--database_path", str(db_path),
            "--SiftMatching.use_gpu", "0",
        ])
        _run([
            "colmap", "mapper",
            "--database_path", str(db_path),
            "--image_path", str(frames_dir),
            "--output_path", str(sparse_dir),
        ])

        # 3. Train 3D Gaussian Splatting via gsplat simple_trainer
        # Clones gsplat's example trainer if not cached and exports .ply
        trainer_dir = Path("/tmp/gsplat_repo")
        if not trainer_dir.exists():
            _run(["git", "clone", "--depth", "1", "https://github.com/nerfstudio-project/gsplat.git", str(trainer_dir)])

        result_dir = tmp_path / "gs_out"
        _run([
            "python3", str(trainer_dir / "examples" / "simple_trainer.py"),
            "default",
            "--data_dir", str(tmp_path),
            "--result_dir", str(result_dir),
            "--max_steps", str(iterations),
            "--save_ply",
        ])

        ply_candidates = sorted(result_dir.glob("**/*.ply"))
        if not ply_candidates:
            return {"ok": False, "error": "gsplat finished without producing a .ply file."}

        out_job_dir = Path(OUTPUT_DIR) / job_id
        out_job_dir.mkdir(parents=True, exist_ok=True)
        out_ply = out_job_dir / "scene.ply"
        out_splat = out_job_dir / "scene.splat"
        shutil.copy2(ply_candidates[-1], out_ply)
        _ply_to_splat(out_ply, out_splat)
        outputs_vol.commit()

        return {
            "ok": True,
            "job_id": job_id,
            "num_frames": num_frames,
            "iterations": iterations,
            "splat_bytes": out_splat.stat().st_size,
            "splat_base64": base64.b64encode(out_splat.read_bytes()).decode("ascii"),
        }
