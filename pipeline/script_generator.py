"""Gemini Flash grounded script generation + Critic QA gate with model fallback."""

from __future__ import annotations

import json
import re
from typing import Any, Callable, Optional, TypeVar

from google import genai
from google.genai import types
from google.genai.errors import APIError
from pydantic import BaseModel, Field, ValidationError

from .models import CriticVerdict, ShortBlueprint, TopicCandidate

TModel = TypeVar("TModel", bound=BaseModel)

FALLBACK_FLASH_MODELS: tuple[str, ...] = (
    "gemini-3.6-flash",
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3.5-flash",
    "gemini-3.5-flash-lite",
)

RETRIABLE_HTTP_CODES = {404, 429, 500, 503, 504}


class TopicSelection(BaseModel):
    """Structured selection picking the best topic for US Business & Tech Shorts."""

    selected_index: int
    reason: str


# --- Lightweight unconstrained DTOs for Gemini constrained-decoding compatibility ---


class HookSplitPayload(BaseModel):
    kicker: str
    headline: str
    left_label: str
    left_value: str
    right_label: str
    right_value: str


class StatCounterPayload(BaseModel):
    eyebrow: str
    number_prefix: str
    target_number: float
    number_suffix: str
    decimals: int
    caption: str


class BarItemPayload(BaseModel):
    label: str
    value: float
    display_value: str
    highlight: bool


class BarChartPayload(BaseModel):
    chart_title: str
    bars: list[BarItemPayload]
    footnote: str


class FlowStepPayload(BaseModel):
    title: str
    detail: str


class FlowDiagramPayload(BaseModel):
    diagram_title: str
    steps: list[FlowStepPayload]


class CalloutCardPayload(BaseModel):
    badge: str
    headline: str
    highlight_phrase: str
    subtext: str


class LoopCloserPayload(BaseModel):
    takeaway_label: str
    payoff_headline: str
    loop_prompt: str


class ComparisonRowPayload(BaseModel):
    feature: str
    left_value: str
    right_value: str
    winner: str


class ComparisonTablePayload(BaseModel):
    table_title: str
    left_header: str
    right_header: str
    rows: list[ComparisonRowPayload]


class TimelineEventPayload(BaseModel):
    year: str
    event: str
    detail: str


class TimelineStackPayload(BaseModel):
    timeline_title: str
    events: list[TimelineEventPayload]


class QuoteHighlightPayload(BaseModel):
    quote: str
    attribution: str
    context: str


class GeminiSceneDTO(BaseModel):
    scene_type: str
    narration: str
    sfx: str
    hook_split: Optional[HookSplitPayload] = None
    stat_counter: Optional[StatCounterPayload] = None
    bar_chart: Optional[BarChartPayload] = None
    flow_diagram: Optional[FlowDiagramPayload] = None
    callout_card: Optional[CalloutCardPayload] = None
    loop_closer: Optional[LoopCloserPayload] = None
    comparison_table: Optional[ComparisonTablePayload] = None
    timeline_stack: Optional[TimelineStackPayload] = None
    quote_highlight: Optional[QuoteHighlightPayload] = None


class GeminiBlueprintDTO(BaseModel):
    hook_style: str
    sub_niche: str
    accent_color: str
    title: str
    description: str
    tags: list[str]
    pinned_comment: str
    scenes: list[GeminiSceneDTO]


class GeminiCriticDTO(BaseModel):
    approved: bool
    factual_score: int
    retention_score: int
    policy_safe: bool
    reasons: list[str]


BANNED_YMYL_PATTERNS = [
    r"\bguaranteed\s+(returns?|profit|income)\b",
    r"\bbuy\s+this\s+(stock|coin|token|etf)\b",
    r"\byou\s+should\s+(invest|buy|short)\b",
    r"\bfinancial\s+advice\b",
    r"\bcure[sd]?\s+(cancer|diabetes|disease)\b",
    r"\bmedical\s+advice\b",
    r"\bget\s+rich\s+quick\b",
    r"\btax\s+evasion\b",
]


def _candidate_model_chain(primary_model: str) -> list[str]:
    seen: list[str] = []
    for name in (primary_model, *FALLBACK_FLASH_MODELS):
        clean = name.strip()
        if clean and clean not in seen:
            seen.append(clean)
    return seen


def _generate_structured(
    client: genai.Client,
    primary_model: str,
    contents: str,
    schema: type[TModel],
    temperature: float,
) -> TModel:
    """Call Gemini structured JSON generation, falling back across Flash models on 404/429/503."""
    last_exc: Exception | None = None
    for model_name in _candidate_model_chain(primary_model):
        try:
            resp = client.models.generate_content(
                model=model_name,
                contents=contents,
                config={
                    "response_mime_type": "application/json",
                    "response_schema": schema,
                    "temperature": temperature,
                },
            )
            if resp.parsed is None:
                raise ValueError(f"Model {model_name} returned empty parsed output")
            return resp.parsed
        except APIError as exc:
            last_exc = exc
            if getattr(exc, "code", None) not in RETRIABLE_HTTP_CODES:
                raise
            print(f"[gemini] Model {model_name} unavailable ({exc.code}); trying fallback...")
        except Exception as exc:
            # Catch httpx2.ReadTimeout / transport errors and fail over to next Flash model
            if "Timeout" not in type(exc).__name__ and not isinstance(exc, TimeoutError):
                raise
            last_exc = exc
            print(f"[gemini] Model {model_name} timed out ({type(exc).__name__}); trying fallback...")
    assert last_exc is not None
    raise last_exc


def _dto_to_blueprint(dto: GeminiBlueprintDTO) -> ShortBlueprint:
    """Convert unconstrained Gemini DTO into strictly validated ShortBlueprint."""
    scenes: list[dict[str, Any]] = []
    for sc in dto.scenes:
        st = sc.scene_type.strip()
        payload_obj = getattr(sc, st, None)
        if payload_obj is None:
            raise ValueError(f"Scene with scene_type='{st}' is missing its '{st}' payload object")
        payload = payload_obj.model_dump()
        payload["scene_type"] = st
        payload["narration"] = sc.narration.strip()
        payload["sfx"] = sc.sfx.strip() if sc.sfx.strip() in {"whoosh", "pop", "tick"} else "whoosh"
        scenes.append(payload)

    return ShortBlueprint.model_validate(
        {
            "hook_style": dto.hook_style.strip(),
            "sub_niche": dto.sub_niche.strip(),
            "accent_color": dto.accent_color.strip(),
            "title": dto.title.strip(),
            "description": dto.description.strip(),
            "tags": [t.strip() for t in dto.tags if t.strip()],
            "pinned_comment": dto.pinned_comment.strip(),
            "synthetic_media_disclosure": True,
            "scenes": scenes,
        }
    )


def _pick_weighted_guidance(weights: dict[str, dict[str, float]]) -> str:
    hook_w = weights.get("hook_style", {})
    niche_w = weights.get("sub_niche", {})
    top_hooks = sorted(hook_w.items(), key=lambda kv: kv[1], reverse=True)
    top_niches = sorted(niche_w.items(), key=lambda kv: kv[1], reverse=True)
    return (
        f"Preferred hook styles (highest weight first): {top_hooks}\n"
        f"Preferred sub-niches (highest weight first): {top_niches}"
    )


def select_best_topic(
    client: genai.Client,
    model: str,
    candidates: list[TopicCandidate],
) -> TopicCandidate:
    """Ask Gemini to pick the single most visual, high-retention US Business/Tech story."""
    if len(candidates) == 1:
        return candidates[0]

    batch = candidates[:12]
    listing = "\n".join(
        f"[{idx}] ({c.source_name}) {c.title} — {c.summary[:220]}"
        for idx, c in enumerate(batch)
    )
    prompt = (
        "You are an elite US YouTube Shorts producer for a 'US Business, Fintech & Tech Money' channel.\n"
        "Pick the single topic index below that maximizes BOTH US adult viewer share AND advertiser RPM.\n"
        "PREFER: US household brands (Costco, Apple, Chase, Uber, Amazon, Netflix, airlines), "
        "consumer pricing psychology, credit/fintech mechanics, and AI business economics.\n"
        "AVOID: obscure developer-only coding news, partisan politics, or personal stock-picking advice.\n\n"
        f"Candidates:\n{listing}"
    )
    parsed = _generate_structured(client, model, prompt, TopicSelection, temperature=0.2)
    idx = parsed.selected_index if 0 <= parsed.selected_index < len(batch) else 0
    return batch[idx]


def generate_blueprint(
    client: genai.Client,
    model: str,
    topic: TopicCandidate,
    weights: dict[str, dict[str, float]],
    feedback: list[str] | None = None,
) -> ShortBlueprint:
    """Generate a structured, loop-ready ShortBlueprint grounded in the source story."""
    feedback_block = ""
    if feedback:
        feedback_block = (
            "\n\nPREVIOUS DRAFT FAILED VALIDATION OR QA. FIX THESE EXACT ISSUES:\n- "
            + "\n- ".join(feedback)
        )

    prompt = f"""You are a US YouTube Shorts scriptwriter and motion-graphics director for the channel "American Markup".

SOURCE TOPIC (stay strictly grounded in these facts and verified business/engineering context — NEVER invent fake percentages, revenue numbers, or fake quotes):
Title: {topic.title}
Source: {topic.source_name} ({topic.source_url})
Summary: {topic.summary}

ADAPTIVE STRATEGY WEIGHTS:
{_pick_weighted_guidance(weights)}

FIELD ENUM & LENGTH CONTRACT:
- `hook_style`: one of "contrarian_myth", "shock_metric", "hidden_mechanism", "costly_mistake"
- `sub_niche`: one of "us_business_money", "consumer_economics", "fintech_and_cards", "ai_business_models", "big_tech_money"
- `accent_color`: hex string like "#38BDF8", "#22C55E", "#F59E0B", "#A855F7", or "#F43F5E"
- `title`: 12-60 chars; `description`: 40-500 chars ending with `#shorts` + 3 hashtags and `{topic.source_name}`; `tags`: 5-8 items; `pinned_comment`: 10-150 chars.
- `scenes`: 5 to 6 scenes total. Each scene sets `scene_type`, `narration`, `sfx` ("whoosh" | "pop" | "tick"), and ONLY the matching payload object for its `scene_type`:
  * Scene 0 MUST have `scene_type="hook_split"` with `hook_split` populated (`kicker` <=28 chars, `headline` <=54 chars, `left_label`/`right_label` <=22 chars, `left_value`/`right_value` <=18 chars).
  * Middle scenes (3-4 scenes) MUST use at least 2 distinct types from:
    - `"stat_counter"` (`eyebrow` <=30, `number_prefix` <=4, `target_number`, `number_suffix` <=8, `decimals` 0-2, `caption` <=70)
    - `"bar_chart"` (`chart_title` <=44, 2-4 `bars` with `label` <=18, `value` > 0, `display_value` <=14, `highlight` bool; `footnote` <=48)
    - `"flow_diagram"` (`diagram_title` <=44, exactly 3 `steps` with `title` <=22, `detail` <=42)
    - `"callout_card"` (`badge` <=26, `headline` <=54, `highlight_phrase` <=42, `subtext` <=80)
    - `"comparison_table"` (`table_title` <=44, `left_header` <=18, `right_header` <=18, 2-4 `rows` with `feature` <=22, `left_value` <=14, `right_value` <=14, `winner`: "left"|"right"|"tie")
    - `"timeline_stack"` (`timeline_title` <=44, 3-5 `events` with `year` <=12, `event` <=36, `detail` <=48)
    - `"quote_highlight"` (`quote` <=120, `attribution` <=36, `context` <=80) — only quote real documented figures or verified facts from the source.
  * Final scene MUST have `scene_type="loop_closer"` with `loop_closer` populated (`takeaway_label` <=28 chars, `payoff_headline` <=56 chars, `loop_prompt` <=46 chars) whose spoken ending connects seamlessly into Scene 0's first phrase.

STRICT VIRAL & POLICY RULES:
1. Write for everyday US adults (American English, US dollars, relatable US consumer/business angle). Zero filler ("Hey guys", "Did you know", "In today's video").
2. Total spoken words across all `scenes[].narration` MUST be 75 to 115 words (~28-40 seconds spoken).
3. NEVER give personal financial, investing, credit-card-application, medical, or legal advice. Strictly educational business analysis.{feedback_block}"""

    dto = _generate_structured(client, model, prompt, GeminiBlueprintDTO, temperature=0.55)
    return _dto_to_blueprint(dto)


def _deterministic_policy_check(blueprint: ShortBlueprint) -> list[str]:
    full_text = " ".join(s.narration for s in blueprint.scenes) + " " + blueprint.title
    issues: list[str] = []
    for pattern in BANNED_YMYL_PATTERNS:
        if re.search(pattern, full_text, flags=re.IGNORECASE):
            issues.append(f"Matched restricted YMYL/spam phrase: {pattern}")
    if len(set(s.scene_type for s in blueprint.scenes)) < 4:
        issues.append("Need at least 4 distinct scene types for high visual retention")
    return issues


def review_blueprint(
    client: genai.Client,
    model: str,
    topic: TopicCandidate,
    blueprint: ShortBlueprint,
) -> CriticVerdict:
    """Run deterministic policy checks plus Gemini QA review for YPP compliance."""
    det_issues = _deterministic_policy_check(blueprint)
    if det_issues:
        return CriticVerdict(
            approved=False,
            factual_score=5,
            retention_score=5,
            policy_safe=False,
            reasons=det_issues,
        )

    prompt = (
        "Audit this YouTube Short draft for YPP 'Inauthentic Content' risk, factual accuracy, "
        "US viewer retention, and policy compliance.\n\n"
        f"Source Summary:\n{topic.title}\n{topic.summary}\n\n"
        f"Draft JSON:\n{json.dumps(blueprint.model_dump(), indent=2)}\n\n"
        "Score factual_score and retention_score from 1 to 10.\n"
        "Reject (`approved=false`) if:\n"
        "- It invents unsupported numbers/claims contradicting the source.\n"
        "- The opening scene feels generic or slow.\n"
        "- It gives personalized investing, medical, or legal advice.\n"
        "- Visual text exceeds container lengths or feels repetitive."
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


def format_seo_description(blueprint: ShortBlueprint, topic: TopicCandidate) -> str:
    """Wrap model summary into a clean structured YouTube Shorts SEO description."""
    body = re.sub(r"\s+", " ", blueprint.description).strip()
    if "#shorts" not in body.lower():
        body = f"{body} #shorts"
    formatted = (
        f"{body}\n\n"
        f"Source: {topic.source_name} ({topic.source_url})\n"
        "Follow American Markup for daily 40-second breakdowns on US business, pricing & fintech."
    )
    return formatted[:1450]


def _draft_and_review_topic(
    *,
    client: genai.Client,
    model: str,
    topic: TopicCandidate,
    weights: dict[str, dict[str, float]],
    max_attempts: int,
) -> tuple[ShortBlueprint | None, CriticVerdict | None, Exception | None]:
    feedback: list[str] | None = None
    last_blueprint: ShortBlueprint | None = None
    last_verdict: CriticVerdict | None = None
    last_error: Exception | None = None

    for _ in range(max_attempts):
        try:
            blueprint = generate_blueprint(client, model, topic, weights, feedback=feedback)
        except (ValidationError, ValueError) as exc:
            last_error = exc
            feedback = [f"Schema/length validation failed: {exc}"]
            continue

        verdict = review_blueprint(client, model, topic, blueprint)
        last_blueprint = blueprint
        last_verdict = verdict
        if verdict.approved:
            blueprint.description = format_seo_description(blueprint, topic)
            return blueprint, verdict, None
        feedback = verdict.reasons or ["Improve hook urgency and factual precision."]

    return last_blueprint, last_verdict, last_error


def create_verified_blueprint(
    api_key: str,
    model: str,
    candidates: list[TopicCandidate],
    weights: dict[str, dict[str, float]],
    max_attempts: int = 3,
    max_topic_fallbacks: int = 2,
    on_topic_rejected: Callable[[TopicCandidate, list[str]], None] | None = None,
) -> tuple[TopicCandidate, ShortBlueprint, CriticVerdict]:
    """Select best topic, generate blueprint, and pass Critic QA with topic fallback."""
    if not api_key:
        raise ValueError("GEMINI_API_KEY is not configured")

    # Single-attempt HTTP per model so our fallback chain skips 503/429 spikes immediately
    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(
            timeout=45_000,
            retry_options=types.HttpRetryOptions(attempts=1),
        ),
    )
    primary = select_best_topic(client, model, candidates)
    ordered_topics = [primary] + [c for c in candidates if c.slug != primary.slug]
    topic_pool = ordered_topics[: max(1, max_topic_fallbacks)]

    last_topic = primary
    last_blueprint: ShortBlueprint | None = None
    last_verdict: CriticVerdict | None = None
    last_error: Exception | None = None

    for idx, topic in enumerate(topic_pool):
        bp, verdict, err = _draft_and_review_topic(
            client=client,
            model=model,
            topic=topic,
            weights=weights,
            max_attempts=max_attempts,
        )
        last_topic = topic
        if bp is not None:
            last_blueprint = bp
        if verdict is not None:
            last_verdict = verdict
        if err is not None:
            last_error = err

        if bp is not None and verdict is not None and verdict.approved:
            return topic, bp, verdict

        reasons = (verdict.reasons if verdict else None) or ([str(err)] if err else ["QA rejected"])
        if on_topic_rejected is not None:
            on_topic_rejected(topic, reasons)
        if idx + 1 < len(topic_pool):
            print(f"[script] Topic '{topic.slug}' failed QA; retrying fallback topic '{topic_pool[idx + 1].slug}'...")

    if last_blueprint is not None and last_verdict is not None:
        return last_topic, last_blueprint, last_verdict
    assert last_error is not None
    raise last_error
