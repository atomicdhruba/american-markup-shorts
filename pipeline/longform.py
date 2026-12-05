"""3-5 minute horizontal 16:9 Deep Dive investigative script generator + Critic QA."""

from __future__ import annotations

import json
import re
from typing import Any, Callable

from google import genai
from pydantic import BaseModel, ValidationError

from .models import CriticVerdict, LongFormBlueprint, RenderedSceneProps, TopicCandidate
from .script_generator import (
    _BACKUP_CLIENTS_CTX,
    BANNED_YMYL_PATTERNS,
    SCENE_FIELD_SPECS,
    STALE_OPENER_PATTERNS,
    GeminiCriticDTO,
    GeminiSceneDTO,
    _apply_nvidia_cross_critic,
    _build_rotating_gemini_clients,
    _dto_scene_to_dict,
    _generate_structured,
    _pick_weighted_guidance,
    format_seo_description,
    pick_preferred_hook_style,
    select_best_topic,
)


class LongFormChapterDTO(BaseModel):
    chapter_title: str
    scenes: list[GeminiSceneDTO]


class LongFormBlueprintDTO(BaseModel):
    hook_style: str
    sub_niche: str
    accent_color: str
    title: str
    description: str
    tags: list[str]
    pinned_comment: str
    thumbnail_stat: str | None = None
    thumbnail_hook: str | None = None
    chapters: list[LongFormChapterDTO]


def build_youtube_chapters_block(scenes: list[RenderedSceneProps], fps: int = 30) -> str:
    """Build valid YouTube description timestamp chapters (starting at 00:00, >=10s apart)."""
    markers: list[tuple[int, str]] = []
    last_title = ""
    last_sec = -100
    rate = max(1, int(fps))

    for sc in scenes:
        title = (sc.chapterTitle or "").strip()
        if not title or title == last_title:
            continue
        sec = int(round(sc.startFrame / float(rate)))
        if not markers:
            sec = 0
        elif sec - last_sec < 10:
            continue
        markers.append((sec, title))
        last_title = title
        last_sec = sec

    if len(markers) < 3:
        return ""
    lines = ["Chapters:"]
    for sec, label in markers:
        mm, ss = divmod(sec, 60)
        lines.append(f"{mm:02d}:{ss:02d} {label}")
    return "\n".join(lines)


def _dto_to_longform_blueprint(dto: LongFormBlueprintDTO) -> LongFormBlueprint:
    chapters: list[dict[str, Any]] = []
    for ch in dto.chapters:
        chapters.append(
            {
                "chapter_title": ch.chapter_title.strip()[:48],
                "scenes": [_dto_scene_to_dict(sc) for sc in ch.scenes],
            }
        )
    return LongFormBlueprint.model_validate(
        {
            "hook_style": dto.hook_style.strip(),
            "sub_niche": dto.sub_niche.strip(),
            "accent_color": dto.accent_color.strip(),
            "title": dto.title.strip(),
            "description": dto.description.strip(),
            "tags": [t.strip() for t in dto.tags if t.strip()],
            "pinned_comment": dto.pinned_comment.strip(),
            "thumbnail_stat": (dto.thumbnail_stat or "").strip(),
            "thumbnail_hook": (dto.thumbnail_hook or "").strip(),
            "synthetic_media_disclosure": False,
            "chapters": chapters,
        }
    )


def _deterministic_longform_check(bp: LongFormBlueprint) -> list[str]:
    all_scenes = bp.scenes
    full_text = " ".join(s.narration for s in all_scenes) + " " + bp.title
    issues: list[str] = []
    for pattern in BANNED_YMYL_PATTERNS:
        if re.search(pattern, full_text, flags=re.IGNORECASE):
            issues.append(f"Matched restricted YMYL/spam phrase: {pattern}")
    opener = all_scenes[0].narration
    if len(opener.split()) > 22:
        issues.append("Chapter 1 opening hook exceeds 22 words; keep cold open tight and urgent")
    for pattern in STALE_OPENER_PATTERNS:
        if re.search(pattern, opener, flags=re.IGNORECASE):
            issues.append("Cold open uses stale filler phrase; open immediately on consumer stakes")
            break
    if len(set(s.scene_type for s in all_scenes)) < 5:
        issues.append("Need at least 5 distinct visual templates across chapters for long-form retention")
    for prev, curr in zip(all_scenes, all_scenes[1:]):
        if prev.scene_type == curr.scene_type:
            issues.append(f"Adjacent scenes repeat scene_type='{curr.scene_type}'; vary visuals every cut")
            break
    return issues


def _generate_longform_draft(
    client: genai.Client,
    model: str,
    topic: TopicCandidate,
    weights: dict[str, dict[str, float]],
    feedback: list[str] | None = None,
    preferred_hook_style: str | None = None,
) -> LongFormBlueprint:
    feedback_block = ""
    if feedback:
        feedback_block = (
            "\n\nPREVIOUS DEEP-DIVE DRAFT FAILED QA. FIX THESE EXACT ISSUES:\n- "
            + "\n- ".join(feedback)
        )

    prompt = f"""You are the lead writer and motion director for "American Markup", producing a 3-to-4 minute widescreen (16:9) investigative breakdown on US consumer pricing mechanics and corporate business math.

SOURCE TOPIC (strictly grounded — NEVER invent statistics, percentages, dollar figures, or fake quotes):
Title: {topic.title}
Source: {topic.source_name} ({topic.source_url})
Summary: {topic.summary}

STRATEGY WEIGHTS:
{_pick_weighted_guidance(weights)}
Preferred hook style: {preferred_hook_style or "shock_metric"}

DEEP-DIVE STRUCTURE CONTRACT:
- Organize into 4 chapters (`chapters`: 4 items, `chapter_title` 4-36 chars each):
  1. Chapter 1 ("The Markup Hook"): 3 scenes. Scene 0 MUST be `hook_split` with stark numeric contrast and an urgent <=20-word cold open hook (max 200 chars).
  2. Chapter 2 ("How The Pricing Trap Works"): 3-4 scenes unpacking the visible consumer experience vs behind-the-scenes math.
  3. Chapter 3 ("Who Keeps Your Money"): 3-4 scenes comparing margins, stakeholders, and historical evolution.
  4. Chapter 4 ("The System Takeaway"): 3 scenes ending with `loop_closer` (max 200 chars) summarizing the broader US economic pattern.
- Total scenes: 12 to 15 scenes overall. Keep EVERY individual scene's `narration` between 24 and 36 words (STRICTLY <= 200 chars on hook_split/loop_closer and <= 240 chars on middle scenes) totaling 360 to 540 spoken words (~3 to 3.8 minutes).
- NEVER repeat the same `scene_type` on two adjacent scenes. Use at least 5 distinct visual types (`hook_split`, `receipt_breakdown`, `dollar_split`, `bar_chart`, `flow_diagram`, `comparison_table`, `dot_grid`, `stat_counter`, `timeline_stack`, `callout_card`, `quote_highlight`, `loop_closer`).
- Every on-screen figure MUST match the spoken narration figure verbatim.
- `hook_style`: one of "shock_metric", "contrarian_myth", "hidden_mechanism", "costly_mistake".
- `sub_niche`: one of "us_business_money", "consumer_economics", "fintech_and_cards", "ai_business_models", "big_tech_money".
- `accent_color`: hex like "#38BDF8", "#22C55E", "#F59E0B", "#A855F7", or "#F43F5E".
- `title`: crisp 20-78 chars YouTube documentary title (avoid `#shorts` in title or description!).
- `description`: 80-600 chars educational summary citing `{topic.source_name}` (NO `#shorts` tag — this is widescreen 16:9 long-form).
- `tags`: 6-12 relevant keywords; `pinned_comment`: sharp viewer debate question.
- `thumbnail_stat`: 1 massive poster metric <= 8 chars (e.g. "$14T", "68%", "$0.00") grounded in the script.
- `thumbnail_hook`: 2-4 high-CTR uppercase curiosity words <= 24 chars that NEVER repeat the full title (e.g. "NEVER LENDS $1", "PURE TOLLBOOTH", "HIDDEN 3% CUT").

{SCENE_FIELD_SPECS}{feedback_block}"""

    dto = _generate_structured(client, model, prompt, LongFormBlueprintDTO, temperature=0.55)
    return _dto_to_longform_blueprint(dto)


def _review_longform_draft(
    client: genai.Client,
    model: str,
    topic: TopicCandidate,
    bp: LongFormBlueprint,
    nvidia_keys: list[str],
    nvidia_model: str,
) -> CriticVerdict:
    issues = _deterministic_longform_check(bp)
    if issues:
        return CriticVerdict(
            approved=False,
            factual_score=5,
            retention_score=5,
            policy_safe=False,
            reasons=issues,
        )

    prompt = (
        "Audit this 3-5 minute widescreen US Business explainer for factual grounding, "
        "viewer retention, YPP compliance, and exact spoken-to-visual numeric consistency.\n\n"
        f"Source:\n{topic.title}\n{topic.summary}\n\n"
        f"Draft JSON:\n{json.dumps(bp.model_dump(), indent=2)[:12000]}"
    )
    dto = _generate_structured(client, model, prompt, GeminiCriticDTO, temperature=0.1)
    verdict = CriticVerdict(
        approved=dto.approved,
        factual_score=max(1, min(10, dto.factual_score)),
        retention_score=max(1, min(10, dto.retention_score)),
        policy_safe=dto.policy_safe,
        reasons=dto.reasons,
    )
    if not verdict.policy_safe or verdict.factual_score < 7 or verdict.retention_score < 7:
        verdict.approved = False
        return verdict
    return _apply_nvidia_cross_critic(
        topic=topic,
        blueprint=bp,  # type: ignore[arg-type]
        verdict=verdict,
        nvidia_keys=nvidia_keys,
        nvidia_model=nvidia_model,
    )


def create_verified_longform_blueprint(
    *,
    api_key: str,
    model: str,
    candidates: list[TopicCandidate],
    weights: dict[str, dict[str, float]],
    max_attempts: int = 3,
    max_topic_fallbacks: int = 2,
    on_topic_rejected: Callable[[TopicCandidate, list[str]], None] | None = None,
    seed_key: str = "",
    api_keys: list[str] | None = None,
    nvidia_api_keys: list[str] | None = None,
    nvidia_model: str = "minimaxai/minimax-m3.1-flash",
) -> tuple[TopicCandidate, LongFormBlueprint, CriticVerdict]:
    """Generate and verify a 3-5 min multi-chapter 16:9 Deep Dive script."""
    clients = _build_rotating_gemini_clients(api_key, api_keys, seed_key, timeout_ms=70_000)
    client, backup_clients = clients[0], clients[1:]

    ctx_token = _BACKUP_CLIENTS_CTX.set(backup_clients)
    try:
        primary = select_best_topic(client, model, candidates)
        ordered = [primary] + [c for c in candidates if c.slug != primary.slug]
        topic_pool = ordered[: max(1, max_topic_fallbacks)]
        target_hook = pick_preferred_hook_style(weights, seed_key or primary.slug)

        last_topic = primary
        last_bp: LongFormBlueprint | None = None
        last_verdict: CriticVerdict | None = None
        last_error: Exception | None = None

        for idx, topic in enumerate(topic_pool):
            feedback: list[str] | None = None
            for _ in range(max_attempts):
                try:
                    bp = _generate_longform_draft(
                        client,
                        model,
                        topic,
                        weights,
                        feedback=feedback,
                        preferred_hook_style=target_hook,
                    )
                except (ValidationError, ValueError) as exc:
                    last_error = exc
                    feedback = [f"Schema/structure validation failed: {exc}"]
                    continue

                verdict = _review_longform_draft(
                    client,
                    model,
                    topic,
                    bp,
                    nvidia_api_keys or [],
                    nvidia_model,
                )
                last_topic = topic
                last_bp = bp
                last_verdict = verdict
                if verdict.approved:
                    clean_desc = format_seo_description(bp, topic).replace("#shorts", "").replace("  ", " ").strip()
                    bp = bp.model_copy(update={"description": clean_desc})
                    return topic, bp, verdict
                feedback = verdict.reasons or ["Tighten narrative flow and factual precision."]

            reasons = (last_verdict.reasons if last_verdict else None) or ([str(last_error)] if last_error else ["QA rejected"])
            if on_topic_rejected is not None:
                on_topic_rejected(topic, reasons)
            if idx + 1 < len(topic_pool):
                print(f"[longform] Topic '{topic.slug}' rejected; retrying '{topic_pool[idx + 1].slug}'...")

        if last_bp is not None and last_verdict is not None:
            return last_topic, last_bp, last_verdict
        assert last_error is not None
        raise last_error
    finally:
        _BACKUP_CLIENTS_CTX.reset(ctx_token)
