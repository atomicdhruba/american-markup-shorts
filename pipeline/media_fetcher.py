"""Hybrid vertical B-roll & commercial photo fetcher (Pexels Video/Photo + Openverse fallback)."""

from __future__ import annotations

import contextvars
import shutil
import subprocess
from io import BytesIO
from pathlib import Path
from typing import Any, Callable

import httpx
from PIL import Image, ImageOps, ImageStat

from .models import RemotionProps

PEXELS_VIDEO_URL = "https://api.pexels.com/videos/search"
PEXELS_PHOTO_URL = "https://api.pexels.com/v1/search"
PIXABAY_VIDEO_URL = "https://pixabay.com/api/videos/"
PIXABAY_PHOTO_URL = "https://pixabay.com/api/"
OPENVERSE_IMAGE_URL = "https://api.openverse.org/v1/images/"
WIKIMEDIA_API_URL = "https://commons.wikimedia.org/w/api.php"
ARCHIVE_ORG_SEARCH_URL = "https://archive.org/advancedsearch.php"
ARCHIVE_ORG_METADATA_URL = "https://archive.org/metadata"
ARCHIVE_ORG_DOWNLOAD_URL = "https://archive.org/download"

FALLBACK_QUERIES: tuple[str, ...] = (
    "dark moody credit card payment",
    "us dollar bills dark table",
    "cash register checkout moody",
    "espresso pour dark cafe",
    "city financial district night",
    "receipt paper dark desk",
)

NOISY_OR_NON_US_MEDIA_TERMS: tuple[str, ...] = (
    "advertisement", "poster", "clipart", "vector", "diagram", "screenshot", "logo", "vintage ad",
    "analytics", "dashboard", "followers", "subscribers", "subscriber", "youtube", "tiktok",
    "instagram", "social media", "phone screen", "smartphone screen", "app screen", "laptop screen",
    "stock chart", "candlestick", "infographic",
    "white-background", "white background", "isolated", "green-screen", "green screen",
    "cartoon", "3d-render", "animation", "confetti", "neon-sign",
    "bangkok", "thailand", "big c", "tokyo", "seoul", "china", "india", "rupee", "baht", "yen",
    "euro", "pound", "bazaar", "market stall", "supermarket aisle", "grocery aisle",
)

HOOK_ABSTRACT_SCREEN_TERMS: tuple[str, ...] = (
    "phone", "smartphone", "app", "screen", "dashboard", "analytics", "chart", "graph",
    "laptop", "tablet", "website", "interface", "metrics", "software", "ui",
)


HOOK_SEMANTIC_BROLL_RULES: tuple[tuple[tuple[str, ...], tuple[str, str]], ...] = (
    (("coffee", "starbucks", "cafe", "latte", "espresso"), ("barista pouring iced coffee cup", "espresso machine extraction closeup")),
    (("airline", "flight", "airport", "baggage", "delta", "united"), ("airplane boarding gate luggage", "airport terminal window evening")),
    (("netflix", "streaming", "spotify", "hulu", "disney"), ("person holding tv remote living room", "dark home theater glowing screen")),
    (("delivery", "doordash", "uber", "food", "mcdonald", "burger", "chipotle"), ("fast food drive thru paper bag", "restaurant kitchen grill closeup")),
    (("amazon", "shipping", "package", "prime", "warehouse"), ("cardboard delivery box doorstep", "warehouse conveyor boxes moody")),
    (("grocery", "costco", "walmart", "supermarket", "target"), ("shopping cart grocery checkout belt", "retail store aisle dark moody")),
    (("hotel", "resort", "airbnb"), ("hotel lobby key card desk", "luxury hotel corridor moody")),
    (("ticket", "concert", "ticketmaster", "stadium"), ("crowded concert stage lights", "arena spotlight crowd dark")),
    (("printer", "ink", "apple", "iphone", "nvidia", "tesla", "laptop", "chip", "gpu", "ai", "cloud"), ("unboxing electronics box desk", "dark server rack lights moody")),
    (("bank", "card", "credit", "swipe", "cash", "visa", "mastercard", "fee", "checkout", "receipt"), ("dark moody credit card payment", "us dollar bills dark table")),
)

_TARGET_MOOD_CTX: contextvars.ContextVar[tuple[float, float] | None] = contextvars.ContextVar(
    "_target_broll_mood", default=None
)
_LAST_PICKED_MOOD_CTX: contextvars.ContextVar[tuple[float, float] | None] = contextvars.ContextVar(
    "_last_picked_broll_mood", default=None
)
_VISION_SELECTOR_CTX: contextvars.ContextVar[Callable[[list[bytes], str, str], int] | None] = (
    contextvars.ContextVar("_broll_vision_selector", default=None)
)
_SCENE_CONTEXT_CTX: contextvars.ContextVar[str] = contextvars.ContextVar(
    "_broll_scene_context", default=""
)


def _match_domain_pair(text: str) -> tuple[str, str] | None:
    lower = (text or "").lower()
    for keywords, pair in HOOK_SEMANTIC_BROLL_RULES:
        if any(kw in lower for kw in keywords):
            return pair
    return None


def sanitize_hook_broll_query(query: str, topic_title: str = "") -> str:
    """Replace abstract screen/dashboard queries with topic-matched real-world B-roll."""
    clean = " ".join((query or "").split())
    lower = f" {clean.lower()} "
    if not clean or any(f" {term} " in lower or term in lower.split() for term in HOOK_ABSTRACT_SCREEN_TERMS):
        pair = _match_domain_pair(f"{topic_title} {clean}")
        return pair[0] if pair else "cash register receipt checkout"
    return clean


def sanitize_scene_broll_query(query: str, *, scene_idx: int, topic_title: str = "", scene_hint: str = "") -> str:
    """Block distracting app/analytics screen queries across every scene, preserving domain continuity."""
    clean = " ".join((query or "").split())
    lower = f" {clean.lower()} "
    if not clean or any(f" {term} " in lower or term in lower.split() for term in HOOK_ABSTRACT_SCREEN_TERMS):
        pair = _match_domain_pair(f"{topic_title} {scene_hint} {clean}")
        if pair:
            return pair[scene_idx % 2]
        return "cash register receipt checkout" if scene_idx == 0 else FALLBACK_QUERIES[scene_idx % len(FALLBACK_QUERIES)]
    return clean


def topic_coherent_fallback(topic_title: str, raw_query: str, *, idx: int, alt: bool = False) -> str:
    """Keep fallback & secondary-cut B-roll anchored inside the same real-world domain."""
    pair = _match_domain_pair(f"{topic_title} {raw_query}")
    if pair:
        return pair[1] if alt else pair[0]
    offset = idx + (2 if alt else 0)
    return FALLBACK_QUERIES[offset % len(FALLBACK_QUERIES)]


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
    seek_s: float = 0.0,
) -> bool:
    """Scale & center-crop a downloaded stock clip to target WxH silent H.264."""
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        return False
    dest_mp4.parent.mkdir(parents=True, exist_ok=True)
    cmd = [ffmpeg_bin, "-y", "-stream_loop", "-1"]
    if seek_s > 0.0:
        cmd.extend(["-ss", f"{seek_s:.2f}"])
    cmd.extend([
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
    ])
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


def _analyze_thumbnail_mood(raw_bytes: bytes) -> tuple[float, float, float, float] | None:
    """Inspect a small preview image returning (lum, warmth, sat, center_clutter)."""
    try:
        with Image.open(BytesIO(raw_bytes)) as img:
            small = img.convert("RGB").resize((64, 64), Image.Resampling.BILINEAR)
            r_m, g_m, b_m = ImageStat.Stat(small).mean
            lum = 0.299 * r_m + 0.587 * g_m + 0.114 * b_m
            warmth = (r_m - b_m) / 255.0
            sat = (max(r_m, g_m, b_m) - min(r_m, g_m, b_m)) / 255.0
            center = small.crop((13, 13, 51, 51)).convert("L")
            clutter = float(ImageStat.Stat(center).stddev[0])
            return lum, warmth, sat, clutter
    except Exception:
        return None


def _score_visual_mood(mood: tuple[float, float, float, float], target_mood: tuple[float, float] | None) -> float:
    """Prefer clean dark-to-mid editorial B-roll and reward lighting/warmth consistency with Scene 0."""
    lum, warmth, sat, clutter = mood
    score = 0.0
    if 42.0 <= lum <= 148.0:
        score += 5.0
    elif lum > 180.0:
        score -= 7.0
    elif lum < 24.0:
        score -= 3.0

    if 0.08 <= sat <= 0.48:
        score += 2.0
    elif sat > 0.65:
        score -= 4.0

    if 14.0 <= clutter <= 58.0:
        score += 2.5
    elif clutter > 78.0:
        score -= 4.0

    if target_mood is not None:
        ref_lum, ref_warmth = target_mood
        score -= abs(lum - ref_lum) / 25.0
        score -= abs(warmth - ref_warmth) * 8.0
    return score


def _score_pexels_video_candidate(vid: dict[str, Any], *, prefer_landscape: bool) -> float:
    """Prefer moody/editorial physical clips in matching orientation over bright white studio stock."""
    meta = f"{vid.get('url', '')} {vid.get('slug', '')}".lower()
    score = 0.0
    if any(t in meta for t in ("dark", "moody", "night", "closeup", "close-up", "macro", "cash", "store", "coffee", "receipt", "city")):
        score += 3.0
    if any(t in meta for t in ("white-wall", "bright-white", "studio-white", "blank-screen")):
        score -= 5.0
    w = float(vid.get("width") or 0)
    h = float(vid.get("height") or 0)
    if w > 0 and h > 0:
        is_land = w > h
        if is_land == prefer_landscape:
            score += 2.0
    if float(vid.get("duration") or 0) >= 5.0:
        score += 1.5
    return score


def _score_pexels_photo_candidate(photo: dict[str, Any], target_mood: tuple[float, float] | None = None) -> float:
    """Prefer rich mid/dark-tone photos over blown-out white backgrounds and match Scene 0 lighting."""
    score = 0.0
    avg_hex = str(photo.get("avg_color") or "").lstrip("#")
    if len(avg_hex) == 6:
        try:
            r, g, b = int(avg_hex[0:2], 16), int(avg_hex[2:4], 16), int(avg_hex[4:6], 16)
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            warmth = (r - b) / 255.0
            if 35 <= lum <= 155:
                score += 4.0
            elif lum > 185:
                score -= 6.0
            if target_mood is not None:
                ref_lum, ref_warmth = target_mood
                score -= abs(lum - ref_lum) / 25.0
                score -= abs(warmth - ref_warmth) * 8.0
        except ValueError:
            pass
    alt = str(photo.get("alt") or "").lower()
    if any(t in alt for t in ("dark", "moody", "night", "close-up", "macro", "receipt", "coffee", "store")):
        score += 2.0
    return score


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
    target_mood = _TARGET_MOOD_CTX.get()
    for orientation in (primary_orient, ""):
        params: dict[str, Any] = {"query": query, "per_page": 12}
        if orientation:
            params["orientation"] = orientation
        resp = client.get(PEXELS_VIDEO_URL, params=params, headers=headers)
        if resp.status_code != 200:
            continue
        clean_videos = [
            v for v in resp.json().get("videos", [])
            if f"pxv:{v.get('id')}" not in used_ids
            and _is_clean_broll_metadata(f"{v.get('url', '')} {v.get('slug', '')}")
        ]
        clean_videos.sort(
            key=lambda v: _score_pexels_video_candidate(v, prefer_landscape=prefer_landscape),
            reverse=True,
        )
        # Pixel-score top 5 preview thumbnails (<15KB each) before downloading full MP4s
        scored_videos: list[tuple[float, tuple[float, float] | None, bytes | None, dict[str, Any]]] = []
        for idx_v, vid in enumerate(clean_videos):
            base_score = _score_pexels_video_candidate(vid, prefer_landscape=prefer_landscape)
            thumb_mood: tuple[float, float] | None = None
            thumb_bytes: bytes | None = None
            if idx_v < 5:
                thumb_url = str(vid.get("image") or "").strip()
                if not thumb_url:
                    pics = vid.get("video_pictures") or []
                    if pics:
                        thumb_url = str(pics[0].get("picture") or "").strip()
                if thumb_url:
                    try:
                        tr = client.get(thumb_url, timeout=5.0)
                        if tr.status_code == 200:
                            thumb_bytes = tr.content
                            analyzed = _analyze_thumbnail_mood(thumb_bytes)
                            if analyzed is not None:
                                base_score += _score_visual_mood(analyzed, target_mood)
                                thumb_mood = (analyzed[0], analyzed[1])
                    except Exception:
                        pass
            scored_videos.append((base_score, thumb_mood, thumb_bytes, vid))
        scored_videos.sort(key=lambda item: item[0], reverse=True)

        vision_selector = _VISION_SELECTOR_CTX.get()
        scene_context = _SCENE_CONTEXT_CTX.get()
        if vision_selector is not None and scored_videos:
            vision_candidates = [item for item in scored_videos[:4] if item[2] is not None]
            if len(vision_candidates) >= 2:
                try:
                    best_rel = int(
                        vision_selector([c[2] for c in vision_candidates if c[2] is not None], query, scene_context)
                    )
                    if 0 <= best_rel < len(vision_candidates):
                        chosen = vision_candidates[best_rel]
                        scored_videos = [chosen] + [x for x in scored_videos if x is not chosen]
                except Exception as exc:
                    print(f"[media] Vision selector skipped ({type(exc).__name__}); using heuristic pick.")

        for _, thumb_mood, _, vid in scored_videos:
            vid_key = f"pxv:{vid.get('id')}"
            link = _pick_pexels_video_url(vid, prefer_landscape=prefer_landscape)
            if not link:
                continue
            dl = client.get(link, timeout=30.0)
            if dl.status_code != 200 or len(dl.content) < 20_000:
                continue
            tmp_mp4 = out_mp4.with_suffix(".raw.mp4")
            tmp_mp4.write_bytes(dl.content)
            vid_dur = float(vid.get("duration") or 0.0)
            if vid_dur >= duration_s + 1.8:
                seek_s = min(1.5, vid_dur * 0.30)
            elif vid_dur >= duration_s + 0.7:
                seek_s = 0.55
            else:
                seek_s = 0.0
            try:
                if _trim_and_crop_video(
                    tmp_mp4,
                    out_mp4,
                    duration_s,
                    target_w=target_w,
                    target_h=target_h,
                    seek_s=seek_s,
                ):
                    used_ids.add(vid_key)
                    if thumb_mood is not None:
                        _LAST_PICKED_MOOD_CTX.set(thumb_mood)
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
        params={"query": query, "orientation": orientation, "per_page": 12},
        headers=headers,
    )
    if resp.status_code != 200:
        return False
    target_mood = _TARGET_MOOD_CTX.get()
    photos = sorted(
        resp.json().get("photos", []),
        key=lambda p: _score_pexels_photo_candidate(p, target_mood),
        reverse=True,
    )
    for photo in photos:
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


def _is_commercial_safe_license_text(license_text: str) -> bool:
    """Allow Public Domain / CC0 / CC-BY licenses while rejecting NC/ND/SA/restricted terms."""
    lower = (license_text or "").strip().lower()
    if not lower:
        return False
    if any(bad in lower for bad in ("-nc", "noncommercial", "non-commercial", "-nd", "noderiv", "-sa", "sharealike", "share-alike", "fair use", "copyright")):
        return False
    return (
        "publicdomain" in lower
        or "public domain" in lower
        or "cc0" in lower
        or "cc-by" in lower
        or "cc by" in lower
        or "/licenses/by/" in lower
        or lower in {"pdm", "pd"}
    )


def _fetch_pixabay_video(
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
    resp = client.get(
        PIXABAY_VIDEO_URL,
        params={"key": api_key, "q": query, "per_page": 10, "safesearch": "true"},
    )
    if resp.status_code != 200:
        return False
    hits = resp.json().get("hits") or []
    prefer_landscape = target_w > target_h
    for hit in hits:
        key = f"pxbv:{hit.get('id')}"
        if key in used_ids:
            continue
        if not _is_clean_broll_metadata(f"{hit.get('tags', '')} {hit.get('pageURL', '')}"):
            continue
        videos = hit.get("videos") or {}
        chosen = None
        for tier in ("large", "medium", "small"):
            cand = videos.get(tier) or {}
            url = str(cand.get("url") or "").strip()
            cw = int(cand.get("width") or 0)
            ch = int(cand.get("height") or 0)
            if not url or min(cw, ch) < 500:
                continue
            if prefer_landscape and cw >= ch:
                chosen = url
                break
            if not prefer_landscape and ch >= cw:
                chosen = url
                break
            if chosen is None:
                chosen = url
        if not chosen:
            continue
        raw_mp4 = out_mp4.with_suffix(".raw.mp4")
        try:
            dl = client.get(chosen, timeout=25.0)
            if dl.status_code != 200 or len(dl.content) < 50_000:
                continue
            raw_mp4.write_bytes(dl.content)
            if _trim_and_crop_video(raw_mp4, out_mp4, duration_s, target_w=target_w, target_h=target_h):
                used_ids.add(key)
                return True
        finally:
            raw_mp4.unlink(missing_ok=True)
    return False


def _fetch_pixabay_photo(
    client: httpx.Client,
    api_key: str,
    query: str,
    out_jpg: Path,
    used_ids: set[str],
    *,
    target_w: int = 1080,
    target_h: int = 1920,
) -> bool:
    orientation = "horizontal" if target_w > target_h else "vertical"
    resp = client.get(
        PIXABAY_PHOTO_URL,
        params={
            "key": api_key,
            "q": query,
            "image_type": "photo",
            "orientation": orientation,
            "safesearch": "true",
            "per_page": 10,
        },
    )
    if resp.status_code != 200:
        return False
    for hit in resp.json().get("hits") or []:
        key = f"pxbp:{hit.get('id')}"
        if key in used_ids:
            continue
        if not _is_clean_broll_metadata(f"{hit.get('tags', '')} {hit.get('pageURL', '')}"):
            continue
        src = str(hit.get("largeImageURL") or hit.get("webformatURL") or "").strip()
        if not src:
            continue
        dl = client.get(src, timeout=18.0)
        if dl.status_code == 200 and _save_cropped_photo(dl.content, out_jpg, target_w=target_w, target_h=target_h):
            used_ids.add(key)
            return True
    return False


def _fetch_wikimedia_photo(
    client: httpx.Client,
    query: str,
    out_jpg: Path,
    used_ids: set[str],
    *,
    target_w: int = 1080,
    target_h: int = 1920,
) -> bool:
    """Fetch commercial-safe (PD/CC0/CC-BY) photo from Wikimedia Commons API (no key needed)."""
    resp = client.get(
        WIKIMEDIA_API_URL,
        params={
            "action": "query",
            "generator": "search",
            "gsrsearch": f"{query} filetype:bitmap",
            "gsrnamespace": 6,
            "gsrlimit": 12,
            "prop": "imageinfo",
            "iiprop": "url|size|mime|extmetadata",
            "iiurlwidth": 1280,
            "format": "json",
        },
        headers={"User-Agent": "AmericanMarkupStudio/1.0"},
    )
    if resp.status_code != 200:
        return False
    pages = (resp.json().get("query") or {}).get("pages") or {}
    for page_id, page in pages.items():
        key = f"wm:{page_id}"
        if key in used_ids:
            continue
        title = str(page.get("title") or "")
        info_list = page.get("imageinfo") or []
        if not info_list:
            continue
        info = info_list[0]
        mime = str(info.get("mime") or "").lower()
        if mime not in {"image/jpeg", "image/png", "image/webp"}:
            continue
        if int(info.get("width") or 0) < 550 or int(info.get("height") or 0) < 400:
            continue
        ext = info.get("extmetadata") or {}
        lic_str = " ".join(
            str((ext.get(field) or {}).get("value") or "")
            for field in ("LicenseShortName", "License", "LicenseUrl", "UsageTerms")
        )
        if not _is_commercial_safe_license_text(lic_str):
            continue
        desc_str = str((ext.get("ImageDescription") or {}).get("value") or "")
        if not _is_clean_broll_metadata(f"{title} {desc_str}"):
            continue
        dl_url = str(info.get("thumburl") or info.get("url") or "").strip()
        if not dl_url:
            continue
        try:
            dl = client.get(dl_url, timeout=18.0, headers={"User-Agent": "AmericanMarkupStudio/1.0"})
            if dl.status_code == 200 and _save_cropped_photo(dl.content, out_jpg, target_w=target_w, target_h=target_h):
                used_ids.add(key)
                return True
        except Exception:
            continue
    return False


def _fetch_archive_org_photo(
    client: httpx.Client,
    query: str,
    out_jpg: Path,
    used_ids: set[str],
    *,
    target_w: int = 1080,
    target_h: int = 1920,
) -> bool:
    """Fetch archival commercial-safe (PD/CC0/CC-BY) still image from Internet Archive."""
    resp = client.get(
        ARCHIVE_ORG_SEARCH_URL,
        params={
            "q": f"({query}) AND mediatype:image",
            "fl[]": ["identifier", "title", "licenseurl"],
            "rows": 8,
            "page": 1,
            "output": "json",
        },
        headers={"User-Agent": "AmericanMarkupStudio/1.0"},
    )
    if resp.status_code != 200:
        return False
    docs = (resp.json().get("response") or {}).get("docs") or []
    for doc in docs:
        ident = str(doc.get("identifier") or "").strip()
        if not ident:
            continue
        key = f"ia:{ident}"
        if key in used_ids:
            continue
        lic_url = str(doc.get("licenseurl") or "")
        if not _is_commercial_safe_license_text(lic_url):
            continue
        if not _is_clean_broll_metadata(f"{doc.get('title') or ''} {ident}"):
            continue
        try:
            meta_resp = client.get(f"{ARCHIVE_ORG_METADATA_URL}/{ident}/files", timeout=15.0)
            if meta_resp.status_code != 200:
                continue
            files = meta_resp.json().get("result") or []
            img_name = ""
            for f in files:
                fname = str(f.get("name") or "")
                low = fname.lower()
                if not low.endswith((".jpg", ".jpeg", ".png")):
                    continue
                if "_thumb" in low or "ia_thumb" in low:
                    continue
                if int(str(f.get("size") or "0") or 0) < 25_000:
                    continue
                img_name = fname
                break
            if not img_name:
                continue
            dl = client.get(f"{ARCHIVE_ORG_DOWNLOAD_URL}/{ident}/{img_name}", timeout=20.0)
            if dl.status_code != 200:
                continue
            with Image.open(BytesIO(dl.content)) as probe_im:
                if probe_im.width < 550 or probe_im.height < 400:
                    continue
            if _save_cropped_photo(dl.content, out_jpg, target_w=target_w, target_h=target_h):
                used_ids.add(key)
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
    pixabay_api_key: str = "",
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
            if pixabay_api_key and _fetch_pixabay_video(
                client, pixabay_api_key, q, duration_s, out_mp4, used_ids, target_w=target_w, target_h=target_h
            ):
                return f"{rel_stem}.mp4", "video"
            if pexels_api_key:
                ok_photo = (
                    _fetch_pexels_photo(client, pexels_api_key, q, out_jpg, used_ids)
                    if is_portrait_default
                    else _fetch_pexels_photo(client, pexels_api_key, q, out_jpg, used_ids, target_w=target_w, target_h=target_h)
                )
                if ok_photo:
                    return f"{rel_stem}.jpg", "image"
            if pixabay_api_key and _fetch_pixabay_photo(
                client, pixabay_api_key, q, out_jpg, used_ids, target_w=target_w, target_h=target_h
            ):
                return f"{rel_stem}.jpg", "image"
            if _fetch_openverse_photo(client, q, out_jpg, used_ids, target_w=target_w, target_h=target_h):
                return f"{rel_stem}.jpg", "image"
            if _fetch_wikimedia_photo(client, q, out_jpg, used_ids, target_w=target_w, target_h=target_h):
                return f"{rel_stem}.jpg", "image"
            if _fetch_archive_org_photo(client, q, out_jpg, used_ids, target_w=target_w, target_h=target_h):
                return f"{rel_stem}.jpg", "image"
        except Exception as exc:
            print(f"[media] Warning for query='{q}': {exc}")
    return None


def populate_scene_broll(
    *,
    props: RemotionProps,
    broll_dir: Path,
    pexels_api_key: str = "",
    pixabay_api_key: str = "",
    topic_title: str = "",
    vision_selector: Callable[[list[bytes], str, str], int] | None = None,
) -> RemotionProps:
    """Populate each scene with real vertical/landscape B-roll matched in lighting mood & domain."""
    if broll_dir.exists():
        shutil.rmtree(broll_dir, ignore_errors=True)
    broll_dir.mkdir(parents=True, exist_ok=True)

    target_w = int(props.width or 1080)
    target_h = int(props.height or 1920)
    used_ids: set[str] = set()
    total_scenes = len(props.scenes)
    mood_token = _TARGET_MOOD_CTX.set(None)
    last_token = _LAST_PICKED_MOOD_CTX.set(None)
    vis_token = _VISION_SELECTOR_CTX.set(None)
    ctx_token = _SCENE_CONTEXT_CTX.set("")
    try:
        with httpx.Client(timeout=15.0, follow_redirects=True) as client:
            for idx, scene in enumerate(props.scenes):
                raw_query = str(scene.data.get("broll_query") or "").strip()
                scene_hint = " ".join(
                    str(scene.data.get(k) or "") for k in ("headline", "kicker", "chart_title", "receipt_title")
                ).strip()
                raw_query = sanitize_scene_broll_query(
                    raw_query,
                    scene_idx=idx,
                    topic_title=topic_title,
                    scene_hint=scene_hint,
                )
                short_query = " ".join(raw_query.split()[:2]) if raw_query else ""
                domain_fallback = topic_coherent_fallback(topic_title, raw_query, idx=idx, alt=False)
                primary_queries = list(dict.fromkeys(q for q in (raw_query, short_query, domain_fallback) if q))
                dur_s = scene.durationInFrames / float(props.fps or 30)

                enable_multi_cut = (idx == 0 and dur_s >= 1.85) or (0 < idx < total_scenes - 1 and dur_s >= 2.7)
                primary_dur = (dur_s * 0.56) if enable_multi_cut else dur_s

                # Run optional Vision-AI thumbnail ranking on critical opening beats (Scenes 0 & 1)
                _VISION_SELECTOR_CTX.set(vision_selector if (vision_selector is not None and idx in {0, 1}) else None)
                _SCENE_CONTEXT_CTX.set(f"{topic_title} | {scene_hint}".strip(" |"))

                res = _assign_scene_clip(
                    client=client,
                    pexels_api_key=pexels_api_key,
                    pixabay_api_key=pixabay_api_key,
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

                if idx == 0 and _TARGET_MOOD_CTX.get() is None and _LAST_PICKED_MOOD_CTX.get() is not None:
                    _TARGET_MOOD_CTX.set(_LAST_PICKED_MOOD_CTX.get())

                scene.mediaFile, scene.mediaType = res  # type: ignore[assignment]
                alt_tag = ""
                if enable_multi_cut:
                    _VISION_SELECTOR_CTX.set(None)
                    alt_fallback = topic_coherent_fallback(topic_title, raw_query, idx=idx, alt=True)
                    alt_queries = list(dict.fromkeys(q for q in (alt_fallback, raw_query, short_query) if q))
                    alt_res = _assign_scene_clip(
                        client=client,
                        pexels_api_key=pexels_api_key,
                        pixabay_api_key=pixabay_api_key,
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
    finally:
        _TARGET_MOOD_CTX.reset(mood_token)
        _LAST_PICKED_MOOD_CTX.reset(last_token)
        _VISION_SELECTOR_CTX.reset(vis_token)
        _SCENE_CONTEXT_CTX.reset(ctx_token)

    return props
