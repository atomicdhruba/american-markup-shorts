"""Shared Pydantic schemas mirroring Neon rows and Remotion Zod input props."""

from __future__ import annotations

import re
from typing import Annotated, Literal, Union
from pydantic import BaseModel, Field, field_validator, model_validator


def _clean_youtube_title(raw: str) -> str:
    """Strip stray quotes and hashtags (while preserving #1 style ranks) cleanly."""
    cleaned = re.sub(r"(?:^|\s)#[A-Za-z][A-Za-z0-9_]*", " ", str(raw or ""))
    cleaned = re.sub(r"\s+", " ", cleaned).strip().strip('"').strip("'")
    return cleaned or str(raw or "").strip().strip('"')


HookStyle = Literal["contrarian_myth", "shock_metric", "hidden_mechanism", "costly_mistake"]
SubNiche = Literal[
    "us_business_money",
    "consumer_economics",
    "fintech_and_cards",
    "ai_business_models",
    "big_tech_money",
    "ai_architecture",
    "internet_infrastructure",
    "chip_hardware",
]


SfxName = Literal["whoosh", "pop", "tick", "stamp", "cash", "hook_hit", "riser_snap"]
HookVariant = Literal["price_shock", "receipt_zoom", "split_stack", "spotlight_stat"]


class TopicCandidate(BaseModel):
    """Candidate story discovered from curated tech/business RSS or APIs."""

    slug: str = Field(..., min_length=3, max_length=140)
    title: str = Field(..., min_length=5, max_length=220)
    source_name: str
    source_url: str
    summary: str = Field(..., min_length=10, max_length=2000)
    keywords: list[str] = Field(default_factory=list)
    research_context: str = Field(default="", max_length=3000)

    @field_validator("research_context", mode="before")
    @classmethod
    def clamp_research_context(cls, v: object) -> str:
        return str(v or "").strip()[:3000]


class HookSplitScene(BaseModel):
    """Opening 0-3s pattern-interrupt split comparison hook."""

    scene_type: Literal["hook_split"] = "hook_split"
    hook_variant: HookVariant = "spotlight_stat"
    kicker: str = Field(..., max_length=28, description="Short badge label like TECH MYTH or $40B MISTAKE")
    headline: str = Field(..., max_length=56, description="Bold 4-7 word visual hook")
    left_label: str = Field(..., max_length=22)
    left_value: str = Field(..., max_length=18)
    right_label: str = Field(..., max_length=22)
    right_value: str = Field(..., max_length=18)
    broll_query: str = Field(default="american retail checkout", max_length=60)
    narration: str = Field(..., min_length=15, max_length=260)
    sfx: SfxName = "hook_hit"


class StatCounterScene(BaseModel):
    """Animated numeric counter scene highlighting one striking metric."""

    scene_type: Literal["stat_counter"] = "stat_counter"
    eyebrow: str = Field(..., max_length=30)
    number_prefix: str = Field(default="", max_length=4)
    target_number: float = Field(..., description="Numeric value to animate up to")
    number_suffix: str = Field(default="", max_length=8, description="Unit like B, M, %, ms, x")
    decimals: int = Field(default=0, ge=0, le=2)
    caption: str = Field(..., max_length=70)
    broll_query: str = Field(default="us dollar cash money", max_length=60)
    narration: str = Field(..., min_length=15, max_length=420)
    sfx: SfxName = "pop"


class BarDatum(BaseModel):
    """Single bar item in a BarChartScene."""

    label: str = Field(..., max_length=18)
    value: float = Field(..., gt=0)
    display_value: str = Field(..., max_length=14)
    highlight: bool = False


class BarChartScene(BaseModel):
    """Animated horizontal/vertical comparison bar chart."""

    scene_type: Literal["bar_chart"] = "bar_chart"
    chart_title: str = Field(..., max_length=44)
    bars: list[BarDatum] = Field(..., min_length=2, max_length=4)
    footnote: str = Field(default="", max_length=48)
    broll_query: str = Field(default="retail shopping aisle", max_length=60)
    narration: str = Field(..., min_length=15, max_length=420)
    sfx: SfxName = "tick"


class FlowStep(BaseModel):
    """Single step node in a FlowDiagramScene."""

    title: str = Field(..., max_length=22)
    detail: str = Field(..., max_length=42)


class FlowDiagramScene(BaseModel):
    """3-step architectural mechanism flow diagram."""

    scene_type: Literal["flow_diagram"] = "flow_diagram"
    diagram_title: str = Field(..., max_length=44)
    steps: list[FlowStep] = Field(..., min_length=3, max_length=3)
    broll_query: str = Field(default="credit card terminal payment", max_length=60)
    narration: str = Field(..., min_length=20, max_length=420)
    sfx: SfxName = "whoosh"


class CalloutCardScene(BaseModel):
    """High-contrast terminal/highlight card showing a mechanism or twist."""

    scene_type: Literal["callout_card"] = "callout_card"
    badge: str = Field(..., max_length=26)
    headline: str = Field(..., max_length=54)
    highlight_phrase: str = Field(..., max_length=42)
    subtext: str = Field(..., max_length=80)
    broll_query: str = Field(default="person checking receipt", max_length=60)
    narration: str = Field(..., min_length=15, max_length=420)
    sfx: SfxName = "pop"


class LoopCloserScene(BaseModel):
    """Final payoff scene designed to loop seamlessly back into Frame 0."""

    scene_type: Literal["loop_closer"] = "loop_closer"
    takeaway_label: str = Field(..., max_length=28)
    payoff_headline: str = Field(..., max_length=58)
    loop_prompt: str = Field(..., max_length=48, description="Short editorial loop cue like FOLLOW THE DOLLAR ->")
    broll_query: str = Field(default="cash register checkout store", max_length=60)
    narration: str = Field(..., min_length=15, max_length=260)
    sfx: SfxName = "whoosh"


class ComparisonRow(BaseModel):
    """Single row in a ComparisonTableScene."""

    feature: str = Field(..., max_length=22)
    left_value: str = Field(..., max_length=14)
    right_value: str = Field(..., max_length=14)
    winner: Literal["left", "right", "tie"] = "tie"


class ComparisonTableScene(BaseModel):
    """Side-by-side feature comparison table (e.g., Free vs Premium)."""

    scene_type: Literal["comparison_table"] = "comparison_table"
    table_title: str = Field(..., max_length=44)
    left_header: str = Field(..., max_length=18)
    right_header: str = Field(..., max_length=18)
    rows: list[ComparisonRow] = Field(..., min_length=2, max_length=4)
    broll_query: str = Field(default="american consumer shopping", max_length=60)
    narration: str = Field(..., min_length=15, max_length=420)
    sfx: SfxName = "tick"


class TimelineEvent(BaseModel):
    """Single event in a TimelineStackScene."""

    year: str = Field(..., max_length=12)
    event: str = Field(..., max_length=36)
    detail: str = Field(..., max_length=48)


class TimelineStackScene(BaseModel):
    """Vertical timeline of key events or milestones."""

    scene_type: Literal["timeline_stack"] = "timeline_stack"
    timeline_title: str = Field(..., max_length=44)
    events: list[TimelineEvent] = Field(..., min_length=3, max_length=5)
    broll_query: str = Field(default="wall street city skyline", max_length=60)
    narration: str = Field(..., min_length=15, max_length=420)
    sfx: SfxName = "tick"


class QuoteHighlightScene(BaseModel):
    """Large attributed quote with context."""

    scene_type: Literal["quote_highlight"] = "quote_highlight"
    quote: str = Field(..., max_length=120)
    attribution: str = Field(..., max_length=36)
    context: str = Field(default="", max_length=80)
    broll_query: str = Field(default="newspaper financial documents", max_length=60)
    narration: str = Field(..., min_length=15, max_length=420)
    sfx: SfxName = "pop"


class ReceiptLineItem(BaseModel):
    """Single line item on a stylized consumer receipt."""

    label: str = Field(..., max_length=26)
    amount: str = Field(..., max_length=14)
    highlight: bool = False
    tag: str = Field(default="", max_length=14)


class ReceiptBreakdownScene(BaseModel):
    """Itemized receipt showing hidden fees, markups, or price splits."""

    scene_type: Literal["receipt_breakdown"] = "receipt_breakdown"
    receipt_title: str = Field(..., max_length=34)
    items: list[ReceiptLineItem] = Field(..., min_length=2, max_length=4)
    total_label: str = Field(..., max_length=20)
    total_value: str = Field(..., max_length=14)
    stamp_text: str = Field(..., max_length=20)
    broll_query: str = Field(default="grocery store checkout receipt", max_length=60)
    narration: str = Field(..., min_length=15, max_length=420)
    sfx: SfxName = "stamp"


class DollarSplitSegment(BaseModel):
    """Single slice in a DollarSplitScene stacked bill breakdown."""

    label: str = Field(..., max_length=20)
    share_pct: float = Field(..., gt=0, le=100)
    display_amount: str = Field(..., max_length=14)
    highlight: bool = False


class DollarSplitScene(BaseModel):
    """Visualizes how $1 or $100 splits across stakeholders."""

    scene_type: Literal["dollar_split"] = "dollar_split"
    split_title: str = Field(..., max_length=40)
    total_bill: str = Field(..., max_length=18)
    segments: list[DollarSplitSegment] = Field(..., min_length=2, max_length=4)
    footnote: str = Field(default="", max_length=48)
    broll_query: str = Field(default="counting dollar bills cash", max_length=60)
    narration: str = Field(..., min_length=15, max_length=420)
    sfx: SfxName = "cash"


class DotGridScene(BaseModel):
    """10x10 visual grid turning percentages or ratios into instant visual proof."""

    scene_type: Literal["dot_grid"] = "dot_grid"
    grid_title: str = Field(..., max_length=42)
    highlighted_count: int = Field(..., ge=1, le=100)
    extra_count: int = Field(default=0, ge=0, le=20)
    stat_headline: str = Field(..., max_length=16)
    stat_label: str = Field(..., max_length=34)
    subtext: str = Field(default="", max_length=72)
    broll_query: str = Field(default="crowded american supermarket", max_length=60)
    narration: str = Field(..., min_length=15, max_length=420)
    sfx: SfxName = "pop"


class LineChartPoint(BaseModel):
    """Single chronological data point in a LineChartScene."""

    label: str = Field(..., max_length=12)
    value: float
    display_value: str = Field(..., max_length=14)
    highlight: bool = False


class LineChartScene(BaseModel):
    """Animated SVG trend line showing multi-year price, margin, or inflation moves."""

    scene_type: Literal["line_chart"] = "line_chart"
    chart_title: str = Field(..., max_length=44)
    points: list[LineChartPoint] = Field(..., min_length=3, max_length=6)
    trend_badge: str = Field(default="", max_length=18)
    footnote: str = Field(default="", max_length=48)
    broll_query: str = Field(default="us dollar bills dark table", max_length=60)
    narration: str = Field(..., min_length=15, max_length=420)
    sfx: SfxName = "tick"


class DocumentZoomScene(BaseModel):
    """SEC filing, FTC notice, or policy excerpt with animated highlighter sweep."""

    scene_type: Literal["document_zoom"] = "document_zoom"
    source_header: str = Field(..., max_length=36)
    doc_date: str = Field(default="", max_length=16)
    excerpt_before: str = Field(default="", max_length=60)
    highlight_text: str = Field(..., max_length=90)
    excerpt_after: str = Field(default="", max_length=60)
    stamp_text: str = Field(default="", max_length=20)
    footnote: str = Field(default="", max_length=48)
    broll_query: str = Field(default="newspaper financial documents", max_length=60)
    narration: str = Field(..., min_length=15, max_length=420)
    sfx: SfxName = "stamp"


SceneInput = Annotated[
    Union[
        HookSplitScene,
        StatCounterScene,
        BarChartScene,
        FlowDiagramScene,
        CalloutCardScene,
        LoopCloserScene,
        ComparisonTableScene,
        TimelineStackScene,
        QuoteHighlightScene,
        ReceiptBreakdownScene,
        DollarSplitScene,
        DotGridScene,
        LineChartScene,
        DocumentZoomScene,
    ],
    Field(discriminator="scene_type"),
]


class ShortBlueprint(BaseModel):
    """Complete LLM-generated Short specification prior to TTS timing."""

    hook_style: HookStyle
    sub_niche: SubNiche
    accent_color: str = Field(..., pattern=r"^#[0-9A-Fa-f]{6}$")
    title: str = Field(..., min_length=12, max_length=65)
    description: str = Field(..., min_length=30, max_length=1500)
    tags: list[str] = Field(..., min_length=5, max_length=15)
    pinned_comment: str = Field(..., min_length=10, max_length=220)
    instagram_caption: str = Field(default="", max_length=2200)
    facebook_caption: str = Field(default="", max_length=2200)
    thumbnail_stat: str = Field(default="", max_length=18)
    thumbnail_hook: str = Field(default="", max_length=36)
    synthetic_media_disclosure: bool = False
    scenes: list[SceneInput] = Field(..., min_length=5, max_length=9)

    @field_validator("instagram_caption", "facebook_caption", mode="before")
    @classmethod
    def clamp_social_captions(cls, v: object) -> str:
        return str(v or "").strip()[:2200]

    @field_validator("thumbnail_stat", mode="before")
    @classmethod
    def clamp_thumb_stat(cls, v: object) -> str:
        return str(v or "").strip()[:18]

    @field_validator("thumbnail_hook", mode="before")
    @classmethod
    def clamp_thumb_hook(cls, v: object) -> str:
        return str(v or "").strip()[:36]

    @field_validator("title")
    @classmethod
    def check_title_clean(cls, v: str) -> str:
        return _clean_youtube_title(v)

    @model_validator(mode="after")
    def validate_structure_and_length(self) -> "ShortBlueprint":
        if self.scenes[0].scene_type != "hook_split":
            raise ValueError("First scene must be hook_split for strong 0-2s retention")
        if self.scenes[-1].scene_type != "loop_closer":
            raise ValueError("Last scene must be loop_closer for replay retention")
        for idx, sc in enumerate(self.scenes):
            limit = (
                220
                if sc.scene_type in {"hook_split", "loop_closer"}
                else (280 if sc.scene_type in {"flow_diagram", "timeline_stack"} else 260)
            )
            if len(sc.narration) > limit:
                raise ValueError(
                    f"Short scene {idx} ({sc.scene_type}) narration {len(sc.narration)} chars exceeds {limit}-char Shorts cap"
                )
        total_words = sum(len(s.narration.split()) for s in self.scenes)
        if not (55 <= total_words <= 155):
            raise ValueError(
                f"Total narration word count {total_words} outside 55-155 word viral window"
            )
        return self


class CriticVerdict(BaseModel):
    """Automated editorial & YouTube YPP compliance check result."""

    approved: bool
    factual_score: int = Field(..., ge=1, le=10)
    retention_score: int = Field(..., ge=1, le=10)
    policy_safe: bool
    reasons: list[str] = Field(default_factory=list)


class CaptionWord(BaseModel):
    """Remotion @remotion/captions compatible Caption item."""

    text: str
    startMs: int
    endMs: int
    timestampMs: int | None
    confidence: float | None = 1.0


class RenderedSceneProps(BaseModel):
    """Scene payload enriched with exact TTS audio timings and B-roll background for Remotion."""

    scene_type: str
    durationInFrames: int
    startFrame: int
    audioFile: str
    mediaFile: str = ""
    mediaType: Literal["video", "image", "none"] = "none"
    mediaFileAlt: str = ""
    mediaTypeAlt: Literal["video", "image", "none"] = "none"
    chapterTitle: str = ""
    sfx: str
    captions: list[CaptionWord]
    data: dict


class RemotionProps(BaseModel):
    """Root props JSON serialized to remotion/public/props.json."""

    runId: str
    fps: int
    width: int = 1080
    height: int = 1920
    totalDurationInFrames: int
    accentColor: str
    hookStyle: str = "hidden_mechanism"
    seriesBadge: str
    musicFile: str
    scenes: list[RenderedSceneProps]


class LongFormChapter(BaseModel):
    """Structured narrative chapter containing multiple animated visual scenes."""

    chapter_title: str = Field(..., min_length=3, max_length=48)
    scenes: list[SceneInput] = Field(..., min_length=2, max_length=4)


class LongFormBlueprint(BaseModel):
    """3-5 minute horizontal 16:9 Deep Dive specification prior to TTS synthesis."""

    hook_style: HookStyle
    sub_niche: SubNiche
    accent_color: str = Field(..., pattern=r"^#[0-9A-Fa-f]{6}$")
    title: str = Field(..., min_length=15, max_length=85)
    description: str = Field(..., min_length=40, max_length=4500)
    tags: list[str] = Field(..., min_length=5, max_length=15)
    pinned_comment: str = Field(..., min_length=10, max_length=240)
    thumbnail_stat: str = Field(default="", max_length=18)
    thumbnail_hook: str = Field(default="", max_length=36)
    synthetic_media_disclosure: bool = False
    chapters: list[LongFormChapter] = Field(..., min_length=3, max_length=6)

    @field_validator("thumbnail_stat", mode="before")
    @classmethod
    def clamp_lf_thumb_stat(cls, v: object) -> str:
        return str(v or "").strip()[:18]

    @field_validator("thumbnail_hook", mode="before")
    @classmethod
    def clamp_lf_thumb_hook(cls, v: object) -> str:
        return str(v or "").strip()[:36]

    @property
    def scenes(self) -> list[SceneInput]:
        return [sc for ch in self.chapters for sc in ch.scenes]

    @property
    def chapter_titles(self) -> list[str]:
        return [ch.chapter_title for ch in self.chapters for _ in ch.scenes]

    @field_validator("title")
    @classmethod
    def check_longform_title(cls, v: str) -> str:
        return _clean_youtube_title(v)

    @model_validator(mode="after")
    def validate_longform_structure(self) -> "LongFormBlueprint":
        all_scenes = self.scenes
        if not (10 <= len(all_scenes) <= 18):
            raise ValueError(f"Long-form total scenes {len(all_scenes)} must be between 10 and 18")
        if all_scenes[0].scene_type != "hook_split":
            raise ValueError("Deep dive opening scene must be hook_split")
        if all_scenes[-1].scene_type != "loop_closer":
            raise ValueError("Deep dive closing scene must be loop_closer")
        total_words = sum(len(s.narration.split()) for s in all_scenes)
        if not (280 <= total_words <= 980):
            raise ValueError(
                f"Long-form narration word count {total_words} outside 280-980 word deep-dive window"
            )
        return self
