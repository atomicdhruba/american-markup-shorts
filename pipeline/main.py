"""CLI orchestrator for daily Short generation, weekly analytics, and Neon backup."""

from __future__ import annotations

import argparse
import shutil
import sys
from datetime import date, datetime, timezone
from pathlib import Path

from scripts.download_kokoro_models import ensure_kokoro_models
from scripts.generate_audio_assets import ensure_audio_assets

from .community_polls import generate_community_pack
from .config import load_settings
from .db import NeonDB
from .discovery import fetch_candidate_topics, is_similar_to_recent
from .longform import build_youtube_chapters_block, create_verified_longform_blueprint
from .media_fetcher import populate_scene_broll
from .models import RemotionProps, ShortBlueprint, resolve_zackd_visual_spec
from .music_fetcher import fetch_commercial_music_bed
from .renderer import prepare_remotion_public, render_short_mp4, verify_rendered_mp4
from .script_generator import (
    build_broll_vision_selector,
    create_verified_blueprint,
    synthesize_dynamic_topics,
)
from .site_publisher import publish_news_dispatch, sync_site_feeds
from .telegram_notifier import send_community_pack, send_short_preview, send_weekly_summary
from .thumbnail import generate_thumbnail
from .tts_kokoro import select_voice, synthesize_short_audio
from .youtube_client import (
    analyze_retention_against_scenes,
    build_credentials,
    fetch_video_analytics,
    fetch_video_retention_curve,
    get_scheduled_publish_dates,
    get_video_privacy_status,
    post_top_comment,
    set_thumbnail,
    update_video_status,
    upload_short,
)


_MULTISCENE_RIG_FALLBACKS: tuple[str, ...] = (
    "wallet_drain_pipe",
    "bar_pillars_3d",
    "clay_crowd_grid",
    "receipt_printer",
    "money_flow_scale",
    "card_terminal",
    "ai_chip_server",
    "subscription_vault",
)


def _select_scene_rig(
    scene_type: str,
    *,
    sub_niche: str,
    prev_rig: str,
    used_rigs: set[str],
) -> str:
    """Pick a scene-appropriate 3D rig without repeating the previous scene's rig."""
    niche = (sub_niche or "").strip().lower()
    if scene_type in {"bar_chart", "line_chart"}:
        preferred = "bar_pillars_3d"
    elif scene_type == "dollar_split":
        preferred = "wallet_drain_pipe"
    elif scene_type in {"dot_grid", "comparison_table"}:
        preferred = "clay_crowd_grid"
    elif scene_type == "receipt_breakdown":
        preferred = "receipt_printer"
    elif scene_type in {"flow_diagram", "timeline_stack"}:
        if niche in {"ai_business_models", "big_tech_money", "ai_architecture", "internet_infrastructure", "chip_hardware"}:
            flow_order = ("ai_chip_server", "card_terminal", "subscription_vault")
        elif niche in {"consumer_economics", "us_business_money"}:
            flow_order = ("subscription_vault", "card_terminal", "ai_chip_server")
        else:
            flow_order = ("card_terminal", "ai_chip_server", "subscription_vault")
        preferred = next((r for r in flow_order if r != prev_rig and r not in used_rigs), flow_order[0])
        if preferred == prev_rig:
            preferred = next((r for r in flow_order if r != prev_rig), "money_flow_scale")
    elif scene_type in {"stat_counter", "callout_card", "document_zoom"}:
        preferred = "money_flow_scale"
    else:
        preferred = "money_flow_scale"

    if preferred != prev_rig:
        return preferred
    for cand in _MULTISCENE_RIG_FALLBACKS:
        if cand != prev_rig and cand not in used_rigs:
            return cand
    return next((cand for cand in _MULTISCENE_RIG_FALLBACKS if cand != prev_rig), "money_flow_scale")


def _apply_zackd_props(
    props: RemotionProps,
    blueprint: object,
    *,
    topic_slug: str = "",
    topic_title: str = "",
) -> RemotionProps:
    """Populate Zack D 3D studio directive, per-scene multi-rig routing, camera beats, and callout metrics."""
    sub_niche = str(getattr(blueprint, "sub_niche", "consumer_economics"))
    resolved = resolve_zackd_visual_spec(
        title=topic_title or str(getattr(blueprint, "title", "")),
        slug=topic_slug,
        sub_niche=sub_niche,
        hook_style=str(getattr(blueprint, "hook_style", "hidden_mechanism")),
    )
    visual_mode = getattr(blueprint, "visual_mode", None) or resolved["visual_mode"]
    visual_rig = getattr(blueprint, "visual_rig", None) or resolved["visual_rig"]
    xray_focus = (getattr(blueprint, "xray_focus", "") or "").strip() or resolved["xray_focus"]

    total = len(props.scenes)
    updated_scenes = []
    prev_rig = ""
    used_rigs: set[str] = set()
    for idx, sc in enumerate(props.scenes):
        if idx == 0:
            beat = "establishing"
            scene_mode = visual_mode
            scene_rig = visual_rig
        elif idx == 1:
            beat = "xray"
            scene_mode = visual_mode
            scene_rig = visual_rig
        elif idx == total - 1:
            beat = "aftermath"
            scene_mode = "clay_cartoon"
            scene_rig = "money_flow_scale" if prev_rig == visual_rig else visual_rig
        else:
            beat = "xray" if sc.sfx == "xray_scan" else "result"
            scene_mode = "macro_object"
            scene_rig = _select_scene_rig(
                sc.scene_type,
                sub_niche=sub_niche,
                prev_rig=prev_rig,
                used_rigs=used_rigs,
            )

        effective_mode = sc.visualMode or scene_mode
        effective_rig = sc.visualRig or scene_rig
        prev_rig = effective_rig
        used_rigs.add(effective_rig)

        raw_metric = str(sc.data.get("callout_metric") or "").replace("\u2014", " ").replace("\u2013", " to ").strip()
        updated_scenes.append(
            sc.model_copy(
                update={
                    "cameraBeat": sc.cameraBeat or beat,
                    "visualMode": effective_mode,
                    "visualRig": effective_rig,
                    "calloutMetric": sc.calloutMetric or raw_metric[:28],
                }
            )
        )

    return props.model_copy(
        update={
            "visualStyle": props.visualStyle or "zackd_3d",
            "visualMode": visual_mode,
            "visualRig": visual_rig,
            "xrayFocus": xray_focus,
            "scenes": updated_scenes,
        }
    )


def _demo_blueprint() -> ShortBlueprint:
    """Deterministic offline blueprint for --demo-render showcasing Zack D 3D cause-and-effect."""
    return ShortBlueprint(
        hook_style="costly_mistake",
        sub_niche="fintech_and_cards",
        accent_color="#22C55E",
        title="The Hidden 2% Tax Inside Your Cash Purchase",
        description=(
            "Paying cash at checkout does not dodge credit card rewards costs; merchants bake them "
            "into every shelf tag. #shorts #fintech #cashback #economics"
        ),
        tags=["credit card", "cash back", "american markup", "retail pricing", "economics", "shorts"],
        pinned_comment="Fair pricing model or hidden tax on cash buyers?",
        visual_mode="macro_object",
        visual_rig="card_terminal",
        xray_focus="3% hidden swipe toll",
        synthetic_media_disclosure=False,
        scenes=[
            {
                "scene_type": "hook_split",
                "hook_variant": "split_stack",
                "kicker": "CHECKOUT MARKUP",
                "headline": "CARD FEES TAX CASH",
                "left_label": "You Think",
                "left_value": "$0 Fee",
                "right_label": "Real Cost",
                "right_value": "+3% Markup",
                "callout_metric": "+3% TOLL",
                "broll_query": "hand paying dollar cash",
                "narration": "What happens when you pay cash at checkout?",
                "sfx": "hook_hit",
            },
            {
                "scene_type": "receipt_breakdown",
                "receipt_title": "YOUR $100 GROCERY BILL",
                "items": [
                    {"label": "Goods & Store Margin", "amount": "$97.00", "highlight": False, "tag": ""},
                    {"label": "Baked-In Swipe Fee", "amount": "$3.00", "highlight": True, "tag": "HIDDEN MARKUP"},
                ],
                "total_label": "Shelf Total",
                "total_value": "$100.00",
                "stamp_text": "3% BUILT IN",
                "callout_metric": "$3.00 FEE",
                "broll_query": "paper receipt close up",
                "narration": "Inside the terminal, every swipe pulls three dollars from a hundred dollar sale,",
                "sfx": "xray_scan",
            },
            {
                "scene_type": "dollar_split",
                "split_title": "WHO KEEPS THE $3 SWIPE FEE",
                "total_bill": "$3.00 FEE",
                "segments": [
                    {"label": "Card Issuing Bank", "share_pct": 70, "display_amount": "$2.10", "highlight": True},
                    {"label": "Card Network & Tech", "share_pct": 30, "display_amount": "$0.90", "highlight": False},
                ],
                "footnote": "Issuers use that cut to fund 2% cash back",
                "callout_metric": "70% TO BANK",
                "broll_query": "hand tapping credit card",
                "narration": "sending two dollars ten to the bank and ninety cents to networks.",
                "sfx": "cash",
            },
            {
                "scene_type": "bar_chart",
                "chart_title": "WHERE YOUR SWIPE FEE GOES",
                "bars": [
                    {"label": "Rewards Pool", "value": 70, "display_value": "70%", "highlight": True},
                    {"label": "Card Network", "value": 30, "display_value": "30%", "highlight": False},
                ],
                "footnote": "Merchant swipe fees fund card perks",
                "callout_metric": "2% BACK",
                "broll_query": "credit card chip close up",
                "narration": "That seventy percent slice pays for two percent cash back perks.",
                "sfx": "tick",
            },
            {
                "scene_type": "dot_grid",
                "grid_title": "EVERY SHOPPER PAYS THE MARKUP",
                "highlighted_count": 100,
                "extra_count": 0,
                "stat_headline": "100%",
                "stat_label": "Buyers face higher sticker prices",
                "subtext": "Stores rarely discount cash, so cash buyers subsidize rewards.",
                "callout_metric": "100% PAY",
                "broll_query": "us dollar bills table",
                "narration": "So stores raise shelf tags for one hundred percent of shoppers.",
                "sfx": "pop",
            },
            {
                "scene_type": "flow_diagram",
                "diagram_title": "THE REWARDS LOOP",
                "steps": [
                    {"title": "1. Card Swipe", "detail": "Store pays 1.5% to 3.5% fee"},
                    {"title": "2. Higher Shelf Tag", "detail": "Retailers bake fees into prices"},
                    {"title": "3. Cash Subsidy", "detail": "Non-card buyers get zero rebate"},
                ],
                "callout_metric": "NO REBATE",
                "broll_query": "wallet counting cash",
                "narration": "Without cash discounts, paper bills pay the markup with zero points back.",
                "sfx": "whoosh",
            },
            {
                "scene_type": "loop_closer",
                "takeaway_label": "CHECK THE RECEIPT",
                "payoff_headline": "Your Cash Covers Someone Else's Points",
                "loop_prompt": "FOLLOW THE DOLLAR ->",
                "callout_metric": "CHECK TAG",
                "broll_query": "credit card payment terminal dark",
                "narration": "Your paper dollars quietly fund someone else's rewards, which explains",
                "sfx": "whoosh",
            },
        ],
    )


def run_daily(args: argparse.Namespace) -> int:
    settings = load_settings()
    is_longform = bool(getattr(args, "longform", False))
    default_prefix = "deep-" if is_longform else ""
    run_id = args.run_id or f"{default_prefix}{datetime.now(timezone.utc).strftime('%Y-%m-%d')}"

    ensure_audio_assets(settings.assets_dir / "sfx")
    model_path, voices_path = ensure_kokoro_models(settings.models_dir)

    audio_dir = settings.remotion_dir / "public" / "render_audio"
    if audio_dir.exists():
        shutil.rmtree(audio_dir)

    broll_dir = settings.remotion_dir / "public" / "broll"
    if broll_dir.exists():
        shutil.rmtree(broll_dir)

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
        props = _apply_zackd_props(
            props,
            blueprint,
            topic_slug="evergreen-credit-card-interchange-fees",
            topic_title=blueprint.title,
        )
        if props.visualStyle != "zackd_3d":
            vision_selector = build_broll_vision_selector(
                api_key=settings.gemini_api_key,
                api_keys=getattr(settings, "gemini_api_keys", None),
                seed_key=run_id,
            )
            props = populate_scene_broll(
                props=props,
                broll_dir=broll_dir,
                pexels_api_key=settings.pexels_api_key,
                pixabay_api_key=getattr(settings, "pixabay_api_key", ""),
                topic_title=blueprint.title,
                vision_selector=vision_selector,
            )
        else:
            print(
                f"[main] Skipping stock B-roll for zackd_3d demo Short "
                f"(mode={props.visualMode}, rig={props.visualRig})."
            )
        jamendo_id = getattr(settings, "jamendo_client_id", "")
        if jamendo_id:
            music_res = fetch_commercial_music_bed(
                run_id=run_id,
                sub_niche=blueprint.sub_niche,
                hook_style=blueprint.hook_style,
                jamendo_client_id=jamendo_id,
                audio_out_dir=audio_dir,
            )
            if music_res is not None:
                props = props.model_copy(update={"musicFile": music_res[0]})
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
        verify_rendered_mp4(
            out_mp4,
            expected_duration_s=props.totalDurationInFrames / float(props.fps),
            expected_width=int(props.width or 1080),
            expected_height=int(props.height or 1920),
        )
        print(f"[main] Demo render succeeded: {out_mp4}")
        return 0

    db = NeonDB(settings.database_url)
    db.ensure_schema(settings.root_dir / "sql" / "001_init.sql")

    existing = db.get_video_by_run_id(run_id)
    rendered_statuses = {"rendered", "scheduled", "published", "uploaded_private"}
    already_uploaded = bool(existing and existing.get("youtube_video_id"))
    already_rendered = bool(
        existing
        and getattr(args, "skip_if_rendered", False)
        and existing.get("publish_status") in rendered_statuses
    )
    if existing and not args.force and (already_uploaded or already_rendered):
        reason = (
            f"already uploaded ({existing['youtube_video_id']})"
            if already_uploaded
            else f"already rendered (status={existing.get('publish_status')})"
        )
        print(f"[main] Idempotency guard: run_id={run_id} {reason}.")
        return 0

    recent = db.get_recent_topic_slugs_and_titles(limit=300)
    raw_candidates = fetch_candidate_topics()
    fresh_candidates = [c for c in raw_candidates if not is_similar_to_recent(c, recent)]
    if len(fresh_candidates) < 4 and settings.gemini_api_key and settings.gemini_api_key != "dummy":
        try:
            dynamic_topics = synthesize_dynamic_topics(
                api_key=settings.gemini_api_key,
                model=settings.gemini_model,
                recent_rows=recent,
                count=5,
                seed_key=run_id,
                api_keys=getattr(settings, "gemini_api_keys", None),
                nvidia_api_keys=getattr(settings, "nvidia_api_keys", None),
                nvidia_model=getattr(settings, "nvidia_model", "qwen/qwen4-35b-a3b"),
            )
            fresh_candidates.extend(dynamic_topics)
        except Exception as exc:
            print(f"[discovery] Dynamic topic expansion skipped ({type(exc).__name__}: {exc})")
    if not fresh_candidates:
        raise RuntimeError("No novel candidate topics available after 180-day deduplication")

    def _record_rejected_topic(cand, reasons: list[str]) -> None:
        tid = db.insert_topic_if_new(cand, status="rejected")
        if tid:
            db.mark_topic_status(tid, "rejected", reason="; ".join(reasons)[:500])

    weights = db.get_prompt_weights()
    blueprint_fn = create_verified_longform_blueprint if is_longform else create_verified_blueprint
    topic, blueprint, verdict = blueprint_fn(
        api_key=settings.gemini_api_key,
        model=settings.gemini_model,
        candidates=fresh_candidates,
        weights=weights,
        on_topic_rejected=_record_rejected_topic,
        seed_key=run_id,
        api_keys=getattr(settings, "gemini_api_keys", None),
        nvidia_api_keys=getattr(settings, "nvidia_api_keys", None),
        nvidia_model=getattr(settings, "nvidia_model", "qwen/qwen4-35b-a3b"),
    )
    topic_id = db.insert_topic_if_new(topic, status="used" if verdict.approved else "rejected")
    if not verdict.approved:
        reason = "; ".join(verdict.reasons)
        if topic_id:
            db.mark_topic_status(topic_id, "rejected", reason=reason)
        raise RuntimeError(f"Critic QA rejected draft: {reason}")

    blueprint = blueprint.model_copy(
        update={"synthetic_media_disclosure": bool(getattr(settings, "youtube_synthetic_media", False))}
    )

    tts_kwargs: dict[str, Any] = {}
    if is_longform:
        tts_kwargs = {
            "width": 1920,
            "height": 1080,
            "series_badge": "AMERICAN MARKUP · DEEP DIVE",
        }
    props = synthesize_short_audio(
        run_id=run_id,
        blueprint=blueprint,
        model_path=model_path,
        voices_path=voices_path,
        voice_id=selected_voice,
        speed=settings.kokoro_speed,
        fps=settings.fps,
        audio_out_dir=audio_dir,
        **tts_kwargs,
    )
    props = _apply_zackd_props(
        props,
        blueprint,
        topic_slug=topic.slug,
        topic_title=topic.title,
    )
    if is_longform:
        chapters_block = build_youtube_chapters_block(props.scenes, props.fps)
        if chapters_block and chapters_block not in blueprint.description:
            blueprint = blueprint.model_copy(
                update={"description": f"{blueprint.description}\n\n{chapters_block}"[:4200]}
            )

    audio_license_ref = "procedural-cc0-self-generated"
    jamendo_id = getattr(settings, "jamendo_client_id", "")
    if jamendo_id:
        music_kwargs = {"max_seconds": 240} if is_longform else {}
        music_res = fetch_commercial_music_bed(
            run_id=run_id,
            sub_niche=blueprint.sub_niche,
            hook_style=blueprint.hook_style,
            jamendo_client_id=jamendo_id,
            audio_out_dir=audio_dir,
            **music_kwargs,
        )
        if music_res is not None:
            music_file_rel, audio_license_ref, attribution = music_res
            props = props.model_copy(update={"musicFile": music_file_rel})
            if attribution and attribution not in blueprint.description:
                limit = 4500 if is_longform else 1450
                updated_desc = f"{blueprint.description}\n{attribution}"[:limit]
                blueprint = blueprint.model_copy(update={"description": updated_desc})

    if is_longform or props.visualStyle != "zackd_3d":
        vision_selector = build_broll_vision_selector(
            api_key=settings.gemini_api_key,
            api_keys=getattr(settings, "gemini_api_keys", None),
            seed_key=run_id,
        )
        props = populate_scene_broll(
            props=props,
            broll_dir=broll_dir,
            pexels_api_key=settings.pexels_api_key,
            pixabay_api_key=getattr(settings, "pixabay_api_key", ""),
            topic_title=topic.title,
            vision_selector=vision_selector,
        )
    else:
        print(
            f"[main] Skipping stock B-roll for zackd_3d Short "
            f"(mode={props.visualMode}, rig={props.visualRig}, xray={props.xrayFocus!r})."
        )
    duration_seconds = props.totalDurationInFrames / float(props.fps)
    props_path = prepare_remotion_public(
        props=props,
        assets_dir=settings.assets_dir,
        remotion_dir=settings.remotion_dir,
    )
    out_mp4 = settings.out_dir / f"{run_id}.mp4"
    render_kwargs = {"composition_id": "DeepDiveVideo"} if is_longform else {}
    render_short_mp4(
        remotion_dir=settings.remotion_dir,
        props_path=props_path,
        output_mp4=out_mp4,
        concurrency=settings.remotion_concurrency,
        **render_kwargs,
    )
    verify_rendered_mp4(
        out_mp4,
        expected_duration_s=duration_seconds,
        expected_width=int(props.width or (1920 if is_longform else 1080)),
        expected_height=int(props.height or (1080 if is_longform else 1920)),
    )

    kicker_text = getattr(blueprint.scenes[0], "kicker", "AMERICAN MARKUP")
    out_thumb = settings.out_dir / f"{run_id}_thumb.jpg"
    thumb_kwargs: dict[str, object] = {"landscape": True} if is_longform else {}
    generate_thumbnail(
        title=blueprint.title,
        accent_color=blueprint.accent_color,
        output_path=out_thumb,
        kicker=kicker_text,
        blueprint=blueprint,
        props=props,
        remotion_dir=settings.remotion_dir,
        **thumb_kwargs,
    )

    youtube_video_id: str | None = None
    publish_at: str | None = None
    publish_status = "rendered"
    comment_posted = False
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
        occupied_dates: set[date] = set()
        if settings.youtube_privacy_status == "scheduled":
            scheduled_getter = getattr(db, "get_scheduled_video_ids", None)
            scheduled_ids = scheduled_getter(days=14) if callable(scheduled_getter) else []
            if scheduled_ids:
                occupied_dates = get_scheduled_publish_dates(creds=creds, video_ids=scheduled_ids)
                db.record_quota_usage(today_utc, 1)

        youtube_video_id, publish_at = upload_short(
            creds=creds,
            mp4_path=out_mp4,
            blueprint=blueprint,
            privacy_status=settings.youtube_privacy_status,
            publish_time_utc=settings.youtube_publish_time_utc,
            public_stats_viewable=bool(getattr(settings, "youtube_public_stats_viewable", False)),
            occupied_dates=occupied_dates,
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
                comment_posted = True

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
        comment_posted=comment_posted,
        audio_license_ref=audio_license_ref,
    )

    if not (args.dry_run or settings.dry_run) and (settings.root_dir / "site").exists():
        dispatch_kwargs = {"video_format": "deep-dive"} if is_longform else {}
        publish_news_dispatch(
            site_dir=settings.root_dir / "site",
            topic=topic,
            blueprint=blueprint,
            youtube_video_id=youtube_video_id,
            **dispatch_kwargs,
        )
        print(f"[site] Updated newsroom wire + RSS/sitemap for run_id={run_id}")

    extra_chats = getattr(settings, "telegram_extra_chat_ids", ())
    send_short_preview(
        bot_token=settings.telegram_bot_token,
        chat_id=settings.telegram_chat_id,
        extra_chat_ids=extra_chats,
        mp4_path=out_mp4,
        blueprint=blueprint,
        youtube_video_id=youtube_video_id,
        duration_seconds=duration_seconds,
        source_url=topic.source_url,
        publish_status=publish_status,
        publish_at=publish_at,
        voice_id=selected_voice,
        thumb_path=out_thumb,
        is_longform=is_longform,
    )
    if is_longform or datetime.now(timezone.utc).weekday() in {0, 2, 4}:
        try:
            pack = generate_community_pack(
                api_key=settings.gemini_api_key,
                model=settings.gemini_model,
                blueprint=blueprint,
                topic=topic,
                youtube_video_id=youtube_video_id,
                is_longform=is_longform,
                seed_key=run_id,
                api_keys=getattr(settings, "gemini_api_keys", None),
                nvidia_api_keys=getattr(settings, "nvidia_api_keys", None),
                nvidia_model=getattr(settings, "nvidia_model", "qwen/qwen4-35b-a3b"),
            )
            send_community_pack(
                bot_token=settings.telegram_bot_token,
                chat_id=settings.telegram_chat_id,
                extra_chat_ids=extra_chats,
                pack=pack,
                thumb_path=out_thumb,
                video_title=blueprint.title,
            )
            print(f"[community] Sent Telegram poll & post draft for run_id={run_id}")
        except Exception as exc:
            print(f"[community] Warning: community poll pack skipped ({type(exc).__name__}: {exc})")
    print(f"[main] Completed run_id={run_id} status={publish_status}")
    return 0


def run_weekly_maintenance() -> int:
    """Sync YouTube Analytics, update prompt weights, and export Neon backup JSON."""
    settings = load_settings()
    db = NeonDB(settings.database_url)
    db.ensure_schema(settings.root_dir / "sql" / "001_init.sql")

    videos = db.get_uploaded_videos_for_analytics(days=30)
    yt_to_row = {v["youtube_video_id"]: v for v in videos if v.get("youtube_video_id")}
    yt_to_uuid = {yt_id: row["id"] for yt_id, row in yt_to_row.items()}
    videos_synced = 0
    weights_updated = 0
    retention_notes: list[str] = []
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
        ranked_by_views = sorted(
            metrics_map.items(),
            key=lambda kv: int(kv[1].get("views", 0)),
            reverse=True,
        )
        for yt_id, metrics in ranked_by_views[:5]:
            if int(metrics.get("views", 0)) < 25:
                continue
            row = yt_to_row[yt_id]
            try:
                curve = fetch_video_retention_curve(creds=creds, youtube_video_id=yt_id, days_back=30)
                report = analyze_retention_against_scenes(
                    curve,
                    scene_props=row.get("scene_props_json"),
                    duration_seconds=row.get("duration_seconds"),
                )
                if report.get("diagnosis") != "insufficient_data":
                    note = (
                        f"{str(row.get('title', yt_id))[:38]} ({int(metrics.get('views', 0))}v): "
                        f"{report['recommendation']}"
                    )
                    retention_notes.append(note)
                    print(f"[retention] {note}")
            except Exception as exc:
                print(f"[retention] Skipped curve for {yt_id} ({type(exc).__name__})")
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
        retention_notes=retention_notes,
    )
    return 0


def run_post_comments() -> int:
    """Post engagement comments on scheduled Shorts once YouTube flips them to public."""
    settings = load_settings()
    if not settings.youtube_refresh_token:
        print("[comments] Skipping (YOUTUBE_REFRESH_TOKEN missing)")
        return 0

    db = NeonDB(settings.database_url)
    db.ensure_schema(settings.root_dir / "sql" / "001_init.sql")
    pending = db.get_videos_pending_comment(days=7)
    if not pending:
        print("[comments] No pending videos awaiting engagement comments.")
        return 0

    today_utc = datetime.now(timezone.utc).date()
    quota = db.get_daily_quota_usage(today_utc)
    if quota["units_used"] + 60 > settings.youtube_daily_quota_limit:
        print("[comments] Daily quota guard close to limit; skipping comment posting.")
        return 0

    creds = build_credentials(
        settings.youtube_client_id,
        settings.youtube_client_secret,
        settings.youtube_refresh_token,
    )
    posted = 0
    for row in pending:
        yt_id = row["youtube_video_id"]
        privacy = get_video_privacy_status(creds=creds, video_id=yt_id)
        db.record_quota_usage(today_utc, 1)
        if privacy in {"public", "unlisted"}:
            if post_top_comment(creds=creds, video_id=yt_id, comment_text=row["pinned_comment"]):
                db.record_quota_usage(today_utc, 50)
                db.mark_comment_posted(row["id"], mark_published=(privacy == "public"))
                posted += 1
    print(f"[comments] Checked {len(pending)} pending videos, posted {posted} comment(s).")
    return 0


def run_sync_video_settings(video_ids: list[str] | None = None) -> int:
    """Apply configured synthetic-media and public-stats flags to existing YouTube videos."""
    settings = load_settings()
    if not settings.youtube_refresh_token:
        print("[sync-settings] Skipping (YOUTUBE_REFRESH_TOKEN missing)")
        return 0

    db = NeonDB(settings.database_url)
    db.ensure_schema(settings.root_dir / "sql" / "001_init.sql")

    targets = [vid.strip() for vid in (video_ids or []) if vid.strip()]
    if not targets:
        rows = db.get_uploaded_videos_for_analytics(days=365)
        targets = [r["youtube_video_id"] for r in rows if r.get("youtube_video_id")]
    if not targets:
        print("[sync-settings] No uploaded YouTube video IDs found.")
        return 0

    creds = build_credentials(
        settings.youtube_client_id,
        settings.youtube_client_secret,
        settings.youtube_refresh_token,
    )
    today_utc = datetime.now(timezone.utc).date()
    synth_flag = bool(getattr(settings, "youtube_synthetic_media", False))
    public_stats = bool(getattr(settings, "youtube_public_stats_viewable", False))

    for yt_id in targets:
        quota = db.get_daily_quota_usage(today_utc)
        if quota["units_used"] + 55 > settings.youtube_daily_quota_limit:
            print("[sync-settings] Daily quota guard close to limit; stopping early.")
            break
        update_video_status(
            creds=creds,
            video_id=yt_id,
            contains_synthetic_media=synth_flag,
            public_stats_viewable=public_stats,
        )
        db.record_quota_usage(today_utc, 51)
        db.mark_synthetic_media_flag(yt_id, synth_flag)
    return 0


def run_community_posts() -> int:
    """Generate and deliver ready-to-post YouTube Community Poll & Post copy to Telegram."""
    settings = load_settings()
    db = NeonDB(settings.database_url)
    db.ensure_schema(settings.root_dir / "sql" / "001_init.sql")
    recent_videos = db.get_uploaded_videos_for_analytics(days=14)
    latest_title = str(recent_videos[0].get("title", "American Markup")) if recent_videos else "American Markup"
    is_lf = bool(recent_videos and str(recent_videos[0].get("run_id", "")).startswith("deep-"))
    pack = generate_community_pack(
        api_key=settings.gemini_api_key,
        model=settings.gemini_model,
        recent_videos=recent_videos,
        is_longform=is_lf,
        seed_key=datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        api_keys=getattr(settings, "gemini_api_keys", None),
        nvidia_api_keys=getattr(settings, "nvidia_api_keys", None),
        nvidia_model=getattr(settings, "nvidia_model", "qwen/qwen4-35b-a3b"),
    )
    send_community_pack(
        bot_token=settings.telegram_bot_token,
        chat_id=settings.telegram_chat_id,
        extra_chat_ids=getattr(settings, "telegram_extra_chat_ids", ()),
        pack=pack,
        video_title=latest_title,
    )
    print(f"[community] Dispatched poll pack to Telegram: {pack.poll_question}")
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


def run_sync_site() -> int:
    """Rebuild RSS 2.0 feed and XML sitemap from site/data/news.json."""
    settings = load_settings()
    news_json = sync_site_feeds(settings.root_dir / "site")
    print(f"[site] Synchronized RSS & sitemap from {news_json}")
    return 0


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="US Tech Shorts Automated Pipeline")
    parser.add_argument("--run-id", default="", help="Override run_id (default: UTC YYYY-MM-DD)")
    parser.add_argument("--dry-run", action="store_true", help="Render & notify without YouTube upload")
    parser.add_argument("--longform", action="store_true", help="Generate weekly 3-5 min 16:9 Deep Dive video")
    parser.add_argument("--demo-render", action="store_true", help="Offline render test (no DB/Gemini/YT)")
    parser.add_argument("--force", action="store_true", help="Re-run even if run_id exists in Neon")
    parser.add_argument(
        "--skip-if-rendered",
        action="store_true",
        help="Skip when run_id is already rendered/delivered in Neon (used by Telegram-only cron)",
    )
    parser.add_argument("--weekly", action="store_true", help="Run weekly analytics sync & Neon backup")
    parser.add_argument("--post-comments", action="store_true", help="Post pinned comments on newly published Shorts")
    parser.add_argument(
        "--sync-video-settings",
        action="store_true",
        help="Sync synthetic media & public stats flags on uploaded videos",
    )
    parser.add_argument(
        "--video-id",
        action="append",
        default=[],
        help="Optional YouTube video ID(s) for --sync-video-settings",
    )
    parser.add_argument("--sync-site", action="store_true", help="Rebuild site/rss.xml and site/sitemap.xml")
    parser.add_argument("--community-posts", action="store_true", help="Generate Community Poll/Post drafts to Telegram")
    parser.add_argument("--check-db", action="store_true", help="Apply schema and verify Neon connection")
    return parser.parse_args(argv)


if __name__ == "__main__":
    cli_args = parse_args(sys.argv[1:])
    if cli_args.check_db:
        raise SystemExit(run_check_db())
    if cli_args.sync_site:
        raise SystemExit(run_sync_site())
    if cli_args.community_posts:
        raise SystemExit(run_community_posts())
    if cli_args.post_comments:
        raise SystemExit(run_post_comments())
    if cli_args.sync_video_settings:
        raise SystemExit(run_sync_video_settings(cli_args.video_id))
    raise SystemExit(run_weekly_maintenance() if cli_args.weekly else run_daily(cli_args))
