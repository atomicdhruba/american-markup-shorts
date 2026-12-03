"""Remotion MP4 renderer wrapper (1080x1920 H.264) for local and GitHub Actions CI."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

from .models import RemotionProps


def prepare_remotion_public(
    *,
    props: RemotionProps,
    assets_dir: Path,
    remotion_dir: Path,
) -> Path:
    """Copy procedural SFX/music assets and write props.json into remotion/public/."""
    public_dir = remotion_dir / "public"
    sfx_dest = public_dir / "sfx"
    sfx_dest.mkdir(parents=True, exist_ok=True)

    sfx_src = assets_dir / "sfx"
    if sfx_src.exists():
        for wav in sfx_src.glob("*.wav"):
            shutil.copy2(wav, sfx_dest / wav.name)

    props_path = public_dir / "props.json"
    props_path.write_text(json.dumps(props.model_dump(), indent=2), encoding="utf-8")
    return props_path


def render_short_mp4(
    *,
    remotion_dir: Path,
    props_path: Path,
    output_mp4: Path,
    concurrency: int = 2,
    composition_id: str = "ShortVideo",
) -> Path:
    """Invoke `npx remotion render` deterministically with H.264 + yuv420p for YouTube Shorts."""
    npx_bin = shutil.which("npx")
    if not npx_bin:
        raise RuntimeError("npx not found on PATH. Install Node.js 20+.")

    output_mp4.parent.mkdir(parents=True, exist_ok=True)

    attempts = [concurrency] + ([1] if concurrency > 1 else [])
    last_code = 1
    for attempt_conc in attempts:
        cmd = [
            npx_bin,
            "remotion",
            "render",
            composition_id,
            str(output_mp4.resolve()),
            f"--props={props_path.resolve()}",
            f"--concurrency={attempt_conc}",
            "--codec=h264",
            "--pixel-format=yuv420p",
            "--crf=20",
            "--audio-codec=aac",
        ]
        print(f"[renderer] Running: {' '.join(cmd)}")
        proc = subprocess.run(cmd, cwd=str(remotion_dir), check=False)
        last_code = proc.returncode
        if proc.returncode == 0 and output_mp4.exists():
            return output_mp4
        if attempt_conc > 1:
            print(f"[renderer] Render exited {proc.returncode} at concurrency={attempt_conc}; retrying at concurrency=1...")

    raise RuntimeError(f"Remotion render failed with exit code {last_code}")
