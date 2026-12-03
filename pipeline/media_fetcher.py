"""Hybrid vertical B-roll & commercial photo fetcher (Pexels Video/Photo + Openverse fallback)."""

from __future__ import annotations

import shutil
import subprocess
from io import BytesIO
from pathlib import Path
from typing import Any

import httpx
from PIL import Image, ImageOps

from .models import RemotionProps

PEXELS_VIDEO_URL = "https://api.pexels.com/videos/search"
PEXELS_PHOTO_URL = "https://api.pexels.com/v1/search"
OPENVERSE_IMAGE_URL = "https://api.openverse.org/v1/images/"

FALLBACK_QUERIES: tuple[str, ...] = (
    "close up credit card tap",
    "us dollar bills table",
    "paper receipt close up",
    "coffee cup wooden desk",
    "cash register drawer",
    "laptop keyboard coffee",
)

NOISY_OR_NON_US_MEDIA_TERMS: tuple[str, ...] = (
    "advertisement", "poster", "clipart", "vector", "diagram", "screenshot", "logo", "vintage ad",
    "bangkok", "thailand", "big c", "tokyo", "seoul", "china", "india", "rupee", "baht", "yen",
    "euro", "pound", "bazaar", "market stall", "supermarket aisle", "grocery aisle",
)


def _is_clean_broll_metadata(meta_text: str) -> bool:
    """Reject stock assets likely showing foreign signage, logos, or cluttered graphics."""
    lower = (meta_text or "").lower()
    return not any(term in lower for term in NOISY_OR_NON_US_MEDIA_TERMS)


def _trim_and_crop_video(src_mp4: Path, dest_mp4: Path, duration_s: float) -> bool:
    """Scale & center-crop a downloaded stock clip to 1080x1920 silent H.264."""
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        return False
    dest_mp4.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg_bin,
        "-y",
        "-stream_loop",
        "-1",
        "-i",
        str(src_mp4),
        "-t",
        f"{max(1.5, duration_s + 0.3):.2f}",
        "-vf",
        "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30",
        "-an",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "24",
        "-pix_fmt",
        "yuv420p",
        str(dest_mp4),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    return proc.returncode == 0 and dest_mp4.exists() and dest_mp4.stat().st_size > 10_000


def _save_cropped_photo(raw_bytes: bytes, dest_jpg: Path) -> bool:
    """Validate and center-crop a photo cleanly to 1080x1920 JPEG."""
    try:
        with Image.open(BytesIO(raw_bytes)) as img:
            rgb = img.convert("RGB")
            if rgb.width < 400 or rgb.height < 350:
                return False
            fitted = ImageOps.fit(rgb, (1080, 1920), method=Image.Resampling.LANCZOS)
            dest_jpg.parent.mkdir(parents=True, exist_ok=True)
            fitted.save(str(dest_jpg), "JPEG", quality=88)
            return dest_jpg.exists()
    except Exception:
        return False


def _pick_pexels_video_url(video_obj: dict[str, Any]) -> str | None:
    files = video_obj.get("video_files") or []
    mp4s = [f for f in files if str(f.get("file_type", "")).endswith("mp4") and f.get("link")]
    if not mp4s:
        return None
    # Prefer portrait HD clips (720-1080px wide) to minimize download & decode latency
    mp4s.sort(
        key=lambda f: (
            1 if (f.get("height") or 0) >= (f.get("width") or 0) else 0,
            1 if 700 <= (f.get("width") or 0) <= 1440 else 0,
            f.get("width") or 0,
        ),
        reverse=True,
    )
    return str(mp4s[0]["link"])


def _fetch_pexels_video(
    client: httpx.Client,
    api_key: str,
    query: str,
    duration_s: float,
    out_mp4: Path,
    used_ids: set[str],
) -> bool:
    headers = {"Authorization": api_key}
    for orientation in ("portrait", ""):
        params: dict[str, Any] = {"query": query, "per_page": 8}
        if orientation:
            params["orientation"] = orientation
        resp = client.get(PEXELS_VIDEO_URL, params=params, headers=headers)
        if resp.status_code != 200:
            continue
        for vid in resp.json().get("videos", []):
            vid_key = f"pxv:{vid.get('id')}"
            if vid_key in used_ids:
                continue
            if not _is_clean_broll_metadata(f"{vid.get('url', '')} {vid.get('slug', '')}"):
                continue
            link = _pick_pexels_video_url(vid)
            if not link:
                continue
            dl = client.get(link, timeout=30.0)
            if dl.status_code != 200 or len(dl.content) < 20_000:
                continue
            tmp_mp4 = out_mp4.with_suffix(".raw.mp4")
            tmp_mp4.write_bytes(dl.content)
            try:
                if _trim_and_crop_video(tmp_mp4, out_mp4, duration_s):
                    used_ids.add(vid_key)
                    return True
            finally:
                tmp_mp4.unlink(missing_ok=True)
    return False


def _fetch_pexels_photo(
    client: httpx.Client,
    api_key: str,
    query: str,
    out_jpg: Path,
    used_ids: set[str],
) -> bool:
    headers = {"Authorization": api_key}
    resp = client.get(
        PEXELS_PHOTO_URL,
        params={"query": query, "orientation": "portrait", "per_page": 8},
        headers=headers,
    )
    if resp.status_code != 200:
        return False
    for photo in resp.json().get("photos", []):
        key = f"pxp:{photo.get('id')}"
        if key in used_ids:
            continue
        if not _is_clean_broll_metadata(f"{photo.get('alt', '')} {photo.get('url', '')}"):
            continue
        src = (photo.get("src") or {}).get("large2x") or (photo.get("src") or {}).get("large")
        if not src:
            continue
        dl = client.get(src, timeout=20.0)
        if dl.status_code == 200 and _save_cropped_photo(dl.content, out_jpg):
            used_ids.add(key)
            return True
    return False


def _fetch_openverse_photo(
    client: httpx.Client,
    query: str,
    out_jpg: Path,
    used_ids: set[str],
) -> bool:
    resp = client.get(
        OPENVERSE_IMAGE_URL,
        params={
            "q": query,
            "license_type": "commercial",
            "mature": "false",
            "page_size": 12,
        },
        headers={"User-Agent": "AmericanMarkupStudio/1.0"},
    )
    if resp.status_code != 200:
        return False
    results = resp.json().get("results", [])
    clean_results = [
        r for r in results
        if _is_clean_broll_metadata(f"{r.get('title') or ''} {r.get('url') or ''}")
    ] or results
    # Prefer crisp portrait/clean photography >= 600px
    clean_results.sort(
        key=lambda r: (
            1 if (r.get("height") or 0) >= (r.get("width") or 0) else 0,
            min(1600, r.get("width") or 0),
        ),
        reverse=True,
    )
    for item in clean_results:
        url = str(item.get("url") or "").strip()
        if not url or url in used_ids:
            continue
        ext = url.split("?")[0].lower()
        if ext.endswith((".svg", ".gif")):
            continue
        if (item.get("width") or 0) < 550 or (item.get("height") or 0) < 400:
            continue
        try:
            dl = client.get(url, timeout=15.0)
            if dl.status_code == 200 and _save_cropped_photo(dl.content, out_jpg):
                used_ids.add(url)
                return True
        except Exception:
            continue
    return False


def populate_scene_broll(
    *,
    props: RemotionProps,
    broll_dir: Path,
    pexels_api_key: str = "",
) -> RemotionProps:
    """Populate each scene with real vertical B-roll video (Pexels) or commercial photo fallback."""
    if broll_dir.exists():
        shutil.rmtree(broll_dir, ignore_errors=True)
    broll_dir.mkdir(parents=True, exist_ok=True)

    used_ids: set[str] = set()
    with httpx.Client(timeout=15.0, follow_redirects=True) as client:
        for idx, scene in enumerate(props.scenes):
            raw_query = str(scene.data.get("broll_query") or "").strip()
            short_query = " ".join(raw_query.split()[:2]) if raw_query else ""
            queries = [q for q in (raw_query, short_query, FALLBACK_QUERIES[idx % len(FALLBACK_QUERIES)]) if q]
            dur_s = scene.durationInFrames / float(props.fps or 30)

            out_mp4 = broll_dir / f"scene_{idx}.mp4"
            out_jpg = broll_dir / f"scene_{idx}.jpg"
            assigned = False

            for q in queries:
                try:
                    if pexels_api_key and _fetch_pexels_video(client, pexels_api_key, q, dur_s, out_mp4, used_ids):
                        scene.mediaFile = f"broll/scene_{idx}.mp4"
                        scene.mediaType = "video"
                        assigned = True
                        break
                    if pexels_api_key and _fetch_pexels_photo(client, pexels_api_key, q, out_jpg, used_ids):
                        scene.mediaFile = f"broll/scene_{idx}.jpg"
                        scene.mediaType = "image"
                        assigned = True
                        break
                    if _fetch_openverse_photo(client, q, out_jpg, used_ids):
                        scene.mediaFile = f"broll/scene_{idx}.jpg"
                        scene.mediaType = "image"
                        assigned = True
                        break
                except Exception as exc:
                    print(f"[media] Warning for scene {idx} query='{q}': {exc}")

            if not assigned:
                scene.mediaFile = ""
                scene.mediaType = "none"
            else:
                print(f"[media] Scene {idx} ({scene.scene_type}) -> {scene.mediaType}: {scene.mediaFile}")

    return props
