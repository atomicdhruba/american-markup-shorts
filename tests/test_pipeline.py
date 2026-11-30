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


def test_dto_to_blueprint_supports_new_scene_types() -> None:
    from pipeline.script_generator import (
        ComparisonRowPayload,
        ComparisonTablePayload,
        GeminiBlueprintDTO,
        GeminiSceneDTO,
        HookSplitPayload,
        LoopCloserPayload,
        QuoteHighlightPayload,
        TimelineEventPayload,
        TimelineStackPayload,
        _dto_to_blueprint,
    )

    dto = GeminiBlueprintDTO(
        hook_style="hidden_mechanism",
        sub_niche="consumer_economics",
        accent_color="#22C55E",
        title="How Airline Overbooking Actually Saves You Money",
        description="Airlines model no-show probabilities cleanly. #shorts #airlines #economics",
        tags=["airlines", "economics", "pricing", "travel", "shorts"],
        pinned_comment="Have you ever taken an airline bump voucher?",
        scenes=[
            GeminiSceneDTO(
                scene_type="hook_split",
                narration="Airlines sell more seats than exist on nearly every peak flight.",
                sfx="whoosh",
                hook_split=HookSplitPayload(
                    kicker="AIRLINE MATH",
                    headline="Why Seats Are Sold Twice",
                    left_label="Empty Seat",
                    left_value="$0",
                    right_label="Overbooked",
                    right_value="+$220",
                ),
            ),
            GeminiSceneDTO(
                scene_type="comparison_table",
                narration="Comparing empty seat losses against predictable no-show averages explains the whole model.",
                sfx="tick",
                comparison_table=ComparisonTablePayload(
                    table_title="SEAT ECONOMICS",
                    left_header="No Overbook",
                    right_header="With Model",
                    rows=[
                        ComparisonRowPayload(feature="Spoiled Seats", left_value="8%", right_value="1%", winner="right"),
                        ComparisonRowPayload(feature="Base Fare", left_value="Higher", right_value="Lower", winner="right"),
                    ],
                ),
            ),
            GeminiSceneDTO(
                scene_type="timeline_stack",
                narration="Over decades, carriers moved from manual guesses to live no-show curves.",
                sfx="tick",
                timeline_stack=TimelineStackPayload(
                    timeline_title="PRICING EVOLUTION",
                    events=[
                        TimelineEventPayload(year="1978", event="Airline Deregulation", detail="Dynamic fares launch"),
                        TimelineEventPayload(year="1990s", event="Yield Systems", detail="Historical no-show models"),
                        TimelineEventPayload(year="Today", event="Real-Time Bids", detail="App voucher auctions"),
                    ],
                ),
            ),
            GeminiSceneDTO(
                scene_type="quote_highlight",
                narration="Federal aviation data confirms most bumped travelers now volunteer for travel credits.",
                sfx="pop",
                quote_highlight=QuoteHighlightPayload(
                    quote="Over 90% of oversold bumps are voluntary voucher auctions.",
                    attribution="US DOT Data",
                    context="Travelers pick cash credits instead of forced delays",
                ),
            ),
            GeminiSceneDTO(
                scene_type="loop_closer",
                narration="Filling empty seats keeps base ticket prices down, which is why...",
                sfx="whoosh",
                loop_closer=LoopCloserPayload(
                    takeaway_label="MARGIN DEFENSE",
                    payoff_headline="Overselling Covers Thin Airline Margins",
                    loop_prompt="Which explains why ->",
                ),
            ),
        ],
    )
    bp = _dto_to_blueprint(dto)
    assert len(bp.scenes) == 5
    assert [s.scene_type for s in bp.scenes] == [
        "hook_split",
        "comparison_table",
        "timeline_stack",
        "quote_highlight",
        "loop_closer",
    ]


def test_generate_thumbnail_creates_1080x1920_jpeg(tmp_path) -> None:
    from PIL import Image
    from pipeline.thumbnail import generate_thumbnail

    out = tmp_path / "thumb.jpg"
    generate_thumbnail(
        title="Why Costco Keeps Its $1.50 Hot Dog Combo Forever",
        accent_color="#F59E0B",
        output_path=out,
        kicker="COSTCO MATH",
    )
    assert out.exists()
    with Image.open(out) as im:
        assert im.size == (1080, 1920)
        assert im.format == "JPEG"


def test_voice_and_music_selection_and_seo_description() -> None:
    from pipeline.main import _demo_blueprint
    from pipeline.script_generator import format_seo_description
    from pipeline.tts_kokoro import select_ambient_bed, select_voice

    pool = ["af_heart", "am_michael", "af_bella", "am_fenrir"]
    assert select_voice("2026-12-01", pool, "af_heart") == select_voice("2026-12-01", pool, "af_heart")
    chosen = {select_voice(f"2026-12-{d:02d}", pool, "af_heart") for d in range(1, 15)}
    assert len(chosen) >= 3

    assert select_ambient_bed("fintech_and_cards", "contrarian_myth") == "sfx/ambient_pulse.wav"
    assert select_ambient_bed("consumer_economics", "shock_metric") == "sfx/ambient_warm.wav"

    bp = _demo_blueprint()
    topic = TopicCandidate(
        slug="stripe-40ms",
        title="Stripe 40ms",
        source_name="US Business Case Bank",
        source_url="https://stripe.com/guides/payment-fraud-radar",
        summary="Stripe stops fraud cleanly.",
    )
    seo = format_seo_description(bp, topic)
    assert "Source: US Business Case Bank" in seo
    assert "#shorts" in seo.lower()


def test_create_verified_blueprint_falls_back_to_alternate_topic(monkeypatch) -> None:
    from pipeline.main import _demo_blueprint
    from pipeline.models import CriticVerdict
    from pipeline import script_generator as sg

    c1 = TopicCandidate(
        slug="topic-bad",
        title="Bad Topic One For Testing",
        source_name="Test",
        source_url="https://example.com/1",
        summary="Summary for bad topic one.",
    )
    c2 = TopicCandidate(
        slug="topic-good",
        title="Good Fallback Topic Two",
        source_name="Test",
        source_url="https://example.com/2",
        summary="Summary for good fallback topic.",
    )

    rejected_log: list[str] = []
    monkeypatch.setattr(sg, "genai", type("DummyGenAI", (), {"Client": lambda **kw: object()}))
    monkeypatch.setattr(sg, "select_best_topic", lambda client, model, cands: cands[0])
    monkeypatch.setattr(sg, "generate_blueprint", lambda *a, **kw: _demo_blueprint())

    def fake_review(client, model, topic, bp):
        if topic.slug == "topic-bad":
            return CriticVerdict(
                approved=False,
                factual_score=4,
                retention_score=4,
                policy_safe=True,
                reasons=["Weak grounding"],
            )
        return CriticVerdict(
            approved=True,
            factual_score=9,
            retention_score=9,
            policy_safe=True,
            reasons=[],
        )

    monkeypatch.setattr(sg, "review_blueprint", fake_review)

    picked, bp, verdict = sg.create_verified_blueprint(
        api_key="dummy-key",
        model="gemini-3.6-flash",
        candidates=[c1, c2],
        weights={},
        max_attempts=2,
        max_topic_fallbacks=2,
        on_topic_rejected=lambda t, r: rejected_log.append(t.slug),
    )
    assert picked.slug == "topic-good"
    assert verdict.approved is True
    assert rejected_log == ["topic-bad"]


def test_dry_run_pipeline_e2e_mocked(tmp_path, monkeypatch) -> None:
    import sys
    from types import SimpleNamespace
    from pipeline import main as pm
    from pipeline.models import CriticVerdict, RemotionProps, RenderedSceneProps

    bp = pm._demo_blueprint()
    topic = TopicCandidate(
        slug="mock-topic",
        title="How Mock Stripe Checks Cards",
        source_name="Test",
        source_url="https://example.com",
        summary="Summary for mocked E2E dry run test.",
    )

    class FakeDB:
        def __init__(self, url: str) -> None:
            self.upserted = []

        def ensure_schema(self, path) -> None:
            pass

        def get_video_by_run_id(self, run_id: str):
            return None

        def get_recent_topic_slugs_and_titles(self, limit: int = 300):
            return []

        def get_prompt_weights(self):
            return {}

        def insert_topic_if_new(self, cand, status="queued"):
            return "00000000-0000-0000-0000-000000000001"

        def upsert_video_run(self, **kwargs):
            self.upserted.append(kwargs)
            return "00000000-0000-0000-0000-000000000002"

    sent_previews: list[dict] = []
    fake_settings = SimpleNamespace(
        root_dir=tmp_path,
        remotion_dir=tmp_path / "remotion",
        models_dir=tmp_path / "models",
        assets_dir=tmp_path / "assets",
        out_dir=tmp_path / "out",
        database_url="postgresql://mock/mock",
        gemini_api_key="dummy",
        gemini_model="gemini-3.6-flash",
        kokoro_model_path=tmp_path / "m.onnx",
        kokoro_voices_path=tmp_path / "v.bin",
        kokoro_voice="af_heart",
        kokoro_voice_pool=["af_heart", "am_michael"],
        kokoro_speed=1.05,
        youtube_client_id="",
        youtube_client_secret="",
        youtube_refresh_token="",
        youtube_privacy_status="scheduled",
        youtube_publish_time_utc="17:30",
        youtube_daily_quota_limit=4800,
        telegram_bot_token="tok",
        telegram_chat_id="123",
        remotion_concurrency=2,
        fps=30,
        dry_run=True,
    )
    (tmp_path / "sql").mkdir(parents=True)
    (tmp_path / "sql" / "001_init.sql").write_text("", encoding="utf-8")

    monkeypatch.setattr(pm, "load_settings", lambda: fake_settings)
    monkeypatch.setattr(pm, "ensure_audio_assets", lambda p: None)
    monkeypatch.setattr(pm, "ensure_kokoro_models", lambda p: (tmp_path / "m.onnx", tmp_path / "v.bin"))
    monkeypatch.setattr(pm, "NeonDB", FakeDB)
    monkeypatch.setattr(pm, "fetch_candidate_topics", lambda: [topic])
    monkeypatch.setattr(
        pm,
        "create_verified_blueprint",
        lambda **kw: (topic, bp, CriticVerdict(approved=True, factual_score=9, retention_score=9, policy_safe=True, reasons=[])),
    )
    monkeypatch.setattr(
        pm,
        "synthesize_short_audio",
        lambda **kw: RemotionProps(
            runId=kw["run_id"],
            fps=30,
            totalDurationInFrames=900,
            accentColor="#38BDF8",
            seriesBadge="AMERICAN MARKUP",
            musicFile="sfx/ambient_bed.wav",
            scenes=[
                RenderedSceneProps(
                    scene_type="hook_split",
                    durationInFrames=900,
                    startFrame=0,
                    audioFile="render_audio/scene_0.wav",
                    sfx="whoosh",
                    captions=[],
                    data={},
                )
            ],
        ),
    )
    monkeypatch.setattr(pm, "prepare_remotion_public", lambda **kw: tmp_path / "props.json")

    def fake_render(**kw):
        kw["output_mp4"].parent.mkdir(parents=True, exist_ok=True)
        kw["output_mp4"].write_bytes(b"fake-mp4")
        return kw["output_mp4"]

    monkeypatch.setattr(pm, "render_short_mp4", fake_render)
    monkeypatch.setattr(pm, "send_short_preview", lambda **kw: sent_previews.append(kw))
    monkeypatch.setattr(sys, "argv", ["pipeline.main", "--dry-run", "--run-id=test-e2e-01"])

    rc = pm.run_daily(pm.parse_args(["--dry-run", "--run-id=test-e2e-01"]))
    assert rc == 0
    assert (tmp_path / "out" / "test-e2e-01_thumb.jpg").exists()
    assert len(sent_previews) == 1
    assert sent_previews[0]["publish_status"] == "rendered"
    assert sent_previews[0]["voice_id"] in {"af_heart", "am_michael"}


def test_daily_quota_guard_blocks_upload_over_limit(tmp_path, monkeypatch) -> None:
    from types import SimpleNamespace
    from pipeline import main as pm
    from pipeline.models import CriticVerdict, RemotionProps, RenderedSceneProps

    bp = pm._demo_blueprint()
    topic = TopicCandidate(
        slug="quota-topic",
        title="Quota Guard Test Topic Title",
        source_name="Test",
        source_url="https://example.com",
        summary="Summary for quota limit guard test.",
    )

    class ExhaustedQuotaDB:
        def __init__(self, url: str) -> None:
            pass

        def ensure_schema(self, path) -> None:
            pass

        def get_video_by_run_id(self, run_id: str):
            return None

        def get_recent_topic_slugs_and_titles(self, limit: int = 300):
            return []

        def get_prompt_weights(self):
            return {}

        def insert_topic_if_new(self, cand, status="queued"):
            return "00000000-0000-0000-0000-000000000001"

        def get_daily_quota_usage(self, usage_date):
            return {"units_used": 4000, "uploads_count": 2}

    fake_settings = SimpleNamespace(
        root_dir=tmp_path,
        remotion_dir=tmp_path / "remotion",
        models_dir=tmp_path / "models",
        assets_dir=tmp_path / "assets",
        out_dir=tmp_path / "out",
        database_url="postgresql://mock/mock",
        gemini_api_key="dummy",
        gemini_model="gemini-3.6-flash",
        kokoro_model_path=tmp_path / "m.onnx",
        kokoro_voices_path=tmp_path / "v.bin",
        kokoro_voice="af_heart",
        kokoro_voice_pool=["af_heart"],
        kokoro_speed=1.05,
        youtube_client_id="cid",
        youtube_client_secret="csec",
        youtube_refresh_token="rtok",
        youtube_privacy_status="scheduled",
        youtube_publish_time_utc="17:30",
        youtube_daily_quota_limit=4800,
        telegram_bot_token="",
        telegram_chat_id="",
        remotion_concurrency=2,
        fps=30,
        dry_run=False,
    )
    (tmp_path / "sql").mkdir(parents=True)
    (tmp_path / "sql" / "001_init.sql").write_text("", encoding="utf-8")

    monkeypatch.setattr(pm, "load_settings", lambda: fake_settings)
    monkeypatch.setattr(pm, "ensure_audio_assets", lambda p: None)
    monkeypatch.setattr(pm, "ensure_kokoro_models", lambda p: (tmp_path / "m.onnx", tmp_path / "v.bin"))
    monkeypatch.setattr(pm, "NeonDB", ExhaustedQuotaDB)
    monkeypatch.setattr(pm, "fetch_candidate_topics", lambda: [topic])
    monkeypatch.setattr(
        pm,
        "create_verified_blueprint",
        lambda **kw: (topic, bp, CriticVerdict(approved=True, factual_score=9, retention_score=9, policy_safe=True, reasons=[])),
    )
    monkeypatch.setattr(
        pm,
        "synthesize_short_audio",
        lambda **kw: RemotionProps(
            runId=kw["run_id"],
            fps=30,
            totalDurationInFrames=900,
            accentColor="#38BDF8",
            seriesBadge="AMERICAN MARKUP",
            musicFile="sfx/ambient_bed.wav",
            scenes=[
                RenderedSceneProps(
                    scene_type="hook_split",
                    durationInFrames=900,
                    startFrame=0,
                    audioFile="render_audio/scene_0.wav",
                    sfx="whoosh",
                    captions=[],
                    data={},
                )
            ],
        ),
    )
    monkeypatch.setattr(pm, "prepare_remotion_public", lambda **kw: tmp_path / "props.json")
    monkeypatch.setattr(pm, "render_short_mp4", lambda **kw: kw["output_mp4"])

    with pytest.raises(RuntimeError, match="Daily YouTube quota guard triggered"):
        pm.run_daily(pm.parse_args(["--run-id=test-quota-01"]))
