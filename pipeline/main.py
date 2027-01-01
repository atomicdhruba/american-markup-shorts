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
    ActorPose,
    CameraFraming,
    CharacterMood,
    CharacterProp,
    CounterpartyRole,
    Custom3DSceneProps,
    CutawayStyle,
    EnvironmentId,
    LightingMood,
    PovActionKind,
    PropItemProps,
    RemotionProps,
    ShortBlueprint,
    ShotBeatProps,
    StoryShotMode,
    TransitionKind,
    VisualMode,
    VisualRigId,
    WorldPopupSpec,
    _HEX_COLOR_RE,
    _VALID_ACTOR_POSES,
    _VALID_COUNTERPARTY_ROLES,
    _VALID_POV_ACTION_KINDS,
    _VALID_STORY_SHOT_MODES,
    _ZACKD_ALL_ENVIRONMENTS,
    _ZACKD_ALL_RIGS,
    _ZACKD_EVERGREEN_SPECS,
    _ZACKD_VALID_CAMERA_FRAMINGS,
    _ZACKD_VALID_CHARACTER_MOODS,
    _ZACKD_VALID_CHARACTER_PROPS,
    _ZACKD_VALID_CUTAWAYS,
    _ZACKD_VALID_LIGHTING_MOODS,
    _ZACKD_VALID_MODES,
    _ZACKD_VALID_TRANSITION_KINDS,
    resolve_default_environment,
    resolve_topic_env_rotation,
    resolve_topic_rig_pool,
    resolve_zackd_visual_spec,
)
from .music_fetcher import fetch_commercial_music_bed
from .renderer import (
    ensure_telegram_size_mp4,
    prepare_remotion_public,
    render_short_mp4,
    verify_rendered_mp4,
)
from .script_generator import (
    _DOMAIN_SPECIALIST_RIGS,
    _ZACKD_ALT_MOOD_ROTATION,
    _ZACKD_BEAT_PROP_VARIANTS,
    _ZACKD_DEFAULT_MOOD_BY_ENV,
    _ZACKD_MIDDLE_FRAMINGS,
    _ZACKD_RIG_CHAR_PROPS,
    _ZACKD_TRANSITION_CYCLE,
    _assign_story_blocking,
    _clip_ui_text,
    _select_choreographed_rig,
    _select_distinct_environment,
    _select_distinct_mood,
    _select_kinetic_transition,
    _select_varied_cutaway,
    _strip_dashes,
    build_broll_vision_selector,
    create_verified_blueprint,
    pick_topic_outfit_hex,
    synthesize_custom_3d_scene,
    synthesize_dynamic_topics,
    synthesize_scene_prop_fields,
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
    "stock_ticker_tower",
    "airline_cabin_seat",
    "medical_billing_desk",
    "drive_thru_kiosk",
    "shipping_container",
    "filing_ledger_press",
    "tax_match_vault",
    "housing_deed_model",
    "utility_grid_meter",
    "vehicle_dealer_lift",
)

_ALL_CUTAWAY_STYLES: tuple[CutawayStyle, ...] = (
    "cross_section",
    "exploded",
    "xray_shell",
)

_NICHE_RIG_PREFERENCE: dict[str, tuple[VisualRigId, ...]] = {
    "fintech_and_cards": ("card_terminal", "receipt_printer", "money_flow_scale", "subscription_vault", "filing_ledger_press", "stock_ticker_tower"),
    "consumer_economics": ("receipt_printer", "money_flow_scale", "subscription_vault", "card_terminal", "filing_ledger_press", "stock_ticker_tower"),
    "us_business_money": ("stock_ticker_tower", "filing_ledger_press", "money_flow_scale", "tax_match_vault", "receipt_printer", "subscription_vault"),
    "ai_business_models": ("ai_chip_server", "stock_ticker_tower", "utility_grid_meter", "shipping_container", "money_flow_scale", "filing_ledger_press"),
    "big_tech_money": ("ai_chip_server", "stock_ticker_tower", "subscription_vault", "money_flow_scale", "utility_grid_meter", "filing_ledger_press"),
    "ai_architecture": ("ai_chip_server", "utility_grid_meter", "shipping_container", "money_flow_scale", "filing_ledger_press", "stock_ticker_tower"),
    "internet_infrastructure": ("ai_chip_server", "utility_grid_meter", "shipping_container", "money_flow_scale", "stock_ticker_tower", "filing_ledger_press"),
    "chip_hardware": ("ai_chip_server", "shipping_container", "utility_grid_meter", "money_flow_scale", "stock_ticker_tower", "filing_ledger_press"),
}

_SCENE_TYPE_RIG_ORDER: dict[str, tuple[VisualRigId, ...]] = {
    "receipt_breakdown": ("receipt_printer", "medical_billing_desk", "drive_thru_kiosk", "utility_grid_meter", "vehicle_dealer_lift", "card_terminal", "filing_ledger_press"),
    "document_zoom": ("filing_ledger_press", "tax_match_vault", "housing_deed_model", "medical_billing_desk", "receipt_printer", "subscription_vault"),
    "dollar_split": ("money_flow_scale", "tax_match_vault", "housing_deed_model", "receipt_printer", "filing_ledger_press", "subscription_vault"),
    "bar_chart": ("stock_ticker_tower", "utility_grid_meter", "tax_match_vault", "money_flow_scale", "receipt_printer", "subscription_vault"),
    "line_chart": ("stock_ticker_tower", "housing_deed_model", "utility_grid_meter", "money_flow_scale", "ai_chip_server", "filing_ledger_press"),
    "comparison_table": ("money_flow_scale", "vehicle_dealer_lift", "housing_deed_model", "filing_ledger_press", "shrink_package", "airline_cabin_seat"),
    "flow_diagram": ("subscription_vault", "utility_grid_meter", "vehicle_dealer_lift", "card_terminal", "shipping_container", "ai_chip_server"),
    "dot_grid": ("subscription_vault", "housing_deed_model", "tax_match_vault", "shrink_package", "airline_cabin_seat", "receipt_printer"),
    "stat_counter": ("tax_match_vault", "utility_grid_meter", "vehicle_dealer_lift", "shrink_package", "stock_ticker_tower", "receipt_printer", "medical_billing_desk"),
    "callout_card": ("subscription_vault", "tax_match_vault", "housing_deed_model", "filing_ledger_press", "card_terminal", "drive_thru_kiosk"),
    "timeline_stack": ("filing_ledger_press", "tax_match_vault", "housing_deed_model", "stock_ticker_tower", "receipt_printer", "shipping_container"),
    "quote_highlight": ("filing_ledger_press", "tax_match_vault", "housing_deed_model", "medical_billing_desk", "receipt_printer", "subscription_vault"),
}


def _rig_default_mode(rig: VisualRigId, primary_mode: VisualMode) -> VisualMode:
    if rig in {"subscription_vault", "airline_cabin_seat", "drive_thru_kiosk"}:
        return "clay_cartoon"
    if rig in {
        "money_flow_scale",
        "receipt_printer",
        "ai_chip_server",
        "shrink_package",
        "card_terminal",
        "stock_ticker_tower",
        "medical_billing_desk",
        "shipping_container",
        "filing_ledger_press",
        "tax_match_vault",
        "housing_deed_model",
        "utility_grid_meter",
        "vehicle_dealer_lift",
    }:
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
    topic_pool: list[VisualRigId] | None = None,
    used_middle_rigs: list[VisualRigId] | None = None,
    avoid_next_rig: VisualRigId | None = None,
) -> tuple[VisualMode, VisualRigId]:
    """Route middle Zack D scenes within a story-coherent 3-5 rig topic pool with no consecutive repeats."""
    scene_order = _SCENE_TYPE_RIG_ORDER.get(scene_type, _ALL_ZACKD_RIGS)
    if topic_pool:
        pool_candidates: list[VisualRigId] = [r for r in topic_pool if r in _ZACKD_ALL_RIGS]
        if not pool_candidates:
            pool_candidates = [primary_rig]
        candidates: list[VisualRigId] = [r for r in scene_order if r in pool_candidates]
        for rig in pool_candidates:
            if rig not in candidates:
                candidates.append(rig)
    else:
        niche_order = _NICHE_RIG_PREFERENCE.get(sub_niche.strip().lower(), ())
        candidates = []
        for rig in (*niche_order, *scene_order):
            if rig not in candidates:
                candidates.append(rig)
        if not candidates:
            candidates = list(_ALL_ZACKD_RIGS)

    allowed = [r for r in candidates if r != prev_rig] or candidates
    if avoid_next_rig is not None:
        non_next = [r for r in allowed if r != avoid_next_rig]
        if non_next:
            allowed = non_next

    used_counts: dict[VisualRigId, int] = {}
    for r in (used_middle_rigs or ()):
        used_counts[r] = used_counts.get(r, 0) + 1

    min_used = min(used_counts.get(r, 0) for r in allowed)
    least_used = [r for r in allowed if used_counts.get(r, 0) == min_used]
    best = min(
        least_used,
        key=lambda r: (1 if (r == primary_rig and len(least_used) > 1) else 0, allowed.index(r)),
    )
    return (_rig_default_mode(best, primary_mode), best)


def _select_framing(
    *,
    scene_index: int,
    is_opener: bool,
    is_closer: bool,
    rig: VisualRigId,
    prev_rig: VisualRigId | None,
    prev_framing: CameraFraming | None,
    explicit_framing: CameraFraming | None,
) -> CameraFraming:
    if explicit_framing is not None and not (rig == prev_rig and explicit_framing == prev_framing):
        return explicit_framing
    if is_opener:
        return "establishing_wide"
    if is_closer:
        if rig == prev_rig and prev_framing == "aftermath_pullback":
            return "low_hero"
        return "aftermath_pullback"
    for offset in range(len(_ZACKD_MIDDLE_FRAMINGS)):
        cand = _ZACKD_MIDDLE_FRAMINGS[(scene_index + offset) % len(_ZACKD_MIDDLE_FRAMINGS)]
        if cand != prev_framing:
            return cand  # type: ignore[return-value]
    return "macro_tight"


def _apply_zackd_props(
    props: RemotionProps,
    blueprint: object,
    *,
    topic_slug: str = "",
    topic_title: str = "",
) -> RemotionProps:
    """Populate Zack D 3D Cinema x Markup Cards props with topic-coherent pools and synthesized prop data."""
    effective_title = topic_title or str(getattr(blueprint, "title", ""))
    sub_niche = str(getattr(blueprint, "sub_niche", "consumer_economics"))
    is_evergreen = (topic_slug or "").strip().lower() in _ZACKD_EVERGREEN_SPECS
    resolved = resolve_zackd_visual_spec(
        title=effective_title,
        slug=topic_slug,
        sub_niche=sub_niche,
        hook_style=str(getattr(blueprint, "hook_style", "hidden_mechanism")),
    )
    raw_pool = list(resolve_topic_rig_pool(title=effective_title, slug=topic_slug, sub_niche=sub_niche))
    raw_mode = str(getattr(blueprint, "visual_mode", "") or "").strip().lower()
    raw_rig = str(getattr(blueprint, "visual_rig", "") or "").strip().lower()
    raw_env = str(getattr(blueprint, "environment_id", "") or "").strip().lower()
    raw_cutaway = str(getattr(blueprint, "cutaway_style", "") or "").strip().lower()
    raw_mood = str(getattr(blueprint, "lighting_mood", "") or "").strip().lower()
    raw_outfit = str(getattr(blueprint, "character_outfit_hex", "") or "").strip()

    primary_mode: VisualMode = (
        raw_mode if raw_mode in _ZACKD_VALID_MODES else resolved["visual_mode"]  # type: ignore[assignment]
    )
    if raw_rig in _ZACKD_ALL_RIGS and (
        raw_rig == "custom_diorama" or raw_rig in raw_pool or is_evergreen or not (effective_title or topic_slug)
    ):
        primary_rig: VisualRigId = raw_rig  # type: ignore[assignment]
    elif resolved["visual_rig"] in raw_pool or is_evergreen:
        primary_rig = resolved["visual_rig"]  # type: ignore[assignment]
    else:
        primary_rig = raw_pool[0] if raw_pool else resolved["visual_rig"]  # type: ignore[assignment]

    topic_pool: list[VisualRigId] = [primary_rig]
    for cand in raw_pool:
        if cand not in topic_pool:
            topic_pool.append(cand)

    custom_env_rotation: tuple[EnvironmentId, ...] | None = (
        resolve_topic_env_rotation(effective_title, topic_slug, sub_niche, primary_rig)
        if primary_rig == "custom_diorama"
        else None
    )
    if custom_env_rotation is not None:
        if raw_env in custom_env_rotation and (
            raw_env != "bank_vault_desk" or custom_env_rotation[0] == "bank_vault_desk"
        ):
            primary_env: EnvironmentId = raw_env  # type: ignore[assignment]
        else:
            primary_env = custom_env_rotation[0]
    else:
        default_env: EnvironmentId = (
            resolved["environment_id"]  # type: ignore[assignment]
            if primary_rig == resolved["visual_rig"] and resolved.get("environment_id") in _ZACKD_ALL_ENVIRONMENTS
            else resolve_default_environment(primary_rig)
        )
        rerouted_or_specialist = (raw_rig != primary_rig) or (primary_rig in _DOMAIN_SPECIALIST_RIGS)
        if rerouted_or_specialist and raw_env != default_env:
            primary_env = default_env
        elif raw_env in _ZACKD_ALL_ENVIRONMENTS:
            primary_env = raw_env  # type: ignore[assignment]
        else:
            primary_env = default_env

    if raw_cutaway in _ZACKD_VALID_CUTAWAYS:
        primary_cutaway: CutawayStyle = raw_cutaway  # type: ignore[assignment]
    elif resolved.get("cutaway_style") in _ZACKD_VALID_CUTAWAYS:
        primary_cutaway = resolved["cutaway_style"]  # type: ignore[assignment]
    else:
        primary_cutaway = "cross_section"

    primary_mood: LightingMood = (
        raw_mood
        if raw_mood in _ZACKD_VALID_LIGHTING_MOODS
        else _ZACKD_DEFAULT_MOOD_BY_ENV.get(primary_env, "warm_retail")  # type: ignore[assignment]
    )
    outfit_hex: str = (
        raw_outfit if _HEX_COLOR_RE.match(raw_outfit) else pick_topic_outfit_hex(topic_slug or effective_title or props.runId)
    )
    xray_focus = _strip_dashes(str(getattr(blueprint, "xray_focus", "") or ""))[:64] or resolved["xray_focus"]

    total = len(props.scenes)
    updated_scenes = []
    prev_rig: VisualRigId | None = None
    prev_env: EnvironmentId | None = None
    prev_framing: CameraFraming | None = None
    prev_mood: LightingMood | None = None
    prev_cutaway: CutawayStyle | None = None
    prev_trans: TransitionKind | None = None
    prev_layout: str | None = None
    prev_surface: str | None = None
    prev_backdrop: str | None = None
    prev_story_shot_mode: StoryShotMode | None = None
    prev_actor_pose: ActorPose | None = None
    used_counts: dict[str, int] = {}
    last_used_idx: dict[str, int] = {}
    used_hero_parts: set[str] = set()
    middle_env_counts: dict[str, int] = {}
    mood_counts: dict[str, int] = {}
    cutaway_counts: dict[str, int] = {}
    used_hard_match = 0
    forbid_hard_match = (
        sum(
            1
            for sc_item in props.scenes
            if str(
                sc_item.transitionIn
                if sc_item.transitionIn in _ZACKD_VALID_TRANSITION_KINDS
                else ((sc_item.data or {}).get("transition_in") or "")
            )
            .strip()
            .lower()
            == "hard_match"
        )
        > 1
    )
    base_cutaway_idx = (
        _ALL_CUTAWAY_STYLES.index(primary_cutaway)
        if primary_cutaway in _ALL_CUTAWAY_STYLES
        else 0
    )

    for idx, sc in enumerate(props.scenes):
        d = sc.data or {}
        data_mode = str(d.get("visual_mode") or "").strip().lower()
        data_rig = str(d.get("visual_rig") or "").strip().lower()
        data_env = str(d.get("environment_id") or "").strip().lower()
        data_cutaway = str(d.get("cutaway_style") or "").strip().lower()
        data_mood = str(d.get("lighting_mood") or "").strip().lower()
        data_framing = str(d.get("camera_framing") or "").strip().lower()
        data_trans = str(d.get("transition_in") or "").strip().lower()
        data_char_mood = str(d.get("character_mood") or "").strip().lower()
        data_char_prop = str(d.get("character_prop") or "").strip().lower()
        data_outfit = str(d.get("character_outfit_hex") or "").strip()
        data_story_mode = str(d.get("story_shot_mode") or "").strip().lower()
        data_actor_pose = str(d.get("actor_pose") or "").strip().lower()
        data_counterparty = str(d.get("counterparty_role") or "").strip().lower()
        data_pov_action = str(d.get("pov_action") or "").strip().lower()

        explicit_rig: VisualRigId | None = (
            sc.visualRig
            if sc.visualRig in _ZACKD_ALL_RIGS
            else (data_rig if data_rig in _ZACKD_ALL_RIGS else None)  # type: ignore[assignment]
        )
        relevant_rig: VisualRigId | None = (
            explicit_rig
            if (explicit_rig is not None and (explicit_rig in topic_pool or not (effective_title or topic_slug)))
            else None
        )
        explicit_mode: VisualMode | None = (
            sc.visualMode
            if sc.visualMode in _ZACKD_VALID_MODES
            else (data_mode if data_mode in _ZACKD_VALID_MODES else None)  # type: ignore[assignment]
        )
        explicit_env: EnvironmentId | None = (
            sc.environmentId
            if sc.environmentId in _ZACKD_ALL_ENVIRONMENTS
            else (data_env if data_env in _ZACKD_ALL_ENVIRONMENTS else None)  # type: ignore[assignment]
        )
        explicit_cutaway: CutawayStyle | None = (
            sc.cutawayStyle
            if sc.cutawayStyle in _ZACKD_VALID_CUTAWAYS
            else (data_cutaway if data_cutaway in _ZACKD_VALID_CUTAWAYS else None)  # type: ignore[assignment]
        )
        explicit_mood: LightingMood | None = (
            sc.lightingMood
            if sc.lightingMood in _ZACKD_VALID_LIGHTING_MOODS
            else (data_mood if data_mood in _ZACKD_VALID_LIGHTING_MOODS else None)  # type: ignore[assignment]
        )
        explicit_framing: CameraFraming | None = (
            sc.cameraFraming
            if sc.cameraFraming in _ZACKD_VALID_CAMERA_FRAMINGS
            else (data_framing if data_framing in _ZACKD_VALID_CAMERA_FRAMINGS else None)  # type: ignore[assignment]
        )
        explicit_trans: TransitionKind | None = (
            sc.transitionIn
            if sc.transitionIn in _ZACKD_VALID_TRANSITION_KINDS
            else (data_trans if data_trans in _ZACKD_VALID_TRANSITION_KINDS else None)  # type: ignore[assignment]
        )
        explicit_char_mood: CharacterMood | None = (
            sc.characterMood
            if sc.characterMood in _ZACKD_VALID_CHARACTER_MOODS
            else (data_char_mood if data_char_mood in _ZACKD_VALID_CHARACTER_MOODS else None)  # type: ignore[assignment]
        )
        explicit_char_prop: CharacterProp | None = (
            sc.characterProp
            if sc.characterProp in _ZACKD_VALID_CHARACTER_PROPS
            else (data_char_prop if data_char_prop in _ZACKD_VALID_CHARACTER_PROPS else None)  # type: ignore[assignment]
        )
        explicit_outfit = (
            sc.characterOutfitHex
            if (sc.characterOutfitHex and _HEX_COLOR_RE.match(sc.characterOutfitHex))
            else (data_outfit if _HEX_COLOR_RE.match(data_outfit) else None)
        )
        explicit_story_mode: str | None = (
            sc.storyShotMode
            if sc.storyShotMode in _VALID_STORY_SHOT_MODES
            else (data_story_mode if data_story_mode in _VALID_STORY_SHOT_MODES else None)
        )
        explicit_actor_pose: str | None = (
            sc.actorPose
            if sc.actorPose in _VALID_ACTOR_POSES
            else (data_actor_pose if data_actor_pose in _VALID_ACTOR_POSES else None)
        )
        explicit_counterparty: str | None = (
            sc.counterpartyRole
            if sc.counterpartyRole in _VALID_COUNTERPARTY_ROLES
            else (data_counterparty if data_counterparty in _VALID_COUNTERPARTY_ROLES else None)
        )
        explicit_pov_action: str | None = (
            sc.povAction
            if sc.povAction in _VALID_POV_ACTION_KINDS
            else (data_pov_action if data_pov_action in _VALID_POV_ACTION_KINDS else None)
        )
        explicit_popups = sc.worldPopups or d.get("world_popups") or d.get("worldPopups")

        explicit_custom_3d = sc.custom3dScene or d.get("custom_3d_scene") or d.get("custom3dScene")
        wants_custom = (
            explicit_rig == "custom_diorama"
            or (explicit_rig is None and explicit_custom_3d is not None)
            or (explicit_rig is None and primary_rig == "custom_diorama")
        )
        is_opener = idx == 0
        is_closer = total > 2 and idx == total - 1
        if wants_custom:
            beat = "establishing" if is_opener else ("aftermath" if is_closer else ("xray" if (idx == 1 or sc.sfx == "xray_scan") else "result"))
            sc_rig = "custom_diorama"
            sc_mode = explicit_mode if explicit_mode is not None else (primary_mode if is_opener else ("clay_cartoon" if is_closer else "macro_object"))
        elif is_opener:
            beat = "establishing"
            sc_mode = explicit_mode if explicit_mode is not None else primary_mode
            sc_rig = relevant_rig if relevant_rig is not None else primary_rig
        elif is_closer:
            beat = "aftermath"
            sc_mode = explicit_mode if explicit_mode is not None else "clay_cartoon"
            sc_rig = _select_choreographed_rig(
                explicit_rig=relevant_rig,
                topic_pool=list(topic_pool),
                used_counts=used_counts,
                last_used_idx=last_used_idx,
                prev_rig=prev_rig,
                scene_index=idx,
                total_scenes=total,
                preferred_order=_SCENE_TYPE_RIG_ORDER.get(sc.scene_type),
                avoid_rig=primary_rig if len(topic_pool) > 2 else None,
            )  # type: ignore[assignment]
        else:
            beat = "xray" if (idx == 1 or sc.sfx == "xray_scan") else "result"
            sc_rig = _select_choreographed_rig(
                explicit_rig=relevant_rig,
                topic_pool=list(topic_pool),
                used_counts=used_counts,
                last_used_idx=last_used_idx,
                prev_rig=prev_rig,
                scene_index=idx,
                total_scenes=total,
                preferred_order=_SCENE_TYPE_RIG_ORDER.get(sc.scene_type),
            )  # type: ignore[assignment]
            sc_mode = explicit_mode if explicit_mode is not None else _rig_default_mode(sc_rig, primary_mode)

        reused_rig = (sc_rig != "custom_diorama") and (used_counts.get(sc_rig, 0) > 0)
        if sc_rig != "custom_diorama":
            used_counts[sc_rig] = used_counts.get(sc_rig, 0) + 1
            last_used_idx[sc_rig] = idx

        sc_env_rotation = (
            custom_env_rotation or resolve_topic_env_rotation(effective_title, topic_slug, sub_niche, sc_rig)
            if sc_rig == "custom_diorama"
            else None
        )
        sc_env: EnvironmentId = _select_distinct_environment(
            explicit_env=explicit_env,
            rig=sc_rig,
            primary_env=primary_env,
            prev_env=prev_env,
            middle_env_counts=middle_env_counts,
            scene_index=idx,
            total_scenes=total,
            is_opener=is_opener,
            is_closer=is_closer,
            env_rotation=sc_env_rotation,
        )  # type: ignore[assignment]
        if not is_opener and not is_closer:
            middle_env_counts[sc_env] = middle_env_counts.get(sc_env, 0) + 1

        sc_framing = _select_framing(
            scene_index=idx,
            is_opener=is_opener,
            is_closer=is_closer,
            rig=sc_rig,
            prev_rig=prev_rig,
            prev_framing=prev_framing,
            explicit_framing=explicit_framing,
        )
        sc_mood: LightingMood = _select_distinct_mood(
            explicit_mood=explicit_mood,
            env_id=sc_env,
            primary_mood=primary_mood,
            prev_mood=prev_mood,
            mood_counts=mood_counts,
            scene_index=idx,
            total_scenes=total,
            is_opener=is_opener,
            is_closer=is_closer,
        )  # type: ignore[assignment]
        if not is_closer:
            mood_counts[sc_mood] = mood_counts.get(sc_mood, 0) + 1

        sc_cutaway: CutawayStyle = _select_varied_cutaway(
            explicit_cutaway=explicit_cutaway,
            primary_cutaway=primary_cutaway,
            prev_cutaway=prev_cutaway,
            cutaway_counts=cutaway_counts,
            scene_index=idx,
            base_cutaway_idx=base_cutaway_idx,
        )  # type: ignore[assignment]
        cutaway_counts[sc_cutaway] = cutaway_counts.get(sc_cutaway, 0) + 1

        raw_variant = _clip_ui_text(_strip_dashes(sc.propVariant or d.get("prop_variant") or ""), 24).lower()
        if raw_variant:
            sc_variant = raw_variant
        elif is_opener:
            sc_variant = "opening_bill"
        elif is_closer:
            sc_variant = "loop_aftermath"
        else:
            base_var = _ZACKD_BEAT_PROP_VARIANTS[idx % len(_ZACKD_BEAT_PROP_VARIANTS)]
            sc_variant = f"{base_var}_{used_counts[sc_rig]}" if reused_rig else base_var

        derived = synthesize_scene_prop_fields(sc.scene_type, d)
        sc_prop_title = (
            _clip_ui_text(_strip_dashes(sc.propTitle or d.get("prop_title") or ""), 24)
            or derived.get("prop_title")
            or None
        )
        sc_prop_metric = (
            _clip_ui_text(_strip_dashes(sc.propMetric or d.get("prop_metric") or ""), 16)
            or derived.get("prop_metric")
            or None
        )
        sc_prop_sublabel = (
            _clip_ui_text(_strip_dashes(sc.propSublabel or d.get("prop_sublabel") or ""), 28)
            or derived.get("prop_sublabel")
            or None
        )

        sc_prop_items: list[PropItemProps] | None = None
        if sc.propItems:
            sc_prop_items = [
                PropItemProps(label=it.label, value=it.value, highlight=it.highlight)
                for it in sc.propItems[:4]
                if it.label.strip() and it.value.strip()
            ]
        elif isinstance(d.get("prop_items"), list):
            validated: list[PropItemProps] = []
            for raw_it in d["prop_items"][:4]:
                if isinstance(raw_it, dict) and raw_it.get("label") and raw_it.get("value"):
                    validated.append(
                        PropItemProps(
                            label=str(raw_it["label"]),
                            value=str(raw_it["value"]),
                            highlight=bool(raw_it.get("highlight")),
                        )
                    )
            if validated:
                sc_prop_items = validated
        if not sc_prop_items and derived.get("prop_items"):
            sc_prop_items = [
                PropItemProps(label=it["label"], value=it["value"], highlight=bool(it.get("highlight")))
                for it in derived["prop_items"][:4]
            ]

        sc_custom_3d: Custom3DSceneProps | None = None
        if sc_rig == "custom_diorama" or explicit_custom_3d is not None:
            merged_data = dict(d)
            if sc_prop_title:
                merged_data.setdefault("prop_title", sc_prop_title)
            if sc_prop_metric:
                merged_data.setdefault("prop_metric", sc_prop_metric)
            if sc_prop_sublabel:
                merged_data.setdefault("prop_sublabel", sc_prop_sublabel)
            if sc_prop_items:
                merged_data.setdefault("prop_items", [it.model_dump() for it in sc_prop_items])
            built_3d = synthesize_custom_3d_scene(
                title=effective_title,
                topic_slug=topic_slug,
                sub_niche=sub_niche,
                scene_type=sc.scene_type,
                narration=str(d.get("narration") or ""),
                data=merged_data,
                scene_index=idx,
                total_scenes=total,
                existing=explicit_custom_3d,
                used_hero_parts=used_hero_parts,
                prev_layout=prev_layout,
                prev_surface=prev_surface,
                prev_backdrop=prev_backdrop,
            )
            sc_custom_3d = Custom3DSceneProps.model_validate(built_3d)
            used_hero_parts.add(built_3d["parts"][0]["part"])
            prev_layout = built_3d["layout"]
            prev_surface = built_3d["surfaceFinish"]
            prev_backdrop = built_3d["backdropStyle"]

        explicit_show_char: bool | None = (
            sc.showCharacter
            if isinstance(sc.showCharacter, bool)
            else (d["show_character"] if isinstance(d.get("show_character"), bool) else None)
        )
        blocking_data = dict(d)
        if sc_prop_title and not blocking_data.get("prop_title"):
            blocking_data["prop_title"] = sc_prop_title
        if sc_prop_metric and not blocking_data.get("prop_metric"):
            blocking_data["prop_metric"] = sc_prop_metric
        if sc_prop_sublabel and not blocking_data.get("prop_sublabel"):
            blocking_data["prop_sublabel"] = sc_prop_sublabel
        if sc_prop_items and not blocking_data.get("prop_items"):
            blocking_data["prop_items"] = [it.model_dump() for it in sc_prop_items]
        if sc.calloutMetric and not blocking_data.get("callout_metric"):
            blocking_data["callout_metric"] = sc.calloutMetric
        blocking = _assign_story_blocking(
            scene_index=idx,
            total_scenes=total,
            scene_type=sc.scene_type,
            narration=str(d.get("narration") or ""),
            data=blocking_data,
            title=effective_title,
            topic_slug=topic_slug,
            sub_niche=sub_niche,
            sfx=sc.sfx,
            prev_story_shot_mode=prev_story_shot_mode,
            prev_actor_pose=prev_actor_pose,
            explicit_story_shot_mode=explicit_story_mode,
            explicit_actor_pose=explicit_actor_pose,
            explicit_counterparty_role=explicit_counterparty,
            explicit_pov_action=explicit_pov_action,
            explicit_show_character=explicit_show_char,
            explicit_world_popups=explicit_popups,
        )
        sc_story_mode: StoryShotMode = blocking["story_shot_mode"]  # type: ignore[assignment]
        sc_actor_pose: ActorPose = blocking["actor_pose"]  # type: ignore[assignment]
        sc_counterparty: CounterpartyRole = blocking["counterparty_role"]  # type: ignore[assignment]
        sc_pov_action: PovActionKind = blocking["pov_action"]  # type: ignore[assignment]
        sc_show_char: bool = blocking["show_character"]
        sc_world_popups: list[WorldPopupSpec] | None = (
            [WorldPopupSpec.model_validate(wp) for wp in blocking["world_popups"][:3]]
            if blocking["world_popups"]
            else None
        )
        sc_char_mood: CharacterMood = explicit_char_mood or (
            "shock"
            if (is_closer or sc_actor_pose == "shock_recoil")
            else ("skeptical" if sc_actor_pose == "scratch_chin_think" else ("worried" if beat == "xray" else "neutral"))
        )
        sc_char_prop: CharacterProp = explicit_char_prop or _ZACKD_RIG_CHAR_PROPS.get(sc_rig, "receipt")  # type: ignore[assignment]
        sc_char_outfit = explicit_outfit or outfit_hex
        sc_transition: TransitionKind = _select_kinetic_transition(
            explicit_trans=explicit_trans,
            prev_trans=prev_trans,
            scene_index=idx,
            forbid_hard_match=forbid_hard_match,
            used_hard_match=used_hard_match,
        )  # type: ignore[assignment]
        if sc_transition == "hard_match":
            used_hard_match += 1

        resolved_beat = sc.cameraBeat or beat
        sc_shot_beats = sc.shotBeats if sc.shotBeats else _build_default_shot_beats(resolved_beat, sc_rig, sc_cutaway)

        raw_metric = _strip_dashes(str(d.get("callout_metric") or ""))
        updated_scenes.append(
            sc.model_copy(
                update={
                    "visualMode": sc_mode,
                    "visualRig": sc_rig,
                    "environmentId": sc_env,
                    "cutawayStyle": sc_cutaway,
                    "propTitle": sc_prop_title,
                    "propMetric": sc_prop_metric,
                    "propSublabel": sc_prop_sublabel,
                    "propVariant": sc_variant,
                    "propItems": sc_prop_items or None,
                    "custom3dScene": sc_custom_3d,
                    "lightingMood": sc_mood,
                    "cameraFraming": sc_framing,
                    "showCharacter": sc_show_char,
                    "characterMood": sc_char_mood,
                    "characterProp": sc_char_prop,
                    "characterOutfitHex": sc_char_outfit,
                    "transitionIn": sc_transition,
                    "storyShotMode": sc_story_mode,
                    "actorPose": sc_actor_pose,
                    "counterpartyRole": sc_counterparty,
                    "povAction": sc_pov_action,
                    "worldPopups": sc_world_popups,
                    "cameraBeat": resolved_beat,
                    "shotBeats": sc_shot_beats,
                    "calloutMetric": sc.calloutMetric or (raw_metric[:28] if raw_metric else (sc_prop_metric or "")),
                }
            )
        )
        prev_rig = sc_rig
        prev_env = sc_env
        prev_framing = sc_framing
        prev_mood = sc_mood
        prev_cutaway = sc_cutaway
        prev_trans = sc_transition
        prev_story_shot_mode = sc_story_mode
        prev_actor_pose = sc_actor_pose

    return props.model_copy(
        update={
            "visualStyle": "zackd_editorial",
            "visualMode": primary_mode,
            "visualRig": primary_rig,
            "environmentId": primary_env,
            "cutawayStyle": primary_cutaway,
            "lightingMood": primary_mood,
            "characterOutfitHex": outfit_hex,
            "xrayFocus": xray_focus,
            "scenes": updated_scenes,
        }
    )


def _log_scene_choreography(props: RemotionProps) -> None:
    """Emit concise per-scene telemetry proving every scene's rig, mood, framing, and real prop text."""
    print(
        f"[main] Stage plan: rig={props.visualRig}, env={props.environmentId}, "
        f"mood={props.lightingMood}, cutaway={props.cutawayStyle}, "
        f"outfit={props.characterOutfitHex}, scenes={len(props.scenes)}"
    )
    for idx, sc in enumerate(props.scenes):
        custom_info = (
            f", layout={sc.custom3dScene.layout}, hero={sc.custom3dScene.parts[0].part}"
            if sc.custom3dScene is not None
            else ""
        )
        print(
            f"[main] Scene {idx}: rig={sc.visualRig}{custom_info}, env={sc.environmentId}, "
            f"mood={sc.lightingMood}, framing={sc.cameraFraming}, "
            f"shot={sc.storyShotMode}, pose={sc.actorPose}, cp={sc.counterpartyRole}, "
            f"pov={sc.povAction}, popups={len(sc.worldPopups or [])}, "
            f"cutaway={sc.cutawayStyle}, variant={sc.propVariant or 'default'}, "
            f"title={sc.propTitle or ''!r}"
        )


def _demo_blueprint() -> ShortBlueprint:
    """Deterministic offline blueprint for --demo-render showcasing Zack D character story + custom_diorama."""
    return ShortBlueprint(
        hook_style="costly_mistake",
        sub_niche="fintech_and_cards",
        accent_color="#22C55E",
        title="The $100 Cash Trap Hidden at US Checkout",
        description=(
            "You hand over a hundred dollar bill thinking you dodged credit card fees, yet the "
            "register hides a three percent markup funding someone else's rewards."
        ),
        tags=["credit card", "cash back", "american markup", "retail pricing", "economics", "shorts"],
        pinned_comment="Fair pricing model or hidden tax on cash buyers?",
        visual_mode="macro_object",
        visual_rig="custom_diorama",
        environment_id="retail_checkout",
        cutaway_style="cross_section",
        lighting_mood="warm_retail",
        character_outfit_hex="#2B6CB0",
        xray_focus="3% hidden swipe toll",
        synthetic_media_disclosure=False,
        scenes=[
            {
                "scene_type": "hook_split",
                "hook_variant": "split_stack",
                "kicker": "THE $100 TRAP",
                "headline": "THE $100 CASH TRAP",
                "left_label": "Cash Paid",
                "left_value": "$100",
                "right_label": "Hidden Toll",
                "right_value": "+$3 FEE",
                "callout_metric": "+3% TOLL",
                "visual_rig": "custom_diorama",
                "custom_3d_scene": {
                    "layout": "hero_center",
                    "surfaceFinish": "obsidian_glass",
                    "backdropStyle": "vault_ribs",
                    "accentHex": "#22C55E",
                    "secondaryHex": "#38BDF8",
                    "propGroupTag": "cash_swipe_toll",
                    "parts": [
                        {"part": "smartphone_slate", "role": "hero", "finish": "smoked_glass", "motion": "float_inspect", "label": "TAP TERMINAL", "value": "+3% TOLL"},
                        {"part": "led_price_billboard", "role": "board", "finish": "anodized_dark", "motion": "needle_surge", "label": "CASH BILL", "value": "$100"},
                        {"part": "coin_mint_stack", "role": "accent", "finish": "gold_alloy", "motion": "stamp_impact", "label": "MARKUP", "value": "+$3 FEE"},
                    ],
                },
                "environment_id": "retail_checkout",
                "cutaway_style": "cross_section",
                "lighting_mood": "warm_retail",
                "camera_framing": "establishing_wide",
                "story_shot_mode": "full_world_action",
                "actor_pose": "hand_over_prop",
                "counterparty_role": "clerk",
                "pov_action": "none",
                "world_popups": [
                    {"text": "$100 BILL", "subtext": "PAID CASH", "tone": "neutral", "kind": "pill"},
                    {"text": "+$3 FEE", "subtext": "STILL INSIDE", "tone": "alert", "kind": "arrow_up"},
                    {"text": "0% BACK", "subtext": "NO REWARDS", "tone": "alert", "kind": "cross"},
                ],
                "show_character": True,
                "character_mood": "neutral",
                "character_prop": "card",
                "transition_in": "dolly_through",
                "prop_title": "CASH VS CARD",
                "prop_metric": "+3% TOLL",
                "prop_sublabel": "CHECKOUT MARKUP",
                "prop_variant": "opening_bill",
                "prop_items": [
                    {"label": "Cash Buyer", "value": "$100", "highlight": False},
                    {"label": "Hidden Toll", "value": "+$3 FEE", "highlight": True},
                ],
                "broll_query": "hand paying dollar cash",
                "narration": "You hand the cashier a hundred dollar bill, skipping fees.",
                "sfx": "hook_hit",
            },
            {
                "scene_type": "receipt_breakdown",
                "receipt_title": "YOUR $100 CHECKOUT BILL",
                "items": [
                    {"label": "Goods & Store Margin", "amount": "$97.00", "highlight": False, "tag": ""},
                    {"label": "Baked In Swipe Fee", "amount": "$3.00", "highlight": True, "tag": "HIDDEN MARKUP"},
                ],
                "total_label": "Shelf Total",
                "total_value": "$100.00",
                "stamp_text": "3% BUILT IN",
                "callout_metric": "$3.00 FEE",
                "visual_rig": "custom_diorama",
                "custom_3d_scene": {
                    "layout": "cutaway_chamber",
                    "surfaceFinish": "brushed_steel",
                    "backdropStyle": "grid_blueprint",
                    "accentHex": "#22C55E",
                    "secondaryHex": "#F43F5E",
                    "propGroupTag": "cash_swipe_toll",
                    "parts": [
                        {"part": "siphon_pipe_manifold", "role": "hero", "finish": "copper_brass", "motion": "flow_stream", "label": "SWIPE FEE", "value": "$3.00"},
                        {"part": "dossier_stamp_rig", "role": "conduit", "finish": "matte_ceramic", "motion": "stamp_impact", "label": "SHELF TOTAL", "value": "$100.00"},
                        {"part": "cash_bale_palette", "role": "board", "finish": "cash_green", "motion": "piston_compress", "label": "GOODS", "value": "$97.00"},
                    ],
                },
                "environment_id": "subscription_office",
                "cutaway_style": "exploded",
                "lighting_mood": "daylight_terminal",
                "camera_framing": "over_shoulder",
                "story_shot_mode": "over_shoulder_counter",
                "actor_pose": "scratch_chin_think",
                "counterparty_role": "clerk",
                "pov_action": "none",
                "world_popups": [
                    {"text": "$100.00", "subtext": "EXACT SAME TOTAL", "tone": "neutral", "kind": "pill"},
                    {"text": "$3.00 FEE", "subtext": "BAKED INTO TAG", "tone": "alert", "kind": "arrow_up"},
                    {"text": "0% OFF", "subtext": "NO CASH DISCOUNT", "tone": "alert", "kind": "cross"},
                ],
                "show_character": True,
                "character_mood": "skeptical",
                "character_prop": "receipt",
                "transition_in": "whip_left",
                "prop_title": "YOUR $100 BILL",
                "prop_metric": "$3.00 FEE",
                "prop_sublabel": "3% BUILT IN",
                "prop_variant": "xray_cutaway",
                "broll_query": "paper receipt close up",
                "narration": "Until the register prints one hundred dollars flat, zero cash discount anywhere,",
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
                "visual_rig": "custom_diorama",
                "custom_3d_scene": {
                    "layout": "scale_fulcrum",
                    "surfaceFinish": "walnut_wood",
                    "backdropStyle": "vertical_louvers",
                    "accentHex": "#22C55E",
                    "secondaryHex": "#F59E0B",
                    "propGroupTag": "cash_swipe_toll",
                    "parts": [
                        {"part": "balance_beam_scale", "role": "hero", "finish": "gold_alloy", "motion": "spin_mechanism", "label": "ISSUING BANK", "value": "$2.10"},
                        {"part": "coin_mint_stack", "role": "left", "finish": "cash_green", "motion": "stamp_impact", "label": "NETWORK", "value": "$0.90"},
                        {"part": "cash_bale_palette", "role": "right", "finish": "copper_brass", "motion": "piston_compress", "label": "TOTAL FEE", "value": "$3.00"},
                    ],
                },
                "environment_id": "warehouse_scale_bay",
                "cutaway_style": "xray_shell",
                "lighting_mood": "amber_industrial",
                "camera_framing": "macro_tight",
                "story_shot_mode": "xray_mechanism_cutaway",
                "actor_pose": "point_at_board",
                "counterparty_role": "none",
                "pov_action": "none",
                "world_popups": [
                    {"text": "$3.00 FEE", "subtext": "HIDDEN CUT", "tone": "alert", "kind": "pill"},
                    {"text": "$2.10 BANK", "subtext": "70% SHARE", "tone": "cash", "kind": "arrow_up"},
                    {"text": "$0.90 NET", "subtext": "30% SHARE", "tone": "info", "kind": "pill"},
                ],
                "show_character": False,
                "transition_in": "crane_tilt",
                "prop_title": "WHO KEEPS $3",
                "prop_metric": "$3.00 FEE",
                "prop_sublabel": "BANK VS NETWORK",
                "prop_variant": "fee_split",
                "broll_query": "hand tapping credit card",
                "narration": "because inside the payment network, three dollars was locked in before you walked in.",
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
                "visual_rig": "custom_diorama",
                "custom_3d_scene": {
                    "layout": "stack_vs_board",
                    "surfaceFinish": "slate_marble",
                    "backdropStyle": "clean_studio",
                    "accentHex": "#22C55E",
                    "secondaryHex": "#38BDF8",
                    "propGroupTag": "cash_swipe_toll",
                    "parts": [
                        {"part": "bar_pillar_cluster", "role": "left", "finish": "cash_green", "motion": "fluid_fill", "label": "REWARDS POOL", "value": "70%", "fillRatio": 0.7},
                        {"part": "led_price_billboard", "role": "board", "finish": "anodized_dark", "motion": "needle_surge", "label": "CASH BACK", "value": "2% BACK"},
                        {"part": "gauge_dial_console", "role": "right", "finish": "brushed_steel", "motion": "needle_surge", "label": "CARD NETWORK", "value": "30%"},
                    ],
                },
                "environment_id": "bank_vault_desk",
                "cutaway_style": "cross_section",
                "lighting_mood": "noir_vault",
                "camera_framing": "low_hero",
                "story_shot_mode": "pov_hands_closeup",
                "actor_pose": "write_notebook",
                "counterparty_role": "none",
                "pov_action": "write_ledger",
                "world_popups": [
                    {"text": "70% POOL", "subtext": "$2.10 TO BANK", "tone": "cash", "kind": "check"},
                    {"text": "30% NET", "subtext": "$0.90 CLEARING", "tone": "info", "kind": "pill"},
                    {"text": "2% BACK", "subtext": "CARD PERK FUND", "tone": "cash", "kind": "arrow_up"},
                ],
                "show_character": False,
                "transition_in": "whip_right",
                "prop_title": "REWARDS POOL",
                "prop_metric": "70% SHARE",
                "prop_sublabel": "FUNDS 2% BACK",
                "prop_variant": "proof_ledger",
                "broll_query": "credit card chip close up",
                "narration": "You check the split: seventy percent hits the bank and thirty percent clears networks.",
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
                "visual_rig": "custom_diorama",
                "custom_3d_scene": {
                    "layout": "duo_comparison",
                    "surfaceFinish": "clinical_corian",
                    "backdropStyle": "tile_wall",
                    "accentHex": "#F43F5E",
                    "secondaryHex": "#22C55E",
                    "propGroupTag": "cash_swipe_toll",
                    "parts": [
                        {"part": "hydraulic_press_head", "role": "left", "finish": "brushed_steel", "motion": "piston_compress", "label": "EVERY BUYER", "value": "100% PAY"},
                        {"part": "dossier_stamp_rig", "role": "right", "finish": "alert_coral", "motion": "stamp_impact", "label": "NO DISCOUNT", "value": "0% OFF"},
                        {"part": "coin_mint_stack", "role": "board", "finish": "gold_alloy", "motion": "float_inspect", "label": "SHELF TAX", "value": "+3%"},
                    ],
                },
                "environment_id": "treasury_audit_room",
                "cutaway_style": "exploded",
                "lighting_mood": "clinical_white",
                "camera_framing": "top_cutaway",
                "story_shot_mode": "overhead_map_sweep",
                "actor_pose": "point_at_board",
                "counterparty_role": "none",
                "pov_action": "none",
                "world_popups": [
                    {"text": "100% PAY", "subtext": "EVERY SHELF TAG", "tone": "alert", "kind": "arrow_up"},
                    {"text": "0% OFF", "subtext": "CASH GETS NONE", "tone": "alert", "kind": "cross"},
                    {"text": "+3% BUILT", "subtext": "PRICE FLOOR", "tone": "neutral", "kind": "pill"},
                ],
                "show_character": False,
                "transition_in": "iris_reveal",
                "prop_title": "EVERY SHOPPER",
                "prop_metric": "100% PAY",
                "prop_sublabel": "NO CASH DISCOUNT",
                "prop_variant": "audit_detail",
                "broll_query": "us dollar bills table",
                "narration": "Stores bake that fee into one hundred percent of shelf tags across every aisle,",
                "sfx": "stamp",
            },
            {
                "scene_type": "flow_diagram",
                "diagram_title": "THE SWIPE ROUTING LOOP",
                "steps": [
                    {"title": "1. Card Tap", "detail": "Networks route every swipe"},
                    {"title": "2. Higher Shelf Tag", "detail": "Retailers bake fees into prices"},
                    {"title": "3. Cash Subsidy", "detail": "Non-card buyers get zero rebate"},
                ],
                "callout_metric": "NO REBATE",
                "visual_rig": "custom_diorama",
                "custom_3d_scene": {
                    "layout": "flow_pipeline",
                    "surfaceFinish": "matte_concrete",
                    "backdropStyle": "server_perforated",
                    "accentHex": "#38BDF8",
                    "secondaryHex": "#22C55E",
                    "propGroupTag": "cash_swipe_toll",
                    "parts": [
                        {"part": "gear_mechanism_box", "role": "left", "finish": "copper_brass", "motion": "spin_mechanism", "label": "CARD TAP", "value": "STEP 1"},
                        {"part": "siphon_pipe_manifold", "role": "conduit", "finish": "ice_cyan", "motion": "flow_stream", "label": "HIGHER TAG", "value": "STEP 2"},
                        {"part": "smartphone_slate", "role": "right", "finish": "smoked_glass", "motion": "float_inspect", "label": "CASH SUBSIDY", "value": "0 REBATE"},
                    ],
                },
                "environment_id": "trading_floor_wall",
                "cutaway_style": "xray_shell",
                "lighting_mood": "market_neon",
                "camera_framing": "side_profile",
                "story_shot_mode": "over_shoulder_counter",
                "actor_pose": "shock_recoil",
                "counterparty_role": "friend",
                "pov_action": "none",
                "world_popups": [
                    {"text": "+2% BACK", "subtext": "CARD BUYER WINS", "tone": "cash", "kind": "check"},
                    {"text": "0% BACK", "subtext": "YOU PAID CASH", "tone": "alert", "kind": "cross"},
                    {"text": "SUBSIDY", "subtext": "BAKED IN TAG", "tone": "info", "kind": "pill"},
                ],
                "show_character": True,
                "character_mood": "shock",
                "character_prop": "wallet",
                "transition_in": "light_leak_warm",
                "prop_title": "SWIPE ROUTING",
                "prop_metric": "ZERO REBATE",
                "prop_sublabel": "CASH FUNDS POINTS",
                "prop_variant": "routing_cutaway",
                "broll_query": "wallet counting cash",
                "narration": "then the buyer behind you taps a rewards card and pockets two percent back,",
                "sfx": "card_tap",
            },
            {
                "scene_type": "loop_closer",
                "takeaway_label": "CHECK THE RECEIPT",
                "payoff_headline": "Your Cash Bought Someone Else's Flight",
                "loop_prompt": "FOLLOW THE MATH ->",
                "callout_metric": "CHECK TAG",
                "visual_mode": "clay_cartoon",
                "visual_rig": "custom_diorama",
                "custom_3d_scene": {
                    "layout": "hero_center",
                    "surfaceFinish": "obsidian_glass",
                    "backdropStyle": "vault_ribs",
                    "accentHex": "#22C55E",
                    "secondaryHex": "#F59E0B",
                    "propGroupTag": "cash_swipe_toll",
                    "parts": [
                        {"part": "cash_bale_palette", "role": "hero", "finish": "cash_green", "motion": "piston_compress", "label": "CASH FUNDS", "value": "2% BACK"},
                        {"part": "coin_mint_stack", "role": "conduit", "finish": "gold_alloy", "motion": "stamp_impact", "label": "YOUR TAG", "value": "+3%"},
                        {"part": "led_price_billboard", "role": "board", "finish": "anodized_dark", "motion": "float_inspect", "label": "CHECK RECEIPT", "value": "PAID"},
                    ],
                },
                "environment_id": "retail_checkout",
                "cutaway_style": "cross_section",
                "lighting_mood": "warm_retail",
                "camera_framing": "aftermath_pullback",
                "story_shot_mode": "climax_reveal_push",
                "actor_pose": "point_at_board",
                "counterparty_role": "clerk",
                "pov_action": "none",
                "world_popups": [
                    {"text": "$100 CASH", "subtext": "NO REWARDS", "tone": "alert", "kind": "cross"},
                    {"text": "2% FLIGHT", "subtext": "THEIR POINTS", "tone": "cash", "kind": "check"},
                    {"text": "CHECK TAG", "subtext": "ASK DISCOUNT", "tone": "info", "kind": "pill"},
                ],
                "show_character": True,
                "character_mood": "shock",
                "character_prop": "receipt",
                "transition_in": "dolly_through",
                "prop_title": "CHECK RECEIPT",
                "prop_metric": "2% BACK",
                "prop_sublabel": "CASH COVERS POINTS",
                "prop_variant": "loop_aftermath",
                "broll_query": "credit card payment terminal dark",
                "narration": "so your cash just bought their free flight, which explains why",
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
        _log_scene_choreography(props)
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
    _log_scene_choreography(props)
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
    if not (args.dry_run or settings.dry_run) and bool(getattr(settings, "youtube_upload_enabled", False)):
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
    else:
        print(
            f"[main] Skipping YouTube upload (dry_run={bool(args.dry_run or settings.dry_run)}, "
            f"youtube_upload_enabled={bool(getattr(settings, 'youtube_upload_enabled', False))}); "
            "Telegram delivery still active."
        )

    extra_chats = getattr(settings, "telegram_extra_chat_ids", ())
    tg_mp4_path = ensure_telegram_size_mp4(out_mp4, max_mb=46.0)
    try:
        delivered = send_short_preview(
            bot_token=settings.telegram_bot_token,
            chat_id=settings.telegram_chat_id,
            extra_chat_ids=extra_chats,
            mp4_path=tg_mp4_path,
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
        if settings.telegram_bot_token and (settings.telegram_chat_id or extra_chats) and delivered == 0:
            raise RuntimeError("Telegram preview delivery returned 0 delivered recipients")
    except Exception:
        db.upsert_video_run(
            run_id=run_id,
            topic_id=topic_id,
            blueprint=blueprint,
            scene_props=props.model_dump(),
            voice_id=selected_voice,
            duration_seconds=duration_seconds,
            publish_status=publish_status if youtube_video_id is not None else "telegram_failed",
            youtube_video_id=youtube_video_id,
            youtube_privacy=settings.youtube_privacy_status,
            comment_posted=comment_posted,
            audio_license_ref=audio_license_ref,
        )
        raise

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
