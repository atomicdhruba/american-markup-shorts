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


def _probe_video_color_info(ffprobe_bin: str, mp4_path: Path) -> dict[str, str]:
    """Return video stream pixel format and color metadata tags from ffprobe."""
    proc = subprocess.run(
        [
            ffprobe_bin,
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=pix_fmt,color_range,color_space,color_primaries,color_transfer",
            "-of",
            "json",
            str(mp4_path),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        return {}
    try:
        payload = json.loads(proc.stdout or "{}")
        streams = payload.get("streams") or []
        if not streams:
            return {}
        s = streams[0]
        return {
            "pix_fmt": str(s.get("pix_fmt") or ""),
            "color_range": str(s.get("color_range") or ""),
            "color_space": str(s.get("color_space") or ""),
            "color_primaries": str(s.get("color_primaries") or ""),
            "color_transfer": str(s.get("color_transfer") or ""),
        }
    except json.JSONDecodeError:
        return {}


def conform_mp4_to_tv_yuv420p(output_mp4: Path) -> bool:
    """Conform rendered H.264 MP4 to broadcast TV-range yuv420p BT.709 with faststart.

    Remotion's Chromium JPEG frame capture frequently emits full-range ``yuvj420p``
    with ``bt470bg`` / ``unknown`` color tags. Re-encoding video via ``veryfast``
    while stream-copying audio (``-c:a copy``) takes only a few seconds and produces
    clean YouTube/Reels-compliant BT.709 TV-range ``yuv420p``.

    Returns True if a conform pass rewrote ``output_mp4``, False if already compliant
    or skipped.
    """
    if not output_mp4.exists() or output_mp4.stat().st_size < 1024:
        return False

    ffprobe_bin = shutil.which("ffprobe")
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffprobe_bin or not ffmpeg_bin:
        return False

    info = _probe_video_color_info(ffprobe_bin, output_mp4)
    if not info:
        return False

    pix_fmt = info["pix_fmt"]
    color_range = info["color_range"]
    color_space = info["color_space"]
    color_primaries = info["color_primaries"]
    color_transfer = info["color_transfer"]

    already_compliant = (
        pix_fmt == "yuv420p"
        and color_range == "tv"
        and color_space == "bt709"
        and color_primaries == "bt709"
        and color_transfer == "bt709"
    )
    if already_compliant:
        return False

    in_range = "pc" if (color_range == "pc" or pix_fmt.startswith("yuvj")) else "tv"
    in_matrix = "bt601" if color_space in {"bt470bg", "smpte170m", "bt470m"} else "bt709"
    vf = (
        f"scale=in_range={in_range}:out_range=tv:"
        f"in_color_matrix={in_matrix}:out_color_matrix=bt709,format=yuv420p"
    )

    tmp_mp4 = output_mp4.with_name(f".{output_mp4.stem}_conform.mp4")
    cmd = [
        ffmpeg_bin,
        "-y",
        "-v",
        "error",
        "-i",
        str(output_mp4),
        "-vf",
        vf,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-color_range",
        "tv",
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        "-x264-params",
        "colorprim=bt709:transfer=bt709:colormatrix=bt709:fullrange=off",
        "-c:a",
        "copy",
        "-movflags",
        "+faststart",
        str(tmp_mp4),
    ]
    print(
        f"[renderer] Conforming {output_mp4.name} "
        f"({pix_fmt or '?'}/{color_range or '?'}/{color_space or '?'}) -> yuv420p/tv/bt709"
    )
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0 or not tmp_mp4.exists() or tmp_mp4.stat().st_size < 1024:
        if tmp_mp4.exists():
            tmp_mp4.unlink(missing_ok=True)
        print(
            f"[renderer] WARN: ffmpeg conform pass failed (rc={proc.returncode}): "
            f"{(proc.stderr or '')[:200]}"
        )
        return False

    tmp_mp4.replace(output_mp4)
    return True


def _probe_video_duration(ffprobe_bin: str, mp4_path: Path) -> float:
    """Return video container duration in seconds from ffprobe (0.0 on failure)."""
    proc = subprocess.run(
        [
            ffprobe_bin,
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=nw=1:nk=1",
            str(mp4_path),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        return 0.0
    try:
        return max(0.0, float((proc.stdout or "").strip() or 0.0))
    except ValueError:
        return 0.0


def ensure_telegram_size_mp4(mp4_path: Path, max_mb: float = 46.0) -> Path:
    """Squeeze an oversized MP4 via FFmpeg target-bitrate H.264 so Telegram always receives video."""
    if not mp4_path.exists():
        return mp4_path
    limit_bytes = int(max(1.0, float(max_mb)) * 1024 * 1024)
    orig_bytes = mp4_path.stat().st_size
    if orig_bytes <= limit_bytes:
        return mp4_path

    ffmpeg_bin = shutil.which("ffmpeg")
    ffprobe_bin = shutil.which("ffprobe")
    if not ffmpeg_bin or not ffprobe_bin:
        print(
            f"[renderer] WARN: {mp4_path.name} is {orig_bytes / (1024 * 1024):.1f} MB (> {max_mb:.1f} MB) "
            "but ffmpeg/ffprobe unavailable; sending original."
        )
        return mp4_path

    duration_s = _probe_video_duration(ffprobe_bin, mp4_path)
    if duration_s <= 0.5:
        print(f"[renderer] WARN: Could not probe duration for {mp4_path.name}; skipping Telegram squeeze.")
        return mp4_path

    total_kbps = int((float(max_mb) * 0.92 * 8 * 1024) / duration_s)
    audio_kbps = 96 if duration_s > 180 else 128
    video_kbps = max(350, total_kbps - audio_kbps)
    maxrate_kbps = max(video_kbps, int(video_kbps * 1.15))
    bufsize_kbps = video_kbps * 2

    out_tg = mp4_path.with_name(f"{mp4_path.stem}_tg.mp4")
    cmd = [
        ffmpeg_bin,
        "-y",
        "-v",
        "error",
        "-i",
        str(mp4_path),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-b:v",
        f"{video_kbps}k",
        "-maxrate",
        f"{maxrate_kbps}k",
        "-bufsize",
        f"{bufsize_kbps}k",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        f"{audio_kbps}k",
        "-movflags",
        "+faststart",
        str(out_tg),
    ]
    print(
        f"[renderer] Squeezing {mp4_path.name} ({orig_bytes / (1024 * 1024):.1f} MB -> target <={max_mb:.1f} MB; "
        f"v={video_kbps}k a={audio_kbps}k dur={duration_s:.1f}s)"
    )
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0 or not out_tg.exists() or out_tg.stat().st_size < 1024:
        if out_tg.exists():
            out_tg.unlink(missing_ok=True)
        print(
            f"[renderer] WARN: Telegram MP4 squeeze failed (rc={proc.returncode}): "
            f"{(proc.stderr or '')[:200]}"
        )
        return mp4_path
    new_bytes = out_tg.stat().st_size
    if new_bytes >= orig_bytes:
        out_tg.unlink(missing_ok=True)
        return mp4_path
    print(
        f"[renderer] Telegram copy ready: {out_tg.name} "
        f"({new_bytes / (1024 * 1024):.1f} MB)"
    )
    return out_tg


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
            "--timeout=120000",
        ]
        if gl_renderer:
            cmd.append(f"--gl={gl_renderer}")
        print(f"[renderer] Running: {' '.join(cmd)}")
        proc = subprocess.run(cmd, cwd=str(remotion_dir), check=False)
        last_code = proc.returncode
        if proc.returncode == 0 and output_mp4.exists():
            conform_mp4_to_tv_yuv420p(output_mp4)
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
        color_range = str(video_stream.get("color_range") or "")
        color_space = str(video_stream.get("color_space") or "")
        color_primaries = str(video_stream.get("color_primaries") or "")
        color_transfer = str(video_stream.get("color_transfer") or "")
        metrics.update(
            {
                "width": w,
                "height": h,
                "pix_fmt": pix_fmt,
                "color_range": color_range,
                "color_space": color_space,
                "color_primaries": color_primaries,
                "color_transfer": color_transfer,
            }
        )
        if (w, h) != (expected_width, expected_height):
            errors.append(f"Resolution mismatch: got {w}x{h}, expected {expected_width}x{expected_height}")
        if pix_fmt and pix_fmt != "yuv420p":
            warnings.append(f"Pixel format is {pix_fmt} (YouTube prefers yuv420p)")
        if color_range == "pc":
            warnings.append("Video color_range is pc (full range); TV range (tv) is preferred for YouTube")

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
        f"{metrics.get('pix_fmt', '?')}({metrics.get('color_range') or '?'}) "
        f"{metrics.get('duration_s', '?')}s "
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
