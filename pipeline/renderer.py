"""Remotion MP4 renderer wrapper (1080x1920 H.264) for local and GitHub Actions CI."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from PIL import Image, ImageStat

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
    gl_renderer: str | None = "swangle",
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
        if gl_renderer:
            cmd.append(f"--gl={gl_renderer}")
        print(f"[renderer] Running: {' '.join(cmd)}")
        proc = subprocess.run(cmd, cwd=str(remotion_dir), check=False)
        last_code = proc.returncode
        if proc.returncode == 0 and output_mp4.exists():
            return output_mp4
        if attempt_conc > 1:
            print(f"[renderer] Render exited {proc.returncode} at concurrency={attempt_conc}; retrying at concurrency=1...")

    raise RuntimeError(f"Remotion render failed with exit code {last_code}")


def _extract_db_metric(stderr_text: str, label: str) -> float | None:
    match = re.search(rf"{re.escape(label)}:\s*(-?\d+(?:\.\d+)?)\s*dB", stderr_text or "")
    if not match:
        return None
    try:
        return float(match.group(1))
    except ValueError:
        return None


def verify_rendered_mp4(
    output_mp4: Path,
    *,
    expected_duration_s: float | None = None,
    expected_width: int = 1080,
    expected_height: int = 1920,
    raise_on_fail: bool = True,
) -> dict[str, Any]:
    """Run automated ffprobe, audio-level, and sampled-frame luminance QA before delivery."""
    errors: list[str] = []
    warnings: list[str] = []
    metrics: dict[str, Any] = {}

    if not output_mp4.exists():
        errors.append(f"Rendered MP4 missing: {output_mp4}")
        return _finalize_qa_result(errors, warnings, metrics, raise_on_fail)

    size_bytes = output_mp4.stat().st_size
    metrics["size_bytes"] = size_bytes
    if size_bytes < 20_000:
        errors.append(f"Rendered MP4 unexpectedly tiny ({size_bytes} bytes)")

    ffprobe_bin = shutil.which("ffprobe")
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffprobe_bin or not ffmpeg_bin:
        warnings.append("ffprobe/ffmpeg not found on PATH; skipping deep QA checks")
        return _finalize_qa_result(errors, warnings, metrics, raise_on_fail)

    probe_proc = subprocess.run(
        [
            ffprobe_bin,
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            str(output_mp4),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if probe_proc.returncode != 0:
        errors.append(f"ffprobe failed on {output_mp4.name}: {(probe_proc.stderr or '')[:200]}")
        return _finalize_qa_result(errors, warnings, metrics, raise_on_fail)

    try:
        probe = json.loads(probe_proc.stdout or "{}")
    except json.JSONDecodeError:
        errors.append("ffprobe returned unreadable JSON metadata")
        return _finalize_qa_result(errors, warnings, metrics, raise_on_fail)

    streams = probe.get("streams") or []
    video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    if not video_stream:
        errors.append("Missing video stream in rendered MP4")
    else:
        w = int(video_stream.get("width") or 0)
        h = int(video_stream.get("height") or 0)
        pix_fmt = str(video_stream.get("pix_fmt") or "")
        metrics.update({"width": w, "height": h, "pix_fmt": pix_fmt})
        if (w, h) != (expected_width, expected_height):
            errors.append(f"Resolution mismatch: got {w}x{h}, expected {expected_width}x{expected_height}")
        if pix_fmt and pix_fmt != "yuv420p":
            warnings.append(f"Pixel format is {pix_fmt} (YouTube prefers yuv420p)")

    if not audio_stream:
        errors.append("Missing audio stream in rendered MP4")

    fmt_dur_raw = (probe.get("format") or {}).get("duration")
    actual_dur = 0.0
    try:
        actual_dur = float(fmt_dur_raw or 0.0)
    except ValueError:
        actual_dur = 0.0
    metrics["duration_s"] = round(actual_dur, 2)
    if actual_dur <= 0.5:
        errors.append(f"Rendered duration invalid ({actual_dur:.2f}s)")
    elif expected_duration_s and expected_duration_s > 0.0:
        tol = max(1.5, expected_duration_s * 0.08)
        if abs(actual_dur - expected_duration_s) > tol:
            errors.append(
                f"Duration mismatch: got {actual_dur:.2f}s vs expected {expected_duration_s:.2f}s (tol ±{tol:.2f}s)"
            )

    if audio_stream:
        vol_proc = subprocess.run(
            [ffmpeg_bin, "-v", "info", "-i", str(output_mp4), "-af", "volumedetect", "-f", "null", "-"],
            capture_output=True,
            text=True,
            check=False,
        )
        mean_db = _extract_db_metric(vol_proc.stderr, "mean_volume")
        max_db = _extract_db_metric(vol_proc.stderr, "max_volume")
        metrics["mean_volume_db"] = mean_db
        metrics["max_volume_db"] = max_db
        if mean_db is not None and mean_db < -52.0:
            errors.append(f"Audio appears silent/muted (mean_volume={mean_db:.1f} dB)")
        if max_db is not None and max_db < -38.0:
            errors.append(f"Audio peak too low (max_volume={max_db:.1f} dB)")
        if max_db is not None and max_db >= -0.05:
            warnings.append(f"Audio may clip (max_volume={max_db:.1f} dB)")
        if mean_db is not None and mean_db > -8.0:
            warnings.append(f"Audio mix unusually hot (mean_volume={mean_db:.1f} dB)")

    if video_stream and actual_dur > 0.5:
        sample_points = [
            0.05,
            round(actual_dur * 0.33, 2),
            round(actual_dur * 0.66, 2),
            max(0.1, round(actual_dur - 0.15, 2)),
        ]
        luma_means: list[float] = []
        with tempfile.TemporaryDirectory(prefix="qa_frames_") as tmp_dir:
            for idx, ts in enumerate(sample_points):
                frame_png = Path(tmp_dir) / f"f_{idx}.png"
                f_proc = subprocess.run(
                    [
                        ffmpeg_bin,
                        "-y",
                        "-v",
                        "error",
                        "-ss",
                        f"{ts:.2f}",
                        "-i",
                        str(output_mp4),
                        "-frames:v",
                        "1",
                        "-vf",
                        "scale=180:-1",
                        str(frame_png),
                    ],
                    capture_output=True,
                    text=True,
                    check=False,
                )
                if f_proc.returncode != 0 or not frame_png.exists():
                    errors.append(f"Failed to decode sample frame at {ts:.2f}s")
                    continue
                with Image.open(frame_png) as im:
                    stat = ImageStat.Stat(im.convert("L"))
                    mean_l = round(float(stat.mean[0]), 1)
                    std_l = round(float(stat.stddev[0]), 1)
                    luma_means.append(mean_l)
                    if mean_l < 3.5 and std_l < 3.0:
                        errors.append(f"Sample frame at {ts:.2f}s looks solid black/blank (luma={mean_l}, std={std_l})")
        metrics["luma_means"] = luma_means

    return _finalize_qa_result(errors, warnings, metrics, raise_on_fail)


def _finalize_qa_result(
    errors: list[str],
    warnings: list[str],
    metrics: dict[str, Any],
    raise_on_fail: bool,
) -> dict[str, Any]:
    ok = len(errors) == 0
    status_tag = "PASS" if ok else "FAIL"
    print(
        f"[qa] {status_tag} {metrics.get('width', '?')}x{metrics.get('height', '?')} "
        f"{metrics.get('pix_fmt', '?')} {metrics.get('duration_s', '?')}s "
        f"audio={metrics.get('mean_volume_db', '?')}dB/{metrics.get('max_volume_db', '?')}dB "
        f"luma={metrics.get('luma_means', [])}"
    )
    for w in warnings:
        print(f"[qa] WARN: {w}")
    for e in errors:
        print(f"[qa] ERROR: {e}")
    if not ok and raise_on_fail:
        raise RuntimeError(f"Post-render QA failed: {'; '.join(errors)}")
    return {"ok": ok, "errors": errors, "warnings": warnings, "metrics": metrics}
