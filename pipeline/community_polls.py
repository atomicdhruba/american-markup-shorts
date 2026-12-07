"""Automated YouTube Community Poll & Post copy generator (delivered via Telegram)."""

from __future__ import annotations

import re
from typing import Any

from google import genai
from pydantic import BaseModel, Field

from .discovery import enrich_topic_context, format_topic_brief
from .models import LongFormBlueprint, ShortBlueprint, TopicCandidate
from .script_generator import (
    _build_rotating_gemini_clients,
    _generate_structured,
    _nvidia_generate_structured,
)

COMMUNITY_POSTS_URL = "https://www.youtube.com/@americanmarkup/community"


class CommunityPollPayload(BaseModel):
    """Structured YouTube Community Poll + Image Post bundle."""

    poll_question: str = Field(..., min_length=12, max_length=180)
    poll_options: list[str] = Field(..., min_length=2, max_length=4)
    poll_follow_up_reply: str = Field(default="", max_length=180)
    image_post_caption: str = Field(..., min_length=20, max_length=420)
    best_post_window: str = Field(default="3:00 PM - 6:00 PM EST")


def _fallback_community_pack(
    *,
    video_title: str,
    topic_summary: str,
    video_url: str,
    is_longform: bool,
) -> CommunityPollPayload:
    clean_title = re.sub(r"\s+", " ", video_title).strip()
    summary = re.sub(r"\s+", " ", topic_summary).strip()
    if len(summary) > 170:
        summary = summary[:167].rsplit(" ", 1)[0] + "…"
    cta_label = "Full 16:9 breakdown" if is_longform else "35-sec math breakdown"
    return CommunityPollPayload(
        poll_question=f"Quick US money vote on '{clean_title}' — fair pricing or hidden markup?",
        poll_options=[
            "Fair cost for real value",
            "Sneaky markup on buyers",
            "Need regulators to step in",
            "Wait — drop the exact numbers",
        ],
        poll_follow_up_reply=f"Here is the source-backed math ({cta_label}): {video_url}",
        image_post_caption=(
            f"{summary}\n\n"
            f"Watch the {cta_label}: {video_url}\n"
            "Which company's pricing trick should we audit next?"
        ),
        best_post_window="4 hours before 20:00 UTC Short (11:00 AM EST / 8:00 AM PST)" if not is_longform else "Weekend 11:00 AM - 2:00 PM EST",
    )


def _normalize_poll_payload(
    raw: CommunityPollPayload,
    *,
    video_url: str,
    fallback: CommunityPollPayload,
) -> CommunityPollPayload:
    q = re.sub(r"\s+", " ", raw.poll_question).strip()
    if len(q) < 12:
        q = fallback.poll_question
    q = q[:180]

    opts: list[str] = []
    seen: set[str] = set()
    for opt in raw.poll_options:
        clean = re.sub(r"\s+", " ", opt).strip()[:65]
        if clean and clean.lower() not in seen:
            seen.add(clean.lower())
            opts.append(clean)
        if len(opts) >= 4:
            break
    if len(opts) < 2:
        opts = fallback.poll_options

    caption = re.sub(r"[ \t]+", " ", raw.image_post_caption).strip()
    if video_url and video_url not in caption:
        caption = f"{caption}\n\nWatch here: {video_url}"
    caption = caption[:450]

    follow_up = re.sub(r"\s+", " ", raw.poll_follow_up_reply).strip()
    if video_url and video_url not in follow_up:
        follow_up = f"{follow_up} {video_url}".strip() if follow_up else fallback.poll_follow_up_reply
    follow_up = follow_up[:220]

    return CommunityPollPayload(
        poll_question=q,
        poll_options=opts,
        poll_follow_up_reply=follow_up,
        image_post_caption=caption,
        best_post_window=raw.best_post_window.strip()[:80] or fallback.best_post_window,
    )


def generate_community_pack(
    *,
    api_key: str,
    model: str,
    blueprint: ShortBlueprint | LongFormBlueprint | None = None,
    topic: TopicCandidate | None = None,
    recent_videos: list[dict[str, Any]] | None = None,
    youtube_video_id: str | None = None,
    is_longform: bool = False,
    seed_key: str = "",
    api_keys: list[str] | None = None,
    nvidia_api_keys: list[str] | None = None,
    nvidia_model: str = "minimaxai/minimax-m3.1-flash",
) -> CommunityPollPayload:
    """Create a 1-tap YouTube Community Poll + Companion Post tied to channel content."""
    if youtube_video_id:
        video_url = (
            f"https://www.youtube.com/watch?v={youtube_video_id}"
            if is_longform
            else f"https://www.youtube.com/shorts/{youtube_video_id}"
        )
    elif recent_videos and recent_videos[0].get("youtube_video_id"):
        first = recent_videos[0]
        vid = str(first["youtube_video_id"])
        is_lf = str(first.get("run_id", "")).startswith("deep-")
        video_url = (
            f"https://www.youtube.com/watch?v={vid}"
            if is_lf
            else f"https://www.youtube.com/shorts/{vid}"
        )
    else:
        video_url = "https://www.youtube.com/@americanmarkup"

    video_title = (
        blueprint.title
        if blueprint is not None
        else str((recent_videos or [{}])[0].get("title", "US Corporate Pricing Breakdown"))
    )
    topic_summary = (
        topic.summary
        if topic is not None
        else str((recent_videos or [{}])[0].get("description", "How modern US companies price everyday goods and services."))
    )
    fallback = _fallback_community_pack(
        video_title=video_title,
        topic_summary=topic_summary,
        video_url=video_url,
        is_longform=is_longform,
    )

    if not api_key or api_key == "dummy":
        return fallback

    topic_block = (
        format_topic_brief(enrich_topic_context(topic))
        if topic is not None
        else "\n".join(
            f"- {r.get('title', '')} ({r.get('sub_niche', '')})"
            for r in (recent_videos or [])[:5]
        )
    )
    format_name = "Saturday 16:9 Deep Dive" if is_longform else "Daily Short"
    prompt = f"""You are the audience growth strategist for YouTube channel "American Markup" (@americanmarkup, US consumer economics, fintech & Big Tech pricing).

VIDEO CONTEXT ({format_name}):
- Title: {video_title}
- Video URL: {video_url}
- Details:
{topic_block or topic_summary}

Create 2 YouTube Community Tab posts designed to pull Home-feed viewers and turn casual Shorts watchers into returning subscribers:
1. `poll_question` (<= 150 chars) + `poll_options` (3 or 4 punchy tap options, EACH <= 55 chars):
   - Use either a surprising US wallet guess/quiz (without revealing the exact answer in the question) OR a sharp consumer-vs-company debate vote.
2. `poll_follow_up_reply` (<= 160 chars): a 1-line comment we can reply under our own poll sharing the source answer + `{video_url}`.
3. `image_post_caption` (<= 340 chars): crisp hook caption to pair with the thumbnail image, ending with a teaser link `{video_url}` + a question inviting replies.
4. `best_post_window`: recommended US EST / UTC posting slot.

Return strict JSON matching CommunityPollPayload."""

    try:
        clients = _build_rotating_gemini_clients(api_key, api_keys, seed_key or video_title)
        raw = _generate_structured(
            clients[0],
            model,
            prompt,
            CommunityPollPayload,
            temperature=0.6,
            backup_clients=clients[1:],
        )
        return _normalize_poll_payload(raw, video_url=video_url, fallback=fallback)
    except Exception:
        nim_raw = _nvidia_generate_structured(
            nvidia_keys=nvidia_api_keys,
            primary_model=nvidia_model,
            system_prompt="You create crisp high-engagement YouTube Community polls for US audiences. Output ONLY valid JSON.",
            user_prompt=prompt,
            schema=CommunityPollPayload,
            temperature=0.5,
            max_tokens=700,
        )
        if nim_raw is not None:
            return _normalize_poll_payload(nim_raw, video_url=video_url, fallback=fallback)
        return fallback
