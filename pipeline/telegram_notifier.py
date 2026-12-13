"""Telegram Bot preview delivery + 1-click copyable metadata & inline copy buttons."""

from __future__ import annotations

import html
import json
from pathlib import Path
from typing import Any

import httpx

from .community_polls import COMMUNITY_POSTS_URL, CommunityPollPayload
from .models import LongFormBlueprint, ShortBlueprint
from .script_generator import format_facebook_caption, format_instagram_caption

TELEGRAM_TEXT_LIMIT = 4000
TELEGRAM_CAPTION_LIMIT = 980
TELEGRAM_COPY_BUTTON_UTF16_LIMIT = 256


def _escape_html(text: object, *, quote: bool = False) -> str:
    return html.escape(str(text or ""), quote=quote)


def _utf16_len(text: str) -> int:
    return len(text.encode("utf-16-le")) // 2


def _clip_plain(text: str, max_chars: int) -> str:
    clean = str(text or "").strip()
    if len(clean) <= max_chars:
        return clean
    if max_chars <= 1:
        return clean[:max_chars]
    return f"{clean[: max_chars - 1].rstrip()}…"


def _copy_button(label: str, text: str) -> dict[str, Any] | None:
    raw = str(text or "").strip()
    if not raw or _utf16_len(raw) > TELEGRAM_COPY_BUTTON_UTF16_LIMIT:
        return None
    return {
        "text": _clip_plain(label, 64),
        "copy_text": {"text": raw},
    }


def _url_button(label: str, url: str) -> dict[str, Any] | None:
    clean = str(url or "").strip()
    if not clean.startswith("https://"):
        return None
    return {"text": _clip_plain(label, 64), "url": clean}


def _build_reply_markup(rows: list[list[dict[str, Any] | None]]) -> dict[str, Any] | None:
    clean_rows = [[btn for btn in row if btn is not None] for row in rows]
    non_empty = [row for row in clean_rows if row]
    return {"inline_keyboard": non_empty} if non_empty else None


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
) -> str:
    studio_text = _escape_html(_clip_plain(studio_link, 200)) if studio_link else "Dry-run (not uploaded)"
    meta_block = (
        f"Hook: <code>{_escape_html(_clip_plain(hook_style, 48))}</code> | "
        f"Niche: <code>{_escape_html(_clip_plain(sub_niche, 48))}</code> | "
        f"Voice: <code>{_escape_html(_clip_plain(voice_id, 48))}</code>\n"
        f"{_escape_html(_clip_plain(schedule_line, 120))}\n"
        f"Studio: {studio_text}"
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


def _post_telegram_text(
    client: httpx.Client,
    base_url: str,
    chat_id: str,
    text: str,
    *,
    parse_mode: str = "HTML",
    reply_markup: dict[str, Any] | None = None,
) -> None:
    payload: dict[str, Any] = {
        "chat_id": chat_id,
        "text": text[:4096],
        "parse_mode": parse_mode,
        "disable_web_page_preview": True,
    }
    if reply_markup is not None:
        payload["reply_markup"] = reply_markup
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
    reply_markup: dict[str, Any] | None = None,
) -> None:
    data: dict[str, str] = {
        "chat_id": chat_id,
        "caption": caption,
        "parse_mode": parse_mode,
    }
    if reply_markup is not None:
        data["reply_markup"] = json.dumps(reply_markup)
    with photo_path.open("rb") as fh:
        photo_resp = client.post(
            f"{base_url}/sendPhoto",
            data=data,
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
    """Deliver 1-click copyable YouTube Community Poll + Companion Post (+ optional thumbnail) to Telegram."""
    if not bot_token or not chat_id:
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

    option_btns = [
        _copy_button(f"📋 Opt {idx}", opt)
        for idx, opt in enumerate(pack.poll_options, start=1)
    ]
    markup_rows: list[list[dict[str, Any] | None]] = [
        [
            _copy_button("📋 Copy Question", pack.poll_question),
            _copy_button("📋 Copy Reply", pack.poll_follow_up_reply),
        ],
        option_btns[:2],
        option_btns[2:4],
        [
            _copy_button("📋 Copy Teaser", pack.image_post_caption),
            _url_button("📝 Open Community Tab", COMMUNITY_POSTS_URL),
        ],
    ]
    markup = _build_reply_markup(markup_rows)
    messages = _pack_html_sections(sections, header=header)

    for attempt in range(2):
        try:
            with httpx.Client(timeout=60.0) as client:
                if thumb_path is not None and thumb_path.exists():
                    thumb_caption = _format_titled_caption("<b>Community Post Poster</b> — ", video_title)
                    _send_telegram_photo(
                        client,
                        base_url,
                        chat_id,
                        thumb_path,
                        thumb_caption,
                    )
                for idx, msg in enumerate(messages):
                    _post_telegram_text(
                        client,
                        base_url,
                        chat_id,
                        msg,
                        reply_markup=markup if idx == len(messages) - 1 else None,
                    )
            return
        except httpx.HTTPError as exc:
            if attempt == 0:
                print(f"[telegram] Community pack retrying after {type(exc).__name__}...")
                continue
            print(f"[telegram] Warning: community pack failed ({type(exc).__name__}: {exc})")


def _build_meta_reels_messages(
    blueprint: ShortBlueprint,
    duration_seconds: float,
) -> tuple[list[str], dict[str, Any] | None]:
    """Build 1-click copyable Meta Reels pack + inline copy buttons."""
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
    markup = _build_reply_markup(
        [
            [
                _copy_button("📋 Copy IG Caption", ig_caption),
                _copy_button("📋 Copy FB Caption", fb_caption),
            ]
        ]
    )
    return _pack_html_sections(sections, header=header), markup


def _build_meta_reels_pack(blueprint: ShortBlueprint, duration_seconds: float) -> str:
    """Backward-compatible single-string formatter returning the HTML Meta Reels pack."""
    messages, _ = _build_meta_reels_messages(blueprint, duration_seconds)
    return "\n\n".join(messages)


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
    """Send rendered MP4 (<48 MB), cover poster, 1-click copyable metadata, and Meta Reels pack."""
    if not bot_token or not chat_id:
        print("[telegram] Skipping notification (TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID missing)")
        return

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
    )
    video_markup = _build_reply_markup(
        [
            [
                _copy_button("📋 Copy Title", blueprint.title),
                _copy_button("📋 Copy Watch URL", watch_url) if watch_url else None,
            ],
            [
                _url_button("🎬 Open YouTube Studio", studio_link),
                _url_button("▶️ Watch on YouTube", watch_url),
            ],
        ]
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

    checklist_header = f"<b>PUBLISH CHECKLIST</b> · <i>{kind_label} (tap any box to copy)</i>"
    checklist_messages = _pack_html_sections(checklist_sections, header=checklist_header)
    checklist_markup = _build_reply_markup(
        [
            [
                _copy_button("📋 Copy Title", blueprint.title),
                _copy_button("📋 Copy Description", blueprint.description),
            ],
            [
                _copy_button("📋 Copy Tags", tags_csv),
                _copy_button("📋 Copy Comment", blueprint.pinned_comment),
            ],
            [
                _copy_button("📋 Copy Cover Text", cover_text) if cover_text else None,
                _copy_button("📋 Copy Source URL", source_url),
            ],
            [
                _copy_button("📋 Copy Watch URL", watch_url) if watch_url else None,
                _url_button("🎬 Open Studio", studio_link),
            ],
        ]
    )

    meta_messages: list[str] = []
    meta_markup: dict[str, Any] | None = None
    if not is_longform and isinstance(blueprint, ShortBlueprint):
        meta_messages, meta_markup = _build_meta_reels_messages(blueprint, duration_seconds)

    file_size_mb = mp4_path.stat().st_size / (1024 * 1024)

    for attempt in range(2):
        try:
            with httpx.Client(timeout=120.0) as client:
                if file_size_mb <= 48.0:
                    video_data: dict[str, str] = {
                        "chat_id": chat_id,
                        "caption": caption,
                        "parse_mode": "HTML",
                        "supports_streaming": "true",
                    }
                    if video_markup is not None:
                        video_data["reply_markup"] = json.dumps(video_markup)
                    with mp4_path.open("rb") as f:
                        resp = client.post(
                            f"{base_url}/sendVideo",
                            data=video_data,
                            files={"video": (mp4_path.name, f, "video/mp4")},
                        )
                        resp.raise_for_status()
                else:
                    _post_telegram_text(
                        client,
                        base_url,
                        chat_id,
                        f"{caption}\n(MP4 {file_size_mb:.1f} MB &gt; 48 MB limit)",
                        reply_markup=video_markup,
                    )

                if not is_longform and thumb_path is not None and thumb_path.exists():
                    cover_caption = _format_titled_caption(
                        "<b>Reels Cover (9:16 + 4:5 Grid Safe)</b>\n",
                        blueprint.title,
                    )
                    cover_markup = _build_reply_markup(
                        [[_copy_button("📋 Copy Cover Text", cover_text or blueprint.title)]]
                    )
                    _send_telegram_photo(
                        client,
                        base_url,
                        chat_id,
                        thumb_path,
                        cover_caption,
                        reply_markup=cover_markup,
                    )

                for idx, msg in enumerate(checklist_messages):
                    _post_telegram_text(
                        client,
                        base_url,
                        chat_id,
                        msg,
                        reply_markup=checklist_markup if idx == len(checklist_messages) - 1 else None,
                    )

                for idx, msg in enumerate(meta_messages):
                    _post_telegram_text(
                        client,
                        base_url,
                        chat_id,
                        msg,
                        reply_markup=meta_markup if idx == len(meta_messages) - 1 else None,
                    )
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
        "<b>American Markup Weekly Maintenance</b>\n"
        f"- YouTube videos synced: <code>{videos_synced}</code>\n"
        f"- Prompt weights updated: <code>{weights_updated}</code>\n"
        f"- Stale rejected topics pruned: <code>{pruned_topics}</code>\n"
        f"- Backup exported: <code>{_escape_html(backup_filename)}</code>"
    )
    with httpx.Client(timeout=30.0) as client:
        resp = client.post(
            f"{base_url}/sendMessage",
            json={"chat_id": chat_id, "text": text, "parse_mode": "HTML"},
        )
        resp.raise_for_status()
