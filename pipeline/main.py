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
from .models import (
    CutawayStyle,
    EnvironmentId,
    RemotionProps,
    ShortBlueprint,
    ShotBeatProps,
    VisualMode,
    VisualRigId,
    _ZACKD_VALID_CUTAWAYS,
    _ZACKD_VALID_ENVIRONMENTS,
    _ZACKD_VALID_MODES,
    _ZACKD_VALID_RIGS,
    resolve_default_environment,
    resolve_zackd_visual_spec,
)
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


_ALL_ZACKD_RIGS: tuple[VisualRigId, ...] = (
    "card_terminal",
    "receipt_printer",
    "money_flow_scale",
    "subscription_vault",
    "shrink_package",
    "ai_chip_server",
)

_DISTINCT_ENV_BY_RIG: dict[VisualRigId, EnvironmentId] = {
    "card_terminal": "retail_checkout",
    "receipt_printer": "subscription_office",
    "money_flow_scale": "warehouse_scale_bay",
    "subscription_vault": "bank_vault_desk",
    "shrink_package": "grocery_aisle",
    "ai_chip_server": "datacenter_aisle",
}

_ALL_CUTAWAY_STYLES: tuple[CutawayStyle, ...] = (
    "cross_section",
    "exploded",
    "xray_shell",
)

_NICHE_RIG_PREFERENCE: dict[str, tuple[VisualRigId, ...]] = {
    "fintech_and_cards": (
        "receipt_printer",
        "money_flow_scale",
        "subscription_vault",
        "card_terminal",
        "shrink_package",
        "ai_chip_server",
    ),
    "consumer_economics": (
        "receipt_printer",
        "shrink_package",
        "money_flow_scale",
        "subscription_vault",
        "card_terminal",
        "ai_chip_server",
    ),
    "us_business_money": (
        "money_flow_scale",
        "receipt_printer",
        "subscription_vault",
        "card_terminal",
        "shrink_package",
        "ai_chip_server",
    ),
    "ai_business_models": (
        "ai_chip_server",
        "money_flow_scale",
        "subscription_vault",
        "receipt_printer",
        "card_terminal",
        "shrink_package",
    ),
    "big_tech_money": (
        "ai_chip_server",
        "subscription_vault",
        "money_flow_scale",
        "card_terminal",
        "receipt_printer",
        "shrink_package",
    ),
    "ai_architecture": (
        "ai_chip_server",
        "money_flow_scale",
        "receipt_printer",
        "subscription_vault",
        "card_terminal",
        "shrink_package",
    ),
    "internet_infrastructure": (
        "ai_chip_server",
        "money_flow_scale",
        "subscription_vault",
        "card_terminal",
        "receipt_printer",
        "shrink_package",
    ),
    "chip_hardware": (
        "ai_chip_server",
        "shrink_package",
        "money_flow_scale",
        "receipt_printer",
        "card_terminal",
        "subscription_vault",
    ),
}

_SCENE_TYPE_RIG_ORDER: dict[str, tuple[VisualRigId, ...]] = {
    "receipt_breakdown": ("receipt_printer", "card_terminal", "money_flow_scale", "subscription_vault", "shrink_package", "ai_chip_server"),
    "document_zoom": ("receipt_printer", "subscription_vault", "card_terminal", "money_flow_scale", "shrink_package", "ai_chip_server"),
    "dollar_split": ("money_flow_scale", "receipt_printer", "subscription_vault", "card_terminal", "shrink_package", "ai_chip_server"),
    "bar_chart": ("money_flow_scale", "receipt_printer", "subscription_vault", "card_terminal", "ai_chip_server", "shrink_package"),
    "line_chart": ("money_flow_scale", "ai_chip_server", "receipt_printer", "subscription_vault", "shrink_package", "card_terminal"),
    "comparison_table": ("money_flow_scale", "shrink_package", "receipt_printer", "subscription_vault", "card_terminal", "ai_chip_server"),
    "flow_diagram": ("subscription_vault", "card_terminal", "ai_chip_server", "receipt_printer", "money_flow_scale", "shrink_package"),
    "dot_grid": ("subscription_vault", "shrink_package", "receipt_printer", "ai_chip_server", "card_terminal", "money_flow_scale"),
    "stat_counter": ("shrink_package", "receipt_printer", "subscription_vault", "ai_chip_server", "card_terminal", "money_flow_scale"),
    "callout_card": ("subscription_vault", "card_terminal", "receipt_printer", "shrink_package", "ai_chip_server", "money_flow_scale"),
    "timeline_stack": ("receipt_printer", "subscription_vault", "money_flow_scale", "ai_chip_server", "card_terminal", "shrink_package"),
    "quote_highlight": ("receipt_printer", "subscription_vault", "card_terminal", "money_flow_scale", "shrink_package", "ai_chip_server"),
}


def _rig_default_mode(rig: VisualRigId, primary_mode: VisualMode) -> VisualMode:
    if rig == "subscription_vault":
        return "clay_cartoon"
    if rig in {"money_flow_scale", "receipt_printer", "ai_chip_server", "shrink_package", "card_terminal"}:
        return "macro_object"
    return primary_mode


def _build_default_shot_beats(
    beat: str,
    rig: VisualRigId,
    cutaway_style: CutawayStyle,
) -> list[ShotBeatProps]:
    """Build 2 crisp ~1.5-2.5s pacing sub-beats matching remotion/src/zackd/types.ts."""
    if beat == "establishing":
        return [
            ShotBeatProps(
                startRatio=0.0,
                endRatio=0.55,
                shotType="establishing_wide",
                cutawayStyle=cutaway_style,
                focalHint="grounded set action hook",
            ),
            ShotBeatProps(
                startRatio=0.55,
                endRatio=1.0,
                shotType="hand_macro" if rig == "card_terminal" else "mechanism_cu",
                cutawayStyle=cutaway_style,
                focalHint="contact point push in",
            ),
        ]
    if beat == "xray":
        return [
            ShotBeatProps(
                startRatio=0.0,
                endRatio=0.48,
                shotType="cutaway_orbit",
                cutawayStyle=cutaway_style,
                focalHint="slice open mechanism",
            ),
            ShotBeatProps(
                startRatio=0.48,
                endRatio=1.0,
                shotType="scale_drop_cu" if rig == "money_flow_scale" else "mechanism_cu",
                cutawayStyle=cutaway_style,
                focalHint="internal payoff reveal",
            ),
        ]
    if beat == "aftermath":
        return [
            ShotBeatProps(
                startRatio=0.0,
                endRatio=0.5,
                shotType="mechanism_cu",
                cutawayStyle=cutaway_style,
                focalHint="final consequence",
            ),
            ShotBeatProps(
                startRatio=0.5,
                endRatio=1.0,
                shotType="aftermath_pullback",
                cutawayStyle=cutaway_style,
                focalHint="loop match establishing frame",
            ),
        ]
    return [
        ShotBeatProps(
            startRatio=0.0,
            endRatio=0.52,
            shotType="scale_drop_cu" if rig == "money_flow_scale" else "cutaway_orbit",
            cutawayStyle=cutaway_style,
            focalHint="proof angle cutaway",
        ),
        ShotBeatProps(
            startRatio=0.52,
            endRatio=1.0,
            shotType="mechanism_cu",
            cutawayStyle=cutaway_style,
            focalHint="tight mechanism close up",
        ),
    ]


def _route_middle_scene_visual(
    scene_type: str,
    *,
    primary_mode: VisualMode,
    primary_rig: VisualRigId,
    prev_rig: VisualRigId,
    sub_niche: str = "",
    used_middle_rigs: list[VisualRigId] | None = None,
    avoid_next_rig: VisualRigId | None = None,
) -> tuple[VisualMode, VisualRigId]:
    """Route middle Zack D editorial scenes across all 6 rigs with zero consecutive duplicates."""
    scene_order = _SCENE_TYPE_RIG_ORDER.get(scene_type, _ALL_ZACKD_RIGS)
    niche_order = _NICHE_RIG_PREFERENCE.get(sub_niche.strip().lower(), ())

    candidates: list[VisualRigId] = [scene_order[0]]
    for rig in (*niche_order, *scene_order, *_ALL_ZACKD_RIGS):
        if rig not in candidates:
            candidates.append(rig)

    allowed = [r for r in candidates if r != prev_rig]
    if avoid_next_rig is not None:
        non_next = [r for r in allowed if r != avoid_next_rig]
        if non_next:
            allowed = non_next

    used_counts: dict[VisualRigId, int] = {r: 0 for r in _ALL_ZACKD_RIGS}
    for r in (used_middle_rigs or ()):
        used_counts[r] = used_counts.get(r, 0) + 1

    primary_match = scene_order[0]
    if primary_match in allowed and used_counts[primary_match] == 0:
        best = primary_match
    else:
        best = min(
            allowed,
            key=lambda r: (used_counts[r], 1 if r == primary_rig else 0, allowed.index(r)),
        )

    return (_rig_default_mode(best, primary_mode), best)


def _apply_zackd_props(
    props: RemotionProps,
    blueprint: object,
    *,
    topic_slug: str = "",
    topic_title: str = "",
) -> RemotionProps:
    """Populate Zack D 3D Cinema x American Markup Cards props, rig routing, environments, and shot beats."""
    sub_niche = str(getattr(blueprint, "sub_niche", "consumer_economics"))
    resolved = resolve_zackd_visual_spec(
        title=topic_title or str(getattr(blueprint, "title", "")),
        slug=topic_slug,
        sub_niche=sub_niche,
        hook_style=str(getattr(blueprint, "hook_style", "hidden_mechanism")),
    )
    raw_mode = str(getattr(blueprint, "visual_mode", "") or "").strip().lower()
    raw_rig = str(getattr(blueprint, "visual_rig", "") or "").strip().lower()
    raw_env = str(getattr(blueprint, "environment_id", "") or "").strip().lower()
    raw_cutaway = str(getattr(blueprint, "cutaway_style", "") or "").strip().lower()

    primary_mode: VisualMode = (
        raw_mode if raw_mode in _ZACKD_VALID_MODES else resolved["visual_mode"]  # type: ignore[assignment]
    )
    primary_rig: VisualRigId = (
        raw_rig if raw_rig in _ZACKD_VALID_RIGS else resolved["visual_rig"]  # type: ignore[assignment]
    )
    if raw_env in _ZACKD_VALID_ENVIRONMENTS:
        primary_env: EnvironmentId = raw_env  # type: ignore[assignment]
    elif primary_rig == resolved["visual_rig"] and resolved.get("environment_id") in _ZACKD_VALID_ENVIRONMENTS:
        primary_env = resolved["environment_id"]  # type: ignore[assignment]
    else:
        primary_env = resolve_default_environment(primary_rig)

    if raw_cutaway in _ZACKD_VALID_CUTAWAYS:
        primary_cutaway: CutawayStyle = raw_cutaway  # type: ignore[assignment]
    elif resolved.get("cutaway_style") in _ZACKD_VALID_CUTAWAYS:
        primary_cutaway = resolved["cutaway_style"]  # type: ignore[assignment]
    else:
        primary_cutaway = "cross_section"

    raw_focus = str(getattr(blueprint, "xray_focus", "") or "").replace("\u2014", " ").replace("\u2013", " to ").strip()
    xray_focus = raw_focus[:64] if raw_focus else resolved["xray_focus"]

    total = len(props.scenes)
    updated_scenes = []
    prev_rig: VisualRigId | None = None
    used_rigs: list[VisualRigId] = []
    base_cutaway_idx = (
        _ALL_CUTAWAY_STYLES.index(primary_cutaway)
        if primary_cutaway in _ALL_CUTAWAY_STYLES
        else 0
    )
    for idx, sc in enumerate(props.scenes):
        data_mode = str(sc.data.get("visual_mode") or "").strip().lower()
        data_rig = str(sc.data.get("visual_rig") or "").strip().lower()
        data_env = str(sc.data.get("environment_id") or "").strip().lower()
        data_cutaway = str(sc.data.get("cutaway_style") or "").strip().lower()

        sc_cutaway: CutawayStyle
        if sc.cutawayStyle is not None:
            sc_cutaway = sc.cutawayStyle
        elif data_cutaway in _ZACKD_VALID_CUTAWAYS:
            sc_cutaway = data_cutaway  # type: ignore[assignment]
        elif idx >= 6:
            sc_cutaway = _ALL_CUTAWAY_STYLES[(base_cutaway_idx + (idx - 5)) % len(_ALL_CUTAWAY_STYLES)]
        else:
            sc_cutaway = primary_cutaway

        explicit_rig: VisualRigId | None = (
            sc.visualRig
            if sc.visualRig is not None
            else (data_rig if data_rig in _ZACKD_VALID_RIGS else None)  # type: ignore[assignment]
        )
        explicit_mode: VisualMode | None = (
            sc.visualMode
            if sc.visualMode is not None
            else (data_mode if data_mode in _ZACKD_VALID_MODES else None)  # type: ignore[assignment]
        )
        explicit_env: EnvironmentId | None = (
            sc.environmentId
            if sc.environmentId is not None
            else (data_env if data_env in _ZACKD_VALID_ENVIRONMENTS else None)  # type: ignore[assignment]
        )

        if idx == 0:
            beat = "establishing"
            sc_mode: VisualMode = explicit_mode if explicit_mode is not None else primary_mode
            sc_rig: VisualRigId = explicit_rig if explicit_rig is not None else primary_rig
            sc_env: EnvironmentId = (
                explicit_env
                if explicit_env is not None
                else _DISTINCT_ENV_BY_RIG.get(sc_rig, primary_env)
            )
        elif total > 2 and idx == total - 1:
            beat = "aftermath"
            sc_mode = "clay_cartoon"
            all_used = len(set(used_rigs)) >= len(_ALL_ZACKD_RIGS)
            if explicit_rig is not None and explicit_rig != prev_rig and (all_used or explicit_rig not in used_rigs):
                sc_rig = explicit_rig
            else:
                _, sc_rig = _route_middle_scene_visual(
                    sc.scene_type,
                    primary_mode=primary_mode,
                    primary_rig=primary_rig,
                    prev_rig=prev_rig or primary_rig,
                    sub_niche=sub_niche,
                    used_middle_rigs=used_rigs,
                    avoid_next_rig=primary_rig,
                )
            sc_env = (
                explicit_env
                if explicit_env is not None
                else _DISTINCT_ENV_BY_RIG.get(sc_rig, resolve_default_environment(sc_rig))
            )
        else:
            beat = "xray" if (idx == 1 or sc.sfx == "xray_scan") else "result"
            all_used = len(set(used_rigs)) >= len(_ALL_ZACKD_RIGS)
            if explicit_rig is not None and explicit_rig != prev_rig and (all_used or explicit_rig not in used_rigs):
                sc_rig = explicit_rig
                sc_mode = explicit_mode if explicit_mode is not None else _rig_default_mode(sc_rig, primary_mode)
            else:
                sc_mode, sc_rig = _route_middle_scene_visual(
                    sc.scene_type,
                    primary_mode=primary_mode,
                    primary_rig=primary_rig,
                    prev_rig=prev_rig or primary_rig,
                    sub_niche=sub_niche,
                    used_middle_rigs=used_rigs,
                    avoid_next_rig=None,
                )
                if explicit_mode is not None:
                    sc_mode = explicit_mode
            sc_env = (
                explicit_env
                if explicit_env is not None
                else _DISTINCT_ENV_BY_RIG.get(sc_rig, resolve_default_environment(sc_rig))
            )
        used_rigs.append(sc_rig)
        prev_rig = sc_rig

        resolved_beat = sc.cameraBeat or beat
        sc_shot_beats = sc.shotBeats if sc.shotBeats else _build_default_shot_beats(resolved_beat, sc_rig, sc_cutaway)

        raw_metric = str(sc.data.get("callout_metric") or "").replace("\u2014", " ").replace("\u2013", " to ").strip()
        updated_scenes.append(
            sc.model_copy(
                update={
                    "visualMode": sc_mode,
                    "visualRig": sc_rig,
                    "environmentId": sc_env,
                    "cutawayStyle": sc_cutaway,
                    "cameraBeat": resolved_beat,
                    "shotBeats": sc_shot_beats,
                    "calloutMetric": sc.calloutMetric or raw_metric[:28],
                }
            )
        )

    return props.model_copy(
        update={
            "visualStyle": "zackd_editorial",
            "visualMode": primary_mode,
            "visualRig": primary_rig,
            "environmentId": primary_env,
            "cutawayStyle": primary_cutaway,
            "xrayFocus": xray_focus,
            "scenes": updated_scenes,
        }
    )


def _demo_blueprint() -> ShortBlueprint:
    """Deterministic offline blueprint for --demo-render showcasing Zack D 3D Cinema x Markup Cards."""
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
        environment_id="retail_checkout",
        cutaway_style="cross_section",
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
                "visual_rig": "card_terminal",
                "environment_id": "retail_checkout",
                "cutaway_style": "cross_section",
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
                "visual_rig": "receipt_printer",
                "environment_id": "subscription_office",
                "cutaway_style": "cross_section",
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
                "visual_rig": "money_flow_scale",
                "environment_id": "warehouse_scale_bay",
                "cutaway_style": "cross_section",
                "broll_query": "hand tapping credit card",
                "narration": "sending two dollars ten to the bank and ninety cents to networks.",
                "sfx": "coin_clink",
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
                "visual_rig": "subscription_vault",
                "environment_id": "bank_vault_desk",
                "cutaway_style": "cross_section",
                "broll_query": "credit card chip close up",
                "narration": "That seventy percent slice pays for two percent cash back perks.",
                "sfx": "vault_latch",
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
                "visual_rig": "shrink_package",
                "environment_id": "grocery_aisle",
                "cutaway_style": "cross_section",
                "broll_query": "us dollar bills table",
                "narration": "So stores raise shelf tags for one hundred percent of shoppers.",
                "sfx": "stamp",
            },
            {
                "scene_type": "flow_diagram",
                "diagram_title": "THE SWIPE ROUTING LOOP",
                "steps": [
                    {"title": "1. Card Tap", "detail": "Cloud servers route every swipe"},
                    {"title": "2. Higher Shelf Tag", "detail": "Retailers bake fees into prices"},
                    {"title": "3. Cash Subsidy", "detail": "Non-card buyers get zero rebate"},
                ],
                "callout_metric": "NO REBATE",
                "visual_rig": "ai_chip_server",
                "environment_id": "datacenter_aisle",
                "cutaway_style": "cross_section",
                "broll_query": "wallet counting cash",
                "narration": "Routing servers clear every tap fast while cash pays the markup with zero points back.",
                "sfx": "card_tap",
            },
            {
                "scene_type": "loop_closer",
                "takeaway_label": "CHECK THE RECEIPT",
                "payoff_headline": "Your Cash Covers Someone Else's Points",
                "loop_prompt": "FOLLOW THE DOLLAR ->",
                "callout_metric": "CHECK TAG",
                "visual_mode": "clay_cartoon",
                "environment_id": "retail_checkout",
                "cutaway_style": "cross_section",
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
        if props.visualStyle != "zackd_editorial":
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
                f"[main] Skipping stock B-roll for zackd_editorial demo Short "
                f"(mode={props.visualMode}, rig={props.visualRig}, env={props.environmentId}, cutaway={props.cutawayStyle})."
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

    if is_longform or props.visualStyle != "zackd_editorial":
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
            f"[main] Skipping stock B-roll for zackd_editorial Short "
            f"(mode={props.visualMode}, rig={props.visualRig}, env={props.environmentId}, cutaway={props.cutawayStyle}, xray={props.xrayFocus!r})."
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
