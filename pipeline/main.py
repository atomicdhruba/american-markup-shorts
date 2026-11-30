"""CLI orchestrator for daily Short generation, weekly analytics, and Neon backup."""

from __future__ import annotations

import argparse
import shutil
import sys
from datetime import date, datetime, timezone
from pathlib import Path

from scripts.download_kokoro_models import ensure_kokoro_models
from scripts.generate_audio_assets import ensure_audio_assets

from .config import load_settings
from .db import NeonDB
from .discovery import fetch_candidate_topics, is_similar_to_recent
from .models import RemotionProps, ShortBlueprint
from .renderer import prepare_remotion_public, render_short_mp4
from .script_generator import create_verified_blueprint
from .telegram_notifier import send_short_preview, send_weekly_summary
from .thumbnail import generate_thumbnail
from .tts_kokoro import select_voice, synthesize_short_audio
from .youtube_client import (
    build_credentials,
    fetch_video_analytics,
    post_top_comment,
    set_thumbnail,
    upload_short,
)


def _demo_blueprint() -> ShortBlueprint:
    """Deterministic offline blueprint for --demo-render verification without LLM/DB."""
    return ShortBlueprint(
        hook_style="shock_metric",
        sub_niche="ai_architecture",
        accent_color="#38BDF8",
        title="How Stripe Stops Card Fraud in 40 Milliseconds",
        description=(
            "Every time you tap a card online, Stripe evaluates hundreds of signals "
            "before your payment finishes loading. #shorts #tech #ai #fintech"
        ),
        tags=["stripe", "ai", "tech breakdown", "fraud detection", "software engineering", "shorts"],
        pinned_comment="Did you think fraud checks ran after checkout or before?",
        synthetic_media_disclosure=True,
        scenes=[
            {
                "scene_type": "hook_split",
                "kicker": "40MS FRAUD CHECK",
                "headline": "Why Your Card Never Fails Slowly",
                "left_label": "Human Review",
                "left_value": "12 Min",
                "right_label": "AI Model",
                "right_value": "40 ms",
                "narration": "Your card gets checked against billions of payments faster than you blink.",
                "sfx": "whoosh",
            },
            {
                "scene_type": "stat_counter",
                "eyebrow": "EVALUATION WINDOW",
                "number_prefix": "",
                "target_number": 40,
                "number_suffix": " ms",
                "decimals": 0,
                "caption": "Total decision budget per checkout tap",
                "narration": "Stripe Radar gets just forty milliseconds before checkout starts lagging.",
                "sfx": "pop",
            },
            {
                "scene_type": "flow_diagram",
                "diagram_title": "REAL-TIME RISK PIPELINE",
                "steps": [
                    {"title": "1. Collect Signals", "detail": "Device, IP, velocity, card BIN"},
                    {"title": "2. Score Models", "detail": "Gradient trees + embeddings"},
                    {"title": "3. Approve or Block", "detail": "Instant risk score verdict"},
                ],
                "narration": "First it collects device signals, then scores embeddings in parallel, then outputs one risk score.",
                "sfx": "whoosh",
            },
            {
                "scene_type": "bar_chart",
                "chart_title": "SIGNAL LATENCY BUDGET",
                "bars": [
                    {"label": "Network Parse", "value": 8, "display_value": "8ms", "highlight": False},
                    {"label": "Feature Lookup", "value": 19, "display_value": "19ms", "highlight": True},
                    {"label": "Model Inference", "value": 13, "display_value": "13ms", "highlight": False},
                ],
                "footnote": "Shared feature store cuts lookup time",
                "narration": "Most of that time goes to feature lookups rather than the neural network itself.",
                "sfx": "tick",
            },
            {
                "scene_type": "loop_closer",
                "takeaway_label": "NETWORK EFFECT",
                "payoff_headline": "Every Transaction Trains Tomorrow's Defense",
                "loop_prompt": "And that's why ->",
                "narration": "Every blocked scam updates the shared graph instantly, which is why...",
                "sfx": "whoosh",
            },
        ],
    )


def run_daily(args: argparse.Namespace) -> int:
    settings = load_settings()
    run_id = args.run_id or datetime.now(timezone.utc).strftime("%Y-%m-%d")

    ensure_audio_assets(settings.assets_dir / "sfx")
    model_path, voices_path = ensure_kokoro_models(settings.models_dir)

    audio_dir = settings.remotion_dir / "public" / "render_audio"
    if audio_dir.exists():
        shutil.rmtree(audio_dir)

    selected_voice = select_voice(run_id, settings.kokoro_voice_pool, settings.kokoro_voice)

    if args.demo_render:
        print(f"[main] Running offline --demo-render for run_id={run_id} voice={selected_voice}")
        blueprint = _demo_blueprint()
        props: RemotionProps = synthesize_short_audio(
            run_id=run_id,
            blueprint=blueprint,
            model_path=model_path,
            voices_path=voices_path,
            voice_id=selected_voice,
            speed=settings.kokoro_speed,
            fps=settings.fps,
            audio_out_dir=audio_dir,
        )
        props_path = prepare_remotion_public(
            props=props,
            assets_dir=settings.assets_dir,
            remotion_dir=settings.remotion_dir,
        )
        out_mp4 = settings.out_dir / f"{run_id}_demo.mp4"
        render_short_mp4(
            remotion_dir=settings.remotion_dir,
            props_path=props_path,
            output_mp4=out_mp4,
            concurrency=settings.remotion_concurrency,
        )
        print(f"[main] Demo render succeeded: {out_mp4}")
        return 0

    db = NeonDB(settings.database_url)
    db.ensure_schema(settings.root_dir / "sql" / "001_init.sql")

    existing = db.get_video_by_run_id(run_id)
    if existing and existing.get("youtube_video_id") and not args.force:
        print(f"[main] Idempotency guard: run_id={run_id} already uploaded ({existing['youtube_video_id']}).")
        return 0

    recent = db.get_recent_topic_slugs_and_titles(limit=300)
    raw_candidates = fetch_candidate_topics()
    fresh_candidates = [c for c in raw_candidates if not is_similar_to_recent(c, recent)]
    if not fresh_candidates:
        raise RuntimeError("No novel candidate topics available after 180-day deduplication")

    def _record_rejected_topic(cand, reasons: list[str]) -> None:
        tid = db.insert_topic_if_new(cand, status="rejected")
        if tid:
            db.mark_topic_status(tid, "rejected", reason="; ".join(reasons)[:500])

    weights = db.get_prompt_weights()
    topic, blueprint, verdict = create_verified_blueprint(
        api_key=settings.gemini_api_key,
        model=settings.gemini_model,
        candidates=fresh_candidates,
        weights=weights,
        on_topic_rejected=_record_rejected_topic,
    )
    topic_id = db.insert_topic_if_new(topic, status="used" if verdict.approved else "rejected")
    if not verdict.approved:
        reason = "; ".join(verdict.reasons)
        if topic_id:
            db.mark_topic_status(topic_id, "rejected", reason=reason)
        raise RuntimeError(f"Critic QA rejected draft: {reason}")

    props = synthesize_short_audio(
        run_id=run_id,
        blueprint=blueprint,
        model_path=model_path,
        voices_path=voices_path,
        voice_id=selected_voice,
        speed=settings.kokoro_speed,
        fps=settings.fps,
        audio_out_dir=audio_dir,
    )
    duration_seconds = props.totalDurationInFrames / float(props.fps)
    props_path = prepare_remotion_public(
        props=props,
        assets_dir=settings.assets_dir,
        remotion_dir=settings.remotion_dir,
    )
    out_mp4 = settings.out_dir / f"{run_id}.mp4"
    render_short_mp4(
        remotion_dir=settings.remotion_dir,
        props_path=props_path,
        output_mp4=out_mp4,
        concurrency=settings.remotion_concurrency,
    )

    kicker_text = getattr(blueprint.scenes[0], "kicker", "AMERICAN MARKUP")
    out_thumb = settings.out_dir / f"{run_id}_thumb.jpg"
    generate_thumbnail(
        title=blueprint.title,
        accent_color=blueprint.accent_color,
        output_path=out_thumb,
        kicker=kicker_text,
    )

    youtube_video_id: str | None = None
    publish_at: str | None = None
    publish_status = "rendered"
    if not (args.dry_run or settings.dry_run):
        today_utc = datetime.now(timezone.utc).date()
        quota = db.get_daily_quota_usage(today_utc)
        if quota["units_used"] + 1600 > settings.youtube_daily_quota_limit:
            raise RuntimeError(
                f"Daily YouTube quota guard triggered ({quota['units_used']} + 1600 > {settings.youtube_daily_quota_limit})"
            )

        creds = build_credentials(
            settings.youtube_client_id,
            settings.youtube_client_secret,
            settings.youtube_refresh_token,
        )
        youtube_video_id, publish_at = upload_short(
            creds=creds,
            mp4_path=out_mp4,
            blueprint=blueprint,
            privacy_status=settings.youtube_privacy_status,
            publish_time_utc=settings.youtube_publish_time_utc,
        )
        db.record_quota_usage(today_utc, 1600, is_upload=True)

        if set_thumbnail(creds=creds, video_id=youtube_video_id, image_path=out_thumb):
            db.record_quota_usage(today_utc, 50)
        if settings.youtube_privacy_status in {"public", "unlisted"}:
            if post_top_comment(
                creds=creds,
                video_id=youtube_video_id,
                comment_text=blueprint.pinned_comment,
            ):
                db.record_quota_usage(today_utc, 50)

        if publish_at:
            publish_status = "scheduled"
        elif settings.youtube_privacy_status == "public":
            publish_status = "published"
        else:
            publish_status = "uploaded_private"

    db.upsert_video_run(
        run_id=run_id,
        topic_id=topic_id,
        blueprint=blueprint,
        scene_props=props.model_dump(),
        voice_id=selected_voice,
        duration_seconds=duration_seconds,
        publish_status=publish_status,
        youtube_video_id=youtube_video_id,
        youtube_privacy=settings.youtube_privacy_status,
    )

    send_short_preview(
        bot_token=settings.telegram_bot_token,
        chat_id=settings.telegram_chat_id,
        mp4_path=out_mp4,
        blueprint=blueprint,
        youtube_video_id=youtube_video_id,
        duration_seconds=duration_seconds,
        source_url=topic.source_url,
        publish_status=publish_status,
        publish_at=publish_at,
        voice_id=selected_voice,
    )
    print(f"[main] Completed run_id={run_id} status={publish_status}")
    return 0


def run_weekly_maintenance() -> int:
    """Sync YouTube Analytics, update prompt weights, and export Neon backup JSON."""
    settings = load_settings()
    db = NeonDB(settings.database_url)
    db.ensure_schema(settings.root_dir / "sql" / "001_init.sql")

    videos = db.get_uploaded_videos_for_analytics(days=30)
    yt_to_uuid = {v["youtube_video_id"]: v["id"] for v in videos if v.get("youtube_video_id")}
    videos_synced = 0
    weights_updated = 0
    if yt_to_uuid and settings.youtube_refresh_token:
        creds = build_credentials(
            settings.youtube_client_id,
            settings.youtube_client_secret,
            settings.youtube_refresh_token,
        )
        metrics_map = fetch_video_analytics(creds=creds, youtube_video_ids=list(yt_to_uuid.keys()))
        videos_synced = len(metrics_map)
        today = date.today()
        for yt_id, metrics in metrics_map.items():
            db.upsert_analytics_snapshot(
                video_id=yt_to_uuid[yt_id],
                snapshot_date=today,
                metrics=metrics,
            )
        updated = db.recompute_prompt_weights()
        weights_updated = len(updated)
        print(f"[analytics] Updated {weights_updated} prompt weight rows.")

    pruned = db.prune_stale_rejected_topics(days=90)
    if pruned:
        print(f"[maintenance] Pruned {pruned} rejected/failed topic rows (>90d).")

    backup_name = f"neon_backup_{datetime.now(timezone.utc).strftime('%Y-%m-%d')}.json"
    backup_path = db.export_backup(settings.root_dir / "backups" / backup_name)
    print(f"[backup] Exported Neon snapshot -> {backup_path}")
    send_weekly_summary(
        bot_token=settings.telegram_bot_token,
        chat_id=settings.telegram_chat_id,
        videos_synced=videos_synced,
        weights_updated=weights_updated,
        pruned_topics=pruned,
        backup_filename=backup_path.name,
    )
    return 0


def run_check_db() -> int:
    """Verify Neon Postgres connection, apply schema, and test read/write round-trip."""
    settings = load_settings()
    db = NeonDB(settings.database_url)
    report = db.verify_connection(settings.root_dir / "sql" / "001_init.sql")
    weights = db.get_prompt_weights()
    print(f"[db-check] Connected: {report}")
    print(f"[db-check] Loaded prompt_weights keys: { {k: len(v) for k, v in weights.items()} }")
    return 0


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="US Tech Shorts Automated Pipeline")
    parser.add_argument("--run-id", default="", help="Override run_id (default: UTC YYYY-MM-DD)")
    parser.add_argument("--dry-run", action="store_true", help="Render & notify without YouTube upload")
    parser.add_argument("--demo-render", action="store_true", help="Offline render test (no DB/Gemini/YT)")
    parser.add_argument("--force", action="store_true", help="Re-run even if run_id exists in Neon")
    parser.add_argument("--weekly", action="store_true", help="Run weekly analytics sync & Neon backup")
    parser.add_argument("--check-db", action="store_true", help="Apply schema and verify Neon connection")
    return parser.parse_args(argv)


if __name__ == "__main__":
    cli_args = parse_args(sys.argv[1:])
    if cli_args.check_db:
        raise SystemExit(run_check_db())
    raise SystemExit(run_weekly_maintenance() if cli_args.weekly else run_daily(cli_args))
