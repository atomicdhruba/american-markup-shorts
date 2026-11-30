"""Shared Pydantic schemas mirroring Neon rows and Remotion Zod input props."""

from __future__ import annotations

from typing import Annotated, Literal, Union
from pydantic import BaseModel, Field, field_validator, model_validator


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


class TopicCandidate(BaseModel):
    """Candidate story discovered from curated tech/business RSS or APIs."""

    slug: str = Field(..., min_length=3, max_length=140)
    title: str = Field(..., min_length=5, max_length=220)
    source_name: str
    source_url: str
    summary: str = Field(..., min_length=10, max_length=2000)
    keywords: list[str] = Field(default_factory=list)


class HookSplitScene(BaseModel):
    """Opening 0-3s pattern-interrupt split comparison hook."""

    scene_type: Literal["hook_split"] = "hook_split"
    kicker: str = Field(..., max_length=28, description="Short badge label like TECH MYTH or $40B MISTAKE")
    headline: str = Field(..., max_length=56, description="Bold 4-7 word visual hook")
    left_label: str = Field(..., max_length=22)
    left_value: str = Field(..., max_length=18)
    right_label: str = Field(..., max_length=22)
    right_value: str = Field(..., max_length=18)
    narration: str = Field(..., min_length=15, max_length=220)
    sfx: Literal["whoosh", "pop", "tick"] = "whoosh"


class StatCounterScene(BaseModel):
    """Animated numeric counter scene highlighting one striking metric."""

    scene_type: Literal["stat_counter"] = "stat_counter"
    eyebrow: str = Field(..., max_length=30)
    number_prefix: str = Field(default="", max_length=4)
    target_number: float = Field(..., description="Numeric value to animate up to")
    number_suffix: str = Field(default="", max_length=8, description="Unit like B, M, %, ms, x")
    decimals: int = Field(default=0, ge=0, le=2)
    caption: str = Field(..., max_length=70)
    narration: str = Field(..., min_length=15, max_length=260)
    sfx: Literal["whoosh", "pop", "tick"] = "pop"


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
    narration: str = Field(..., min_length=15, max_length=260)
    sfx: Literal["whoosh", "pop", "tick"] = "tick"


class FlowStep(BaseModel):
    """Single step node in a FlowDiagramScene."""

    title: str = Field(..., max_length=22)
    detail: str = Field(..., max_length=42)


class FlowDiagramScene(BaseModel):
    """3-step architectural mechanism flow diagram."""

    scene_type: Literal["flow_diagram"] = "flow_diagram"
    diagram_title: str = Field(..., max_length=44)
    steps: list[FlowStep] = Field(..., min_length=3, max_length=3)
    narration: str = Field(..., min_length=20, max_length=280)
    sfx: Literal["whoosh", "pop", "tick"] = "whoosh"


class CalloutCardScene(BaseModel):
    """High-contrast terminal/highlight card showing a mechanism or twist."""

    scene_type: Literal["callout_card"] = "callout_card"
    badge: str = Field(..., max_length=26)
    headline: str = Field(..., max_length=54)
    highlight_phrase: str = Field(..., max_length=42)
    subtext: str = Field(..., max_length=80)
    narration: str = Field(..., min_length=15, max_length=260)
    sfx: Literal["whoosh", "pop", "tick"] = "pop"


class LoopCloserScene(BaseModel):
    """Final payoff scene designed to loop seamlessly back into Frame 0."""

    scene_type: Literal["loop_closer"] = "loop_closer"
    takeaway_label: str = Field(..., max_length=28)
    payoff_headline: str = Field(..., max_length=58)
    loop_prompt: str = Field(..., max_length=48, description="Short CTA/loop hint like WATCH AGAIN ->")
    narration: str = Field(..., min_length=15, max_length=220)
    sfx: Literal["whoosh", "pop", "tick"] = "whoosh"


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
    narration: str = Field(..., min_length=15, max_length=260)
    sfx: Literal["whoosh", "pop", "tick"] = "tick"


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
    narration: str = Field(..., min_length=15, max_length=280)
    sfx: Literal["whoosh", "pop", "tick"] = "tick"


class QuoteHighlightScene(BaseModel):
    """Large attributed quote with context."""

    scene_type: Literal["quote_highlight"] = "quote_highlight"
    quote: str = Field(..., max_length=120)
    attribution: str = Field(..., max_length=36)
    context: str = Field(default="", max_length=80)
    narration: str = Field(..., min_length=15, max_length=260)
    sfx: Literal["whoosh", "pop", "tick"] = "pop"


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
    tags: list[str] = Field(..., min_length=5, max_length=10)
    pinned_comment: str = Field(..., min_length=10, max_length=180)
    synthetic_media_disclosure: bool = True
    scenes: list[SceneInput] = Field(..., min_length=5, max_length=7)

    @field_validator("title")
    @classmethod
    def check_title_clean(cls, v: str) -> str:
        return v.strip().strip('"')

    @model_validator(mode="after")
    def validate_structure_and_length(self) -> "ShortBlueprint":
        if self.scenes[0].scene_type != "hook_split":
            raise ValueError("First scene must be hook_split for strong 0-2s retention")
        if self.scenes[-1].scene_type != "loop_closer":
            raise ValueError("Last scene must be loop_closer for replay retention")
        total_words = sum(len(s.narration.split()) for s in self.scenes)
        if not (55 <= total_words <= 140):
            raise ValueError(
                f"Total narration word count {total_words} outside 55-140 word viral window"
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
    """Scene payload enriched with exact TTS audio timings for Remotion."""

    scene_type: str
    durationInFrames: int
    startFrame: int
    audioFile: str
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
    seriesBadge: str
    musicFile: str
    scenes: list[RenderedSceneProps]
