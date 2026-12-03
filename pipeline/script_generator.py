"""Gemini Flash grounded script generation + Critic QA gate with model fallback."""

from __future__ import annotations

import hashlib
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


class ReceiptLineItemPayload(BaseModel):
    label: str
    amount: str
    highlight: bool
    tag: str


class ReceiptBreakdownPayload(BaseModel):
    receipt_title: str
    items: list[ReceiptLineItemPayload]
    total_label: str
    total_value: str
    stamp_text: str


class DollarSplitSegmentPayload(BaseModel):
    label: str
    share_pct: float
    display_amount: str
    highlight: bool


class DollarSplitPayload(BaseModel):
    split_title: str
    total_bill: str
    segments: list[DollarSplitSegmentPayload]
    footnote: str


class DotGridPayload(BaseModel):
    grid_title: str
    highlighted_count: int
    extra_count: int
    stat_headline: str
    stat_label: str
    subtext: str


class GeminiSceneDTO(BaseModel):
    scene_type: str
    narration: str
    sfx: str
    broll_query: Optional[str] = None
    hook_split: Optional[HookSplitPayload] = None
    stat_counter: Optional[StatCounterPayload] = None
    bar_chart: Optional[BarChartPayload] = None
    flow_diagram: Optional[FlowDiagramPayload] = None
    callout_card: Optional[CalloutCardPayload] = None
    loop_closer: Optional[LoopCloserPayload] = None
    comparison_table: Optional[ComparisonTablePayload] = None
    timeline_stack: Optional[TimelineStackPayload] = None
    quote_highlight: Optional[QuoteHighlightPayload] = None
    receipt_breakdown: Optional[ReceiptBreakdownPayload] = None
    dollar_split: Optional[DollarSplitPayload] = None
    dot_grid: Optional[DotGridPayload] = None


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

VALID_SFX = {"whoosh", "pop", "tick", "stamp", "cash"}
HOOK_STYLES: tuple[str, ...] = (
    "shock_metric",
    "hidden_mechanism",
    "costly_mistake",
    "contrarian_myth",
)
STALE_OPENER_PATTERNS = [
    r"^\s*did\s+you\s+know\b",
    r"^\s*hey\s+guys\b",
    r"^\s*in\s+today'?s\s+video\b",
    r"^\s*welcome\s+back\b",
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
        if sc.broll_query and sc.broll_query.strip():
            payload["broll_query"] = sc.broll_query.strip()[:60]
        clean_sfx = sc.sfx.strip()
        payload["sfx"] = clean_sfx if clean_sfx in VALID_SFX else "whoosh"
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
            "synthetic_media_disclosure": False,
            "scenes": scenes,
        }
    )


def pick_preferred_hook_style(weights: dict[str, dict[str, float]], seed_key: str) -> str:
    """Deterministically rotate hook styles weighted by analytics performance."""
    hook_w = weights.get("hook_style", {})
    weighted_styles = [(style, max(0.2, float(hook_w.get(style, 1.0)))) for style in HOOK_STYLES]
    total = sum(w for _, w in weighted_styles)
    digest_int = int.from_bytes(
        hashlib.sha256((seed_key or "american-markup").encode("utf-8")).digest()[:8],
        "big",
    )
    target = (digest_int % 10000) / 10000.0 * total
    cursor = 0.0
    for style, weight in weighted_styles:
        cursor += weight
        if target <= cursor:
            return style
    return HOOK_STYLES[0]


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
    """Ask Gemini to pick the most relatable US consumer-markup / money-mechanics story."""
    if len(candidates) == 1:
        return candidates[0]

    batch = candidates[:12]
    listing = "\n".join(
        f"[{idx}] ({c.source_name}) {c.title} — {c.summary[:220]}"
        for idx, c in enumerate(batch)
    )
    prompt = (
        "You are an elite US YouTube Shorts producer for 'American Markup' (everyday US consumer economics & hidden business mechanics).\n"
        "Pick the single topic index below that gives everyday US adults the strongest 'Wait, I pay for THAT?!' moment AND high advertiser RPM.\n"
        "PREFER: US household brands (Costco, Starbucks, Target, Amazon, Chase, Uber, Netflix, airlines, Ticketmaster), "
        "receipt markups, junk/service fees, loyalty lock-in, credit/fintech mechanics, and pricing psychology.\n"
        "AVOID: dry Fed rate/bond chatter, executive reshuffles, obscure B2B SaaS/coding news, partisan politics, or personal stock-picking advice.\n\n"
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
    preferred_hook_style: str | None = None,
) -> ShortBlueprint:
    """Generate a structured, loop-ready ShortBlueprint grounded in the source story."""
    feedback_block = ""
    if feedback:
        feedback_block = (
            "\n\nPREVIOUS DRAFT FAILED VALIDATION OR QA. FIX THESE EXACT ISSUES:\n- "
            + "\n- ".join(feedback)
        )

    hook_directive = (
        f'- Target `hook_style`: "{preferred_hook_style}" (unless the source clearly fits another style better).'
        if preferred_hook_style in HOOK_STYLES
        else "- Choose the sharpest `hook_style` for this topic."
    )

    prompt = f"""You are the lead writer and motion director for "American Markup", a viral US YouTube Shorts show explaining the hidden markups, fees, and business math behind everyday American spending.

SOURCE TOPIC (stay strictly grounded in these facts and verified context — NEVER invent fake percentages, dollar amounts, or quotes):
Title: {topic.title}
Source: {topic.source_name} ({topic.source_url})
Summary: {topic.summary}

ADAPTIVE STRATEGY WEIGHTS:
{_pick_weighted_guidance(weights)}
{hook_directive}

HOOK STYLE PLAYBOOK (Scene 0 MUST create immediate tension in its first 7 words):
- "shock_metric": Lead with a jaw-dropping dollar figure on an everyday item (e.g. "Why a 79-dollar printer needs 3,000-dollar ink...").
- "hidden_mechanism": Expose an invisible receipt/app trick happening behind the scenes (e.g. "Every tap in this coffee app funds...").
- "costly_mistake": Show how a normal habit quietly costs regular shoppers extra money (e.g. "Paying cash at checkout quietly charges you...").
- "contrarian_myth": Frame a common belief as a trap, NEVER as a flat true-sounding statement (e.g. "Think your bank pays for two percent cash back? Think again.").

STORYTELLING & RETENTION ARCHITECTURE (CRITICAL):
1. PERSONAL WALLET STAKES: Frame the story around an everyday US shopper's receipt, bill, or habit—NOT dry corporate MBA jargon.
2. VOICE vs. VISUAL SEPARATION:
   - Spoken `narration` tells the story in punchy, natural spoken American English (use contractions like "you're", "doesn't", "that's", short active sentences).
   - On-screen visuals show PROOF ONLY (receipt line items, dollar splits, numbers, 2-5 word labels). NEVER repeat the spoken sentence inside a card!
3. EXACT NUMBER PARITY & CLEAN TEXT:
   - Every spoken number MUST match the on-screen visual number (if screen shows "$1.6B", narration MUST say "$1.6 billion", NEVER "over one billion").
   - Never insert unnatural hyphens (write "unregulated", not "un-regulated").
4. FAST VISUAL PACING (7 to 9 scenes, 75 to 115 words total, ~23-32 seconds):
   - Scene 0 (`hook_split`) narration MUST be 6 to 11 spoken words (~1.8-2.5 seconds) so the opening shock cuts straight into visual proof before viewers swipe.
   - Keep each middle scene ultra-crisp (8 to 15 spoken words, ~1.8-3.0 seconds) so the visual switches constantly.
   - ONE SENTENCE CAN SPAN TWO SCENES: Split flowing sentences at natural pauses (e.g., end one scene's narration with a comma "," and continue in the next scene) so the voice keeps flowing while the visual cuts!
   - NEVER use the same `scene_type` twice in a row.
5. SEAMLESS SPOKEN LOOP:
   - Scene N (`loop_closer`) narration MUST end mid-clause ("...which is why", "...so every time you", "...until you realize") with NO trailing period or ellipsis, connecting grammatically straight into Scene 0's first word!
   - `loop_prompt` must be a sharp 2-4 word editorial cue (e.g. "FOLLOW THE MONEY ->" or "CHECK THE RECEIPT ->"), NEVER "Watch again".
6. DEBATE-DRIVEN PINNED COMMENT:
   - Write a short two-sided opinion prompt that sparks US viewer replies (e.g. "Smart loyalty engine or sneaky markup? Drop your take"), NEVER "Did you know...?".
7. POLICY SAFE: Zero personal financial, investing, card-application, medical, or legal advice. Zero filler ("Hey guys", "Did you know", "In today's video").

FIELD ENUM & LENGTH CONTRACT:
- `hook_style`: one of "contrarian_myth", "shock_metric", "hidden_mechanism", "costly_mistake"
- `sub_niche`: one of "us_business_money", "consumer_economics", "fintech_and_cards", "ai_business_models", "big_tech_money"
- `accent_color`: hex string like "#38BDF8", "#22C55E", "#F59E0B", "#A855F7", or "#F43F5E"
- `title`: 12-60 chars; `description`: 40-500 chars ending with `#shorts` + 3 hashtags and `{topic.source_name}`; `tags`: 5-8 items; `pinned_comment`: 10-160 chars.
- `scenes`: 7 to 9 scenes total. Each sets `scene_type`, `narration`, `sfx` ("whoosh" | "pop" | "tick" | "stamp" | "cash"), `broll_query` (tight close-up macro visual query with ZERO background store signage, crowds, or non-US shops — e.g. "close up us dollar bills", "hand tapping credit card", "paper receipt close up", "coffee cup wooden desk", "airplane wing window", NEVER wide "supermarket aisle" or abstract words like "economics"), and ONLY the matching payload object:
  * Scene 0 MUST be `"hook_split"` (narration 6-11 words <=2.5s, `kicker` <=28, `headline` <=54, `left_label`/`right_label` <=22, `left_value`/`right_value` <=18). `left_value` and `right_value` MUST show stark numeric/dollar/percentage contrast (e.g. "$1.00" vs "$6.00", "$100" vs "$138", "36%" vs "72%", "$0 Back" vs "+3% Fee") — NEVER vague phrases like "Strict Rules" or "Good".
  * Middle scenes (5-7 scenes) MUST pick at least 4 distinct visual types from:
    - `"receipt_breakdown"` (`receipt_title` <=34, 2-4 `items` with `label` <=26, `amount` <=14, `highlight` bool, `tag` <=14; `total_label` <=20, `total_value` <=14, `stamp_text` <=20) — ideal for showing hidden fees/markups on a receipt!
    - `"dollar_split"` (`split_title` <=40, `total_bill` <=18, 2-4 `segments` with `label` <=20, `share_pct` 1-100 summing ~100, `display_amount` <=14, `highlight` bool; `footnote` <=48) — ideal for who keeps each slice of $1 or $100!
    - `"dot_grid"` (`grid_title` <=42, `highlighted_count` 1-100, `extra_count` 0-20, `stat_headline` <=16, `stat_label` <=34, `subtext` <=72) — ideal for ratios/percentages like 90% renewals or 104/100 seats!
    - `"stat_counter"` (`eyebrow` <=30, `number_prefix` <=4, `target_number`, `number_suffix` <=8, `decimals` 0-2, `caption` <=70)
    - `"bar_chart"` (`chart_title` <=44, 2-4 `bars` with `label` <=18, `value` >0, `display_value` <=14, `highlight` bool; `footnote` <=48)
    - `"flow_diagram"` (`diagram_title` <=44, exactly 3 `steps` with `title` <=22, `detail` <=42)
    - `"callout_card"` (`badge` <=26, `headline` <=54, `highlight_phrase` <=42, `subtext` <=80)
    - `"comparison_table"` (`table_title` <=44, `left_header` <=18, `right_header` <=18, 2-4 `rows` with `feature` <=22, `left_value` <=14, `right_value` <=14, `winner`: "left"|"right"|"tie")
    - `"timeline_stack"` (`timeline_title` <=44, 3-5 `events` with `year` <=12, `event` <=36, `detail` <=48)
    - `"quote_highlight"` (`quote` <=120, `attribution` <=36, `context` <=80)
  * Final scene MUST be `"loop_closer"` (`takeaway_label` <=28, `payoff_headline` <=56, `loop_prompt` <=46).{feedback_block}"""

    dto = _generate_structured(client, model, prompt, GeminiBlueprintDTO, temperature=0.55)
    return _dto_to_blueprint(dto)


def _deterministic_policy_check(blueprint: ShortBlueprint) -> list[str]:
    full_text = " ".join(s.narration for s in blueprint.scenes) + " " + blueprint.title
    issues: list[str] = []
    for pattern in BANNED_YMYL_PATTERNS:
        if re.search(pattern, full_text, flags=re.IGNORECASE):
            issues.append(f"Matched restricted YMYL/spam phrase: {pattern}")
    opener = blueprint.scenes[0].narration
    if len(opener.split()) > 13:
        issues.append("Scene 0 hook_split narration exceeds 13 words; tighten opening hook to <=11 words (~2.5s)")
    for pattern in STALE_OPENER_PATTERNS:
        if re.search(pattern, opener, flags=re.IGNORECASE):
            issues.append("Scene 0 uses a stale filler opener; hook immediately with tension or wallet stakes")
            break
    if len(set(s.scene_type for s in blueprint.scenes)) < 4:
        issues.append("Need at least 4 distinct scene types for high visual retention")
    for prev, curr in zip(blueprint.scenes, blueprint.scenes[1:]):
        if prev.scene_type == curr.scene_type:
            issues.append(f"Adjacent scenes repeat scene_type='{curr.scene_type}'; vary visual templates every beat")
            break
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
        "- It invents unsupported numbers/claims contradicting the source, OR spoken narration numbers mismatch on-screen scene numbers.\n"
        "- Scene 0 sounds like a slow Wikipedia definition, lacks stark dollar/number contrast on hook_split cards, or states a myth without tension in the first 7 words.\n"
        "- Visual cards parrot the full spoken narration sentence instead of showing crisp proof/labels.\n"
        "- The final loop_closer narration does not connect grammatically into Scene 0's first word.\n"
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
        "Follow American Markup for daily 35-second breakdowns on US business, pricing & fintech."
    )
    return formatted[:1450]


def _draft_and_review_topic(
    *,
    client: genai.Client,
    model: str,
    topic: TopicCandidate,
    weights: dict[str, dict[str, float]],
    max_attempts: int,
    preferred_hook_style: str | None = None,
) -> tuple[ShortBlueprint | None, CriticVerdict | None, Exception | None]:
    feedback: list[str] | None = None
    last_blueprint: ShortBlueprint | None = None
    last_verdict: CriticVerdict | None = None
    last_error: Exception | None = None

    for _ in range(max_attempts):
        try:
            blueprint = generate_blueprint(
                client,
                model,
                topic,
                weights,
                feedback=feedback,
                preferred_hook_style=preferred_hook_style,
            )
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
    seed_key: str = "",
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
    target_hook = pick_preferred_hook_style(weights, seed_key or primary.slug)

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
            preferred_hook_style=target_hook,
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
