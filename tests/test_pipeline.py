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
    assert bp.synthetic_media_disclosure is False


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
    assert bp.synthetic_media_disclosure is False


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

    class ConnectError(Exception):
        pass

    seen_conn: list[str] = []

    class DummyConnModels:
        def generate_content(self, *, model, contents, config):
            seen_conn.append(model)
            if len(seen_conn) == 1:
                raise ConnectError("EOF occurred in violation of protocol")
            return SimpleNamespace(parsed=TopicSelection(selected_index=0, reason="ConnectError fallback ok"))

    res2 = _generate_structured(SimpleNamespace(models=DummyConnModels()), "gemini-3.6-flash", "test", TopicSelection, 0.0)
    assert res2.selected_index == 0
    assert seen_conn == ["gemini-3.6-flash", "gemini-3.5-flash"]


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
    assert bp.synthetic_media_disclosure is False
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
        youtube_synthetic_media=False,
        youtube_public_stats_viewable=False,
        telegram_bot_token="tok",
        telegram_chat_id="123",
        pexels_api_key="",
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
    monkeypatch.setattr(pm, "populate_scene_broll", lambda **kw: kw["props"])

    def fake_render(**kw):
        kw["output_mp4"].parent.mkdir(parents=True, exist_ok=True)
        kw["output_mp4"].write_bytes(b"fake-mp4")
        return kw["output_mp4"]

    monkeypatch.setattr(pm, "render_short_mp4", fake_render)
    monkeypatch.setattr(pm, "verify_rendered_mp4", lambda *a, **kw: {"ok": True, "errors": [], "warnings": [], "metrics": {}})
    monkeypatch.setattr(pm, "send_short_preview", lambda **kw: sent_previews.append(kw))
    monkeypatch.setattr(pm, "generate_community_pack", lambda **kw: object())
    monkeypatch.setattr(pm, "send_community_pack", lambda **kw: None)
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
        youtube_synthetic_media=False,
        youtube_public_stats_viewable=False,
        youtube_upload_enabled=True,
        telegram_bot_token="",
        telegram_chat_id="",
        pexels_api_key="",
        remotion_concurrency=2,
        fps=30,
        dry_run=False,
    )
    monkeypatch.setenv("YOUTUBE_UPLOAD_ENABLED", "true")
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
    monkeypatch.setattr(pm, "populate_scene_broll", lambda **kw: kw["props"])
    monkeypatch.setattr(pm, "render_short_mp4", lambda **kw: kw["output_mp4"])
    monkeypatch.setattr(pm, "verify_rendered_mp4", lambda *a, **kw: {"ok": True, "errors": [], "warnings": [], "metrics": {}})

    with pytest.raises(RuntimeError, match="Daily YouTube quota guard triggered"):
        pm.run_daily(pm.parse_args(["--run-id=test-quota-01"]))


def test_dto_to_blueprint_supports_engagement_scene_types() -> None:
    from pipeline.script_generator import (
        DollarSplitPayload,
        DollarSplitSegmentPayload,
        DotGridPayload,
        GeminiBlueprintDTO,
        GeminiSceneDTO,
        HookSplitPayload,
        LoopCloserPayload,
        ReceiptBreakdownPayload,
        ReceiptLineItemPayload,
        _dto_to_blueprint,
    )

    dto = GeminiBlueprintDTO(
        hook_style="costly_mistake",
        sub_niche="consumer_economics",
        accent_color="#F59E0B",
        title="Why a $100 Concert Ticket Costs $138 at Checkout",
        description="Checkout service fees drive concert ticket totals higher. #shorts #tickets #fees",
        tags=["tickets", "fees", "consumer", "economics", "shorts"],
        pinned_comment="Would you rather see the full fee upfront or at checkout?",
        scenes=[
            GeminiSceneDTO(
                scene_type="hook_split",
                narration="A one hundred dollar ticket turns into one hundred thirty eight dollars right at checkout.",
                sfx="whoosh",
                hook_split=HookSplitPayload(
                    kicker="CHECKOUT SHOCK",
                    headline="Why Tickets Jump 38% at Checkout",
                    left_label="Face Value",
                    left_value="$100",
                    right_label="Total Paid",
                    right_value="$138",
                ),
            ),
            GeminiSceneDTO(
                scene_type="receipt_breakdown",
                narration="Service, facility, and processing fees stack thirty eight dollars onto one seat.",
                sfx="stamp",
                receipt_breakdown=ReceiptBreakdownPayload(
                    receipt_title="TICKET CHECKOUT",
                    items=[
                        ReceiptLineItemPayload(label="Base Seat", amount="$100", highlight=False, tag=""),
                        ReceiptLineItemPayload(label="Service & Facility", amount="$38", highlight=True, tag="HIDDEN FEE"),
                    ],
                    total_label="Final Charge",
                    total_value="$138",
                    stamp_text="38% MARKUP",
                ),
            ),
            GeminiSceneDTO(
                scene_type="dollar_split",
                narration="That extra thirty eight dollars gets split between venues, promoters, and ticketing platforms.",
                sfx="cash",
                dollar_split=DollarSplitPayload(
                    split_title="WHO KEEPS THE $38 FEE",
                    total_bill="$38.00 FEE",
                    segments=[
                        DollarSplitSegmentPayload(label="Venue & Promoter", share_pct=65, display_amount="$24.70", highlight=True),
                        DollarSplitSegmentPayload(label="Ticketing App", share_pct=35, display_amount="$13.30", highlight=False),
                    ],
                    footnote="Venues share fee revenue while apps take blame",
                ),
            ),
            GeminiSceneDTO(
                scene_type="dot_grid",
                narration="Nearly every major arena contract builds these split fees into primary sales",
                sfx="pop",
                dot_grid=DotGridPayload(
                    grid_title="FEE-SPLIT CONTRACTS",
                    highlighted_count=85,
                    extra_count=0,
                    stat_headline="85%",
                    stat_label="Major tours using fee splits",
                    subtext="Drip pricing keeps headline ticket ads looking lower",
                ),
            ),
            GeminiSceneDTO(
                scene_type="loop_closer",
                narration="Lower base prices pull buyers into checkout first, which explains why",
                sfx="whoosh",
                loop_closer=LoopCloserPayload(
                    takeaway_label="DRIP PRICING",
                    payoff_headline="Checkout Fees Subsidize the Face Price",
                    loop_prompt="CHECK THE RECEIPT ->",
                ),
            ),
        ],
    )
    bp = _dto_to_blueprint(dto)
    assert [s.scene_type for s in bp.scenes] == [
        "hook_split",
        "receipt_breakdown",
        "dollar_split",
        "dot_grid",
        "loop_closer",
    ]
    assert bp.scenes[1].sfx == "stamp"
    assert bp.scenes[2].sfx == "cash"


def test_normalize_narration_and_phoneme_alignment() -> None:
    from types import SimpleNamespace
    from pipeline.tts_kokoro import _extract_word_captions, normalize_narration_for_tts

    display, counts, spoken = normalize_narration_for_tts("Starbucks holds $1.6B in un-regulated float.")
    assert display == ["Starbucks", "holds", "$1.6B", "in", "unregulated", "float."]
    assert spoken == "Starbucks holds one point six billion dollars in unregulated float."
    assert counts == [1, 1, 5, 1, 1, 1]

    # Build synthetic phoneme timings matching the 10 spoken words separated by spaces
    spoken_words = spoken.split()
    timings = []
    t_cur = 0.1
    for i, w in enumerate(spoken_words):
        timings.append(SimpleNamespace(phoneme=w, start=t_cur, end=t_cur + 0.2))
        t_cur += 0.22
        if i < len(spoken_words) - 1:
            timings.append(SimpleNamespace(phoneme=" ", start=t_cur - 0.02, end=t_cur))

    audio = np.ones(24000 * 3, dtype=np.float32) * 0.1
    captions = _extract_word_captions(
        "Starbucks holds $1.6B in un-regulated float.",
        audio,
        24000,
        timings,
        display_words=display,
        spoken_counts=counts,
    )
    assert [c.text.strip() for c in captions] == display
    assert all(c.confidence == 1.0 for c in captions)
    # $1.6B spans 5 spoken words (~5 * 0.22s = ~1080ms)
    assert captions[2].endMs - captions[2].startMs >= 950


def test_policy_check_rejects_stale_opener_and_adjacent_duplicate_scenes() -> None:
    from pipeline.main import _demo_blueprint

    bp_stale = _demo_blueprint()
    bp_stale.scenes[0].narration = "Did you know credit cards cost stores money at checkout?"
    issues_stale = _deterministic_policy_check(bp_stale)
    assert any("stale filler opener" in r for r in issues_stale)

    bp_dup = _demo_blueprint()
    bp_dup.scenes[2] = bp_dup.scenes[1].model_copy()
    issues_dup = _deterministic_policy_check(bp_dup)
    assert any("Adjacent scenes repeat" in r for r in issues_dup)


def test_pick_preferred_hook_style_rotates_weighted_styles() -> None:
    from pipeline.script_generator import pick_preferred_hook_style

    weights = {
        "hook_style": {
            "contrarian_myth": 1.3,
            "shock_metric": 1.3,
            "hidden_mechanism": 1.2,
            "costly_mistake": 1.2,
        }
    }
    picked = {pick_preferred_hook_style(weights, f"2026-12-{d:02d}") for d in range(1, 25)}
    assert len(picked) >= 3


def test_post_comments_posts_only_when_public(tmp_path, monkeypatch) -> None:
    from types import SimpleNamespace
    from pipeline import main as pm

    posted_calls: list[tuple[str, str]] = []
    marked_calls: list[tuple[str, bool]] = []

    class CommentDB:
        def __init__(self, url: str) -> None:
            pass

        def ensure_schema(self, path) -> None:
            pass

        def get_videos_pending_comment(self, days: int = 7):
            return [
                {"id": "uuid-pub", "youtube_video_id": "yt-pub", "pinned_comment": "Worth it?", "publish_status": "scheduled"},
                {"id": "uuid-priv", "youtube_video_id": "yt-priv", "pinned_comment": "Wait?", "publish_status": "scheduled"},
            ]

        def get_daily_quota_usage(self, usage_date):
            return {"units_used": 0, "uploads_count": 0}

        def record_quota_usage(self, usage_date, units: int, *, is_upload: bool = False):
            return units

        def mark_comment_posted(self, video_uuid: str, *, mark_published: bool = False):
            marked_calls.append((video_uuid, mark_published))

    fake_settings = SimpleNamespace(
        root_dir=tmp_path,
        database_url="postgresql://mock/mock",
        youtube_client_id="cid",
        youtube_client_secret="csec",
        youtube_refresh_token="rtok",
        youtube_daily_quota_limit=4800,
    )
    (tmp_path / "sql").mkdir(parents=True)
    (tmp_path / "sql" / "001_init.sql").write_text("", encoding="utf-8")

    monkeypatch.setattr(pm, "load_settings", lambda: fake_settings)
    monkeypatch.setattr(pm, "NeonDB", CommentDB)
    monkeypatch.setattr(pm, "build_credentials", lambda *a: object())
    monkeypatch.setattr(pm, "get_video_privacy_status", lambda *, creds, video_id: "public" if video_id == "yt-pub" else "private")
    monkeypatch.setattr(
        pm,
        "post_top_comment",
        lambda *, creds, video_id, comment_text: posted_calls.append((video_id, comment_text)) or True,
    )

    rc = pm.run_post_comments()
    assert rc == 0
    assert posted_calls == [("yt-pub", "Worth it?")]
    assert marked_calls == [("uuid-pub", True)]


def test_populate_scene_broll_uses_openverse_fallback(tmp_path, monkeypatch) -> None:
    from io import BytesIO
    from PIL import Image
    from pipeline import media_fetcher as mf
    from pipeline.models import RemotionProps, RenderedSceneProps

    buf = BytesIO()
    Image.new("RGB", (800, 600), (20, 90, 140)).save(buf, format="JPEG")
    sample_jpg = buf.getvalue()

    class DummyResp:
        def __init__(self, status_code: int, json_data=None, content: bytes = b""):
            self.status_code = status_code
            self._json = json_data
            self.content = content

        def json(self):
            return self._json

    class DummyClient:
        def __init__(self, **kw):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def get(self, url, **kw):
            if "openverse.org" in url:
                return DummyResp(
                    200,
                    json_data={
                        "results": [
                            {"url": "https://example.com/photo1.jpg", "width": 800, "height": 600}
                        ]
                    },
                )
            return DummyResp(200, content=sample_jpg)

    monkeypatch.setattr(mf.httpx, "Client", DummyClient)
    props = RemotionProps(
        runId="test-broll",
        fps=30,
        totalDurationInFrames=120,
        accentColor="#22C55E",
        seriesBadge="AMERICAN MARKUP",
        musicFile="sfx/ambient_bed.wav",
        scenes=[
            RenderedSceneProps(
                scene_type="hook_split",
                durationInFrames=120,
                startFrame=0,
                audioFile="render_audio/scene_0.wav",
                sfx="whoosh",
                captions=[],
                data={"broll_query": "grocery store checkout"},
            )
        ],
    )
    out = mf.populate_scene_broll(props=props, broll_dir=tmp_path / "broll", pexels_api_key="")
    assert out.scenes[0].mediaType == "image"
    assert out.scenes[0].mediaFile == "broll/scene_0.jpg"
    assert (tmp_path / "broll" / "scene_0.jpg").exists()
    with Image.open(tmp_path / "broll" / "scene_0.jpg") as im:
        assert im.size == (1080, 1920)


def test_edge_tts_fallback_to_kokoro_on_error(tmp_path, monkeypatch) -> None:
    from types import SimpleNamespace
    from pipeline import tts_kokoro as tk
    from pipeline.main import _demo_blueprint

    bp = _demo_blueprint()
    bp.scenes = bp.scenes[:5]
    (tmp_path / "m.onnx").write_bytes(b"m")
    (tmp_path / "v.bin").write_bytes(b"v")

    class DummyKokoro:
        def __init__(self, mp, vp):
            pass

        def create_timed(self, text, *, voice, speed, lang):
            sr = 24000
            audio = np.ones(int(sr * 1.4), dtype=np.float32) * 0.2
            return audio, sr, []

    monkeypatch.setattr(tk, "_try_edge_tts_scene", lambda **kw: None)
    monkeypatch.setattr(tk, "Kokoro", DummyKokoro)
    monkeypatch.setattr(tk, "_normalize_wav_ffmpeg", lambda src, dst: dst.write_bytes(src.read_bytes()))

    props = tk.synthesize_short_audio(
        run_id="fallback-test",
        blueprint=bp,
        model_path=tmp_path / "m.onnx",
        voices_path=tmp_path / "v.bin",
        voice_id="am_michael",
        speed=1.14,
        fps=30,
        audio_out_dir=tmp_path / "audio",
    )
    assert len(props.scenes) == 5
    assert all(s.audioFile.startswith("render_audio/scene_") for s in props.scenes)


def test_youtube_upload_and_update_status_disable_synthetic_media_and_public_stats(tmp_path, monkeypatch) -> None:
    from pipeline import youtube_client as yc
    from pipeline.main import _demo_blueprint

    captured_insert: dict = {}
    captured_update: dict = {}
    mp4 = tmp_path / "short.mp4"
    mp4.write_bytes(b"mp4-bytes")

    class FakeInsertReq:
        def next_chunk(self):
            return None, {"id": "vid123"}

    class FakeVideosResource:
        def insert(self, *, part, body, media_body):
            captured_insert["part"] = part
            captured_insert["body"] = body
            return FakeInsertReq()

        def list(self, *, part, id):
            class _Exec:
                def execute(self_inner):
                    return {
                        "items": [
                            {
                                "id": id,
                                "status": {
                                    "privacyStatus": "public",
                                    "embeddable": True,
                                    "license": "youtube",
                                    "selfDeclaredMadeForKids": False,
                                    "publicStatsViewable": True,
                                },
                            }
                        ]
                    }

            return _Exec()

        def update(self, *, part, body):
            captured_update["part"] = part
            captured_update["body"] = body

            class _Exec:
                def execute(self_inner):
                    return {"status": body["status"]}

            return _Exec()

    class FakeYT:
        def videos(self):
            return FakeVideosResource()

    monkeypatch.setattr(yc, "build", lambda *a, **kw: FakeYT())
    monkeypatch.setattr(yc, "MediaFileUpload", lambda *a, **kw: object())

    vid, _ = yc.upload_short(
        creds=object(),  # type: ignore[arg-type]
        mp4_path=mp4,
        blueprint=_demo_blueprint(),
        privacy_status="public",
        public_stats_viewable=False,
    )
    assert vid == "vid123"
    assert captured_insert["body"]["status"]["containsSyntheticMedia"] is False
    assert captured_insert["body"]["status"]["publicStatsViewable"] is False
    assert captured_insert["body"]["snippet"]["categoryId"] == "27"
    assert yc.resolve_youtube_category_id("big_tech_money") == "28"
    assert yc.resolve_youtube_category_id("ai_business_models") == "28"
    assert yc.resolve_youtube_category_id("consumer_economics") == "27"

    res = yc.update_video_status(
        creds=object(),  # type: ignore[arg-type]
        video_id="vid123",
        contains_synthetic_media=False,
        public_stats_viewable=False,
    )
    assert captured_update["body"]["status"]["privacyStatus"] == "public"
    assert captured_update["body"]["status"]["embeddable"] is True
    assert captured_update["body"]["status"]["containsSyntheticMedia"] is False
    assert captured_update["body"]["status"]["publicStatsViewable"] is False
    assert res["publicStatsViewable"] is False


def test_publish_news_dispatch_builds_safe_json_rss_and_sitemap(tmp_path) -> None:
    import json
    from pipeline.main import _demo_blueprint
    from pipeline.site_publisher import publish_news_dispatch

    site_dir = tmp_path / "site"
    bp = _demo_blueprint()
    bp.title = 'Costco vs <script>alert(1)</script> Pricing Breakdown'
    topic = TopicCandidate(
        slug="test-xss-escape",
        title="Test XSS Escape Story",
        source_name="Federal Reserve & SEC",
        source_url="javascript:alert(1)",
        summary="Grounded summary for newsroom test.",
    )

    news_path = publish_news_dispatch(
        site_dir=site_dir,
        topic=topic,
        blueprint=bp,
        youtube_video_id="MYwAxvS-BjY",
        published_at="2026-12-02",
    )
    data = json.loads(news_path.read_text(encoding="utf-8"))
    assert len(data["items"]) == 1
    assert data["items"][0]["issue_no"] == "EX-01"
    assert data["items"][0]["source_url"] == "https://americanmarkup.site/"

    rss_text = (site_dir / "rss.xml").read_text(encoding="utf-8")
    assert "<script>" not in rss_text
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in rss_text
    assert "MYwAxvS-BjY" in rss_text

    sitemap_text = (site_dir / "sitemap.xml").read_text(encoding="utf-8")
    assert "https://americanmarkup.site/news/" in sitemap_text
    assert "https://americanmarkup.site/rss.xml" in sitemap_text


def test_group_sentence_indices_and_flowing_tts_split(tmp_path, monkeypatch) -> None:
    from pipeline import tts_kokoro as tk
    from pipeline.main import _demo_blueprint

    groups = tk._group_sentence_indices(
        [
            "Paying cash still costs extra.",
            "Every time you tap a card,",
            "merchants lose three percent.",
            "So prices rise for everyone",
        ]
    )
    assert groups == [[0], [1, 2], [3]]

    bp = _demo_blueprint()
    bp.scenes = bp.scenes[:3]  # Scene 0 ends with '.', Scenes 1 & 2 share one flowing sentence
    tts_calls: list[str] = []

    def fake_edge(*, spoken_text, voice_id, speed, raw_dir, idx):
        tts_calls.append(spoken_text)
        sr = 24000
        tok_count = len(spoken_text.split())
        total_s = tok_count * 0.25 + 0.1
        audio = np.ones(int(sr * total_s), dtype=np.float32) * 0.2
        spans = [(0.05 + k * 0.25, 0.25 + k * 0.25) for k in range(tok_count)]
        return audio, sr, spans

    monkeypatch.setattr(tk, "_try_edge_tts_scene", fake_edge)
    monkeypatch.setattr(tk, "_normalize_wav_ffmpeg", lambda src, dst: dst.write_bytes(src.read_bytes()))

    props = tk.synthesize_short_audio(
        run_id="flowing-tts-test",
        blueprint=bp,
        model_path=tmp_path / "m.onnx",
        voices_path=tmp_path / "v.bin",
        voice_id="am_michael",
        speed=1.14,
        fps=30,
        audio_out_dir=tmp_path / "audio",
    )
    # Scene 1 and Scene 2 should be synthesized in a single combined pass
    assert len(tts_calls) == 2
    assert len(props.scenes) == 3
    assert [c.text.strip() for c in props.scenes[1].captions] == [
        "Until", "the", "register", "prints", "one", "hundred", "dollars", "flat,",
        "zero", "cash", "discount", "anywhere,",
    ]
    assert props.scenes[2].captions[0].text.strip() == "because"
    assert props.scenes[2].captions[0].startMs < 500


def test_policy_check_rejects_slow_scene0_hook() -> None:
    from pipeline.main import _demo_blueprint

    bp = _demo_blueprint()
    bp.scenes[0].narration = (
        "When you walk up to the grocery checkout counter with cash today "
        "you are still quietly paying extra card rewards fees."
    )
    issues = _deterministic_policy_check(bp)
    assert any("exceeds 11 words" in r for r in issues)


def test_renderer_retries_at_concurrency_one_on_crash(tmp_path, monkeypatch) -> None:
    from types import SimpleNamespace
    from pipeline import renderer as pr

    props_path = tmp_path / "props.json"
    props_path.write_text("{}", encoding="utf-8")
    out_mp4 = tmp_path / "out.mp4"
    calls: list[list[str]] = []

    def fake_run(cmd, *, cwd, check):
        calls.append(cmd)
        if "--concurrency=2" in cmd:
            return SimpleNamespace(returncode=3221226505)
        out_mp4.write_bytes(b"ok-mp4")
        return SimpleNamespace(returncode=0)

    monkeypatch.setattr(pr.shutil, "which", lambda _name: "npx")
    monkeypatch.setattr(pr.subprocess, "run", fake_run)

    res = pr.render_short_mp4(
        remotion_dir=tmp_path,
        props_path=props_path,
        output_mp4=out_mp4,
        concurrency=2,
    )
    assert res == out_mp4
    assert len(calls) == 2
    assert "--concurrency=2" in calls[0]
    assert "--concurrency=1" in calls[1]
    assert "--gl=swangle" in calls[0]
    assert "--gl=swangle" in calls[1]
    assert "--timeout=120000" in calls[0]
    assert "--timeout=120000" in calls[1]


def test_broll_metadata_filter_rejects_foreign_signage_and_clutter() -> None:
    from pipeline.media_fetcher import _is_clean_broll_metadata

    assert _is_clean_broll_metadata("https://www.pexels.com/video/shopping-cart-supermarket-aisle-thailand-123/") is False
    assert _is_clean_broll_metadata("Big C store sign Bangkok") is False
    assert _is_clean_broll_metadata("close up hand tapping credit card terminal") is True
    assert _is_clean_broll_metadata("us dollar bills on wooden desk") is True


def test_compute_next_publish_at_utc_skips_occupied_dates_and_parses_live_slots(monkeypatch) -> None:
    from datetime import date, datetime, timezone
    from types import SimpleNamespace
    from googleapiclient.errors import HttpError
    from pipeline import youtube_client as yc

    morning = datetime(2026, 12, 5, 6, 30, tzinfo=timezone.utc)
    occupied = {date(2026, 12, 5), date(2026, 12, 6)}
    assert (
        yc.compute_next_publish_at_utc("17:30", now=morning, occupied_dates=occupied)
        == "2026-12-07T17:30:00Z"
    )

    class FakeVideosResource:
        def list(self, *, part, id):
            assert part == "status"
            assert id == "v1,v2,v3"

            class _Exec:
                def execute(self_inner):
                    return {
                        "items": [
                            {"id": "v1", "status": {"privacyStatus": "private", "publishAt": "2026-12-05T17:30:00Z"}},
                            {"id": "v2", "status": {"privacyStatus": "public", "publishAt": "2026-12-04T17:30:00Z"}},
                            {"id": "v3", "status": {"privacyStatus": "private"}},
                        ]
                    }

            return _Exec()

    class FakeCommentThreadsResource:
        def __init__(self) -> None:
            self.attempts = 0

        def insert(self, *, part, body):
            outer = self

            class _Exec:
                def execute(self_inner):
                    outer.attempts += 1
                    if outer.attempts == 1:
                        raise HttpError(SimpleNamespace(status=503, reason="Service Unavailable"), b"transient")
                    return {"id": "c1"}

            return _Exec()

    fake_comments = FakeCommentThreadsResource()

    class FakeYT:
        def videos(self):
            return FakeVideosResource()

        def commentThreads(self):
            return fake_comments

    monkeypatch.setattr(yc, "build", lambda *a, **kw: FakeYT())
    monkeypatch.setattr(yc.time, "sleep", lambda _s: None)

    slots = yc.get_scheduled_publish_dates(creds=object(), video_ids=["v1", "v2", "v3"])  # type: ignore[arg-type]
    assert slots == {date(2026, 12, 5)}

    posted = yc.post_top_comment(creds=object(), video_id="v1", comment_text="Drop your take below!")  # type: ignore[arg-type]
    assert posted is True
    assert fake_comments.attempts == 2


def test_multi_key_rotation_nvidia_nim_and_hook_shootout(monkeypatch) -> None:
    from types import SimpleNamespace
    from google.genai.errors import APIError
    from pipeline import config as pc
    from pipeline import script_generator as sg

    monkeypatch.setenv("GEMINI_API_KEYS", "gk-a, gk-b")
    monkeypatch.setenv("GEMINI_API_KEY", "gk-b")
    monkeypatch.setenv("NVIDIA_API_KEYS", "nk-bad, nk-good")
    monkeypatch.setenv("JAMENDO_CLIENT_ID", "jam-test")
    s = pc.load_settings()
    assert s.gemini_api_keys == ["gk-a", "gk-b"]
    assert s.nvidia_api_keys == ["nk-bad", "nk-good"]
    assert s.jamendo_client_id == "jam-test"

    calls: list[str] = []

    class DummyModels429:
        def __init__(self, tag: str, fail_429: bool) -> None:
            self.tag = tag
            self.fail_429 = fail_429

        def generate_content(self, *, model, contents, config):
            calls.append(f"{self.tag}:{model}")
            if self.fail_429:
                raise APIError(429, {"error": {"message": "quota"}}, None)
            return SimpleNamespace(parsed=sg.TopicSelection(selected_index=0, reason="Rotated key succeeded"))

    cli1 = SimpleNamespace(models=DummyModels429("k1", True))
    cli2 = SimpleNamespace(models=DummyModels429("k2", False))
    res = sg._generate_structured(cli1, "gemini-3.6-flash", "pick", sg.TopicSelection, 0.0, backup_clients=[cli2])
    assert res.reason == "Rotated key succeeded"
    assert calls == ["k1:gemini-3.6-flash", "k2:gemini-3.6-flash"]

    parsed_json = sg._extract_json_object('<think>reasoning</think>\n```json\n{"winner_index": 2, "retention_prediction": 9, "reason": "Sharp"}\n```')
    assert parsed_json["winner_index"] == 2

    class FakeResp:
        def __init__(self, status_code: int, payload: dict) -> None:
            self.status_code = status_code
            self._payload = payload

        def json(self) -> dict:
            return self._payload

    seen_auths: list[str] = []

    class FakeHttpClient:
        def __init__(self, *a, **kw) -> None:
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def post(self, url, *, headers, json):
            seen_auths.append(headers["Authorization"])
            if headers["Authorization"] == "Bearer nk-bad":
                return FakeResp(403, {"detail": "Forbidden"})
            return FakeResp(
                200,
                {"choices": [{"message": {"content": '{"winner_index": 1, "retention_prediction": 9, "reason": "Best hook"}'}}]},
            )

    monkeypatch.setattr(sg.httpx, "Client", FakeHttpClient)
    verdict = sg._nvidia_generate_structured(
        nvidia_keys=["nk-bad", "nk-good"],
        primary_model="minimaxai/minimax-m3.1-flash",
        system_prompt="JSON",
        user_prompt="Judge",
        schema=sg.HookJudgeVerdict,
    )
    assert verdict is not None
    assert verdict.winner_index == 1
    assert seen_auths == ["Bearer nk-bad", "Bearer nk-good"]


def test_commercial_safe_jamendo_license_filter_and_broll_multicut(tmp_path, monkeypatch) -> None:
    from pipeline import media_fetcher as mf
    from pipeline import music_fetcher as mu
    from pipeline.models import RemotionProps, RenderedSceneProps

    assert mu.is_commercial_safe_cc_url("http://creativecommons.org/licenses/by/3.0/") is True
    assert mu.is_commercial_safe_cc_url("https://creativecommons.org/publicdomain/zero/1.0/") is True
    assert mu.is_commercial_safe_cc_url("http://creativecommons.org/licenses/by-nc/3.0/") is False
    assert mu.is_commercial_safe_cc_url("http://creativecommons.org/licenses/by-nd/2.0/fr/") is False
    assert mu.is_commercial_safe_cc_url("http://creativecommons.org/licenses/by-sa/3.0/") is False

    chosen = mu._pick_safe_track(
        [
            {"id": "1", "license_ccurl": "http://creativecommons.org/licenses/by-nc/3.0/", "audiodownload_allowed": True, "audio": "https://a"},
            {"id": "2", "license_ccurl": "http://creativecommons.org/licenses/by/3.0/", "audiodownload_allowed": False, "audio": "https://b"},
            {"id": "3", "license_ccurl": "http://creativecommons.org/licenses/by/3.0/", "audiodownload_allowed": True, "audio": "https://c"},
        ],
        "run-1",
    )
    assert chosen is not None and chosen["id"] == "3"

    # Verify middle scene >= 2.7s receives distinct primary and alternate B-roll clips
    props = RemotionProps(
        runId="multicut",
        fps=30,
        totalDurationInFrames=225,
        accentColor="#38BDF8",
        seriesBadge="AMERICAN MARKUP",
        musicFile="sfx/ambient_bed.wav",
        scenes=[
            RenderedSceneProps(scene_type="hook_split", durationInFrames=60, startFrame=0, audioFile="a0.wav", sfx="whoosh", captions=[], data={"broll_query": "credit card"}),
            RenderedSceneProps(scene_type="bar_chart", durationInFrames=105, startFrame=60, audioFile="a1.wav", sfx="tick", captions=[], data={"broll_query": "dollar bills"}),
            RenderedSceneProps(scene_type="loop_closer", durationInFrames=60, startFrame=165, audioFile="a2.wav", sfx="whoosh", captions=[], data={"broll_query": "receipt"}),
        ],
    )

    clip_counter = {"n": 0}

    def fake_fetch_pexels_video(client, key, query, duration_s, out_mp4, used_ids):
        clip_counter["n"] += 1
        cid = f"pxv:{clip_counter['n']}"
        if cid in used_ids:
            return False
        used_ids.add(cid)
        out_mp4.write_bytes(b"mp4")
        return True

    monkeypatch.setattr(mf, "_fetch_pexels_video", fake_fetch_pexels_video)
    out = mf.populate_scene_broll(props=props, broll_dir=tmp_path / "broll", pexels_api_key="px-test")
    assert out.scenes[0].mediaFile == "broll/scene_0.mp4"
    assert out.scenes[0].mediaFileAlt == "broll/scene_0_b.mp4"
    assert out.scenes[1].mediaFile == "broll/scene_1.mp4"
    assert out.scenes[1].mediaFileAlt == "broll/scene_1_b.mp4"
    assert out.scenes[1].mediaTypeAlt == "video"
    assert out.scenes[2].mediaFile == "broll/scene_2.mp4"
    assert out.scenes[2].mediaFileAlt == ""


def test_synthesize_dynamic_topics_filters_recent_and_generates_novel(monkeypatch) -> None:
    from pipeline import script_generator as sg

    recent = [{"slug": "existing-topic", "title": "Why Stripe Blocks Fraud", "keywords": ["stripe", "fraud"]}]

    def fake_structured(client, model, contents, schema, temperature, *, backup_clients=None):
        return sg.DynamicTopicBatchPayload(
            topics=[
                sg.DynamicTopicPayload(
                    slug="dup-stripe",
                    title="Why Stripe Blocks Card Fraud Fast",
                    source_name="Stripe",
                    source_url="https://stripe.com/",
                    summary="Stripe fraud duplicate test summary that should be filtered.",
                    keywords=["stripe", "fraud"],
                ),
                sg.DynamicTopicPayload(
                    slug="dyn-auto-dealer-fi-margin",
                    title="Why Car Dealers Make More From Loans Than Cars",
                    source_name="Consumer Financial Protection Bureau",
                    source_url="https://www.consumerfinance.gov/",
                    summary="US auto dealers earn larger gross margins from financing markups and service add-ons than new vehicle sticker spreads.",
                    keywords=["dealership", "auto", "loan", "markup"],
                ),
            ]
        )

    monkeypatch.setattr(sg, "_generate_structured", fake_structured)
    res = sg.synthesize_dynamic_topics(
        api_key="gk-test",
        model="gemini-3.6-flash",
        recent_rows=recent,
        count=4,
    )
    assert len(res) == 1
    assert res[0].slug == "dyn-auto-dealer-fi-margin"


def test_longform_blueprint_chapters_thumbnail_landscape_and_site(tmp_path, monkeypatch) -> None:
    import json
    from PIL import Image
    from pipeline import longform as lf
    from pipeline import media_fetcher as mf
    from pipeline.models import LongFormBlueprint, RemotionProps, RenderedSceneProps
    from pipeline.site_publisher import publish_news_dispatch
    from pipeline.thumbnail import generate_thumbnail

    pad_words = "and retail buyers quietly absorb extra financing charges over multi year contracts"
    pad_mid = "because American retail buyers quietly absorb extra financing charges over multi year contracts across states"
    bp = LongFormBlueprint(
        hook_style="shock_metric",
        sub_niche="consumer_economics",
        accent_color="#38BDF8",
        title="Why Car Dealerships Actually Make Money On Financing Not Cars",
        description="A source-backed 4-minute breakdown of US dealership F&I margins and checkout financing markups. Source: CFPB.",
        tags=["auto", "dealership", "financing", "consumer economics", "markup", "fintech"],
        pinned_comment="Have you ever seen a dealer push in-house financing over cash?",
        chapters=[
            {
                "chapter_title": "1. The Sticker Illusion",
                "scenes": [
                    {
                        "scene_type": "hook_split",
                        "kicker": "DEALER MARGIN TRAP",
                        "headline": "Cars Aren't The Profit Engine",
                        "left_label": "New Car",
                        "left_value": "~3% Margin",
                        "right_label": "Loan & Add-Ons",
                        "right_value": "~45% Share",
                        "narration": f"Think car dealers earn profit from sticker markups {pad_words}.",
                        "sfx": "whoosh",
                    },
                    {
                        "scene_type": "stat_counter",
                        "eyebrow": "F&I CONTRIBUTION",
                        "number_prefix": "",
                        "target_number": 45,
                        "number_suffix": "%",
                        "decimals": 0,
                        "caption": "Share of dealer gross profit from finance & insurance",
                        "narration": f"Nearly half of gross profit happens inside the finance office after you agree on price {pad_mid}.",
                        "sfx": "pop",
                    },
                    {
                        "scene_type": "callout_card",
                        "badge": "REALITY CHECK",
                        "headline": "Front-End Discounts Hide Back-End Spreads",
                        "highlight_phrase": "Back-End Financing Spreads",
                        "subtext": "Rate markups convert vehicle discounts into loan revenue",
                        "narration": f"Lower sticker offers pull buyers onto the lot where rate markups recover profit {pad_mid}.",
                        "sfx": "pop",
                    },
                ],
            },
            {
                "chapter_title": "2. Dealer Reserve Math",
                "scenes": [
                    {
                        "scene_type": "bar_chart",
                        "chart_title": "BUY RATE VS CONTRACT APR",
                        "bars": [
                            {"label": "Lender Buy Rate", "value": 6.0, "display_value": "6.0%", "highlight": False},
                            {"label": "Dealer Quoted APR", "value": 8.0, "display_value": "8.0%", "highlight": True},
                        ],
                        "footnote": "2% spread split over loan term",
                        "narration": f"Dealers receive a wholesale buy rate and mark up the contract APR cleanly {pad_mid}.",
                        "sfx": "tick",
                    },
                    {
                        "scene_type": "flow_diagram",
                        "diagram_title": "FINANCE DESK FLOW",
                        "steps": [
                            {"title": "1. Wholesale Rate", "detail": "Bank quotes baseline buy APR"},
                            {"title": "2. Dealer Reserve", "detail": "Desk adds up to 2% spread"},
                            {"title": "3. Monthly Split", "detail": "Lender pays upfront commission"},
                        ],
                        "narration": f"Every basis point added inside the finance office boosts dealer reserve commission {pad_mid}.",
                        "sfx": "whoosh",
                    },
                    {
                        "scene_type": "dot_grid",
                        "grid_title": "PRE-APPROVED BUYERS",
                        "highlighted_count": 20,
                        "extra_count": 0,
                        "stat_headline": "80% Unshopped",
                        "stat_label": "Buyers accepting showroom quotes",
                        "subtext": "Most shoppers focus on monthly payments instead of total APR",
                        "narration": f"Roughly four in five shoppers never bring an outside credit union pre-approval letter {pad_mid}.",
                        "sfx": "pop",
                    },
                ],
            },
            {
                "chapter_title": "3. Warranty & Add-On Profit",
                "scenes": [
                    {
                        "scene_type": "receipt_breakdown",
                        "receipt_title": "FINANCE MENU ADD-ONS",
                        "items": [
                            {"label": "Extended Warranty", "amount": "$2,400", "highlight": True, "tag": "HIGH MARGIN"},
                            {"label": "GAP & Paint Seal", "amount": "$1,100", "highlight": True, "tag": "MARKUP"},
                        ],
                        "total_label": "Finance Add-Ons",
                        "total_value": "$3,500",
                        "stamp_text": "ROLLED IN LOAN",
                        "narration": f"Protection plans and add-ons roll seamlessly into 72-month payment plans {pad_mid}.",
                        "sfx": "stamp",
                    },
                    {
                        "scene_type": "comparison_table",
                        "table_title": "SHOWROOM VS OUTSIDE FINANCING",
                        "left_header": "Showroom Loan",
                        "right_header": "Credit Union",
                        "rows": [
                            {"feature": "Rate Markup", "left_value": "Up to 2.5%", "right_value": "0%", "winner": "right"},
                            {"feature": "Add-On Pressure", "left_value": "High", "right_value": "None", "winner": "right"},
                        ],
                        "narration": f"Comparing credit union pre-approval against showroom offers reveals every extra basis point {pad_mid}.",
                        "sfx": "tick",
                    },
                    {
                        "scene_type": "timeline_stack",
                        "timeline_title": "HOW SHOWROOM PROFITS SHIFTED",
                        "events": [
                            {"year": "1990s", "event": "Sticker Spread", "detail": "Online price tools compressed car margins"},
                            {"year": "2010s", "event": "Menu Selling", "detail": "Finance products became primary profit"},
                            {"year": "2020s", "event": "72-Mo Loans", "detail": "Longer terms mask higher monthly add-ons"},
                        ],
                        "narration": f"Online price transparency squeezed new car spreads so dealers leaned harder on financing {pad_mid}.",
                        "sfx": "tick",
                    },
                ],
            },
            {
                "chapter_title": "4. The System Takeaway",
                "scenes": [
                    {
                        "scene_type": "quote_highlight",
                        "quote": "Front-end car discounts win foot traffic; back-end finance menus fund the dealership.",
                        "attribution": "US Auto Retail Economics",
                        "context": "Industry F&I Gross Profit Pattern",
                        "narration": f"Knowing where dealership profits come from changes how buyers negotiate every loan term {pad_mid}.",
                        "sfx": "pop",
                    },
                    {
                        "scene_type": "stat_counter",
                        "eyebrow": "LOAN TERM SPREAD",
                        "number_prefix": "$",
                        "target_number": 2400,
                        "number_suffix": "",
                        "decimals": 0,
                        "caption": "Typical extra interest and warranty charges over 72 months",
                        "narration": f"Extending repayment to six full years hides thousands in cumulative add-on markup {pad_mid}.",
                        "sfx": "cash",
                    },
                    {
                        "scene_type": "loop_closer",
                        "takeaway_label": "SYSTEM TAKEAWAY",
                        "payoff_headline": "Compare Total Loan Cost Before Closing",
                        "loop_prompt": "FOLLOW THE MATH ->",
                        "narration": f"When margins shift from the lot into the contract {pad_words}",
                        "sfx": "whoosh",
                    },
                ],
            },
        ],
    )
    assert len(bp.scenes) == 12
    assert len(bp.chapter_titles) == 12

    rendered_scenes = [
        RenderedSceneProps(
            scene_type=sc.scene_type,
            durationInFrames=450,
            startFrame=i * 450,
            audioFile=f"a{i}.wav",
            chapterTitle=bp.chapter_titles[i],
            sfx=sc.sfx,
            captions=[],
            data={},
        )
        for i, sc in enumerate(bp.scenes)
    ]
    chapters_text = lf.build_youtube_chapters_block(rendered_scenes, fps=30)
    assert "00:00 1. The Sticker Illusion" in chapters_text
    assert "00:45 2. Dealer Reserve Math" in chapters_text

    thumb_path = tmp_path / "dd_thumb.jpg"
    generate_thumbnail(title=bp.title, accent_color=bp.accent_color, output_path=thumb_path, landscape=True)
    with Image.open(thumb_path) as im:
        assert im.size == (1280, 720)

    seen_dims: list[tuple[int, int]] = []

    def fake_land_vid(client, key, query, duration_s, out_mp4, used_ids, *, target_w=1080, target_h=1920):
        seen_dims.append((target_w, target_h))
        used_ids.add(f"pxv:{len(seen_dims)}")
        out_mp4.write_bytes(b"mp4")
        return True

    monkeypatch.setattr(mf, "_fetch_pexels_video", fake_land_vid)
    dd_props = RemotionProps(
        runId="dd-test",
        fps=30,
        width=1920,
        height=1080,
        totalDurationInFrames=900,
        accentColor="#38BDF8",
        seriesBadge="AMERICAN MARKUP · DEEP DIVE",
        musicFile="sfx/ambient_bed.wav",
        scenes=rendered_scenes[:2],
    )
    mf.populate_scene_broll(props=dd_props, broll_dir=tmp_path / "broll", pexels_api_key="px")
    assert all(dims == (1920, 1080) for dims in seen_dims)

    site_dir = tmp_path / "site"
    topic = TopicCandidate(
        slug="dyn-auto-dealer-fi-margin",
        title="Why Car Dealers Make More From Loans Than Cars",
        source_name="CFPB",
        source_url="https://www.consumerfinance.gov/",
        summary="Dealership F&I unit economics breakdown.",
    )
    news_path = publish_news_dispatch(
        site_dir=site_dir,
        topic=topic,
        blueprint=bp,
        youtube_video_id="dQw4w9WgXcQ",
        video_format="deep-dive",
    )
    payload = json.loads(news_path.read_text(encoding="utf-8"))
    assert payload["items"][0]["format"] == "deep-dive"


def test_extract_thumbnail_story_and_fallback_renders(tmp_path) -> None:
    from PIL import Image
    from pipeline.models import RemotionProps, RenderedSceneProps
    from pipeline.thumbnail import extract_thumbnail_story, generate_thumbnail

    fake_props = RemotionProps(
        runId="thumb-test",
        fps=30,
        width=1920,
        height=1080,
        totalDurationInFrames=300,
        accentColor="#38BDF8",
        seriesBadge="AMERICAN MARKUP · DEEP DIVE",
        musicFile="sfx/ambient_bed.wav",
        scenes=[
            RenderedSceneProps(
                scene_type="hook_split",
                durationInFrames=300,
                startFrame=0,
                audioFile="a0.wav",
                chapterTitle="The Tollbooth Empire",
                sfx="whoosh",
                captions=[],
                data={
                    "kicker": "THE MONEY TOLLBOOTH",
                    "headline": "Trillions Processed Without Lending Risk",
                    "left_label": "Volume Processed",
                    "left_value": "$14 Trillion",
                    "right_label": "Credit Risk Taken",
                    "right_value": "$0.00",
                },
            )
        ],
    )
    story = extract_thumbnail_story(
        title="Visa Processes $14 Trillion But Never Lends a Dollar",
        kicker="THE MONEY TOLLBOOTH",
        props=fake_props,
    )
    assert story["heroStat"] == "$14T"
    assert "NEVER LENDS" in story["hookLine1"]
    assert story["leftValue"] == "$14 Trillion"
    assert story["rightValue"] == "$0.00"

    override = extract_thumbnail_story(
        title="How Airline Boarding Groups Are Actually Priced",
        hero_stat="42%",
        hook_words="PRIORITY SEAT TRAP",
    )
    assert override["heroStat"] == "42%"
    assert override["hookLine1"] in {"PRIORITY", "PRIORITY SEAT"}
    assert override["hookLine2"]

    non_numeric_out = tmp_path / "no_num.jpg"
    generate_thumbnail(
        title="Why Airline Boarding Groups Feel Broken",
        accent_color="#F59E0B",
        output_path=non_numeric_out,
        kicker="AIRLINE MATH",
        landscape=True,
    )
    with Image.open(non_numeric_out) as im:
        assert im.size == (1280, 720)
        assert im.format == "JPEG"


def test_enrich_topic_context_and_brief_formatting(monkeypatch) -> None:
    from pipeline import discovery as pd

    class FakeResp:
        def __init__(self, status_code: int, text: str, ctype: str = "text/html; charset=utf-8") -> None:
            self.status_code = status_code
            self.text = text
            self.headers = {"content-type": ctype}

    html_page = """
    <html>
      <head><script>var secret = 123;</script></head>
      <body>
        <nav><p>Subscribe now for our newsletter updates and offers.</p></nav>
        <p>Visa earned a 67 percent operating margin while processing $14 trillion across US cards last year.</p>
        <p>Issuing banks take the lending risk while the routing network collects roughly 0.14 percent per swipe.</p>
      </body>
    </html>
    """

    class FakeHttp:
        def __init__(self, *a, **kw) -> None:
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def get(self, url):
            if "blocked" in url:
                return FakeResp(403, "Forbidden")
            return FakeResp(200, html_page)

    monkeypatch.setattr(pd.httpx, "Client", FakeHttp)

    t_ok = TopicCandidate(
        slug="visa-margin-story",
        title="How Visa Protects 67% Margins",
        source_name="CNBC Business",
        source_url="https://www.cnbc.com/visa-story",
        summary="Visa earns fees per swipe without lending.",
    )
    enriched = pd.enrich_topic_context(t_ok)
    assert "67 percent operating margin" in enriched.research_context
    assert "secret = 123" not in enriched.research_context
    assert "Subscribe now" not in enriched.research_context
    brief = pd.format_topic_brief(enriched)
    assert "Verified Source Excerpt:" in brief

    t_blocked = t_ok.model_copy(update={"source_url": "https://www.cnbc.com/blocked"})
    assert pd.enrich_topic_context(t_blocked).research_context == ""


def test_deterministic_checks_catch_ai_slop_vague_quotes_bad_loops_and_broken_splits() -> None:
    from pipeline.main import _demo_blueprint
    from pipeline import longform as lf
    from pipeline.models import LongFormBlueprint

    bp_slop = _demo_blueprint()
    bp_slop.scenes[1].narration = "Examining a simple grocery receipt shows how fees work,"
    assert any("AI filler" in r for r in _deterministic_policy_check(bp_slop))

    bp_bad_loop = _demo_blueprint()
    bp_bad_loop.scenes[-1].narration = "Your cash quietly covers someone else's card points."
    assert any("terminal punctuation" in r for r in _deterministic_policy_check(bp_bad_loop))

    bp_bad_split = _demo_blueprint()
    bp_bad_split.scenes[2] = bp_bad_split.scenes[2].model_copy(
        update={
            "segments": [
                {"label": "A", "share_pct": 25.0, "display_amount": "$1", "highlight": True},
                {"label": "B", "share_pct": 25.0, "display_amount": "$1", "highlight": False},
            ]
        }
    )
    assert any("dollar_split segments sum to" in r for r in _deterministic_policy_check(bp_bad_split))

    pad_formal = "because American retail consumers consistently absorb higher checkout fees across national merchant categories every month"
    lf_bp = LongFormBlueprint(
        hook_style="shock_metric",
        sub_niche="consumer_economics",
        accent_color="#38BDF8",
        title="How Dealerships Make Money On Loans",
        description="A deep breakdown of US dealership financing spreads and insurance add-on pricing margins.",
        tags=["auto", "dealership", "financing", "markup", "fintech", "retail"],
        pinned_comment="Have you seen a dealer push in-house loans?",
        chapters=[
            {
                "chapter_title": "1. The Hook",
                "scenes": [
                    {
                        "scene_type": "hook_split",
                        "kicker": "DEALER MATH",
                        "headline": "Cars Aren't The Profit Engine",
                        "left_label": "Car",
                        "left_value": "3%",
                        "right_label": "Loan",
                        "right_value": "45%",
                        "narration": "Car dealers make tiny car markups while charging huge finance office fees across contracts.",
                        "sfx": "whoosh",
                    },
                    {
                        "scene_type": "quote_highlight",
                        "quote": "Back-end products fund most dealership overhead today.",
                        "attribution": "Leading financial analysts",
                        "context": "Industry note",
                        "narration": f"Examining a simple dealership loan sheet shows back office fees {pad_formal}.",
                        "sfx": "pop",
                    },
                    {
                        "scene_type": "callout_card",
                        "badge": "CHECK",
                        "headline": "Front Discounts Hide Spreads",
                        "highlight_phrase": "Back-End Spreads",
                        "subtext": "Rate markups convert car discounts into loan interest",
                        "narration": f"Discounted vehicle tags draw shoppers into finance interviews {pad_formal}.",
                        "sfx": "pop",
                    },
                ],
            },
            {
                "chapter_title": "2. Dealer Reserve",
                "scenes": [
                    {
                        "scene_type": "bar_chart",
                        "chart_title": "APR COMPARISON",
                        "bars": [
                            {"label": "Buy", "value": 6.0, "display_value": "6%", "highlight": False},
                            {"label": "Sell", "value": 8.0, "display_value": "8%", "highlight": True},
                        ],
                        "narration": f"Wholesale lender buy quotes rise by two percentage points inside showrooms {pad_formal}.",
                        "sfx": "tick",
                    },
                    {
                        "scene_type": "flow_diagram",
                        "diagram_title": "LOAN FLOW",
                        "steps": [
                            {"title": "1. Buy Rate", "detail": "Bank sets base APR"},
                            {"title": "2. Spread", "detail": "Dealer adds markup"},
                            {"title": "3. Payout", "detail": "Bank splits commission"},
                        ],
                        "narration": f"Every basis point added inside contracts produces immediate dealer payouts {pad_formal}.",
                        "sfx": "whoosh",
                    },
                    {
                        "scene_type": "dot_grid",
                        "grid_title": "BUYERS",
                        "highlighted_count": 80,
                        "extra_count": 0,
                        "stat_headline": "80%",
                        "stat_label": "Skip outside pre-approval",
                        "narration": f"Most buyers accept monthly loan offers without outside quotes {pad_formal}.",
                        "sfx": "pop",
                    },
                ],
            },
            {
                "chapter_title": "3. Add-On Margin",
                "scenes": [
                    {
                        "scene_type": "receipt_breakdown",
                        "receipt_title": "FINANCE MENU",
                        "items": [
                            {"label": "Warranty", "amount": "$2,400", "highlight": True, "tag": "HIGH"},
                            {"label": "GAP", "amount": "$1,100", "highlight": False, "tag": ""},
                        ],
                        "total_label": "Total",
                        "total_value": "$3,500",
                        "stamp_text": "ROLLED IN",
                        "narration": f"Warranty plans and add-ons roll directly into long loan balances {pad_formal}.",
                        "sfx": "stamp",
                    },
                    {
                        "scene_type": "comparison_table",
                        "table_title": "SHOWROOM VS BANK",
                        "left_header": "Dealer",
                        "right_header": "Credit Union",
                        "rows": [
                            {"feature": "Markup", "left_value": "2%", "right_value": "0%", "winner": "right"},
                            {"feature": "Add-Ons", "left_value": "High", "right_value": "None", "winner": "right"},
                        ],
                        "narration": f"Comparing credit union quotes prevents costly interest markups over time {pad_formal}.",
                        "sfx": "tick",
                    },
                    {
                        "scene_type": "stat_counter",
                        "eyebrow": "LOAN TERM",
                        "number_prefix": "",
                        "target_number": 72,
                        "number_suffix": " mo",
                        "decimals": 0,
                        "caption": "Longer auto loan terms spread extra dealer interest over six years",
                        "narration": f"Extending auto loans across seventy two months spreads extra charges quietly {pad_formal}.",
                        "sfx": "cash",
                    },
                ],
            },
            {
                "chapter_title": "4. Buyer Shield",
                "scenes": [
                    {
                        "scene_type": "timeline_stack",
                        "timeline_title": "LOAN SHIFT",
                        "events": [
                            {"year": "1990s", "event": "Sticker Profit", "detail": "Dealers earned margin upfront"},
                            {"year": "2010s", "event": "Menu Fees", "detail": "Finance products led profit"},
                            {"year": "2020s", "event": "Long Terms", "detail": "Extended loans hide markups"},
                        ],
                        "narration": f"Dealership revenue moved steadily from vehicle stickers into extended finance contracts {pad_formal}.",
                        "sfx": "tick",
                    },
                    {
                        "scene_type": "dollar_split",
                        "split_title": "PROFIT SPLIT",
                        "total_bill": "$100 PROFIT",
                        "segments": [
                            {"label": "Loan & Add-Ons", "share_pct": 55, "display_amount": "$55", "highlight": True},
                            {"label": "Car Sale", "share_pct": 45, "display_amount": "$45", "highlight": False},
                        ],
                        "narration": f"More than half of typical showroom gross profit comes from back office loans {pad_formal}.",
                        "sfx": "cash",
                    },
                    {
                        "scene_type": "loop_closer",
                        "takeaway_label": "TAKEAWAY",
                        "payoff_headline": "Compare Loan APR First",
                        "loop_prompt": "KNOW YOUR APR",
                        "narration": "Car dealers make tiny car markups while charging huge finance office fees across contracts.",
                        "sfx": "whoosh",
                    },
                ],
            },
        ],
    )
    from pipeline import script_generator as sg

    assert sg._soften_stiff_phrases("Here is why you are paying extra.") == "Here's why you're paying extra."
    lf_issues = lf._deterministic_longform_check(lf_bp)
    assert any("AI filler" in r for r in lf_issues)
    assert any("vague attribution" in r for r in lf_issues)
    assert any("repeats Scene 0" in r for r in lf_issues)


def test_longform_shootout_and_nvidia_dynamic_max_tokens(monkeypatch) -> None:
    from types import SimpleNamespace
    from pipeline import script_generator as sg

    seen_prompts: list[str] = []
    seen_max_tokens: list[int] = []

    class DummyModels:
        def generate_content(self, *, model, contents, config):
            seen_prompts.append(contents)
            return SimpleNamespace(
                parsed=sg.HookShootoutPayload(
                    candidates=[
                        sg.HookCandidatePayload(
                            hook_style="shock_metric",
                            title="How Visa Built a $14T Payment Monopoly",
                            thumbnail_stat="$14T",
                            thumbnail_hook="ZERO RISK",
                            kicker="TOLLBOOTH",
                            headline="$14T Moving With Zero Credit Risk",
                            left_label="Volume",
                            left_value="$14T",
                            right_label="Default Risk",
                            right_value="$0.00",
                            narration="Every time you swipe a card, your bank gambles while Visa collects cleanly.",
                        ),
                        sg.HookCandidatePayload(
                            hook_style="hidden_mechanism",
                            title="The Hidden Cut Behind Every Card Tap",
                            thumbnail_stat="0.14%",
                            thumbnail_hook="HIDDEN CUT",
                            kicker="SWIPE TAX",
                            headline="Who Splits Your Store Swipe Fee",
                            left_label="Store Pays",
                            left_value="2.5%",
                            right_label="Visa Risk",
                            right_value="0%",
                            narration="Retail stores quietly bake every swipe fee directly into grocery shelf tags.",
                        ),
                    ]
                )
            )

    class FakeResp:
        def __init__(self, payload: dict) -> None:
            self.status_code = 200
            self._payload = payload

        def json(self) -> dict:
            return self._payload

    class FakeHttp:
        def __init__(self, *a, **kw) -> None:
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def post(self, url, *, headers, json):
            seen_max_tokens.append(int(json["max_tokens"]))
            if "topic" in str(json.get("messages", [])):
                return FakeResp(
                    {"choices": [{"message": {"content": '{"topics": []}'}}]}
                )
            return FakeResp(
                {"choices": [{"message": {"content": '{"winner_index": 0, "retention_prediction": 9, "reason": "Best"}'}}]}
            )

    monkeypatch.setattr(sg.httpx, "Client", FakeHttp)
    topic = TopicCandidate(
        slug="visa-test",
        title="Visa Network Economics",
        source_name="Investor Relations",
        source_url="https://example.com/visa",
        summary="Visa processes $14T per year with zero lending risk.",
        research_context="Visa maintains a 67% operating margin across billions of swipes.",
    )
    winner = sg._generate_winning_hook(
        client=SimpleNamespace(models=DummyModels()),
        backup_clients=[],
        gemini_model="gemini-3.6-flash",
        nvidia_keys=["nk-1"],
        nvidia_model="minimaxai/minimax-m3.1-flash",
        topic=topic,
        mode="longform",
    )
    assert winner is not None
    assert winner.thumbnail_stat == "$14T"
    assert winner.thumbnail_hook == "ZERO RISK"
    assert "Verified Source Excerpt:" in seen_prompts[0]
    assert seen_max_tokens[0] >= 600


def test_ci_precheck_run_id_and_flags(tmp_path) -> None:
    from datetime import datetime, timezone
    from scripts.ci_precheck import check_should_run, compute_run_id, main

    dt = datetime(2026, 12, 6, 6, 17, tzinfo=timezone.utc)
    assert compute_run_id(longform=False, now=dt) == "2026-12-06"
    assert compute_run_id(longform=True, now=dt) == "deep-2026-12-06"
    assert compute_run_id(longform=False, custom_run_id="custom-99", now=dt) == "custom-99"

    should, reason = check_should_run("", "2026-12-06", dry_run=True)
    assert should is True and "dry_run" in reason
    should_f, reason_f = check_should_run("", "2026-12-06", force=True)
    assert should_f is True and "force" in reason_f
    should_no_db, _ = check_should_run("", "2026-12-06")
    assert should_no_db is True

    out_file = tmp_path / "github_output.txt"
    import os
    old_out = os.environ.get("GITHUB_OUTPUT")
    old_db = os.environ.get("DATABASE_URL")
    try:
        os.environ["GITHUB_OUTPUT"] = str(out_file)
        os.environ["DATABASE_URL"] = ""
        rc = main(["--longform", "--run-id=deep-test-01", "--dry-run"])
        assert rc == 0
    finally:
        if old_out is None:
            os.environ.pop("GITHUB_OUTPUT", None)
        else:
            os.environ["GITHUB_OUTPUT"] = old_out
        if old_db is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = old_db

    text = out_file.read_text(encoding="utf-8")
    assert "should_run=true" in text
    assert "run_id=deep-test-01" in text


def test_packaging_upgrades_clean_seo_tags_titles_and_comments() -> None:
    from pipeline.main import _demo_blueprint
    from pipeline.script_generator import apply_packaging_upgrades

    base_dict = _demo_blueprint().model_dump()
    base_dict["title"] = "Why #1 Airlines Hide Baggage Fees #shorts"
    bp = ShortBlueprint.model_validate(base_dict)
    assert bp.title == "Why #1 Airlines Hide Baggage Fees"

    dirty_bp = bp.model_copy(
        update={
            "title": "Why #1 Airlines Hide Baggage Fees #shorts",
            "description": (
                "Paying cash at checkout doesn't dodge swipe markups. "
                "#shorts #fintech #cash US Business Case Bank "
                "Source: US Business Case Bank (https://example.com/report)."
            ),
            "tags": ["Credit Card", "Hidden Fees", "shorts", "Credit Card", "Bank Rewards"],
            "pinned_comment": "Fair rewards model or hidden cash tax? Drop your take below.",
        }
    )

    topic = TopicCandidate(
        slug="cash-markup-tax",
        title="Why Cash Buyers Subsidize Card Rewards",
        source_name="US Business Case Bank",
        source_url="https://example.com/report",
        summary="Retail prices include merchant swipe fees passed on to cash buyers.",
        keywords=["merchant fees", "retail pricing"],
    )
    upgraded = apply_packaging_upgrades(dirty_bp, topic, is_longform=False)
    assert upgraded.title == "Why #1 Airlines Hide Baggage Fees"

    assert "American Markup" in upgraded.tags
    assert "American Markup Shorts" in upgraded.tags
    assert 6 <= len(upgraded.tags) <= 14
    assert len(", ".join(upgraded.tags)) <= 470
    assert "Drop your take" not in upgraded.pinned_comment
    assert "subscribe" in upgraded.pinned_comment.lower()
    assert len(upgraded.pinned_comment) <= 220

    lines = upgraded.description.splitlines()
    assert "#shorts" not in lines[0].lower()
    assert "source:" not in lines[0].lower()
    assert "https://" not in upgraded.description
    assert "@americanmarkup" in upgraded.description
    assert upgraded.description.count("Source: US Business Case Bank") == 1
    assert lines[-1].startswith("#Shorts ")
    assert "#AmericanMarkup" in lines[-1]

    lf_desc = apply_packaging_upgrades(bp, topic, is_longform=True).description
    assert "#shorts" not in lf_desc.lower()
    assert "https://www.youtube.com/@americanmarkup?sub_confirmation=1" in lf_desc
    assert "https://american-markup-site.pages.dev" in lf_desc
    assert lf_desc.splitlines()[-1].startswith("#DeepDive ")

    b2b_topic = TopicCandidate(
        slug="b2b-auction",
        title="How Second-Price Ad Bidding Auctions Squeeze Advertisers",
        source_name="US Business Case Bank",
        source_url="https://example.com/ad",
        summary="Procurement and bidding logistics drive ad auction arbitrage compliance.",
        keywords=["auction", "bidding", "suppliers"],
    )
    consumer_topic = TopicCandidate(
        slug="consumer-tip",
        title="Why Counter Screens Ask for a 20% Tip Before You Get Coffee",
        source_name="US Business Case Bank",
        source_url="https://example.com/tip",
        summary="Checkout tablet prompt markups add $4 extra on everyday coffee orders.",
        keywords=["coffee", "tipping", "checkout"],
    )
    assert score_us_money_appeal(consumer_topic) > score_us_money_appeal(b2b_topic)

    from pipeline.discovery import CURATED_US_FEEDS

    feed_names = {name for name, _ in CURATED_US_FEEDS}
    assert "FTC Press Releases" not in feed_names
    assert "SEC Press Releases" not in feed_names
    obscure_ftc = TopicCandidate(
        slug="ftc-leader-auto",
        title="FTC Sends Payments to Consumers Harmed by Leader Automotive Restitution Order",
        source_name="FTC Press Releases",
        source_url="https://example.com/ftc",
        summary="Enforcement defendant restitution redress order of $19.6M for buyers.",
        keywords=["ftc", "restitution", "dealer"],
    )
    famous_brand = TopicCandidate(
        slug="costco-hotdog",
        title="Why Costco Refuses to Raise Its $1.50 Hot Dog Price",
        source_name="US Business Case Bank",
        source_url="https://investor.costco.com/",
        summary="Costco keeps membership markups tight while everyday food stays cheap.",
        keywords=["costco", "hotdog", "membership"],
    )
    assert score_us_money_appeal(famous_brand) > score_us_money_appeal(obscure_ftc)


def test_community_poll_generator_and_telegram_formatter(monkeypatch) -> None:
    from pipeline.community_polls import CommunityPollPayload, generate_community_pack
    from pipeline.main import _demo_blueprint
    from pipeline import telegram_notifier as tn

    bp = _demo_blueprint()
    topic = TopicCandidate(
        slug="cash-fee-test",
        title="The 2% Card Swipe Markup",
        source_name="Federal Reserve",
        source_url="https://example.com/fed",
        summary="Merchants pass swipe fees into retail shelf prices.",
    )
    pack = generate_community_pack(
        api_key="dummy",
        model="gemini-3.6-flash",
        blueprint=bp,
        topic=topic,
        youtube_video_id="abc123xyz",
        is_longform=False,
    )
    assert isinstance(pack, CommunityPollPayload)
    assert 2 <= len(pack.poll_options) <= 4
    assert "https://www.youtube.com/shorts/abc123xyz" in pack.image_post_caption
    assert "https://www.youtube.com/shorts/abc123xyz" in pack.poll_follow_up_reply

    sent_payloads: list[dict] = []

    class FakeResp:
        def raise_for_status(self) -> None:
            return None

    class FakeClient:
        def __init__(self, *a, **kw) -> None:
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def post(self, url, **kwargs):
            sent_payloads.append({"url": url, **kwargs})
            return FakeResp()

    monkeypatch.setattr(tn.httpx, "Client", FakeClient)
    tn.send_community_pack(
        bot_token="bot-token",
        chat_id="chat-1",
        pack=pack,
        video_title=bp.title,
    )
    assert len(sent_payloads) == 1
    msg_text = sent_payloads[0]["json"]["text"]
    assert pack.poll_question in msg_text
    assert "https://www.youtube.com/@americanmarkup/community" in msg_text


def test_story_loop_plan_and_leaky_transition_guards() -> None:
    from pipeline.longform import LongFormBlueprintDTO, _deterministic_longform_check
    from pipeline.main import _demo_blueprint
    from pipeline.models import LongFormBlueprint
    from pipeline.script_generator import (
        CalloutCardPayload,
        DollarSplitPayload,
        DollarSplitSegmentPayload,
        GeminiBlueprintDTO,
        GeminiSceneDTO,
        HookSplitPayload,
        LoopCloserPayload,
        StatCounterPayload,
        StoryLoopPlanDTO,
        _deterministic_policy_check,
        _dto_to_blueprint,
    )

    loop_plan = StoryLoopPlanDTO(
        consumer_stakes="US diners pay an invisible 3% surcharge on every $50 tab.",
        big_question="Where does that extra card markup actually go?",
        expected_path_a="Most diners assume Visa keeps all 3%.",
        actual_twist_b="Your bank takes over two-thirds while Visa keeps $0.15.",
        callback_detail="$0.15 network assessment fee",
    )
    bp = _demo_blueprint()
    assert "story_loop" in GeminiBlueprintDTO.model_fields
    assert "story_loop" in LongFormBlueprintDTO.model_fields
    assert loop_plan.actual_twist_b.startswith("Your bank")
    assert bp.scenes

    # Bracketed script-structure markers must never leak into spoken TTS narration
    bp_tagged = _demo_blueprint()
    bp_tagged.scenes[2] = bp_tagged.scenes[2].model_copy(
        update={"narration": "[HEAD FAKE] Your bank keeps the lion's share."}
    )
    assert any("bracket labels" in r for r in _deterministic_policy_check(bp_tagged))

    # Leaky transitions must be flagged cleanly in Shorts and Long-Form checks
    bp_leaky = _demo_blueprint()
    bp_leaky.scenes[3] = bp_leaky.scenes[3].model_copy(
        update={"narration": "Moving on to why your receipt still climbs higher."}
    )
    assert any("leaky transition" in r for r in _deterministic_policy_check(bp_leaky))

    # Construct a valid 5-scene (55+ words) Short DTO with StoryLoopPlanDTO and convert cleanly
    dto = GeminiBlueprintDTO(
        story_loop=loop_plan,
        hook_style="hidden_mechanism",
        sub_niche="fintech_and_cards",
        accent_color="#38BDF8",
        title="Why Cash Buyers Subsidize Card Points",
        description="A source-backed breakdown of US card swipe fees on everyday retail bills.",
        tags=["card fees", "visa", "consumer math", "business breakdown", "us prices"],
        pinned_comment="Cash discount or rewards points?",
        scenes=[
            GeminiSceneDTO(
                scene_type="hook_split",
                narration="Every $100 swipe quietly splits into unseen bank cuts.",
                sfx="whoosh",
                hook_split=HookSplitPayload(
                    kicker="SWIPE MATH",
                    headline="Hidden Card Split",
                    left_label="Retailer Net",
                    left_value="$97.00",
                    right_label="Card Cut",
                    right_value="$3.00",
                ),
            ),
            GeminiSceneDTO(
                scene_type="callout_card",
                narration="You'd think Visa pockets all $3 every time your plastic taps at the grocery counter across town.",
                sfx="pop",
                callout_card=CalloutCardPayload(
                    badge="ASSUMPTION",
                    headline="Not The Card Network",
                    highlight_phrase="$2.10 bank share",
                    subtext="Most of the swipe cut goes straight to banks.",
                ),
            ),
            GeminiSceneDTO(
                scene_type="dollar_split",
                narration="Instead, the bank that issued your card collects $2.10 while merchant processors and network rails share the rest.",
                sfx="tick",
                dollar_split=DollarSplitPayload(
                    split_title="Per $100 Card Sale",
                    total_bill="$3.00 total fee",
                    segments=[
                        DollarSplitSegmentPayload(label="Issuing Bank", share_pct=70.0, display_amount="$2.10", highlight=True),
                        DollarSplitSegmentPayload(label="Acquirer", share_pct=20.0, display_amount="$0.60", highlight=False),
                        DollarSplitSegmentPayload(label="Visa Toll", share_pct=10.0, display_amount="$0.30", highlight=False),
                    ],
                    footnote="Typical retail rewards card split",
                ),
            ),
            GeminiSceneDTO(
                scene_type="stat_counter",
                narration="Shops bake roughly 2.5% higher menu pricing into every shelf tag to absorb those payouts, which means",
                sfx="stamp",
                stat_counter=StatCounterPayload(
                    eyebrow="PASS-THROUGH",
                    number_prefix="",
                    target_number=2.5,
                    number_suffix="%",
                    decimals=1,
                    caption="Average menu price bump",
                ),
            ),
            GeminiSceneDTO(
                scene_type="loop_closer",
                narration="cash shoppers pay extra too whenever",
                sfx="whoosh",
                loop_closer=LoopCloserPayload(
                    takeaway_label="CASH TAX",
                    payoff_headline="Card Points Add Up",
                    loop_prompt="CHECK YOUR RECEIPT ->",
                ),
            ),
        ],
    )
    converted = _dto_to_blueprint(dto)
    assert not _deterministic_policy_check(converted)

    pad = "because American shoppers quietly cover extra card fees on coffee, groceries, fuel, dining, and retail bills across local stores every week"
    lf = LongFormBlueprint.model_validate(
        {
            "hook_style": "hidden_mechanism",
            "sub_niche": "fintech_and_cards",
            "accent_color": "#38BDF8",
            "title": "Why Cash Buyers Still Fund Credit Card Rewards",
            "description": "Inside US card network toll pricing and why checkout fees spread across store menus.",
            "tags": ["visa", "credit cards", "consumer math", "business breakdown", "us prices"],
            "pinned_comment": "Worth carrying cash at checkout?",
            "chapters": [
                {
                    "chapter_title": "1. Stakes",
                    "scenes": [
                        {
                            "scene_type": "hook_split",
                            "narration": f"Your $100 grocery bill hides an unseen three percent card split {pad}.",
                            "sfx": "whoosh",
                            "kicker": "SWIPE MATH",
                            "headline": "Hidden Fee",
                            "left_label": "Store",
                            "left_value": "$97",
                            "right_label": "Banks",
                            "right_value": "$3",
                        },
                        {
                            "scene_type": "callout_card",
                            "narration": f"So anyway, the next fee arrives {pad}.",
                            "sfx": "pop",
                            "badge": "CHECKOUT",
                            "headline": "Hidden Fee Shift",
                            "highlight_phrase": "3% drag",
                            "subtext": "Costs roll into menu prices",
                        },
                        {
                            "scene_type": "stat_counter",
                            "narration": f"Card networks bill tiny assessment cents {pad}.",
                            "sfx": "tick",
                            "eyebrow": "RAIL TOLL",
                            "number_prefix": "$0.",
                            "target_number": 15.0,
                            "number_suffix": "",
                            "decimals": 0,
                            "caption": "Assessment toll",
                        },
                    ],
                },
                {
                    "chapter_title": "2. Twist",
                    "scenes": [
                        {
                            "scene_type": "bar_chart",
                            "narration": f"Issuing banks collect most fees {pad}.",
                            "sfx": "stamp",
                            "chart_title": "Fee Split",
                            "bars": [
                                {"label": "Banks", "value": 70.0, "display_value": "70%", "highlight": True},
                                {"label": "Network", "value": 10.0, "display_value": "10%", "highlight": False},
                            ],
                            "footnote": "Per $100 retail swipe",
                        },
                        {
                            "scene_type": "callout_card",
                            "narration": f"Rewards cards widen that gap {pad}.",
                            "sfx": "pop",
                            "badge": "REWARDS TIER",
                            "headline": "Premium Cards Charge More",
                            "highlight_phrase": "Up to 2.9%",
                            "subtext": "Rewards cost stores extra",
                        },
                        {
                            "scene_type": "stat_counter",
                            "narration": f"Small diners pay nearly three percent {pad}.",
                            "sfx": "tick",
                            "eyebrow": "SMALL SHOPS",
                            "number_prefix": "",
                            "target_number": 2.9,
                            "number_suffix": "%",
                            "decimals": 1,
                            "caption": "Blended swipe cost",
                        },
                        {
                            "scene_type": "bar_chart",
                            "narration": f"Debit caps sit much lower {pad}.",
                            "sfx": "stamp",
                            "chart_title": "Debit vs Credit",
                            "bars": [
                                {"label": "Credit", "value": 2.4, "display_value": "2.4%", "highlight": True},
                                {"label": "Debit", "value": 0.5, "display_value": "0.5%", "highlight": False},
                            ],
                            "footnote": "Regulated vs rewards",
                        },
                    ],
                },
                {
                    "chapter_title": "3. Takeaway",
                    "scenes": [
                        {
                            "scene_type": "callout_card",
                            "narration": f"Menus adjust upward nationwide {pad}.",
                            "sfx": "pop",
                            "badge": "MENU DRIFT",
                            "headline": "Retail Prices Reflect Costs",
                            "highlight_phrase": "Baked Into Prices",
                            "subtext": "Shoppers split the bill",
                        },
                        {
                            "scene_type": "stat_counter",
                            "narration": f"Billions of yearly swipes multiply pennies {pad}.",
                            "sfx": "tick",
                            "eyebrow": "NETWORK SCALE",
                            "number_prefix": "$",
                            "target_number": 14.0,
                            "number_suffix": "T",
                            "decimals": 0,
                            "caption": "Annual volume",
                        },
                        {
                            "scene_type": "callout_card",
                            "narration": f"Merchants cannot simply opt out {pad}.",
                            "sfx": "pop",
                            "badge": "FLYWHEEL",
                            "headline": "Card Habits Force Acceptance",
                            "highlight_phrase": "Mandatory Rail",
                            "subtext": "Buyers expect plastic taps",
                        },
                        {
                            "scene_type": "loop_closer",
                            "narration": f"Cash buyers quietly subsidize perks whenever stores average prices {pad}.",
                            "sfx": "whoosh",
                            "takeaway_label": "THE CATCH",
                            "payoff_headline": "Card Fees Touch Everyone",
                            "loop_prompt": "FOLLOW THE MATH ->",
                        },
                    ],
                },
            ],
        }
    )
    assert any("leaky transition" in r for r in _deterministic_longform_check(lf))


def test_meta_platform_captions_and_telegram_reels_pack(tmp_path, monkeypatch) -> None:
    import re
    from pipeline.main import _demo_blueprint
    from pipeline import telegram_notifier as tn
    from pipeline.script_generator import (
        apply_packaging_upgrades,
        format_facebook_caption,
        format_instagram_caption,
    )

    topic = TopicCandidate(
        slug="card-fee-meta-pack",
        title="The 2% Card Swipe Markup",
        source_name="Federal Reserve",
        source_url="https://example.com/fed",
        summary="Merchants bake 3% swipe fees into retail shelf prices.",
        keywords=["credit card", "swipe fees", "retail"],
    )
    dirty_bp = _demo_blueprint().model_copy(
        update={
            "instagram_caption": "Cash still pays for card perks #shorts https://youtube.com/@americanmarkup",
            "facebook_caption": "Do cash buyers pay for points? Every swipe adds 3% to shelf prices #shorts",
            "pinned_comment": "Fair rewards model or hidden cash tax? Drop your take below.",
        }
    )

    upgraded = apply_packaging_upgrades(dirty_bp, topic, is_longform=False)
    for caption in (upgraded.instagram_caption, upgraded.facebook_caption):
        assert "#shorts" not in caption.lower()
        assert "https://" not in caption.lower()
        assert "youtube.com" not in caption.lower()
        assert "Source: Federal Reserve" in caption

    ig_tags = re.findall(r"#[A-Za-z0-9_]+", upgraded.instagram_caption)
    fb_tags = re.findall(r"#[A-Za-z0-9_]+", upgraded.facebook_caption)
    assert 3 <= len(ig_tags) <= 5
    assert 2 <= len(fb_tags) <= 3
    assert "#AmericanMarkup" in ig_tags
    assert "#AmericanMarkup" in fb_tags
    assert upgraded.facebook_caption.count("?") == 1

    # Fallback synthesis works even when blueprint starts with empty Meta captions
    empty_bp = _demo_blueprint()
    assert "#AmericanMarkup" in format_instagram_caption(empty_bp, topic)
    assert "#AmericanMarkup" in format_facebook_caption(empty_bp, topic)

    mp4 = tmp_path / "short.mp4"
    mp4.write_bytes(b"mp4-bytes")
    thumb = tmp_path / "short_thumb.jpg"
    thumb.write_bytes(b"jpg-bytes")

    calls: list[dict] = []

    class FakeResp:
        def raise_for_status(self) -> None:
            return None

    class FakeClient:
        def __init__(self, *a, **kw) -> None:
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def post(self, url, **kwargs):
            calls.append({"url": url, **kwargs})
            return FakeResp()

    monkeypatch.setattr(tn.httpx, "Client", FakeClient)
    tn.send_short_preview(
        bot_token="bot-token",
        chat_id="chat-1",
        mp4_path=mp4,
        blueprint=upgraded,
        youtube_video_id="yt123",
        duration_seconds=31.4,
        source_url=topic.source_url,
        thumb_path=thumb,
        is_longform=False,
    )

    urls = [c["url"] for c in calls]
    assert any(u.endswith("/sendVideo") for u in urls)
    assert any(u.endswith("/sendPhoto") for u in urls)
    texts = [c["json"]["text"] for c in calls if "json" in c]
    assert any("PUBLISH CHECKLIST" in t for t in texts)
    meta_msgs = [t for t in texts if "META REELS PACK" in t]
    assert len(meta_msgs) == 1
    assert "Reels-eligible (31.4s ≤ 90s)" in meta_msgs[0]
    import html as html_lib

    unescaped_meta = html_lib.unescape(meta_msgs[0])
    assert upgraded.instagram_caption in unescaped_meta
    assert upgraded.facebook_caption in unescaped_meta

    # Longform skips the 9:16 Reels cover & Meta Reels pack
    calls.clear()
    tn.send_short_preview(
        bot_token="bot-token",
        chat_id="chat-1",
        mp4_path=mp4,
        blueprint=upgraded,
        youtube_video_id="yt-deep",
        duration_seconds=210.0,
        source_url=topic.source_url,
        thumb_path=thumb,
        is_longform=True,
    )
    lf_texts = [c["json"]["text"] for c in calls if "json" in c]
    assert not any(c["url"].endswith("/sendPhoto") for c in calls)
    assert not any("META REELS PACK" in t for t in lf_texts)


def test_ci_precheck_skips_already_rendered_when_telegram_only_cron(monkeypatch) -> None:
    import sys
    from types import ModuleType, SimpleNamespace
    from scripts.ci_precheck import check_should_run

    class FakeCursor:
        def execute(self, sql, params):
            self.params = params

        def fetchone(self):
            return {"youtube_video_id": None, "publish_status": "rendered"}

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    class FakeConn:
        def cursor(self):
            return FakeCursor()

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    fake_psycopg = ModuleType("psycopg")
    fake_psycopg.connect = lambda *a, **kw: FakeConn()  # type: ignore[attr-defined]
    fake_rows = ModuleType("psycopg.rows")
    fake_rows.dict_row = object()  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "psycopg", fake_psycopg)
    monkeypatch.setitem(sys.modules, "psycopg.rows", fake_rows)

    should_cron, reason_cron = check_should_run(
        "postgres://example",
        "2026-12-11",
        dry_run=True,
        skip_if_rendered=True,
    )
    assert should_cron is False and "already rendered" in reason_cron

    should_manual, reason_manual = check_should_run(
        "postgres://example",
        "2026-12-11",
        dry_run=True,
        skip_if_rendered=False,
    )
    assert should_manual is True and "dry_run" in reason_manual

    should_force, reason_force = check_should_run(
        "postgres://example",
        "2026-12-11",
        dry_run=True,
        force=True,
        skip_if_rendered=True,
    )
    assert should_force is True and "force" in reason_force


def test_sanitize_hook_broll_query_blocks_screen_and_analytics_noise() -> None:
    from pipeline.media_fetcher import (
        FALLBACK_QUERIES,
        _is_clean_broll_metadata,
        sanitize_hook_broll_query,
    )

    assert sanitize_hook_broll_query("amazon smartphone analytics dashboard") == "cardboard delivery box doorstep"
    assert sanitize_hook_broll_query("mobile app checkout screen") == "dark moody credit card payment"
    assert sanitize_hook_broll_query("generic phone analytics screen") == "cash register receipt checkout"
    assert sanitize_hook_broll_query("cardboard shipping boxes doorstep") == "cardboard shipping boxes doorstep"
    assert _is_clean_broll_metadata("creator holding phone showing analytics dashboard") is False
    assert _is_clean_broll_metadata("cashier scanning groceries at store register") is True


def test_hook_shootout_prefers_numeric_contrast_candidates() -> None:
    from types import SimpleNamespace
    import pipeline.script_generator as sg

    vague = sg.HookCandidatePayload(
        hook_style="costly_mistake",
        title="How Amazon Removes Checkout Friction Forever",
        thumbnail_stat="FREE",
        thumbnail_hook="PURE HABIT",
        kicker="ONLINE BUYING",
        headline="Eliminating The Fear of Paying",
        left_label="Wait",
        left_value="HESITATION",
        right_label="Now",
        right_value="HABITUAL BUY",
        narration="Stop clicking free two-day checkout before checking what it actually costs.",
    )
    numeric = sg.HookCandidatePayload(
        hook_style="shock_metric",
        title="Why Amazon Eats Shipping Costs For $600B",
        thumbnail_stat="$600B",
        thumbnail_hook="SHIPPING TRAP",
        kicker="PRIME MATH",
        headline="Your $139 Fee Buys Habit",
        left_label="Prime Fee",
        left_value="$139/yr",
        right_label="Annual Sales",
        right_value="$600B",
        narration="Never trust a free box when $139 hides this.",
    )

    class DummyModels:
        def generate_content(self, *, model, contents, config):
            if config["response_schema"] is sg.HookShootoutPayload:
                return SimpleNamespace(parsed=sg.HookShootoutPayload(candidates=[vague, numeric]))
            return SimpleNamespace(
                parsed=sg.HookJudgeVerdict(winner_index=0, retention_prediction=9, reason="Numeric wins")
            )

    winner = sg._generate_winning_hook(
        client=SimpleNamespace(models=DummyModels()),
        backup_clients=[],
        gemini_model="gemini-3.6-flash",
        nvidia_keys=[],
        nvidia_model="minimaxai/minimax-m3.1-flash",
        topic=TopicCandidate(
            slug="amazon-prime",
            title="Amazon Prime economics",
            source_name="Test",
            source_url="https://example.com/amazon",
            summary="Amazon Prime charges $139 a year while driving $600B in annual sales.",
        ),
        mode="short",
    )
    assert winner is not None
    assert winner.left_value == "$139/yr"
    assert winner.right_value == "$600B"


def test_ci_precheck_deep_dive_weekly_cooldown(monkeypatch) -> None:
    import sys
    from types import ModuleType
    from scripts.ci_precheck import check_should_run

    class FakeCursor:
        def __init__(self) -> None:
            self.calls = 0

        def execute(self, sql, params=None):
            self.calls += 1

        def fetchone(self):
            if self.calls == 1:
                return None
            return {"run_id": "deep-2026-12-12", "youtube_video_id": None, "publish_status": "rendered"}

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    class FakeConn:
        def cursor(self):
            return FakeCursor()

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    fake_psycopg = ModuleType("psycopg")
    fake_psycopg.connect = lambda *a, **kw: FakeConn()  # type: ignore[attr-defined]
    fake_rows = ModuleType("psycopg.rows")
    fake_rows.dict_row = object()  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "psycopg", fake_psycopg)
    monkeypatch.setitem(sys.modules, "psycopg.rows", fake_rows)

    should, reason = check_should_run(
        "postgres://example",
        "deep-2026-12-13",
        dry_run=True,
        skip_if_rendered=True,
    )
    assert should is False and "cooldown active" in reason

    should_force, _ = check_should_run(
        "postgres://example",
        "deep-2026-12-13",
        dry_run=True,
        force=True,
        skip_if_rendered=True,
    )
    assert should_force is True


def test_hook_variant_echo_guard_and_semantic_broll() -> None:
    from pipeline.models import HookSplitScene
    from pipeline.media_fetcher import sanitize_hook_broll_query
    import pipeline.script_generator as sg

    for variant in ("price_shock", "receipt_zoom", "split_stack", "spotlight_stat"):
        sc = HookSplitScene(
            hook_variant=variant,  # type: ignore[arg-type]
            kicker="MARKUP CHECK",
            headline="THE $38 GHOST FEE",
            left_label="Ticket",
            left_value="$100",
            right_label="Checkout",
            right_value="$138",
            narration="You're paying thirty-eight extra dollars before taxes.",
            sfx="hook_hit",
        )
        assert sc.hook_variant == variant
        assert sc.sfx == "hook_hit"

    echoing = sg.HookCandidatePayload(
        hook_style="costly_mistake",
        hook_variant="split_stack",
        title="Why Cash Buyers Subsidize Card Rewards",
        kicker="CASH TAX",
        headline="Paying Cash Costs Two Percent",
        left_label="Cash",
        left_value="$0",
        right_label="Markup",
        right_value="+2%",
        narration="Paying cash quietly costs you two percent today.",
    )
    assert sg._hook_echo_ratio(echoing.headline, echoing.narration) >= 0.55
    assert sg._is_valid_hook_candidate(echoing, max_words=10) is False

    dry = echoing.model_copy(
        update={
            "headline": "THE HIDDEN 3% TAX",
            "narration": "In America most retailers raise prices every year.",
        }
    )
    assert sg._is_valid_hook_candidate(dry, max_words=10) is False

    good = echoing.model_copy(
        update={
            "headline": "THE HIDDEN 3% TAX",
            "narration": "Every swipe quietly taxes your paper bills,",
        }
    )
    assert sg._hook_echo_ratio(good.headline, good.narration) < 0.55
    assert sg._is_valid_hook_candidate(good, max_words=10) is True

    assert (
        sanitize_hook_broll_query("starbucks mobile app screen", "Starbucks $1B Float")
        == "barista pouring iced coffee cup"
    )
    assert (
        sanitize_hook_broll_query("netflix phone interface", "Netflix Price Hike")
        == "person holding tv remote living room"
    )


def test_telegram_one_click_copy_format_html_without_bottom_buttons(tmp_path, monkeypatch) -> None:
    import html as html_lib
    import re
    import pipeline.telegram_notifier as tn
    from pipeline.community_polls import CommunityPollPayload
    from pipeline.main import _demo_blueprint

    mp4_path = tmp_path / "preview.mp4"
    mp4_path.write_bytes(b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 1024)
    cover_path = tmp_path / "cover.jpg"
    cover_path.write_bytes(b"\xff\xd8\xff\xe0" + b"\x00" * 128)

    long_desc = (
        "AT&T & Verizon fees <quietly> inflate monthly bills > $40.\n\n"
        + ("Breakout billing surcharge data & regulatory cost recovery fee line items. " * 6)
    ).strip()
    long_tags = [
        "att hidden fee",
        "verizon admin charge",
        "telecom billing & math",
        "us consumer economics",
        "cell phone bill breakdown",
        "hidden carrier fees",
        "monthly bill audit",
        "carrier surcharge explained",
        "wireless bill trap",
        "billing transparency",
        "american markup",
        "us telecom pricing",
        "monthly auto pay catch",
        "postpaid plan fees",
        "consumer finance",
    ]
    long_ig = ("IG 🔥 AT&T & Verizon <admin> fees > $40 explained.\n" + ("Detailed breakdown copy line. " * 10)).strip()
    long_fb = ("FB 🔥 AT&T & Verizon <admin> fees > $40 explained.\n" + ("Detailed Facebook caption line. " * 10)).strip()

    bp = _demo_blueprint().model_copy(
        update={
            "title": "AT&T & Verizon <Admin> Fees > $40 Every Month",
            "description": long_desc,
            "tags": long_tags,
            "pinned_comment": "Do you check admin fees on your phone bill & compare totals?",
            "thumbnail_stat": "$40+",
            "thumbnail_hook": "PHONE BILL MARKUP",
            "instagram_caption": long_ig,
            "facebook_caption": long_fb,
        }
    )

    calls: list[dict] = []

    class _FakeResp:
        def raise_for_status(self) -> None:
            return None

    class _FakeClient:
        def __init__(self, *args, **kwargs) -> None:
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args) -> bool:
            return False

        def post(self, url: str, **kwargs):
            calls.append({"url": url, **kwargs})
            return _FakeResp()

    monkeypatch.setattr(tn.httpx, "Client", _FakeClient)

    tn.send_short_preview(
        bot_token="bot-token",
        chat_id="chat-123",
        mp4_path=mp4_path,
        blueprint=bp,
        youtube_video_id="vid_abc123",
        duration_seconds=34.2,
        source_url="https://example.com/fcc?a=1&b=2",
        publish_status="private",
        thumb_path=cover_path,
    )

    pack = CommunityPollPayload(
        poll_question="Notice AT&T & Verizon <admin> fees > $5 lately?",
        poll_options=["Yes, over $5", "Under $5", "Never checked", "Switched prepaid"],
        poll_follow_up_reply="Here is where the admin fee hides on page 2 & how to spot it.",
        image_post_caption="AT&T & Verizon <admin> fee breakdown for US customers.",
        best_post_window="4:00 PM EST / 1:00 PM PST (21:00 UTC)",
    )
    tn.send_community_pack(
        bot_token="bot-token",
        chat_id="chat-123",
        pack=pack,
        thumb_path=cover_path,
        video_title=bp.title,
    )
    tn.send_weekly_summary(
        bot_token="bot-token",
        chat_id="chat-123",
        videos_synced=12,
        weights_updated=4,
        pruned_topics=2,
        backup_filename="backup_<2026>&main.json",
    )

    assert calls
    all_texts: list[str] = []
    video_caption = ""

    for call in calls:
        url = call["url"]
        if url.endswith("/sendVideo") or url.endswith("/sendPhoto"):
            data = call["data"]
            assert data["parse_mode"] == "HTML"
            assert "reply_markup" not in data
            assert len(data["caption"]) <= 1024
            assert data["caption"].count("<code>") == data["caption"].count("</code>")
            if url.endswith("/sendVideo"):
                video_caption = data["caption"]
        else:
            payload = call["json"]
            assert payload["parse_mode"] == "HTML"
            assert "reply_markup" not in payload
            text = payload["text"]
            assert len(text) <= 4096
            assert text.count("<pre>") == text.count("</pre>")
            assert text.count("<code>") == text.count("</code>")
            assert text.count("<b>") == text.count("</b>")
            all_texts.append(text)

    assert "https://studio.youtube.com/video/vid_abc123/edit" in video_caption
    assert "https://www.youtube.com/shorts/vid_abc123" in video_caption

    # Every full unescaped value must be present inside dedicated 1-tap <pre> blocks!
    combined_html = "\n".join(all_texts)
    pre_blocks = [html_lib.unescape(m) for m in re.findall(r"<pre>(.*?)</pre>", combined_html, flags=re.DOTALL)]
    assert bp.title in pre_blocks
    assert bp.description in pre_blocks
    assert ", ".join(bp.tags) in pre_blocks
    assert bp.pinned_comment in pre_blocks
    assert bp.instagram_caption in pre_blocks
    assert bp.facebook_caption in pre_blocks
    assert pack.poll_question in pre_blocks
    assert pack.poll_follow_up_reply in pre_blocks

    # Individual poll options are inside 1-tap <code> blocks without numbering inside the code tag
    code_blocks = [html_lib.unescape(m) for m in re.findall(r"<code>(.*?)</code>", combined_html)]
    for opt in pack.poll_options:
        assert opt in code_blocks

    # Giant multi-paragraph LongForm description (> 3500 chars) chunks cleanly without breaking <pre> tags
    huge_desc = "\n\n".join(f"Chapter {i}: Verified FTC & Treasury pricing data." for i in range(1, 95))
    assert len(huge_desc) > 4000
    chunk_sections = tn._render_pre_chunks("Description", huge_desc, max_html_chars=2600)
    packed = tn._pack_html_sections(chunk_sections, header="<b>PUBLISH CHECKLIST</b>")
    assert len(packed) >= 2
    rebuilt_chunks: list[str] = []
    for msg in packed:
        assert len(msg) <= 4096
        assert msg.count("<pre>") == msg.count("</pre>")
        rebuilt_chunks.extend(html_lib.unescape(m) for m in re.findall(r"<pre>(.*?)</pre>", msg, flags=re.DOTALL))
    assert "\n".join(rebuilt_chunks).replace("\n\n", "\n") == huge_desc.replace("\n\n", "\n")


def test_smart_broll_thumbnail_mood_continuity_and_domain_lock() -> None:
    from io import BytesIO
    from PIL import Image
    from pipeline import media_fetcher as mf

    def make_jpg(rgb: tuple[int, int, int]) -> bytes:
        buf = BytesIO()
        Image.new("RGB", (64, 64), rgb).save(buf, format="JPEG")
        return buf.getvalue()

    moody_bytes = make_jpg((78, 66, 54))
    white_wall_bytes = make_jpg((242, 240, 236))
    cool_blue_bytes = make_jpg((60, 82, 128))

    moody = mf._analyze_thumbnail_mood(moody_bytes)
    white_wall = mf._analyze_thumbnail_mood(white_wall_bytes)
    cool_blue = mf._analyze_thumbnail_mood(cool_blue_bytes)
    assert moody is not None and white_wall is not None and cool_blue is not None

    assert mf._score_visual_mood(moody, None) > mf._score_visual_mood(white_wall, None)

    ref_warm_dark = (moody[0], moody[1])
    assert mf._score_visual_mood(moody, ref_warm_dark) > mf._score_visual_mood(cool_blue, ref_warm_dark)

    assert "airport" in mf.sanitize_scene_broll_query(
        "airline mobile app screen",
        scene_idx=3,
        topic_title="Why Delta Baggage Fees Cost More",
    )
    assert "dark" in mf.topic_coherent_fallback("Visa Credit Card Fees", "credit card", idx=2, alt=True)


def test_curated_beat_vault_and_local_override(tmp_path, monkeypatch) -> None:
    from pipeline import music_fetcher as mu

    assert all(len(v) >= 3 for v in mu.CURATED_BEAT_VAULT.values())
    assert mu._select_vault_bucket("fintech_and_cards", "contrarian_myth") == "tech_pulse"
    assert mu._select_vault_bucket("us_business_money", "shock_metric") == "urgent_investigative"

    # Local assets/music override wins before Jamendo network calls
    local_dir = tmp_path / "assets" / "music"
    local_dir.mkdir(parents=True, exist_ok=True)
    fake_mp3 = local_dir / "custom_banger.mp3"
    fake_mp3.write_bytes(b"mp3data")
    audio_out = tmp_path / "render_audio"
    audio_out.mkdir(parents=True, exist_ok=True)

    monkeypatch.setattr(mu, "_normalize_music_ffmpeg", lambda src, dst, **kw: dst.write_bytes(b"wav") > 0)
    res = mu.fetch_commercial_music_bed(
        run_id="2026-12-14",
        sub_niche="fintech_and_cards",
        hook_style="shock_metric",
        jamendo_client_id="",
        audio_out_dir=audio_out,
        assets_music_dir=local_dir,
    )
    assert res == ("render_audio/music_bed.wav", "local-vault:custom_banger.mp3", "")

    # Holiday filter removes seasonal clutter even if CC-BY licensed
    picked = mu._pick_safe_track(
        [
            {
                "id": "1",
                "name": "Natale Wienacht Christmas",
                "license_ccurl": "http://creativecommons.org/licenses/by/3.0/",
                "audio": "https://cdn.example.com/xmas.mp3",
            },
            {
                "id": "2",
                "name": "Dark Pulse Beat",
                "license_ccurl": "http://creativecommons.org/licenses/by/3.0/",
                "audio": "https://cdn.example.com/pulse.mp3",
            },
        ],
        "seed-1",
    )
    assert picked is not None and picked["id"] == "2"


def test_gemini_exhausted_failover_to_nvidia_nim(monkeypatch) -> None:
    from types import SimpleNamespace
    from google.genai.errors import ServerError
    import pipeline.script_generator as sg

    class Always503Models:
        def generate_content(self, *, model, contents, config):
            raise ServerError(503, {"error": {"code": 503, "message": "overloaded"}}, None)

    class FakeResp:
        status_code = 200

        def json(self):
            return {"choices": [{"message": {"content": '{"selected_index": 1, "reason": "NIM saved run"}'}}]}

    class FakeHttp:
        def __init__(self, *a, **kw):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def post(self, url, *, headers, json):
            return FakeResp()

    monkeypatch.setattr(sg.httpx, "Client", FakeHttp)
    tk = sg._NVIDIA_KEYS_CTX.set(["nk-test-1"])
    try:
        sel = sg._generate_structured(
            SimpleNamespace(models=Always503Models()),
            "gemini-3.6-flash",
            "Pick topic",
            sg.TopicSelection,
            0.1,
            backup_clients=[],
        )
    finally:
        sg._NVIDIA_KEYS_CTX.reset(tk)

    assert sel.selected_index == 1
    assert "NIM" in sel.reason


def test_pick_broll_thumbnail_index_and_vision_selector(tmp_path, monkeypatch) -> None:
    from io import BytesIO
    from types import SimpleNamespace
    from PIL import Image
    from pipeline import media_fetcher as mf
    from pipeline.models import RemotionProps, RenderedSceneProps
    import pipeline.script_generator as sg

    def make_jpg(rgb: tuple[int, int, int]) -> bytes:
        buf = BytesIO()
        Image.new("RGB", (64, 64), rgb).save(buf, format="JPEG")
        return buf.getvalue()

    img0, img1 = make_jpg((50, 50, 50)), make_jpg((90, 90, 90))

    class VisionModels:
        def generate_content(self, *, model, contents, config):
            assert len(contents) == 3  # prompt + 2 image parts
            return SimpleNamespace(parsed=sg.VisionBrollChoice(best_index=1, reason="Shows delivery box"))

    picked = sg.pick_broll_thumbnail_index(
        [img0, img1],
        "amazon doorstep delivery",
        "Your $139 Prime fee",
        client=SimpleNamespace(models=VisionModels()),
    )
    assert picked == 1

    # Heuristic fallback safety when Vision callback raises during populate_scene_broll
    props = RemotionProps(
        runId="vision-fallback",
        fps=30,
        width=1080,
        height=1920,
        totalDurationInFrames=60,
        accentColor="#38BDF8",
        seriesBadge="AMERICAN MARKUP",
        musicFile="sfx/ambient_bed.wav",
        scenes=[
            RenderedSceneProps(
                scene_type="hook_split",
                durationInFrames=60,
                startFrame=0,
                audioFile="a0.wav",
                sfx="hook_hit",
                captions=[],
                data={"broll_query": "amazon box doorstep", "headline": "PRIME TRAP"},
            )
        ],
    )
    monkeypatch.setattr(mf, "_fetch_pexels_video", lambda *a, **kw: a[4].write_bytes(b"mp4") or True)
    out = mf.populate_scene_broll(
        props=props,
        broll_dir=tmp_path / "broll",
        pexels_api_key="px-1",
        topic_title="Amazon Prime",
        vision_selector=lambda *a: (_ for _ in ()).throw(RuntimeError("vision offline")),
    )
    assert out.scenes[0].mediaFile == "broll/scene_0.mp4"


def test_pick_preferred_hook_variant_and_db_sql() -> None:
    from pathlib import Path
    import pipeline.script_generator as sg

    weights = {
        "hook_style": {"shock_metric": 1.3},
        "hook_variant": {"receipt_zoom": 2.0, "price_shock": 0.2, "split_stack": 0.2, "spotlight_stat": 0.2},
        "sub_niche": {"consumer_economics": 1.4},
    }
    picks = {sg.pick_preferred_hook_variant(weights, f"2026-12-{10 + i}") for i in range(12)}
    assert "receipt_zoom" in picks

    sql_text = (Path(__file__).resolve().parent.parent / "sql" / "001_init.sql").read_text(encoding="utf-8")
    assert "hook_variant" in sql_text
    db_text = (Path(__file__).resolve().parent.parent / "pipeline" / "db.py").read_text(encoding="utf-8")
    assert "variant_stats" in db_text and "hook_variant" in db_text


def test_packaging_linter_hook_scorer_and_shootout_ranking() -> None:
    from types import SimpleNamespace
    import pipeline.script_generator as sg
    from pipeline.packaging_linter import lint_packaging_pair, score_spoken_hook

    dup = lint_packaging_pair(
        "Apple Plans Its Biggest Product Drop Ever",
        thumbnail_hook="APPLE BIGGEST DROP",
        thumbnail_stat="BIGGEST",
        mode="short",
    )
    assert any("duplicate:" in issue for issue in dup["issues"])
    assert any("vague:" in issue for issue in dup["issues"])

    clean = lint_packaging_pair(
        "Why Boeing Spent $20B Fixing a $1 Shortcut",
        thumbnail_hook="ONE DOLLAR PART",
        thumbnail_stat="$20B",
        mode="short",
    )
    assert clean["score"] > dup["score"]
    assert clean["issues"] == []

    weak_hook = score_spoken_hook(
        "Basically this is why Apple makes a massive profit because hardware scales.",
        mode="short",
    )
    strong_hook = score_spoken_hook(
        "You're paying $38 extra because stores hide this 3% receipt fee?",
        mode="short",
    )
    closed_hook = score_spoken_hook(
        "You pay $38 extra because banks charge 3% fees.",
        mode="short",
    )
    assert strong_hook["verdict"] > weak_hook["verdict"]
    assert closed_hook["self_closing"] is True

    weak_cand = sg.HookCandidatePayload(
        hook_style="costly_mistake",
        title="Apple Announces Biggest Product Update Today",
        thumbnail_stat="HUGE",
        thumbnail_hook="APPLE BIGGEST UPDATE",
        kicker="NEWS",
        headline="Major Launch Coming Soon",
        left_label="Old",
        left_value="$100",
        right_label="New",
        right_value="$200",
        narration="You're seeing this massive company shift everything for buyers.",
    )
    strong_cand = sg.HookCandidatePayload(
        hook_style="shock_metric",
        title="Why Boeing Spent $20B Fixing a $1 Shortcut",
        thumbnail_stat="$20B",
        thumbnail_hook="COSTLY BOLT",
        kicker="FACTORY MATH",
        headline="ONE TINY PART COST BILLIONS",
        left_label="Part Cost",
        left_value="$1",
        right_label="Final Loss",
        right_value="$20B",
        narration="You fly on parts priced at $1 costing billions.",
    )

    class FailingJudgeModels:
        def generate_content(self, *, model, contents, config):
            if config["response_schema"] is sg.HookShootoutPayload:
                return SimpleNamespace(parsed=sg.HookShootoutPayload(candidates=[weak_cand, strong_cand]))
            raise RuntimeError("judge offline")

    winner = sg._generate_winning_hook(
        client=SimpleNamespace(models=FailingJudgeModels()),
        backup_clients=[],
        gemini_model="gemini-3.6-flash",
        nvidia_keys=[],
        nvidia_model="minimaxai/minimax-m3.1-flash",
        topic=TopicCandidate(
            slug="boeing-part",
            title="Boeing Quality Costs",
            source_name="SEC",
            source_url="https://example.com/boeing",
            summary="Boeing spent $20B fixing manufacturing delays over a $1 fastener issue.",
        ),
        mode="short",
    )
    assert winner is not None
    assert winner.title == strong_cand.title


def test_retention_analyzer_maps_cliffs_and_outlier_ranker() -> None:
    from pipeline.packaging_linter import rank_media_outliers
    from pipeline.youtube_client import analyze_retention_against_scenes

    curve = [{"ratio": i / 20.0, "watch_ratio": 1.0 - (i * 0.015), "relative_perf": 0.6} for i in range(1, 21)]
    # Inject a steep 8% cliff right inside Scene 1 (around 4.5s of a 20s video -> ratio 0.225 -> index 4..5)
    for item in curve[4:]:
        item["watch_ratio"] = max(0.2, item["watch_ratio"] - 0.08)

    scene_props = {
        "fps": 30,
        "totalDurationInFrames": 600,
        "scenes": [
            {
                "scene_type": "hook_split",
                "startFrame": 0,
                "durationInFrames": 90,
                "captions": [{"text": "Cash buys more?", "startMs": 0, "endMs": 2200}],
                "data": {"headline": "CASH TAX"},
            },
            {
                "scene_type": "bar_chart",
                "startFrame": 90,
                "durationInFrames": 180,
                "captions": [{"text": "Merchant fee", "startMs": 900, "endMs": 1900}],
                "data": {"chart_title": "FEE SPLIT"},
            },
            {
                "scene_type": "loop_closer",
                "startFrame": 270,
                "durationInFrames": 330,
                "captions": [{"text": "Next receipt", "startMs": 500, "endMs": 2500}],
                "data": {"payoff_headline": "Cash Pays"},
            },
        ],
    }
    report = analyze_retention_against_scenes(curve, scene_props=scene_props, duration_seconds=20.0)
    assert report["diagnosis"] == "mid_cliff"
    assert report["cliffs"]
    assert report["cliffs"][0]["scene_index"] == 1
    assert report["cliffs"][0]["scene_type"] == "bar_chart"
    assert "Merchant fee" in report["cliffs"][0]["excerpt"]

    outliers = rank_media_outliers(
        [
            {"channel": "BigFin", "title": "Normal video A", "views": 10000},
            {"channel": "BigFin", "title": "Normal video B", "views": 12000},
            {"channel": "BigFin", "title": "Normal video C", "views": 11000},
            {"channel": "BigFin", "title": "Normal video D", "views": 13000},
            {"channel": "BigFin", "title": "Why Boeing Lost $20B On One Bolt", "views": 95000},
            {"channel": "TinyChan", "title": "Only two videos", "views": 50000},
            {"channel": "TinyChan", "title": "Not enough", "views": 1000},
        ],
        min_multiple=2.0,
    )
    assert len(outliers["outliers"]) == 1
    assert outliers["outliers"][0]["title"].startswith("Why Boeing Lost")
    assert outliers["outliers"][0]["multiple"] > 7.0
    assert outliers["skipped_thin_channels"] == [{"channel": "TinyChan", "count": 2}]


def test_music_energy_window_finder_skips_quiet_intro() -> None:
    from pipeline.music_fetcher import score_energy_window_offset

    # 10s quiet ambient intro (-42 dB), then energetic beat (-12 dB) for 38s, then quiet tail (-35 dB)
    profile = [-42.0] * 10 + [-12.0] * 38 + [-35.0] * 10
    offset = score_energy_window_offset(profile, window_seconds=36)
    assert 10.0 <= offset <= 12.0

    # Short track shorter than window stays at 0.0
    assert score_energy_window_offset([-20.0] * 20, window_seconds=36) == 0.0


def test_verify_rendered_mp4_catches_bad_and_passes_valid_ffmpeg_clip(tmp_path) -> None:
    import shutil
    import subprocess
    from pipeline.renderer import verify_rendered_mp4

    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        pytest.skip("ffmpeg not available")

    good_mp4 = tmp_path / "good.mp4"
    subprocess.run(
        [
            ffmpeg, "-y", "-v", "error",
            "-f", "lavfi", "-i", "color=c=#2255aa:s=1080x1920:d=2:r=30",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
            str(good_mp4),
        ],
        check=True,
    )
    res_good = verify_rendered_mp4(good_mp4, expected_duration_s=2.0, expected_width=1080, expected_height=1920)
    assert res_good["ok"] is True
    assert res_good["metrics"]["width"] == 1080
    assert res_good["metrics"]["height"] == 1920

    black_mp4 = tmp_path / "black.mp4"
    subprocess.run(
        [
            ffmpeg, "-y", "-v", "error",
            "-f", "lavfi", "-i", "color=c=black:s=1080x1920:d=2:r=30",
            "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
            "-t", "2",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
            str(black_mp4),
        ],
        check=True,
    )
    res_bad = verify_rendered_mp4(
        black_mp4,
        expected_duration_s=2.0,
        expected_width=1080,
        expected_height=1920,
        raise_on_fail=False,
    )
    assert res_bad["ok"] is False
    assert any("silent" in e or "peak too low" in e for e in res_bad["errors"])
    assert any("black/blank" in e for e in res_bad["errors"])


def test_dto_to_blueprint_supports_line_chart_and_document_zoom() -> None:
    from pipeline.script_generator import (
        DocumentZoomPayload,
        GeminiBlueprintDTO,
        GeminiSceneDTO,
        HookSplitPayload,
        LineChartPayload,
        LineChartPointPayload,
        LoopCloserPayload,
        StatCounterPayload,
        _dto_to_blueprint,
    )

    dto = GeminiBlueprintDTO(
        hook_style="shock_metric",
        sub_niche="consumer_economics",
        accent_color="#38BDF8",
        title="Why US Rent Jumped 30% Since 2020",
        description="A source-backed look at CPI shelter inflation vs household wages across American cities.",
        tags=["rent prices", "inflation", "us housing", "consumer math", "american markup"],
        pinned_comment="Will rents cool down or keep climbing in 2027?",
        scenes=[
            GeminiSceneDTO(
                scene_type="hook_split",
                narration="You're paying thirty percent more for the exact same apartment.",
                sfx="hook_hit",
                hook_split=HookSplitPayload(
                    kicker="RENT SHOCK",
                    headline="SAME ROOF, HIGHER BILL",
                    left_label="2020 Rent",
                    left_value="$1,400",
                    right_label="Now",
                    right_value="$1,830",
                ),
            ),
            GeminiSceneDTO(
                scene_type="line_chart",
                narration="Between twenty twenty and twenty twenty-five, average asking rent climbed steadily every year.",
                sfx="tick",
                line_chart=LineChartPayload(
                    chart_title="AVERAGE US RENT CLIMB",
                    points=[
                        LineChartPointPayload(label="2020", value=1400, display_value="$1,400", highlight=False),
                        LineChartPointPayload(label="2022", value=1680, display_value="$1,680", highlight=False),
                        LineChartPointPayload(label="2025", value=1830, display_value="$1,830", highlight=True),
                    ],
                    trend_badge="+30.7% JUMP",
                    footnote="Source: BLS shelter index benchmark",
                ),
            ),
            GeminiSceneDTO(
                scene_type="document_zoom",
                narration="The Bureau of Labor Statistics explicitly noted shelter costs drove the biggest share of inflation.",
                sfx="stamp",
                document_zoom=DocumentZoomPayload(
                    source_header="BLS CPI RELEASE",
                    doc_date="2025",
                    excerpt_before="Among major household indexes,",
                    highlight_text="shelter accounted for over half of the monthly inflation increase",
                    excerpt_after="across metro areas.",
                    stamp_text="CONFIRMED",
                    footnote="US Department of Labor filing",
                ),
            ),
            GeminiSceneDTO(
                scene_type="stat_counter",
                narration="That gap left everyday tenants spending an extra five thousand dollars each year without new space.",
                sfx="pop",
                stat_counter=StatCounterPayload(
                    eyebrow="ANNUAL GAP",
                    number_prefix="$",
                    target_number=5160,
                    number_suffix="",
                    decimals=0,
                    caption="Extra rent paid per year",
                ),
            ),
            GeminiSceneDTO(
                scene_type="loop_closer",
                narration="And that compounding rent floor explains why",
                sfx="whoosh",
                loop_closer=LoopCloserPayload(
                    takeaway_label="CHECK YOUR LEASE",
                    payoff_headline="Renewal Floors Never Reset",
                    loop_prompt="CHECK THE MATH ->",
                ),
            ),
        ],
    )
    bp = _dto_to_blueprint(dto)
    assert [s.scene_type for s in bp.scenes] == [
        "hook_split",
        "line_chart",
        "document_zoom",
        "stat_counter",
        "loop_closer",
    ]
    assert bp.scenes[1].trend_badge == "+30.7% JUMP"
    assert bp.scenes[2].stamp_text == "CONFIRMED"


def test_broll_fallbacks_wikimedia_archive_and_pixabay(tmp_path, monkeypatch) -> None:
    from io import BytesIO
    from PIL import Image
    from pipeline import media_fetcher as mf

    assert mf._is_commercial_safe_license_text("CC BY 4.0") is True
    assert mf._is_commercial_safe_license_text("Public domain") is True
    assert mf._is_commercial_safe_license_text("CC BY-NC 3.0") is False
    assert mf._is_commercial_safe_license_text("CC BY-SA 4.0") is False

    buf = BytesIO()
    Image.new("RGB", (900, 650), (30, 80, 130)).save(buf, format="JPEG")
    jpg_bytes = buf.getvalue()

    class DummyResp:
        def __init__(self, status_code: int, json_data=None, content: bytes = b""):
            self.status_code = status_code
            self._json = json_data
            self.content = content

        def json(self):
            return self._json

    class DummyClient:
        def get(self, url, **kw):
            if "commons.wikimedia.org" in url:
                return DummyResp(
                    200,
                    json_data={
                        "query": {
                            "pages": {
                                "101": {
                                    "title": "File:Restricted.jpg",
                                    "imageinfo": [
                                        {
                                            "mime": "image/jpeg",
                                            "width": 1000,
                                            "height": 800,
                                            "thumburl": "https://upload.example/restricted.jpg",
                                            "extmetadata": {"LicenseShortName": {"value": "CC BY-NC-SA 4.0"}},
                                        }
                                    ],
                                },
                                "102": {
                                    "title": "File:US_Mint_Bills.jpg",
                                    "imageinfo": [
                                        {
                                            "mime": "image/jpeg",
                                            "width": 1000,
                                            "height": 800,
                                            "thumburl": "https://upload.example/ok_bills.jpg",
                                            "extmetadata": {"LicenseShortName": {"value": "Public domain"}},
                                        }
                                    ],
                                },
                            }
                        }
                    },
                )
            if "archive.org/advancedsearch" in url:
                return DummyResp(
                    200,
                    json_data={
                        "response": {
                            "docs": [
                                {
                                    "identifier": "us_archive_bank_1950",
                                    "title": "Historic US Bank Teller",
                                    "licenseurl": "https://creativecommons.org/publicdomain/mark/1.0/",
                                }
                            ]
                        }
                    },
                )
            if "archive.org/metadata" in url:
                return DummyResp(
                    200,
                    json_data={
                        "result": [
                            {"name": "bank_photo.jpg", "size": "90000"},
                        ]
                    },
                )
            return DummyResp(200, content=jpg_bytes)

    used_wm: set[str] = set()
    wm_out = tmp_path / "wm.jpg"
    assert mf._fetch_wikimedia_photo(DummyClient(), "us bills", wm_out, used_wm) is True
    assert "wm:102" in used_wm
    assert "wm:101" not in used_wm
    assert wm_out.exists()

    used_ia: set[str] = set()
    ia_out = tmp_path / "ia.jpg"
    assert mf._fetch_archive_org_photo(DummyClient(), "historic bank", ia_out, used_ia) is True
    assert "ia:us_archive_bank_1950" in used_ia
    assert ia_out.exists()


def test_llm_circuit_breaker_skips_overloaded_models_after_fast_failover(monkeypatch) -> None:
    from types import SimpleNamespace
    from google.genai.errors import ServerError
    import pipeline.script_generator as sg

    sg.reset_llm_circuit_breakers()
    gemini_calls: list[tuple[str, str]] = []

    class DummyModels:
        def __init__(self, tag: str) -> None:
            self.tag = tag

        def generate_content(self, *, model, contents, config):
            gemini_calls.append((self.tag, model))
            if model in {"gemini-3.6-flash", "gemini-3.5-flash"}:
                raise ServerError(503, {"error": {"code": 503, "message": "high demand"}}, None)
            return SimpleNamespace(parsed=sg.TopicSelection(selected_index=0, reason="Fast 2.5 fallback"))

    clients = [SimpleNamespace(models=DummyModels(f"k{i}")) for i in range(1, 7)]
    nim_calls: list[str] = []

    class FakeResp:
        def __init__(self, status_code: int, payload: dict) -> None:
            self.status_code = status_code
            self._payload = payload

        def json(self) -> dict:
            return self._payload

    class FakeHttp:
        def __init__(self, *a, **kw) -> None:
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a) -> bool:
            return False

        def post(self, url, *, headers, json):
            nim_calls.append(json["model"])
            if json["model"] == "minimaxai/minimax-m3.1-flash":
                raise sg.httpx.ReadTimeout("timed out")
            return FakeResp(
                200,
                {"choices": [{"message": {"content": '{"winner_index": 0, "retention_prediction": 9, "reason": "Qwen ok"}'}}]},
            )

    monkeypatch.setattr(sg.httpx, "Client", FakeHttp)
    tok = sg._CIRCUIT_BREAKER_FORCE_CTX.set(True)
    try:
        # Call 1: caps 503 retries on gemini-3.6-flash & 3.5-flash to 2 keys each, then succeeds on 2.5-flash
        res1 = sg._generate_structured(clients[0], "gemini-3.6-flash", "pick1", sg.TopicSelection, 0.1, backup_clients=clients[1:])
        assert res1.reason == "Fast 2.5 fallback"
        assert sum(1 for _, m in gemini_calls if m == "gemini-3.6-flash") == 2
        assert sum(1 for _, m in gemini_calls if m == "gemini-3.5-flash") == 2

        gemini_calls.clear()
        # Call 2: overloaded models are circuit-broken -> skips straight to gemini-2.5-flash
        res2 = sg._generate_structured(clients[0], "gemini-3.6-flash", "pick2", sg.TopicSelection, 0.1, backup_clients=clients[1:])
        assert res2.reason == "Fast 2.5 fallback"
        assert gemini_calls == [("k1", "gemini-2.5-flash")]

        # NVIDIA NIM Call 1: dead minimax hangs once, switches to qwen/qwen4-35b-a3b
        nim1 = sg._nvidia_generate_structured(
            nvidia_keys=["nk-1"],
            primary_model="minimaxai/minimax-m3.1-flash",
            system_prompt="JSON",
            user_prompt="judge",
            schema=sg.HookJudgeVerdict,
        )
        assert nim1 is not None and nim1.reason == "Qwen ok"
        assert nim_calls == ["minimaxai/minimax-m3.1-flash", "qwen/qwen4-35b-a3b"]

        nim_calls.clear()
        # NVIDIA NIM Call 2: dead minimax is skipped -> calls qwen/qwen4-35b-a3b directly
        nim2 = sg._nvidia_generate_structured(
            nvidia_keys=["nk-1"],
            primary_model="minimaxai/minimax-m3.1-flash",
            system_prompt="JSON",
            user_prompt="judge",
            schema=sg.HookJudgeVerdict,
        )
        assert nim2 is not None and nim2.reason == "Qwen ok"
        assert nim_calls == ["qwen/qwen4-35b-a3b"]
    finally:
        sg._CIRCUIT_BREAKER_FORCE_CTX.reset(tok)
        sg.reset_llm_circuit_breakers()


def test_dto_scene_to_dict_guards_str_attribute_collision_and_longform_retries(monkeypatch) -> None:
    import pytest
    from types import SimpleNamespace
    from pipeline import longform as lf
    from pipeline import script_generator as sg

    # Case 1: scene_type collides with a str attribute ('narration'), but one valid payload exists -> recover cleanly
    recoverable = sg.GeminiSceneDTO(
        scene_type="narration",
        narration="Stores bake the extra card swipe fee straight into checkout prices.",
        sfx="pop",
        callout_card=sg.CalloutCardPayload(
            badge="HIDDEN FEE",
            headline="Every Tag Includes Swipe Fees",
            highlight_phrase="Swipe Fees",
            subtext="Cash buyers subsidize rewards cards daily",
        ),
    )
    recovered_dict = sg._dto_scene_to_dict(recoverable)
    assert recovered_dict["scene_type"] == "callout_card"
    assert recovered_dict["headline"] == "Every Tag Includes Swipe Fees"

    # Case 2: scene_type collides with str attributes and has no payload -> raises ValueError (never AttributeError)
    for bad_st in ("narration", "sfx", "scene_type", "broll_query", "__module__"):
        broken = sg.GeminiSceneDTO(
            scene_type=bad_st,
            narration="Broken scene output without payload.",
            sfx="whoosh",
            broll_query="store shelf checkout",
        )
        with pytest.raises(ValueError, match="missing its"):
            sg._dto_scene_to_dict(broken)

    pad_long = " across suburban markets nationwide while billing systems draft accounts automatically without active gym visits each calendar month"
    # Case 3: create_verified_longform_blueprint retries cleanly after ValueError and succeeds on attempt 2
    good_chapters = [
        lf.LongFormChapterDTO(
            chapter_title="1. The $0 Gym Trap",
            scenes=[
                sg.GeminiSceneDTO(
                    scene_type="hook_split",
                    narration="Every January millions of shoppers sign ten-dollar gym memberships they will barely visit all year long.",
                    sfx="hook_hit",
                    hook_split=sg.HookSplitPayload(
                        kicker="GYM MATH",
                        headline="Built For Absent Members",
                        left_label="Active Check-ins",
                        left_value="18%",
                        right_label="Rarely Visit",
                        right_value="82%",
                    ),
                ),
                sg.GeminiSceneDTO(
                    scene_type="stat_counter",
                    narration=f"Nearly eighty percent of active accounts pay every single month without setting foot inside the building{pad_long}.",
                    sfx="pop",
                    stat_counter=sg.StatCounterPayload(
                        eyebrow="ABSENT PAYERS",
                        number_prefix="",
                        target_number=80,
                        number_suffix="%",
                        decimals=0,
                        caption="Members who rarely or never visit monthly",
                    ),
                ),
                sg.GeminiSceneDTO(
                    scene_type="callout_card",
                    narration="So how does a bright purple fitness club afford thousands of prime retail locations on just ten bucks a month while keeping equipment new?",
                    sfx="pop",
                    callout_card=sg.CalloutCardPayload(
                        badge="BIG QUESTION",
                        headline="10 Dollars Covers Rent How",
                        highlight_phrase="Rent And Gear",
                        subtext="Overselling works only when buyers stay home",
                    ),
                ),
            ],
        ),
        lf.LongFormChapterDTO(
            chapter_title="2. Overselling Capacity",
            scenes=[
                sg.GeminiSceneDTO(
                    scene_type="bar_chart",
                    narration=f"You assume every buyer fits inside at six PM, yet clubs sign up six thousand members for three hundred lockers{pad_long}.",
                    sfx="tick",
                    bar_chart=sg.BarChartPayload(
                        chart_title="MEMBERS VS CAPACITY",
                        bars=[
                            sg.BarItemPayload(label="Active Lockers", value=300, display_value="300", highlight=False),
                            sg.BarItemPayload(label="Paying Cards", value=6000, display_value="6,000", highlight=True),
                        ],
                        footnote="Typical suburban club capacity gap",
                    ),
                ),
                sg.GeminiSceneDTO(
                    scene_type="dollar_split",
                    narration=f"Out of each ten-dollar monthly charge, absent payers fund nearly eighty percent of equipment leases and storefront rent{pad_long}.",
                    sfx="cash",
                    dollar_split=sg.DollarSplitPayload(
                        split_title="WHERE $10 GOES",
                        total_bill="$10.00/mo",
                        segments=[
                            sg.DollarSplitSegmentPayload(label="Absent Float", share_pct=80.0, display_amount="$8.00", highlight=True),
                            sg.DollarSplitSegmentPayload(label="Active Visits", share_pct=20.0, display_amount="$2.00", highlight=False),
                        ],
                        footnote="Breakage pays for active members",
                    ),
                ),
                sg.GeminiSceneDTO(
                    scene_type="flow_diagram",
                    narration=f"Wait—if members know they rarely go, why don't millions simply tap cancel inside their phone app right away?",
                    sfx="whoosh",
                    flow_diagram=sg.FlowDiagramPayload(
                        diagram_title="THE FRICTION LOOP",
                        steps=[
                            sg.FlowStepPayload(title="Low Stake", detail="$10 feels harmless monthly"),
                            sg.FlowStepPayload(title="Desk Rule", detail="In-person cancel required"),
                            sg.FlowStepPayload(title="Auto Renew", detail="ACH drafts keep billing"),
                        ],
                    ),
                ),
            ],
        ),
        lf.LongFormChapterDTO(
            chapter_title="3. Cancellation Friction",
            scenes=[
                sg.GeminiSceneDTO(
                    scene_type="comparison_table",
                    narration=f"Signing up takes under sixty seconds online, whereas canceling often demands certified mail or standing at the front counter{pad_long}.",
                    sfx="tick",
                    comparison_table=sg.ComparisonTablePayload(
                        table_title="SIGNUP VS CANCEL",
                        left_header="Join Online",
                        right_header="Cancel",
                        rows=[
                            sg.ComparisonRowPayload(feature="Time", left_value="60 sec", right_value="In person", winner="left"),
                            sg.ComparisonRowPayload(feature="Payment", left_value="ACH Bank", right_value="Notice Req", winner="left"),
                        ],
                    ),
                ),
                sg.GeminiSceneDTO(
                    scene_type="dot_grid",
                    narration=f"Because a single missed month costs barely two cups of coffee, forty-two percent keep paying out of pure guilt{pad_long}.",
                    sfx="pop",
                    dot_grid=sg.DotGridPayload(
                        grid_title="GUILT RETENTION SHARE",
                        highlighted_count=42,
                        extra_count=0,
                        stat_headline="42% Inactive",
                        stat_label="Still billed monthly via ACH",
                        subtext="Low ticket price numbs cancellation urgency",
                    ),
                ),
                sg.GeminiSceneDTO(
                    scene_type="timeline_stack",
                    narration=f"Even Federal Trade Commission click-to-cancel rules targeted that exact billing gap across nationwide gym chains{pad_long}.",
                    sfx="tick",
                    timeline_stack=sg.TimelineStackPayload(
                        timeline_title="BILLING SCRUTINY",
                        events=[
                            sg.TimelineEventPayload(year="2010s", event="Low-Cost Boom", detail="ACH billing replaced annual contracts"),
                            sg.TimelineEventPayload(year="2024", event="FTC Rule Push", detail="Targeted in-person cancel rules"),
                            sg.TimelineEventPayload(year="Today", event="Breakage Model", detail="Absent fees still drive scale"),
                        ],
                    ),
                ),
            ],
        ),
        lf.LongFormChapterDTO(
            chapter_title="4. What Keeps Doors Open",
            scenes=[
                sg.GeminiSceneDTO(
                    scene_type="receipt_breakdown",
                    narration=f"Add that fifty-nine-dollar annual fee onto ten bucks a month and unused accounts still net huge yearly margin{pad_long}.",
                    sfx="stamp",
                    receipt_breakdown=sg.ReceiptBreakdownPayload(
                        receipt_title="ANNUAL BILL CHECK",
                        items=[
                            sg.ReceiptLineItemPayload(label="12x $10 Monthly", amount="$120", highlight=False, tag="BASE"),
                            sg.ReceiptLineItemPayload(label="Annual Club Fee", amount="$59", highlight=True, tag="AUTO FEE"),
                        ],
                        total_label="Quiet Cost",
                        total_value="$179/yr",
                        stamp_text="BREAKAGE PROFIT",
                    ),
                ),
                sg.GeminiSceneDTO(
                    scene_type="loop_closer",
                    narration="That ten-dollar membership only stays cheap because millions of absent subscribers quietly subsidize every barbell on the floor.",
                    sfx="whoosh",
                    loop_closer=sg.LoopCloserPayload(
                        takeaway_label="SUBSIDY REALITY",
                        payoff_headline="Absent Members Fund The Gym Floor",
                        loop_prompt="CHECK YOUR STATEMENT ->",
                    ),
                ),
            ],
        ),
    ]
    bad_first = lf.LongFormBlueprintDTO(
        hook_style="contrarian_myth",
        sub_niche="consumer_economics",
        accent_color="#22C55E",
        title="The 2,900 Gyms Built For Absent Members",
        description="A source-backed breakdown of how low-cost US gyms rely on inactive memberships to cover rent and equipment.",
        tags=["gym business model", "hidden fees", "planet fitness", "consumer economics", "subscription trap"],
        pinned_comment="Would you keep a $10 gym plan or cancel today?",
        thumbnail_stat="82%",
        thumbnail_hook="ABSENT PAYERS",
        chapters=[
            lf.LongFormChapterDTO(
                chapter_title="1. Broken Scene",
                scenes=[
                    sg.GeminiSceneDTO(scene_type="narration", narration="Broken first draft scene.", sfx="sfx"),
                ],
            )
        ],
    )
    good_second = lf.LongFormBlueprintDTO(
        hook_style="contrarian_myth",
        sub_niche="consumer_economics",
        accent_color="#22C55E",
        title="The 2,900 Gyms Built For Absent Members",
        description="A source-backed breakdown of how low-cost US gyms rely on inactive memberships to cover rent and equipment.",
        tags=["gym business model", "hidden fees", "planet fitness", "consumer economics", "subscription trap"],
        pinned_comment="Would you keep a $10 gym plan or cancel today?",
        thumbnail_stat="82%",
        thumbnail_hook="ABSENT PAYERS",
        chapters=good_chapters,
    )

    draft_calls = {"n": 0}

    def fake_gen(client, model, contents, schema, temperature, *, backup_clients=None):
        if schema is lf.LongFormBlueprintDTO:
            draft_calls["n"] += 1
            return bad_first if draft_calls["n"] == 1 else good_second
        return sg.GeminiCriticDTO(approved=True, factual_score=9, retention_score=9, policy_safe=True, reasons=[])

    monkeypatch.setattr(lf, "_generate_structured", fake_gen)
    monkeypatch.setattr(lf, "_generate_winning_hook", lambda **kw: None)
    monkeypatch.setattr(lf, "_apply_nvidia_cross_critic", lambda **kw: kw["verdict"])

    topic = TopicCandidate(
        slug="gym-breakage",
        title="Why Budget Gyms Need Members Who Never Show Up",
        source_name="US Business Case Bank",
        source_url="https://www.ftc.gov/",
        summary="Low-cost US gyms price memberships at $10 knowing most buyers rarely visit.",
    )
    _, bp, verdict = lf.create_verified_longform_blueprint(
        api_key="dummy-key",
        model="gemini-2.5-flash",
        candidates=[topic],
        weights={},
        max_attempts=3,
        max_topic_fallbacks=1,
    )
    assert draft_calls["n"] == 2
    assert verdict.approved is True
    assert len(bp.scenes) == 11


def test_dto_clamps_dot_grid_and_array_bounds_plus_topic_filters() -> None:
    from pipeline import script_generator as sg

    oversized_dot = sg.GeminiSceneDTO(
        scene_type="dot_grid",
        narration="Costs jumped past one hundred percent across nearly every household utility bill nationwide.",
        sfx="pop",
        dot_grid=sg.DotGridPayload(
            grid_title="SURGE SHARE",
            highlighted_count=100,
            extra_count=35,
            stat_headline="135%",
            stat_label="Cost surge vs baseline",
            subtext="Clamped safely to grid display limits",
        ),
    )
    dot_out = sg._dto_scene_to_dict(oversized_dot)
    assert dot_out["highlighted_count"] == 100
    assert dot_out["extra_count"] == 20

    oversized_split = sg.GeminiSceneDTO(
        scene_type="dollar_split",
        narration="Every charge splits across network fees and store margin at checkout.",
        sfx="cash",
        dollar_split=sg.DollarSplitPayload(
            split_title="FEE SPLIT",
            total_bill="$100",
            segments=[
                sg.DollarSplitSegmentPayload(label="Core Cost", share_pct=110.0, display_amount="$110", highlight=True),
                sg.DollarSplitSegmentPayload(label="Tiny Cut", share_pct=0.0, display_amount="$0", highlight=False),
                sg.DollarSplitSegmentPayload(label="Fee 3", share_pct=5.0, display_amount="$5", highlight=False),
                sg.DollarSplitSegmentPayload(label="Fee 4", share_pct=5.0, display_amount="$5", highlight=False),
                sg.DollarSplitSegmentPayload(label="Extra 5", share_pct=5.0, display_amount="$5", highlight=False),
            ],
            footnote="Clamps to 4 segments and valid pct range",
        ),
    )
    split_out = sg._dto_scene_to_dict(oversized_split)
    assert len(split_out["segments"]) == 4
    assert split_out["segments"][0]["share_pct"] == 100.0
    assert split_out["segments"][1]["share_pct"] == 0.5

    fb = sg._format_validation_feedback(
        ValueError("1 validation error for LongFormBlueprint\n  Value error, Long-form narration word count 155 outside 280-980 [type=value_error, input_value={'huge': 1}]"),
        is_longform=True,
    )
    assert "input_value" not in fb
    assert "EXPAND EVERY SCENE" in fb

    good_consumer = TopicCandidate(
        slug="extended-warranty",
        title="Why Cashiers Always Push the $40 Extended Protection Plan",
        source_name="US Business Case Bank",
        source_url="https://www.ftc.gov/",
        summary="Retailers keep roughly 50% of extended warranty premiums as pure profit.",
    )
    moneyist = TopicCandidate(
        slug="moneyist-son",
        title="My son will receive $300,000 from a lawsuit — the Moneyist explains",
        source_name="MarketWatch Top",
        source_url="https://example.com/m",
        summary="How should we protect this money for my son?",
    )
    disaster = TopicCandidate(
        slug="quake-us",
        title="For residents living in the US, June's earthquakes still reverberate",
        source_name="NPR",
        source_url="https://example.com/q",
        summary="Families recount how the earthquake shook homes.",
    )
    assert score_us_money_appeal(good_consumer) > score_us_money_appeal(moneyist)
    assert score_us_money_appeal(good_consumer) > score_us_money_appeal(disaster)


def test_longform_allows_280_plus_char_middle_scenes_while_shorts_enforce_caps(monkeypatch) -> None:
    import pytest
    from pipeline import longform as lf
    from pipeline import main as pm
    from pipeline import script_generator as sg
    from pipeline.models import LongFormBlueprint, ShortBlueprint

    long_scene_text = (
        "When everyday American families compare a flat monthly bill against the real cumulative checkout cost "
        "over twelve months of silent fees, the retail company pockets far more margin from renewal friction than "
        "any shopper expects from the front sticker price on the store wall."
    )
    assert 265 < len(long_scene_text) <= 420

    # ShortBlueprint must still reject >260 char middle scenes
    short_raw = pm._demo_blueprint().model_dump()
    short_raw["scenes"][1]["narration"] = long_scene_text
    with pytest.raises(Exception, match="Shorts cap"):
        ShortBlueprint.model_validate(short_raw)

    # LongFormBlueprint validates cleanly with 275-char middle scenes (above old 260-char trap)
    lf_bp = LongFormBlueprint.model_validate(
        {
            "hook_style": "contrarian_myth",
            "sub_niche": "consumer_economics",
            "accent_color": "#22C55E",
            "title": "Why Retail Protection Plans Profit When You Forget",
            "description": "Breaking down why store protection plans quietly outperform hardware profits for US electronics retailers.",
            "tags": ["extended warranty", "retail margin", "consumer economics", "checkout markup", "american markup"],
            "pinned_comment": "Do you ever buy the extended protection plan at checkout?",
            "chapters": [
                {
                    "chapter_title": "1. The Checkout Question",
                    "scenes": [
                        {
                            "scene_type": "hook_split",
                            "kicker": "CHECKOUT MATH",
                            "headline": "Half The Price Stays Profit",
                            "left_label": "Hardware",
                            "left_value": "5% Margin",
                            "right_label": "Warranty",
                            "right_value": "50%+ Margin",
                            "narration": "Every time a cashier asks you to add forty-dollar coverage, the store earns more from the plan than the gadget.",
                        },
                        {
                            "scene_type": "stat_counter",
                            "eyebrow": "PURE MARGIN",
                            "number_prefix": "",
                            "target_number": 50,
                            "number_suffix": "%+",
                            "decimals": 0,
                            "caption": "Share of protection premiums retained by retailers",
                            "narration": long_scene_text,
                        },
                    ],
                },
                {
                    "chapter_title": "2. Failure Rate Reality",
                    "scenes": [
                        {
                            "scene_type": "bar_chart",
                            "chart_title": "2-YEAR DEFECT VS FEAR",
                            "bars": [
                                {"label": "Early Defect", "value": 8, "display_value": "8%", "highlight": False},
                                {"label": "Claim Paid", "value": 4, "display_value": "4%", "highlight": True},
                            ],
                            "footnote": "Most failures happen after coverage expires",
                            "narration": long_scene_text,
                        },
                        {
                            "scene_type": "flow_diagram",
                            "diagram_title": "WARRANTY PROFIT ENGINE",
                            "steps": [
                                {"title": "Checkout Fear", "detail": "Buyers overpay for worst-case risk"},
                                {"title": "Redemption Friction", "detail": "Receipt & claim steps deter payouts"},
                                {"title": "Store Split", "detail": "Retailer keeps unused premium pool"},
                            ],
                            "narration": long_scene_text,
                        },
                        {
                            "scene_type": "comparison_table",
                            "table_title": "HARDWARE VS PROTECTION",
                            "left_header": "Laptop",
                            "right_header": "Plan",
                            "rows": [
                                {"feature": "Gross Margin", "left_value": "8%", "right_value": "55%", "winner": "right"},
                                {"feature": "Inventory", "left_value": "Heavy", "right_value": "Zero", "winner": "right"},
                            ],
                            "narration": long_scene_text,
                        },
                    ],
                },
                {
                    "chapter_title": "3. Who Actually Wins",
                    "scenes": [
                        {
                            "scene_type": "dollar_split",
                            "split_title": "WHERE YOUR $40 PLAN GOES",
                            "total_bill": "$40.00",
                            "segments": [
                                {"label": "Retailer Cut", "share_pct": 55, "display_amount": "$22.00", "highlight": True},
                                {"label": "Admin & Claims", "share_pct": 45, "display_amount": "$18.00", "highlight": False},
                            ],
                            "footnote": "Breakage turns low claim rates into store profit",
                            "narration": long_scene_text,
                        },
                        {
                            "scene_type": "dot_grid",
                            "grid_title": "UNUSED PLANS",
                            "highlighted_count": 78,
                            "extra_count": 0,
                            "stat_headline": "78% Unclaimed",
                            "stat_label": "Plans never claimed on time",
                            "subtext": "Retailers price policies around short replacement cycles",
                            "narration": long_scene_text,
                        },
                        {
                            "scene_type": "receipt_breakdown",
                            "receipt_title": "CHECKOUT TOTAL",
                            "items": [
                                {"label": "TV Hardware", "amount": "$500", "highlight": False, "tag": "LOW MARGIN"},
                                {"label": "2-Yr Plan", "amount": "$75", "highlight": True, "tag": "HIGH MARGIN"},
                            ],
                            "total_label": "Margin Boost",
                            "total_value": "+$40 Net",
                            "stamp_text": "PROFIT DRIVER",
                            "narration": long_scene_text,
                        },
                    ],
                },
                {
                    "chapter_title": "4. Smarter Alternative",
                    "scenes": [
                        {
                            "scene_type": "timeline_stack",
                            "timeline_title": "WARRANTY TIMELINE",
                            "events": [
                                {"year": "Year 1", "event": "Maker Coverage", "detail": "Already free from brand"},
                                {"year": "Year 2", "event": "Overlap Window", "detail": "Duplicate coverage expires"},
                                {"year": "Year 3+", "event": "Wear & Tear", "detail": "Most claims denied anyway"},
                            ],
                            "narration": long_scene_text,
                        },
                        {
                            "scene_type": "loop_closer",
                            "takeaway_label": "CHECKOUT REALITY",
                            "payoff_headline": "Extended Plans Fund Retail Discounts",
                            "loop_prompt": "SKIP THE UPSELL ->",
                            "narration": "Once you realize how much duplicate Year One overlap sits inside that fee, declining the counter upsell protects your wallet every trip.",
                        },
                    ],
                },
            ],
        }
    )
    assert len(lf_bp.scenes) == 10
    assert sum(len(s.narration.split()) for s in lf_bp.scenes) >= 350

    # Validation-only failures must NOT poison good topics via on_topic_rejected
    rejected_slugs: list[str] = []
    short_dto = lf.LongFormBlueprintDTO(
        hook_style="contrarian_myth",
        sub_niche="consumer_economics",
        accent_color="#22C55E",
        title="Bad Short Draft",
        description="Too short.",
        tags=["a", "b", "c", "d", "e"],
        pinned_comment="Question?",
        chapters=[
            lf.LongFormChapterDTO(
                chapter_title="1. Too Short",
                scenes=[sg.GeminiSceneDTO(scene_type="hook_split", narration="Way too short.", sfx="hook_hit", hook_split=sg.HookSplitPayload(kicker="A", headline="B", left_label="C", left_value="1", right_label="D", right_value="2"))],
            )
        ],
    )
    monkeypatch.setattr(lf, "_generate_structured", lambda *a, **kw: short_dto)
    monkeypatch.setattr(lf, "_generate_winning_hook", lambda **kw: None)
    t1 = TopicCandidate(slug="good-evergreen-1", title="Topic One", source_name="FTC", source_url="https://www.ftc.gov/", summary="Real business breakdown summary.")
    t2 = TopicCandidate(slug="good-evergreen-2", title="Topic Two", source_name="CFPB", source_url="https://www.consumerfinance.gov/", summary="Real fintech breakdown summary.")
    with pytest.raises(Exception):
        lf.create_verified_longform_blueprint(
            api_key="dummy-key",
            model="gemini-2.5-flash",
            candidates=[t1, t2],
            weights={},
            max_attempts=1,
            max_topic_fallbacks=2,
            on_topic_rejected=lambda cand, r: rejected_slugs.append(cand.slug),
        )
    assert rejected_slugs == []


def test_telegram_multi_recipient_broadcast_file_id_reuse_and_isolation(tmp_path, monkeypatch) -> None:
    import pipeline.config as cfg
    import pipeline.telegram_notifier as tn
    from pipeline.community_polls import CommunityPollPayload
    from pipeline.main import _demo_blueprint

    monkeypatch.setenv("TELEGRAM_CHAT_ID", "5184285124")
    monkeypatch.setenv("TELEGRAM_EXTRA_CHAT_IDS", "1903435221, 5184285124, 1903435221")
    loaded = cfg.load_settings()
    assert loaded.telegram_chat_id == "5184285124"
    assert loaded.telegram_extra_chat_ids == ("1903435221",)

    mp4_path = tmp_path / "preview.mp4"
    mp4_path.write_bytes(b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 256)
    cover_path = tmp_path / "cover.jpg"
    cover_path.write_bytes(b"\xff\xd8\xff\xe0" + b"\x00" * 64)
    bp = _demo_blueprint()

    posts: list[dict] = []

    class _FakeResp:
        def __init__(self, payload: dict, status_code: int = 200) -> None:
            self._payload = payload
            self.status_code = status_code

        def json(self) -> dict:
            return self._payload

        def raise_for_status(self) -> None:
            if self.status_code >= 400:
                raise tn.httpx.HTTPStatusError("err", request=None, response=None)  # type: ignore[arg-type]

    class _FakeClient:
        def __init__(self, *args, **kwargs) -> None:
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args) -> bool:
            return False

        def post(self, url: str, **kwargs):
            posts.append({"url": url, **kwargs})
            target_chat = (kwargs.get("data") or kwargs.get("json") or {}).get("chat_id")
            if target_chat == "bad-chat":
                return _FakeResp({}, status_code=403)
            if url.endswith("/sendVideo") and "files" in kwargs:
                return _FakeResp({"ok": True, "result": {"video": {"file_id": "vid_file_cached"}}})
            if url.endswith("/sendPhoto") and "files" in kwargs:
                return _FakeResp({"ok": True, "result": {"photo": [{"file_id": "ph_sm"}, {"file_id": "ph_cached"}]}})
            return _FakeResp({"ok": True, "result": {}})

    monkeypatch.setattr(tn.httpx, "Client", _FakeClient)

    tn.send_short_preview(
        bot_token="bot-token",
        chat_id="5184285124",
        extra_chat_ids=("1903435221",),
        mp4_path=mp4_path,
        blueprint=bp,
        youtube_video_id=None,
        duration_seconds=27.3,
        source_url="https://example.com",
        publish_status="rendered",
        thumb_path=cover_path,
    )

    video_calls = [p for p in posts if p["url"].endswith("/sendVideo")]
    assert [c["data"]["chat_id"] for c in video_calls] == ["5184285124", "1903435221"]
    assert "files" in video_calls[0]
    assert "files" not in video_calls[1] and video_calls[1]["data"]["video"] == "vid_file_cached"

    photo_calls = [p for p in posts if p["url"].endswith("/sendPhoto")]
    assert [c["data"]["chat_id"] for c in photo_calls] == ["5184285124", "1903435221"]
    assert "files" in photo_calls[0]
    assert "files" not in photo_calls[1] and photo_calls[1]["data"]["photo"] == "ph_cached"

    # Recipient isolation: bad first recipient must not block second recipient
    posts.clear()
    pack = CommunityPollPayload(
        poll_question="Who pays the 3% rewards fee?",
        poll_options=["Everyone", "Banks only", "Visa", "Nobody"],
        poll_follow_up_reply="Built into prices.",
        image_post_caption="Merchants pass interchange fees to every checkout buyer.",
        best_post_window="4:00 PM EST",
    )
    tn.send_community_pack(
        bot_token="bot-token",
        chat_id="bad-chat",
        extra_chat_ids=("1903435221",),
        pack=pack,
    )
    delivered_chats = {
        (p.get("json") or {}).get("chat_id")
        for p in posts
        if p["url"].endswith("/sendMessage")
    }
    assert "1903435221" in delivered_chats


def test_zackd_visual_resolver_dto_and_xray_sfx(tmp_path) -> None:
    import soundfile as sf
    from pipeline.discovery import EVERGREEN_BANK
    from pipeline.main import _apply_zackd_props, _demo_blueprint
    from pipeline.models import (
        RemotionProps,
        RenderedSceneProps,
        _ZACKD_ALL_ENVIRONMENTS,
        _ZACKD_ALL_RIGS,
        _ZACKD_EVERGREEN_SPECS,
        _ZACKD_VALID_MODES,
        _ZACKD_VALID_RIGS,
        resolve_topic_rig_pool,
        resolve_zackd_visual_spec,
    )
    from pipeline.script_generator import _resolve_zackd_fields
    from scripts.generate_audio_assets import make_xray_scan

    assert len(_ZACKD_VALID_RIGS) == 6
    assert len(_ZACKD_ALL_RIGS) == 17
    assert "custom_diorama" in _ZACKD_ALL_RIGS
    assert len(_ZACKD_ALL_ENVIRONMENTS) == 12
    assert {
        "tax_match_vault",
        "housing_deed_model",
        "utility_grid_meter",
        "vehicle_dealer_lift",
    } <= _ZACKD_ALL_RIGS
    assert {"treasury_audit_room", "suburban_street_plot"} <= _ZACKD_ALL_ENVIRONMENTS
    assert _ZACKD_VALID_RIGS == {
        "card_terminal",
        "receipt_printer",
        "shrink_package",
        "ai_chip_server",
        "subscription_vault",
        "money_flow_scale",
    }

    bank_slugs = {t.slug for t in EVERGREEN_BANK}
    assert bank_slugs == set(_ZACKD_EVERGREEN_SPECS.keys())
    assert len(bank_slugs) == 32
    seen_rigs: set[str] = set()
    seen_modes: set[str] = set()
    for t in EVERGREEN_BANK:
        spec = resolve_zackd_visual_spec(t.title, slug=t.slug)
        assert spec["visual_mode"] in _ZACKD_VALID_MODES
        assert spec["visual_rig"] in _ZACKD_VALID_RIGS
        assert spec["xray_focus"]
        assert len(spec["xray_focus"]) <= 64
        assert "\u2014" not in spec["xray_focus"]
        assert "\u2013" not in spec["xray_focus"]
        seen_rigs.add(spec["visual_rig"])
        seen_modes.add(spec["visual_mode"])
    assert seen_rigs == _ZACKD_VALID_RIGS
    assert seen_modes == _ZACKD_VALID_MODES

    assert resolve_zackd_visual_spec("Cereal Boxes Shrink 12% While Price Stays $6")["visual_rig"] == "shrink_package"
    assert resolve_zackd_visual_spec("Why Chip Bags Keep Getting Lighter")["visual_rig"] == "shrink_package"
    assert resolve_zackd_visual_spec("Delta Carry-On Baggage Fees Jump")["visual_rig"] == "money_flow_scale"
    assert resolve_zackd_visual_spec("Nvidia H200 Chip Margins Hit 75%")["visual_rig"] == "ai_chip_server"
    assert resolve_zackd_visual_spec("Obscure Widget Economics", sub_niche="fintech_and_cards")["visual_rig"] == "card_terminal"
    assert resolve_zackd_visual_spec("Obscure Widget Economics", sub_niche="ai_business_models")["visual_rig"] == "ai_chip_server"
    assert resolve_zackd_visual_spec("Obscure Widget Economics", hook_style="costly_mistake")["visual_rig"] == "receipt_printer"

    clamped = _resolve_zackd_fields(
        "invalid_mode",
        "nonexistent_rig",
        "5\u201315% hidden fee \u2014 inside",
        title="Why Printers Lock $3,000 Ink Cartridges",
    )
    assert clamped["visual_mode"] == "macro_object"
    assert clamped["visual_rig"] == "shrink_package"
    assert clamped["xray_focus"] == "5 to 15% hidden fee inside"
    assert "\u2014" not in clamped["xray_focus"]
    assert "\u2013" not in clamped["xray_focus"]

    fallback = _resolve_zackd_fields(None, None, "", title="Why Printers Lock $3,000 Ink Cartridges")
    assert fallback["visual_rig"] == "shrink_package"
    assert fallback["xray_focus"] == "locked refill margin"

    demo_bp = _demo_blueprint()
    assert demo_bp.visual_mode == "macro_object"
    assert demo_bp.visual_rig == "custom_diorama"
    assert demo_bp.xray_focus == "3% hidden swipe toll"
    assert demo_bp.scenes[1].sfx == "xray_scan"
    assert len(demo_bp.scenes) == 7
    assert len({sc.custom_3d_scene.parts[0].part for sc in demo_bp.scenes if sc.custom_3d_scene}) == 7

    # Specialist-rig fintech blueprint copy preserving full legacy 16-rig choreography test coverage
    bp = demo_bp.model_copy(
        update={
            "visual_rig": "card_terminal",
            "scenes": [
                sc.model_copy(
                    update={
                        "visual_rig": spec_rig,
                        "custom_3d_scene": None,
                    }
                )
                for sc, spec_rig in zip(
                    demo_bp.scenes,
                    (
                        "card_terminal",
                        "receipt_printer",
                        "money_flow_scale",
                        "subscription_vault",
                        "filing_ledger_press",
                        "stock_ticker_tower",
                        "shipping_container",
                    ),
                )
            ],
        }
    )
    assert bp.visual_mode == "macro_object"
    assert bp.visual_rig == "card_terminal"
    assert bp.xray_focus == "3% hidden swipe toll"
    assert bp.scenes[1].sfx == "xray_scan"
    assert len(bp.scenes) == 7

    base_props = RemotionProps(
        runId="zackd-test",
        fps=30,
        totalDurationInFrames=270,
        accentColor="#22C55E",
        seriesBadge="AMERICAN MARKUP",
        musicFile="sfx/ambient_pulse.wav",
        scenes=[
            RenderedSceneProps(
                scene_type=s.scene_type,
                durationInFrames=90,
                startFrame=i * 90,
                audioFile=f"render_audio/scene_{i}.wav",
                sfx=s.sfx,
                captions=[],
                data=s.model_dump(exclude={"scene_type", "sfx"}),
            )
            for i, s in enumerate(bp.scenes[:3])
        ],
    )
    upgraded = _apply_zackd_props(
        base_props, bp, topic_slug="evergreen-credit-card-interchange-fees"
    )
    assert upgraded.visualStyle == "zackd_editorial"
    assert upgraded.visualMode == "macro_object"
    assert upgraded.visualRig == "card_terminal"
    assert upgraded.xrayFocus == "3% hidden swipe toll"
    assert [s.cameraBeat for s in upgraded.scenes] == ["establishing", "xray", "aftermath"]
    assert upgraded.scenes[0].visualRig == "card_terminal"
    assert upgraded.scenes[1].visualRig == "receipt_printer"
    assert upgraded.scenes[1].environmentId == "subscription_office"
    assert upgraded.scenes[2].visualMode == "clay_cartoon"
    assert upgraded.scenes[2].visualRig != upgraded.scenes[1].visualRig
    assert upgraded.scenes[0].calloutMetric == "+3% TOLL"

    full_props = RemotionProps(
        runId="zackd-multiscene-7",
        fps=30,
        totalDurationInFrames=len(bp.scenes) * 90,
        accentColor="#22C55E",
        seriesBadge="AMERICAN MARKUP",
        musicFile="sfx/ambient_pulse.wav",
        scenes=[
            RenderedSceneProps(
                scene_type=s.scene_type,
                durationInFrames=90,
                startFrame=i * 90,
                audioFile=f"render_audio/scene_{i}.wav",
                sfx=s.sfx,
                captions=[],
                data=s.model_dump(exclude={"scene_type", "sfx"}),
            )
            for i, s in enumerate(bp.scenes)
        ],
    )
    multi = _apply_zackd_props(
        full_props, bp, topic_slug="evergreen-credit-card-interchange-fees"
    )
    assert len(multi.scenes) == 7
    assert multi.visualStyle == "zackd_editorial"
    assert [s.cameraBeat for s in multi.scenes] == [
        "establishing",
        "xray",
        "result",
        "result",
        "result",
        "result",
        "aftermath",
    ]
    fintech_pool = set(
        resolve_topic_rig_pool(bp.title, slug="evergreen-credit-card-interchange-fees", sub_niche=bp.sub_niche)
    )
    assert fintech_pool == {
        "card_terminal",
        "receipt_printer",
        "money_flow_scale",
        "subscription_vault",
        "filing_ledger_press",
        "stock_ticker_tower",
    }
    assert [s.visualRig for s in multi.scenes[:4]] == [
        "card_terminal",
        "receipt_printer",
        "money_flow_scale",
        "subscription_vault",
    ]
    assert len({s.visualRig for s in multi.scenes}) == len(multi.scenes)
    assert {s.visualRig for s in multi.scenes[:6]} == fintech_pool
    assert [s.environmentId for s in multi.scenes[:4]] == [
        "retail_checkout",
        "subscription_office",
        "warehouse_scale_bay",
        "bank_vault_desk",
    ]
    assert len({s.environmentId for s in multi.scenes[:6]}) >= 5
    assert all(s.environmentId in _ZACKD_ALL_ENVIRONMENTS for s in multi.scenes)
    for idx in range(1, len(multi.scenes)):
        assert multi.scenes[idx].visualRig != multi.scenes[idx - 1].visualRig
        assert (multi.scenes[idx].visualRig, multi.scenes[idx].cameraFraming) != (
            multi.scenes[idx - 1].visualRig,
            multi.scenes[idx - 1].cameraFraming,
        )
    assert multi.scenes[6].visualMode == "clay_cartoon"
    assert multi.scenes[6].environmentId == "retail_checkout"
    assert multi.scenes[6].sfx == "whoosh"
    assert multi.scenes[6].visualRig != multi.scenes[5].visualRig
    assert all(s.visualRig in _ZACKD_ALL_RIGS for s in multi.scenes)

    # Also verify receipt_breakdown in middle scenes routes to receipt_printer
    receipt_mid_bp = bp.model_copy(
        update={
            "scenes": [
                bp.scenes[0],
                bp.scenes[2],
                bp.scenes[1],
                bp.scenes[6],
            ]
        }
    )
    receipt_mid_props = RemotionProps(
        runId="zackd-receipt-mid",
        fps=30,
        totalDurationInFrames=360,
        accentColor="#22C55E",
        seriesBadge="AMERICAN MARKUP",
        musicFile="sfx/ambient_pulse.wav",
        scenes=[
            RenderedSceneProps(
                scene_type=s.scene_type,
                durationInFrames=90,
                startFrame=i * 90,
                audioFile=f"render_audio/scene_{i}.wav",
                sfx=s.sfx,
                captions=[],
                data=s.model_dump(exclude={"scene_type", "sfx"}),
            )
            for i, s in enumerate(receipt_mid_bp.scenes)
        ],
    )
    routed_mid = _apply_zackd_props(
        receipt_mid_props, receipt_mid_bp, topic_slug="evergreen-credit-card-interchange-fees"
    )
    assert routed_mid.scenes[2].visualRig == "receipt_printer"

    xray_wav = tmp_path / "xray_scan.wav"
    make_xray_scan(xray_wav)
    assert xray_wav.exists()
    info = sf.info(str(xray_wav))
    assert info.samplerate == 44100
    assert info.channels == 2
    assert info.duration > 0.25


def test_zackd_non_repeating_middle_rigs_environments_shot_beats_and_foley() -> None:
    from pipeline.longform import LongFormBlueprintDTO, LongFormChapterDTO, _dto_to_longform_blueprint
    from pipeline.main import _apply_zackd_props, _demo_blueprint, _route_middle_scene_visual
    from pipeline.models import (
        RemotionProps,
        RenderedSceneProps,
        _ZACKD_ALL_ENVIRONMENTS,
        _ZACKD_ALL_RIGS,
        _ZACKD_VALID_CUTAWAYS,
        _ZACKD_VALID_ENVIRONMENTS,
        _ZACKD_VALID_RIGS,
        resolve_topic_rig_pool,
    )
    from pipeline.script_generator import (
        DollarSplitPayload,
        DollarSplitSegmentPayload,
        FlowDiagramPayload,
        FlowStepPayload,
        GeminiBlueprintDTO,
        GeminiSceneDTO,
        HookSplitPayload,
        LoopCloserPayload,
        ReceiptBreakdownPayload,
        ReceiptLineItemPayload,
        StatCounterPayload,
        VALID_SFX,
        _dto_scene_to_dict,
        _dto_to_blueprint,
        _resolve_zackd_fields,
    )

    # (a) Non-repeating consecutive middle visualRig guarantee across repeated scene_types & niches
    for niche in ("fintech_and_cards", "consumer_economics", "ai_business_models", "us_business_money"):
        primary_rig = "ai_chip_server" if niche == "ai_business_models" else "card_terminal"
        prev_rig = primary_rig
        used: list[str] = []
        seq = ["dollar_split", "bar_chart", "line_chart", "dollar_split", "flow_diagram", "dot_grid"]
        routed_rigs: list[str] = []
        for idx, st in enumerate(seq):
            avoid_next = primary_rig if idx == len(seq) - 1 else None
            _mode, rig = _route_middle_scene_visual(
                st,
                primary_mode="macro_object",
                primary_rig=primary_rig,
                prev_rig=prev_rig,
                sub_niche=niche,
                used_middle_rigs=used,
                avoid_next_rig=avoid_next,
            )
            assert rig in _ZACKD_ALL_RIGS
            assert rig != prev_rig, f"Duplicate consecutive rig {rig} in niche={niche} at idx={idx}"
            if avoid_next is not None:
                assert rig != avoid_next
            routed_rigs.append(rig)
            used.append(rig)
            prev_rig = rig
        # Rotates broadly across the 12-rig catalog instead of getting stuck on one silhouette
        assert len(set(routed_rigs)) >= 5

    # Explicit duplicate visual_rig overrides in middle scenes must still be broken cleanly
    raw_demo = _demo_blueprint()
    bp = raw_demo.model_copy(
        update={
            "visual_rig": "card_terminal",
            "scenes": [
                sc.model_copy(update={"visual_rig": spec_rig, "custom_3d_scene": None})
                for sc, spec_rig in zip(
                    raw_demo.scenes,
                    (
                        "card_terminal",
                        "receipt_printer",
                        "money_flow_scale",
                        "subscription_vault",
                        "filing_ledger_press",
                        "stock_ticker_tower",
                        "shipping_container",
                    ),
                )
            ],
        }
    )
    forced_dup_scenes = []
    for i, s in enumerate(bp.scenes):
        data = s.model_dump(exclude={"scene_type", "sfx"})
        if i in {2, 3}:
            data["visual_rig"] = "money_flow_scale"
        forced_dup_scenes.append(
            RenderedSceneProps(
                scene_type=s.scene_type,
                durationInFrames=90,
                startFrame=i * 90,
                audioFile=f"render_audio/scene_{i}.wav",
                sfx=s.sfx,
                captions=[],
                data=data,
            )
        )
    forced_props = RemotionProps(
        runId="zackd-no-dup-override",
        fps=30,
        totalDurationInFrames=len(bp.scenes) * 90,
        accentColor="#22C55E",
        seriesBadge="AMERICAN MARKUP",
        musicFile="sfx/ambient_pulse.wav",
        scenes=forced_dup_scenes,
    )
    deduped = _apply_zackd_props(forced_props, bp, topic_slug="evergreen-credit-card-interchange-fees")
    fintech_pool = set(
        resolve_topic_rig_pool(bp.title, slug="evergreen-credit-card-interchange-fees", sub_niche=bp.sub_niche)
    )
    assert deduped.scenes[2].visualRig == "money_flow_scale"
    assert deduped.scenes[3].visualRig != "money_flow_scale"
    assert {sc.visualRig for sc in deduped.scenes[:6]} == fintech_pool
    assert len({sc.environmentId for sc in deduped.scenes[:6]}) >= 4
    for idx in range(1, len(deduped.scenes)):
        assert deduped.scenes[idx].visualRig != deduped.scenes[idx - 1].visualRig
        assert (deduped.scenes[idx].visualRig, deduped.scenes[idx].cameraFraming) != (
            deduped.scenes[idx - 1].visualRig,
            deduped.scenes[idx - 1].cameraFraming,
        )

    # (b) environmentId, cutawayStyle, shotBeats population on _demo_blueprint() & _apply_zackd_props()
    assert bp.environment_id == "retail_checkout"
    assert bp.cutaway_style == "cross_section"
    demo_sfx = {sc.sfx for sc in bp.scenes}
    assert {"hook_hit", "xray_scan", "coin_clink", "vault_latch", "stamp", "card_tap", "whoosh"} <= demo_sfx

    demo_props = _apply_zackd_props(
        RemotionProps(
            runId="zackd-demo-contract",
            fps=30,
            totalDurationInFrames=len(bp.scenes) * 90,
            accentColor="#22C55E",
            seriesBadge="AMERICAN MARKUP",
            musicFile="sfx/ambient_pulse.wav",
            scenes=[
                RenderedSceneProps(
                    scene_type=s.scene_type,
                    durationInFrames=90,
                    startFrame=i * 90,
                    audioFile=f"render_audio/scene_{i}.wav",
                    sfx=s.sfx,
                    captions=[],
                    data=s.model_dump(exclude={"scene_type", "sfx"}),
                )
                for i, s in enumerate(bp.scenes)
            ],
        ),
        bp,
        topic_slug="evergreen-credit-card-interchange-fees",
    )
    assert demo_props.environmentId == "retail_checkout"
    assert demo_props.cutawayStyle == "cross_section"
    assert {sc.visualRig for sc in demo_props.scenes[:6]} == fintech_pool
    assert len({sc.environmentId for sc in demo_props.scenes[:6]}) >= 4
    assert demo_props.scenes[0].visualRig == "card_terminal"
    assert demo_props.scenes[1].visualRig == "receipt_printer"
    assert demo_props.scenes[-1].visualMode == "clay_cartoon"
    assert demo_props.scenes[-1].environmentId == "retail_checkout"

    # (b2) Unannotated 8-scene run still enforces topic-coherent rigs & rotates cutawayStyle past scene 4
    raw_8_scenes = [
        RenderedSceneProps(
            scene_type=s.scene_type,
            durationInFrames=90,
            startFrame=i * 90,
            audioFile=f"render_audio/scene_{i}.wav",
            sfx=s.sfx,
            captions=[],
            data={},
        )
        for i, s in enumerate((*bp.scenes[:6], bp.scenes[2], bp.scenes[6]))
    ]
    unannotated_8 = _apply_zackd_props(
        RemotionProps(
            runId="zackd-8-unique",
            fps=30,
            totalDurationInFrames=720,
            accentColor="#22C55E",
            seriesBadge="AMERICAN MARKUP",
            musicFile="sfx/ambient_pulse.wav",
            scenes=raw_8_scenes,
        ),
        bp,
        topic_slug="evergreen-credit-card-interchange-fees",
    )
    assert {sc.visualRig for sc in unannotated_8.scenes[:6]} == fintech_pool
    assert len({sc.visualRig for sc in unannotated_8.scenes}) == 8
    assert len({sc.environmentId for sc in unannotated_8.scenes[:6]}) >= 5
    assert len({sc.cutawayStyle for sc in unannotated_8.scenes}) >= 3
    for idx in range(1, len(unannotated_8.scenes)):
        assert unannotated_8.scenes[idx].visualRig != unannotated_8.scenes[idx - 1].visualRig
        assert (unannotated_8.scenes[idx].visualRig, unannotated_8.scenes[idx].cameraFraming) != (
            unannotated_8.scenes[idx - 1].visualRig,
            unannotated_8.scenes[idx - 1].cameraFraming,
        )
    for sc in demo_props.scenes:
        assert sc.environmentId in _ZACKD_ALL_ENVIRONMENTS
        assert sc.cutawayStyle in _ZACKD_VALID_CUTAWAYS
        assert len(sc.shotBeats) == 2
        assert sc.shotBeats[0].startRatio == 0.0
        assert sc.shotBeats[0].endRatio == sc.shotBeats[1].startRatio
        assert sc.shotBeats[1].endRatio == 1.0
        for sb in sc.shotBeats:
            assert "\u2014" not in sb.focalHint
            assert "\u2013" not in sb.focalHint
            assert sb.cutawayStyle == sc.cutawayStyle

    # (c) New physical close-up foley SFX validation & DTO recovery
    new_foley = ("card_tap", "printer_zip", "coin_clink", "vault_latch")
    assert set(new_foley) <= VALID_SFX
    for cue in new_foley:
        recovered = _dto_scene_to_dict(
            GeminiSceneDTO(
                scene_type="stat_counter",
                narration="Inside the register\u2014fees climb 5\u201310 percent fast.",
                sfx=cue,
                environment_id="bank_vault_desk",
                cutaway_style="cross_section",
                stat_counter=StatCounterPayload(
                    eyebrow="FEE CHECK",
                    number_prefix="$",
                    target_number=3.0,
                    number_suffix="",
                    decimals=2,
                    caption="Per hundred dollar checkout swipe",
                ),
            )
        )
        assert recovered["sfx"] == cue
        assert recovered["environment_id"] == "bank_vault_desk"
        assert recovered["cutaway_style"] == "cross_section"
        assert "\u2014" not in recovered["narration"]
        assert "\u2013" not in recovered["narration"]

    resolved_env = _resolve_zackd_fields(
        "macro_object",
        "subscription_vault",
        "auto-renew\u2014lock in",
        raw_env="not_a_real_set",
        raw_cutaway="magic_blur",
        title="Gym Membership Dues Math",
    )
    assert resolved_env["environment_id"] == "subscription_office"
    assert resolved_env["cutaway_style"] == "cross_section"
    assert "\u2014" not in resolved_env["xray_focus"]

    short_dto = GeminiBlueprintDTO(
        hook_style="costly_mistake",
        sub_niche="fintech_and_cards",
        accent_color="#22C55E",
        title="Why Cash Buyers Pay the 3% Card Fee",
        description="Merchants bake interchange fees into every retail shelf tag across stores.",
        tags=["credit card", "swipe fees", "retail", "economics", "us money"],
        pinned_comment="Fair model or hidden checkout markup?",
        visual_mode="macro_object",
        visual_rig="card_terminal",
        environment_id="retail_checkout",
        cutaway_style="exploded",
        xray_focus="3% hidden swipe toll",
        scenes=[
            GeminiSceneDTO(
                scene_type="hook_split",
                narration="What happens when you pay cash at checkout?",
                sfx="card_tap",
                hook_split=HookSplitPayload(
                    kicker="CHECKOUT",
                    headline="CASH PAYS CARD FEES",
                    left_label="Cash",
                    left_value="$0",
                    right_label="Markup",
                    right_value="+3%",
                ),
            ),
            GeminiSceneDTO(
                scene_type="receipt_breakdown",
                narration="The receipt printer quietly embeds three dollars into a hundred dollar bill,",
                sfx="printer_zip",
                receipt_breakdown=ReceiptBreakdownPayload(
                    receipt_title="RECEIPT",
                    items=[
                        ReceiptLineItemPayload(label="Goods", amount="$97.00", highlight=False, tag=""),
                        ReceiptLineItemPayload(label="Swipe Fee", amount="$3.00", highlight=True, tag="HIDDEN"),
                    ],
                    total_label="Total",
                    total_value="$100.00",
                    stamp_text="BUILT IN",
                ),
            ),
            GeminiSceneDTO(
                scene_type="dollar_split",
                narration="coins drop toward the bank taking two dollars ten and networks ninety cents.",
                sfx="coin_clink",
                dollar_split=DollarSplitPayload(
                    split_title="FEE SPLIT",
                    total_bill="$3.00",
                    segments=[
                        DollarSplitSegmentPayload(label="Bank", share_pct=70, display_amount="$2.10", highlight=True),
                        DollarSplitSegmentPayload(label="Network", share_pct=30, display_amount="$0.90", highlight=False),
                    ],
                    footnote="Typical retail rewards card",
                ),
            ),
            GeminiSceneDTO(
                scene_type="flow_diagram",
                narration="Recurring rewards programs lock in frequent shoppers while cash buyers pay full retail sticker price every trip.",
                sfx="vault_latch",
                flow_diagram=FlowDiagramPayload(
                    diagram_title="LOCK-IN",
                    steps=[
                        FlowStepPayload(title="Swipe", detail="Store pays fee"),
                        FlowStepPayload(title="Markup", detail="Higher shelf tag"),
                        FlowStepPayload(title="Lock", detail="Points fund habit"),
                    ],
                ),
            ),
            GeminiSceneDTO(
                scene_type="loop_closer",
                narration="Every paper dollar quietly subsidizes points, which explains",
                sfx="whoosh",
                loop_closer=LoopCloserPayload(
                    takeaway_label="PAYOFF",
                    payoff_headline="Cash Funds Rewards Points",
                    loop_prompt="FOLLOW THE DOLLAR ->",
                ),
            ),
        ],
    )
    short_bp = _dto_to_blueprint(short_dto)
    assert short_bp.environment_id == "retail_checkout"
    assert short_bp.cutaway_style == "exploded"
    assert [s.sfx for s in short_bp.scenes[:4]] == ["card_tap", "printer_zip", "coin_clink", "vault_latch"]

    # LongForm DTO recovery preserves valid environment_id & cutaway_style
    filler_nar = (
        "Every single time an American shopper taps a rewards credit card at checkout, the merchant pays "
        "roughly three percent in hidden processing tolls that quietly lift sticker prices for everyone in line across the store."
    )
    lf_chapters = [
        LongFormChapterDTO(
            chapter_title="Chapter One",
            scenes=[
                short_dto.scenes[0],
                GeminiSceneDTO(scene_type="stat_counter", narration=filler_nar, sfx="xray_scan", stat_counter=StatCounterPayload(eyebrow="FEE", number_prefix="", target_number=3, number_suffix="%", decimals=0, caption="Swipe toll")),
                GeminiSceneDTO(scene_type="dollar_split", narration=filler_nar, sfx="coin_clink", dollar_split=short_dto.scenes[2].dollar_split),
            ],
        ),
        LongFormChapterDTO(
            chapter_title="Chapter Two",
            scenes=[
                GeminiSceneDTO(scene_type="receipt_breakdown", narration=filler_nar, sfx="printer_zip", receipt_breakdown=short_dto.scenes[1].receipt_breakdown),
                GeminiSceneDTO(scene_type="flow_diagram", narration=filler_nar, sfx="vault_latch", flow_diagram=short_dto.scenes[3].flow_diagram),
                GeminiSceneDTO(scene_type="stat_counter", narration=filler_nar, sfx="card_tap", stat_counter=StatCounterPayload(eyebrow="RATE", number_prefix="", target_number=70, number_suffix="%", decimals=0, caption="Issuer share")),
            ],
        ),
        LongFormChapterDTO(
            chapter_title="Chapter Three",
            scenes=[
                GeminiSceneDTO(scene_type="dollar_split", narration=filler_nar, sfx="coin_clink", dollar_split=short_dto.scenes[2].dollar_split),
                GeminiSceneDTO(scene_type="receipt_breakdown", narration=filler_nar, sfx="printer_zip", receipt_breakdown=short_dto.scenes[1].receipt_breakdown),
                GeminiSceneDTO(scene_type="stat_counter", narration=filler_nar, sfx="tick", stat_counter=StatCounterPayload(eyebrow="CASH", number_prefix="$", target_number=2.1, number_suffix="", decimals=2, caption="Bank cut")),
                short_dto.scenes[4],
            ],
        ),
    ]
    lf_dto = LongFormBlueprintDTO(
        hook_style="costly_mistake",
        sub_niche="fintech_and_cards",
        accent_color="#22C55E",
        title="How Credit Card Rewards Quietly Raise Cash Prices",
        description="A deep look at how retail interchange fees bake into shelf tags nationwide.",
        tags=["interchange", "credit card", "cash", "retail", "economics"],
        pinned_comment="Should stores add card surcharges or cash discounts?",
        visual_mode="macro_object",
        visual_rig="card_terminal",
        environment_id="bank_vault_desk",
        cutaway_style="cross_section",
        xray_focus="3% hidden swipe toll",
        chapters=lf_chapters,
    )
    lf_bp = _dto_to_longform_blueprint(lf_dto)
    assert lf_bp.environment_id == "bank_vault_desk"
    assert lf_bp.cutaway_style == "cross_section"


def test_script_engine_dash_sanitization_and_diversity_routing() -> None:
    from pipeline.longform import LongFormBlueprintDTO, LongFormChapterDTO, _dto_to_longform_blueprint
    from pipeline.models import _ZACKD_ALL_ENVIRONMENTS, resolve_default_environment, resolve_topic_rig_pool
    from pipeline.script_generator import (
        _ZACKD_RIG_FOLEY,
        BarChartPayload,
        BarItemPayload,
        DollarSplitPayload,
        DollarSplitSegmentPayload,
        FlowDiagramPayload,
        FlowStepPayload,
        GeminiBlueprintDTO,
        GeminiSceneDTO,
        HookSplitPayload,
        LoopCloserPayload,
        ReceiptBreakdownPayload,
        ReceiptLineItemPayload,
        StatCounterPayload,
        _dto_scene_to_dict,
        _dto_to_blueprint,
    )

    # 1. Recursive em/en-dash sanitization inside nested scene payloads
    receipt_dict = _dto_scene_to_dict(
        GeminiSceneDTO(
            scene_type="receipt_breakdown",
            narration="Every checkout line\u2014adds 3\u20135 percent quietly.",
            sfx="whoosh",
            receipt_breakdown=ReceiptBreakdownPayload(
                receipt_title="STORE\u2014RECEIPT",
                items=[
                    ReceiptLineItemPayload(
                        label="Base\u2014Goods",
                        amount="$95\u201397",
                        highlight=False,
                        tag="NET\u2014COST",
                    ),
                    ReceiptLineItemPayload(
                        label="Swipe\u2013Fee",
                        amount="$3\u20135",
                        highlight=True,
                        tag="CARD\u2014TOLL",
                    ),
                ],
                total_label="Final\u2014Bill",
                total_value="$100",
                stamp_text="BUILT\u2014IN",
            ),
        )
    )
    assert "\u2014" not in str(receipt_dict) and "\u2013" not in str(receipt_dict)
    assert " to " in receipt_dict["items"][0]["amount"]
    assert receipt_dict["items"][1]["tag"] == "CARD TOLL"

    bar_dict = _dto_scene_to_dict(
        GeminiSceneDTO(
            scene_type="bar_chart",
            narration="Margins vary 10\u201320 percent across channels.",
            sfx="whoosh",
            bar_chart=BarChartPayload(
                chart_title="FEE\u2014BREAKDOWN",
                bars=[
                    BarItemPayload(label="Bank\u2014Cut", value=70, display_value="65\u201370%", highlight=True),
                    BarItemPayload(label="Network\u2013Cut", value=30, display_value="25\u201330%", highlight=False),
                ],
                footnote="Typical 2\u20133% retail swipe",
            ),
        )
    )
    assert "\u2014" not in str(bar_dict) and "\u2013" not in str(bar_dict)
    assert bar_dict["bars"][0]["display_value"] == "65 to 70%"
    assert bar_dict["bars"][1]["label"] == "Network to Cut"

    # 2. 7-scene Short diversity routing, cutaway rotation, foley enrichment & thumbnail_hook sanitization
    receipt_scene = GeminiSceneDTO(
        scene_type="receipt_breakdown",
        narration="the thermal receipt embeds three dollars inside a hundred dollar purchase,",
        sfx="whoosh",
        receipt_breakdown=ReceiptBreakdownPayload(
            receipt_title="RECEIPT",
            items=[
                ReceiptLineItemPayload(label="Goods", amount="$97", highlight=False, tag="ITEM"),
                ReceiptLineItemPayload(label="Fee\u2014Cut", amount="$3", highlight=True, tag="TOLL"),
            ],
            total_label="Total",
            total_value="$100",
            stamp_text="PAID",
        ),
    )
    dollar_scene = GeminiSceneDTO(
        scene_type="dollar_split",
        narration="splitting seventy percent to the issuing bank and thirty percent to networks,",
        sfx="whoosh",
        dollar_split=DollarSplitPayload(
            split_title="WHO GETS PAID",
            total_bill="$3.00",
            segments=[
                DollarSplitSegmentPayload(label="Bank", share_pct=70, display_amount="$2.10", highlight=True),
                DollarSplitSegmentPayload(label="Network", share_pct=30, display_amount="$0.90", highlight=False),
            ],
            footnote="Standard rewards card",
        ),
    )
    stat_scene_custom = GeminiSceneDTO(
        scene_type="stat_counter",
        narration="nearly ninety percent of rewards households swipe credit for groceries monthly,",
        sfx="cash",
        stat_counter=StatCounterPayload(
            eyebrow="ADOPTION",
            number_prefix="",
            target_number=90,
            number_suffix="%",
            decimals=0,
            caption="Rewards card grocery share",
        ),
    )
    bar_scene = GeminiSceneDTO(
        scene_type="bar_chart",
        narration="pushing sticker prices higher across every aisle whether you swipe or not,",
        sfx="whoosh",
        bar_chart=BarChartPayload(
            chart_title="MARKUP IMPACT",
            bars=[
                BarItemPayload(label="Cash\u2014Net", value=97, display_value="$97", highlight=False),
                BarItemPayload(label="Sticker", value=100, display_value="$100", highlight=True),
            ],
            footnote="Built into shelf price",
        ),
    )
    flow_scene = GeminiSceneDTO(
        scene_type="flow_diagram",
        narration="so points loop shoppers back inside while cash buyers pay full freight,",
        sfx="whoosh",
        flow_diagram=FlowDiagramPayload(
            diagram_title="CARD FLYWHEEL",
            steps=[
                FlowStepPayload(title="Swipe", detail="Merchant pays toll"),
                FlowStepPayload(title="Markup", detail="Shelf tag rises"),
                FlowStepPayload(title="Points", detail="Buyers keep swiping"),
            ],
        ),
    )
    closer_scene = GeminiSceneDTO(
        scene_type="loop_closer",
        narration="every paper bill quietly funds someone else's points, which explains",
        sfx="whoosh",
        loop_closer=LoopCloserPayload(
            takeaway_label="PAYOFF",
            payoff_headline="Cash Funds Card Rewards",
            loop_prompt="CHECK THE RECEIPT ->",
        ),
    )
    hook_scene = GeminiSceneDTO(
        scene_type="hook_split",
        narration="What happens when you pay cash at checkout?",
        sfx="whoosh",
        hook_split=HookSplitPayload(
            kicker="CHECKOUT",
            headline="HIDDEN 3% FEE",
            left_label="Cash",
            left_value="$100",
            right_label="Net Cost",
            right_value="$97",
        ),
    )

    short_dto = GeminiBlueprintDTO(
        hook_style="hidden_mechanism",
        sub_niche="fintech_and_cards",
        accent_color="#22C55E",
        title="Why Cash Buyers Pay the 3% Card Fee",
        description="Retailers bake interchange tolls into shelf prices across US stores.",
        tags=["credit card", "swipe fees", "retail", "economics", "us money"],
        pinned_comment="Fair pricing model or hidden checkout markup?",
        thumbnail_stat="3%",
        thumbnail_hook="CASH\u2014PAYS 2\u20133%",
        visual_mode="macro_object",
        visual_rig="card_terminal",
        environment_id="retail_checkout",
        cutaway_style="cross_section",
        xray_focus="3% hidden swipe toll",
        scenes=[hook_scene, receipt_scene, dollar_scene, stat_scene_custom, bar_scene, flow_scene, closer_scene],
    )
    short_bp = _dto_to_blueprint(short_dto)
    short_pool = set(resolve_topic_rig_pool(short_bp.title, sub_niche=short_bp.sub_niche))
    assert "\u2014" not in short_bp.thumbnail_hook and "\u2013" not in short_bp.thumbnail_hook
    assert short_bp.thumbnail_hook == "CASH PAYS 2 to 3%"
    assert short_pool == {
        "card_terminal",
        "receipt_printer",
        "money_flow_scale",
        "subscription_vault",
        "filing_ledger_press",
        "stock_ticker_tower",
    }
    assert len({sc.visual_rig for sc in short_bp.scenes}) == len(short_bp.scenes)
    assert {sc.visual_rig for sc in short_bp.scenes[:6]} == short_pool
    for i in range(1, len(short_bp.scenes)):
        assert short_bp.scenes[i].visual_rig != short_bp.scenes[i - 1].visual_rig
        assert (short_bp.scenes[i].visual_rig, short_bp.scenes[i].camera_framing) != (
            short_bp.scenes[i - 1].visual_rig,
            short_bp.scenes[i - 1].camera_framing,
        )
    assert short_bp.scenes[0].environment_id == "retail_checkout"
    assert short_bp.scenes[-1].environment_id == "retail_checkout"
    for i in range(1, len(short_bp.scenes) - 1):
        assert short_bp.scenes[i].environment_id in _ZACKD_ALL_ENVIRONMENTS
        assert short_bp.scenes[i].environment_id != short_bp.scenes[i - 1].environment_id
    assert len({sc.cutaway_style for sc in short_bp.scenes}) >= 3
    for i in range(1, len(short_bp.scenes)):
        assert short_bp.scenes[i].cutaway_style != short_bp.scenes[i - 1].cutaway_style
    assert short_bp.scenes[0].sfx == "hook_hit"
    assert short_bp.scenes[1].sfx == "xray_scan"
    assert short_bp.scenes[2].sfx == _ZACKD_RIG_FOLEY[short_bp.scenes[2].visual_rig]
    assert short_bp.scenes[3].sfx == "cash"
    assert short_bp.scenes[4].sfx == _ZACKD_RIG_FOLEY[short_bp.scenes[4].visual_rig]
    assert short_bp.scenes[5].sfx == _ZACKD_RIG_FOLEY[short_bp.scenes[5].visual_rig]
    assert short_bp.scenes[6].sfx == "whoosh"

    # 3. Chaptered LongForm Blueprint diversity across chapter boundaries + chapter_title dash stripping
    long_nar = (
        "Every time an American shopper taps a rewards card at the register, merchants absorb nearly three percent "
        "in processing tolls that quietly shift into higher everyday sticker prices for cash and debit buyers across the store."
    )
    def _lf_scene(base: GeminiSceneDTO, sfx: str = "whoosh", nar: str = long_nar) -> GeminiSceneDTO:
        return base.model_copy(update={"narration": nar, "sfx": sfx})

    lf_dto = LongFormBlueprintDTO(
        hook_style="hidden_mechanism",
        sub_niche="fintech_and_cards",
        accent_color="#22C55E",
        title="How Credit Card Rewards Quietly Raise Cash Prices",
        description="A chaptered breakdown of retail interchange fees across American checkout lanes.",
        tags=["interchange", "credit card", "cash", "retail", "economics"],
        pinned_comment="Should stores add card surcharges or cash discounts?",
        thumbnail_stat="3%",
        thumbnail_hook="HIDDEN\u2014SWIPE 2\u20133%",
        visual_mode="macro_object",
        visual_rig="card_terminal",
        environment_id="bank_vault_desk",
        cutaway_style="cross_section",
        xray_focus="3% hidden swipe toll",
        chapters=[
            LongFormChapterDTO(
                chapter_title="Chapter 1\u2014The Checkout 2\u20133% Trap",
                scenes=[
                    hook_scene,
                    _lf_scene(receipt_scene),
                    _lf_scene(dollar_scene),
                ],
            ),
            LongFormChapterDTO(
                chapter_title="Chapter 2\u2013Where Fees Go",
                scenes=[
                    _lf_scene(stat_scene_custom, sfx="pop"),
                    _lf_scene(bar_scene),
                    _lf_scene(flow_scene),
                ],
            ),
            LongFormChapterDTO(
                chapter_title="Chapter 3\u2014Scale\u2013Effect",
                scenes=[
                    _lf_scene(receipt_scene),
                    _lf_scene(dollar_scene),
                    _lf_scene(stat_scene_custom, sfx="whoosh"),
                    closer_scene,
                ],
            ),
        ],
    )
    lf_bp = _dto_to_longform_blueprint(lf_dto)
    lf_pool = set(resolve_topic_rig_pool(lf_bp.title, sub_niche=lf_bp.sub_niche))
    for ch in lf_bp.chapters:
        assert "\u2014" not in ch.chapter_title and "\u2013" not in ch.chapter_title
    assert "\u2014" not in lf_bp.thumbnail_hook and "\u2013" not in lf_bp.thumbnail_hook
    flat = lf_bp.scenes
    assert len(flat) == 10
    assert {sc.visual_rig for sc in flat[:6]} <= lf_pool
    assert len({sc.visual_rig for sc in flat[:6]}) >= 4
    for i in range(1, len(flat)):
        assert flat[i].visual_rig != flat[i - 1].visual_rig
        assert (flat[i].visual_rig, flat[i].camera_framing) != (
            flat[i - 1].visual_rig,
            flat[i - 1].camera_framing,
        )
    assert flat[0].environment_id == "bank_vault_desk"
    assert flat[-1].environment_id == "bank_vault_desk"
    for i in range(1, len(flat) - 1):
        assert flat[i].environment_id != flat[i - 1].environment_id
    for i in range(len(flat)):
        for j in range(i + 1, min(len(flat), i + 4)):
            assert flat[i].visual_rig != flat[j].visual_rig
    assert len({sc.cutaway_style for sc in flat}) >= 3
    assert flat[1].sfx == "xray_scan"
    assert flat[2].sfx == _ZACKD_RIG_FOLEY[flat[2].visual_rig]
    assert flat[3].sfx == "pop"
    assert flat[4].sfx == _ZACKD_RIG_FOLEY[flat[4].visual_rig]
    assert flat[8].sfx == _ZACKD_RIG_FOLEY[flat[8].visual_rig]


def test_deterministic_policy_check_catches_premature_closure_and_ui_dashes() -> None:
    from pipeline.main import _demo_blueprint

    base = _demo_blueprint()

    # Scene 0 premature closure via "because"
    bad_because = base.model_copy(
        update={
            "scenes": [
                base.scenes[0].model_copy(update={"narration": "You lose $3 because banks skim every swipe."}),
                *base.scenes[1:],
            ]
        }
    )
    because_issues = _deterministic_policy_check(bad_because)
    assert any("closes the curiosity gap early" in msg for msg in because_issues)

    # Scene 0 premature closure via "which means"
    bad_which_means = base.model_copy(
        update={
            "scenes": [
                base.scenes[0].model_copy(update={"narration": "Cash costs extra which means cards win."}),
                *base.scenes[1:],
            ]
        }
    )
    which_means_issues = _deterministic_policy_check(bad_which_means)
    assert any("closes the curiosity gap early" in msg for msg in which_means_issues)

    # UI dash leaks across blueprint metadata and nested scene payload
    assert any("blueprint.title" in m for m in _deterministic_policy_check(base.model_copy(update={"title": "Why Fees\u2014Jump Fast"})))
    assert any("blueprint.xray_focus" in m for m in _deterministic_policy_check(base.model_copy(update={"xray_focus": "3\u20135% swipe toll"})))
    assert any("blueprint.thumbnail_hook" in m for m in _deterministic_policy_check(base.model_copy(update={"thumbnail_hook": "HIDDEN\u2014FEE"})))

    dashed_receipt_scene = base.scenes[2].model_copy(update={"callout_metric": "2\u20133% FEE"})
    dashed_scene_bp = base.model_copy(
        update={"scenes": [*base.scenes[:2], dashed_receipt_scene, *base.scenes[3:]]}
    )
    assert any("scenes[2].callout_metric" in m for m in _deterministic_policy_check(dashed_scene_bp))


def test_extract_json_object_repairs_trailing_commas_and_unwraps_envelopes() -> None:
    from pipeline.script_generator import _extract_json_object

    # Quoted ", ]" / ", }" inside valid JSON strings stay completely intact
    quoted_safe = '{"note": "keep literal , ] and , } intact", "items": [1, 2]}'
    parsed_safe = _extract_json_object(quoted_safe)
    assert parsed_safe["note"] == "keep literal , ] and , } intact"
    assert parsed_safe["items"] == [1, 2]

    # Repairs trailing commas inside markdown-fenced JSON with <think> preamble
    dirty = """<think>planning...</think>
```json
{
  "title": "Clean Title",
  "tags": ["fees", "cards",],
}
```"""
    parsed_dirty = _extract_json_object(dirty)
    assert parsed_dirty == {"title": "Clean Title", "tags": ["fees", "cards"]}

    # Unwraps {"blueprint": {...}} and {"draft": {...}} automatically
    wrapped_bp = '{"blueprint": {"title": "Unwrapped Short", "scenes": [],}}'
    assert _extract_json_object(wrapped_bp) == {"title": "Unwrapped Short", "scenes": []}

    wrapped_draft = '{"draft": {"title": "Unwrapped Draft"}}'
    assert _extract_json_object(wrapped_draft) == {"title": "Unwrapped Draft"}

    # Unwraps {"result": {...}} when expected_keys signals a wrapper envelope
    wrapped_result = '{"result": {"title": "Unwrapped Result", "tags": ["a"]}}'
    assert _extract_json_object(wrapped_result, expected_keys={"title", "tags"}) == {
        "title": "Unwrapped Result",
        "tags": ["a"],
    }


def test_youtube_upload_pause_fail_closed_and_workflows(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    from datetime import datetime, timezone
    from pathlib import Path
    from types import SimpleNamespace

    from pipeline import main as pm
    from pipeline.community_polls import CommunityPollPayload
    from pipeline.config import load_settings
    from pipeline.models import (
        CriticVerdict,
        RemotionProps,
        RenderedSceneProps,
        TopicCandidate,
    )

    # 1. Config defaults fail-closed to False
    monkeypatch.delenv("YOUTUBE_UPLOAD_ENABLED", raising=False)
    assert load_settings().youtube_upload_enabled is False
    monkeypatch.setenv("YOUTUBE_UPLOAD_ENABLED", "false")
    assert load_settings().youtube_upload_enabled is False

    # 2. run_daily() with dry_run=False and youtube_upload_enabled=False skips upload_short()
    #    while STILL calling send_short_preview and send_community_pack
    bp = pm._demo_blueprint()
    topic = TopicCandidate(
        slug="pause-check-topic",
        title=bp.title,
        source_name="Test",
        source_url="https://example.com/fees",
        summary="Merchants absorb credit card processing fees inside shelf prices.",
    )
    events: list[str] = []

    class PauseCheckDB:
        def __init__(self, _url: str):
            pass

        def ensure_schema(self, _sql: Path) -> None:
            pass

        def get_video_by_run_id(self, run_id: str):
            return None

        def get_recent_topic_slugs_and_titles(self, limit: int = 300):
            return []

        def get_prompt_weights(self):
            return {}

        def insert_topic_if_new(self, cand, status="queued"):
            return "00000000-0000-0000-0000-000000000002"

        def get_daily_quota_usage(self, usage_date):
            return {"units_used": 0, "uploads_count": 0}

        def upsert_video_run(self, **kw) -> None:
            assert kw["publish_status"] == "rendered"
            assert kw["youtube_video_id"] is None
            events.append("upsert_video_run")

    fake_settings = SimpleNamespace(
        root_dir=tmp_path,
        remotion_dir=tmp_path / "remotion",
        models_dir=tmp_path / "models",
        assets_dir=tmp_path / "assets",
        out_dir=tmp_path / "out",
        database_url="postgresql://mock/mock",
        gemini_api_key="dummy",
        gemini_model="gemini-2.5-flash",
        kokoro_model_path=tmp_path / "m.onnx",
        kokoro_voices_path=tmp_path / "v.bin",
        kokoro_voice="af_heart",
        kokoro_voice_pool=["af_heart"],
        kokoro_speed=1.05,
        youtube_client_id="cid",
        youtube_client_secret="csec",
        youtube_refresh_token="rtok",
        youtube_privacy_status="scheduled",
        youtube_publish_time_utc="20:00",
        youtube_daily_quota_limit=4800,
        youtube_synthetic_media=False,
        youtube_public_stats_viewable=False,
        youtube_upload_enabled=False,
        telegram_bot_token="tok",
        telegram_chat_id="12345",
        telegram_extra_chat_ids=(),
        pexels_api_key="",
        remotion_concurrency=1,
        fps=30,
        dry_run=False,
    )
    (tmp_path / "sql").mkdir(parents=True)
    (tmp_path / "sql" / "001_init.sql").write_text("", encoding="utf-8")

    class MondayDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2026, 12, 28, 12, 0, tzinfo=tz or timezone.utc)  # Monday

    monkeypatch.setattr(pm, "datetime", MondayDateTime)
    monkeypatch.setattr(pm, "load_settings", lambda: fake_settings)
    monkeypatch.setattr(pm, "ensure_audio_assets", lambda p: None)
    monkeypatch.setattr(pm, "ensure_kokoro_models", lambda p: (tmp_path / "m.onnx", tmp_path / "v.bin"))
    monkeypatch.setattr(pm, "NeonDB", PauseCheckDB)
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
            accentColor="#22C55E",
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
    monkeypatch.setattr(pm, "populate_scene_broll", lambda **kw: kw["props"])
    monkeypatch.setattr(pm, "render_short_mp4", lambda **kw: kw["output_mp4"])
    monkeypatch.setattr(pm, "generate_thumbnail", lambda **kw: kw["output_path"])
    monkeypatch.setattr(pm, "verify_rendered_mp4", lambda *a, **kw: {"ok": True, "errors": [], "warnings": [], "metrics": {}})
    monkeypatch.setattr(
        pm,
        "upload_short",
        lambda **kw: (_ for _ in ()).throw(AssertionError("upload_short must NOT run when YOUTUBE_UPLOAD_ENABLED=false")),
    )
    monkeypatch.setattr(pm, "send_short_preview", lambda **kw: events.append("send_short_preview") or True)
    monkeypatch.setattr(
        pm,
        "generate_community_pack",
        lambda **kw: CommunityPollPayload(
            poll_question="Who pays the 3% card fee?",
            poll_options=["Cash buyers", "Card users", "Issuing banks", "Retailers"],
            poll_follow_up_reply="Merchants fold swipe fees directly into shelf tags.",
            image_post_caption="Card fees shift into shelf prices across US retail.",
        ),
    )
    monkeypatch.setattr(pm, "send_community_pack", lambda **kw: events.append("send_community_pack") or True)

    rc = pm.run_daily(pm.parse_args(["--run-id=test-pause-01"]))
    assert rc == 0
    assert events == ["send_short_preview", "upsert_video_run", "send_community_pack"]

    # 3. GitHub workflows pass YOUTUBE_UPLOAD_ENABLED (default false) and set SKIP_RENDERED="true" when disabled
    repo_root = Path(__file__).resolve().parent.parent
    for wf_name in ("daily_short.yml", "weekly_deep_dive.yml"):
        wf_text = (repo_root / ".github" / "workflows" / wf_name).read_text(encoding="utf-8")
        assert "YOUTUBE_UPLOAD_ENABLED: ${{ vars.YOUTUBE_UPLOAD_ENABLED || 'false' }}" in wf_text
        assert 'YOUTUBE_UPLOAD_ENABLED="${{ vars.YOUTUBE_UPLOAD_ENABLED || \'false\' }}"' in wf_text
        assert 'if [ "$DRY_RUN" = "true" ] || [ "$YOUTUBE_UPLOAD_ENABLED" != "true" ]; then' in wf_text
        assert 'SKIP_RENDERED="true"' in wf_text


def test_topic_coherent_choreography_and_prop_synthesis() -> None:
    from pipeline.models import resolve_topic_rig_pool
    from pipeline.script_generator import (
        BarChartPayload,
        BarItemPayload,
        DollarSplitPayload,
        DollarSplitSegmentPayload,
        GeminiBlueprintDTO,
        GeminiSceneDTO,
        HookSplitPayload,
        LoopCloserPayload,
        ReceiptBreakdownPayload,
        ReceiptLineItemPayload,
        StatCounterPayload,
        _dto_to_blueprint,
        synthesize_scene_prop_fields,
    )

    cases = [
        (
            "Why lawyers charge 800 dollars an hour",
            "us_business_money",
            {"filing_ledger_press", "medical_billing_desk", "receipt_printer", "money_flow_scale", "subscription_vault", "tax_match_vault"},
            {"shrink_package", "ai_chip_server"},
            HookSplitPayload(
                kicker="BILLABLE HOUR",
                headline="WHY LAWYERS BILL $800",
                left_label="Base Cost",
                left_value="$240",
                right_label="Client Rate",
                right_value="$800",
            ),
            ReceiptBreakdownPayload(
                receipt_title="LAW FIRM INVOICE",
                items=[
                    ReceiptLineItemPayload(label="Associate", amount="$320", highlight=False, tag="TIME"),
                    ReceiptLineItemPayload(label="Partner", amount="$480", highlight=True, tag="MARKUP"),
                ],
                total_label="Hourly Total",
                total_value="$800",
                stamp_text="BILLED",
            ),
            DollarSplitPayload(
                split_title="HOURLY SPLIT",
                total_bill="$800/HR",
                segments=[
                    DollarSplitSegmentPayload(label="Partner", share_pct=60, display_amount="$480", highlight=True),
                    DollarSplitSegmentPayload(label="Overhead", share_pct=40, display_amount="$320", highlight=False),
                ],
                footnote="BigLaw billing structure",
            ),
            StatCounterPayload(
                eyebrow="UTILIZATION",
                number_prefix="",
                target_number=92,
                number_suffix="%",
                decimals=0,
                caption="Billable hour target across associates",
            ),
            "$800",
        ),
        (
            "Why airlines charge extra baggage fees",
            "consumer_economics",
            {"airline_cabin_seat", "receipt_printer", "money_flow_scale", "filing_ledger_press", "shipping_container", "subscription_vault"},
            {"shrink_package", "ai_chip_server", "card_terminal"},
            HookSplitPayload(
                kicker="GATE FEE",
                headline="BAG FEES JUMP TO $65",
                left_label="Base Fare",
                left_value="$89",
                right_label="Carry-On",
                right_value="$65",
            ),
            ReceiptBreakdownPayload(
                receipt_title="CABIN ADD-ONS",
                items=[
                    ReceiptLineItemPayload(label="Seat Fee", amount="$29", highlight=False, tag="OPT"),
                    ReceiptLineItemPayload(label="Bag Fee", amount="$65", highlight=True, tag="GATE"),
                ],
                total_label="Extras Total",
                total_value="$94",
                stamp_text="UNBUNDLED",
            ),
            DollarSplitPayload(
                split_title="REVENUE SPLIT",
                total_bill="$94",
                segments=[
                    DollarSplitSegmentPayload(label="Bag Fees", share_pct=69, display_amount="$65", highlight=True),
                    DollarSplitSegmentPayload(label="Seat Pick", share_pct=31, display_amount="$29", highlight=False),
                ],
                footnote="Domestic budget ticket add-ons",
            ),
            StatCounterPayload(
                eyebrow="MARGIN BOOST",
                number_prefix="",
                target_number=38,
                number_suffix="%",
                decimals=0,
                caption="Ancillary share of carrier profit",
            ),
            "$65",
        ),
        (
            "NVIDIA GPU margins",
            "ai_business_models",
            {"ai_chip_server", "stock_ticker_tower", "money_flow_scale", "shipping_container", "utility_grid_meter", "filing_ledger_press"},
            {"shrink_package", "airline_cabin_seat", "card_terminal"},
            HookSplitPayload(
                kicker="SILICON MARGIN",
                headline="H100 CHIPS CLEAR 75%",
                left_label="Chip Cost",
                left_value="$4K",
                right_label="List Price",
                right_value="$30K",
            ),
            ReceiptBreakdownPayload(
                receipt_title="DATA CENTER BILL",
                items=[
                    ReceiptLineItemPayload(label="Wafer", amount="$4K", highlight=False, tag="FAB"),
                    ReceiptLineItemPayload(label="CUDA Stack", amount="$26K", highlight=True, tag="MOAT"),
                ],
                total_label="GPU Price",
                total_value="$30K",
                stamp_text="75% GM",
            ),
            DollarSplitPayload(
                split_title="CHIP ECONOMICS",
                total_bill="$30K",
                segments=[
                    DollarSplitSegmentPayload(label="Gross Margin", share_pct=75, display_amount="$22.5K", highlight=True),
                    DollarSplitSegmentPayload(label="Hardware", share_pct=25, display_amount="$7.5K", highlight=False),
                ],
                footnote="Enterprise AI rack unit",
            ),
            StatCounterPayload(
                eyebrow="GROSS MARGIN",
                number_prefix="",
                target_number=75,
                number_suffix="%",
                decimals=0,
                caption="Data center accelerator margin",
            ),
            "$30K",
        ),
    ]

    for title, sub_niche, expected_pool, forbidden_rigs, hook, receipt, split, stat, expected_metric in cases:
        pool = resolve_topic_rig_pool(title, sub_niche=sub_niche)
        assert set(pool) == expected_pool
        assert set(pool).isdisjoint(forbidden_rigs)

        dto = GeminiBlueprintDTO(
            hook_style="hidden_mechanism",
            sub_niche=sub_niche,
            accent_color="#22C55E",
            title=title,
            description=f"Breakdown of {title} unit economics in the United States.",
            tags=["economics", "business", "us money", "margins", "pricing"],
            pinned_comment="What surprised you most about this cost breakdown?",
            scenes=[
                GeminiSceneDTO(
                    scene_type="hook_split",
                    narration="How does this bill climb so fast overnight?",
                    sfx="whoosh",
                    hook_split=hook,
                ),
                GeminiSceneDTO(
                    scene_type="receipt_breakdown",
                    narration="the invoice stacks hidden overhead and markup lines right on top of the base cost,",
                    sfx="whoosh",
                    receipt_breakdown=receipt,
                ),
                GeminiSceneDTO(
                    scene_type="dollar_split",
                    narration="sending most of every dollar straight into margin instead of direct labor or parts,",
                    sfx="whoosh",
                    dollar_split=split,
                ),
                GeminiSceneDTO(
                    scene_type="stat_counter",
                    narration="keeping recurring margins elevated even when headline competition looks fierce across the sector,",
                    sfx="whoosh",
                    stat_counter=stat,
                ),
                GeminiSceneDTO(
                    scene_type="loop_closer",
                    narration="which is the exact pricing engine behind",
                    sfx="whoosh",
                    loop_closer=LoopCloserPayload(
                        takeaway_label="PAYOFF",
                        payoff_headline="Follow The Real Margin",
                        loop_prompt="CHECK THE BILL ->",
                    ),
                ),
            ],
        )
        bp = _dto_to_blueprint(dto)
        assigned_rigs = [sc.visual_rig for sc in bp.scenes]
        assert set(assigned_rigs) <= expected_pool
        assert set(assigned_rigs).isdisjoint(forbidden_rigs)
        assert len(set(assigned_rigs)) >= 3
        for idx in range(1, len(bp.scenes)):
            assert (bp.scenes[idx].visual_rig, bp.scenes[idx].camera_framing) != (
                bp.scenes[idx - 1].visual_rig,
                bp.scenes[idx - 1].camera_framing,
            )

        # Grounded prop synthesis produces real topic numbers without leaked placeholders
        hook_props = synthesize_scene_prop_fields("hook_split", hook.model_dump())
        assert hook_props["prop_metric"] == expected_metric
        assert hook_props["prop_title"]
        assert hook_props["prop_sublabel"]
        assert hook_props["prop_items"]

        for sc in bp.scenes:
            serialized = str(sc.model_dump()).upper()
            assert "CRUNCH 18 OZ" not in serialized
            assert "CARD FEES TAX CASH" not in serialized
            assert "$100" not in (sc.prop_metric or "")
            assert "$100" not in (sc.prop_title or "")


def test_policy_check_placeholder_leaks_and_evergreen_pool_consistency() -> None:
    from pipeline.discovery import EVERGREEN_BANK
    from pipeline.main import _demo_blueprint
    from pipeline.models import _ZACKD_EVERGREEN_SPECS, resolve_topic_rig_pool, resolve_zackd_visual_spec

    base = _demo_blueprint()

    # 1. Placeholder leak rejection on unrelated topics
    legal_bp = base.model_copy(
        update={
            "title": "Why Lawyers Charge $800 an Hour",
            "scenes": [
                base.scenes[0].model_copy(update={"headline": "CARD FEES TAX CASH"}),
                base.scenes[1].model_copy(update={"prop_title": "CRUNCH 18 OZ"}),
                *base.scenes[2:],
            ],
        }
    )
    issues = _deterministic_policy_check(
        legal_bp,
        topic_title="Why Lawyers Charge $800 an Hour",
        topic_slug="lawyers-charge-800-hour",
    )
    assert any("CARD FEES TAX CASH" in msg for msg in issues)
    assert any("CRUNCH 18 OZ" in msg for msg in issues)

    # Allowed on matching topics (no placeholder leak error raised)
    shrink_bp = base.model_copy(
        update={
            "title": "Why Cereal Boxes Shrink From 18 oz",
            "scenes": [
                base.scenes[0].model_copy(update={"headline": "SMALLER BOX SAME PRICE"}),
                base.scenes[1].model_copy(update={"prop_title": "CRUNCH 18 OZ"}),
                *base.scenes[2:],
            ],
        }
    )
    shrink_issues = _deterministic_policy_check(
        shrink_bp,
        topic_title="Why Cereal Boxes Shrink From 18 oz",
        topic_slug="evergreen-shrinkflation-hidden-price",
    )
    assert not any("CRUNCH 18 OZ" in msg for msg in shrink_issues)

    # 2. 100% topic-pool consistency across all 32 EVERGREEN_BANK slugs (both title+slug and slug-only)
    assert len(EVERGREEN_BANK) == 32
    assert {t.slug for t in EVERGREEN_BANK} == set(_ZACKD_EVERGREEN_SPECS.keys())
    for topic in EVERGREEN_BANK:
        spec = resolve_zackd_visual_spec(topic.title, slug=topic.slug)
        pool_from_title = resolve_topic_rig_pool(topic.title, slug=topic.slug)
        pool_from_slug = resolve_topic_rig_pool(
            topic.slug.replace("evergreen-", "").replace("-", " "),
            slug=topic.slug,
        )
        assert spec["visual_rig"] in pool_from_title, f"{topic.slug}: {spec['visual_rig']} missing from {pool_from_title}"
        assert spec["visual_rig"] in pool_from_slug, f"{topic.slug}: {spec['visual_rig']} missing from {pool_from_slug}"

    # 3. Non-evergreen legal/airline/NVIDIA queries stay strictly domain-coherent
    assert "shrink_package" not in resolve_topic_rig_pool("Why lawyers charge 800 dollars an hour")
    assert "ai_chip_server" not in resolve_topic_rig_pool("Why lawyers charge 800 dollars an hour")
    assert "filing_ledger_press" in resolve_topic_rig_pool("Why lawyers charge 800 dollars an hour")
    assert "airline_cabin_seat" in resolve_topic_rig_pool("Why airlines charge extra baggage fees")
    assert "ai_chip_server" in resolve_topic_rig_pool("NVIDIA GPU margins")


def test_regression_irs_retirement_2026_12_31_and_cross_topic_uniqueness() -> None:
    from collections import Counter
    from pipeline.main import _apply_zackd_props
    from pipeline.models import (
        RemotionProps,
        RenderedSceneProps,
        ShortBlueprint,
        _ZACKD_ALL_ENVIRONMENTS,
        _ZACKD_ALL_RIGS,
        resolve_topic_rig_pool,
    )
    from pipeline.script_generator import (
        _assign_scene_visual_diversity,
        _ZACKD_TRANSITION_CYCLE,
    )

    assert "hard_match" not in _ZACKD_TRANSITION_CYCLE

    # Reproduce live run 52914635535 (2026-12-31): IRS Retirement with ALL identical env/mood/cutaway,
    # repeated money_flow_scale/receipt_printer, cereal box shrink_package, and 3x hard_match spam.
    llm_scenes = [
        {
            "scene_type": "hook_split",
            "kicker": "IRS MATCH",
            "headline": "FREE 50% BONUS",
            "left_label": "You Save",
            "left_value": "$2,000",
            "right_label": "IRS Adds",
            "right_value": "+$1,000",
            "visual_rig": "money_flow_scale",
            "environment_id": "bank_vault_desk",
            "lighting_mood": "clinical_white",
            "cutaway_style": "cross_section",
            "transition_in": "hard_match",
            "narration": "What happens when the IRS matches your retirement deposit?",
            "sfx": "hook_hit",
        },
        {
            "scene_type": "receipt_breakdown",
            "receipt_title": "SAVER MATCH",
            "items": [
                {"label": "Your Deposit", "amount": "$2,000", "highlight": False, "tag": "PUT IN"},
                {"label": "Federal Match", "amount": "$1,000", "highlight": True, "tag": "50% ADD"},
            ],
            "total_label": "Total Added",
            "total_value": "$3,000",
            "stamp_text": "FEDERAL MATCH",
            "visual_rig": "receipt_printer",
            "environment_id": "bank_vault_desk",
            "lighting_mood": "clinical_white",
            "cutaway_style": "cross_section",
            "transition_in": "hard_match",
            "narration": "Starting next tax year, eligible savers earn a fifty percent match,",
            "sfx": "xray_scan",
        },
        {
            "scene_type": "dollar_split",
            "split_title": "CONTRIBUTION SPLIT",
            "total_bill": "$3,000",
            "segments": [
                {"label": "Worker Cash", "share_pct": 67, "display_amount": "$2,000", "highlight": False},
                {"label": "Treasury Add", "share_pct": 33, "display_amount": "$1,000", "highlight": True},
            ],
            "footnote": "Direct retirement deposit",
            "visual_rig": "money_flow_scale",
            "environment_id": "bank_vault_desk",
            "lighting_mood": "clinical_white",
            "cutaway_style": "cross_section",
            "transition_in": "dolly_through",
            "narration": "sending up to one thousand dollars straight into retirement accounts,",
            "sfx": "coin_clink",
        },
        {
            "scene_type": "stat_counter",
            "eyebrow": "MATCH RATE",
            "number_prefix": "",
            "target_number": 50,
            "number_suffix": "%",
            "decimals": 0,
            "caption": "Treasury deposit match up to cap",
            "visual_rig": "shrink_package",
            "environment_id": "bank_vault_desk",
            "lighting_mood": "clinical_white",
            "cutaway_style": "cross_section",
            "transition_in": "whip_left",
            "narration": "replacing the old credit with direct compounding retirement dollars,",
            "sfx": "tick",
        },
        {
            "scene_type": "bar_chart",
            "chart_title": "CREDIT VS MATCH",
            "bars": [
                {"label": "Old Credit", "value": 1, "display_value": "Tax Cut", "highlight": False},
                {"label": "New Match", "value": 2, "display_value": "Deposit", "highlight": True},
            ],
            "footnote": "Tax refund vs invested deposit",
            "visual_rig": "receipt_printer",
            "environment_id": "bank_vault_desk",
            "lighting_mood": "clinical_white",
            "cutaway_style": "cross_section",
            "transition_in": "hard_match",
            "narration": "locking those federal dollars inside your account instead of cash refunds,",
            "sfx": "stamp",
        },
        {
            "scene_type": "loop_closer",
            "takeaway_label": "CHECK YOUR FILING",
            "payoff_headline": "Claim The 50% Retirement Match",
            "loop_prompt": "FOLLOW THE MATH ->",
            "visual_rig": "money_flow_scale",
            "environment_id": "bank_vault_desk",
            "lighting_mood": "clinical_white",
            "cutaway_style": "cross_section",
            "transition_in": "whip_right",
            "narration": "so skipping one checkbox leaves free money behind which explains",
            "sfx": "whoosh",
        },
    ]

    choreographed = _assign_scene_visual_diversity(
        [dict(s) for s in llm_scenes],
        primary_rig="money_flow_scale",
        primary_env="bank_vault_desk",
        primary_cutaway="cross_section",
        title="Why the IRS Adds 50 Percent to Retirement",
        topic_slug="irs-savers-match-2027",
        sub_niche="us_business_money",
        primary_lighting_mood="clinical_white",
    )

    bp = ShortBlueprint(
        hook_style="hidden_mechanism",
        sub_niche="us_business_money",
        accent_color="#22C55E",
        title="Why the IRS Adds 50 Percent to Retirement",
        description="Treasury matches eligible retirement contributions directly inside accounts.",
        tags=["irs", "retirement", "savers match", "taxes", "american markup"],
        pinned_comment="Will you claim the federal retirement match next year?",
        visual_mode="macro_object",
        visual_rig="money_flow_scale",
        environment_id="bank_vault_desk",
        cutaway_style="cross_section",
        lighting_mood="clinical_white",
        xray_focus="federal contribution match",
        scenes=llm_scenes,
    )
    raw_props = RemotionProps(
        runId="2026-12-31",
        fps=30,
        totalDurationInFrames=540,
        accentColor="#22C55E",
        seriesBadge="AMERICAN MARKUP",
        musicFile="sfx/ambient_bed.wav",
        scenes=[
            RenderedSceneProps(
                scene_type=s["scene_type"],
                durationInFrames=90,
                startFrame=i * 90,
                audioFile=f"render_audio/scene_{i}.wav",
                sfx=s["sfx"],
                captions=[],
                data=s,
            )
            for i, s in enumerate(llm_scenes)
        ],
    )
    applied = _apply_zackd_props(raw_props, bp, topic_slug="irs-savers-match-2027", topic_title=bp.title)

    for label, rigs, envs, moods, cutaways, transitions in (
        (
            "assign",
            [s["visual_rig"] for s in choreographed],
            [s["environment_id"] for s in choreographed],
            [s["lighting_mood"] for s in choreographed],
            [s["cutaway_style"] for s in choreographed],
            [s["transition_in"] for s in choreographed],
        ),
        (
            "apply",
            [s.visualRig for s in applied.scenes],
            [s.environmentId for s in applied.scenes],
            [s.lightingMood for s in applied.scenes],
            [s.cutawayStyle for s in applied.scenes],
            [s.transitionIn for s in applied.scenes],
        ),
    ):
        assert len(set(rigs)) == 6, f"{label}: expected 6 unique rigs, got {rigs}"
        assert "tax_match_vault" in rigs, f"{label}: missing tax_match_vault in {rigs}"
        assert "shrink_package" not in rigs, f"{label}: leaked shrink_package in {rigs}"
        middle_envs = envs[1:-1]
        assert max(Counter(middle_envs).values()) <= 2, f"{label}: repeated middle env {middle_envs}"
        for i in range(1, len(envs)):
            assert envs[i] != envs[i - 1], f"{label}: consecutive duplicate env at {i}: {envs}"
        for i in range(1, len(moods) - 1):
            assert moods[i] != moods[i - 1], f"{label}: consecutive duplicate mood at {i}: {moods}"
        assert len(set(cutaways)) >= 3, f"{label}: expected varied cutaways, got {cutaways}"
        for i in range(1, len(cutaways)):
            assert cutaways[i] != cutaways[i - 1], f"{label}: consecutive duplicate cutaway at {i}: {cutaways}"
        assert transitions.count("hard_match") == 0, f"{label}: hard_match spam survived: {transitions}"

    # Cross-topic uniqueness across 5 diverse high-RPM US topics (6 scenes each)
    diverse_topics = [
        ("Why the IRS Adds 50 Percent to Retirement", "us_business_money", "tax_match_vault"),
        ("Why Your Monthly Mortgage Payment Jumped 38%", "consumer_economics", "housing_deed_model"),
        ("Why Your Electric Utility Bill Added Grid Fees", "consumer_economics", "utility_grid_meter"),
        ("Why Airlines Charge $65 Carry-On Baggage Fees", "consumer_economics", "airline_cabin_seat"),
        ("Why AI Labs Pay $30,000 For One Nvidia GPU", "ai_business_models", "ai_chip_server"),
    ]
    for title, niche, expected_hero in diverse_topics:
        pool = resolve_topic_rig_pool(title, sub_niche=niche)
        assert len(pool) >= 6, f"{title}: pool < 6 ({pool})"
        assert expected_hero in pool, f"{title}: missing {expected_hero} in {pool}"
        assert "shrink_package" not in pool, f"{title}: shrink_package leaked into {pool}"
        dummy = [
            {
                "scene_type": st,
                "visual_rig": pool[0],
                "environment_id": "bank_vault_desk",
                "lighting_mood": "clinical_white",
                "cutaway_style": "cross_section",
                "transition_in": "hard_match",
                "narration": "Test narration words for diversity.",
                "sfx": "whoosh",
            }
            for st in ("hook_split", "receipt_breakdown", "dollar_split", "stat_counter", "bar_chart", "loop_closer")
        ]
        out = _assign_scene_visual_diversity(
            dummy,
            primary_rig=pool[0],
            primary_env="bank_vault_desk",
            primary_cutaway="cross_section",
            title=title,
            sub_niche=niche,
            primary_lighting_mood="clinical_white",
        )
        rigs = [s["visual_rig"] for s in out]
        assert len(set(rigs)) == 6
        assert all(r in _ZACKD_ALL_RIGS for r in rigs)
        assert all(s["environment_id"] in _ZACKD_ALL_ENVIRONMENTS for s in out)
        assert all(s["transition_in"] != "hard_match" for s in out)
        for i in range(1, 5):
            assert out[i]["environment_id"] != out[i - 1]["environment_id"]
            assert out[i]["lighting_mood"] != out[i - 1]["lighting_mood"]

    # Domain specialist rig / rerouted primary_rig must prefer its canonical default environment
    # over a generic mismatched blueprint.environment_id (e.g. "bank_vault_desk" on IRS topic).
    from pipeline.script_generator import _resolve_zackd_fields

    irs_fields_direct = _resolve_zackd_fields(
        "macro_object",
        "tax_match_vault",
        "federal contribution match",
        raw_env="bank_vault_desk",
        title="Why the IRS Adds 50 Percent to Retirement",
        topic_slug="irs-savers-match-2027",
        sub_niche="us_business_money",
    )
    assert irs_fields_direct["visual_rig"] == "tax_match_vault"
    assert irs_fields_direct["environment_id"] == "treasury_audit_room"

    irs_fields_rerouted = _resolve_zackd_fields(
        "macro_object",
        "shrink_package",
        "federal contribution match",
        raw_env="bank_vault_desk",
        title="Why the IRS Adds 50 Percent to Retirement",
        topic_slug="irs-savers-match-2027",
        sub_niche="us_business_money",
    )
    assert irs_fields_rerouted["visual_rig"] == "tax_match_vault"
    assert irs_fields_rerouted["environment_id"] == "treasury_audit_room"

    bp_irs_specialist = bp.model_copy(
        update={"visual_rig": "tax_match_vault", "environment_id": "bank_vault_desk"}
    )
    applied_specialist = _apply_zackd_props(
        raw_props,
        bp_irs_specialist,
        topic_slug="irs-savers-match-2027",
        topic_title=bp_irs_specialist.title,
    )
    assert applied_specialist.visualRig == "tax_match_vault"
    assert applied_specialist.environmentId == "treasury_audit_room"

    # Non-specialist matching rig still preserves intentional environment pairing (e.g. card_terminal + bank_vault_desk).
    preserved = _resolve_zackd_fields(
        "macro_object",
        "card_terminal",
        "3% hidden swipe toll",
        raw_env="bank_vault_desk",
        title="Why Credit Cards Charge 3% Swipe Fees",
        sub_niche="fintech_and_cards",
    )
    assert preserved["visual_rig"] == "card_terminal"
    assert preserved["environment_id"] == "bank_vault_desk"


def test_telegram_failure_marks_telegram_failed_and_raises(tmp_path, monkeypatch) -> None:
    from types import SimpleNamespace
    from pipeline import main as pm
    from pipeline import telegram_notifier as tn
    from pipeline.models import CriticVerdict, RemotionProps, RenderedSceneProps

    # 1. send_short_preview raises RuntimeError when credentials & recipients are set and delivered == 0
    mp4 = tmp_path / "preview.mp4"
    mp4.write_bytes(b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 512)
    bp = pm._demo_blueprint()

    class _FailClient:
        def __init__(self, *a, **kw) -> None:
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a) -> bool:
            return False

        def post(self, url, **kwargs):
            raise tn.httpx.ConnectError("network down")

    monkeypatch.setattr(tn.httpx, "Client", _FailClient)
    with pytest.raises(RuntimeError, match="failed for all"):
        tn.send_short_preview(
            bot_token="bot-tok",
            chat_id="12345",
            mp4_path=mp4,
            blueprint=bp,
            youtube_video_id=None,
            duration_seconds=25.0,
            source_url="https://example.com",
        )

    # Skipped when token/chat missing returns 0 without raising
    assert (
        tn.send_short_preview(
            bot_token="",
            chat_id="",
            mp4_path=mp4,
            blueprint=bp,
            youtube_video_id=None,
            duration_seconds=25.0,
            source_url="https://example.com",
        )
        == 0
    )

    # 2. main.run_daily writes publish_status='telegram_failed' (NOT 'rendered') so ci_precheck retries
    recorded_statuses: list[str] = []

    class RecordingDB:
        def __init__(self, _url: str):
            pass

        def ensure_schema(self, _sql) -> None:
            pass

        def get_video_by_run_id(self, run_id: str):
            return None

        def get_recent_topic_slugs_and_titles(self, limit: int = 300):
            return []

        def get_prompt_weights(self):
            return {}

        def insert_topic_if_new(self, cand, status="queued"):
            return "00000000-0000-0000-0000-000000000099"

        def upsert_video_run(self, **kw) -> None:
            recorded_statuses.append(str(kw["publish_status"]))

    fake_settings = SimpleNamespace(
        root_dir=tmp_path,
        remotion_dir=tmp_path / "remotion",
        models_dir=tmp_path / "models",
        assets_dir=tmp_path / "assets",
        out_dir=tmp_path / "out",
        database_url="postgresql://mock/mock",
        gemini_api_key="dummy",
        gemini_model="gemini-2.5-flash",
        kokoro_model_path=tmp_path / "m.onnx",
        kokoro_voices_path=tmp_path / "v.bin",
        kokoro_voice="af_heart",
        kokoro_voice_pool=["af_heart"],
        kokoro_speed=1.05,
        youtube_client_id="",
        youtube_client_secret="",
        youtube_refresh_token="",
        youtube_privacy_status="scheduled",
        youtube_publish_time_utc="20:00",
        youtube_daily_quota_limit=4800,
        youtube_synthetic_media=False,
        youtube_public_stats_viewable=False,
        youtube_upload_enabled=False,
        telegram_bot_token="bot-tok",
        telegram_chat_id="12345",
        telegram_extra_chat_ids=(),
        pexels_api_key="",
        remotion_concurrency=1,
        fps=30,
        dry_run=True,
    )
    (tmp_path / "sql").mkdir(parents=True, exist_ok=True)
    (tmp_path / "sql" / "001_init.sql").write_text("", encoding="utf-8")
    topic = TopicCandidate(
        slug="tg-fail-topic",
        title=bp.title,
        source_name="Test",
        source_url="https://example.com",
        summary="Telegram failure retry test summary.",
    )
    monkeypatch.setattr(pm, "load_settings", lambda: fake_settings)
    monkeypatch.setattr(pm, "ensure_audio_assets", lambda p: None)
    monkeypatch.setattr(pm, "ensure_kokoro_models", lambda p: (tmp_path / "m.onnx", tmp_path / "v.bin"))
    monkeypatch.setattr(pm, "NeonDB", RecordingDB)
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
            accentColor="#22C55E",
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
    monkeypatch.setattr(pm, "populate_scene_broll", lambda **kw: kw["props"])
    monkeypatch.setattr(pm, "render_short_mp4", lambda **kw: kw["output_mp4"])
    monkeypatch.setattr(pm, "generate_thumbnail", lambda **kw: kw["output_path"])
    monkeypatch.setattr(pm, "verify_rendered_mp4", lambda *a, **kw: {"ok": True, "errors": [], "warnings": [], "metrics": {}})
    monkeypatch.setattr(
        pm,
        "send_short_preview",
        lambda **kw: (_ for _ in ()).throw(RuntimeError("Telegram delivery failed")),
    )

    with pytest.raises(RuntimeError, match="Telegram delivery failed"):
        pm.run_daily(pm.parse_args(["--dry-run", "--run-id=tg-fail-01"]))
    assert recorded_statuses == ["telegram_failed"]

    from scripts.ci_precheck import RENDERED_STATUSES
    assert "telegram_failed" not in RENDERED_STATUSES


def test_ensure_telegram_size_mp4_skips_small_and_squeezes_oversized(tmp_path, monkeypatch) -> None:
    from pathlib import Path
    from types import SimpleNamespace
    from pipeline import renderer as pr

    small = tmp_path / "small.mp4"
    small.write_bytes(b"x" * 1024)
    assert pr.ensure_telegram_size_mp4(small, max_mb=46.0) == small

    big = tmp_path / "big.mp4"
    big.write_bytes(b"x" * (2 * 1024 * 1024))  # 2 MB > max_mb=1.0 test cap
    seen_cmds: list[list[str]] = []

    def fake_run(cmd, *, capture_output=False, text=False, check=False):
        seen_cmds.append(cmd)
        if cmd[0] == "ffprobe":
            return SimpleNamespace(returncode=0, stdout="180.0\n", stderr="")
        out_path = Path(cmd[-1])
        out_path.write_bytes(b"z" * (512 * 1024))
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(pr.shutil, "which", lambda name: name if name in {"ffmpeg", "ffprobe"} else None)
    monkeypatch.setattr(pr.subprocess, "run", fake_run)

    squeezed = pr.ensure_telegram_size_mp4(big, max_mb=1.0)
    assert squeezed == tmp_path / "big_tg.mp4"
    assert squeezed.exists()
    assert squeezed.stat().st_size < big.stat().st_size
    assert any("-b:v" in cmd and "-c:v" in cmd for cmd in seen_cmds)
    assert big.exists()  # Original master file kept untouched for YouTube upload


def test_custom_diorama_schema_aliases_and_remotion_json_contract() -> None:
    import re
    from pipeline.models import (
        Custom3DSceneProps,
        _DIORAMA_LAYOUTS,
        _STUDIO_BACKDROP_STYLES,
        _STUDIO_PART_FINISHES,
        _STUDIO_PART_KINDS,
        _STUDIO_PART_MOTIONS,
        _STUDIO_PART_ROLES,
        _STUDIO_SURFACE_FINISHES,
        _ZACKD_ALL_RIGS,
    )
    from pipeline.script_generator import (
        Custom3DPartDTO,
        Custom3DSceneDTO,
        GeminiBlueprintDTO,
        GeminiSceneDTO,
        HookSplitPayload,
        LoopCloserPayload,
        ReceiptBreakdownPayload,
        ReceiptLineItemPayload,
        StatCounterPayload,
        DollarSplitPayload,
        DollarSplitSegmentPayload,
        _dto_to_blueprint,
    )
    from pipeline.main import _apply_zackd_props
    from pipeline.models import RemotionProps, RenderedSceneProps

    assert "custom_diorama" in _ZACKD_ALL_RIGS
    assert len(_STUDIO_PART_KINDS) == 28
    assert len(_DIORAMA_LAYOUTS) == 6
    assert len(_STUDIO_SURFACE_FINISHES) == 6
    assert len(_STUDIO_BACKDROP_STYLES) == 6
    assert len(_STUDIO_PART_FINISHES) == 11
    assert len(_STUDIO_PART_MOTIONS) == 8
    assert len(_STUDIO_PART_ROLES) == 6

    # Both snake_case and camelCase accepted on DTOs
    snake_dto = Custom3DSceneDTO.model_validate(
        {
            "layout": "hero_center",
            "surface_finish": "walnut_wood",
            "backdrop_style": "tile_wall",
            "accent_hex": "#10B981",
            "secondary_hex": "#F59E0B",
            "prop_group_tag": "starbucks\u2014float",
            "parts": [
                {"part": "coffee_cup_cutaway", "role": "hero", "label": "Float\u2014Pool", "value": "$1.8B\u20130%", "fill_ratio": 0.8},
                {"part": "smartphone_slate", "role": "conduit", "label": "App Balance", "value": "$1.8B", "fill_ratio": 1.5},
            ],
        }
    )
    assert snake_dto.surface_finish == "walnut_wood"
    assert snake_dto.backdrop_style == "tile_wall"
    assert snake_dto.parts[0].fill_ratio == 0.8

    camel_dto = Custom3DSceneDTO.model_validate(
        {
            "layout": "duo_comparison",
            "surfaceFinish": "clinical_corian",
            "backdropStyle": "grid_blueprint",
            "accentHex": "#06B6D4",
            "secondaryHex": "#F43F5E",
            "propGroupTag": "ozempic_glp1",
            "parts": [
                {"part": "pharma_autoinjector_pen", "role": "left", "label": "US Price", "value": "$936", "fillRatio": 0.9},
                {"part": "pharma_vial_tray", "role": "right", "label": "EU Price", "value": "$93", "fillRatio": 0.2},
            ],
        }
    )
    assert camel_dto.surface_finish == "clinical_corian"
    assert camel_dto.backdrop_style == "grid_blueprint"
    assert camel_dto.parts[1].fill_ratio == 0.2

    # Custom3DSceneProps strips em/en-dashes and clamps fillRatio/lengths cleanly
    clean_model = Custom3DSceneProps.model_validate(
        {
            "layout": "hero_center",
            "surfaceFinish": "walnut_wood",
            "backdropStyle": "tile_wall",
            "accentHex": "#10B981",
            "secondaryHex": "#F59E0B",
            "propGroupTag": "long\u2014tag\u2013" + ("x" * 40),
            "parts": [
                {"part": "coffee_cup_cutaway", "label": "A\u2014B " + ("L" * 30), "value": "5\u201315% " + ("9" * 20), "fillRatio": 0.01},
                {"part": "smartphone_slate", "label": "App", "value": "$1.8B", "fillRatio": 2.4},
            ],
        }
    )
    assert len(clean_model.propGroupTag or "") <= 32
    assert "\u2014" not in (clean_model.propGroupTag or "")
    assert "\u2013" not in (clean_model.propGroupTag or "")
    assert len(clean_model.parts[0].label or "") <= 20
    assert len(clean_model.parts[0].value or "") <= 16
    assert "\u2014" not in (clean_model.parts[0].label or "")
    assert "\u2013" not in (clean_model.parts[0].value or "")
    assert clean_model.parts[0].fillRatio == 0.05
    assert clean_model.parts[1].fillRatio == 1.0

    # Gemini DTO omitting visual_rig while supplying custom_3d_scene defaults to custom_diorama
    # and _apply_zackd_props preserves custom_diorama + lifts camelCase custom3dScene JSON contract
    dto = GeminiBlueprintDTO(
        hook_style="hidden_mechanism",
        sub_niche="consumer_economics",
        accent_color="#10B981",
        title="How Starbucks Holds $1.8B in Gift Card Float",
        description="Starbucks collects billions in prepaid app deposits before serving a latte.",
        tags=["starbucks", "coffee", "float", "gift card", "business"],
        pinned_comment="Smart bank model or free loan from coffee fans?",
        visual_mode="macro_object",
        visual_rig="custom_diorama",
        scenes=[
            GeminiSceneDTO(
                scene_type="hook_split",
                narration="What happens when you load fifty dollars onto Starbucks?",
                sfx="hook_hit",
                custom_3d_scene=snake_dto,
                hook_split=HookSplitPayload(
                    kicker="COFFEE BANK",
                    headline="PREPAID $1.8B FLOAT",
                    left_label="You See",
                    left_value="$50 App",
                    right_label="Starbucks",
                    right_value="$1.8B Cash",
                ),
            ),
            GeminiSceneDTO(
                scene_type="receipt_breakdown",
                narration="Every prepaid reload pools inside corporate cash reserves before one cup pours,",
                sfx="xray_scan",
                visual_rig="custom_diorama",
                custom_3d_scene=Custom3DSceneDTO(
                    layout="hero_center",
                    surface_finish="walnut_wood",
                    backdrop_style="tile_wall",
                    parts=[
                        Custom3DPartDTO(part="coffee_cup_cutaway", label="DUP HERO", value="$1.8B"),
                        Custom3DPartDTO(part="cash_bale_palette", label="Cash Float", value="$1.8B"),
                    ],
                ),
                receipt_breakdown=ReceiptBreakdownPayload(
                    receipt_title="APP DEPOSIT LEDGER",
                    items=[
                        ReceiptLineItemPayload(label="Active Cards", amount="$1.6B", highlight=True, tag="FLOAT"),
                        ReceiptLineItemPayload(label="Unredeemed", amount="$0.2B", highlight=False, tag="BREAKAGE"),
                    ],
                    total_label="Stored Cash",
                    total_value="$1.8B",
                    stamp_text="ZERO INTEREST",
                ),
            ),
            GeminiSceneDTO(
                scene_type="dollar_split",
                narration="leaving zero percent interest owed to shoppers while funding store growth,",
                sfx="coin_clink",
                visual_rig="custom_diorama",
                dollar_split=DollarSplitPayload(
                    split_title="STORED VALUE SPLIT",
                    total_bill="$1.8B",
                    segments=[
                        DollarSplitSegmentPayload(label="Active Load", share_pct=89, display_amount="$1.6B", highlight=True),
                        DollarSplitSegmentPayload(label="Breakage", share_pct=11, display_amount="$0.2B", highlight=False),
                    ],
                    footnote="Annual stored value liability",
                ),
            ),
            GeminiSceneDTO(
                scene_type="stat_counter",
                narration="turning forgotten gift cards into pure operating profit for Starbucks every single year,",
                sfx="tick",
                visual_rig="custom_diorama",
                stat_counter=StatCounterPayload(
                    eyebrow="INTEREST PAID",
                    number_prefix="",
                    target_number=0,
                    number_suffix="%",
                    decimals=0,
                    caption="Paid to prepaid coffee app balances",
                ),
            ),
            GeminiSceneDTO(
                scene_type="loop_closer",
                narration="making your morning latte run work like a bank which explains",
                sfx="whoosh",
                visual_rig="custom_diorama",
                loop_closer=LoopCloserPayload(
                    takeaway_label="COFFEE FLOAT",
                    payoff_headline="Prepaid Apps Act Like Free Loans",
                    loop_prompt="CHECK YOUR BALANCE ->",
                ),
            ),
        ],
    )
    bp = _dto_to_blueprint(dto, topic_slug="evergreen-starbucks-stored-float-bank")
    assert bp.visual_rig == "custom_diorama"
    assert all(sc.visual_rig == "custom_diorama" for sc in bp.scenes)
    assert all(sc.custom_3d_scene is not None for sc in bp.scenes)
    heroes = [sc.custom_3d_scene.parts[0].part for sc in bp.scenes if sc.custom_3d_scene]
    assert len(set(heroes)) == 5, f"Duplicate hero survived deduplication: {heroes}"
    assert heroes[0] == "coffee_cup_cutaway"

    remotion_props = _apply_zackd_props(
        RemotionProps(
            runId="custom-3d-json-check",
            fps=30,
            totalDurationInFrames=450,
            accentColor="#10B981",
            seriesBadge="AMERICAN MARKUP",
            musicFile="sfx/ambient_bed.wav",
            scenes=[
                RenderedSceneProps(
                    scene_type=sc.scene_type,
                    durationInFrames=90,
                    startFrame=i * 90,
                    audioFile=f"render_audio/scene_{i}.wav",
                    sfx=sc.sfx,
                    captions=[],
                    data=sc.model_dump(exclude={"scene_type", "sfx"}),
                )
                for i, sc in enumerate(bp.scenes)
            ],
        ),
        bp,
        topic_slug="evergreen-starbucks-stored-float-bank",
        topic_title=bp.title,
    )
    assert remotion_props.visualRig == "custom_diorama"
    dumped = remotion_props.model_dump(mode="json")
    for idx, sc_json in enumerate(dumped["scenes"]):
        assert sc_json["visualRig"] == "custom_diorama"
        c3d = sc_json["custom3dScene"]
        assert c3d is not None
        assert set(c3d.keys()) == {
            "layout",
            "surfaceFinish",
            "backdropStyle",
            "accentHex",
            "secondaryHex",
            "propGroupTag",
            "parts",
        }
        assert re.match(r"^#[0-9A-Fa-f]{6}$", c3d["accentHex"])
        assert re.match(r"^#[0-9A-Fa-f]{6}$", c3d["secondaryHex"])
        assert 2 <= len(c3d["parts"]) <= 4
        for p in c3d["parts"]:
            assert set(p.keys()) == {"part", "role", "finish", "motion", "label", "value", "fillRatio"}
            assert p["part"] in _STUDIO_PART_KINDS
            assert p["label"] is None or (len(p["label"]) <= 20 and "\u2014" not in p["label"] and "\u2013" not in p["label"])
            assert p["value"] is None or (len(p["value"]) <= 16 and "\u2014" not in p["value"] and "\u2013" not in p["value"])
            assert p["fillRatio"] is None or (0.05 <= p["fillRatio"] <= 1.0)
        if idx > 0:
            prev_c3d = dumped["scenes"][idx - 1]["custom3dScene"]
            assert c3d["layout"] != prev_c3d["layout"]
            assert c3d["surfaceFinish"] != prev_c3d["surfaceFinish"]
            assert c3d["backdropStyle"] != prev_c3d["backdropStyle"]


def test_custom_diorama_unique_per_topic_kits_and_zero_repeats() -> None:
    from pipeline.main import _apply_zackd_props
    from pipeline.models import RemotionProps, RenderedSceneProps
    from pipeline.script_generator import (
        BarChartPayload,
        BarItemPayload,
        DollarSplitPayload,
        DollarSplitSegmentPayload,
        GeminiBlueprintDTO,
        GeminiSceneDTO,
        HookSplitPayload,
        LoopCloserPayload,
        ReceiptBreakdownPayload,
        ReceiptLineItemPayload,
        StatCounterPayload,
        _dto_to_blueprint,
    )

    topic_cases = [
        ("ozempic", "Why Ozempic Pens Cost $936 in the US", "consumer_economics", "pharma_autoinjector_pen", "$936"),
        ("starbucks", "How Starbucks Holds $1.8B in Gift Card Float", "fintech_and_cards", "coffee_cup_cutaway", "$1.8B"),
        ("nvidia", "Why Nvidia AI Data Centers Use Cooling Water", "ai_business_models", "gpu_heatsink_module", "30M gal"),
        ("irs", "Why the IRS Adds 50 Percent to Retirement", "us_business_money", "dossier_stamp_rig", "+$1,000"),
        ("housing", "Why Your Monthly Mortgage Payment Jumped 38%", "consumer_economics", "hydraulic_press_head", "+38%"),
    ]

    hero_sets: dict[str, set[str]] = {}
    opening_heroes: dict[str, str] = {}

    for key, title, sub_niche, expected_hero0, hook_metric in topic_cases:
        dto = GeminiBlueprintDTO(
            hook_style="hidden_mechanism",
            sub_niche=sub_niche,
            accent_color="#22C55E",
            title=title,
            description=f"Breakdown of {title} unit economics in America.",
            tags=["american markup", "economics", "pricing", "us money", key],
            pinned_comment="Fair market pricing or hidden consumer markup?",
            visual_mode="macro_object",
            visual_rig="custom_diorama",
            scenes=[
                GeminiSceneDTO(
                    scene_type="hook_split",
                    narration="What really drives this bill higher every month?",
                    sfx="hook_hit",
                    visual_rig="custom_diorama",
                    transition_in="hard_match",
                    hook_split=HookSplitPayload(
                        kicker="HIDDEN MATH",
                        headline="WHO KEEPS THE MARGIN",
                        left_label="Base Cost",
                        left_value="$10",
                        right_label="You Pay",
                        right_value=hook_metric,
                    ),
                ),
                GeminiSceneDTO(
                    scene_type="receipt_breakdown",
                    narration="Line items stack rebates, overhead, and hidden charges onto the consumer invoice,",
                    sfx="xray_scan",
                    visual_rig="custom_diorama",
                    transition_in="hard_match",
                    receipt_breakdown=ReceiptBreakdownPayload(
                        receipt_title="COST BREAKDOWN",
                        items=[
                            ReceiptLineItemPayload(label="Direct Cost", amount="$20", highlight=False, tag="BASE"),
                            ReceiptLineItemPayload(label="Markup Layer", amount=hook_metric, highlight=True, tag="MARGIN"),
                        ],
                        total_label="Total Billed",
                        total_value=hook_metric,
                        stamp_text="MARKUP",
                    ),
                ),
                GeminiSceneDTO(
                    scene_type="dollar_split",
                    narration="funneling most of each dollar straight to the dominant middleman or holder,",
                    sfx="coin_clink",
                    visual_rig="custom_diorama",
                    dollar_split=DollarSplitPayload(
                        split_title="DOLLAR FLOW SPLIT",
                        total_bill=hook_metric,
                        segments=[
                            DollarSplitSegmentPayload(label="Holder", share_pct=70, display_amount="70%", highlight=True),
                            DollarSplitSegmentPayload(label="Direct", share_pct=30, display_amount="30%", highlight=False),
                        ],
                        footnote="Primary cost split",
                    ),
                ),
                GeminiSceneDTO(
                    scene_type="stat_counter",
                    narration="locking in pricing power that keeps household costs elevated every year,",
                    sfx="tick",
                    visual_rig="custom_diorama",
                    stat_counter=StatCounterPayload(
                        eyebrow="MARKUP SHARE",
                        number_prefix="",
                        target_number=70,
                        number_suffix="%",
                        decimals=0,
                        caption="Share captured above direct unit cost",
                    ),
                ),
                GeminiSceneDTO(
                    scene_type="bar_chart",
                    narration="while alternative buyers pay far less for the exact same underlying product,",
                    sfx="stamp",
                    visual_rig="custom_diorama",
                    bar_chart=BarChartPayload(
                        chart_title="US VS BENCHMARK",
                        bars=[
                            BarItemPayload(label="Benchmark", value=30, display_value="30%", highlight=False),
                            BarItemPayload(label="US Cost", value=70, display_value="70%", highlight=True),
                        ],
                        footnote="Normalized cost comparison",
                    ),
                ),
                GeminiSceneDTO(
                    scene_type="loop_closer",
                    narration="creating the exact price wedge behind every bill which explains",
                    sfx="whoosh",
                    visual_rig="custom_diorama",
                    loop_closer=LoopCloserPayload(
                        takeaway_label="FOLLOW THE MATH",
                        payoff_headline="Hidden Layers Drive Your Bill",
                        loop_prompt="CHECK THE BREAKDOWN ->",
                    ),
                ),
            ],
        )
        bp = _dto_to_blueprint(dto, topic_slug=f"topic-{key}")
        assert all(sc.visual_rig == "custom_diorama" for sc in bp.scenes)

        applied = _apply_zackd_props(
            RemotionProps(
                runId=f"run-{key}",
                fps=30,
                totalDurationInFrames=540,
                accentColor="#22C55E",
                seriesBadge="AMERICAN MARKUP",
                musicFile="sfx/ambient_bed.wav",
                scenes=[
                    RenderedSceneProps(
                        scene_type=sc.scene_type,
                        durationInFrames=90,
                        startFrame=i * 90,
                        audioFile=f"render_audio/scene_{i}.wav",
                        sfx=sc.sfx,
                        captions=[],
                        data=sc.model_dump(exclude={"scene_type", "sfx"}),
                    )
                    for i, sc in enumerate(bp.scenes)
                ],
            ),
            bp,
            topic_slug=f"topic-{key}",
            topic_title=title,
        )

        heroes = [sc.custom3dScene.parts[0].part for sc in applied.scenes if sc.custom3dScene]
        assert len(heroes) == 6
        assert len(set(heroes)) == 6, f"{key}: repeated hero part in {heroes}"
        assert heroes[0] == expected_hero0, f"{key}: expected hero0={expected_hero0}, got {heroes}"
        opening_heroes[key] = heroes[0]
        hero_sets[key] = set(heroes)

        for i, sc in enumerate(applied.scenes):
            c3d = sc.custom3dScene
            assert c3d is not None
            parts_list = [p.part for p in c3d.parts]
            assert len(set(parts_list)) == len(parts_list), f"{key} scene {i}: duplicate part in scene {parts_list}"
            assert sc.transitionIn != "hard_match", f"{key} scene {i}: hard_match leaked"
            if i > 0:
                prev = applied.scenes[i - 1]
                assert prev.custom3dScene is not None
                assert c3d.layout != prev.custom3dScene.layout
                assert c3d.surfaceFinish != prev.custom3dScene.surfaceFinish
                assert c3d.backdropStyle != prev.custom3dScene.backdropStyle
                assert sc.environmentId != prev.environmentId
                assert sc.cutawayStyle != prev.cutawayStyle
                if i < len(applied.scenes) - 1:
                    assert sc.lightingMood != prev.lightingMood

        # Hook scene carries grounded topic metric in its 3D part labels/values
        hook_values = " ".join(p.value or "" for p in applied.scenes[0].custom3dScene.parts)
        assert hook_metric in hook_values, f"{key}: expected {hook_metric} in hook 3D parts {hook_values}"

    # All 5 core topic families open with unique bespoke hero objects and distinct part sets
    assert len(set(opening_heroes.values())) == 5
    keys = list(hero_sets.keys())
    for i in range(len(keys)):
        for j in range(i + 1, len(keys)):
            assert hero_sets[keys[i]] != hero_sets[keys[j]], f"Identical hero sets for {keys[i]} and {keys[j]}"

    # Additional domain spot-checks from the 28-part catalog
    from pipeline.script_generator import synthesize_custom_3d_scene

    extra_checks = [
        ("Why Gas Station Prices Lag Oil Drops", "fuel_pump_unit"),
        ("Why Netflix Raised Ad-Free TV Plans", "curved_tv_monitor"),
        ("Why Concert Tickets Add 35% Fees", "ticket_kiosk_gate"),
        ("Why US Student Debt Topped $1.7 Trillion", "graduation_cap_scroll"),
        ("Why Rooftop Solar Loans Add Hidden Fees", "solar_panel_array"),
        ("Why EV Battery Packs Drive Repair Bills", "ev_battery_pack"),
        ("Why Limited Sneaker Drops Cost $400", "sneaker_display_box"),
        ("Why Grocery Cartons Keep Shrinking", "grocery_carton_pack"),
        ("Why Canned Soda Prices Doubled", "aluminum_soda_can"),
        ("Why Delta Flights Charge $65 Carry-Ons", "airplane_tail_fin"),
    ]
    for title, expected_part in extra_checks:
        built = synthesize_custom_3d_scene(title=title, scene_index=0, total_scenes=6)
        assert built["parts"][0]["part"] == expected_part, f"{title}: got {built['parts'][0]['part']}"


def test_custom_diorama_demo_and_longform_preserve_bespoke_scenes() -> None:
    from pipeline.main import _apply_zackd_props, _demo_blueprint
    from pipeline.models import RemotionProps, RenderedSceneProps
    from pipeline.longform import LongFormBlueprintDTO, LongFormChapterDTO, _dto_to_longform_blueprint
    from pipeline.script_generator import GeminiSceneDTO, HookSplitPayload, LoopCloserPayload, StatCounterPayload

    demo = _demo_blueprint()
    demo_props = _apply_zackd_props(
        RemotionProps(
            runId="demo-custom-diorama",
            fps=30,
            totalDurationInFrames=len(demo.scenes) * 90,
            accentColor="#22C55E",
            seriesBadge="AMERICAN MARKUP",
            musicFile="sfx/ambient_pulse.wav",
            scenes=[
                RenderedSceneProps(
                    scene_type=sc.scene_type,
                    durationInFrames=90,
                    startFrame=i * 90,
                    audioFile=f"render_audio/scene_{i}.wav",
                    sfx=sc.sfx,
                    captions=[],
                    data=sc.model_dump(exclude={"scene_type", "sfx"}),
                )
                for i, sc in enumerate(demo.scenes)
            ],
        ),
        demo,
        topic_slug="evergreen-credit-card-interchange-fees",
        topic_title=demo.title,
    )
    assert demo_props.visualRig == "custom_diorama"
    assert all(sc.visualRig == "custom_diorama" for sc in demo_props.scenes)
    demo_heroes = [sc.custom3dScene.parts[0].part for sc in demo_props.scenes if sc.custom3dScene]
    assert len(demo_heroes) == 7
    assert len(set(demo_heroes)) == 7
    for i in range(1, len(demo_props.scenes)):
        curr = demo_props.scenes[i]
        prev = demo_props.scenes[i - 1]
        assert curr.custom3dScene.layout != prev.custom3dScene.layout
        assert curr.custom3dScene.surfaceFinish != prev.custom3dScene.surfaceFinish
        assert curr.custom3dScene.backdropStyle != prev.custom3dScene.backdropStyle
        assert curr.environmentId != prev.environmentId
        assert curr.cutawayStyle != prev.cutawayStyle
        assert curr.transitionIn != "hard_match"

    # Long-form 12-scene documentary preserves custom_diorama with zero repeated hero parts
    lf_filler = (
        "Every single month American drivers see pump prices jump far faster than crude oil futures drop, "
        "because regional refining bottlenecks, state taxes, and station margin spreads absorb the swing before you fill up."
    )
    lf_dto = LongFormBlueprintDTO(
        hook_style="hidden_mechanism",
        sub_niche="consumer_economics",
        accent_color="#F59E0B",
        title="Why Gas Station Prices Rise Fast And Fall Slowly",
        description="A deep dive into crude oil barrels, refinery spreads, and retail fuel pump pricing across America.",
        tags=["gas prices", "oil barrel", "fuel pump", "refinery", "economics"],
        pinned_comment="Is rocket-and-feather fuel pricing competition or lock-in?",
        visual_mode="macro_object",
        visual_rig="custom_diorama",
        chapters=[
            LongFormChapterDTO(
                chapter_title=f"Chapter {ch_i + 1} Fuel Economics",
                scenes=[
                    GeminiSceneDTO(
                        scene_type="hook_split" if (ch_i == 0 and sc_i == 0) else ("loop_closer" if (ch_i == 3 and sc_i == 2) else ("stat_counter" if sc_i % 2 == 0 else "callout_card")),
                        narration=(
                            "Why do pump prices spike overnight yet crawl down for weeks?"
                            if (ch_i == 0 and sc_i == 0)
                            else ("Next time crude oil tumbles, watch how slowly the street sign drops inside every neighborhood fuel station." if (ch_i == 3 and sc_i == 2) else lf_filler)
                        ),
                        sfx="hook_hit" if (ch_i == 0 and sc_i == 0) else ("whoosh" if (ch_i == 3 and sc_i == 2) else "tick"),
                        visual_rig="custom_diorama",
                        hook_split=HookSplitPayload(
                            kicker="FUEL SPREAD",
                            headline="CRUDE DROPS PUMP STAYS",
                            left_label="Oil Drop",
                            left_value="-20%",
                            right_label="Pump Cut",
                            right_value="-4%",
                        ) if (ch_i == 0 and sc_i == 0) else None,
                        loop_closer=LoopCloserPayload(
                            takeaway_label="FUEL SPREAD",
                            payoff_headline="Stations Delay Price Drops",
                            loop_prompt="WATCH THE PUMP ->",
                        ) if (ch_i == 3 and sc_i == 2) else None,
                        stat_counter=StatCounterPayload(
                            eyebrow=f"STEP {ch_i * 3 + sc_i}",
                            number_prefix="$",
                            target_number=3.5 + sc_i * 0.2,
                            number_suffix="",
                            decimals=2,
                            caption="Average gallon price spread component",
                        ) if not ((ch_i == 0 and sc_i == 0) or (ch_i == 3 and sc_i == 2)) and sc_i % 2 == 0 else None,
                        callout_card={
                            "badge": f"STAGE {ch_i + 1}",
                            "headline": "Refinery Margins Hold Firm",
                            "highlight_phrase": "+$0.45/GAL",
                            "subtext": "Regional supply bottlenecks keep wholesale costs high.",
                        } if not ((ch_i == 0 and sc_i == 0) or (ch_i == 3 and sc_i == 2)) and sc_i % 2 == 1 else None,
                    )
                    for sc_i in range(3)
                ],
            )
            for ch_i in range(4)
        ],
    )
    lf_bp = _dto_to_longform_blueprint(lf_dto, topic_slug="gas-pump-spread")
    assert lf_bp.visual_rig == "custom_diorama"
    assert len(lf_bp.scenes) == 12
    assert all(sc.visual_rig == "custom_diorama" for sc in lf_bp.scenes)
    lf_heroes = [sc.custom_3d_scene.parts[0].part for sc in lf_bp.scenes if sc.custom_3d_scene]
    assert len(set(lf_heroes)) == 12
    assert lf_heroes[0] == "fuel_pump_unit"
    assert "oil_barrel_drum" in lf_heroes


def test_custom_diorama_topic_env_rotation_and_distinct_part_labels() -> None:
    from collections import Counter
    from pipeline.main import _apply_zackd_props
    from pipeline.models import RemotionProps, RenderedSceneProps, resolve_topic_env_rotation
    from pipeline.script_generator import (
        BarChartPayload,
        BarItemPayload,
        DollarSplitPayload,
        DollarSplitSegmentPayload,
        GeminiBlueprintDTO,
        GeminiSceneDTO,
        HookSplitPayload,
        LoopCloserPayload,
        ReceiptBreakdownPayload,
        ReceiptLineItemPayload,
        StatCounterPayload,
        _dto_to_blueprint,
        synthesize_custom_3d_scene,
    )

    assert resolve_topic_env_rotation("Why Ozempic Costs $936", "ozempic-us", "consumer_economics") == (
        "clinic_pharmacy_counter",
        "treasury_audit_room",
        "datacenter_aisle",
        "warehouse_scale_bay",
        "subscription_office",
    )
    assert resolve_topic_env_rotation("Why Nvidia AI Centers Use Cooling Water", "nvidia-water", "ai_business_models") == (
        "datacenter_aisle",
        "warehouse_scale_bay",
        "trading_floor_wall",
        "port_customs_dock",
        "treasury_audit_room",
    )
    assert resolve_topic_env_rotation("How Starbucks Holds $1.8B Float", "starbucks-float", "fintech_and_cards") == (
        "retail_checkout",
        "grocery_aisle",
        "subscription_office",
        "warehouse_scale_bay",
        "bank_vault_desk",
    )
    assert resolve_topic_env_rotation("Why Gas Prices Spike", "gas-prices", "consumer_economics")[0] == "port_customs_dock"
    assert resolve_topic_env_rotation("Why Mortgages Jumped", "mortgage-rates", "consumer_economics")[0] == "suburban_street_plot"
    assert resolve_topic_env_rotation("Why IRS Matches 401k", "irs-match", "us_business_money")[0] == "treasury_audit_room"
    assert resolve_topic_env_rotation("Why Ticketmaster Adds Fees", "live-tickets", "consumer_economics")[0] == "airport_gate_desk"

    def _build_dto(title: str, sub_niche: str, bad_env: str, middle_env: str | None = None) -> GeminiBlueprintDTO:
        return GeminiBlueprintDTO(
            hook_style="hidden_mechanism",
            sub_niche=sub_niche,
            accent_color="#06B6D4",
            title=title,
            description=f"Breakdown of {title} unit economics in the United States.",
            tags=["american markup", "economics", "pricing", "us money", "breakdown"],
            pinned_comment="Fair pricing model or hidden markup?",
            visual_mode="macro_object",
            visual_rig="custom_diorama",
            environment_id=bad_env,
            scenes=[
                GeminiSceneDTO(
                    scene_type="hook_split",
                    narration="What really drives this price gap inside America?",
                    sfx="hook_hit",
                    visual_rig="custom_diorama",
                    environment_id=bad_env,
                    hook_split=HookSplitPayload(
                        kicker="PRICE GAP",
                        headline="10X MARKUP GAP",
                        left_label="Peer Price",
                        left_value="$93",
                        right_label="US List",
                        right_value="$936",
                    ),
                ),
                GeminiSceneDTO(
                    scene_type="receipt_breakdown",
                    narration="Intermediary rebates and pharmacy layers stack onto every single consumer invoice,",
                    sfx="xray_scan",
                    visual_rig="custom_diorama",
                    environment_id=middle_env or "suburban_street_plot",
                    receipt_breakdown=ReceiptBreakdownPayload(
                        receipt_title="LIST VS NET",
                        items=[
                            ReceiptLineItemPayload(label="Base Drug", amount="$93", highlight=False, tag="NET"),
                            ReceiptLineItemPayload(label="US Markup", amount="$843", highlight=True, tag="GAP"),
                        ],
                        total_label="List Price",
                        total_value="$936",
                        stamp_text="10X PRICE",
                    ),
                ),
                GeminiSceneDTO(
                    scene_type="dollar_split",
                    narration="splitting each dollar across middlemen and rebate pools,",
                    sfx="coin_clink",
                    visual_rig="custom_diorama",
                    environment_id=bad_env,
                    dollar_split=DollarSplitPayload(
                        split_title="DOLLAR SPLIT",
                        total_bill="$936",
                        segments=[
                            DollarSplitSegmentPayload(label="Rebates", share_pct=60, display_amount="$562", highlight=True),
                            DollarSplitSegmentPayload(label="Direct", share_pct=40, display_amount="$374", highlight=False),
                        ],
                        footnote="Primary list price breakdown",
                    ),
                ),
                GeminiSceneDTO(
                    scene_type="stat_counter",
                    narration="leaving cash payers exposed to inflated sticker rates,",
                    sfx="tick",
                    visual_rig="custom_diorama",
                    stat_counter=StatCounterPayload(
                        eyebrow="GAP RATIO",
                        number_prefix="",
                        target_number=10,
                        number_suffix="X",
                        decimals=0,
                        caption="US list price multiple versus benchmark",
                    ),
                ),
                GeminiSceneDTO(
                    scene_type="bar_chart",
                    narration="far above what peer markets pay for the same unit,",
                    sfx="stamp",
                    visual_rig="custom_diorama",
                    bar_chart=BarChartPayload(
                        chart_title="US VS BENCHMARK",
                        bars=[
                            BarItemPayload(label="Benchmark", value=93, display_value="$93", highlight=False),
                            BarItemPayload(label="US List", value=936, display_value="$936", highlight=True),
                        ],
                        footnote="Normalized unit cost",
                    ),
                ),
                GeminiSceneDTO(
                    scene_type="loop_closer",
                    narration="explaining the hidden spread behind every bill which is why",
                    sfx="whoosh",
                    visual_rig="custom_diorama",
                    environment_id=bad_env,
                    loop_closer=LoopCloserPayload(
                        takeaway_label="PRICE SPREAD",
                        payoff_headline="Rebates Inflate Sticker Totals",
                        loop_prompt="CHECK THE MATH ->",
                    ),
                ),
            ],
        )

    def _apply(dto: GeminiBlueprintDTO, slug: str) -> RemotionProps:
        bp = _dto_to_blueprint(dto, topic_slug=slug)
        return _apply_zackd_props(
            RemotionProps(
                runId=f"env-check-{slug}",
                fps=30,
                totalDurationInFrames=540,
                accentColor="#06B6D4",
                seriesBadge="AMERICAN MARKUP",
                musicFile="sfx/ambient_bed.wav",
                scenes=[
                    RenderedSceneProps(
                        scene_type=sc.scene_type,
                        durationInFrames=90,
                        startFrame=i * 90,
                        audioFile=f"render_audio/scene_{i}.wav",
                        sfx=sc.sfx,
                        captions=[],
                        data=sc.model_dump(exclude={"scene_type", "sfx"}),
                    )
                    for i, sc in enumerate(bp.scenes)
                ],
            ),
            bp,
            topic_slug=slug,
            topic_title=bp.title,
        )

    # 1. Ozempic / pharma: NEVER bank_vault_desk or suburban_street_plot; includes clinic_pharmacy_counter
    oz_props = _apply(_build_dto("Why Ozempic Pens Cost $936 in the US", "consumer_economics", "bank_vault_desk", "suburban_street_plot"), "ozempic-us-gap")
    oz_envs = [sc.environmentId for sc in oz_props.scenes]
    assert "bank_vault_desk" not in oz_envs, oz_envs
    assert "suburban_street_plot" not in oz_envs, oz_envs
    assert "clinic_pharmacy_counter" in oz_envs, oz_envs
    assert oz_props.environmentId == "clinic_pharmacy_counter"
    assert oz_envs[0] == "clinic_pharmacy_counter"
    for i in range(1, len(oz_envs)):
        assert oz_envs[i] != oz_envs[i - 1], oz_envs
    assert max(Counter(oz_envs[1:-1]).values()) <= 2, oz_envs

    # 2. Nvidia / datacenter: opens with datacenter_aisle/warehouse_scale_bay, NEVER bank_vault_desk
    nv_props = _apply(_build_dto("Why Nvidia AI Data Centers Use Cooling Water", "ai_business_models", "bank_vault_desk", "suburban_street_plot"), "nvidia-cooling-water")
    nv_envs = [sc.environmentId for sc in nv_props.scenes]
    assert "bank_vault_desk" not in nv_envs, nv_envs
    assert "suburban_street_plot" not in nv_envs, nv_envs
    assert nv_envs[0] in {"datacenter_aisle", "warehouse_scale_bay"}, nv_envs
    assert nv_props.environmentId in {"datacenter_aisle", "warehouse_scale_bay"}
    for i in range(1, len(nv_envs)):
        assert nv_envs[i] != nv_envs[i - 1], nv_envs
    assert max(Counter(nv_envs[1:-1]).values()) <= 2, nv_envs

    # 3. Starbucks / coffee / retail: bank_vault_desk never overrides opener away from retail_checkout,
    #    but is allowed cleanly as a middle proof set.
    sb_props = _apply(_build_dto("How Starbucks Holds $1.8B in Gift Card Float", "fintech_and_cards", "bank_vault_desk", "bank_vault_desk"), "starbucks-float")
    sb_envs = [sc.environmentId for sc in sb_props.scenes]
    assert sb_envs[0] == "retail_checkout", sb_envs
    assert sb_props.environmentId == "retail_checkout"
    assert "bank_vault_desk" in sb_envs[1:-1], sb_envs
    for i in range(1, len(sb_envs)):
        assert sb_envs[i] != sb_envs[i - 1], sb_envs

    # 4. 3-part scene label deduplication: board + bar_pillar_cluster never duplicate "10X PRICE"
    deduped_3p = synthesize_custom_3d_scene(
        title="Why Ozempic Pens Cost $936 in the US",
        topic_slug="ozempic-us-gap",
        sub_niche="consumer_economics",
        scene_type="bar_chart",
        data={
            "prop_title": "10X PRICE",
            "prop_metric": "$936",
            "prop_sublabel": "LIST VS NET",
            "prop_items": [
                {"label": "US Price", "value": "$936", "highlight": True},
                {"label": "Germany", "value": "$93", "highlight": False},
            ],
        },
        existing={
            "layout": "stack_vs_board",
            "surfaceFinish": "clinical_corian",
            "backdropStyle": "tile_wall",
            "parts": [
                {"part": "pharma_autoinjector_pen", "role": "hero", "label": "OZEMPIC PEN", "value": "$936"},
                {"part": "led_price_billboard", "role": "board", "label": "10X PRICE", "value": "10X"},
                {"part": "bar_pillar_cluster", "role": "right", "label": "10X PRICE", "value": "10X"},
            ],
        },
    )
    labels_3p = [p["label"] for p in deduped_3p["parts"]]
    values_3p = [p["value"] for p in deduped_3p["parts"]]
    assert all(lbl for lbl in labels_3p), labels_3p
    assert all(val for val in values_3p), values_3p
    assert len({lbl.lower() for lbl in labels_3p}) == 3, labels_3p
    assert deduped_3p["parts"][2]["label"] != "10X PRICE"

    # 5. Sparse existing parts (<2) hits the backfill path and assigns non-null distinct labels/values
    backfilled = synthesize_custom_3d_scene(
        title="Why Ozempic Pens Cost $936 in the US",
        topic_slug="ozempic-us-gap",
        sub_niche="consumer_economics",
        scene_type="stat_counter",
        data={
            "prop_title": "US LIST GAP",
            "prop_metric": "$936",
            "prop_sublabel": "PEER AVG $93",
            "prop_items": [
                {"label": "US Price", "value": "$936", "highlight": True},
                {"label": "Peer Price", "value": "$93", "highlight": False},
            ],
        },
        existing={
            "layout": "hero_center",
            "surfaceFinish": "clinical_corian",
            "backdropStyle": "tile_wall",
            "parts": [
                {"part": "pharma_autoinjector_pen", "role": "hero"},
            ],
        },
    )
    assert len(backfilled["parts"]) >= 2
    assert all(p["label"] and p["value"] for p in backfilled["parts"]), backfilled["parts"]
    assert len({p["label"].lower() for p in backfilled["parts"]}) == len(backfilled["parts"])


def test_dto_scene_to_dict_recovers_missing_valid_scene_payload_from_metrics() -> None:
    """When Gemini omits a nested payload like `stat_counter`, recover cleanly instead of crashing Long-Form CI."""
    from pipeline import script_generator as sg

    omitted_stat = sg.GeminiSceneDTO(
        scene_type="stat_counter",
        narration="New tariffs add a fifteen percent import duty across every refined copper shipment entering US ports.",
        sfx="tick",
        callout_metric="15% TARIFF",
        prop_title="REFINED COPPER",
        prop_metric="15%",
        prop_sublabel="NEW US IMPORT DUTY",
    )
    recovered_stat = sg._dto_scene_to_dict(omitted_stat)
    assert recovered_stat["scene_type"] == "stat_counter"
    assert recovered_stat["eyebrow"] == "REFINED COPPER"
    assert recovered_stat["target_number"] == 15.0
    assert recovered_stat["number_suffix"] == "%"

    omitted_receipt = sg.GeminiSceneDTO(
        scene_type="receipt_breakdown",
        narration="Automakers pass assembly and duty fees directly onto the dealer sticker price.",
        sfx="printer_zip",
        prop_title="DEALER IMPORT BILL",
        prop_metric="$4,200",
        prop_sublabel="ADDED MARKUP",
        prop_items=[
            sg.PropItemDTO(label="Base Car", value="$28,000", highlight=False),
            sg.PropItemDTO(label="Duty Markup", value="$4,200", highlight=True),
        ],
    )
    recovered_receipt = sg._dto_scene_to_dict(omitted_receipt)
    assert recovered_receipt["scene_type"] == "receipt_breakdown"
    assert len(recovered_receipt["items"]) == 2
    assert recovered_receipt["total_value"] == "$4,200"


def test_story_direction_fields_serialize_and_demo_story_arc() -> None:
    """Demo blueprint showcases full 6-mode Zack D character story arc with clean Remotion serialization."""
    from pipeline.main import _apply_zackd_props, _demo_blueprint, _log_scene_choreography
    from pipeline.models import (
        RemotionProps,
        RenderedSceneProps,
        _STORY_SHOT_MODES,
        _VALID_ACTOR_POSES,
        _VALID_COUNTERPARTY_ROLES,
        _VALID_POV_ACTION_KINDS,
    )
    from pipeline.script_generator import _find_dash_in_obj

    bp = _demo_blueprint()
    assert _deterministic_policy_check(bp) == []
    assert _find_dash_in_obj(bp.model_dump()) is None
    assert bp.scenes[-1].loop_prompt == "FOLLOW THE MATH ->"
    assert bp.scenes[-1].loop_prompt.rstrip(" ->") != bp.scenes[-1].takeaway_label

    total_words = sum(len(sc.narration.split()) for sc in bp.scenes)
    assert 68 <= total_words <= 125

    props = _apply_zackd_props(
        RemotionProps(
            runId="story-demo-check",
            fps=30,
            totalDurationInFrames=len(bp.scenes) * 90,
            accentColor="#22C55E",
            seriesBadge="AMERICAN MARKUP",
            musicFile="sfx/ambient_pulse.wav",
            scenes=[
                RenderedSceneProps(
                    scene_type=sc.scene_type,
                    durationInFrames=90,
                    startFrame=i * 90,
                    audioFile=f"render_audio/scene_{i}.wav",
                    sfx=sc.sfx,
                    captions=[],
                    data=sc.model_dump(exclude={"scene_type", "sfx"}),
                )
                for i, sc in enumerate(bp.scenes)
            ],
        ),
        bp,
        topic_slug="evergreen-credit-card-interchange-fees",
        topic_title=bp.title,
    )
    _log_scene_choreography(props)

    dumped = props.model_dump(mode="json")
    assert _find_dash_in_obj(dumped) is None
    roundtripped = RemotionProps.model_validate(dumped)
    assert len(roundtripped.scenes) == 7

    modes = [sc.storyShotMode for sc in roundtripped.scenes]
    assert set(modes) == set(_STORY_SHOT_MODES)
    for i, sc in enumerate(roundtripped.scenes):
        assert sc.storyShotMode in _STORY_SHOT_MODES
        assert sc.actorPose in _VALID_ACTOR_POSES
        assert sc.counterpartyRole in _VALID_COUNTERPARTY_ROLES
        assert sc.povAction in _VALID_POV_ACTION_KINDS
        assert sc.worldPopups and 2 <= len(sc.worldPopups) <= 3
        for wp in sc.worldPopups:
            assert 1 <= len(wp.text) <= 18
            assert wp.subtext is None or len(wp.subtext) <= 24
            assert "\u2014" not in wp.text and "\u2013" not in wp.text
        if sc.storyShotMode in {"full_world_action", "over_shoulder_counter", "climax_reveal_push"}:
            assert sc.showCharacter is True
        if sc.storyShotMode in {"over_shoulder_counter", "climax_reveal_push"}:
            assert sc.counterpartyRole != "none"
        if sc.storyShotMode == "pov_hands_closeup":
            assert sc.showCharacter is False
            assert sc.povAction != "none"
        if i > 0:
            assert sc.storyShotMode != roundtripped.scenes[i - 1].storyShotMode


def test_story_blocking_fills_missing_fields_and_breaks_consecutive_pov() -> None:
    """Choreographer fills omitted story fields, enforces authentic counterparties, and forbids back-to-back POV."""
    from pipeline.main import _apply_zackd_props
    from pipeline.models import RemotionProps, RenderedSceneProps, _VALID_ACTOR_POSES
    from pipeline.script_generator import (
        BarChartPayload,
        BarItemPayload,
        DollarSplitPayload,
        DollarSplitSegmentPayload,
        GeminiBlueprintDTO,
        GeminiSceneDTO,
        HookSplitPayload,
        LoopCloserPayload,
        ReceiptBreakdownPayload,
        ReceiptLineItemPayload,
        StatCounterPayload,
        WorldPopupDTO,
        _dto_to_blueprint,
        _resolve_counterparty_role,
    )

    # Topic-authentic counterparty roles
    assert _resolve_counterparty_role(title="Why Ozempic Pens Cost $936", sub_niche="consumer_economics") == "doctor"
    assert _resolve_counterparty_role(title="Why the IRS Audits 401k Refunds", sub_niche="us_business_money") == "official"
    assert _resolve_counterparty_role(title="Why Starbucks Checkout Adds Float", sub_niche="consumer_economics") == "clerk"
    assert _resolve_counterparty_role(title="How Visa Splits Swipe Fees", sub_niche="fintech_and_cards") == "banker"
    assert _resolve_counterparty_role(title="Why Nvidia Charges 75% Margin", sub_niche="ai_business_models") == "executive"

    # Explicit duplicate pov_hands_closeup + >3 dashed popups must be cleaned and broken apart
    dto = GeminiBlueprintDTO(
        hook_style="hidden_mechanism",
        sub_niche="consumer_economics",
        accent_color="#06B6D4",
        title="Why Ozempic Pens Cost $936 in the US",
        description="A pharmacy counter breakdown of US GLP-1 list prices and rebate splits.",
        tags=["ozempic", "pharmacy", "us prices", "american markup", "health"],
        pinned_comment="Fair rebate model or broken list pricing?",
        visual_mode="macro_object",
        visual_rig="custom_diorama",
        scenes=[
            GeminiSceneDTO(
                scene_type="hook_split",
                narration="You pick up one pen and owe $936.",
                sfx="hook_hit",
                story_shot_mode="full_world_action",
                show_character=False,  # must be forced True on full_world_action
                world_popups=[
                    WorldPopupDTO(text="$936\u2014LIST", subtext="1\u20133x PEER", tone="bad_tone", kind="bad_kind"),
                    WorldPopupDTO(text="$93 PEER", subtext="OTHER MARKET", tone="cash", kind="check"),
                    WorldPopupDTO(text="10X GAP", subtext="US STICKER", tone="alert", kind="arrow_up"),
                    WorldPopupDTO(text="EXTRA 4TH", subtext="DROPPED", tone="info", kind="pill"),
                ],
                hook_split=HookSplitPayload(
                    kicker="PHARMACY BILL",
                    headline="10X PEN MARKUP",
                    left_label="Peer Price",
                    left_value="$93",
                    right_label="US List",
                    right_value="$936",
                ),
            ),
            GeminiSceneDTO(
                scene_type="receipt_breakdown",
                narration="Until the pharmacist hands you a bill with zero discount shown anywhere,",
                sfx="xray_scan",
                story_shot_mode="pov_hands_closeup",
                show_character=True,  # must be forced False on pov_hands_closeup
                pov_action="hold_invoice",
                receipt_breakdown=ReceiptBreakdownPayload(
                    receipt_title="US RX COUNTER",
                    items=[
                        ReceiptLineItemPayload(label="Base Pen", amount="$93", highlight=False, tag="NET"),
                        ReceiptLineItemPayload(label="Rebate Spread", amount="$843", highlight=True, tag="GAP"),
                    ],
                    total_label="List Price",
                    total_value="$936",
                    stamp_text="10X LIST",
                ),
            ),
            GeminiSceneDTO(
                scene_type="dollar_split",
                narration="because inside the rebate chain middlemen skim most of that list price,",
                sfx="coin_clink",
                story_shot_mode="pov_hands_closeup",  # duplicate POV back-to-back must break!
                dollar_split=DollarSplitPayload(
                    split_title="WHO TAKES $936",
                    total_bill="$936",
                    segments=[
                        DollarSplitSegmentPayload(label="Rebates", share_pct=60, display_amount="$562", highlight=True),
                        DollarSplitSegmentPayload(label="Net Drug", share_pct=40, display_amount="$374", highlight=False),
                    ],
                    footnote="Gross to net gap",
                ),
            ),
            GeminiSceneDTO(
                scene_type="stat_counter",
                narration="you tally the gap on paper: ten times higher than benchmark markets,",
                sfx="tick",
                stat_counter=StatCounterPayload(
                    eyebrow="US MULTIPLE",
                    number_prefix="",
                    target_number=10,
                    number_suffix="X",
                    decimals=0,
                    caption="List price vs peer average",
                ),
            ),
            GeminiSceneDTO(
                scene_type="bar_chart",
                narration="while insured buyers never see the sticker shock cash patients pay,",
                sfx="stamp",
                bar_chart=BarChartPayload(
                    chart_title="US VS PEER",
                    bars=[
                        BarItemPayload(label="Peer", value=93, display_value="$93", highlight=False),
                        BarItemPayload(label="US List", value=936, display_value="$936", highlight=True),
                    ],
                    footnote="Monthly pen list price",
                ),
            ),
            GeminiSceneDTO(
                scene_type="loop_closer",
                narration="so the pharmacy counter hides the rebate game which explains why",
                sfx="whoosh",
                loop_closer=LoopCloserPayload(
                    takeaway_label="CHECK NET PRICE",
                    payoff_headline="Rebates Inflate Cash Bills",
                    loop_prompt="TRACE THE REBATE ->",
                ),
            ),
        ],
    )
    bp = _dto_to_blueprint(dto, topic_slug="ozempic-us-gap")
    assert bp.scenes[0].show_character is True
    assert bp.scenes[0].world_popups and len(bp.scenes[0].world_popups) == 3
    assert all("\u2014" not in wp.text and "\u2013" not in (wp.subtext or "") for wp in bp.scenes[0].world_popups)
    assert bp.scenes[0].world_popups[0].tone == "neutral"
    assert bp.scenes[0].world_popups[0].kind == "pill"
    assert bp.scenes[1].story_shot_mode == "pov_hands_closeup"
    assert bp.scenes[1].show_character is False
    assert bp.scenes[1].pov_action == "hold_invoice"
    assert bp.scenes[2].story_shot_mode != "pov_hands_closeup"
    assert bp.scenes[-1].story_shot_mode == "climax_reveal_push"
    assert bp.scenes[-1].show_character is True
    assert bp.scenes[-1].counterparty_role == "doctor"

    # Unannotated RenderedSceneProps run through _apply_zackd_props gets complete story blocking
    unannotated = _apply_zackd_props(
        RemotionProps(
            runId="story-unannotated",
            fps=30,
            totalDurationInFrames=540,
            accentColor="#06B6D4",
            seriesBadge="AMERICAN MARKUP",
            musicFile="sfx/ambient_bed.wav",
            scenes=[
                RenderedSceneProps(
                    scene_type=sc.scene_type,
                    durationInFrames=90,
                    startFrame=i * 90,
                    audioFile=f"render_audio/scene_{i}.wav",
                    sfx=sc.sfx,
                    captions=[],
                    data={},
                )
                for i, sc in enumerate(bp.scenes)
            ],
        ),
        bp,
        topic_slug="ozempic-us-gap",
        topic_title=bp.title,
    )
    for i, sc in enumerate(unannotated.scenes):
        assert sc.storyShotMode is not None
        assert sc.actorPose in _VALID_ACTOR_POSES
        assert sc.worldPopups and 1 <= len(sc.worldPopups) <= 3
        if sc.storyShotMode == "pov_hands_closeup":
            assert sc.showCharacter is False
            assert sc.povAction != "none"
        if sc.storyShotMode in {"full_world_action", "over_shoulder_counter", "climax_reveal_push"}:
            assert sc.showCharacter is True
        if i > 0:
            assert not (
                sc.storyShotMode == "pov_hands_closeup"
                and unannotated.scenes[i - 1].storyShotMode == "pov_hands_closeup"
            )
    assert unannotated.scenes[-1].storyShotMode == "climax_reveal_push"
    assert unannotated.scenes[-1].counterpartyRole == "doctor"


def test_dto_scene_to_dict_clamps_story_direction_fields() -> None:
    """_dto_scene_to_dict validates enums, strips dashes, and caps world_popups at 3."""
    from pipeline.script_generator import GeminiSceneDTO, StatCounterPayload, WorldPopupDTO, _dto_scene_to_dict

    out = _dto_scene_to_dict(
        GeminiSceneDTO(
            scene_type="stat_counter",
            narration="The IRS adds fifty percent on qualifying retirement savings every tax year.",
            sfx="stamp",
            story_shot_mode="over_shoulder_counter",
            actor_pose="scratch_chin_think",
            counterparty_role="official",
            pov_action="write_ledger",
            world_popups=[
                WorldPopupDTO(text="+50%\u2014MATCH", subtext="UP TO $1,000\u2013YR", tone="cash", kind="check"),
                WorldPopupDTO(text="2027 RULE", subtext="NEW CREDIT", tone="info", kind="pill"),
                WorldPopupDTO(text="MAX $2,000", subtext="DEPOSITED", tone="neutral", kind="arrow_up"),
                WorldPopupDTO(text="SHOULD DROP", subtext="4TH ITEM", tone="alert", kind="cross"),
            ],
            stat_counter=StatCounterPayload(
                eyebrow="SAVER MATCH",
                number_prefix="",
                target_number=50,
                number_suffix="%",
                decimals=0,
                caption="IRS deposit match rate",
            ),
        )
    )
    assert out["story_shot_mode"] == "over_shoulder_counter"
    assert out["actor_pose"] == "scratch_chin_think"
    assert out["counterparty_role"] == "official"
    assert out["pov_action"] == "write_ledger"
    assert len(out["world_popups"]) == 3
    assert "\u2014" not in out["world_popups"][0]["text"]
    assert "\u2013" not in out["world_popups"][0]["subtext"]

    invalid = _dto_scene_to_dict(
        GeminiSceneDTO(
            scene_type="stat_counter",
            narration="The IRS adds fifty percent on qualifying retirement savings every tax year.",
            sfx="stamp",
            story_shot_mode="invalid_mode",
            actor_pose="invalid_pose",
            counterparty_role="invalid_cp",
            pov_action="invalid_pov",
            stat_counter=StatCounterPayload(
                eyebrow="SAVER MATCH",
                number_prefix="",
                target_number=50,
                number_suffix="%",
                decimals=0,
                caption="IRS deposit match rate",
            ),
        )
    )
    assert "story_shot_mode" not in invalid
    assert "actor_pose" not in invalid
    assert "counterparty_role" not in invalid
    assert "pov_action" not in invalid


def test_six_scene_offline_props_guarantee_xray_and_pov_and_topic_popups() -> None:
    """6-scene offline blueprints (Ozempic & Starbucks) always include xray + pov_hands_closeup with topic popups."""
    from pipeline.main import _apply_zackd_props
    from pipeline.models import RemotionProps, RenderedSceneProps
    from pipeline.script_generator import (
        BarChartPayload,
        BarItemPayload,
        DollarSplitPayload,
        DollarSplitSegmentPayload,
        FlowDiagramPayload,
        FlowStepPayload,
        GeminiBlueprintDTO,
        GeminiSceneDTO,
        HookSplitPayload,
        LoopCloserPayload,
        ReceiptBreakdownPayload,
        ReceiptLineItemPayload,
        _dto_to_blueprint,
        _find_dash_in_obj,
    )

    def _run_offline(dto: GeminiBlueprintDTO, slug: str) -> RemotionProps:
        bp = _dto_to_blueprint(dto, topic_slug=slug)
        return _apply_zackd_props(
            RemotionProps(
                runId=f"story-6-{slug}",
                fps=30,
                totalDurationInFrames=900,
                accentColor=dto.accent_color,
                seriesBadge="AMERICAN MARKUP",
                musicFile="sfx/ambient_bed.wav",
                scenes=[
                    RenderedSceneProps(
                        scene_type=sc.scene_type,
                        durationInFrames=150,
                        startFrame=i * 150,
                        audioFile=f"render_audio/scene_{i}.wav",
                        sfx=sc.sfx,
                        captions=[],
                        data=sc.model_dump(exclude={"scene_type", "sfx"}),
                    )
                    for i, sc in enumerate(bp.scenes)
                ],
            ),
            bp,
            topic_slug=slug,
            topic_title=bp.title,
        )

    oz_dto = GeminiBlueprintDTO(
        hook_style="shock_metric",
        sub_niche="consumer_economics",
        accent_color="#06B6D4",
        title="Why Ozempic Pens Cost $969 in the US",
        description="A pharmacy counter breakdown of US GLP-1 list prices and rebate splits.",
        tags=["ozempic", "pharmacy", "us prices", "american markup", "health"],
        pinned_comment="Fair rebate model or broken list pricing?",
        scenes=[
            GeminiSceneDTO(
                scene_type="hook_split",
                narration="Why does the exact same Ozempic pen cost nine hundred sixty nine dollars here?",
                sfx="hook_hit",
                callout_metric="10X GAP",
                hook_split=HookSplitPayload(
                    kicker="PHARMA MARKUP",
                    headline="$969 US VS $93 EU",
                    left_label="Europe Pen",
                    left_value="$93",
                    right_label="US List Price",
                    right_value="$969",
                ),
            ),
            GeminiSceneDTO(
                scene_type="receipt_breakdown",
                narration="Inside the invoice, middleman rebate spreads inflate the sticker price far past cost.",
                sfx="xray_scan",
                callout_metric="$430 REBATE",
                receipt_breakdown=ReceiptBreakdownPayload(
                    receipt_title="US MONTHLY PEN BILL",
                    items=[
                        ReceiptLineItemPayload(label="Drug Manufacturing", amount="$5", highlight=False, tag="NET"),
                        ReceiptLineItemPayload(label="PBM Rebate Spread", amount="$430", highlight=True, tag="GAP"),
                        ReceiptLineItemPayload(label="Insurer & Margin", amount="$534", highlight=False, tag="FEE"),
                    ],
                    total_label="List Price",
                    total_value="$969",
                    stamp_text="10X US LIST",
                ),
            ),
            GeminiSceneDTO(
                scene_type="dollar_split",
                narration="Each dollar splits between the drugmaker, rebate brokers, and retail pharmacy.",
                sfx="coin_clink",
                callout_metric="42% CUT",
                dollar_split=DollarSplitPayload(
                    split_title="WHO KEEPS $969",
                    total_bill="$969 PEN",
                    segments=[
                        DollarSplitSegmentPayload(label="Drugmaker Net", share_pct=48, display_amount="$465", highlight=False),
                        DollarSplitSegmentPayload(label="PBM & Wholesaler", share_pct=42, display_amount="$407", highlight=True),
                        DollarSplitSegmentPayload(label="Retail Pharmacy", share_pct=10, display_amount="$97", highlight=False),
                    ],
                    footnote="Gross to net split",
                ),
            ),
            GeminiSceneDTO(
                scene_type="bar_chart",
                narration="US list pricing sits ten times above Germany and the United Kingdom.",
                sfx="tick",
                callout_metric="$93 IN UK",
                bar_chart=BarChartPayload(
                    chart_title="US VS PEERS",
                    bars=[
                        BarItemPayload(label="United States", value=969, display_value="$969", highlight=True),
                        BarItemPayload(label="Germany", value=103, display_value="$103", highlight=False),
                        BarItemPayload(label="United Kingdom", value=93, display_value="$93", highlight=False),
                    ],
                    footnote="Normalized monthly pen list price",
                ),
            ),
            GeminiSceneDTO(
                scene_type="flow_diagram",
                narration="Higher list prices create bigger rebate checks, which keeps sticker prices sky high.",
                sfx="stamp",
                callout_metric="LIST HIKE",
                flow_diagram=FlowDiagramPayload(
                    diagram_title="THE REBATE FLYWHEEL",
                    steps=[
                        FlowStepPayload(title="1. Raise List", detail="Pharma hikes sticker price"),
                        FlowStepPayload(title="2. Demand Rebate", detail="PBMs pick formulary winners"),
                        FlowStepPayload(title="3. Patient Pays", detail="Deductibles track full list"),
                    ],
                ),
            ),
            GeminiSceneDTO(
                scene_type="loop_closer",
                narration="The molecule is identical across borders, only the rebate auction changes which explains",
                sfx="whoosh",
                callout_metric="10X PRICE",
                loop_closer=LoopCloserPayload(
                    takeaway_label="READ THE FORMULARY",
                    payoff_headline="Rebates Inflate The Sticker You Actually Pay",
                    loop_prompt="FOLLOW THE PRESCRIPTION ->",
                ),
            ),
        ],
    )

    sb_dto = GeminiBlueprintDTO(
        hook_style="hidden_mechanism",
        sub_niche="fintech_and_cards",
        accent_color="#10B981",
        title="How Starbucks Holds $1.8B in Gift Card Float",
        description="Unspent gift card balances give Starbucks a massive zero interest cash float.",
        tags=["starbucks", "gift card", "float", "american markup", "fintech"],
        pinned_comment="Do you keep cash parked on coffee apps?",
        scenes=[
            GeminiSceneDTO(
                scene_type="hook_split",
                narration="Why is Starbucks sitting on more customer cash than many small American banks?",
                sfx="hook_hit",
                callout_metric="$1.8B CASH",
                hook_split=HookSplitPayload(
                    kicker="COFFEE FLOAT",
                    headline="$1.8B ZERO INTEREST",
                    left_label="Coffee Chain",
                    left_value="Latte Sales",
                    right_label="Hidden Engine",
                    right_value="$1.8B Float",
                ),
            ),
            GeminiSceneDTO(
                scene_type="receipt_breakdown",
                narration="Every time you reload twenty five dollars, Starbucks holds cash interest free.",
                sfx="xray_scan",
                callout_metric="0% PAID",
                receipt_breakdown=ReceiptBreakdownPayload(
                    receipt_title="INSIDE A $25 APP RELOAD",
                    items=[
                        ReceiptLineItemPayload(label="Upfront Cash Deposit", amount="$25.00", highlight=True, tag="CASH"),
                        ReceiptLineItemPayload(label="Unspent Balance Held", amount="$11.20", highlight=False, tag="FLOAT"),
                        ReceiptLineItemPayload(label="Forgotten Breakage", amount="$1.50", highlight=True, tag="GAIN"),
                    ],
                    total_label="Interest Paid",
                    total_value="0.00%",
                    stamp_text="0% INTEREST",
                ),
            ),
            GeminiSceneDTO(
                scene_type="dollar_split",
                narration="Most of that float buys future coffee while unspent cards turn pure profit.",
                sfx="coin_clink",
                callout_metric="$196M LOST",
                dollar_split=DollarSplitPayload(
                    split_title="WHERE $1.8B GOES",
                    total_bill="$1.8B HELD",
                    segments=[
                        DollarSplitSegmentPayload(label="Future Coffee", share_pct=89, display_amount="$1.6B", highlight=False),
                        DollarSplitSegmentPayload(label="Annual Breakage", share_pct=11, display_amount="$196M", highlight=True),
                    ],
                    footnote="Annual stored value split",
                ),
            ),
            GeminiSceneDTO(
                scene_type="bar_chart",
                narration="That prepaid pool rivals deposits held by regional American credit unions.",
                sfx="tick",
                callout_metric="NO FDIC",
                bar_chart=BarChartPayload(
                    chart_title="APP FLOAT VS BANK",
                    bars=[
                        BarItemPayload(label="Starbucks App", value=180, display_value="$1.8B", highlight=True),
                        BarItemPayload(label="Credit Union", value=45, display_value="$0.45B", highlight=False),
                    ],
                    footnote="Stored value liabilities",
                ),
            ),
            GeminiSceneDTO(
                scene_type="flow_diagram",
                narration="Bonus loyalty stars pull deposits onto the app, funding cafes with zero interest loans.",
                sfx="card_tap",
                callout_metric="FREE LOAN",
                flow_diagram=FlowDiagramPayload(
                    diagram_title="THE PRELOAD CASH ENGINE",
                    steps=[
                        FlowStepPayload(title="1. Auto Reload", detail="Rewards stars hook deposits"),
                        FlowStepPayload(title="2. Free Cash", detail="Stores & debt funded cheap"),
                        FlowStepPayload(title="3. Breakage", detail="Lost gift cards turn pure profit"),
                    ],
                ),
            ),
            GeminiSceneDTO(
                scene_type="loop_closer",
                narration="The espresso machine is only the front door for a giant prepaid cash vault which explains",
                sfx="whoosh",
                callout_metric="$1.8B FLOAT",
                loop_closer=LoopCloserPayload(
                    takeaway_label="CHECK YOUR BALANCE",
                    payoff_headline="Your Gift Card Works Like An Interest Free Loan",
                    loop_prompt="FOLLOW THE FLOAT ->",
                ),
            ),
        ],
    )

    for slug, dto in (("ozempic-glp1-pricing", oz_dto), ("starbucks-gift-card-float", sb_dto)):
        props = _run_offline(dto, slug)
        assert _find_dash_in_obj(props.model_dump(mode="json")) is None
        modes = [sc.storyShotMode for sc in props.scenes]
        assert len(modes) == 6
        assert "xray_mechanism_cutaway" in modes[1:-1], (slug, modes)
        assert "pov_hands_closeup" in modes[1:-1], (slug, modes)
        for i, sc in enumerate(props.scenes):
            if i > 0:
                assert sc.storyShotMode != modes[i - 1], (slug, modes)
                assert not (sc.storyShotMode == "pov_hands_closeup" and modes[i - 1] == "pov_hands_closeup"), (slug, modes)
            if sc.storyShotMode == "pov_hands_closeup":
                assert sc.showCharacter is False, (slug, i)
                assert sc.povAction != "none", (slug, i)
            assert sc.worldPopups and 2 <= len(sc.worldPopups) <= 3, (slug, i, sc.worldPopups)
            popup_texts = [wp.text.upper() for wp in sc.worldPopups]
            assert "KEY PROOF" not in popup_texts, (slug, i, sc.worldPopups)
            for wp in sc.worldPopups:
                assert "\u2014" not in wp.text and "\u2013" not in wp.text
                assert "\u2014" not in (wp.subtext or "") and "\u2013" not in (wp.subtext or "")


def test_supported_sfx_includes_cinema_foley_cues() -> None:
    from pipeline.tts_kokoro import resolve_sfx_file

    for cue in ("whoosh", "pen_scratch", "slam_thud", "bell_ding", "dramatic_sting", "sparkle_chime"):
        assert resolve_sfx_file(cue) == f"sfx/{cue}.wav"
    assert resolve_sfx_file("nonexistent_sfx") == "sfx/whoosh.wav"














