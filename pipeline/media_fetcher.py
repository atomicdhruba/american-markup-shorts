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
    "analytics", "dashboard", "followers", "subscribers", "subscriber", "youtube", "tiktok",
    "instagram", "social media", "phone screen", "smartphone screen", "app screen", "laptop screen",
    "stock chart", "candlestick", "infographic",
    "bangkok", "thailand", "big c", "tokyo", "seoul", "china", "india", "rupee", "baht", "yen",
    "euro", "pound", "bazaar", "market stall", "supermarket aisle", "grocery aisle",
)

HOOK_ABSTRACT_SCREEN_TERMS: tuple[str, ...] = (
    "phone", "smartphone", "app", "screen", "dashboard", "analytics", "chart", "graph",
    "laptop", "tablet", "website", "interface", "metrics", "software", "ui",
)


def sanitize_hook_broll_query(query: str) -> str:
    """Replace abstract screen/dashboard queries on Scene 0 with tangible real-world B-roll."""
    clean = " ".join((query or "").split())
    lower = f" {clean.lower()} "
    if not clean or any(f" {term} " in lower or term in lower.split() for term in HOOK_ABSTRACT_SCREEN_TERMS):
        return FALLBACK_QUERIES[0]
    return clean


def _is_clean_broll_metadata(meta_text: str) -> bool:
    """Reject stock assets likely showing foreign signage, logos, or cluttered graphics."""
    lower = (meta_text or "").lower()
    return not any(term in lower for term in NOISY_OR_NON_US_MEDIA_TERMS)


def _trim_and_crop_video(
    src_mp4: Path,
    dest_mp4: Path,
    duration_s: float,
    *,
    target_w: int = 1080,
    target_h: int = 1920,
) -> bool:
    """Scale & center-crop a downloaded stock clip to target WxH silent H.264."""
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
        f"scale={target_w}:{target_h}:force_original_aspect_ratio=increase,crop={target_w}:{target_h},fps=30",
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


def _save_cropped_photo(
    raw_bytes: bytes,
    dest_jpg: Path,
    *,
    target_w: int = 1080,
    target_h: int = 1920,
) -> bool:
    """Validate and center-crop a photo cleanly to target WxH JPEG."""
    try:
        with Image.open(BytesIO(raw_bytes)) as img:
            rgb = img.convert("RGB")
            if rgb.width < 400 or rgb.height < 350:
                return False
            fitted = ImageOps.fit(rgb, (target_w, target_h), method=Image.Resampling.LANCZOS)
            dest_jpg.parent.mkdir(parents=True, exist_ok=True)
            fitted.save(str(dest_jpg), "JPEG", quality=88)
            return dest_jpg.exists()
    except Exception:
        return False


def _pick_pexels_video_url(video_obj: dict[str, Any], *, prefer_landscape: bool = False) -> str | None:
    files = video_obj.get("video_files") or []
    mp4s = [f for f in files if str(f.get("file_type", "")).endswith("mp4") and f.get("link")]
    if not mp4s:
        return None
    # Prefer matching orientation HD clips to minimize download & crop distortion
    mp4s.sort(
        key=lambda f: (
            1 if (
                (f.get("width") or 0) >= (f.get("height") or 0)
                if prefer_landscape
                else (f.get("height") or 0) >= (f.get("width") or 0)
            ) else 0,
            1 if 700 <= (f.get("width") or 0) <= 1920 else 0,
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
    *,
    target_w: int = 1080,
    target_h: int = 1920,
) -> bool:
    headers = {"Authorization": api_key}
    prefer_landscape = target_w > target_h
    primary_orient = "landscape" if prefer_landscape else "portrait"
    for orientation in (primary_orient, ""):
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
            link = _pick_pexels_video_url(vid, prefer_landscape=prefer_landscape)
            if not link:
                continue
            dl = client.get(link, timeout=30.0)
            if dl.status_code != 200 or len(dl.content) < 20_000:
                continue
            tmp_mp4 = out_mp4.with_suffix(".raw.mp4")
            tmp_mp4.write_bytes(dl.content)
            try:
                if _trim_and_crop_video(tmp_mp4, out_mp4, duration_s, target_w=target_w, target_h=target_h):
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
    *,
    target_w: int = 1080,
    target_h: int = 1920,
) -> bool:
    headers = {"Authorization": api_key}
    orientation = "landscape" if target_w > target_h else "portrait"
    resp = client.get(
        PEXELS_PHOTO_URL,
        params={"query": query, "orientation": orientation, "per_page": 8},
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
        if dl.status_code == 200 and _save_cropped_photo(dl.content, out_jpg, target_w=target_w, target_h=target_h):
            used_ids.add(key)
            return True
    return False


def _fetch_openverse_photo(
    client: httpx.Client,
    query: str,
    out_jpg: Path,
    used_ids: set[str],
    *,
    target_w: int = 1080,
    target_h: int = 1920,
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
    prefer_landscape = target_w > target_h
    clean_results.sort(
        key=lambda r: (
            1 if (
                (r.get("width") or 0) >= (r.get("height") or 0)
                if prefer_landscape
                else (r.get("height") or 0) >= (r.get("width") or 0)
            ) else 0,
            min(1920, r.get("width") or 0),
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
            if dl.status_code == 200 and _save_cropped_photo(dl.content, out_jpg, target_w=target_w, target_h=target_h):
                used_ids.add(url)
                return True
        except Exception:
            continue
    return False


def _assign_scene_clip(
    *,
    client: httpx.Client,
    pexels_api_key: str,
    queries: list[str],
    duration_s: float,
    out_stem: Path,
    rel_stem: str,
    used_ids: set[str],
    target_w: int = 1080,
    target_h: int = 1920,
) -> tuple[str, str] | None:
    """Fetch primary or alternate portrait/landscape video/photo clip into out_stem.{mp4,jpg}."""
    out_mp4 = out_stem.with_suffix(".mp4")
    out_jpg = out_stem.with_suffix(".jpg")
    is_portrait_default = target_w == 1080 and target_h == 1920
    for q in queries:
        try:
            if pexels_api_key:
                ok_vid = (
                    _fetch_pexels_video(client, pexels_api_key, q, duration_s, out_mp4, used_ids)
                    if is_portrait_default
                    else _fetch_pexels_video(client, pexels_api_key, q, duration_s, out_mp4, used_ids, target_w=target_w, target_h=target_h)
                )
                if ok_vid:
                    return f"{rel_stem}.mp4", "video"
                ok_photo = (
                    _fetch_pexels_photo(client, pexels_api_key, q, out_jpg, used_ids)
                    if is_portrait_default
                    else _fetch_pexels_photo(client, pexels_api_key, q, out_jpg, used_ids, target_w=target_w, target_h=target_h)
                )
                if ok_photo:
                    return f"{rel_stem}.jpg", "image"
            if _fetch_openverse_photo(client, q, out_jpg, used_ids, target_w=target_w, target_h=target_h):
                return f"{rel_stem}.jpg", "image"
        except Exception as exc:
            print(f"[media] Warning for query='{q}': {exc}")
    return None


def populate_scene_broll(
    *,
    props: RemotionProps,
    broll_dir: Path,
    pexels_api_key: str = "",
) -> RemotionProps:
    """Populate each scene with real vertical/landscape B-roll (plus second cut on longer middle scenes)."""
    if broll_dir.exists():
        shutil.rmtree(broll_dir, ignore_errors=True)
    broll_dir.mkdir(parents=True, exist_ok=True)

    target_w = int(props.width or 1080)
    target_h = int(props.height or 1920)
    used_ids: set[str] = set()
    total_scenes = len(props.scenes)
    with httpx.Client(timeout=15.0, follow_redirects=True) as client:
        for idx, scene in enumerate(props.scenes):
            raw_query = str(scene.data.get("broll_query") or "").strip()
            if idx == 0:
                raw_query = sanitize_hook_broll_query(raw_query)
            short_query = " ".join(raw_query.split()[:2]) if raw_query else ""
            primary_queries = [q for q in (raw_query, short_query, FALLBACK_QUERIES[idx % len(FALLBACK_QUERIES)]) if q]
            dur_s = scene.durationInFrames / float(props.fps or 30)

            enable_multi_cut = 0 < idx < total_scenes - 1 and dur_s >= 2.7
            primary_dur = (dur_s * 0.56) if enable_multi_cut else dur_s

            res = _assign_scene_clip(
                client=client,
                pexels_api_key=pexels_api_key,
                queries=primary_queries,
                duration_s=primary_dur,
                out_stem=broll_dir / f"scene_{idx}",
                rel_stem=f"broll/scene_{idx}",
                used_ids=used_ids,
                target_w=target_w,
                target_h=target_h,
            )
            if not res:
                scene.mediaFile = ""
                scene.mediaType = "none"
                scene.mediaFileAlt = ""
                scene.mediaTypeAlt = "none"
                continue

            scene.mediaFile, scene.mediaType = res  # type: ignore[assignment]
            alt_tag = ""
            if enable_multi_cut:
                alt_fallback = FALLBACK_QUERIES[(idx + 2) % len(FALLBACK_QUERIES)]
                alt_queries = [q for q in (short_query, raw_query, alt_fallback) if q]
                alt_res = _assign_scene_clip(
                    client=client,
                    pexels_api_key=pexels_api_key,
                    queries=alt_queries,
                    duration_s=dur_s * 0.56,
                    out_stem=broll_dir / f"scene_{idx}_b",
                    rel_stem=f"broll/scene_{idx}_b",
                    used_ids=used_ids,
                    target_w=target_w,
                    target_h=target_h,
                )
                if alt_res:
                    scene.mediaFileAlt, scene.mediaTypeAlt = alt_res  # type: ignore[assignment]
                    alt_tag = f" + {scene.mediaTypeAlt}: {scene.mediaFileAlt}"
            print(f"[media] Scene {idx} ({scene.scene_type}) -> {scene.mediaType}: {scene.mediaFile}{alt_tag}")

    return props
