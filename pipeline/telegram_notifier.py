"""Telegram Bot preview delivery + 1-tap studio review metadata."""

from __future__ import annotations

from pathlib import Path

import httpx

from .models import ShortBlueprint


def send_short_preview(
    *,
    bot_token: str,
    chat_id: str,
    mp4_path: Path,
    blueprint: ShortBlueprint,
    youtube_video_id: str | None,
    duration_seconds: float,
    source_url: str,
    publish_status: str = "rendered",
    publish_at: str | None = None,
    voice_id: str = "af_heart",
) -> None:
    """Send rendered MP4 (<50 MB) and copy-ready metadata to Telegram."""
    if not bot_token or not chat_id:
        print("[telegram] Skipping notification (TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID missing)")
        return

    base_url = f"https://api.telegram.org/bot{bot_token}"
    studio_link = (
        f"https://studio.youtube.com/video/{youtube_video_id}/edit"
        if youtube_video_id
        else "Dry-run (not uploaded)"
    )
    schedule_line = (
        f"Auto-Publish: {publish_at} (US Lunch Peak)"
        if publish_at
        else f"Status: {publish_status}"
    )

    caption = (
        f"American Markup Short Ready ({duration_seconds:.1f}s)\n"
        f"Title: {blueprint.title}\n"
        f"Hook: {blueprint.hook_style} | Niche: {blueprint.sub_niche} | Voice: {voice_id}\n"
        f"{schedule_line}\n"
        f"Studio: {studio_link}"
    )[:1000]

    file_size_mb = mp4_path.stat().st_size / (1024 * 1024)
    details = (
        f"PUBLISH CHECKLIST\n"
        f"Title:\n{blueprint.title}\n\n"
        f"Description:\n{blueprint.description}\n\n"
        f"Tags:\n{', '.join(blueprint.tags)}\n\n"
        f"Pinned Comment:\n{blueprint.pinned_comment}\n\n"
        f"Source:\n{source_url}"
    )

    for attempt in range(2):
        try:
            with httpx.Client(timeout=120.0) as client:
                if file_size_mb <= 48.0:
                    with mp4_path.open("rb") as f:
                        resp = client.post(
                            f"{base_url}/sendVideo",
                            data={
                                "chat_id": chat_id,
                                "caption": caption,
                                "supports_streaming": "true",
                            },
                            files={"video": (mp4_path.name, f, "video/mp4")},
                        )
                        resp.raise_for_status()
                else:
                    resp = client.post(
                        f"{base_url}/sendMessage",
                        json={"chat_id": chat_id, "text": f"{caption}\n(MP4 {file_size_mb:.1f} MB > 48 MB limit)"},
                    )
                    resp.raise_for_status()

                msg_resp = client.post(
                    f"{base_url}/sendMessage",
                    json={"chat_id": chat_id, "text": details[:4000], "disable_web_page_preview": True},
                )
                msg_resp.raise_for_status()
                return
        except httpx.HTTPError as exc:
            if attempt == 0:
                print(f"[telegram] Preview upload retrying after {type(exc).__name__}...")
                continue
            print(f"[telegram] Warning: preview skipped after retry ({type(exc).__name__}: {exc})")


def send_weekly_summary(
    *,
    bot_token: str,
    chat_id: str,
    videos_synced: int,
    weights_updated: int,
    pruned_topics: int,
    backup_filename: str,
) -> None:
    """Send weekly analytics sync & Neon maintenance digest to Telegram."""
    if not bot_token or not chat_id:
        return
    base_url = f"https://api.telegram.org/bot{bot_token}"
    text = (
        "American Markup Weekly Maintenance\n"
        f"- YouTube videos synced: {videos_synced}\n"
        f"- Prompt weights updated: {weights_updated}\n"
        f"- Stale rejected topics pruned: {pruned_topics}\n"
        f"- Backup exported: {backup_filename}"
    )
    with httpx.Client(timeout=30.0) as client:
        resp = client.post(f"{base_url}/sendMessage", json={"chat_id": chat_id, "text": text})
        resp.raise_for_status()
