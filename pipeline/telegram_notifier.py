"""Telegram Bot preview delivery + 1-click copyable metadata."""

from __future__ import annotations

import html
import re
from collections.abc import Iterable
from pathlib import Path
from typing import Any

import httpx

from .community_polls import COMMUNITY_POSTS_URL, CommunityPollPayload
from .models import LongFormBlueprint, ShortBlueprint
from .script_generator import format_facebook_caption, format_instagram_caption

TELEGRAM_TEXT_LIMIT = 4000
TELEGRAM_CAPTION_LIMIT = 980


def _escape_html(text: object, *, quote: bool = False) -> str:
    return html.escape(str(text or ""), quote=quote)


def _clip_plain(text: str, max_chars: int) -> str:
    clean = str(text or "").strip()
    if len(clean) <= max_chars:
        return clean
    if max_chars <= 1:
        return clean[:max_chars]
    return f"{clean[: max_chars - 1].rstrip()}…"


def _format_titled_caption(
    prefix_html: str,
    title: str,
    *,
    max_chars: int = TELEGRAM_CAPTION_LIMIT,
) -> str:
    """Fit an HTML prefix and escaped <code>title</code> inside Telegram caption limits."""
    for limit in (120, 80, 48, 24):
        candidate = f"{prefix_html}<code>{_escape_html(_clip_plain(title, limit))}</code>"
        if len(candidate) <= max_chars:
            return candidate
    return prefix_html.rstrip()[:max_chars]


def _build_video_caption(
    *,
    kind_label: str,
    duration_seconds: float,
    title: str,
    hook_style: str,
    sub_niche: str,
    voice_id: str,
    schedule_line: str,
    studio_link: str,
    watch_url: str = "",
) -> str:
    studio_text = _escape_html(_clip_plain(studio_link, 200)) if studio_link else "Dry-run (not uploaded)"
    watch_line = f"\nWatch: {_escape_html(_clip_plain(watch_url, 200))}" if watch_url else ""
    meta_block = (
        f"Hook: <code>{_escape_html(_clip_plain(hook_style, 48))}</code> | "
        f"Niche: <code>{_escape_html(_clip_plain(sub_niche, 48))}</code> | "
        f"Voice: <code>{_escape_html(_clip_plain(voice_id, 48))}</code>\n"
        f"{_escape_html(_clip_plain(schedule_line, 120))}\n"
        f"Studio: {studio_text}{watch_line}"
    )
    prefix = f"<b>American Markup {kind_label} Ready</b> ({duration_seconds:.1f}s)\n<b>Title:</b> "
    for limit in (120, 80, 48, 24):
        candidate = f"{prefix}<code>{_escape_html(_clip_plain(title, limit))}</code>\n{meta_block}"
        if len(candidate) <= TELEGRAM_CAPTION_LIMIT:
            return candidate
    return f"{prefix}\n{meta_block}"[:TELEGRAM_CAPTION_LIMIT]


def _render_pre_section(heading: str, plain_value: str) -> str:
    value = str(plain_value or "").strip() or "(none)"
    return f"<b>{_escape_html(heading)}</b>\n<pre>{_escape_html(value)}</pre>"


def _render_pre_chunks(
    heading: str,
    plain_value: str,
    *,
    max_html_chars: int = 3400,
) -> list[str]:
    """Split text on clean boundaries and return <pre> sections strictly <= max_html_chars."""
    remaining = str(plain_value or "").strip() or "(none)"
    chunks: list[str] = []
    part = 0
    while remaining:
        part += 1
        title = heading if part == 1 else f"{heading} (Part {part})"
        window = min(len(remaining), max_html_chars)
        while window > 1:
            candidate = remaining[:window]
            if window < len(remaining):
                cut = candidate.rfind("\n")
                if cut < window // 2:
                    cut = candidate.rfind(" ")
                if cut >= window // 2:
                    candidate = remaining[:cut]
            rendered = _render_pre_section(title, candidate.rstrip())
            if len(rendered) <= max_html_chars:
                chunks.append(rendered)
                remaining = remaining[len(candidate) :].lstrip()
                break
            window = max(1, (window * 3) // 4)
        else:
            # Extreme edge case where 1 char escapes > limit (cannot happen with normal max_html_chars)
            chunks.append(_render_pre_section(title, remaining[:1]))
            remaining = remaining[1:].lstrip()
    return chunks


def _pack_html_sections(
    sections: list[str],
    *,
    header: str = "",
    max_chars: int = TELEGRAM_TEXT_LIMIT,
) -> list[str]:
    """Pack bounded HTML sections into <= max_chars Telegram messages without splitting tags."""
    messages: list[str] = []
    current = header.strip()
    for section in sections:
        candidate = f"{current}\n\n{section}" if current else section
        if len(candidate) <= max_chars:
            current = candidate
            continue
        if current:
            messages.append(current)
            current = ""
        if len(section) <= max_chars:
            current = section
        else:
            messages.append(section[:max_chars])
    if current:
        messages.append(current)
    return messages


def _resolve_chat_ids(
    chat_id: str | Iterable[str] | None,
    extra_chat_ids: str | Iterable[str] | None = None,
) -> list[str]:
    """Build an ordered, deduplicated list of Telegram recipient chat IDs."""
    sources = (chat_id, extra_chat_ids)
    resolved: list[str] = []
    for src in sources:
        if not src:
            continue
        items = [src] if isinstance(src, str) else list(src)
        for item in items:
            for part in re.split(r"[\s,;]+", str(item or "")):
                clean = part.strip()
                if clean and clean not in resolved:
                    resolved.append(clean)
    return resolved


def _extract_media_file_id(resp: Any, media_key: str) -> str:
    """Safely extract Telegram file_id from an upload response to avoid re-uploading large files."""
    json_fn = getattr(resp, "json", None)
    if not callable(json_fn):
        return ""
    try:
        data = json_fn()
    except Exception:
        return ""
    if not isinstance(data, dict):
        return ""
    result = data.get("result")
    if not isinstance(result, dict):
        return ""
    media = result.get(media_key)
    if isinstance(media, list) and media:
        last = media[-1]
        if isinstance(last, dict):
            return str(last.get("file_id") or "").strip()
    elif isinstance(media, dict):
        return str(media.get("file_id") or "").strip()
    return ""


def _post_telegram_text(
    client: httpx.Client,
    base_url: str,
    chat_id: str,
    text: str,
    *,
    parse_mode: str = "HTML",
) -> None:
    payload: dict[str, Any] = {
        "chat_id": chat_id,
        "text": text[:4096],
        "parse_mode": parse_mode,
        "disable_web_page_preview": True,
    }
    resp = client.post(f"{base_url}/sendMessage", json=payload)
    resp.raise_for_status()


def _send_telegram_photo(
    client: httpx.Client,
    base_url: str,
    chat_id: str,
    photo_path: Path,
    caption: str,
    *,
    parse_mode: str = "HTML",
    photo_file_id: str = "",
) -> str:
    data: dict[str, str] = {
        "chat_id": chat_id,
        "caption": caption,
        "parse_mode": parse_mode,
    }
    if photo_file_id:
        resp = client.post(f"{base_url}/sendPhoto", data={**data, "photo": photo_file_id})
        resp.raise_for_status()
        return _extract_media_file_id(resp, "photo") or photo_file_id
    with photo_path.open("rb") as fh:
        photo_resp = client.post(
            f"{base_url}/sendPhoto",
            data=data,
            files={"photo": (photo_path.name, fh, "image/jpeg")},
        )
        photo_resp.raise_for_status()
        return _extract_media_file_id(photo_resp, "photo")


def send_community_pack(
    *,
    bot_token: str,
    chat_id: str | Iterable[str],
    pack: CommunityPollPayload,
    thumb_path: Path | None = None,
    video_title: str = "",
    extra_chat_ids: str | Iterable[str] | None = None,
) -> None:
    """Deliver 1-click copyable YouTube Community Poll + Companion Post (+ optional thumbnail) to Telegram."""
    recipients = _resolve_chat_ids(chat_id, extra_chat_ids)
    if not bot_token or not recipients:
        print("[telegram] Skipping community pack (TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID missing)")
        return

    base_url = f"https://api.telegram.org/bot{bot_token}"
    video_line = f"Video: <b>{_escape_html(_clip_plain(video_title, 120))}</b>\n" if video_title else ""
    header = (
        "<b>YOUTUBE COMMUNITY POLL &amp; POST DRAFT</b>\n"
        f"{video_line}"
        f"Best Slot: <code>{_escape_html(pack.best_post_window)}</code>\n"
        f"Open Posts Tab: <a href=\"{_escape_html(COMMUNITY_POSTS_URL, quote=True)}\">"
        f"{_escape_html(COMMUNITY_POSTS_URL)}</a>"
    )
    options_lines = "\n".join(
        f"{idx}. <code>{_escape_html(opt)}</code>"
        for idx, opt in enumerate(pack.poll_options, start=1)
    )
    sections = [
        *_render_pre_chunks("1) Poll Question", pack.poll_question, max_html_chars=2800),
        f"<b>Options (tap each to copy)</b>\n{options_lines}",
        *_render_pre_chunks(
            "Poll Comment Reply (post right after)",
            pack.poll_follow_up_reply,
            max_html_chars=2800,
        ),
        *_render_pre_chunks("2) Image / Teaser Post", pack.image_post_caption, max_html_chars=2800),
    ]

    messages = _pack_html_sections(sections, header=header)
    cached_photo_id = ""

    with httpx.Client(timeout=60.0) as client:
        for idx, cid in enumerate(recipients, start=1):
            for attempt in range(2):
                try:
                    poster_sent = False
                    if thumb_path is not None and thumb_path.exists():
                        thumb_caption = _format_titled_caption("<b>Community Post Poster</b> — ", video_title)
                        cached_photo_id = (
                            _send_telegram_photo(
                                client,
                                base_url,
                                cid,
                                thumb_path,
                                thumb_caption,
                                photo_file_id=cached_photo_id,
                            )
                            or cached_photo_id
                        )
                        poster_sent = True
                    for msg in messages:
                        _post_telegram_text(client, base_url, cid, msg)
                    poster_note = "poster + " if poster_sent else ""
                    print(
                        f"[telegram] Delivered community poll pack to recipient {idx}/{len(recipients)} "
                        f"({poster_note}{len(messages)} msg(s))"
                    )
                    break
                except httpx.HTTPError as exc:
                    if attempt == 0:
                        cached_photo_id = ""
                        print(f"[telegram] Community pack retrying for {cid} after {type(exc).__name__}...")
                        continue
                    print(f"[telegram] Warning: community pack failed for {cid} ({type(exc).__name__}: {exc})")


def _build_meta_reels_messages(
    blueprint: ShortBlueprint,
    duration_seconds: float,
) -> list[str]:
    """Build 1-click copyable Meta Reels pack using HTML <pre> copy boxes."""
    ig_caption = blueprint.instagram_caption.strip() or format_instagram_caption(blueprint)
    fb_caption = blueprint.facebook_caption.strip() or format_facebook_caption(blueprint)
    reels_status = (
        f"Reels-eligible ({duration_seconds:.1f}s ≤ 90s)"
        if 5.0 <= duration_seconds <= 90.0
        else f"Duration {duration_seconds:.1f}s outside 5-90s Reels Tab window"
    )
    header = (
        "<b>META REELS PACK (INSTAGRAM &amp; FACEBOOK)</b>\n"
        f"Format: 9:16 Safe + 4:5 Grid Safe | {_escape_html(reels_status)}\n"
        "Target Publish Slot: <code>3:00 PM EST / 12:00 PM PST (20:00 UTC)</code>"
    )
    sections = [
        *_render_pre_chunks("Instagram Reels Caption", ig_caption, max_html_chars=2800),
        *_render_pre_chunks("Facebook Reels Caption", fb_caption, max_html_chars=2800),
    ]
    return _pack_html_sections(sections, header=header)


def _build_meta_reels_pack(blueprint: ShortBlueprint, duration_seconds: float) -> str:
    """Backward-compatible single-string formatter returning the HTML Meta Reels pack."""
    return "\n\n".join(_build_meta_reels_messages(blueprint, duration_seconds))


def send_short_preview(
    *,
    bot_token: str,
    chat_id: str | Iterable[str],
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
    extra_chat_ids: str | Iterable[str] | None = None,
) -> int:
    """Send rendered MP4 (<48 MB), cover poster, 1-click copyable metadata, and Meta Reels pack.

    Returns the number of recipients that received delivery successfully. Raises RuntimeError
    if credentials & recipients are configured and zero deliveries succeed.
    """
    recipients = _resolve_chat_ids(chat_id, extra_chat_ids)
    if not bot_token or not recipients:
        print("[telegram] Skipping notification (TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID missing)")
        return 0

    base_url = f"https://api.telegram.org/bot{bot_token}"
    studio_link = (
        f"https://studio.youtube.com/video/{youtube_video_id}/edit"
        if youtube_video_id
        else ""
    )
    watch_url = (
        (
            f"https://www.youtube.com/watch?v={youtube_video_id}"
            if is_longform
            else f"https://www.youtube.com/shorts/{youtube_video_id}"
        )
        if youtube_video_id
        else ""
    )
    schedule_line = (
        f"Auto-Publish: {publish_at} (US Lunch Peak)"
        if publish_at
        else f"Status: {publish_status}"
    )
    kind_label = "Deep Dive" if is_longform else "Short"
    caption = _build_video_caption(
        kind_label=kind_label,
        duration_seconds=duration_seconds,
        title=blueprint.title,
        hook_style=blueprint.hook_style,
        sub_niche=blueprint.sub_niche,
        voice_id=voice_id,
        schedule_line=schedule_line,
        studio_link=studio_link,
        watch_url=watch_url,
    )

    tags_csv = ", ".join(blueprint.tags)
    thumb_stat = getattr(blueprint, "thumbnail_stat", "").strip()
    thumb_hook = getattr(blueprint, "thumbnail_hook", "").strip()
    cover_text = " — ".join(part for part in (thumb_stat, thumb_hook) if part)

    checklist_sections: list[str] = [
        *_render_pre_chunks("Title", blueprint.title, max_html_chars=2600),
        *_render_pre_chunks("Description", blueprint.description, max_html_chars=2600),
        *_render_pre_chunks("Tags (comma-separated)", tags_csv, max_html_chars=2600),
        *_render_pre_chunks("Pinned Comment", blueprint.pinned_comment, max_html_chars=2600),
    ]
    if cover_text:
        checklist_sections.extend(_render_pre_chunks("Cover / Thumbnail Text", cover_text, max_html_chars=2600))
    if watch_url:
        checklist_sections.append(f"<b>Watch URL</b>\n<code>{_escape_html(watch_url)}</code>")
    checklist_sections.append(f"<b>Source</b>\n<code>{_escape_html(source_url)}</code>")

    checklist_header = f"<b>PUBLISH CHECKLIST</b> · <i>{kind_label} (tap copy icon in each box)</i>"
    checklist_messages = _pack_html_sections(checklist_sections, header=checklist_header)

    meta_messages: list[str] = []
    if not is_longform and isinstance(blueprint, ShortBlueprint):
        meta_messages = _build_meta_reels_messages(blueprint, duration_seconds)

    file_size_mb = mp4_path.stat().st_size / (1024 * 1024)

    cached_video_id = ""
    cached_photo_id = ""
    delivered = 0

    with httpx.Client(timeout=120.0) as client:
        for idx, cid in enumerate(recipients, start=1):
            for attempt in range(2):
                try:
                    cover_sent = False
                    if file_size_mb <= 48.0:
                        video_data: dict[str, str] = {
                            "chat_id": cid,
                            "caption": caption,
                            "parse_mode": "HTML",
                            "supports_streaming": "true",
                        }
                        if cached_video_id:
                            resp = client.post(
                                f"{base_url}/sendVideo",
                                data={**video_data, "video": cached_video_id},
                            )
                            resp.raise_for_status()
                        else:
                            with mp4_path.open("rb") as f:
                                resp = client.post(
                                    f"{base_url}/sendVideo",
                                    data=video_data,
                                    files={"video": (mp4_path.name, f, "video/mp4")},
                                )
                                resp.raise_for_status()
                            cached_video_id = _extract_media_file_id(resp, "video") or cached_video_id
                    else:
                        _post_telegram_text(
                            client,
                            base_url,
                            cid,
                            f"{caption}\n(MP4 {file_size_mb:.1f} MB &gt; 48 MB limit)",
                        )

                    if not is_longform and thumb_path is not None and thumb_path.exists():
                        cover_caption = _format_titled_caption(
                            "<b>Reels Cover (9:16 + 4:5 Grid Safe)</b>\n",
                            blueprint.title,
                        )
                        cached_photo_id = (
                            _send_telegram_photo(
                                client,
                                base_url,
                                cid,
                                thumb_path,
                                cover_caption,
                                photo_file_id=cached_photo_id,
                            )
                            or cached_photo_id
                        )
                        cover_sent = True

                    for msg in checklist_messages:
                        _post_telegram_text(client, base_url, cid, msg)

                    for msg in meta_messages:
                        _post_telegram_text(client, base_url, cid, msg)
                    video_note = "video" if file_size_mb <= 48.0 else f"text-fallback({file_size_mb:.1f}MB)"
                    cover_note = ", cover" if cover_sent else ""
                    meta_note = f", {len(meta_messages)} meta msg(s)" if meta_messages else ""
                    print(
                        f"[telegram] Delivered {kind_label} preview to recipient {idx}/{len(recipients)} "
                        f"({video_note}{cover_note}, {len(checklist_messages)} checklist msg(s){meta_note}; "
                        f"{duration_seconds:.1f}s, {file_size_mb:.1f} MB)"
                    )
                    delivered += 1
                    break
                except httpx.HTTPError as exc:
                    if attempt == 0:
                        cached_video_id = ""
                        cached_photo_id = ""
                        print(f"[telegram] Preview upload retrying for {cid} after {type(exc).__name__}...")
                        continue
                    print(f"[telegram] Warning: preview failed for {cid} ({type(exc).__name__}: {exc})")

    if delivered == 0:
        raise RuntimeError(
            f"Telegram preview delivery failed for all {len(recipients)} configured recipient(s)"
        )
    return delivered


def send_weekly_summary(
    *,
    bot_token: str,
    chat_id: str | Iterable[str],
    videos_synced: int,
    weights_updated: int,
    pruned_topics: int,
    backup_filename: str,
    retention_notes: list[str] | None = None,
    extra_chat_ids: str | Iterable[str] | None = None,
) -> None:
    """Send weekly analytics sync & Neon maintenance digest to Telegram."""
    recipients = _resolve_chat_ids(chat_id, extra_chat_ids)
    if not bot_token or not recipients:
        return
    base_url = f"https://api.telegram.org/bot{bot_token}"
    notes_block = ""
    if retention_notes:
        escaped_notes = "\n".join(f"  - {_escape_html(n)}" for n in retention_notes[:5])
        notes_block = f"\n\n<b>Per-Scene Retention Diagnostics</b>\n{escaped_notes}"
    text = (
        "<b>American Markup Weekly Maintenance</b>\n"
        f"- YouTube videos synced: <code>{videos_synced}</code>\n"
        f"- Prompt weights updated: <code>{weights_updated}</code>\n"
        f"- Stale rejected topics pruned: <code>{pruned_topics}</code>\n"
        f"- Backup exported: <code>{_escape_html(backup_filename)}</code>"
        f"{notes_block}"
    )
    with httpx.Client(timeout=30.0) as client:
        for cid in recipients:
            try:
                _post_telegram_text(client, base_url, cid, text)
            except httpx.HTTPError as exc:
                print(f"[telegram] Warning: weekly summary failed for {cid} ({type(exc).__name__}: {exc})")
