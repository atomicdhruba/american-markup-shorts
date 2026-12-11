"""Telegram Bot preview delivery + 1-tap studio review metadata."""

from __future__ import annotations

from pathlib import Path

import httpx

from .community_polls import COMMUNITY_POSTS_URL, CommunityPollPayload
from .models import LongFormBlueprint, ShortBlueprint
from .script_generator import format_facebook_caption, format_instagram_caption


def _post_telegram_text(
    client: httpx.Client,
    base_url: str,
    chat_id: str,
    text: str,
) -> None:
    resp = client.post(
        f"{base_url}/sendMessage",
        json={"chat_id": chat_id, "text": text[:4000], "disable_web_page_preview": True},
    )
    resp.raise_for_status()


def _send_telegram_text(base_url: str, chat_id: str, text: str) -> None:
    with httpx.Client(timeout=30.0) as client:
        _post_telegram_text(client, base_url, chat_id, text)


def _send_telegram_photo(
    client: httpx.Client,
    base_url: str,
    chat_id: str,
    photo_path: Path,
    caption: str,
) -> None:
    with photo_path.open("rb") as fh:
        photo_resp = client.post(
            f"{base_url}/sendPhoto",
            data={"chat_id": chat_id, "caption": caption[:950]},
            files={"photo": (photo_path.name, fh, "image/jpeg")},
        )
        photo_resp.raise_for_status()


def send_community_pack(
    *,
    bot_token: str,
    chat_id: str,
    pack: CommunityPollPayload,
    thumb_path: Path | None = None,
    video_title: str = "",
) -> None:
    """Deliver copy-ready YouTube Community Poll + Companion Post (+ optional thumbnail) to Telegram."""
    if not bot_token or not chat_id:
        print("[telegram] Skipping community pack (TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID missing)")
        return

    base_url = f"https://api.telegram.org/bot{bot_token}"
    options_block = "\n".join(f"• {opt}" for opt in pack.poll_options)
    video_line = f"Video: {video_title}\n" if video_title else ""
    header = f"YOUTUBE COMMUNITY POLL & POST DRAFT\n{video_line}"
    body = (
        f"{header}"
        f"Best Slot: {pack.best_post_window}\n"
        f"Open Posts Tab: {COMMUNITY_POSTS_URL}\n\n"
        f"--- 1) POLL QUESTION ---\n{pack.poll_question}\n\n"
        f"--- OPTIONS ---\n{options_block}\n\n"
        f"--- POLL COMMENT REPLY (post right after) ---\n{pack.poll_follow_up_reply}\n\n"
        f"--- 2) IMAGE/TEASER POST ---\n{pack.image_post_caption}"
    )

    for attempt in range(2):
        try:
            with httpx.Client(timeout=60.0) as client:
                if thumb_path is not None and thumb_path.exists():
                    _send_telegram_photo(
                        client,
                        base_url,
                        chat_id,
                        thumb_path,
                        f"Community Post Poster — {video_title}",
                    )
            _send_telegram_text(base_url, chat_id, body)
            return
        except httpx.HTTPError as exc:
            if attempt == 0:
                print(f"[telegram] Community pack retrying after {type(exc).__name__}...")
                continue
            print(f"[telegram] Warning: community pack failed ({type(exc).__name__}: {exc})")


def _build_meta_reels_pack(blueprint: ShortBlueprint, duration_seconds: float) -> str:
    """Build copy-ready Instagram Reels & Facebook Reels publishing pack for Meta Business Suite."""
    ig_caption = blueprint.instagram_caption.strip() or format_instagram_caption(blueprint)
    fb_caption = blueprint.facebook_caption.strip() or format_facebook_caption(blueprint)
    reels_status = (
        f"Reels-eligible ({duration_seconds:.1f}s <= 90s)"
        if 5.0 <= duration_seconds <= 90.0
        else f"Duration {duration_seconds:.1f}s outside 5-90s Reels Tab window"
    )
    return (
        "META REELS PACK (INSTAGRAM & FACEBOOK)\n"
        f"Format: 9:16 Safe + 4:5 Grid Safe | {reels_status}\n"
        "Target Publish Slot: 3:00 PM EST / 12:00 PM PST (20:00 UTC)\n\n"
        f"--- INSTAGRAM REELS CAPTION ---\n{ig_caption}\n\n"
        f"--- FACEBOOK REELS CAPTION ---\n{fb_caption}"
    )


def send_short_preview(
    *,
    bot_token: str,
    chat_id: str,
    mp4_path: Path,
    blueprint: ShortBlueprint | LongFormBlueprint,
    youtube_video_id: str | None,
    duration_seconds: float,
    source_url: str,
    publish_status: str = "rendered",
    publish_at: str | None = None,
    voice_id: str = "af_heart",
    thumb_path: Path | None = None,
    is_longform: bool = False,
) -> None:
    """Send rendered MP4 (<50 MB), cover poster, YouTube metadata, and Meta Reels copy to Telegram."""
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
    meta_pack = (
        _build_meta_reels_pack(blueprint, duration_seconds)
        if not is_longform and isinstance(blueprint, ShortBlueprint)
        else ""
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
                    _post_telegram_text(
                        client,
                        base_url,
                        chat_id,
                        f"{caption}\n(MP4 {file_size_mb:.1f} MB > 48 MB limit)",
                    )

                if not is_longform and thumb_path is not None and thumb_path.exists():
                    _send_telegram_photo(
                        client,
                        base_url,
                        chat_id,
                        thumb_path,
                        f"Reels Cover (9:16 + 4:5 Grid Safe) — {blueprint.title}",
                    )

                _post_telegram_text(client, base_url, chat_id, details)

                if meta_pack:
                    _post_telegram_text(client, base_url, chat_id, meta_pack)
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
