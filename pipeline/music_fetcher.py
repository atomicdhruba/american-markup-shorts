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

# Commercial-safe (CC-BY / CC0) curated tracks verified on Jamendo API by vibe/energy
CURATED_BEAT_VAULT: dict[str, tuple[str, ...]] = {
    "tech_pulse": ("2138139", "1844468", "2336899"),
    "urgent_investigative": ("2351354", "1608490", "1444150"),
    "money_reveal": ("1892348", "373290", "1844468"),
}
_HOLIDAY_NOISE_TERMS: tuple[str, ...] = ("christmas", "xmas", "natale", "wienacht", "holiday", "jingle", "santa")


def _select_vault_bucket(sub_niche: str, hook_style: str) -> str:
    if sub_niche in {"fintech_and_cards", "ai_business_models", "ai_architecture", "internet_infrastructure", "chip_hardware"}:
        return "tech_pulse"
    if hook_style in {"shock_metric", "costly_mistake"}:
        return "urgent_investigative"
    return "money_reveal"


def is_commercial_safe_cc_url(license_url: str) -> bool:
    """Allow only Creative Commons CC0 / CC-BY (no NC/ND/SA) so YPP & monetization stay safe."""
    lower = (license_url or "").strip().lower()
    if not lower.startswith(("http://", "https://")) or "creativecommons.org/" not in lower:
        return False
    if any(restricted in lower for restricted in ("-nc", "-nd", "-sa")):
        return False
    return "/licenses/by/" in lower or "/publicdomain/" in lower


def select_jamendo_tags(sub_niche: str, hook_style: str) -> list[str]:
    """Return ordered energetic mood/genre tags matched to high-retention US Shorts pacing."""
    if sub_niche in {"fintech_and_cards", "ai_business_models", "ai_architecture", "chip_hardware"}:
        return ["synthwave", "electronic", "beats", "hiphop"]
    if hook_style in {"shock_metric", "costly_mistake"}:
        return ["beats", "electronic", "cinematic", "hiphop"]
    return ["electronic", "beats", "synthwave", "groove"]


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
            f"loudnorm=I=-16:TP=-1.5:LRA=9,afade=t=in:ss=0:d=0.06,afade=t=out:st={fade_out_start:.1f}:d=0.8",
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
        if any(h in str(item.get("name") or "").lower() for h in _HOLIDAY_NOISE_TERMS):
            continue
        safe.append(item)
    if not safe:
        return None
    digest = int.from_bytes(
        hashlib.sha256((seed_key or "american-markup").encode("utf-8")).digest()[:4],
        "big",
    )
    return safe[digest % len(safe)]


def _try_local_music_vault(
    run_id: str,
    audio_out_dir: Path,
    music_dir: Path,
    *,
    max_seconds: int = 36,
) -> tuple[str, str, str] | None:
    """Use optional user-curated royalty-free stems in assets/music/ before external Jamendo fetches."""
    if not music_dir.exists():
        return None
    stems = sorted(p for p in music_dir.iterdir() if p.is_file() and p.suffix.lower() in {".mp3", ".wav", ".m4a", ".ogg"})
    if not stems:
        return None
    digest = int.from_bytes(hashlib.sha256((run_id or "vault").encode("utf-8")).digest()[:4], "big")
    chosen = stems[digest % len(stems)]
    out_wav = audio_out_dir / "music_bed.wav"
    if _normalize_music_ffmpeg(chosen, out_wav, max_seconds=max_seconds):
        print(f"[music] Loaded curated local beat vault track: {chosen.name}")
        return "render_audio/music_bed.wav", f"local-vault:{chosen.name}", ""
    return None


def _download_and_save_jamendo_track(
    http: httpx.Client,
    chosen: dict[str, Any],
    *,
    audio_out_dir: Path,
    out_wav: Path,
    tmp_mp3: Path,
    max_seconds: int,
    label: str,
) -> tuple[str, str, str] | None:
    audio_url = str(chosen.get("audio") or "").strip()
    if not audio_url or chosen.get("audiodownload_allowed") is False:
        return None
    license_url = str(chosen.get("license_ccurl") or "").strip()
    if not is_commercial_safe_cc_url(license_url):
        return None
    dl = http.get(audio_url, timeout=30.0)
    if dl.status_code != 200 or len(dl.content) < 40_000:
        return None
    audio_out_dir.mkdir(parents=True, exist_ok=True)
    tmp_mp3.write_bytes(dl.content)
    if not _normalize_music_ffmpeg(tmp_mp3, out_wav, max_seconds=max_seconds):
        return None
    track_id = str(chosen.get("id") or "unknown")
    title = html.unescape(str(chosen.get("name") or "Instrumental Bed")).strip()
    artist = html.unescape(str(chosen.get("artist_name") or "Jamendo Artist")).strip()
    is_cc0 = "/publicdomain/" in license_url.lower()
    attribution = "" if is_cc0 else f'Music: "{title}" by {artist} (CC BY)'
    print(f"[music] Loaded Jamendo {label} track #{track_id} '{title}'")
    return "render_audio/music_bed.wav", f"jamendo:{track_id}:{license_url}", attribution


def fetch_commercial_music_bed(
    *,
    run_id: str,
    sub_niche: str,
    hook_style: str,
    jamendo_client_id: str,
    audio_out_dir: Path,
    max_seconds: int = 36,
    assets_music_dir: Path | None = None,
) -> tuple[str, str, str] | None:
    """Select curated beat vault track (local assets/music -> pinned Jamendo IDs -> tag search)."""
    default_music_dir = assets_music_dir or (audio_out_dir.resolve().parent.parent.parent / "assets" / "music")
    local_res = _try_local_music_vault(run_id, audio_out_dir, default_music_dir, max_seconds=max_seconds)
    if local_res is not None:
        return local_res

    client_id = (jamendo_client_id or "").strip()
    if not client_id:
        return None

    bucket = _select_vault_bucket(sub_niche, hook_style)
    pinned_ids = CURATED_BEAT_VAULT[bucket]
    digest = int.from_bytes(hashlib.sha256((run_id or bucket).encode("utf-8")).digest()[:4], "big")
    ordered_ids = [pinned_ids[(digest + i) % len(pinned_ids)] for i in range(len(pinned_ids))]

    tags = select_jamendo_tags(sub_niche, hook_style)
    out_wav = audio_out_dir / "music_bed.wav"
    tmp_mp3 = audio_out_dir / "_raw_jamendo.mp3"

    try:
        with httpx.Client(timeout=20.0, follow_redirects=True) as http:
            for tid in ordered_ids:
                resp = http.get(
                    JAMENDO_TRACKS_URL,
                    params={"client_id": client_id, "format": "json", "audioformat": "mp32", "id": tid},
                )
                if resp.status_code != 200:
                    continue
                results = resp.json().get("results") or []
                if not results:
                    continue
                saved = _download_and_save_jamendo_track(
                    http,
                    results[0],
                    audio_out_dir=audio_out_dir,
                    out_wav=out_wav,
                    tmp_mp3=tmp_mp3,
                    max_seconds=max_seconds,
                    label=f"vault ({bucket})",
                )
                if saved is not None:
                    return saved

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
                saved = _download_and_save_jamendo_track(
                    http,
                    chosen,
                    audio_out_dir=audio_out_dir,
                    out_wav=out_wav,
                    tmp_mp3=tmp_mp3,
                    max_seconds=max_seconds,
                    label=f"commercial ({tag})",
                )
                if saved is not None:
                    return saved
    except Exception as exc:
        print(f"[music] Jamendo fetch skipped ({type(exc).__name__}); using CC0 fallback bed.")
    finally:
        tmp_mp3.unlink(missing_ok=True)

    return None
