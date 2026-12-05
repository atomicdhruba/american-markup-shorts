"""Commercial-safe Jamendo background music fetcher for monetizable YouTube Shorts."""

from __future__ import annotations

import hashlib
import html
import shutil
import subprocess
from pathlib import Path
from typing import Any

import httpx

JAMENDO_TRACKS_URL = "https://api.jamendo.com/v3.0/tracks/"


def is_commercial_safe_cc_url(license_url: str) -> bool:
    """Allow only Creative Commons CC0 / CC-BY (no NC/ND/SA) so YPP & monetization stay safe."""
    lower = (license_url or "").strip().lower()
    if not lower.startswith(("http://", "https://")) or "creativecommons.org/" not in lower:
        return False
    if any(restricted in lower for restricted in ("-nc", "-nd", "-sa")):
        return False
    return "/licenses/by/" in lower or "/publicdomain/" in lower


def select_jamendo_tags(sub_niche: str, hook_style: str) -> list[str]:
    """Return ordered mood/genre tags matched to US Business & Fintech Shorts pacing."""
    if sub_niche in {"fintech_and_cards", "ai_business_models", "ai_architecture", "chip_hardware"}:
        return ["electronic", "techno", "corporate", "ambient"]
    if hook_style in {"shock_metric", "costly_mistake"}:
        return ["corporate", "electronic", "cinematic", "ambient"]
    return ["corporate", "ambient", "electronic", "minimal"]


def _normalize_music_ffmpeg(src_mp3: Path, out_wav: Path, *, max_seconds: int = 36) -> bool:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin or not src_mp3.exists():
        return False
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    fade_out_start = max(1.0, float(max_seconds) - 0.8)
    proc = subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-i",
            str(src_mp3),
            "-t",
            str(max_seconds),
            "-af",
            f"loudnorm=I=-18:TP=-2.0:LRA=11,afade=t=in:ss=0:d=0.08,afade=t=out:st={fade_out_start:.1f}:d=0.8",
            "-ar",
            "44100",
            "-ac",
            "2",
            str(out_wav),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    return proc.returncode == 0 and out_wav.exists() and out_wav.stat().st_size > 100_000


def _pick_safe_track(results: list[dict[str, Any]], seed_key: str) -> dict[str, Any] | None:
    safe: list[dict[str, Any]] = []
    for item in results:
        if item.get("audiodownload_allowed") is False:
            continue
        if not is_commercial_safe_cc_url(str(item.get("license_ccurl") or "")):
            continue
        if not str(item.get("audio") or "").strip():
            continue
        safe.append(item)
    if not safe:
        return None
    digest = int.from_bytes(
        hashlib.sha256((seed_key or "american-markup").encode("utf-8")).digest()[:4],
        "big",
    )
    return safe[digest % len(safe)]


def fetch_commercial_music_bed(
    *,
    run_id: str,
    sub_niche: str,
    hook_style: str,
    jamendo_client_id: str,
    audio_out_dir: Path,
    max_seconds: int = 36,
) -> tuple[str, str, str] | None:
    """Download & loudness-normalize a commercial-safe instrumental track from Jamendo.

    Returns (relative_music_file, license_ref, youtube_attribution) or None if unavailable.
    """
    client_id = (jamendo_client_id or "").strip()
    if not client_id:
        return None

    tags = select_jamendo_tags(sub_niche, hook_style)
    out_wav = audio_out_dir / "music_bed.wav"
    tmp_mp3 = audio_out_dir / "_raw_jamendo.mp3"

    try:
        with httpx.Client(timeout=20.0, follow_redirects=True) as http:
            for tag in tags:
                resp = http.get(
                    JAMENDO_TRACKS_URL,
                    params={
                        "client_id": client_id,
                        "format": "json",
                        "limit": 15,
                        "audioformat": "mp32",
                        "vocalinstrumental": "instrumental",
                        "ccnc": "false",
                        "ccnd": "false",
                        "ccsa": "false",
                        "durationbetween": "45_240",
                        "order": "popularity_month",
                        "tags": tag,
                    },
                )
                if resp.status_code != 200:
                    continue
                chosen = _pick_safe_track(resp.json().get("results") or [], f"{run_id}:{tag}")
                if not chosen:
                    continue

                audio_url = str(chosen["audio"]).strip()
                dl = http.get(audio_url, timeout=30.0)
                if dl.status_code != 200 or len(dl.content) < 40_000:
                    continue
                audio_out_dir.mkdir(parents=True, exist_ok=True)
                tmp_mp3.write_bytes(dl.content)
                if not _normalize_music_ffmpeg(tmp_mp3, out_wav, max_seconds=max_seconds):
                    continue

                track_id = str(chosen.get("id") or "unknown")
                title = html.unescape(str(chosen.get("name") or "Instrumental Bed")).strip()
                artist = html.unescape(str(chosen.get("artist_name") or "Jamendo Artist")).strip()
                license_url = str(chosen.get("license_ccurl") or "").strip()
                is_cc0 = "/publicdomain/" in license_url.lower()
                attribution = "" if is_cc0 else f'Music: "{title}" by {artist} (CC BY)'
                print(f"[music] Loaded Jamendo commercial track #{track_id} '{title}' ({tag})")
                return "render_audio/music_bed.wav", f"jamendo:{track_id}:{license_url}", attribution
    except Exception as exc:
        print(f"[music] Jamendo fetch skipped ({type(exc).__name__}); using CC0 fallback bed.")
    finally:
        tmp_mp3.unlink(missing_ok=True)

    return None
