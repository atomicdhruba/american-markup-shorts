"""Unit tests for schemas, deduplication, and Kokoro caption alignment."""

from __future__ import annotations

import numpy as np
import pytest
from pydantic import ValidationError

from pipeline.discovery import is_similar_to_recent, score_us_money_appeal
from pipeline.models import ShortBlueprint, TopicCandidate
from pipeline.script_generator import _deterministic_policy_check
from pipeline.tts_kokoro import _extract_word_captions


def test_demo_blueprint_validates_cleanly() -> None:
    from pipeline.main import _demo_blueprint

    bp = _demo_blueprint()
    assert bp.scenes[0].scene_type == "hook_split"
    assert bp.scenes[-1].scene_type == "loop_closer"
    assert len(bp.tags) >= 5


def test_blueprint_rejects_bad_scene_order() -> None:
    with pytest.raises(ValidationError):
        ShortBlueprint(
            hook_style="shock_metric",
            sub_niche="ai_architecture",
            accent_color="#38BDF8",
            title="Valid Length Test Title Here",
            description="A grounded test description for YouTube Shorts #shorts #tech",
            tags=["tech", "ai", "shorts", "coding", "data"],
            pinned_comment="What do you think?",
            scenes=[
                {
                    "scene_type": "stat_counter",
                    "eyebrow": "TEST",
                    "target_number": 10,
                    "caption": "Not a hook_split first scene",
                    "narration": "This should fail validation because scene zero is wrong here.",
                },
                {
                    "scene_type": "stat_counter",
                    "eyebrow": "TEST 2",
                    "target_number": 20,
                    "caption": "Second",
                    "narration": "More sample narration words to reach the required minimum length.",
                },
                {
                    "scene_type": "stat_counter",
                    "eyebrow": "TEST 3",
                    "target_number": 30,
                    "caption": "Third",
                    "narration": "More sample narration words to reach the required minimum length.",
                },
                {
                    "scene_type": "stat_counter",
                    "eyebrow": "TEST 4",
                    "target_number": 40,
                    "caption": "Fourth",
                    "narration": "More sample narration words to reach the required minimum length.",
                },
                {
                    "scene_type": "loop_closer",
                    "takeaway_label": "END",
                    "payoff_headline": "Done",
                    "loop_prompt": "Again",
                    "narration": "Final loop closer narration words right here.",
                },
            ],
        )


def test_topic_deduplication_catches_overlap() -> None:
    recent = [
        {
            "slug": "stripe-fraud-40ms-abc123",
            "title": "How Stripe Blocks Credit Card Fraud in 40ms",
            "keywords": ["stripe", "fraud", "payments", "cards"],
        }
    ]
    duplicate = TopicCandidate(
        slug="different-slug-999",
        title="How Stripe Stops Credit Card Fraud Using AI Models",
        source_name="Test",
        source_url="https://example.com",
        summary="Stripe stops card fraud rapidly.",
        keywords=["stripe", "fraud", "cards", "payments"],
    )
    novel = TopicCandidate(
        slug="asml-euv-123",
        title="Why ASML Fires Lasers at Molten Tin Droplets",
        source_name="Test",
        source_url="https://example.com",
        summary="Extreme ultraviolet lithography builds sub-3nm chips.",
        keywords=["asml", "euv", "lasers", "chips"],
    )
    assert is_similar_to_recent(duplicate, recent) is True
    assert is_similar_to_recent(novel, recent) is False


def test_caption_alignment_whitespace_and_monotonic_bounds() -> None:
    sr = 24000
    t = np.linspace(0, 2.0, int(sr * 2.0), endpoint=False)
    # Active audio between 0.1s and 1.8s
    audio = np.zeros_like(t, dtype=np.float32)
    audio[int(0.1 * sr) : int(1.8 * sr)] = 0.25 * np.sin(2 * np.pi * 220 * t[int(0.1 * sr) : int(1.8 * sr)])

    captions = _extract_word_captions("Stripe checks every card fast.", audio, sr, [])
    assert len(captions) == 5
    assert captions[0].text == "Stripe"
    assert captions[1].text.startswith(" ")
    for i, c in enumerate(captions):
        assert c.endMs > c.startMs
        if i > 0:
            assert c.startMs >= captions[i - 1].startMs


def test_us_money_appeal_prioritizes_us_consumer_economics() -> None:
    us_money = TopicCandidate(
        slug="costco-model",
        title="Why Costco Keeps $1.50 Hot Dogs While Making Billions on Fees",
        source_name="CNBC Business",
        source_url="https://example.com/1",
        summary="American shoppers pay annual subscription fees that drive Costco profit.",
        keywords=["costco", "fees", "profit"],
    )
    dev_trivia = TopicCandidate(
        slug="linux-kernel-patch",
        title="New Linux Kernel Scheduler Compiler Patch Released",
        source_name="Dev Blog",
        source_url="https://example.com/2",
        summary="Developers updated a compiler optimization flag for Debian.",
        keywords=["linux", "kernel", "compiler"],
    )
    assert score_us_money_appeal(us_money) > score_us_money_appeal(dev_trivia)


def test_policy_check_blocks_personal_investing_advice() -> None:
    from pipeline.main import _demo_blueprint

    bp = _demo_blueprint()
    bp.scenes[1].narration = "You should buy this stock right now for guaranteed profit every month."
    issues = _deterministic_policy_check(bp)
    assert issues


def test_neon_retry_recovers_from_cold_start_operational_error() -> None:
    import psycopg
    from pipeline.db import NeonDB

    db = NeonDB("postgresql://user:pass@localhost/db", max_retries=3)
    calls = {"n": 0}

    class DummyConn:
        def __enter__(self):
            calls["n"] += 1
            if calls["n"] == 1:
                raise psycopg.OperationalError("cold start waking compute")
            return self

        def __exit__(self, *args):
            return False

    db._connect = DummyConn  # type: ignore[method-assign]
    result = db._run_with_retry(lambda _conn: "ok")
    assert result == "ok"
    assert calls["n"] == 2


def test_gemini_model_fallback_recovers_from_503() -> None:
    from types import SimpleNamespace
    from google.genai.errors import ServerError
    from pipeline.script_generator import TopicSelection, _generate_structured

    seen_models: list[str] = []

    class DummyModels:
        def generate_content(self, *, model, contents, config):
            seen_models.append(model)
            if len(seen_models) == 1:
                raise ServerError(503, {"error": {"code": 503, "message": "busy"}}, None)
            return SimpleNamespace(parsed=TopicSelection(selected_index=0, reason="Fallback ok"))

    dummy_client = SimpleNamespace(models=DummyModels())
    res = _generate_structured(dummy_client, "gemini-3.8-flash", "test", TopicSelection, 0.0)
    assert res.selected_index == 0
    assert seen_models == ["gemini-3.8-flash", "gemini-3.6-flash"]


def test_dto_to_blueprint_converts_valid_gemini_output() -> None:
    from pipeline.script_generator import (
        BarChartPayload,
        BarItemPayload,
        FlowDiagramPayload,
        FlowStepPayload,
        GeminiBlueprintDTO,
        GeminiSceneDTO,
        HookSplitPayload,
        LoopCloserPayload,
        StatCounterPayload,
        _dto_to_blueprint,
    )

    dto = GeminiBlueprintDTO(
        hook_style="shock_metric",
        sub_niche="us_business_money",
        accent_color="#38BDF8",
        title="Why Costco Keeps $1.50 Hot Dogs Forever",
        description="Membership fees drive Costco profits. #shorts #costco #business #money",
        tags=["costco", "business", "pricing", "shorts", "economics"],
        pinned_comment="Would you shop at Costco without the food court?",
        scenes=[
            GeminiSceneDTO(
                scene_type="hook_split",
                narration="Costco loses money on every hot dog yet prints billions every year.",
                sfx="whoosh",
                hook_split=HookSplitPayload(
                    kicker="PRICING TRAP",
                    headline="Why Hot Dogs Stay $1.50",
                    left_label="Hot Dog",
                    left_value="$1.50",
                    right_label="Membership",
                    right_value="$65/yr",
                ),
            ),
            GeminiSceneDTO(
                scene_type="stat_counter",
                narration="More than ninety percent of members renew their subscription card every single year.",
                sfx="pop",
                stat_counter=StatCounterPayload(
                    eyebrow="RENEWAL RATE",
                    number_prefix="",
                    target_number=90,
                    number_suffix="%",
                    decimals=0,
                    caption="US & Canada annual membership renewals",
                ),
            ),
            GeminiSceneDTO(
                scene_type="bar_chart",
                narration="Groceries run on thin markups while annual card fees deliver steady high margins.",
                sfx="tick",
                bar_chart=BarChartPayload(
                    chart_title="PROFIT DRIVERS",
                    bars=[
                        BarItemPayload(label="Grocery Markup", value=14, display_value="14%", highlight=False),
                        BarItemPayload(label="Fee Margin", value=95, display_value="95%", highlight=True),
                    ],
                    footnote="Membership fees fund lower shelf prices",
                ),
            ),
            GeminiSceneDTO(
                scene_type="flow_diagram",
                narration="Cheap food pulls traffic inside, locks loyalty, and turns membership renewals into cash flow.",
                sfx="whoosh",
                flow_diagram=FlowDiagramPayload(
                    diagram_title="THE FLYWHEEL",
                    steps=[
                        FlowStepPayload(title="1. Loss Leader", detail="$1.50 hot dog draws traffic"),
                        FlowStepPayload(title="2. Bulk Cart", detail="14% cap keeps prices low"),
                        FlowStepPayload(title="3. Renewals", detail="Annual fees create profit"),
                    ],
                ),
            ),
            GeminiSceneDTO(
                scene_type="loop_closer",
                narration="Cheap food keeps renewal rates sky high, which explains why...",
                sfx="whoosh",
                loop_closer=LoopCloserPayload(
                    takeaway_label="THE REAL PRODUCT",
                    payoff_headline="Costco Sells Memberships, Not Groceries",
                    loop_prompt="Which explains why ->",
                ),
            ),
        ],
    )
    bp = _dto_to_blueprint(dto)
    assert bp.title == "Why Costco Keeps $1.50 Hot Dogs Forever"
    assert len(bp.scenes) == 5


def test_gemini_model_fallback_recovers_from_timeout() -> None:
    from types import SimpleNamespace
    from pipeline.script_generator import TopicSelection, _generate_structured

    class ReadTimeout(Exception):
        pass

    seen_models: list[str] = []

    class DummyModels:
        def generate_content(self, *, model, contents, config):
            seen_models.append(model)
            if len(seen_models) == 1:
                raise ReadTimeout("The read operation timed out")
            return SimpleNamespace(parsed=TopicSelection(selected_index=1, reason="Timeout fallback ok"))

    dummy_client = SimpleNamespace(models=DummyModels())
    res = _generate_structured(dummy_client, "gemini-3.8-flash", "test", TopicSelection, 0.0)
    assert res.selected_index == 1
    assert seen_models == ["gemini-3.8-flash", "gemini-3.6-flash"]


def test_compute_next_publish_at_utc_handles_same_day_and_rollover() -> None:
    from datetime import datetime, timezone
    from pipeline.youtube_client import compute_next_publish_at_utc

    morning = datetime(2026, 11, 30, 14, 5, tzinfo=timezone.utc)
    assert compute_next_publish_at_utc("17:30", now=morning) == "2026-11-30T17:30:00Z"

    too_close = datetime(2026, 11, 30, 17, 20, tzinfo=timezone.utc)
    assert compute_next_publish_at_utc("17:30", now=too_close) == "2026-12-01T17:30:00Z"
