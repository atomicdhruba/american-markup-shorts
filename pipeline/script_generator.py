"""Gemini Flash grounded script generation + Critic QA gate with model fallback."""

from __future__ import annotations

import contextvars
import hashlib
import inspect
import json
import re
import time
from typing import Any, Callable, Optional, TypeVar

import httpx
from google import genai
from google.genai import types
from google.genai.errors import APIError
from pydantic import BaseModel, Field, ValidationError, model_validator

from .discovery import enrich_topic_context, format_topic_brief, is_similar_to_recent, score_us_money_appeal
from .models import (
    CriticVerdict,
    Custom3DSceneProps,
    LongFormBlueprint,
    ShortBlueprint,
    TopicCandidate,
    WorldPopupSpec,
    _DIORAMA_LAYOUTS,
    _HEX_COLOR_RE,
    _STUDIO_BACKDROP_STYLES,
    _STUDIO_PART_FINISHES,
    _STUDIO_PART_KINDS,
    _STUDIO_PART_MOTIONS,
    _STUDIO_PART_ROLES,
    _STUDIO_SURFACE_FINISHES,
    _VALID_ACTOR_POSES,
    _VALID_COUNTERPARTY_ROLES,
    _VALID_DIORAMA_LAYOUTS,
    _VALID_POV_ACTION_KINDS,
    _VALID_STORY_SHOT_MODES,
    _VALID_STUDIO_BACKDROPS,
    _VALID_STUDIO_PART_FINISHES,
    _VALID_STUDIO_PART_KINDS,
    _VALID_STUDIO_PART_MOTIONS,
    _VALID_STUDIO_PART_ROLES,
    _VALID_STUDIO_SURFACES,
    _VALID_WORLD_POPUP_KINDS,
    _VALID_WORLD_POPUP_TONES,
    _ZACKD_ALL_ENVIRONMENTS,
    _ZACKD_ALL_RIGS,
    _ZACKD_ANALYTICAL_FALLBACK_RIGS,
    _ZACKD_ENV_ROTATION_ORDER,
    _ZACKD_EVERGREEN_SPECS,
    _ZACKD_VALID_CAMERA_FRAMINGS,
    _ZACKD_VALID_CHARACTER_MOODS,
    _ZACKD_VALID_CHARACTER_PROPS,
    _ZACKD_VALID_CUTAWAYS,
    _ZACKD_VALID_LIGHTING_MOODS,
    _ZACKD_VALID_MODES,
    _ZACKD_VALID_TRANSITION_KINDS,
    _clean_youtube_title,
    _has_keyword,
    resolve_default_environment,
    resolve_topic_env_rotation,
    resolve_topic_rig_pool,
    resolve_zackd_visual_spec,
)
from .packaging_linter import lint_packaging_pair, score_candidate_bundle, score_spoken_hook

CHANNEL_SUBSCRIBE_URL = "https://www.youtube.com/@americanmarkup?sub_confirmation=1"
NEWSROOM_SITE_URL = "https://american-markup-site.pages.dev"
PINNED_SUBSCRIBE_SUFFIX = "👇 Vote above & subscribe for tomorrow's 3 PM ET breakdown."

SUBNICHE_CLUSTER_TAGS: dict[str, tuple[str, ...]] = {
    "us_business_money": ("us economy explained", "corporate pricing secrets", "how companies make money"),
    "consumer_economics": ("hidden fees explained", "why prices are so high", "consumer economics"),
    "fintech_and_cards": ("credit card fees", "fintech explained", "personal finance US"),
    "ai_business_models": ("ai business model", "tech economics", "ai industry breakdown"),
    "big_tech_money": ("big tech profits", "tech pricing tricks", "how big tech makes money"),
    "ai_architecture": ("ai systems explained", "tech deep dive", "ai engineering"),
    "internet_infrastructure": ("internet infrastructure", "cloud economics", "how tech works"),
    "chip_hardware": ("semiconductor economics", "chip supply chain", "hardware costs"),
}

META_NICHE_HASHTAGS: dict[str, tuple[str, ...]] = {
    "us_business_money": ("#USBusiness", "#MoneyMath", "#CorporateProfits", "#Economics"),
    "consumer_economics": ("#ConsumerEconomics", "#HiddenFees", "#MoneyMath", "#PersonalFinance"),
    "fintech_and_cards": ("#Fintech", "#CreditCardFees", "#PersonalFinance", "#MoneyMath"),
    "ai_business_models": ("#AIBusiness", "#TechEconomics", "#AI", "#BusinessStrategy"),
    "big_tech_money": ("#BigTech", "#TechBusiness", "#MoneyMath", "#Economics"),
    "ai_architecture": ("#TechExplained", "#AI", "#TechEconomics", "#Engineering"),
    "internet_infrastructure": ("#CloudEconomics", "#TechInfrastructure", "#BigTech", "#TechBusiness"),
    "chip_hardware": ("#Semiconductors", "#TechSupplyChain", "#Hardware", "#TechBusiness"),
}

TModel = TypeVar("TModel", bound=BaseModel)
_BACKUP_CLIENTS_CTX: contextvars.ContextVar[list[genai.Client]] = contextvars.ContextVar(
    "_backup_gemini_clients", default=[]
)
_NVIDIA_KEYS_CTX: contextvars.ContextVar[list[str]] = contextvars.ContextVar(
    "_nvidia_failover_keys", default=[]
)
_NVIDIA_MODEL_CTX: contextvars.ContextVar[str] = contextvars.ContextVar(
    "_nvidia_failover_model", default="qwen/qwen4-35b-a3b"
)
_CIRCUIT_BREAKER_FORCE_CTX: contextvars.ContextVar[bool] = contextvars.ContextVar(
    "_llm_circuit_breaker_force", default=False
)

_REAL_HTTPX_CLIENT = httpx.Client
LLM_MODEL_COOLDOWN_SECONDS = 600.0
_DEAD_GEMINI_MODELS: dict[str, float] = {}
_DEAD_GEMINI_KEY_MODELS: dict[tuple[str, str], float] = {}
_DEAD_NVIDIA_MODELS: dict[str, float] = {}
_DEAD_NVIDIA_KEYS: dict[str, float] = {}

FALLBACK_FLASH_MODELS: tuple[str, ...] = (
    "gemini-3.6-flash",
    "gemini-3.5-flash",
    "gemini-2.5-flash",
    "gemini-3.5-flash-lite",
)

NVIDIA_NIM_CHAT_URL = "https://integrate.api.nvidia.com/v1/chat/completions"
NVIDIA_FALLBACK_MODELS: tuple[str, ...] = (
    "qwen/qwen4-35b-a3b",
    "nvidia/nemotron-3.5-lightning-30b-a3b",
)


def reset_llm_circuit_breakers() -> None:
    """Clear process-wide Gemini/NIM cooldown caches (used between isolated test runs)."""
    _DEAD_GEMINI_MODELS.clear()
    _DEAD_GEMINI_KEY_MODELS.clear()
    _DEAD_NVIDIA_MODELS.clear()
    _DEAD_NVIDIA_KEYS.clear()


def _client_key_tag(cli: Any) -> str:
    api_client = getattr(cli, "_api_client", None)
    key = getattr(api_client, "api_key", None)
    if isinstance(key, str) and key:
        return hashlib.sha256(key.encode("utf-8")).hexdigest()[:12]
    return ""


def _should_track_gemini_circuit(clients: list[Any]) -> bool:
    return bool(_CIRCUIT_BREAKER_FORCE_CTX.get() or any(isinstance(c, genai.Client) for c in clients))

RETRIABLE_HTTP_CODES = {403, 404, 429, 500, 503, 504}

SCENE_FIELD_SPECS = """CRITICAL: Every scene MUST ALWAYS populate the nested object matching `scene_type` (e.g. if `scene_type="stat_counter"`, fill the `stat_counter` object — never leave it null!).
SCENE FIELD ENUM & STRICT LENGTH CONTRACT (every scene sets `scene_type`, `narration`, `sfx`="whoosh"|"pop"|"tick"|"stamp"|"cash"|"hook_hit"|"riser_snap"|"xray_scan"|"card_tap"|"printer_zip"|"coin_clink"|"vault_latch" — pick physical close-up foley matching the beat: `card_tap` card/NFC contact, `printer_zip` thermal receipt feed/tear, `coin_clink` coin/scale drop, `vault_latch` vault/subscription lock, `xray_scan` cutaway reveal, `hook_hit` Frame 0 impact — plus per-scene 3D stage & prop directives:
- `visual_rig`: PREFER `"custom_diorama"` paired with a bespoke `custom_3d_scene` tailored to THIS exact topic's physical objects across scenes (zero repeating primary hero parts inside a Short!), OR optionally pair 1-2 specialist rigs when directly native: "custom_diorama"|"card_terminal"|"receipt_printer"|"shrink_package"|"subscription_vault"|"money_flow_scale"|"ai_chip_server"|"stock_ticker_tower"|"airline_cabin_seat"|"medical_billing_desk"|"drive_thru_kiosk"|"shipping_container"|"filing_ledger_press"|"tax_match_vault"|"housing_deed_model"|"utility_grid_meter"|"vehicle_dealer_lift"
- `custom_3d_scene` (REQUIRED when `visual_rig`="custom_diorama"): `{layout, surface_finish, backdrop_style, accent_hex, secondary_hex, prop_group_tag<=32, parts:[2..4 items of {part, role, finish, motion, label<=20, value<=16, fill_ratio 0.05..1.0}]}` — pick topic-real objects from the 28-part catalog (Starbucks/coffee: `coffee_cup_cutaway`+`smartphone_slate`+`siphon_pipe_manifold`; Ozempic/pharma: `pharma_autoinjector_pen`+`pharma_vial_tray`+`prescription_bottle`; Nvidia/data center: `gpu_heatsink_module`+`water_cooling_tower`; gas/oil: `fuel_pump_unit`+`oil_barrel_drum`; streaming/TV: `curved_tv_monitor`; tickets/events: `ticket_kiosk_gate`; student debt: `graduation_cap_scroll`; solar/EV: `solar_panel_array`/`ev_battery_pack`; sneakers: `sneaker_display_box`; groceries/soda: `grocery_carton_pack`/`aluminum_soda_can`; flights: `airplane_tail_fin`; mechanisms/proof: `hydraulic_press_head`, `gear_mechanism_box`, `siphon_pipe_manifold`, `balance_beam_scale`, `led_price_billboard`, `bar_pillar_cluster`, `gauge_dial_console`, `coin_mint_stack`, `cash_bale_palette`, `dossier_stamp_rig`). NEVER repeat `parts[0].part` across scenes or repeat consecutive `layout`, `surface_finish`, or `backdrop_style`!
  * `layout`: "hero_center"|"duo_comparison"|"flow_pipeline"|"cutaway_chamber"|"stack_vs_board"|"scale_fulcrum"
  * `surface_finish`: "walnut_wood"|"brushed_steel"|"slate_marble"|"matte_concrete"|"obsidian_glass"|"clinical_corian"
  * `backdrop_style`: "vertical_louvers"|"grid_blueprint"|"vault_ribs"|"tile_wall"|"server_perforated"|"clean_studio"
  * `role`: "hero"|"left"|"right"|"conduit"|"board"|"accent"
  * `finish`: "brushed_steel"|"anodized_dark"|"matte_ceramic"|"smoked_glass"|"copper_brass"|"pharma_amber"|"clinical_white"|"cash_green"|"alert_coral"|"ice_cyan"|"gold_alloy"
  * `motion`: "float_inspect"|"spin_mechanism"|"piston_compress"|"fluid_fill"|"flow_stream"|"needle_surge"|"xray_explode"|"stamp_impact"
- `environment_id`: one of 12 studio sets (change set on every middle cut; NEVER repeat the same set across all scenes!): "retail_checkout"|"grocery_aisle"|"bank_vault_desk"|"datacenter_aisle"|"subscription_office"|"warehouse_scale_bay"|"trading_floor_wall"|"airport_gate_desk"|"clinic_pharmacy_counter"|"port_customs_dock"|"treasury_audit_room"|"suburban_street_plot"
- `cutaway_style`: "cross_section"|"exploded"|"xray_shell" (rotate cutaways across consecutive scenes; never stamp the same style on all scenes!)
- `lighting_mood`: "warm_retail"|"cold_tech"|"noir_vault"|"clinical_white"|"market_neon"|"daylight_terminal"|"amber_industrial" (change mood between consecutive scenes!)
- `camera_framing`: "establishing_wide"|"macro_tight"|"low_hero"|"top_cutaway"|"over_shoulder"|"side_profile"|"aftermath_pullback" (NEVER repeat the same `(visual_rig, camera_framing)` pair back-to-back!)
- `transition_in`: "dolly_through"|"whip_left"|"crane_tilt"|"whip_right"|"iris_reveal"|"light_leak_warm" (use kinetic transitions; NEVER spam "hard_match" across multiple scenes!)
- `show_character`: bool, `character_mood`: "neutral"|"worried"|"shock"|"smug"|"skeptical", `character_prop`: "none"|"wallet"|"receipt"|"card"|"phone_bill"|"boarding_pass"|"bag"|"dossier", `character_outfit_hex`: "#RRGGBB"
- `story_shot_mode`: "full_world_action"|"pov_hands_closeup"|"over_shoulder_counter"|"xray_mechanism_cutaway"|"overhead_map_sweep"|"climax_reveal_push" (NEVER repeat `pov_hands_closeup` back-to-back; set `show_character`=true on `full_world_action`, `over_shoulder_counter`, `climax_reveal_push` and `show_character`=false ONLY on `pov_hands_closeup`!)
- `actor_pose`: "stand_idle"|"walk_in"|"slam_prop"|"hand_over_prop"|"count_cash_hands"|"write_notebook"|"tap_keypad"|"scratch_chin_think"|"point_at_board"|"celebrate"|"shock_recoil"|"slump_exhausted"
- `counterparty_role`: "none"|"clerk"|"banker"|"executive"|"doctor"|"official"|"friend" (topic-authentic counterparty on `over_shoulder_counter` and `climax_reveal_push`)
- `pov_action`: "none"|"insert_card"|"write_ledger"|"count_cash"|"circle_calendar"|"hold_invoice"|"tap_phone" (populate non-"none" on `pov_hands_closeup` shots)
- `world_popups`: 2..3 crisp dash-free floating callouts of `{text<=18, subtext<=24, tone: "neutral"|"cash"|"alert"|"info", kind: "pill"|"check"|"cross"|"arrow_up"|"arrow_down"}` carrying THIS scene's real numbers (e.g. "$100", "+$3 FEE", "0% BACK")
- `prop_title`<=24, `prop_metric`<=16, `prop_sublabel`<=28, `prop_variant`<=24, `prop_items`: up to 4 `{label<=24, value<=16, highlight}` rows carrying THIS scene's exact real topic numbers (NEVER generic placeholder text or em/en-dashes!)
- `callout_metric`<=24 short badge like "$800/HR" or "72% MARGIN" with NO em-dashes or en-dashes, `broll_query`<=60, and ONLY its matching payload):
- `hook_split` (`hook_variant`="price_shock"|"receipt_zoom"|"split_stack"|"spotlight_stat", `kicker`<=28, `headline`<=42 crisp 2-5 punchy words NOT repeated in narration, `left_label`/`right_label`<=22, `left_value`/`right_value`<=16 MUST show concrete numeric/price contrast like "$100" vs "$138", NEVER abstract words; `sfx`="hook_hit"; `broll_query` MUST be a tangible physical object/retail scene like "cardboard delivery box" or "retail checkout scanner", NEVER "phone", "app", "screen", or "analytics")
- `receipt_breakdown` (`receipt_title`<=34, 2-4 `items` with `label`<=26, `amount`<=14, `highlight` bool, `tag`<=14; `total_label`<=20, `total_value`<=14, `stamp_text`<=20)
- `dollar_split` (`split_title`<=40, `total_bill`<=18, 2-4 `segments` with `label`<=20, `share_pct` 1-100 summing ~100, `display_amount`<=14, `highlight` bool; `footnote`<=48)
- `dot_grid` (`grid_title`<=42, `highlighted_count` INTEGER 1-100, `extra_count` INTEGER 0-20, `stat_headline`<=16, `stat_label`<=34, `subtext`<=72)
- `stat_counter` (`eyebrow`<=30, `number_prefix`<=4, `target_number`, `number_suffix`<=8, `decimals` 0-2, `caption`<=70)
- `bar_chart` (`chart_title`<=44, 2-4 `bars` with `label`<=18, `value`>0, `display_value`<=14, `highlight` bool; `footnote`<=48)
- `flow_diagram` (`diagram_title`<=44, exactly 3 `steps` with `title`<=22, `detail`<=42)
- `callout_card` (`badge`<=26, `headline`<=54, `highlight_phrase`<=42, `subtext`<=80)
- `comparison_table` (`table_title`<=44, `left_header`/`right_header`<=18, 2-4 `rows` with `feature`<=22, `left_value`/`right_value`<=14, `winner`: "left"|"right"|"tie")
- `timeline_stack` (`timeline_title`<=44, 3-5 `events` with `year`<=12 like "1993" or "Stage 1", `event`<=36, `detail`<=48)
- `quote_highlight` (`quote`<=120, `attribution`<=36, `context`<=80)
- `line_chart` (`chart_title`<=44, 3-6 chronological `points` with `label`<=12 like "2020", `value` float, `display_value`<=14 like "$3.20", `highlight` bool; `trend_badge`<=18 like "+41% JUMP"; `footnote`<=48 — ideal for multi-year inflation/rent/price trends)
- `document_zoom` (`source_header`<=36 like "SEC 10-K FILING" or "FTC RULING", `doc_date`<=16, `excerpt_before`<=60, `highlight_text`<=90 key clause, `excerpt_after`<=60, `stamp_text`<=20 like "VERIFIED", `footnote`<=48 — ideal for official filings, fee disclosures, or ruling clauses)
- `loop_closer` (`takeaway_label`<=28, `payoff_headline`<=56, `loop_prompt`<=46 concise CTA like "FOLLOW THE MATH ->")"""


class TopicSelection(BaseModel):
    """Structured selection picking the best topic for US Business & Tech Shorts."""

    selected_index: int
    reason: str


class HookCandidatePayload(BaseModel):
    """Single competing opening hook + packaging bundle for the 3-Hook Shootout."""

    hook_style: str
    hook_variant: str = "spotlight_stat"
    title: str
    thumbnail_stat: Optional[str] = None
    thumbnail_hook: Optional[str] = None
    kicker: str
    headline: str
    left_label: str
    left_value: str
    right_label: str
    right_value: str
    broll_query: str = "cash register receipt checkout"
    narration: str


class HookShootoutPayload(BaseModel):
    """Set of 3 competing hook angles for one selected topic."""

    candidates: list[HookCandidatePayload]


class HookJudgeVerdict(BaseModel):
    """Cross-model Judge verdict picking the highest-stopping US consumer hook."""

    winner_index: int
    retention_prediction: int
    reason: str


class DynamicTopicPayload(BaseModel):
    """Generated fresh US consumer-economics / corporate-markup topic candidate."""

    slug: str
    title: str
    source_name: str
    source_url: str
    summary: str
    keywords: list[str]


class DynamicTopicBatchPayload(BaseModel):
    """Batch of fresh non-overlapping US consumer finance/business case studies."""

    topics: list[DynamicTopicPayload]


# --- Lightweight unconstrained DTOs for Gemini constrained-decoding compatibility ---


class HookSplitPayload(BaseModel):
    hook_variant: str = "spotlight_stat"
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


class LineChartPointPayload(BaseModel):
    label: str
    value: float
    display_value: str
    highlight: bool


class LineChartPayload(BaseModel):
    chart_title: str
    points: list[LineChartPointPayload]
    trend_badge: str
    footnote: str


class DocumentZoomPayload(BaseModel):
    source_header: str
    doc_date: str
    excerpt_before: str
    highlight_text: str
    excerpt_after: str
    stamp_text: str
    footnote: str


class PropItemDTO(BaseModel):
    label: str
    value: str
    highlight: bool = False


class WorldPopupDTO(BaseModel):
    text: str
    subtext: Optional[str] = None
    tone: Optional[str] = None
    kind: Optional[str] = None


class Custom3DPartDTO(BaseModel):
    part: str
    role: Optional[str] = None
    finish: Optional[str] = None
    motion: Optional[str] = None
    label: Optional[str] = None
    value: Optional[str] = None
    fill_ratio: Optional[float] = None

    @model_validator(mode="before")
    @classmethod
    def normalize_part_aliases(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        out = dict(data)
        if out.get("fill_ratio") is None and out.get("fillRatio") is not None:
            out["fill_ratio"] = out.get("fillRatio")
        return out


class Custom3DSceneDTO(BaseModel):
    layout: str
    surface_finish: str
    backdrop_style: str
    accent_hex: Optional[str] = None
    secondary_hex: Optional[str] = None
    prop_group_tag: Optional[str] = None
    parts: list[Custom3DPartDTO]

    @model_validator(mode="before")
    @classmethod
    def normalize_scene_aliases(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        out = dict(data)
        alias_map = (
            ("surface_finish", "surfaceFinish"),
            ("backdrop_style", "backdropStyle"),
            ("accent_hex", "accentHex"),
            ("secondary_hex", "secondaryHex"),
            ("prop_group_tag", "propGroupTag"),
        )
        for snake, camel in alias_map:
            if out.get(snake) is None and out.get(camel) is not None:
                out[snake] = out.get(camel)
        return out


class GeminiSceneDTO(BaseModel):
    scene_type: str
    narration: str
    sfx: str
    callout_metric: Optional[str] = None
    visual_mode: Optional[str] = None
    visual_rig: Optional[str] = None
    environment_id: Optional[str] = None
    cutaway_style: Optional[str] = None
    prop_title: Optional[str] = None
    prop_metric: Optional[str] = None
    prop_sublabel: Optional[str] = None
    prop_variant: Optional[str] = None
    prop_items: Optional[list[PropItemDTO]] = None
    custom_3d_scene: Optional[Custom3DSceneDTO] = None
    lighting_mood: Optional[str] = None
    camera_framing: Optional[str] = None
    show_character: Optional[bool] = None
    character_mood: Optional[str] = None
    character_prop: Optional[str] = None
    character_outfit_hex: Optional[str] = None
    transition_in: Optional[str] = None
    story_shot_mode: Optional[str] = None
    actor_pose: Optional[str] = None
    counterparty_role: Optional[str] = None
    pov_action: Optional[str] = None
    world_popups: Optional[list[WorldPopupDTO]] = None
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
    line_chart: Optional[LineChartPayload] = None
    document_zoom: Optional[DocumentZoomPayload] = None


class StoryLoopPlanDTO(BaseModel):
    """Internal pre-script uncertainty blueprint (never spoken verbatim in narration)."""

    consumer_stakes: str
    big_question: str
    expected_path_a: str
    actual_twist_b: str
    callback_detail: str = ""


class GeminiBlueprintDTO(BaseModel):
    story_loop: Optional[StoryLoopPlanDTO] = None
    hook_style: str
    sub_niche: str
    accent_color: str
    title: str
    description: str
    tags: list[str]
    pinned_comment: str
    instagram_caption: Optional[str] = None
    facebook_caption: Optional[str] = None
    thumbnail_stat: Optional[str] = None
    thumbnail_hook: Optional[str] = None
    visual_mode: Optional[str] = None
    visual_rig: Optional[str] = None
    environment_id: Optional[str] = None
    cutaway_style: Optional[str] = None
    lighting_mood: Optional[str] = None
    character_outfit_hex: Optional[str] = None
    xray_focus: Optional[str] = None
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

VALID_SFX = {
    "whoosh",
    "pop",
    "tick",
    "stamp",
    "cash",
    "hook_hit",
    "riser_snap",
    "xray_scan",
    "card_tap",
    "printer_zip",
    "coin_clink",
    "vault_latch",
}
VALID_HOOK_VARIANTS = {"price_shock", "receipt_zoom", "split_stack", "spotlight_stat"}


def _strip_dashes(text: str) -> str:
    """Replace em/en-dashes with spoken/screen-safe phrasing."""
    return re.sub(r"\s+", " ", str(text or "").replace("\u2014", " ").replace("\u2013", " to ")).strip()


def _strip_dashes_recursive(obj: Any) -> Any:
    """Recursively strip em-dashes and en-dashes across all strings in dicts/lists/tuples."""
    if isinstance(obj, str):
        return _strip_dashes(obj)
    if isinstance(obj, list):
        return [_strip_dashes_recursive(item) for item in obj]
    if isinstance(obj, tuple):
        return [_strip_dashes_recursive(item) for item in obj]
    if isinstance(obj, dict):
        return {k: _strip_dashes_recursive(v) for k, v in obj.items()}
    return obj


_ZACKD_CUTAWAY_ROTATION: tuple[str, ...] = (
    "cross_section",
    "exploded",
    "xray_shell",
)
_ZACKD_RIG_FOLEY: dict[str, str] = {
    "card_terminal": "card_tap",
    "receipt_printer": "printer_zip",
    "money_flow_scale": "coin_clink",
    "subscription_vault": "vault_latch",
    "shrink_package": "stamp",
    "ai_chip_server": "card_tap",
    "stock_ticker_tower": "tick",
    "airline_cabin_seat": "stamp",
    "medical_billing_desk": "printer_zip",
    "drive_thru_kiosk": "card_tap",
    "shipping_container": "vault_latch",
    "filing_ledger_press": "stamp",
    "tax_match_vault": "stamp",
    "housing_deed_model": "stamp",
    "utility_grid_meter": "tick",
    "vehicle_dealer_lift": "vault_latch",
}
_ZACKD_DEFAULT_MOOD_BY_ENV: dict[str, str] = {
    "retail_checkout": "warm_retail",
    "grocery_aisle": "warm_retail",
    "bank_vault_desk": "noir_vault",
    "datacenter_aisle": "cold_tech",
    "subscription_office": "warm_retail",
    "warehouse_scale_bay": "amber_industrial",
    "trading_floor_wall": "market_neon",
    "airport_gate_desk": "daylight_terminal",
    "clinic_pharmacy_counter": "clinical_white",
    "port_customs_dock": "amber_industrial",
    "treasury_audit_room": "noir_vault",
    "suburban_street_plot": "warm_retail",
}
_ZACKD_ALT_MOOD_ROTATION: tuple[str, ...] = (
    "noir_vault",
    "warm_retail",
    "cold_tech",
    "clinical_white",
    "market_neon",
    "daylight_terminal",
    "amber_industrial",
)
_ZACKD_MIDDLE_FRAMINGS: tuple[str, ...] = (
    "macro_tight",
    "side_profile",
    "low_hero",
    "top_cutaway",
    "over_shoulder",
    "establishing_wide",
)
_ZACKD_TRANSITION_CYCLE: tuple[str, ...] = (
    "dolly_through",
    "whip_left",
    "crane_tilt",
    "whip_right",
    "iris_reveal",
    "light_leak_warm",
)
_ZACKD_OUTFIT_PALETTE: tuple[str, ...] = (
    "#2B6CB0",
    "#B45309",
    "#0F766E",
    "#6D28D9",
    "#BE123C",
    "#334155",
)
_ZACKD_RIG_CHAR_PROPS: dict[str, str] = {
    "card_terminal": "card",
    "receipt_printer": "receipt",
    "shrink_package": "bag",
    "subscription_vault": "wallet",
    "money_flow_scale": "receipt",
    "ai_chip_server": "phone_bill",
    "stock_ticker_tower": "phone_bill",
    "airline_cabin_seat": "boarding_pass",
    "medical_billing_desk": "dossier",
    "drive_thru_kiosk": "bag",
    "shipping_container": "dossier",
    "filing_ledger_press": "dossier",
    "tax_match_vault": "dossier",
    "housing_deed_model": "dossier",
    "utility_grid_meter": "phone_bill",
    "vehicle_dealer_lift": "receipt",
    "custom_diorama": "dossier",
}

_STUDIO_PART_META: dict[str, tuple[str, str]] = {
    "coffee_cup_cutaway": ("matte_ceramic", "fluid_fill"),
    "pharma_autoinjector_pen": ("clinical_white", "piston_compress"),
    "pharma_vial_tray": ("pharma_amber", "float_inspect"),
    "gpu_heatsink_module": ("anodized_dark", "xray_explode"),
    "water_cooling_tower": ("brushed_steel", "flow_stream"),
    "fuel_pump_unit": ("alert_coral", "needle_surge"),
    "oil_barrel_drum": ("anodized_dark", "fluid_fill"),
    "smartphone_slate": ("smoked_glass", "float_inspect"),
    "curved_tv_monitor": ("anodized_dark", "float_inspect"),
    "prescription_bottle": ("pharma_amber", "xray_explode"),
    "grocery_carton_pack": ("matte_ceramic", "piston_compress"),
    "aluminum_soda_can": ("brushed_steel", "fluid_fill"),
    "sneaker_display_box": ("smoked_glass", "float_inspect"),
    "graduation_cap_scroll": ("anodized_dark", "stamp_impact"),
    "airplane_tail_fin": ("clinical_white", "float_inspect"),
    "ev_battery_pack": ("ice_cyan", "fluid_fill"),
    "solar_panel_array": ("ice_cyan", "spin_mechanism"),
    "ticket_kiosk_gate": ("anodized_dark", "stamp_impact"),
    "hydraulic_press_head": ("brushed_steel", "piston_compress"),
    "gear_mechanism_box": ("copper_brass", "spin_mechanism"),
    "siphon_pipe_manifold": ("copper_brass", "flow_stream"),
    "balance_beam_scale": ("gold_alloy", "spin_mechanism"),
    "led_price_billboard": ("anodized_dark", "needle_surge"),
    "bar_pillar_cluster": ("cash_green", "fluid_fill"),
    "gauge_dial_console": ("brushed_steel", "needle_surge"),
    "coin_mint_stack": ("gold_alloy", "stamp_impact"),
    "cash_bale_palette": ("cash_green", "piston_compress"),
    "dossier_stamp_rig": ("matte_ceramic", "stamp_impact"),
}

_LAYOUT_ROLE_PATTERNS: dict[str, tuple[str, ...]] = {
    "hero_center": ("hero", "conduit", "board", "accent"),
    "duo_comparison": ("left", "right", "board", "accent"),
    "flow_pipeline": ("left", "conduit", "right", "accent"),
    "cutaway_chamber": ("hero", "conduit", "board", "accent"),
    "stack_vs_board": ("left", "board", "right", "accent"),
    "scale_fulcrum": ("hero", "left", "right", "accent"),
}

_SCENE_TYPE_LAYOUT_ORDER: dict[str, tuple[str, ...]] = {
    "hook_split": ("hero_center", "duo_comparison", "cutaway_chamber", "scale_fulcrum", "stack_vs_board", "flow_pipeline"),
    "receipt_breakdown": ("cutaway_chamber", "stack_vs_board", "hero_center", "flow_pipeline", "duo_comparison", "scale_fulcrum"),
    "dollar_split": ("scale_fulcrum", "duo_comparison", "flow_pipeline", "stack_vs_board", "cutaway_chamber", "hero_center"),
    "bar_chart": ("stack_vs_board", "duo_comparison", "hero_center", "scale_fulcrum", "cutaway_chamber", "flow_pipeline"),
    "line_chart": ("stack_vs_board", "hero_center", "cutaway_chamber", "duo_comparison", "flow_pipeline", "scale_fulcrum"),
    "flow_diagram": ("flow_pipeline", "cutaway_chamber", "scale_fulcrum", "hero_center", "stack_vs_board", "duo_comparison"),
    "comparison_table": ("duo_comparison", "scale_fulcrum", "stack_vs_board", "cutaway_chamber", "hero_center", "flow_pipeline"),
    "stat_counter": ("hero_center", "cutaway_chamber", "stack_vs_board", "scale_fulcrum", "duo_comparison", "flow_pipeline"),
    "dot_grid": ("stack_vs_board", "hero_center", "duo_comparison", "cutaway_chamber", "scale_fulcrum", "flow_pipeline"),
    "document_zoom": ("cutaway_chamber", "stack_vs_board", "hero_center", "duo_comparison", "scale_fulcrum", "flow_pipeline"),
    "timeline_stack": ("flow_pipeline", "stack_vs_board", "hero_center", "cutaway_chamber", "duo_comparison", "scale_fulcrum"),
    "callout_card": ("hero_center", "scale_fulcrum", "cutaway_chamber", "duo_comparison", "stack_vs_board", "flow_pipeline"),
    "quote_highlight": ("cutaway_chamber", "hero_center", "stack_vs_board", "duo_comparison", "scale_fulcrum", "flow_pipeline"),
    "loop_closer": ("hero_center", "scale_fulcrum", "duo_comparison", "cutaway_chamber", "stack_vs_board", "flow_pipeline"),
}

_TOPIC_3D_KITBANK: tuple[dict[str, Any], ...] = (
    {
        "tag": "pharma_glp1_lab",
        "keywords": ("ozempic", "wegovy", "glp-1", "glp1", "mounjaro", "zepbound", "insulin", "pharma", "pharmacy", "pbm", "prescription", "medication", "drug", "drugs", "pill", "hospital", "clinic", "medical", "healthcare", "er bill", "copay", "deductible", "novo nordisk", "eli lilly", "pfizer", "autoinjector", "injection"),
        "parts": ("pharma_autoinjector_pen", "pharma_vial_tray", "prescription_bottle", "siphon_pipe_manifold", "balance_beam_scale", "gauge_dial_console", "dossier_stamp_rig", "bar_pillar_cluster", "coin_mint_stack", "hydraulic_press_head", "led_price_billboard", "cash_bale_palette"),
        "surfaces": ("clinical_corian", "obsidian_glass", "brushed_steel", "slate_marble", "matte_concrete", "walnut_wood"),
        "backdrops": ("tile_wall", "grid_blueprint", "clean_studio", "vertical_louvers", "vault_ribs", "server_perforated"),
        "accent": "#06B6D4",
        "secondary": "#F43F5E",
        "finishes": ("clinical_white", "pharma_amber", "ice_cyan", "brushed_steel", "alert_coral", "anodized_dark"),
    },
    {
        "tag": "coffee_stored_float",
        "keywords": ("starbucks", "coffee", "cafe", "latte", "espresso", "dunkin", "frappuccino", "beverage", "tea", "stored value"),
        "parts": ("coffee_cup_cutaway", "smartphone_slate", "cash_bale_palette", "siphon_pipe_manifold", "coin_mint_stack", "led_price_billboard", "balance_beam_scale", "gear_mechanism_box", "bar_pillar_cluster", "gauge_dial_console", "dossier_stamp_rig", "aluminum_soda_can"),
        "surfaces": ("walnut_wood", "slate_marble", "brushed_steel", "obsidian_glass", "clinical_corian", "matte_concrete"),
        "backdrops": ("tile_wall", "vertical_louvers", "clean_studio", "vault_ribs", "grid_blueprint", "server_perforated"),
        "accent": "#10B981",
        "secondary": "#F59E0B",
        "finishes": ("matte_ceramic", "cash_green", "copper_brass", "gold_alloy", "smoked_glass", "anodized_dark"),
    },
    {
        "tag": "ai_datacenter_cooling",
        "keywords": ("nvidia", "gpu", "gpus", "h100", "h200", "blackwell", "cuda", "chip", "chips", "semiconductor", "tsmc", "amd", "intel", "data center", "datacenter", "cooling water", "cooling", "openai", "chatgpt", "anthropic", "claude", "ai", "cloud", "server", "compute", "token", "tokens", "inference", "llm"),
        "parts": ("gpu_heatsink_module", "water_cooling_tower", "gauge_dial_console", "siphon_pipe_manifold", "ev_battery_pack", "solar_panel_array", "gear_mechanism_box", "bar_pillar_cluster", "led_price_billboard", "hydraulic_press_head", "balance_beam_scale", "coin_mint_stack"),
        "surfaces": ("obsidian_glass", "brushed_steel", "matte_concrete", "slate_marble", "clinical_corian", "walnut_wood"),
        "backdrops": ("server_perforated", "grid_blueprint", "vertical_louvers", "vault_ribs", "tile_wall", "clean_studio"),
        "accent": "#22D3EE",
        "secondary": "#22C55E",
        "finishes": ("anodized_dark", "ice_cyan", "brushed_steel", "copper_brass", "cash_green", "smoked_glass"),
    },
    {
        "tag": "energy_ev_solar_fuel",
        "keywords": ("gas", "gasoline", "oil", "crude", "opec", "fuel", "refinery", "diesel", "petrol", "barrel", "solar", "rooftop", "ev", "electric vehicle", "tesla", "battery", "charging", "power grid", "utility", "utilities", "electric", "electricity", "power bill", "water bill"),
        "parts": ("fuel_pump_unit", "oil_barrel_drum", "ev_battery_pack", "solar_panel_array", "gauge_dial_console", "siphon_pipe_manifold", "water_cooling_tower", "balance_beam_scale", "hydraulic_press_head", "bar_pillar_cluster", "led_price_billboard", "cash_bale_palette"),
        "surfaces": ("matte_concrete", "brushed_steel", "obsidian_glass", "slate_marble", "walnut_wood", "clinical_corian"),
        "backdrops": ("grid_blueprint", "server_perforated", "vault_ribs", "vertical_louvers", "clean_studio", "tile_wall"),
        "accent": "#F59E0B",
        "secondary": "#22C55E",
        "finishes": ("alert_coral", "anodized_dark", "copper_brass", "ice_cyan", "brushed_steel", "gold_alloy"),
    },
    {
        "tag": "streaming_tv_media",
        "keywords": ("netflix", "disney", "hulu", "youtube tv", "streaming", "tv", "television", "cable", "spotify", "ad tier", "cord cutting", "broadcast", "bundle", "subscription", "subscriptions", "churn"),
        "parts": ("curved_tv_monitor", "smartphone_slate", "led_price_billboard", "gear_mechanism_box", "bar_pillar_cluster", "siphon_pipe_manifold", "coin_mint_stack", "balance_beam_scale", "gauge_dial_console", "dossier_stamp_rig", "cash_bale_palette"),
        "surfaces": ("obsidian_glass", "slate_marble", "walnut_wood", "brushed_steel", "matte_concrete", "clinical_corian"),
        "backdrops": ("vertical_louvers", "server_perforated", "grid_blueprint", "clean_studio", "vault_ribs", "tile_wall"),
        "accent": "#EF4444",
        "secondary": "#38BDF8",
        "finishes": ("anodized_dark", "smoked_glass", "alert_coral", "ice_cyan", "brushed_steel", "gold_alloy"),
    },
    {
        "tag": "airlines_gate_fees",
        "keywords": ("airline", "airlines", "flight", "flights", "airport", "tsa", "boeing", "plane", "baggage", "carry-on", "delta", "united", "spirit", "frontier", "overbooking", "hotel", "resort fee", "airbnb"),
        "parts": ("airplane_tail_fin", "ticket_kiosk_gate", "gauge_dial_console", "balance_beam_scale", "led_price_billboard", "hydraulic_press_head", "dossier_stamp_rig", "bar_pillar_cluster", "coin_mint_stack", "gear_mechanism_box", "siphon_pipe_manifold"),
        "surfaces": ("brushed_steel", "obsidian_glass", "clinical_corian", "matte_concrete", "slate_marble", "walnut_wood"),
        "backdrops": ("vertical_louvers", "grid_blueprint", "clean_studio", "tile_wall", "vault_ribs", "server_perforated"),
        "accent": "#38BDF8",
        "secondary": "#F59E0B",
        "finishes": ("clinical_white", "brushed_steel", "ice_cyan", "gold_alloy", "anodized_dark", "alert_coral"),
    },
    {
        "tag": "tickets_events_apps",
        "keywords": ("ticketmaster", "live nation", "concert", "concerts", "ticket", "tickets", "stadium", "service fee", "app store", "ios", "uber", "lyft", "surge", "doordash", "ubereats", "grubhub", "mcdonald", "mcdonalds", "fast food", "drive-thru", "burger", "restaurant", "tipping", "tip screen"),
        "parts": ("ticket_kiosk_gate", "smartphone_slate", "led_price_billboard", "aluminum_soda_can", "gear_mechanism_box", "siphon_pipe_manifold", "balance_beam_scale", "bar_pillar_cluster", "coin_mint_stack", "hydraulic_press_head", "dossier_stamp_rig", "gauge_dial_console"),
        "surfaces": ("obsidian_glass", "matte_concrete", "brushed_steel", "walnut_wood", "slate_marble", "clinical_corian"),
        "backdrops": ("grid_blueprint", "vertical_louvers", "tile_wall", "clean_studio", "vault_ribs", "server_perforated"),
        "accent": "#A855F7",
        "secondary": "#F43F5E",
        "finishes": ("anodized_dark", "smoked_glass", "alert_coral", "copper_brass", "gold_alloy", "brushed_steel"),
    },
    {
        "tag": "education_student_debt",
        "keywords": ("student loan", "student loans", "student debt", "college", "tuition", "university", "degree", "diploma", "fafsa", "campus", "education", "textbook", "scholarship", "grad school"),
        "parts": ("graduation_cap_scroll", "dossier_stamp_rig", "hydraulic_press_head", "bar_pillar_cluster", "balance_beam_scale", "coin_mint_stack", "gauge_dial_console", "siphon_pipe_manifold", "led_price_billboard", "cash_bale_palette", "gear_mechanism_box"),
        "surfaces": ("walnut_wood", "slate_marble", "clinical_corian", "brushed_steel", "matte_concrete", "obsidian_glass"),
        "backdrops": ("vault_ribs", "vertical_louvers", "clean_studio", "grid_blueprint", "tile_wall", "server_perforated"),
        "accent": "#3B82F6",
        "secondary": "#F59E0B",
        "finishes": ("anodized_dark", "matte_ceramic", "gold_alloy", "copper_brass", "alert_coral", "brushed_steel"),
    },
    {
        "tag": "retail_sneakers_grocery",
        "keywords": ("sneaker", "sneakers", "nike", "jordan", "shoe", "shoes", "stockx", "apparel", "grocery", "groceries", "supermarket", "cereal", "shrinkflation", "shrink", "ounce", "ounces", "oz", "chip bag", "soda", "cola", "pepsi", "coke", "costco", "walmart", "target", "carton", "milk", "egg", "eggs", "printer ink", "ink", "toner", "cartridge"),
        "parts": ("sneaker_display_box", "grocery_carton_pack", "aluminum_soda_can", "hydraulic_press_head", "led_price_billboard", "balance_beam_scale", "bar_pillar_cluster", "coin_mint_stack", "gear_mechanism_box", "dossier_stamp_rig", "cash_bale_palette", "siphon_pipe_manifold"),
        "surfaces": ("slate_marble", "walnut_wood", "brushed_steel", "clinical_corian", "matte_concrete", "obsidian_glass"),
        "backdrops": ("clean_studio", "tile_wall", "vertical_louvers", "grid_blueprint", "vault_ribs", "server_perforated"),
        "accent": "#F43F5E",
        "secondary": "#F59E0B",
        "finishes": ("matte_ceramic", "alert_coral", "brushed_steel", "smoked_glass", "gold_alloy", "cash_green"),
    },
    {
        "tag": "irs_retirement_tax",
        "keywords": ("irs", "retirement", "401k", "401(k)", "roth", "saver", "savers", "pension", "social security", "medicare", "treasury", "paycheck", "refund", "payroll", "ira", "tax", "taxes", "tax return", "tax credit", "tax bracket", "income tax", "capital gains"),
        "parts": ("dossier_stamp_rig", "coin_mint_stack", "cash_bale_palette", "bar_pillar_cluster", "gear_mechanism_box", "balance_beam_scale", "gauge_dial_console", "siphon_pipe_manifold", "led_price_billboard", "hydraulic_press_head"),
        "surfaces": ("slate_marble", "walnut_wood", "brushed_steel", "clinical_corian", "obsidian_glass", "matte_concrete"),
        "backdrops": ("vault_ribs", "grid_blueprint", "vertical_louvers", "clean_studio", "tile_wall", "server_perforated"),
        "accent": "#22C55E",
        "secondary": "#F59E0B",
        "finishes": ("cash_green", "gold_alloy", "matte_ceramic", "copper_brass", "brushed_steel", "anodized_dark"),
    },
    {
        "tag": "housing_mortgage_rent",
        "keywords": ("housing", "rent", "mortgage", "real estate", "property tax", "home insurance", "homeowner", "homeowners", "landlord", "apartment", "lease"),
        "parts": ("hydraulic_press_head", "bar_pillar_cluster", "led_price_billboard", "balance_beam_scale", "dossier_stamp_rig", "gauge_dial_console", "cash_bale_palette", "coin_mint_stack", "siphon_pipe_manifold", "gear_mechanism_box"),
        "surfaces": ("walnut_wood", "matte_concrete", "slate_marble", "brushed_steel", "clinical_corian", "obsidian_glass"),
        "backdrops": ("vertical_louvers", "clean_studio", "grid_blueprint", "vault_ribs", "tile_wall", "server_perforated"),
        "accent": "#F59E0B",
        "secondary": "#3B82F6",
        "finishes": ("copper_brass", "gold_alloy", "anodized_dark", "matte_ceramic", "brushed_steel", "alert_coral"),
    },
    {
        "tag": "banking_fintech_cards",
        "keywords": ("credit card", "debit card", "card", "swipe", "interchange", "visa", "mastercard", "amex", "chase", "sapphire", "bnpl", "klarna", "affirm", "gift card", "float", "stripe", "fintech", "bank", "banking", "cash back", "cashback", "insurance", "buffett", "lawyer", "attorney", "sec", "10-k", "ftc", "stock", "stocks", "bond", "yield", "tariff", "shipping", "car loan", "dealership"),
        "parts": ("smartphone_slate", "siphon_pipe_manifold", "cash_bale_palette", "coin_mint_stack", "bar_pillar_cluster", "balance_beam_scale", "gear_mechanism_box", "gauge_dial_console", "led_price_billboard", "dossier_stamp_rig", "hydraulic_press_head"),
        "surfaces": ("obsidian_glass", "slate_marble", "brushed_steel", "walnut_wood", "matte_concrete", "clinical_corian"),
        "backdrops": ("vault_ribs", "vertical_louvers", "grid_blueprint", "clean_studio", "server_perforated", "tile_wall"),
        "accent": "#22C55E",
        "secondary": "#38BDF8",
        "finishes": ("cash_green", "brushed_steel", "gold_alloy", "copper_brass", "smoked_glass", "anodized_dark"),
    },
)


def _resolve_topic_3d_kit(
    title: str,
    topic_slug: str = "",
    sub_niche: str = "consumer_economics",
    narration: str = "",
) -> dict[str, Any]:
    """Select a domain-grounded 3D part kitbank matching the exact story subject."""
    blob = f" {title or ''} {(topic_slug or '').replace('-', ' ')} {narration or ''} ".lower()
    chosen: dict[str, Any] | None = None
    for kit in _TOPIC_3D_KITBANK:
        if any(_has_keyword(blob, kw) for kw in kit["keywords"]):
            chosen = dict(kit)
            break

    if chosen is None:
        niche = (sub_niche or "").strip().lower()
        if niche in {"ai_business_models", "big_tech_money", "ai_architecture", "internet_infrastructure", "chip_hardware"}:
            chosen = dict(_TOPIC_3D_KITBANK[2])  # ai_datacenter_cooling
        elif niche in {"fintech_and_cards", "us_business_money"}:
            chosen = dict(_TOPIC_3D_KITBANK[-1])  # banking_fintech_cards
        else:
            chosen = dict(_TOPIC_3D_KITBANK[8])  # retail_sneakers_grocery

    parts = list(chosen["parts"])
    # Fine-grained hero ordering within broad multi-object kits so sibling topics diverge immediately
    if chosen["tag"] == "energy_ev_solar_fuel":
        if any(_has_keyword(blob, kw) for kw in ("solar", "rooftop")):
            parts = ["solar_panel_array", *[p for p in parts if p != "solar_panel_array"]]
        elif any(_has_keyword(blob, kw) for kw in ("ev", "electric vehicle", "tesla", "battery", "charging")):
            parts = ["ev_battery_pack", *[p for p in parts if p != "ev_battery_pack"]]
        elif any(_has_keyword(blob, kw) for kw in ("gas", "gasoline", "oil", "fuel", "barrel", "crude", "diesel")):
            parts = ["fuel_pump_unit", "oil_barrel_drum", *[p for p in parts if p not in {"fuel_pump_unit", "oil_barrel_drum"}]]
    elif chosen["tag"] == "retail_sneakers_grocery":
        if any(_has_keyword(blob, kw) for kw in ("soda", "cola", "pepsi", "coke")):
            parts = ["aluminum_soda_can", *[p for p in parts if p != "aluminum_soda_can"]]
        elif any(_has_keyword(blob, kw) for kw in ("grocery", "groceries", "cereal", "shrinkflation", "shrink", "ounce", "oz", "milk", "carton", "egg", "eggs")):
            parts = ["grocery_carton_pack", *[p for p in parts if p != "grocery_carton_pack"]]
        elif any(_has_keyword(blob, kw) for kw in ("sneaker", "sneakers", "nike", "jordan", "shoe", "shoes", "stockx")):
            parts = ["sneaker_display_box", *[p for p in parts if p != "sneaker_display_box"]]
    elif chosen["tag"] == "ai_datacenter_cooling":
        if any(_has_keyword(blob, kw) for kw in ("water", "cooling")):
            parts = ["gpu_heatsink_module", "water_cooling_tower", *[p for p in parts if p not in {"gpu_heatsink_module", "water_cooling_tower"}]]

    chosen["parts"] = tuple(parts)
    return chosen


def _pick_distinct_cycle(
    options: tuple[str, ...],
    *,
    preferred: str | None,
    valid_set: frozenset[str],
    prev_value: str | None,
    scene_index: int,
) -> str:
    if preferred and preferred in valid_set and preferred != prev_value:
        return preferred
    for offset in range(len(options)):
        cand = options[(scene_index + offset) % len(options)]
        if cand != prev_value:
            return cand
    return options[0]


def synthesize_custom_3d_scene(
    *,
    title: str = "",
    topic_slug: str = "",
    sub_niche: str = "consumer_economics",
    scene_type: str = "stat_counter",
    narration: str = "",
    data: dict[str, Any] | None = None,
    scene_index: int = 0,
    total_scenes: int = 7,
    existing: dict[str, Any] | Custom3DSceneProps | None = None,
    used_hero_parts: set[str] | None = None,
    prev_layout: str | None = None,
    prev_surface: str | None = None,
    prev_backdrop: str | None = None,
) -> dict[str, Any]:
    """Build or sanitize a bespoke topic-grounded Custom3DSceneProps dict (camelCase, dash-free)."""
    d = dict(data or {})
    kit = _resolve_topic_3d_kit(title=title, topic_slug=topic_slug, sub_niche=sub_niche, narration=narration)
    raw: dict[str, Any] = (
        existing.model_dump()
        if isinstance(existing, BaseModel)
        else (dict(existing) if isinstance(existing, dict) else {})
    )

    raw_layout = str(raw.get("layout") or "").strip().lower()
    raw_surface = str(raw.get("surfaceFinish") or raw.get("surface_finish") or "").strip().lower()
    raw_backdrop = str(raw.get("backdropStyle") or raw.get("backdrop_style") or "").strip().lower()
    raw_accent = str(raw.get("accentHex") or raw.get("accent_hex") or "").strip()
    raw_secondary = str(raw.get("secondaryHex") or raw.get("secondary_hex") or "").strip()
    raw_group = _clip_ui_text(_strip_dashes(raw.get("propGroupTag") or raw.get("prop_group_tag") or kit["tag"]), 32)

    layout_order = _SCENE_TYPE_LAYOUT_ORDER.get(scene_type, _DIORAMA_LAYOUTS)
    layout = _pick_distinct_cycle(
        layout_order,
        preferred=raw_layout,
        valid_set=_VALID_DIORAMA_LAYOUTS,
        prev_value=prev_layout,
        scene_index=scene_index,
    )
    surface_finish = _pick_distinct_cycle(
        kit["surfaces"],
        preferred=raw_surface,
        valid_set=_VALID_STUDIO_SURFACES,
        prev_value=prev_surface,
        scene_index=scene_index,
    )
    backdrop_style = _pick_distinct_cycle(
        kit["backdrops"],
        preferred=raw_backdrop,
        valid_set=_VALID_STUDIO_BACKDROPS,
        prev_value=prev_backdrop,
        scene_index=scene_index,
    )
    accent_hex = raw_accent if _HEX_COLOR_RE.match(raw_accent) else kit["accent"]
    secondary_hex = raw_secondary if _HEX_COLOR_RE.match(raw_secondary) else kit["secondary"]

    derived = synthesize_scene_prop_fields(scene_type, d)
    label_candidates: list[tuple[str, str]] = []
    seen_cand_pairs: set[tuple[str, str]] = set()

    def _add_candidate(raw_l: Any, raw_v: Any) -> None:
        lbl = _clip_ui_text(_strip_dashes(raw_l or ""), 20)
        val = _clip_ui_text(_strip_dashes(raw_v or ""), 16)
        if not lbl and not val:
            return
        pair_key = (lbl.lower(), val.lower())
        if pair_key not in seen_cand_pairs:
            seen_cand_pairs.add(pair_key)
            label_candidates.append((lbl, val))

    title_lbl = _clip_ui_text(_strip_dashes(d.get("prop_title") or d.get("propTitle") or derived.get("prop_title") or ""), 20)
    metric_val = _clip_ui_text(_strip_dashes(d.get("prop_metric") or d.get("propMetric") or derived.get("prop_metric") or ""), 16)
    sub_lbl = _clip_ui_text(_strip_dashes(d.get("prop_sublabel") or d.get("propSublabel") or derived.get("prop_sublabel") or ""), 20)
    if title_lbl or metric_val:
        _add_candidate(title_lbl, metric_val)
    raw_prop_items = d.get("prop_items") or d.get("propItems") or derived.get("prop_items") or []
    if isinstance(raw_prop_items, list):
        for it in raw_prop_items[:4]:
            if isinstance(it, dict):
                _add_candidate(it.get("label"), it.get("value"))
    if sub_lbl:
        _add_candidate(sub_lbl, metric_val)
    for extra_l_key, extra_v_key in (
        ("left_label", "left_value"),
        ("right_label", "right_value"),
        ("total_label", "total_value"),
        ("kicker", "right_value"),
        ("eyebrow", "callout_metric"),
        ("badge", "highlight_phrase"),
        ("takeaway_label", "callout_metric"),
        ("stat_label", "stat_headline"),
        ("stamp_text", "total_value"),
        ("trend_badge", "callout_metric"),
        ("footnote", "callout_metric"),
    ):
        el = d.get(extra_l_key)
        ev = d.get(extra_v_key)
        if el:
            _add_candidate(el, ev or metric_val)

    distinct_values: list[str] = []
    for _, cand_v in label_candidates:
        if cand_v and cand_v.lower() not in {v.lower() for v in distinct_values}:
            distinct_values.append(cand_v)
    callout_val = _clip_ui_text(_strip_dashes(d.get("callout_metric") or ""), 16)
    if callout_val and callout_val.lower() not in {v.lower() for v in distinct_values}:
        distinct_values.append(callout_val)

    full_part_pool: list[str] = list(kit["parts"])
    for p in _STUDIO_PART_KINDS:
        if p not in full_part_pool:
            full_part_pool.append(p)

    # Rotate hero start deterministically across kit parts so consecutive scenes always highlight fresh topic objects
    rotated_kit = [kit["parts"][(scene_index + i) % len(kit["parts"])] for i in range(len(kit["parts"]))]
    for p in full_part_pool:
        if p not in rotated_kit:
            rotated_kit.append(p)

    blocked_heroes = used_hero_parts if used_hero_parts is not None else set()
    raw_parts = raw.get("parts") if isinstance(raw.get("parts"), list) else []
    target_count = 3 if (scene_index == 0 or scene_index == max(0, total_scenes - 1)) else 3
    if 2 <= len(raw_parts) <= 4:
        target_count = len(raw_parts)

    role_pattern = _LAYOUT_ROLE_PATTERNS.get(layout, ("hero", "conduit", "board", "accent"))
    cleaned_parts: list[dict[str, Any]] = []
    seen_in_scene: set[str] = set()
    used_labels: set[str] = set()
    used_values: set[str] = set()
    role_fallback_labels = ("KEY FACTOR", "PROOF POINT", "COST DRIVER", "IMPACT")
    role_fallback_values = ("DETAIL", "BREAKDOWN", "COMPARE", "SHARE")

    def _pick_part_text(raw_lbl: str, raw_val: str) -> tuple[str, str]:
        best_pair: tuple[str, str] | None = None
        for cand_l, cand_v in label_candidates:
            if cand_l and cand_l.lower() not in used_labels and cand_v and cand_v.lower() not in used_values:
                best_pair = (cand_l, cand_v)
                break
        if best_pair is None:
            for cand_l, cand_v in label_candidates:
                if cand_l and cand_l.lower() not in used_labels:
                    best_pair = (cand_l, cand_v)
                    break
        fb_lbl, fb_val = best_pair if best_pair is not None else ("", "")

        replaced_label = False
        if raw_lbl and raw_lbl.lower() not in used_labels:
            p_lbl = raw_lbl
        elif fb_lbl:
            p_lbl = fb_lbl
            replaced_label = bool(raw_lbl)
        else:
            p_lbl = next(
                (rl for rl in role_fallback_labels if rl.lower() not in used_labels),
                raw_lbl or role_fallback_labels[0],
            )
            replaced_label = bool(raw_lbl and p_lbl.lower() != raw_lbl.lower())

        unused_val = next((v for v in distinct_values if v.lower() not in used_values), "")
        if not replaced_label and raw_val and raw_val.lower() not in used_values:
            p_val = raw_val
        elif fb_val and fb_val.lower() not in used_values:
            p_val = fb_val
        elif unused_val:
            p_val = unused_val
        elif raw_val and not replaced_label:
            p_val = raw_val
        else:
            p_val = (
                fb_val
                or next((v for v in distinct_values if v), "")
                or metric_val
                or next((rv for rv in role_fallback_values if rv.lower() not in used_values), role_fallback_values[0])
            )

        used_labels.add(p_lbl.lower())
        used_values.add(p_val.lower())
        return p_lbl, p_val

    for p_idx in range(max(len(raw_parts), target_count)):
        if len(cleaned_parts) >= 4:
            break
        raw_item = raw_parts[p_idx] if p_idx < len(raw_parts) and isinstance(raw_parts[p_idx], dict) else {}
        cand_part = str(raw_item.get("part") or "").strip().lower()
        is_hero_slot = len(cleaned_parts) == 0

        if cand_part not in _VALID_STUDIO_PART_KINDS or cand_part in seen_in_scene or (is_hero_slot and cand_part in blocked_heroes):
            if is_hero_slot:
                cand_part = next(
                    (p for p in rotated_kit if p not in blocked_heroes and p not in seen_in_scene),
                    rotated_kit[0],
                )
            else:
                cand_part = next(
                    (p for p in rotated_kit if p not in seen_in_scene),
                    full_part_pool[0],
                )
        if cand_part in seen_in_scene:
            continue
        seen_in_scene.add(cand_part)

        default_finish, default_motion = _STUDIO_PART_META.get(cand_part, ("brushed_steel", "float_inspect"))
        kit_finishes: tuple[str, ...] = kit["finishes"]
        raw_role = str(raw_item.get("role") or "").strip().lower()
        role = raw_role if raw_role in _VALID_STUDIO_PART_ROLES else role_pattern[len(cleaned_parts) % len(role_pattern)]
        raw_finish = str(raw_item.get("finish") or "").strip().lower()
        finish = raw_finish if raw_finish in _VALID_STUDIO_PART_FINISHES else (
            default_finish if len(cleaned_parts) == 0 else kit_finishes[(scene_index + len(cleaned_parts)) % len(kit_finishes)]
        )
        raw_motion = str(raw_item.get("motion") or "").strip().lower()
        motion = raw_motion if raw_motion in _VALID_STUDIO_PART_MOTIONS else default_motion

        p_label, p_value = _pick_part_text(
            _clip_ui_text(_strip_dashes(raw_item.get("label") or ""), 20),
            _clip_ui_text(_strip_dashes(raw_item.get("value") or ""), 16),
        )

        raw_fill = raw_item.get("fillRatio") if raw_item.get("fillRatio") is not None else raw_item.get("fill_ratio")
        fill_ratio: float | None = None
        if raw_fill is not None and raw_fill != "":
            try:
                fill_ratio = max(0.05, min(1.0, float(raw_fill)))
            except (TypeError, ValueError):
                fill_ratio = None
        elif motion == "fluid_fill" or cand_part in {"coffee_cup_cutaway", "oil_barrel_drum", "ev_battery_pack", "bar_pillar_cluster", "aluminum_soda_can"}:
            fill_ratio = round(0.45 + 0.1 * ((scene_index + len(cleaned_parts)) % 5), 2)

        cleaned_parts.append(
            {
                "part": cand_part,
                "role": role,
                "finish": finish,
                "motion": motion,
                "label": p_label,
                "value": p_value,
                "fillRatio": fill_ratio,
            }
        )
        if len(cleaned_parts) >= target_count:
            break

    while len(cleaned_parts) < 2:
        cand_part = next((p for p in rotated_kit if p not in seen_in_scene), full_part_pool[0])
        seen_in_scene.add(cand_part)
        default_finish, default_motion = _STUDIO_PART_META.get(cand_part, ("brushed_steel", "float_inspect"))
        p_label, p_value = _pick_part_text("", "")
        cleaned_parts.append(
            {
                "part": cand_part,
                "role": role_pattern[len(cleaned_parts) % len(role_pattern)],
                "finish": default_finish,
                "motion": default_motion,
                "label": p_label,
                "value": p_value,
                "fillRatio": None,
            }
        )

    validated = Custom3DSceneProps(
        layout=layout,  # type: ignore[arg-type]
        surfaceFinish=surface_finish,  # type: ignore[arg-type]
        backdropStyle=backdrop_style,  # type: ignore[arg-type]
        accentHex=accent_hex,
        secondaryHex=secondary_hex,
        propGroupTag=raw_group or None,
        parts=cleaned_parts,  # type: ignore[arg-type]
    )
    return validated.model_dump()
_ZACKD_BEAT_PROP_VARIANTS: tuple[str, ...] = (
    "opening_bill",
    "xray_cutaway",
    "fee_split",
    "proof_ledger",
    "audit_detail",
    "escalation",
    "loop_aftermath",
)
_ZACKD_RIG_ORDER: tuple[str, ...] = (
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
_PREMATURE_CLOSURE_RE = re.compile(r"\b(?:because|which means|therefore)\b", flags=re.IGNORECASE)
_EM_EN_DASH_RE = re.compile(r"[\u2014\u2013]")


def pick_topic_outfit_hex(seed: str) -> str:
    """Deterministically select one curated protagonist outfit color for a topic/run."""
    digest = hashlib.sha256((seed or "american-markup").encode("utf-8")).digest()
    return _ZACKD_OUTFIT_PALETTE[int.from_bytes(digest[:4], "big") % len(_ZACKD_OUTFIT_PALETTE)]


def _clean_prop_item(label: Any, value: Any, highlight: bool = False) -> dict[str, Any] | None:
    clean_lbl = _clip_ui_text(_strip_dashes(str(label or "")), 24)
    clean_val = _clip_ui_text(_strip_dashes(str(value or "")), 16)
    if not clean_lbl or not clean_val:
        return None
    return {"label": clean_lbl, "value": clean_val, "highlight": bool(highlight)}


def synthesize_scene_prop_fields(scene_type: str, data: dict[str, Any]) -> dict[str, Any]:
    """Derive dash-free 3D prop text fields and <=4 items directly from a scene's real data payload."""
    d = data or {}
    st = (scene_type or "").strip().lower()
    title = ""
    metric = ""
    sublabel = ""
    raw_items: list[tuple[Any, Any, bool]] = []

    if st == "hook_split":
        title = str(d.get("headline") or d.get("kicker") or "")
        metric = str(d.get("right_value") or d.get("left_value") or "")
        sublabel = str(d.get("kicker") or "")
        if d.get("left_label") and d.get("left_value"):
            raw_items.append((d.get("left_label"), d.get("left_value"), False))
        if d.get("right_label") and d.get("right_value"):
            raw_items.append((d.get("right_label"), d.get("right_value"), True))
    elif st == "receipt_breakdown":
        title = str(d.get("receipt_title") or "")
        metric = str(d.get("total_value") or "")
        sublabel = str(d.get("stamp_text") or d.get("total_label") or "")
        for it in (d.get("items") or [])[:4]:
            if isinstance(it, dict):
                raw_items.append((it.get("label"), it.get("amount"), bool(it.get("highlight"))))
    elif st == "dollar_split":
        title = str(d.get("split_title") or "")
        metric = str(d.get("total_bill") or "")
        sublabel = str(d.get("footnote") or "")
        for seg in (d.get("segments") or [])[:4]:
            if isinstance(seg, dict):
                val = seg.get("display_amount")
                if not val and seg.get("share_pct") is not None:
                    val = f"{_coerce_float(seg.get('share_pct'), 0):.0f}%"
                raw_items.append((seg.get("label"), val, bool(seg.get("highlight"))))
    elif st == "bar_chart":
        title = str(d.get("chart_title") or "")
        bars = [b for b in (d.get("bars") or [])[:4] if isinstance(b, dict)]
        hl_bar = next((b for b in bars if b.get("highlight")), bars[0] if bars else None)
        metric = str((hl_bar or {}).get("display_value") or "")
        sublabel = str(d.get("footnote") or "")
        for b in bars:
            raw_items.append((b.get("label"), b.get("display_value"), bool(b.get("highlight"))))
    elif st == "line_chart":
        title = str(d.get("chart_title") or "")
        pts = [p for p in (d.get("points") or []) if isinstance(p, dict)]
        metric = str(d.get("trend_badge") or (pts[-1].get("display_value") if pts else "") or "")
        sublabel = str(d.get("footnote") or "")
        for p in pts[-4:]:
            raw_items.append((p.get("label"), p.get("display_value"), bool(p.get("highlight"))))
    elif st == "stat_counter":
        eyebrow = str(d.get("eyebrow") or "")
        prefix = str(d.get("number_prefix") or "")
        suffix = str(d.get("number_suffix") or "")
        dec = max(0, min(2, int(round(_coerce_float(d.get("decimals"), 0.0)))))
        num = _coerce_float(d.get("target_number"), 0.0)
        formatted_num = f"{num:,.{dec}f}" if dec > 0 else f"{num:,.0f}"
        metric = f"{prefix}{formatted_num}{suffix}"
        title = eyebrow
        sublabel = str(d.get("caption") or "")
        raw_items.append((eyebrow or "METRIC", metric, True))
    elif st == "dot_grid":
        title = str(d.get("grid_title") or "")
        metric = str(d.get("stat_headline") or "")
        sublabel = str(d.get("stat_label") or d.get("subtext") or "")
        raw_items.append((d.get("stat_label") or "SHARE", metric or f"{d.get('highlighted_count', '')}%", True))
    elif st == "document_zoom":
        title = str(d.get("source_header") or "")
        metric = str(d.get("stamp_text") or d.get("doc_date") or "")
        sublabel = str(d.get("highlight_text") or d.get("footnote") or "")
        raw_items.append((d.get("doc_date") or "FILING", d.get("stamp_text") or "VERIFIED", True))
    elif st == "comparison_table":
        title = str(d.get("table_title") or "")
        lh = str(d.get("left_header") or "")
        rh = str(d.get("right_header") or "")
        sublabel = f"{lh} vs {rh}".strip() if (lh and rh) else (lh or rh)
        rows = [r for r in (d.get("rows") or [])[:4] if isinstance(r, dict)]
        if rows:
            first_pair = f"{rows[0].get('left_value', '')} vs {rows[0].get('right_value', '')}".strip()
            metric = first_pair if len(first_pair) <= 16 else str(rows[0].get("right_value") or rows[0].get("left_value") or "")
        for r in rows:
            winner = str(r.get("winner") or "tie").lower()
            val = r.get("right_value") if winner == "right" else r.get("left_value")
            raw_items.append((r.get("feature"), val, winner != "tie"))
    elif st == "flow_diagram":
        title = str(d.get("diagram_title") or "")
        steps = [s for s in (d.get("steps") or [])[:4] if isinstance(s, dict)]
        metric = f"{len(steps)} STEPS" if steps else ""
        sublabel = str(steps[0].get("detail") or "") if steps else ""
        for i, step in enumerate(steps):
            raw_items.append((step.get("title"), f"Step {i + 1}", i == len(steps) - 1))
    elif st == "timeline_stack":
        title = str(d.get("timeline_title") or "")
        events = [e for e in (d.get("events") or []) if isinstance(e, dict)]
        if events:
            span = f"{events[0].get('year', '')} to {events[-1].get('year', '')}".strip()
            metric = span if len(span) <= 16 else str(events[-1].get("year") or "")
            sublabel = str(events[-1].get("event") or "")
        for i, ev in enumerate(events[-4:]):
            raw_items.append((ev.get("event"), ev.get("year"), i == min(len(events), 4) - 1))
    elif st == "callout_card":
        title = str(d.get("badge") or "")
        metric = str(d.get("callout_metric") or d.get("highlight_phrase") or "")
        sublabel = str(d.get("headline") or d.get("subtext") or "")
        if title and metric:
            raw_items.append((title, metric, True))
    elif st == "quote_highlight":
        title = str(d.get("attribution") or "")
        metric = str(d.get("callout_metric") or "FILING QUOTE")
        sublabel = str(d.get("context") or d.get("quote") or "")
        if title:
            raw_items.append((title, "SOURCE", True))
    elif st == "loop_closer":
        title = str(d.get("takeaway_label") or "")
        metric = str(d.get("callout_metric") or "TAKEAWAY")
        sublabel = str(d.get("payoff_headline") or "")
        if title and metric:
            raw_items.append((title, metric, True))

    if not metric and d.get("callout_metric"):
        metric = str(d.get("callout_metric"))

    items: list[dict[str, Any]] = []
    for lbl, val, hl in raw_items:
        cleaned = _clean_prop_item(lbl, val, hl)
        if cleaned is not None:
            items.append(cleaned)
        if len(items) >= 4:
            break

    return {
        "prop_title": _clip_ui_text(_strip_dashes(title), 24) if title else None,
        "prop_metric": _clip_ui_text(_strip_dashes(metric), 16) if metric else None,
        "prop_sublabel": _clip_ui_text(_strip_dashes(sublabel), 28) if sublabel else None,
        "prop_items": items or None,
    }


def _find_dash_in_obj(obj: Any, path: str = "") -> str | None:
    """Locate the first string field containing an em-dash or en-dash."""
    if isinstance(obj, str):
        return path if _EM_EN_DASH_RE.search(obj) else None
    if isinstance(obj, list):
        for i, item in enumerate(obj):
            hit = _find_dash_in_obj(item, f"{path}[{i}]")
            if hit:
                return hit
    elif isinstance(obj, dict):
        for k, v in obj.items():
            hit = _find_dash_in_obj(v, f"{path}.{k}" if path else str(k))
            if hit:
                return hit
    return None


def _select_choreographed_rig(
    *,
    explicit_rig: str | None,
    topic_pool: list[str],
    used_counts: dict[str, int],
    last_used_idx: dict[str, int],
    prev_rig: str | None,
    scene_index: int,
    total_scenes: int,
    preferred_order: tuple[str, ...] | None = None,
    avoid_rig: str | None = None,
    cooldown: int = 4,
) -> str:
    """Enforce 0 duplicate rigs in Shorts (<=8 scenes) and cooldown>=4 in Long-Form (>8 scenes)."""
    safe_pool: list[str] = list(topic_pool) or list(_ZACKD_ANALYTICAL_FALLBACK_RIGS[:6])
    is_short = total_scenes <= 8

    def _ordered(pool: list[str]) -> list[str]:
        if not preferred_order:
            return pool
        ranked = [r for r in preferred_order if r in pool]
        for r in pool:
            if r not in ranked:
                ranked.append(r)
        return ranked

    ordered_pool = _ordered(safe_pool)
    fallback_pool = _ordered([r for r in _ZACKD_ANALYTICAL_FALLBACK_RIGS if r not in safe_pool])

    def _meets_cooldown(rig: str) -> bool:
        if is_short:
            return used_counts.get(rig, 0) == 0
        last = last_used_idx.get(rig)
        return last is None or (scene_index - last) >= cooldown

    if (
        explicit_rig
        and explicit_rig in safe_pool
        and explicit_rig != prev_rig
        and explicit_rig != avoid_rig
        and _meets_cooldown(explicit_rig)
    ):
        return explicit_rig

    # 1. Unused rigs from topic_pool first
    unused_pool = [r for r in ordered_pool if used_counts.get(r, 0) == 0 and r != prev_rig and r != avoid_rig]
    if unused_pool:
        return unused_pool[0]

    if is_short:
        # 2. Unused non-grocery analytical fallback rigs to guarantee 100% unique rigs up to 8 scenes
        unused_fb = [r for r in fallback_pool if used_counts.get(r, 0) == 0 and r != prev_rig and r != avoid_rig]
        if unused_fb:
            return unused_fb[0]
        # 3. Last resort (never reached for <=8 scenes)
        candidates = [r for r in (*ordered_pool, *fallback_pool) if r != prev_rig and r != avoid_rig] or ordered_pool
        return min(candidates, key=lambda r: (used_counts.get(r, 0), last_used_idx.get(r, -100)))

    # Long-Form (>8 scenes): enforce cooldown >= 4, favoring topic_pool then analytical fallbacks
    cooled_pool = [
        r for r in ordered_pool if _meets_cooldown(r) and r != prev_rig and r != avoid_rig
    ]
    if cooled_pool:
        return min(cooled_pool, key=lambda r: (used_counts.get(r, 0), last_used_idx.get(r, -100)))
    cooled_fb = [
        r for r in fallback_pool if _meets_cooldown(r) and r != prev_rig and r != avoid_rig
    ]
    if cooled_fb:
        return min(cooled_fb, key=lambda r: (used_counts.get(r, 0), last_used_idx.get(r, -100)))
    candidates = [r for r in (*ordered_pool, *fallback_pool) if r != prev_rig] or ordered_pool
    return min(candidates, key=lambda r: (last_used_idx.get(r, -100), used_counts.get(r, 0)))


def _select_distinct_environment(
    *,
    explicit_env: str | None,
    rig: str,
    primary_env: str,
    prev_env: str | None,
    middle_env_counts: dict[str, int],
    scene_index: int,
    total_scenes: int,
    is_opener: bool,
    is_closer: bool,
    env_rotation: tuple[str, ...] | None = None,
) -> str:
    """Guarantee distinct studio sets across middle cuts (max 2 uses) even if LLM repeats one env."""
    allowed_envs: frozenset[str] = (
        frozenset(e for e in env_rotation if e in _ZACKD_ALL_ENVIRONMENTS)
        if env_rotation
        else _ZACKD_ALL_ENVIRONMENTS
    )
    rotation_order: tuple[str, ...] = (
        tuple(e for e in env_rotation if e in _ZACKD_ALL_ENVIRONMENTS)
        if env_rotation
        else _ZACKD_ENV_ROTATION_ORDER
    ) or _ZACKD_ENV_ROTATION_ORDER

    if is_opener:
        if explicit_env in allowed_envs and not (
            env_rotation and explicit_env == "bank_vault_desk" and rotation_order[0] != "bank_vault_desk"
        ):
            return explicit_env  # type: ignore[return-value]
        return primary_env

    if is_closer:
        if primary_env in allowed_envs and primary_env != prev_env:
            return primary_env
        if (
            explicit_env in allowed_envs
            and explicit_env != prev_env
            and not (
                env_rotation and explicit_env == "bank_vault_desk" and rotation_order[0] != "bank_vault_desk"
            )
        ):
            return explicit_env  # type: ignore[return-value]
        if not env_rotation:
            default_env = resolve_default_environment(rig)  # type: ignore[arg-type]
            if default_env != prev_env:
                return default_env
        return next((e for e in rotation_order if e != prev_env), primary_env)

    avoid_primary = total_scenes > 2 and scene_index == total_scenes - 2

    def _ok(env: str | None, *, strict_cap: bool = True, strict_primary: bool = True) -> bool:
        if not env or env not in allowed_envs:
            return False
        if env == prev_env:
            return False
        if strict_primary and avoid_primary and env == primary_env:
            return False
        if strict_cap and middle_env_counts.get(env, 0) >= 2:
            return False
        return True

    if _ok(explicit_env):
        return explicit_env  # type: ignore[return-value]

    if not env_rotation:
        default_env = resolve_default_environment(rig)  # type: ignore[arg-type]
        if _ok(default_env):
            return default_env

    rotated = [
        rotation_order[(scene_index + i) % len(rotation_order)]
        for i in range(len(rotation_order))
    ]
    for strict_cap, strict_primary in ((True, True), (True, False), (False, False)):
        cands = [e for e in rotated if _ok(e, strict_cap=strict_cap, strict_primary=strict_primary)]
        if cands:
            return min(cands, key=lambda e: middle_env_counts.get(e, 0))
    return rotation_order[0]


def _select_distinct_mood(
    *,
    explicit_mood: str | None,
    env_id: str,
    primary_mood: str,
    prev_mood: str | None,
    mood_counts: dict[str, int],
    scene_index: int,
    total_scenes: int,
    is_opener: bool,
    is_closer: bool,
) -> str:
    """Force consecutive lighting mood changes across 0..total-2 even when LLM repeats one mood."""
    if is_opener:
        return explicit_mood if explicit_mood in _ZACKD_VALID_LIGHTING_MOODS else primary_mood

    if is_closer:
        if primary_mood != prev_mood:
            return primary_mood
        return next((m for m in _ZACKD_ALT_MOOD_ROTATION if m != prev_mood), primary_mood)

    avoid_primary = total_scenes > 2 and scene_index == total_scenes - 2
    preferred = (
        explicit_mood
        if explicit_mood in _ZACKD_VALID_LIGHTING_MOODS
        else _ZACKD_DEFAULT_MOOD_BY_ENV.get(env_id, primary_mood)
    )

    def _ok(mood: str | None, *, strict_cap: bool = True, strict_primary: bool = True) -> bool:
        if not mood or mood not in _ZACKD_VALID_LIGHTING_MOODS:
            return False
        if mood == prev_mood:
            return False
        if strict_primary and avoid_primary and mood == primary_mood:
            return False
        if strict_cap and mood_counts.get(mood, 0) >= 2:
            return False
        return True

    if _ok(preferred):
        return preferred

    base_idx = _ZACKD_ALT_MOOD_ROTATION.index(preferred) if preferred in _ZACKD_ALT_MOOD_ROTATION else 0
    rotated = [
        _ZACKD_ALT_MOOD_ROTATION[(base_idx + scene_index + i) % len(_ZACKD_ALT_MOOD_ROTATION)]
        for i in range(len(_ZACKD_ALT_MOOD_ROTATION))
    ]
    for strict_cap, strict_primary in ((True, True), (True, False), (False, False)):
        cands = [m for m in rotated if _ok(m, strict_cap=strict_cap, strict_primary=strict_primary)]
        if cands:
            return min(cands, key=lambda m: mood_counts.get(m, 0))
    return rotated[0]


def _select_varied_cutaway(
    *,
    explicit_cutaway: str | None,
    primary_cutaway: str,
    prev_cutaway: str | None,
    cutaway_counts: dict[str, int],
    scene_index: int,
    base_cutaway_idx: int,
) -> str:
    """Rotate cutaway styles cleanly so consecutive/all scenes never collapse into cross_section."""
    if scene_index == 0:
        return explicit_cutaway if explicit_cutaway in _ZACKD_VALID_CUTAWAYS else primary_cutaway
    if explicit_cutaway in _ZACKD_VALID_CUTAWAYS and explicit_cutaway != prev_cutaway:
        return explicit_cutaway
    cands = [
        _ZACKD_CUTAWAY_ROTATION[(base_cutaway_idx + scene_index + i) % len(_ZACKD_CUTAWAY_ROTATION)]
        for i in range(len(_ZACKD_CUTAWAY_ROTATION))
        if _ZACKD_CUTAWAY_ROTATION[(base_cutaway_idx + scene_index + i) % len(_ZACKD_CUTAWAY_ROTATION)] != prev_cutaway
    ]
    return min(cands, key=lambda c: cutaway_counts.get(c, 0)) if cands else primary_cutaway


def _select_kinetic_transition(
    *,
    explicit_trans: str | None,
    prev_trans: str | None,
    scene_index: int,
    forbid_hard_match: bool,
    used_hard_match: int,
) -> str:
    """Keep transitions kinetic with no hard_match in rotation and override repeated hard_match spam."""
    if scene_index == 0:
        if explicit_trans in _ZACKD_VALID_TRANSITION_KINDS and explicit_trans != "hard_match":
            return explicit_trans
        return _ZACKD_TRANSITION_CYCLE[0]
    if (
        explicit_trans in _ZACKD_VALID_TRANSITION_KINDS
        and explicit_trans != prev_trans
        and not (explicit_trans == "hard_match" and (forbid_hard_match or used_hard_match >= 1))
    ):
        return explicit_trans
    start = max(0, scene_index - 1) % len(_ZACKD_TRANSITION_CYCLE)
    for offset in range(len(_ZACKD_TRANSITION_CYCLE)):
        cand = _ZACKD_TRANSITION_CYCLE[(start + offset) % len(_ZACKD_TRANSITION_CYCLE)]
        if cand != prev_trans:
            return cand
    return _ZACKD_TRANSITION_CYCLE[0]


def _pick_scene_framing(
    *,
    scene_index: int,
    is_opener: bool,
    is_closer: bool,
    rig: str,
    prev_rig: str | None,
    prev_framing: str | None,
    explicit_framing: str | None,
) -> str:
    """Choose a dynamic camera framing that never repeats (rig, framing) back-to-back."""
    if explicit_framing and explicit_framing in _ZACKD_VALID_CAMERA_FRAMINGS:
        if not (rig == prev_rig and explicit_framing == prev_framing):
            return explicit_framing
    if is_opener:
        return "establishing_wide"
    if is_closer:
        return "aftermath_pullback" if not (rig == prev_rig and prev_framing == "aftermath_pullback") else "low_hero"
    for offset in range(len(_ZACKD_MIDDLE_FRAMINGS)):
        cand = _ZACKD_MIDDLE_FRAMINGS[(scene_index + offset) % len(_ZACKD_MIDDLE_FRAMINGS)]
        if cand != prev_framing:
            return cand
    return "macro_tight"


_STORY_MIDDLE_CYCLE: tuple[str, ...] = (
    "pov_hands_closeup",
    "overhead_map_sweep",
    "over_shoulder_counter",
    "xray_mechanism_cutaway",
    "full_world_action",
)


def _sanitize_world_popups(raw_popups: Any) -> list[dict[str, Any]] | None:
    """Clean and clamp up to 3 floating in-world callout popups (zero em/en-dashes)."""
    if not isinstance(raw_popups, list):
        return None
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw_popups:
        if isinstance(item, BaseModel):
            raw = item.model_dump()
        elif isinstance(item, dict):
            raw = item
        else:
            continue
        text = _clip_ui_text(_strip_dashes(raw.get("text") or ""), 18)
        if not text:
            continue
        key = text.lower()
        if key in seen:
            continue
        seen.add(key)
        raw_sub = raw.get("subtext")
        subtext = _clip_ui_text(_strip_dashes(raw_sub), 24) if raw_sub else None
        raw_tone = str(raw.get("tone") or "neutral").strip().lower()
        tone = raw_tone if raw_tone in _VALID_WORLD_POPUP_TONES else "neutral"
        raw_kind = str(raw.get("kind") or "pill").strip().lower()
        kind = raw_kind if raw_kind in _VALID_WORLD_POPUP_KINDS else "pill"
        spec = WorldPopupSpec(text=text, subtext=subtext or None, tone=tone, kind=kind)
        out.append(spec.model_dump())
        if len(out) >= 3:
            break
    return out or None


def _classify_popup_style(text: str, subtext: str = "", *, highlight: bool = False) -> tuple[str, str]:
    """Pick semantic tone & icon kind for a floating world popup from its label/value."""
    blob = f" {text} {subtext} ".upper()
    if any(tok in blob for tok in ("NO ", "ZERO", "0%", "0 ", "NONE", "LOSS", "PENALTY", "TRAP", "MISS")):
        return "alert", "cross"
    if any(tok in blob for tok in ("FEE", "TAX", "TOLL", "MARKUP", "COST", "SURCHARGE", "BILL", "HIKE", "EXTRA", "CUT")):
        return "alert", "arrow_up"
    if any(tok in blob for tok in ("BACK", "REBATE", "REWARD", "BONUS", "SAVE", "PROFIT", "POOL", "MATCH", "CREDIT", "FREE", "WIN")):
        return "cash", "check" if ("BACK" in blob or "FREE" in blob or "MATCH" in blob) else "arrow_up"
    if "%" in blob or "STEP" in blob or "VS" in blob or "NET" in blob or "SHARE" in blob:
        return "info", "pill"
    if highlight:
        return "cash" if "+" not in text else "alert", "arrow_up" if "+" in text else "pill"
    return "neutral", "pill"


def _synthesize_world_popups(
    sc_data: dict[str, Any],
    *,
    scene_type: str,
    narration: str = "",
) -> list[dict[str, Any]]:
    """Derive 2-3 concise dash-free numeric world popups directly from a scene's real numbers."""
    d = sc_data or {}
    candidates: list[tuple[str, str, bool]] = []

    st = (scene_type or "").strip().lower()
    if st == "hook_split":
        if d.get("left_value"):
            candidates.append((str(d.get("left_value")), str(d.get("left_label") or ""), False))
        if d.get("right_value"):
            candidates.append((str(d.get("right_value")), str(d.get("right_label") or ""), True))
        if d.get("callout_metric"):
            candidates.append((str(d.get("callout_metric")), str(d.get("kicker") or ""), True))
    elif st == "receipt_breakdown":
        for it in (d.get("items") or [])[:3]:
            if isinstance(it, dict) and it.get("amount"):
                candidates.append((str(it.get("amount")), str(it.get("label") or ""), bool(it.get("highlight"))))
        if d.get("total_value"):
            candidates.append((str(d.get("total_value")), str(d.get("total_label") or "TOTAL"), False))
        if d.get("stamp_text"):
            candidates.append((str(d.get("stamp_text")), "CHECK RECEIPT", True))
    elif st == "dollar_split":
        for seg in (d.get("segments") or [])[:3]:
            if isinstance(seg, dict):
                val = seg.get("display_amount") or (
                    f"{_coerce_float(seg.get('share_pct'), 0):.0f}%" if seg.get("share_pct") is not None else ""
                )
                if val:
                    candidates.append((str(val), str(seg.get("label") or ""), bool(seg.get("highlight"))))
        if d.get("total_bill"):
            candidates.append((str(d.get("total_bill")), "TOTAL SPLIT", False))
    elif st == "bar_chart":
        for bar in (d.get("bars") or [])[:3]:
            if isinstance(bar, dict) and bar.get("display_value"):
                candidates.append((str(bar.get("display_value")), str(bar.get("label") or ""), bool(bar.get("highlight"))))
        if d.get("callout_metric"):
            candidates.append((str(d.get("callout_metric")), "KEY RESULT", True))
    elif st == "line_chart":
        pts = [p for p in (d.get("points") or []) if isinstance(p, dict)]
        if d.get("trend_badge"):
            candidates.append((str(d.get("trend_badge")), "TREND", True))
        if len(pts) >= 2:
            candidates.append((str(pts[0].get("display_value") or ""), str(pts[0].get("label") or ""), False))
            candidates.append((str(pts[-1].get("display_value") or ""), str(pts[-1].get("label") or ""), True))
    elif st == "stat_counter":
        prefix = str(d.get("number_prefix") or "")
        suffix = str(d.get("number_suffix") or "")
        dec = max(0, min(2, int(round(_coerce_float(d.get("decimals"), 0.0)))))
        num = _coerce_float(d.get("target_number"), 0.0)
        formatted = f"{prefix}{num:,.{dec}f}{suffix}" if dec > 0 else f"{prefix}{num:,.0f}{suffix}"
        candidates.append((formatted, str(d.get("eyebrow") or "METRIC"), True))
        if d.get("callout_metric"):
            candidates.append((str(d.get("callout_metric")), "IMPACT", False))
    elif st == "dot_grid":
        if d.get("stat_headline"):
            candidates.append((str(d.get("stat_headline")), str(d.get("stat_label") or "SHARE"), True))
        if d.get("callout_metric"):
            candidates.append((str(d.get("callout_metric")), "EVERY BUYER", True))
    elif st == "comparison_table":
        for row in (d.get("rows") or [])[:2]:
            if isinstance(row, dict):
                w = str(row.get("winner") or "tie").lower()
                val = row.get("right_value") if w == "right" else row.get("left_value")
                if val:
                    candidates.append((str(val), str(row.get("feature") or ""), w != "tie"))
    elif st == "document_zoom":
        if d.get("stamp_text"):
            candidates.append((str(d.get("stamp_text")), str(d.get("source_header") or "FILING"), True))
        if d.get("doc_date"):
            candidates.append((str(d.get("doc_date")), "DOC DATE", False))
    elif st == "timeline_stack":
        evs = [e for e in (d.get("events") or []) if isinstance(e, dict)]
        if evs:
            candidates.append((str(evs[0].get("year") or ""), str(evs[0].get("event") or ""), False))
            candidates.append((str(evs[-1].get("year") or ""), str(evs[-1].get("event") or ""), True))
    elif st == "flow_diagram":
        if d.get("callout_metric") or d.get("calloutMetric"):
            candidates.append(
                (
                    str(d.get("callout_metric") or d.get("calloutMetric")),
                    str(d.get("diagram_title") or d.get("prop_title") or d.get("propTitle") or ""),
                    True,
                )
            )
        steps = [s for s in (d.get("steps") or []) if isinstance(s, dict)]
        step_order = (steps[0], steps[-1], steps[1]) if (len(steps) >= 3 and candidates) else tuple(steps[:3])
        for s in step_order:
            title_txt = str(s.get("title") or "").strip()
            detail_txt = str(s.get("detail") or "").strip()
            if title_txt:
                candidates.append((title_txt, detail_txt, False))
    elif st == "callout_card":
        if d.get("callout_metric") or d.get("calloutMetric"):
            candidates.append(
                (
                    str(d.get("callout_metric") or d.get("calloutMetric")),
                    str(d.get("badge") or ""),
                    True,
                )
            )
        if d.get("badge"):
            candidates.append((str(d.get("badge")), str(d.get("highlight_phrase") or ""), False))
        if d.get("highlight_phrase"):
            candidates.append((str(d.get("highlight_phrase")), str(d.get("headline") or ""), True))
    elif st == "quote_highlight":
        if d.get("callout_metric") or d.get("calloutMetric"):
            candidates.append(
                (
                    str(d.get("callout_metric") or d.get("calloutMetric")),
                    str(d.get("attribution") or "SOURCE"),
                    True,
                )
            )
        if d.get("attribution"):
            candidates.append((str(d.get("attribution")), "CITED DATA", False))
    elif st == "loop_closer":
        metric = str(d.get("callout_metric") or d.get("calloutMetric") or d.get("prop_metric") or d.get("propMetric") or "").strip()
        takeaway = str(d.get("takeaway_label") or d.get("prop_title") or d.get("propTitle") or "").strip()
        loop_cue = re.sub(r"\s*->\s*$", "", str(d.get("loop_prompt") or "")).strip()
        sublabel = str(d.get("prop_sublabel") or d.get("propSublabel") or "").strip()
        if metric:
            candidates.append((metric, "THE PAYOFF", True))
        if takeaway:
            candidates.append((takeaway, loop_cue if len(loop_cue) <= 24 else sublabel, False))

    if d.get("prop_metric") or d.get("propMetric"):
        candidates.append((str(d.get("prop_metric") or d.get("propMetric")), str(d.get("prop_title") or d.get("propTitle") or ""), True))
    raw_items = d.get("prop_items") or d.get("propItems") or []
    if isinstance(raw_items, list):
        for it in raw_items[:3]:
            if isinstance(it, dict) and it.get("value"):
                candidates.append((str(it.get("value")), str(it.get("label") or ""), bool(it.get("highlight"))))
    if d.get("callout_metric") or d.get("calloutMetric"):
        candidates.append((str(d.get("callout_metric") or d.get("calloutMetric")), str(d.get("prop_sublabel") or d.get("propSublabel") or ""), True))
    if st != "loop_closer" and (d.get("prop_sublabel") or d.get("propSublabel")):
        candidates.append((str(d.get("prop_sublabel") or d.get("propSublabel")), "", False))

    for m in _METRIC_TOKEN_RE.findall(narration or ""):
        tok = m.strip()
        if tok and any(ch.isdigit() for ch in tok):
            candidates.append((tok, "CHECK MATH", False))

    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for raw_text, raw_sub, hl in candidates:
        text = _clip_ui_text(_strip_dashes(raw_text), 18)
        if not text:
            continue
        key = text.lower()
        if key in seen:
            continue
        seen.add(key)
        subtext = _clip_ui_text(_strip_dashes(raw_sub), 24) if raw_sub else None
        tone, kind = _classify_popup_style(text, subtext or "", highlight=hl)
        out.append(WorldPopupSpec(text=text, subtext=subtext or None, tone=tone, kind=kind).model_dump())
        if len(out) >= 3:
            break

    if len(out) < 2:
        fallback_by_type: dict[str, tuple[str, str]] = {
            "hook_split": ("KEY GAP", "COMPARE BOTH"),
            "receipt_breakdown": ("LINE ITEM", "CHECK RECEIPT"),
            "dollar_split": ("DOLLAR CUT", "SEE THE SPLIT"),
            "bar_chart": ("TOP BAR", "COMPARE TOTALS"),
            "line_chart": ("TREND LINE", "TRACK SHIFT"),
            "stat_counter": ("KEY STAT", "VERIFY NUMBER"),
            "dot_grid": ("FULL SHARE", "CHECK COUNT"),
            "comparison_table": ("GAP CHECK", "SIDE BY SIDE"),
            "document_zoom": ("FILING NOTE", "FINE PRINT"),
            "timeline_stack": ("MILESTONE", "DATE TRACE"),
            "flow_diagram": ("KEY STEP", "TRACE THE FLOW"),
            "callout_card": ("TWIST NOTE", "CHECK DETAIL"),
            "quote_highlight": ("CITED FACT", "READ SOURCE"),
            "loop_closer": ("TAKEAWAY", "FOLLOW THE MATH"),
        }
        fb_default_text, fb_default_sub = fallback_by_type.get(st, ("KEY PROOF", "TRACE THE MATH"))
        raw_fallback = (
            d.get("prop_title")
            or d.get("propTitle")
            or d.get("diagram_title")
            or d.get("takeaway_label")
            or d.get("headline")
            or d.get("badge")
            or d.get("attribution")
            or fb_default_text
        )
        fallback_lbl = _clip_ui_text(_strip_dashes(raw_fallback), 18) or fb_default_text
        if fallback_lbl.lower() not in seen:
            out.append(WorldPopupSpec(text=fallback_lbl, subtext=fb_default_sub, tone="info", kind="pill").model_dump())
    return out[:3]


def _resolve_counterparty_role(
    *,
    title: str = "",
    topic_slug: str = "",
    sub_niche: str = "consumer_economics",
    narration: str = "",
    explicit_role: str | None = None,
) -> str:
    """Resolve a topic-authentic supporting actor role for counter confrontations & climaxes."""
    if explicit_role and explicit_role in _VALID_COUNTERPARTY_ROLES and explicit_role != "none":
        return explicit_role
    nar_blob = f" {narration or ''} ".lower()
    topic_blob = f" {title or ''} {(topic_slug or '').replace('-', ' ')} ".lower()
    for blob in (nar_blob, topic_blob):
        if any(_has_keyword(blob, kw) for kw in ("friend", "buddy", "neighbor", "roommate", "coworker", "behind you", "other buyer", "next shopper")):
            return "friend"
        if any(_has_keyword(blob, kw) for kw in ("doctor", "clinic", "hospital", "pharmacy", "pharmacist", "pharma", "ozempic", "insulin", "prescription", "medical", "er bill", "copay", "deductible")):
            return "doctor"
        if any(_has_keyword(blob, kw) for kw in ("irs", "tax", "treasury", "ftc", "sec", "doj", "audit", "official", "regulator", "court", "judge", "tsa", "customs", "lawyer", "attorney")):
            return "official"
        if any(_has_keyword(blob, kw) for kw in ("cashier", "clerk", "register", "checkout", "barista", "store", "grocery", "supermarket", "costco", "target", "walmart", "starbucks", "mcdonald", "drive-thru", "kiosk", "gate", "dealer", "ticket")):
            return "clerk"
        if any(_has_keyword(blob, kw) for kw in ("bank", "banker", "issuing bank", "visa", "mastercard", "amex", "chase", "credit card", "loan", "mortgage", "401k", "roth", "ira", "bond", "hedge fund", "wall street", "insurance")):
            return "banker"
        if any(_has_keyword(blob, kw) for kw in ("ceo", "executive", "boardroom", "nvidia", "openai", "apple", "microsoft", "google", "meta", "netflix", "amazon", "airline", "boeing", "tesla", "corporation", "corporate", "data center")):
            return "executive"
    niche = (sub_niche or "").strip().lower()
    if niche in {"fintech_and_cards"}:
        return "banker"
    if niche in {"us_business_money", "ai_business_models", "big_tech_money", "ai_architecture", "internet_infrastructure", "chip_hardware"}:
        return "executive"
    return "clerk"


def _resolve_pov_action(
    *,
    scene_type: str,
    narration: str = "",
    title: str = "",
    topic_slug: str = "",
    explicit_action: str | None = None,
) -> str:
    """Resolve a topic-grounded first-person POV hand action."""
    if explicit_action and explicit_action in _VALID_POV_ACTION_KINDS and explicit_action != "none":
        return explicit_action
    blob = f" {narration or ''} {title or ''} {(topic_slug or '').replace('-', ' ')} ".lower()
    if any(_has_keyword(blob, kw) for kw in ("notebook", "ledger", "check the split", "tally", "write", "math", "audit", "calculate")):
        return "write_ledger"
    if any(_has_keyword(blob, kw) for kw in ("calendar", "month", "months", "year", "annual", "renew", "auto-renew", "deadline", "schedule", "every day")):
        return "circle_calendar"
    if any(_has_keyword(blob, kw) for kw in ("invoice", "statement", "filing", "10-k", "ftc", "sec", "notice", "ruling", "contract", "receipt", "bill", "copay")):
        return "hold_invoice"
    if any(_has_keyword(blob, kw) for kw in ("cash", "dollar", "dollars", "bills", "hundred", "twenty", "coins", "paper money", "payout", "refund")):
        return "count_cash"
    if any(_has_keyword(blob, kw) for kw in ("tap", "phone", "app", "toggle", "cancel", "subscription", "online", "mobile", "click")):
        return "tap_phone"
    if any(_has_keyword(blob, kw) for kw in ("card", "swipe", "insert", "chip", "terminal", "checkout", "visa", "mastercard")):
        return "insert_card"
    by_scene = {
        "receipt_breakdown": "hold_invoice",
        "dollar_split": "count_cash",
        "timeline_stack": "circle_calendar",
        "document_zoom": "hold_invoice",
        "quote_highlight": "hold_invoice",
        "bar_chart": "write_ledger",
        "line_chart": "write_ledger",
        "comparison_table": "write_ledger",
        "dot_grid": "write_ledger",
        "hook_split": "insert_card",
    }
    return by_scene.get((scene_type or "").strip().lower(), "count_cash")


def _select_actor_pose(
    *,
    story_shot_mode: str,
    scene_index: int,
    is_opener: bool,
    is_closer: bool,
    narration: str,
    pov_action: str,
    explicit_pose: str | None,
    prev_pose: str | None,
) -> str:
    """Pick an expressive ActorPose matching story beat, action verbs, and shot mode."""
    if explicit_pose and explicit_pose in _VALID_ACTOR_POSES:
        if explicit_pose != prev_pose or is_opener or is_closer:
            return explicit_pose
    low = (narration or "").lower()
    if is_closer:
        if any(tok in low for tok in ("free ", "wins", "reward", "celebrate", "bonus", "saved")):
            return "celebrate"
        if any(tok in low for tok in ("points", "points to", "board", "total", "receipt", "explains")):
            return "point_at_board" if prev_pose != "point_at_board" else "shock_recoil"
        if any(tok in low for tok in ("stuck", "drained", "exhausted", "trapped", "decade")):
            return "slump_exhausted"
        return "shock_recoil"
    if is_opener:
        if any(tok in low for tok in ("walk", "enter", "step into")):
            return "walk_in"
        if any(tok in low for tok in ("slam", "drop", "throw", "bang")):
            return "slam_prop"
        return "hand_over_prop"
    if story_shot_mode == "pov_hands_closeup":
        pov_map = {
            "count_cash": "count_cash_hands",
            "write_ledger": "write_notebook",
            "insert_card": "tap_keypad",
            "tap_phone": "tap_keypad",
            "circle_calendar": "write_notebook",
            "hold_invoice": "hand_over_prop",
        }
        return pov_map.get(pov_action, "count_cash_hands")
    if story_shot_mode == "over_shoulder_counter":
        if scene_index <= 2:
            cand = "scratch_chin_think"
        elif any(tok in low for tok in ("shock", "pocket", "twice", "extra", "steals", "jumps")):
            cand = "shock_recoil"
        elif any(tok in low for tok in ("points", "check", "look", "shows")):
            cand = "point_at_board"
        else:
            cand = "scratch_chin_think" if prev_pose != "scratch_chin_think" else "shock_recoil"
        return cand
    if story_shot_mode == "xray_mechanism_cutaway":
        return "point_at_board"
    if story_shot_mode == "overhead_map_sweep":
        return "point_at_board" if prev_pose != "point_at_board" else "scratch_chin_think"
    fallback_seq = ("hand_over_prop", "scratch_chin_think", "point_at_board", "walk_in", "stand_idle")
    return next((p for p in fallback_seq if p != prev_pose), "stand_idle")


def _assign_story_blocking(
    *,
    scene_index: int,
    total_scenes: int,
    scene_type: str,
    narration: str,
    data: dict[str, Any],
    title: str = "",
    topic_slug: str = "",
    sub_niche: str = "consumer_economics",
    sfx: str = "",
    prev_story_shot_mode: str | None = None,
    prev_actor_pose: str | None = None,
    explicit_story_shot_mode: str | None = None,
    explicit_actor_pose: str | None = None,
    explicit_counterparty_role: str | None = None,
    explicit_pov_action: str | None = None,
    explicit_show_character: bool | None = None,
    explicit_world_popups: Any = None,
) -> dict[str, Any]:
    """Deterministically block shot mode, character visibility, pose, counterparty, POV hands, and popups."""
    is_opener = scene_index == 0
    is_closer = total_scenes > 1 and scene_index == total_scenes - 1

    clean_explicit_mode = (
        explicit_story_shot_mode
        if explicit_story_shot_mode in _VALID_STORY_SHOT_MODES
        else None
    )
    if clean_explicit_mode is not None and not (
        clean_explicit_mode == prev_story_shot_mode
        and (clean_explicit_mode == "pov_hands_closeup" or total_scenes > 2)
    ):
        shot_mode = clean_explicit_mode
    elif is_opener:
        shot_mode = "full_world_action"
    elif is_closer:
        shot_mode = "climax_reveal_push"
    elif scene_index == 1:
        shot_mode = (
            "over_shoulder_counter"
            if total_scenes >= 6
            else ("xray_mechanism_cutaway" if prev_story_shot_mode != "xray_mechanism_cutaway" else "over_shoulder_counter")
        )
    elif scene_index == 2:
        shot_mode = (
            "xray_mechanism_cutaway"
            if prev_story_shot_mode != "xray_mechanism_cutaway"
            else "pov_hands_closeup"
        )
    else:
        spine_order = _STORY_MIDDLE_CYCLE
        start = (scene_index - 3) % len(spine_order)
        shot_mode = next(
            (
                spine_order[(start + offset) % len(spine_order)]
                for offset in range(len(spine_order))
                if spine_order[(start + offset) % len(spine_order)] != prev_story_shot_mode
                and not (
                    prev_story_shot_mode == "pov_hands_closeup"
                    and spine_order[(start + offset) % len(spine_order)] == "pov_hands_closeup"
                )
            ),
            "overhead_map_sweep",
        )

    if shot_mode in {"full_world_action", "over_shoulder_counter", "climax_reveal_push"}:
        show_character = True
    elif shot_mode == "pov_hands_closeup":
        show_character = False
    else:
        show_character = bool(explicit_show_character) if isinstance(explicit_show_character, bool) else False

    pov_action = (
        _resolve_pov_action(
            scene_type=scene_type,
            narration=narration,
            title=title,
            topic_slug=topic_slug,
            explicit_action=explicit_pov_action,
        )
        if shot_mode == "pov_hands_closeup"
        else "none"
    )

    actor_pose = _select_actor_pose(
        story_shot_mode=shot_mode,
        scene_index=scene_index,
        is_opener=is_opener,
        is_closer=is_closer,
        narration=narration,
        pov_action=pov_action,
        explicit_pose=explicit_actor_pose,
        prev_pose=prev_actor_pose,
    )

    explicit_cp = (
        explicit_counterparty_role
        if explicit_counterparty_role in _VALID_COUNTERPARTY_ROLES
        else None
    )
    nar_has_counterparty = any(
        _has_keyword(f" {narration or ''} ".lower(), kw)
        for kw in ("cashier", "clerk", "banker", "doctor", "official", "friend", "buyer behind", "executive", "teller", "barista", "agent")
    )
    if shot_mode in {"over_shoulder_counter", "climax_reveal_push"}:
        counterparty_role = _resolve_counterparty_role(
            title=title,
            topic_slug=topic_slug,
            sub_niche=sub_niche,
            narration=narration,
            explicit_role=explicit_cp,
        )
    elif shot_mode == "full_world_action" and (explicit_cp not in (None, "none") or nar_has_counterparty):
        counterparty_role = _resolve_counterparty_role(
            title=title,
            topic_slug=topic_slug,
            sub_niche=sub_niche,
            narration=narration,
            explicit_role=explicit_cp,
        )
    elif explicit_cp not in (None, "none") and shot_mode != "pov_hands_closeup":
        counterparty_role = explicit_cp
    else:
        counterparty_role = "none"

    world_popups = _sanitize_world_popups(explicit_world_popups)
    if not world_popups:
        world_popups = _synthesize_world_popups(data, scene_type=scene_type, narration=narration)

    return {
        "story_shot_mode": shot_mode,
        "actor_pose": actor_pose,
        "counterparty_role": counterparty_role,
        "pov_action": pov_action,
        "show_character": show_character,
        "world_popups": world_popups,
    }


def _assign_scene_visual_diversity(
    scenes: list[dict[str, Any]],
    *,
    primary_rig: str,
    primary_env: str,
    primary_cutaway: str,
    title: str = "",
    topic_slug: str = "",
    sub_niche: str = "consumer_economics",
    primary_lighting_mood: str = "",
    outfit_hex: str = "",
) -> list[dict[str, Any]]:
    """Choreograph unique topic-coherent 3D rigs, sets, moods, cutaways, transitions, props, and foley."""
    total = len(scenes)
    if total == 0:
        return scenes

    raw_pool = list(resolve_topic_rig_pool(title=title, slug=topic_slug, sub_niche=sub_niche))
    is_evergreen = (topic_slug or "").strip().lower() in _ZACKD_EVERGREEN_SPECS
    if primary_rig in _ZACKD_ALL_RIGS and (
        primary_rig == "custom_diorama" or primary_rig in raw_pool or is_evergreen or not (title or topic_slug)
    ):
        resolved_primary_rig = primary_rig
    else:
        resolved_primary_rig = raw_pool[0] if raw_pool else "receipt_printer"

    topic_pool: list[str] = [resolved_primary_rig]
    for cand in raw_pool:
        if cand not in topic_pool:
            topic_pool.append(cand)

    custom_env_rotation: tuple[str, ...] | None = (
        resolve_topic_env_rotation(title, topic_slug, sub_niche, resolved_primary_rig)
        if resolved_primary_rig == "custom_diorama"
        else None
    )
    if custom_env_rotation is not None:
        if primary_env in custom_env_rotation and (
            primary_env != "bank_vault_desk" or custom_env_rotation[0] == "bank_vault_desk"
        ):
            resolved_primary_env = primary_env
        else:
            resolved_primary_env = custom_env_rotation[0]
    else:
        resolved_primary_env = (
            primary_env
            if primary_env in _ZACKD_ALL_ENVIRONMENTS
            else resolve_default_environment(resolved_primary_rig)  # type: ignore[arg-type]
        )
    resolved_primary_cutaway = (
        primary_cutaway if primary_cutaway in _ZACKD_VALID_CUTAWAYS else _ZACKD_CUTAWAY_ROTATION[0]
    )
    resolved_primary_mood = (
        primary_lighting_mood
        if primary_lighting_mood in _ZACKD_VALID_LIGHTING_MOODS
        else _ZACKD_DEFAULT_MOOD_BY_ENV.get(resolved_primary_env, "warm_retail")
    )
    resolved_outfit = (
        outfit_hex if (outfit_hex and _HEX_COLOR_RE.match(outfit_hex)) else pick_topic_outfit_hex(topic_slug or title or resolved_primary_rig)
    )
    base_cutaway_idx = _ZACKD_CUTAWAY_ROTATION.index(resolved_primary_cutaway)
    forbid_hard_match = (
        sum(
            1
            for s in scenes
            if str(s.get("transition_in") or "").strip().lower() == "hard_match"
        )
        > 1
    )

    used_counts: dict[str, int] = {}
    last_used_idx: dict[str, int] = {}
    used_hero_parts: set[str] = set()
    middle_env_counts: dict[str, int] = {}
    mood_counts: dict[str, int] = {}
    cutaway_counts: dict[str, int] = {}
    used_hard_match = 0
    prev_rig: str | None = None
    prev_env: str | None = None
    prev_framing: str | None = None
    prev_mood: str | None = None
    prev_cutaway: str | None = None
    prev_trans: str | None = None
    prev_layout: str | None = None
    prev_surface: str | None = None
    prev_backdrop: str | None = None
    prev_story_shot_mode: str | None = None
    prev_actor_pose: str | None = None

    for idx, sc in enumerate(scenes):
        raw_rig = str(sc.get("visual_rig") or "").strip().lower()
        explicit_rig = raw_rig if raw_rig in _ZACKD_ALL_RIGS else None
        raw_env = str(sc.get("environment_id") or "").strip().lower()
        explicit_env = raw_env if raw_env in _ZACKD_ALL_ENVIRONMENTS else None
        raw_cutaway = str(sc.get("cutaway_style") or "").strip().lower()
        explicit_cutaway = raw_cutaway if raw_cutaway in _ZACKD_VALID_CUTAWAYS else None
        raw_mood = str(sc.get("lighting_mood") or "").strip().lower()
        explicit_mood = raw_mood if raw_mood in _ZACKD_VALID_LIGHTING_MOODS else None
        raw_framing = str(sc.get("camera_framing") or "").strip().lower()
        explicit_framing = raw_framing if raw_framing in _ZACKD_VALID_CAMERA_FRAMINGS else None
        raw_trans = str(sc.get("transition_in") or "").strip().lower()
        explicit_trans = raw_trans if raw_trans in _ZACKD_VALID_TRANSITION_KINDS else None
        raw_char_mood = str(sc.get("character_mood") or "").strip().lower()
        explicit_char_mood = raw_char_mood if raw_char_mood in _ZACKD_VALID_CHARACTER_MOODS else None
        raw_char_prop = str(sc.get("character_prop") or "").strip().lower()
        explicit_char_prop = raw_char_prop if raw_char_prop in _ZACKD_VALID_CHARACTER_PROPS else None
        raw_outfit = str(sc.get("character_outfit_hex") or "").strip()
        explicit_outfit = raw_outfit if _HEX_COLOR_RE.match(raw_outfit) else None

        is_opener = idx == 0
        is_closer = total > 1 and idx == total - 1
        wants_custom = (
            explicit_rig == "custom_diorama"
            or (explicit_rig is None and isinstance(sc.get("custom_3d_scene"), dict))
            or (explicit_rig is None and resolved_primary_rig == "custom_diorama")
        )
        if wants_custom:
            rig = "custom_diorama"
        else:
            relevant_explicit_rig = (
                explicit_rig if (explicit_rig is not None and (explicit_rig in topic_pool or not (title or topic_slug))) else None
            )
            if is_opener:
                rig = relevant_explicit_rig or resolved_primary_rig
            else:
                rig = _select_choreographed_rig(
                    explicit_rig=relevant_explicit_rig,
                    topic_pool=topic_pool,
                    used_counts=used_counts,
                    last_used_idx=last_used_idx,
                    prev_rig=prev_rig,
                    scene_index=idx,
                    total_scenes=total,
                    avoid_rig=resolved_primary_rig if (is_closer and len(topic_pool) > 2) else None,
                )

        reused_rig = (rig != "custom_diorama") and (used_counts.get(rig, 0) > 0)
        sc["visual_rig"] = rig
        if rig != "custom_diorama":
            used_counts[rig] = used_counts.get(rig, 0) + 1
            last_used_idx[rig] = idx

        sc_env_rotation = (
            custom_env_rotation or resolve_topic_env_rotation(title, topic_slug, sub_niche, rig)
            if rig == "custom_diorama"
            else None
        )
        sc_env = _select_distinct_environment(
            explicit_env=explicit_env,
            rig=rig,
            primary_env=resolved_primary_env,
            prev_env=prev_env,
            middle_env_counts=middle_env_counts,
            scene_index=idx,
            total_scenes=total,
            is_opener=is_opener,
            is_closer=is_closer,
            env_rotation=sc_env_rotation,
        )
        sc["environment_id"] = sc_env
        if not is_opener and not is_closer:
            middle_env_counts[sc_env] = middle_env_counts.get(sc_env, 0) + 1

        sc_framing = _pick_scene_framing(
            scene_index=idx,
            is_opener=is_opener,
            is_closer=is_closer,
            rig=rig,
            prev_rig=prev_rig,
            prev_framing=prev_framing,
            explicit_framing=explicit_framing,
        )
        sc["camera_framing"] = sc_framing

        sc_mood = _select_distinct_mood(
            explicit_mood=explicit_mood,
            env_id=sc_env,
            primary_mood=resolved_primary_mood,
            prev_mood=prev_mood,
            mood_counts=mood_counts,
            scene_index=idx,
            total_scenes=total,
            is_opener=is_opener,
            is_closer=is_closer,
        )
        sc["lighting_mood"] = sc_mood
        if not is_closer:
            mood_counts[sc_mood] = mood_counts.get(sc_mood, 0) + 1

        sc_cutaway = _select_varied_cutaway(
            explicit_cutaway=explicit_cutaway,
            primary_cutaway=resolved_primary_cutaway,
            prev_cutaway=prev_cutaway,
            cutaway_counts=cutaway_counts,
            scene_index=idx,
            base_cutaway_idx=base_cutaway_idx,
        )
        sc["cutaway_style"] = sc_cutaway
        cutaway_counts[sc_cutaway] = cutaway_counts.get(sc_cutaway, 0) + 1

        raw_variant = _clip_ui_text(_strip_dashes(sc.get("prop_variant") or ""), 24).lower()
        if raw_variant:
            sc["prop_variant"] = raw_variant
        elif is_opener:
            sc["prop_variant"] = "opening_bill"
        elif is_closer:
            sc["prop_variant"] = "loop_aftermath"
        else:
            base_var = _ZACKD_BEAT_PROP_VARIANTS[idx % len(_ZACKD_BEAT_PROP_VARIANTS)]
            sc["prop_variant"] = f"{base_var}_{used_counts[rig]}" if reused_rig else base_var

        derived_props = synthesize_scene_prop_fields(str(sc.get("scene_type") or ""), sc)
        for p_key in ("prop_title", "prop_metric", "prop_sublabel"):
            curr_val = _clip_ui_text(_strip_dashes(sc.get(p_key) or ""), 28 if p_key == "prop_sublabel" else (24 if p_key == "prop_title" else 16))
            final_val = curr_val or derived_props.get(p_key)
            if final_val:
                sc[p_key] = final_val
        curr_items = sc.get("prop_items")
        cleaned_items: list[dict[str, Any]] = []
        if isinstance(curr_items, list):
            for item in curr_items[:4]:
                if isinstance(item, dict):
                    ci = _clean_prop_item(item.get("label"), item.get("value"), bool(item.get("highlight")))
                    if ci is not None:
                        cleaned_items.append(ci)
        if cleaned_items:
            sc["prop_items"] = cleaned_items
        elif derived_props.get("prop_items"):
            sc["prop_items"] = derived_props["prop_items"]

        if rig == "custom_diorama" or isinstance(sc.get("custom_3d_scene"), dict):
            built_3d = synthesize_custom_3d_scene(
                title=title,
                topic_slug=topic_slug,
                sub_niche=sub_niche,
                scene_type=str(sc.get("scene_type") or "stat_counter"),
                narration=str(sc.get("narration") or ""),
                data=sc,
                scene_index=idx,
                total_scenes=total,
                existing=sc.get("custom_3d_scene"),
                used_hero_parts=used_hero_parts,
                prev_layout=prev_layout,
                prev_surface=prev_surface,
                prev_backdrop=prev_backdrop,
            )
            sc["custom_3d_scene"] = built_3d
            hero_part = built_3d["parts"][0]["part"]
            used_hero_parts.add(hero_part)
            prev_layout = built_3d["layout"]
            prev_surface = built_3d["surfaceFinish"]
            prev_backdrop = built_3d["backdropStyle"]

        blocking = _assign_story_blocking(
            scene_index=idx,
            total_scenes=total,
            scene_type=str(sc.get("scene_type") or ""),
            narration=str(sc.get("narration") or ""),
            data=sc,
            title=title,
            topic_slug=topic_slug,
            sub_niche=sub_niche,
            sfx=str(sc.get("sfx") or ""),
            prev_story_shot_mode=prev_story_shot_mode,
            prev_actor_pose=prev_actor_pose,
            explicit_story_shot_mode=str(sc.get("story_shot_mode") or "").strip().lower() or None,
            explicit_actor_pose=str(sc.get("actor_pose") or "").strip().lower() or None,
            explicit_counterparty_role=str(sc.get("counterparty_role") or "").strip().lower() or None,
            explicit_pov_action=str(sc.get("pov_action") or "").strip().lower() or None,
            explicit_show_character=sc["show_character"] if isinstance(sc.get("show_character"), bool) else None,
            explicit_world_popups=sc.get("world_popups"),
        )
        sc["story_shot_mode"] = blocking["story_shot_mode"]
        sc["actor_pose"] = blocking["actor_pose"]
        sc["counterparty_role"] = blocking["counterparty_role"]
        sc["pov_action"] = blocking["pov_action"]
        sc["show_character"] = blocking["show_character"]
        sc["world_popups"] = blocking["world_popups"]
        sc["character_mood"] = explicit_char_mood or (
            "shock"
            if (is_closer or blocking["actor_pose"] == "shock_recoil")
            else ("skeptical" if blocking["actor_pose"] == "scratch_chin_think" else ("worried" if idx == 1 else "neutral"))
        )
        sc["character_prop"] = explicit_char_prop or _ZACKD_RIG_CHAR_PROPS.get(rig, "receipt")
        sc["character_outfit_hex"] = explicit_outfit or resolved_outfit

        sc_trans = _select_kinetic_transition(
            explicit_trans=explicit_trans,
            prev_trans=prev_trans,
            scene_index=idx,
            forbid_hard_match=forbid_hard_match,
            used_hard_match=used_hard_match,
        )
        sc["transition_in"] = sc_trans
        if sc_trans == "hard_match":
            used_hard_match += 1

        if not is_opener and not is_closer:
            curr_sfx = str(sc.get("sfx") or "").strip().lower()
            if curr_sfx in {"", "whoosh"}:
                sc["sfx"] = "xray_scan" if idx == 1 else _ZACKD_RIG_FOLEY.get(rig, "coin_clink")

        prev_rig = rig
        prev_env = sc_env
        prev_framing = sc_framing
        prev_mood = sc_mood
        prev_cutaway = sc_cutaway
        prev_trans = sc_trans
        prev_story_shot_mode = blocking["story_shot_mode"]
        prev_actor_pose = blocking["actor_pose"]

    return scenes


_DOMAIN_SPECIALIST_RIGS: frozenset[str] = frozenset(
    {
        "tax_match_vault",
        "housing_deed_model",
        "utility_grid_meter",
        "vehicle_dealer_lift",
    }
)


def _resolve_zackd_fields(
    raw_mode: str | None,
    raw_rig: str | None,
    raw_focus: str | None,
    *,
    raw_env: str | None = None,
    raw_cutaway: str | None = None,
    raw_lighting_mood: str | None = None,
    raw_outfit_hex: str | None = None,
    title: str,
    topic_slug: str = "",
    sub_niche: str = "consumer_economics",
    hook_style: str = "hidden_mechanism",
) -> dict[str, str]:
    """Clamp optional LLM Zack D 3D visual fields cleanly through topic-coherent rig pools."""
    fallback = resolve_zackd_visual_spec(
        title=title,
        slug=topic_slug,
        sub_niche=sub_niche,
        hook_style=hook_style,
    )
    topic_pool = resolve_topic_rig_pool(title=title, slug=topic_slug, sub_niche=sub_niche)
    is_evergreen = (topic_slug or "").strip().lower() in _ZACKD_EVERGREEN_SPECS
    cand_mode = (raw_mode or "").strip().lower()
    cand_rig = (raw_rig or "").strip().lower()
    cand_env = (raw_env or "").strip().lower()
    cand_cutaway = (raw_cutaway or "").strip().lower()
    cand_mood = (raw_lighting_mood or "").strip().lower()
    cand_outfit = (raw_outfit_hex or "").strip()
    cand_focus = _strip_dashes(raw_focus or "")[:64]

    if cand_rig in _ZACKD_ALL_RIGS and (
        cand_rig == "custom_diorama" or cand_rig in topic_pool or is_evergreen or not (title or topic_slug)
    ):
        rig = cand_rig
    elif fallback["visual_rig"] in topic_pool or is_evergreen:
        rig = fallback["visual_rig"]
    else:
        rig = topic_pool[0] if topic_pool else fallback["visual_rig"]

    if rig == "custom_diorama":
        env_rotation = resolve_topic_env_rotation(title, topic_slug, sub_niche, rig)
        if cand_env in env_rotation and (
            cand_env != "bank_vault_desk" or env_rotation[0] == "bank_vault_desk"
        ):
            resolved_env = cand_env
        else:
            resolved_env = env_rotation[0]
    else:
        default_env = (
            fallback.get("environment_id")
            if rig == fallback["visual_rig"] and fallback.get("environment_id") in _ZACKD_ALL_ENVIRONMENTS
            else resolve_default_environment(rig)  # type: ignore[arg-type]
        )
        rerouted_or_specialist = (cand_rig != rig) or (rig in _DOMAIN_SPECIALIST_RIGS)
        if rerouted_or_specialist and cand_env != default_env:
            resolved_env = default_env
        elif cand_env in _ZACKD_ALL_ENVIRONMENTS:
            resolved_env = cand_env
        else:
            resolved_env = default_env
    resolved_mood = (
        cand_mood
        if cand_mood in _ZACKD_VALID_LIGHTING_MOODS
        else _ZACKD_DEFAULT_MOOD_BY_ENV.get(resolved_env, "warm_retail")
    )
    resolved_outfit = (
        cand_outfit if _HEX_COLOR_RE.match(cand_outfit) else pick_topic_outfit_hex(topic_slug or title or rig)
    )
    return {
        "visual_mode": cand_mode if cand_mode in _ZACKD_VALID_MODES else fallback["visual_mode"],
        "visual_rig": rig,
        "environment_id": resolved_env,
        "cutaway_style": cand_cutaway if cand_cutaway in _ZACKD_VALID_CUTAWAYS else fallback.get("cutaway_style", "cross_section"),
        "lighting_mood": resolved_mood,
        "character_outfit_hex": resolved_outfit,
        "xray_focus": cand_focus or fallback["xray_focus"],
    }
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
DRY_HOOK_OPENER_PATTERNS = [
    r"^\s*(?:in\s+the\s+u\.?s\.?|in\s+america|every\s+year|many\s+companies|most\s+retailers)\b",
    r"^\s*(?:this\s+is\s+(?:how|why)|here'?s\s+how\s+[a-z]+\s+works)\b",
]


def _hook_echo_ratio(headline: str, narration: str) -> float:
    """Measure keyword overlap between Frame 0 headline and spoken narration."""
    stop = {
        "the", "a", "an", "is", "are", "to", "of", "in", "for", "on",
        "your", "you", "this", "that", "why", "how", "and", "with", "cost",
    }
    h_toks = {w for w in re.findall(r"[a-z0-9]+", headline.lower()) if w not in stop and len(w) > 2}
    n_toks = {w for w in re.findall(r"[a-z0-9]+", narration.lower()) if w not in stop and len(w) > 2}
    if len(h_toks) < 2:
        return 0.0
    return len(h_toks & n_toks) / len(h_toks)

AI_SLOP_PATTERNS = [
    r"\bexamining\s+(?:a\s+)?simple\b",
    r"\bdemonstrates\s+how\b",
    r"\bfrequently\s+observe\b",
    r"\bcommand\s+astonishing\b",
    r"\bnegligible\s+additional\b",
    r"\bscales\s+seamlessly\b",
    r"\bdelve(?:s|d)?\s+into\b",
    r"\bit\s+is\s+worth\s+noting\b",
    r"\bin\s+conclusion\b",
    r"\bunderscores\s+(?:the\s+)?importance\b",
    r"\bpivotal\s+role\b",
    r"\btapestry\s+of\b",
]

LEAKY_TRANSITION_PATTERNS = [
    r"^\s*(?:so\s+)?anyway,\s+the\s+next\b",
    r"^\s*moving\s+on\s+to\b",
    r"^\s*(?:another|the\s+next)\s+(?:thing|point|factor)\s+(?:is|to\s+consider)\b",
    r"^\s*let'?s\s+(?:also\s+)?look\s+at\b",
    r"^\s*in\s+summary\b",
]

STORY_LOOP_TAG_RE = re.compile(
    r"\[(?:STAKES|BIG QUESTION|HEAD FAKE|RE-?HOOK|CALLBACK(?: PLANT)?|PAYOFF)\]",
    flags=re.IGNORECASE,
)

VAGUE_ATTRIBUTION_RE = re.compile(
    r"^(?:leading\s+)?(?:financial\s+analysts|industry\s+(?:experts|observers)|market\s+analysts|many\s+experts|analysts|experts)\b",
    flags=re.IGNORECASE,
)

CONTRACTION_RE = re.compile(
    r"\b(?:you're|we're|they're|it's|that's|here's|what's|there's|isn't|aren't|wasn't|weren't|"
    r"don't|doesn't|didn't|won't|can't|couldn't|shouldn't|wouldn't|you'll|we'll|they'll|you've|we've)\b",
    flags=re.IGNORECASE,
)


def shared_scene_quality_issues(scenes: list[Any], *, full_text: str) -> list[str]:
    """Deterministic checks shared by Shorts and Long-Form scripts (YMYL, AI slop, math, quotes)."""
    issues: list[str] = []
    for pattern in BANNED_YMYL_PATTERNS:
        if re.search(pattern, full_text, flags=re.IGNORECASE):
            issues.append(f"Matched restricted YMYL/spam phrase: {pattern}")

    all_narrations = " ".join(str(getattr(s, "narration", "")) for s in scenes)
    if STORY_LOOP_TAG_RE.search(all_narrations):
        issues.append(
            "Spoken narration contains raw bracket labels like [STAKES] or [HEAD FAKE]; strip script annotations from voiceover text."
        )
    for pattern in AI_SLOP_PATTERNS:
        if re.search(pattern, all_narrations, flags=re.IGNORECASE):
            issues.append(
                f"Narration uses textbook AI filler ({pattern}); rewrite in crisp spoken American English."
            )
            break
    for idx, sc in enumerate(scenes):
        sc_nar = str(getattr(sc, "narration", ""))
        for pattern in LEAKY_TRANSITION_PATTERNS:
            if re.search(pattern, sc_nar, flags=re.IGNORECASE):
                issues.append(
                    f"Scene {idx} uses a leaky transition opener ('{sc_nar[:38]}...'); transition straight into a tension re-hook instead."
                )
                break

    for prev, curr in zip(scenes, scenes[1:]):
        if prev.scene_type == curr.scene_type:
            issues.append(
                f"Adjacent scenes repeat scene_type='{curr.scene_type}'; vary visual templates every beat"
            )
            break

    for idx, sc in enumerate(scenes):
        if sc.scene_type == "quote_highlight":
            attr = str(getattr(sc, "attribution", "")).strip()
            if VAGUE_ATTRIBUTION_RE.search(attr):
                issues.append(
                    f"Scene {idx} quote_highlight uses vague attribution '{attr}'; cite a real named source or use callout_card."
                )
        elif sc.scene_type == "dollar_split":
            segments = getattr(sc, "segments", []) or []
            total_pct = sum(float(getattr(seg, "share_pct", 0.0)) for seg in segments)
            if not (94.0 <= total_pct <= 106.0):
                issues.append(
                    f"Scene {idx} dollar_split segments sum to {total_pct:.1f}%, must sum cleanly near 100%."
                )
    return issues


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
    *,
    backup_clients: list[genai.Client] | None = None,
) -> TModel:
    """Call Gemini structured JSON generation with circuit-broken model & key failover."""
    all_clients = [client, *(backup_clients if backup_clients is not None else _BACKUP_CLIENTS_CTX.get())]
    track_circuit = _should_track_gemini_circuit(all_clients)
    now = time.monotonic()

    candidate_models = _candidate_model_chain(primary_model)
    if track_circuit:
        healthy_models = [m for m in candidate_models if _DEAD_GEMINI_MODELS.get(m, 0.0) <= now]
        if healthy_models:
            candidate_models = healthy_models
        elif "gemini-2.5-flash" in candidate_models:
            candidate_models = ["gemini-2.5-flash", *[m for m in candidate_models if m != "gemini-2.5-flash"]]

    last_exc: Exception | None = None
    for m_idx, model_name in enumerate(candidate_models):
        base_clients = all_clients if m_idx == 0 else all_clients[:2]
        if track_circuit:
            live_clients = [
                c for c in base_clients
                if _DEAD_GEMINI_KEY_MODELS.get((_client_key_tag(c) or f"idx:{id(c)}", model_name), 0.0) <= now
            ]
            clients_for_model = live_clients or base_clients[:1]
        else:
            clients_for_model = base_clients

        model_wide_failures = 0
        for k_idx, cli in enumerate(clients_for_model):
            key_tag = _client_key_tag(cli) or f"idx:{id(cli)}"
            try:
                resp = cli.models.generate_content(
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
                code = getattr(exc, "code", None)
                if code not in RETRIABLE_HTTP_CODES:
                    raise
                if code == 404:
                    print(f"[gemini] Model {model_name} unavailable (404); trying fallback model...")
                    if track_circuit:
                        _DEAD_GEMINI_MODELS[model_name] = time.monotonic() + LLM_MODEL_COOLDOWN_SECONDS
                    break
                if code in {403, 429}:
                    print(f"[gemini] Key#{k_idx + 1} model {model_name} hit HTTP {code}; rotating...")
                    if track_circuit:
                        _DEAD_GEMINI_KEY_MODELS[(key_tag, model_name)] = time.monotonic() + LLM_MODEL_COOLDOWN_SECONDS
                    continue
                model_wide_failures += 1
                print(f"[gemini] Key#{k_idx + 1} model {model_name} hit HTTP {code}; rotating...")
                if model_wide_failures >= 2 or model_wide_failures >= len(clients_for_model):
                    if track_circuit:
                        _DEAD_GEMINI_MODELS[model_name] = time.monotonic() + LLM_MODEL_COOLDOWN_SECONDS
                        print(f"[gemini] Tripped circuit breaker for {model_name}; switching model.")
                    break
            except Exception as exc:
                # Catch httpx/httpcore/SSL transport drops and fail over cleanly across keys/models
                err_name = type(exc).__name__
                is_transient = (
                    isinstance(exc, (TimeoutError, OSError))
                    or any(tok in err_name for tok in ("Timeout", "Connect", "Protocol", "Network", "ReadError", "SSL"))
                )
                if not is_transient:
                    raise
                last_exc = exc
                model_wide_failures += 1
                print(f"[gemini] Key#{k_idx + 1} model {model_name} transport error ({err_name}); rotating...")
                if model_wide_failures >= 2 or model_wide_failures >= len(clients_for_model):
                    if track_circuit:
                        _DEAD_GEMINI_MODELS[model_name] = time.monotonic() + LLM_MODEL_COOLDOWN_SECONDS
                        print(f"[gemini] Tripped circuit breaker for {model_name}; switching model.")
                    break
    nvidia_keys = _NVIDIA_KEYS_CTX.get()
    if nvidia_keys and isinstance(contents, str):
        print(f"[gemini] Flash pool exhausted ({type(last_exc).__name__}); failing over to NVIDIA NIM...")
        field_list = ", ".join(schema.model_fields.keys())
        is_longform_schema = schema.__name__ in {"LongFormBlueprintDTO", "GeminiLongFormDTO"}
        is_heavy = is_longform_schema or schema.__name__ == "GeminiBlueprintDTO"
        nim_res = _nvidia_generate_structured(
            nvidia_keys=nvidia_keys,
            primary_model=_NVIDIA_MODEL_CTX.get(),
            system_prompt=(
                "You are a precision JSON generator. Output ONLY a single valid JSON object "
                f"matching fields: {field_list}. No markdown fences."
            ),
            user_prompt=contents,
            schema=schema,
            temperature=max(0.05, min(0.5, temperature)),
            max_tokens=7200 if is_longform_schema else (4800 if is_heavy else 1400),
        )
        if nim_res is not None:
            return nim_res
    assert last_exc is not None
    raise last_exc


def _extract_json_object(
    raw_text: str,
    *,
    expected_keys: set[str] | frozenset[str] | None = None,
) -> dict[str, Any]:
    """Strip optional reasoning/markdown wrappers, repair trailing commas, and parse a JSON object."""
    cleaned = re.sub(r"<think>.*?</think>", "", raw_text or "", flags=re.DOTALL).strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, flags=re.DOTALL)
    candidate = fence.group(1) if fence else cleaned
    start = candidate.find("{")
    end = candidate.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError("No JSON object found in NVIDIA NIM response")
    raw_slice = candidate[start : end + 1]
    try:
        parsed = json.loads(raw_slice)
    except json.JSONDecodeError:
        repaired = re.sub(r",\s*([}\]])", r"\1", raw_slice)
        parsed = json.loads(repaired)
    if not isinstance(parsed, dict):
        raise ValueError("Expected JSON object")
    if len(parsed) == 1:
        only_key, only_val = next(iter(parsed.items()))
        if isinstance(only_val, dict):
            key_low = only_key.lower()
            if expected_keys:
                if only_key not in expected_keys and (
                    key_low in {"blueprint", "draft", "result", "data", "response"}
                    or bool(expected_keys & set(only_val.keys()))
                ):
                    parsed = only_val
            elif key_low in {"blueprint", "draft"}:
                parsed = only_val
    return parsed


def _nvidia_generate_structured(
    *,
    nvidia_keys: list[str],
    primary_model: str,
    system_prompt: str,
    user_prompt: str,
    schema: type[TModel],
    temperature: float = 0.1,
    max_tokens: int = 1200,
) -> TModel | None:
    """Query NVIDIA NIM OpenAI-compatible chat completions across key & model fallbacks."""
    if not nvidia_keys:
        return None
    models: list[str] = []
    for name in (primary_model, *NVIDIA_FALLBACK_MODELS):
        clean = name.strip()
        if clean and clean not in models:
            models.append(clean)

    dead_keys: set[str] = set()
    now = time.monotonic()
    req_timeout = 45.0 if max_tokens >= 3000 else 18.0
    with httpx.Client(timeout=req_timeout) as http:
        track_circuit = bool(_CIRCUIT_BREAKER_FORCE_CTX.get() or isinstance(http, _REAL_HTTPX_CLIENT))
        active_models = (
            [m for m in models if _DEAD_NVIDIA_MODELS.get(m, 0.0) <= now]
            if track_circuit
            else models
        )
        if not active_models:
            return None
        effective_max_tokens = max(900, int(max_tokens))
        for model_name in active_models:
            model_failures = 0
            attempted_any = False
            for key_idx, api_key in enumerate(nvidia_keys, 1):
                if not api_key or api_key in dead_keys:
                    continue
                if track_circuit and _DEAD_NVIDIA_KEYS.get(api_key, 0.0) > now:
                    continue
                attempted_any = True
                try:
                    resp = http.post(
                        NVIDIA_NIM_CHAT_URL,
                        headers={"Authorization": f"Bearer {api_key}"},
                        json={
                            "model": model_name,
                            "messages": [
                                {"role": "system", "content": system_prompt},
                                {"role": "user", "content": user_prompt},
                            ],
                            "max_tokens": effective_max_tokens,
                            "temperature": temperature,
                        },
                    )
                    if resp.status_code in {401, 403}:
                        dead_keys.add(api_key)
                        if track_circuit:
                            _DEAD_NVIDIA_KEYS[api_key] = time.monotonic() + LLM_MODEL_COOLDOWN_SECONDS
                        continue
                    if resp.status_code in {404, 410}:
                        if track_circuit:
                            _DEAD_NVIDIA_MODELS[model_name] = time.monotonic() + LLM_MODEL_COOLDOWN_SECONDS
                        break
                    if resp.status_code >= 400:
                        model_failures += 1
                        if model_failures >= 2:
                            if track_circuit and resp.status_code >= 500:
                                _DEAD_NVIDIA_MODELS[model_name] = time.monotonic() + LLM_MODEL_COOLDOWN_SECONDS
                            break
                        continue
                    content = (resp.json().get("choices") or [{}])[0].get("message", {}).get("content")
                    if not content:
                        continue
                    obj = _extract_json_object(content, expected_keys=frozenset(schema.model_fields.keys()))
                    return schema.model_validate(obj)
                except Exception as exc:
                    print(f"[nvidia] Key#{key_idx} ({model_name}) skipped: {type(exc).__name__}")
                    model_failures += 1
                    if model_failures >= 2 or model_failures >= len(nvidia_keys):
                        if track_circuit:
                            _DEAD_NVIDIA_MODELS[model_name] = time.monotonic() + LLM_MODEL_COOLDOWN_SECONDS
                        break
            else:
                if track_circuit and attempted_any and model_failures > 0:
                    _DEAD_NVIDIA_MODELS[model_name] = time.monotonic() + LLM_MODEL_COOLDOWN_SECONDS
    return None


def _is_valid_hook_candidate(cand: HookCandidatePayload, *, max_words: int = 10) -> bool:
    words = cand.narration.strip().split()
    if not (5 <= len(words) <= max_words):
        return False
    title = cand.title.strip()
    if not (title and cand.headline.strip() and cand.left_value.strip() and cand.right_value.strip()):
        return False
    if "#" in title:
        return False
    if any(re.search(pat, cand.narration, flags=re.IGNORECASE) for pat in (*STALE_OPENER_PATTERNS, *DRY_HOOK_OPENER_PATTERNS)):
        return False
    if _hook_echo_ratio(cand.headline, cand.narration) >= 0.55:
        return False
    return True


def _generate_winning_hook(
    *,
    client: genai.Client,
    backup_clients: list[genai.Client],
    gemini_model: str,
    nvidia_keys: list[str],
    nvidia_model: str,
    topic: TopicCandidate,
    mode: str = "short",
    preferred_hook_variant: str | None = None,
) -> HookCandidatePayload | None:
    """Draft 3 competing packaging + opening hook bundles and pick the top angle via cross-LLM judge."""
    if not hasattr(client, "models"):
        return None
    is_longform = mode == "longform"
    opener_rule = (
        "3. `narration`: Scene 0 spoken cold open MUST be 10-19 words starting mid-action as a concrete second-person or character story ('You walk into...', 'Your friend hands over...', 'Every morning you pay...', 'Wait, how did $1 vanish?') establishing wallet stakes + an open Big Question WITHOUT spoiling the answer (NEVER dry bullet summaries or repeating `title`/`headline` verbatim!)."
        if is_longform
        else "3. `narration`: Scene 0 spoken opener MUST be 5-9 words (~1.6-2.1s) starting mid-action in a concrete second-person human moment ('You hand over a hundred dollar bill...', 'Wait, how did $1 vanish?', 'Every morning you pay...') WITHOUT repeating `headline` words or reading like dry bullet notes."
    )
    variant_hint = (
        f'\nPrefer assigning at least one strong candidate `hook_variant="{preferred_hook_variant}"` based on prior retention performance.'
        if preferred_hook_variant in HOOK_VARIANTS_ORDER
        else ""
    )
    format_label = "YouTube 16:9 Deep Dive documentary" if is_longform else "YouTube Shorts"
    title_bounds = "20-76 chars" if is_longform else "15-58 chars"
    shootout_prompt = f"""You are a viral {format_label} packaging & retention strategist for "American Markup" (US consumer economics & business mechanics).
Generate EXACTLY 3 sharply different Packaging + Opening Hook bundles (Title + Thumbnail Stat/Hook + Scene 0 Hook Split) for this topic.

SOURCE TOPIC (use ONLY facts supported below — NEVER invent dollar numbers or percentages):
{format_topic_brief(topic)}{variant_hint}

REQUIREMENTS FOR EACH OF THE 3 CANDIDATES:
1. Make the 3 candidates compete head-to-head across these 3 distinct angles (using 3 different `hook_style` values), AND pick a matching `hook_variant`:
   - Candidate A (`hidden_mechanism`): `@zackdfilms` physical curiosity premise ("What happens when you [everyday US action]..." inside a real grounded US setting, WITHOUT revealing the answer yet).
   - Candidate B (`shock_metric`): numeric dollar/percent trap leading with one verified bill, fee, or price contrast.
   - Candidate C (`contrarian_myth` or `costly_mistake`): sharp everyday myth-bust or costly consumer habit trap.
   Matching `hook_variant`:
   - "price_shock" (single massive price/ratio contrast)
   - "receipt_zoom" (itemized hidden fee vs base price)
   - "split_stack" (what you assume vs real cost)
   - "spotlight_stat" (one shocking % or $ figure over vivid real-world B-roll)
   Keep zero em-dashes or en-dashes in all titles, headlines, labels, and captions.
2. High-CTR Co-designed Title + Thumbnail (linted as ONE click surface):
   - `title` ({title_bounds}, NO quotes, NO #hashtags): front-load the named company/consumer item + concrete dollar/percent figure inside the FIRST 40 characters so mobile feeds never crop the subject. Include at least one specific figure or named consequence — NEVER swap concrete numbers for vague hype adjectives ("Biggest", "Massive", "Secret", "Insane") and use at most 1 ALL-CAPS word.
   - Use sharp open curiosity gaps (e.g., *"Why Paying Cash Still Costs You 2%"*, *"The $12,000 Feature Tesla Can't Count Yet"*, *"Why Microsoft Charges $5,900 For One Laptop"*). NEVER output flat press-ticker statements like *"Company X Launches Y at $Z"*.
   - `thumbnail_stat` (<=8 chars like "$14T", "72%", "$0.00") and `thumbnail_hook` (2-3 crisp uppercase words <=20 chars creating contrast WITHOUT repeating ANY content word from `title`).
{opener_rule}
   - NEVER close the curiosity loop inside Scene 0 using explanatory words like "because", "so that", or "which means".
4. `kicker` <= 24 chars, `headline` <= 34 chars (2-4 punchy billboard words like "THE $38 GHOST FEE" or "CASH PAYS MORE" — must NOT echo `narration`!), `left_label`/`right_label` <= 20 chars, `left_value`/`right_value` <= 14 chars MUST contain concrete numeric/dollar/percent contrast (e.g. "$100" vs "$138" — NEVER vague words).
5. `broll_query` <= 50 chars: tangible real-world action/object (e.g. "barista pouring iced coffee", "grocery checkout belt"), NEVER "phone", "app", "screen", or "analytics"."""
    try:
        shootout = _generate_structured(
            client,
            gemini_model,
            shootout_prompt,
            HookShootoutPayload,
            temperature=0.72,
            backup_clients=backup_clients,
        )
    except Exception as exc:
        print(f"[hook-shootout] Skipped hook competition ({type(exc).__name__}); falling back to single draft.")
        return None

    max_w = 21 if is_longform else 10
    valid = [c for c in shootout.candidates if _is_valid_hook_candidate(c, max_words=max_w)]
    if not valid:
        return None
    numeric_valid = [
        c for c in valid if any(ch.isdigit() for ch in f"{c.left_value}{c.right_value}")
    ]
    if numeric_valid:
        valid = numeric_valid
    scored_bundles = [(c, score_candidate_bundle(c, mode=mode)) for c in valid]
    best_det_cand, best_det_meta = max(scored_bundles, key=lambda item: item[1]["total"])
    if len(scored_bundles) == 1:
        return best_det_cand

    listing_lines: list[str] = []
    for i, (c, sc) in enumerate(scored_bundles):
        pkg = sc["packaging"]
        hk = sc["hook"]
        lint_note = "; ".join(pkg["issues"][:2]) if pkg["issues"] else "clean"
        listing_lines.append(
            f"[{i}] ({c.hook_style} / {c.hook_variant} | DetTotal={sc['total']}/100, Pack={pkg['score']}, Hook={hk['verdict']} [{hk['formula']}], Lint={lint_note}) "
            f"Title: {c.title} | Thumb: [{c.thumbnail_stat or ''}] {c.thumbnail_hook or ''} | "
            f"Frame0 Headline: \"{c.headline}\" | Visual: {c.left_label}={c.left_value} vs {c.right_label}={c.right_value} | "
            f"Spoken ({len(c.narration.split())}w): \"{c.narration}\" | B-roll: {c.broll_query}"
        )
    listing = "\n".join(listing_lines)
    judge_goal = (
        "highest Browse CTR and 30-second cold-open hold"
        if is_longform
        else "<20% swipe-away in seconds 0-3"
    )
    judge_prompt = (
        f"Score these {format_label} packaging & opening hook bundles for everyday US viewers.\n"
        f"Pick the `winner_index` (0-based) most likely to earn {judge_goal}, where Title puts a named subject + concrete figure in the first 40 chars (preferring 'Why/How/The Hidden...' over vague adjectives or press tickers), "
        f"Thumb complements Title WITHOUT repeating its words, Frame0 Headline complements Spoken narration WITHOUT repeating its wording (Show X, Say Y), and Spoken is concise (5-9 words for Shorts) opening an unanswered tension gap (no premature 'because') while staying strictly factual to the source.\n"
        f"Source: {topic.title} — {topic.summary}\n\nCandidates:\n{listing}\n\n"
        "Return strict JSON with keys: winner_index (int), retention_prediction (1-10), reason (str)."
    )

    judgment = _nvidia_generate_structured(
        nvidia_keys=nvidia_keys,
        primary_model=nvidia_model,
        system_prompt="You are a ruthless YouTube retention & packaging editor. Output ONLY valid JSON.",
        user_prompt=judge_prompt,
        schema=HookJudgeVerdict,
        temperature=0.1,
        max_tokens=700,
    )
    if judgment is None:
        try:
            judgment = _generate_structured(
                client,
                gemini_model,
                judge_prompt,
                HookJudgeVerdict,
                temperature=0.1,
                backup_clients=backup_clients,
            )
        except Exception:
            print(
                f"[hook-shootout] Judge unavailable; picked highest deterministic score "
                f"(total={best_det_meta['total']}/100): {best_det_cand.title}"
            )
            return best_det_cand

    win_idx = judgment.winner_index if 0 <= judgment.winner_index < len(valid) else 0
    chosen = valid[win_idx]
    chosen_meta = scored_bundles[win_idx][1]
    judge_src = "NVIDIA-NIM" if nvidia_keys else "Gemini"
    print(
        f"[hook-shootout] {judge_src} picked hook #{win_idx} ({chosen.hook_style}, "
        f"pred={judgment.retention_prediction}/10, pack={chosen_meta['packaging']['score']}/100, "
        f"hook={chosen_meta['hook']['verdict']}/100): {chosen.title}"
    )
    return chosen


def _soften_stiff_phrases(text: str) -> str:
    """Convert common stiff uncontracted pairs in spoken narration to natural American speech."""
    replacements = (
        (r"\b(Here|here)\s+is\b", r"\1's"),
        (r"\b(That|that)\s+is\b", r"\1's"),
        (r"\b(You|you)\s+are\b", r"\1're"),
        (r"\b(We|we)\s+are\b", r"\1're"),
        (r"\b(They|they)\s+are\b", r"\1're"),
        (r"\b(Do|do)\s+not\b", r"\1n't"),
        (r"\b(Does|does)\s+not\b", r"\1n't"),
    )
    out = text
    for pat, rep in replacements:
        out = re.sub(pat, rep, out)
    return out


_SCENE_TOP_LIMITS: dict[str, dict[str, int]] = {
    "hook_split": {"kicker": 28, "headline": 56, "left_label": 22, "left_value": 18, "right_label": 22, "right_value": 18},
    "stat_counter": {"eyebrow": 30, "number_prefix": 4, "number_suffix": 8, "caption": 70},
    "bar_chart": {"chart_title": 44, "footnote": 48},
    "flow_diagram": {"diagram_title": 44},
    "callout_card": {"badge": 26, "headline": 54, "highlight_phrase": 42, "subtext": 80},
    "loop_closer": {"takeaway_label": 28, "payoff_headline": 58, "loop_prompt": 48},
    "comparison_table": {"table_title": 44, "left_header": 18, "right_header": 18},
    "timeline_stack": {"timeline_title": 44},
    "quote_highlight": {"quote": 120, "attribution": 36, "context": 80},
    "receipt_breakdown": {"receipt_title": 34, "total_label": 20, "total_value": 14, "stamp_text": 20},
    "dollar_split": {"split_title": 40, "total_bill": 18, "footnote": 48},
    "dot_grid": {"grid_title": 42, "stat_headline": 16, "stat_label": 34, "subtext": 72},
    "line_chart": {"chart_title": 44, "trend_badge": 18, "footnote": 48},
    "document_zoom": {
        "source_header": 36,
        "doc_date": 16,
        "excerpt_before": 60,
        "highlight_text": 90,
        "excerpt_after": 60,
        "stamp_text": 20,
        "footnote": 48,
    },
}

_SCENE_NESTED_LIMITS: dict[str, tuple[str, dict[str, int]]] = {
    "bar_chart": ("bars", {"label": 18, "display_value": 14}),
    "flow_diagram": ("steps", {"title": 22, "detail": 42}),
    "comparison_table": ("rows", {"feature": 22, "left_value": 14, "right_value": 14}),
    "timeline_stack": ("events", {"year": 12, "event": 36, "detail": 48}),
    "receipt_breakdown": ("items", {"label": 26, "amount": 14, "tag": 14}),
    "dollar_split": ("segments", {"label": 20, "display_amount": 14}),
    "line_chart": ("points", {"label": 12, "display_value": 14}),
}


VALID_SCENE_TYPES: tuple[str, ...] = tuple(_SCENE_TOP_LIMITS.keys())
VALID_SCENE_TYPE_SET = frozenset(VALID_SCENE_TYPES)


_DANGLING_UI_WORDS = frozenset(
    {"per", "for", "of", "in", "to", "on", "the", "a", "an", "with", "and", "or", "by", "at"}
)


def _clip_ui_text(value: Any, max_len: int) -> str:
    txt = re.sub(r"\s+", " ", str(value or "")).strip()
    if len(txt) <= max_len:
        return txt
    cut = txt[:max_len].rsplit(" ", 1)[0].rstrip(" ,;:-")
    if len(cut) >= max(4, max_len // 3):
        words = cut.split(" ")
        while len(words) > 1 and words[-1].lower().strip(" ,;:-") in _DANGLING_UI_WORDS:
            words.pop()
        return " ".join(words).rstrip(" ,;:-")
    return txt[:max_len].rstrip()


def _format_validation_feedback(exc: Exception, *, is_longform: bool = False) -> str:
    """Summarize Pydantic/value errors concisely for LLM retries without dumping raw dicts."""
    clean_lines: list[str] = []
    for raw_line in str(exc).splitlines():
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("For further information visit"):
            continue
        if stripped.startswith(("1 validation error", "2 validation errors", "3 validation errors")):
            continue
        stripped = re.sub(r"\s*\[type=[^\]]*input_value=.*$", "", stripped).strip()
        if stripped:
            clean_lines.append(stripped)
    summary = "; ".join(clean_lines[:4]) if clean_lines else re.sub(r"\s+", " ", str(exc))[:260]
    if is_longform and "word count" in summary.lower():
        summary += (
            " -> EXPAND EVERY SCENE: write 26-40 spoken words (~175-280 chars) per middle scene "
            "across 12-15 scenes so total spoken words reach 340-520 (minimum 280)."
        )
    return summary[:520]


def _coerce_float(raw: Any, default: float) -> float:
    if raw is None or raw == "":
        return default
    try:
        return float(raw)
    except (TypeError, ValueError):
        return default


def _clamp_scene_payload_bounds(st: str, payload: dict[str, Any]) -> None:
    """Clamp numeric, enum, and array bounds on scene payloads before strict validation."""
    if st == "dot_grid":
        hl = int(round(_coerce_float(payload.get("highlighted_count"), 1.0)))
        ex = int(round(_coerce_float(payload.get("extra_count"), 0.0)))
        if hl > 100 and ex == 0:
            ex = hl - 100
        payload["highlighted_count"] = max(1, min(100, hl))
        payload["extra_count"] = max(0, min(20, ex))
    elif st == "stat_counter":
        dec = int(round(_coerce_float(payload.get("decimals"), 0.0)))
        payload["decimals"] = max(0, min(2, dec))
    elif st == "bar_chart":
        bars = list(payload.get("bars") or [])[:4]
        for b in bars:
            if isinstance(b, dict):
                b["value"] = max(0.01, _coerce_float(b.get("value"), 1.0))
        payload["bars"] = bars
    elif st == "comparison_table":
        rows = list(payload.get("rows") or [])[:4]
        for r in rows:
            if isinstance(r, dict):
                w = str(r.get("winner") or "tie").strip().lower()
                r["winner"] = w if w in {"left", "right", "tie"} else "tie"
        payload["rows"] = rows
    elif st == "dollar_split":
        segs = list(payload.get("segments") or [])[:4]
        for seg in segs:
            if isinstance(seg, dict):
                seg["share_pct"] = max(0.5, min(100.0, _coerce_float(seg.get("share_pct"), 10.0)))
        payload["segments"] = segs
    elif st == "timeline_stack":
        payload["events"] = list(payload.get("events") or [])[:5]
    elif st == "receipt_breakdown":
        payload["items"] = list(payload.get("items") or [])[:4]
    elif st == "line_chart":
        payload["points"] = list(payload.get("points") or [])[:6]


_METRIC_TOKEN_RE = re.compile(
    r"(\$?\s*-?\d[\d,]*(?:\.\d+)?\s*(?:%|B|M|K|T|x|X|ms|yr|yrs|years)?)"
)


def _extract_stat_parts(raw_metric: str, narration: str) -> tuple[str, float, str, int]:
    """Extract prefix, float value, suffix, and decimals from metric or narration text."""
    for candidate in (raw_metric or "", narration or ""):
        m = re.search(r"(\$|#)?\s*(-?\d[\d,]*(?:\.\d+)?)\s*(%|B|M|K|T|X|x|ms)?", candidate)
        if not m:
            continue
        num_str = m.group(2).replace(",", "")
        try:
            val = float(num_str)
        except ValueError:
            continue
        if abs(val) <= 1e-6:
            continue
        prefix = (m.group(1) or "")[:4]
        suffix = (m.group(3) or "")[:8]
        decimals = len(num_str.split(".", 1)[1]) if "." in num_str else 0
        decimals = max(0, min(2, decimals))
        return prefix, val, suffix, decimals
    return "", 15.0, "%", 0


def _synthesize_missing_scene_payload(sc: GeminiSceneDTO, st: str) -> tuple[str, BaseModel]:
    """Synthesize a schema-valid nested payload when the LLM omits it on a valid `scene_type`."""
    narration = _strip_dashes(sc.narration or "")
    first_clause = _clip_ui_text(re.split(r"[.!?]", narration)[0] or "US Consumer Pricing Fact", 54)
    title = _clip_ui_text(_strip_dashes(sc.prop_title or ""), 26) or "KEY BREAKDOWN"
    metric = _clip_ui_text(_strip_dashes(sc.prop_metric or sc.callout_metric or ""), 16)
    sublabel = _clip_ui_text(_strip_dashes(sc.prop_sublabel or ""), 48) or _clip_ui_text(narration, 70)
    broll = _clip_ui_text(_strip_dashes(sc.broll_query or ""), 56) or "us dollar bills counter"
    prop_items = [
        it for it in (sc.prop_items or [])
        if _strip_dashes(it.label or "") and _strip_dashes(it.value or "")
    ]

    if st == "stat_counter":
        prefix, num, suffix, dec = _extract_stat_parts(metric, narration)
        return (
            "stat_counter",
            StatCounterPayload(
                eyebrow=_clip_ui_text(title, 30),
                number_prefix=prefix,
                target_number=num,
                number_suffix=suffix,
                decimals=dec,
                caption=_clip_ui_text(sublabel or first_clause, 70),
            ),
        )
    if st == "hook_split":
        l_lbl = _clip_ui_text(prop_items[0].label, 22) if len(prop_items) >= 1 else "LISTED PRICE"
        l_val = _clip_ui_text(prop_items[0].value, 18) if len(prop_items) >= 1 else (metric or "1X")
        r_lbl = _clip_ui_text(prop_items[1].label, 22) if len(prop_items) >= 2 else "REAL COST"
        r_val = _clip_ui_text(prop_items[1].value, 18) if len(prop_items) >= 2 else (metric or "100%")
        return (
            "hook_split",
            HookSplitPayload(
                hook_variant="spotlight_stat",
                kicker=_clip_ui_text(title, 28),
                headline=_clip_ui_text(first_clause, 56),
                left_label=l_lbl,
                left_value=l_val,
                right_label=r_lbl,
                right_value=r_val,
            ),
        )
    if st == "receipt_breakdown" and len(prop_items) >= 2:
        items = [
            ReceiptLineItemPayload(
                label=_clip_ui_text(_strip_dashes(it.label), 26),
                amount=_clip_ui_text(_strip_dashes(it.value), 14),
                highlight=bool(it.highlight),
                tag="KEY COST" if it.highlight else "ITEM",
            )
            for it in prop_items[:4]
        ]
        return (
            "receipt_breakdown",
            ReceiptBreakdownPayload(
                receipt_title=_clip_ui_text(title, 34),
                items=items,
                total_label="TOTAL IMPACT",
                total_value=_clip_ui_text(metric or items[-1].amount, 14),
                stamp_text=_clip_ui_text(sublabel or "VERIFIED", 20) or "VERIFIED",
            ),
        )
    if st == "bar_chart" and len(prop_items) >= 2:
        bars: list[BarItemPayload] = []
        for idx, it in enumerate(prop_items[:4]):
            _, val, _, _ = _extract_stat_parts(it.value, "")
            bars.append(
                BarItemPayload(
                    label=_clip_ui_text(_strip_dashes(it.label), 18),
                    value=max(1.0, abs(val)),
                    display_value=_clip_ui_text(_strip_dashes(it.value), 14),
                    highlight=bool(it.highlight or idx == 0),
                )
            )
        return (
            "bar_chart",
            BarChartPayload(
                chart_title=_clip_ui_text(title, 44),
                bars=bars,
                footnote=_clip_ui_text(sublabel, 48),
            ),
        )
    if st == "dollar_split" and len(prop_items) >= 2:
        n = min(4, len(prop_items))
        base_pct = round(100.0 / n, 1)
        segs = [
            DollarSplitSegmentPayload(
                label=_clip_ui_text(_strip_dashes(it.label), 20),
                share_pct=base_pct if idx < n - 1 else round(100.0 - base_pct * (n - 1), 1),
                display_amount=_clip_ui_text(_strip_dashes(it.value), 14),
                highlight=bool(it.highlight or idx == 0),
            )
            for idx, it in enumerate(prop_items[:n])
        ]
        return (
            "dollar_split",
            DollarSplitPayload(
                split_title=_clip_ui_text(title, 40),
                total_bill=_clip_ui_text(metric or "TOTAL", 18),
                segments=segs,
                footnote=_clip_ui_text(sublabel, 48),
            ),
        )
    if st == "dot_grid":
        _, num, suffix, _ = _extract_stat_parts(metric, narration)
        hl = max(1, min(100, int(round(num)))) if suffix == "%" else 50
        return (
            "dot_grid",
            DotGridPayload(
                grid_title=_clip_ui_text(title, 42),
                highlighted_count=hl,
                extra_count=0,
                stat_headline=_clip_ui_text(metric or f"{hl}%", 16),
                stat_label=_clip_ui_text(sublabel or title, 34),
                subtext=_clip_ui_text(narration, 72),
            ),
        )
    if st == "loop_closer":
        return (
            "loop_closer",
            LoopCloserPayload(
                takeaway_label=_clip_ui_text(title, 28),
                payoff_headline=_clip_ui_text(first_clause, 58),
                loop_prompt=_clip_ui_text(sublabel or "FOLLOW THE MATH", 48),
            ),
        )
    if st == "quote_highlight" and narration:
        return (
            "quote_highlight",
            QuoteHighlightPayload(
                quote=_clip_ui_text(narration, 120),
                attribution=_clip_ui_text(title if title != "KEY BREAKDOWN" else "PRIMARY FILING", 36),
                context=_clip_ui_text(sublabel or metric or "PUBLIC RECORD", 80),
            ),
        )
    return (
        "callout_card",
        CalloutCardPayload(
            badge=_clip_ui_text(title, 26),
            headline=_clip_ui_text(first_clause, 54),
            highlight_phrase=_clip_ui_text(metric or first_clause, 42),
            subtext=_clip_ui_text(sublabel, 80),
        ),
    )


def _dto_scene_to_dict(sc: GeminiSceneDTO) -> dict[str, Any]:
    """Convert a single LLM scene DTO into a strict SceneInput dict payload."""
    st = (sc.scene_type or "").strip()
    payload_obj = getattr(sc, st, None) if st in VALID_SCENE_TYPE_SET else None
    if not isinstance(payload_obj, BaseModel):
        # Recover when the LLM set scene_type to a field name/typo but filled a sibling payload.
        populated = [
            name
            for name in VALID_SCENE_TYPES
            if isinstance(getattr(sc, name, None), BaseModel)
        ]
        if populated:
            st = populated[0]
            payload_obj = getattr(sc, st)
        elif st in VALID_SCENE_TYPE_SET and len((sc.narration or "").strip()) >= 12:
            st, payload_obj = _synthesize_missing_scene_payload(sc, st)
        else:
            raise ValueError(
                f"Scene with scene_type='{st}' is missing its '{st}' payload object"
            )
    payload = _strip_dashes_recursive(payload_obj.model_dump())
    for field, max_len in _SCENE_TOP_LIMITS.get(st, {}).items():
        if field in payload:
            payload[field] = _clip_ui_text(payload[field], max_len)
    if st in _SCENE_NESTED_LIMITS:
        list_key, item_limits = _SCENE_NESTED_LIMITS[st]
        for item in payload.get(list_key) or []:
            if isinstance(item, dict):
                for field, max_len in item_limits.items():
                    if field in item:
                        item[field] = _clip_ui_text(item[field], max_len)
    _clamp_scene_payload_bounds(st, payload)
    payload["scene_type"] = st
    if st == "hook_split":
        hv = str(payload.get("hook_variant") or "spotlight_stat").strip()
        payload["hook_variant"] = hv if hv in VALID_HOOK_VARIANTS else "spotlight_stat"
    payload["narration"] = _soften_stiff_phrases(_strip_dashes((sc.narration or "").strip()))
    raw_metric = _strip_dashes(sc.callout_metric or "")
    payload["callout_metric"] = _clip_ui_text(raw_metric, 28) if raw_metric else ""
    sc_mode = (sc.visual_mode or "").strip().lower()
    if sc_mode in _ZACKD_VALID_MODES:
        payload["visual_mode"] = sc_mode
    sc_rig = (sc.visual_rig or "").strip().lower()
    if sc_rig in _ZACKD_ALL_RIGS:
        payload["visual_rig"] = sc_rig
    elif sc.custom_3d_scene is not None:
        payload["visual_rig"] = "custom_diorama"
    sc_env = (sc.environment_id or "").strip().lower()
    if sc_env in _ZACKD_ALL_ENVIRONMENTS:
        payload["environment_id"] = sc_env
    sc_cutaway = (sc.cutaway_style or "").strip().lower()
    if sc_cutaway in _ZACKD_VALID_CUTAWAYS:
        payload["cutaway_style"] = sc_cutaway
    sc_mood = (sc.lighting_mood or "").strip().lower()
    if sc_mood in _ZACKD_VALID_LIGHTING_MOODS:
        payload["lighting_mood"] = sc_mood
    sc_framing = (sc.camera_framing or "").strip().lower()
    if sc_framing in _ZACKD_VALID_CAMERA_FRAMINGS:
        payload["camera_framing"] = sc_framing
    sc_trans = (sc.transition_in or "").strip().lower()
    if sc_trans in _ZACKD_VALID_TRANSITION_KINDS:
        payload["transition_in"] = sc_trans
    if isinstance(sc.show_character, bool):
        payload["show_character"] = sc.show_character
    sc_char_mood = (sc.character_mood or "").strip().lower()
    if sc_char_mood in _ZACKD_VALID_CHARACTER_MOODS:
        payload["character_mood"] = sc_char_mood
    sc_char_prop = (sc.character_prop or "").strip().lower()
    if sc_char_prop in _ZACKD_VALID_CHARACTER_PROPS:
        payload["character_prop"] = sc_char_prop
    sc_outfit = (sc.character_outfit_hex or "").strip()
    if sc_outfit and _HEX_COLOR_RE.match(sc_outfit):
        payload["character_outfit_hex"] = sc_outfit
    sc_story_mode = (sc.story_shot_mode or "").strip().lower()
    if sc_story_mode in _VALID_STORY_SHOT_MODES:
        payload["story_shot_mode"] = sc_story_mode
    sc_actor_pose = (sc.actor_pose or "").strip().lower()
    if sc_actor_pose in _VALID_ACTOR_POSES:
        payload["actor_pose"] = sc_actor_pose
    sc_counterparty = (sc.counterparty_role or "").strip().lower()
    if sc_counterparty in _VALID_COUNTERPARTY_ROLES:
        payload["counterparty_role"] = sc_counterparty
    sc_pov_action = (sc.pov_action or "").strip().lower()
    if sc_pov_action in _VALID_POV_ACTION_KINDS:
        payload["pov_action"] = sc_pov_action
    clean_popups = _sanitize_world_popups(sc.world_popups)
    if clean_popups:
        payload["world_popups"] = clean_popups
    if sc.prop_title and sc.prop_title.strip():
        payload["prop_title"] = _clip_ui_text(_strip_dashes(sc.prop_title), 24)
    if sc.prop_metric and sc.prop_metric.strip():
        payload["prop_metric"] = _clip_ui_text(_strip_dashes(sc.prop_metric), 16)
    if sc.prop_sublabel and sc.prop_sublabel.strip():
        payload["prop_sublabel"] = _clip_ui_text(_strip_dashes(sc.prop_sublabel), 28)
    if sc.prop_variant and sc.prop_variant.strip():
        payload["prop_variant"] = _clip_ui_text(_strip_dashes(sc.prop_variant), 24).lower()
    if sc.prop_items:
        clean_items: list[dict[str, Any]] = []
        for item in sc.prop_items[:4]:
            ci = _clean_prop_item(item.label, item.value, bool(item.highlight))
            if ci is not None:
                clean_items.append(ci)
        if clean_items:
            payload["prop_items"] = clean_items
    derived_props = synthesize_scene_prop_fields(st, payload)
    for p_key in ("prop_title", "prop_metric", "prop_sublabel", "prop_items"):
        if not payload.get(p_key) and derived_props.get(p_key):
            payload[p_key] = derived_props[p_key]
    if sc.custom_3d_scene is not None:
        raw_3d = sc.custom_3d_scene.model_dump()
        parts_converted = []
        for p in raw_3d.get("parts") or []:
            if not isinstance(p, dict):
                continue
            parts_converted.append(
                {
                    "part": p.get("part"),
                    "role": p.get("role"),
                    "finish": p.get("finish"),
                    "motion": p.get("motion"),
                    "label": _clip_ui_text(_strip_dashes(p.get("label") or ""), 20) or None,
                    "value": _clip_ui_text(_strip_dashes(p.get("value") or ""), 16) or None,
                    "fillRatio": p.get("fill_ratio"),
                }
            )
        payload["custom_3d_scene"] = {
            "layout": raw_3d.get("layout"),
            "surfaceFinish": raw_3d.get("surface_finish"),
            "backdropStyle": raw_3d.get("backdrop_style"),
            "accentHex": raw_3d.get("accent_hex"),
            "secondaryHex": raw_3d.get("secondary_hex"),
            "propGroupTag": _clip_ui_text(_strip_dashes(raw_3d.get("prop_group_tag") or ""), 32) or None,
            "parts": parts_converted,
        }
    if sc.broll_query and sc.broll_query.strip():
        payload["broll_query"] = _strip_dashes(sc.broll_query.strip())[:60]
    clean_sfx = (sc.sfx or "").strip().lower()
    if st == "hook_split" and clean_sfx == "whoosh":
        clean_sfx = "hook_hit"
    payload["sfx"] = clean_sfx if clean_sfx in VALID_SFX else ("hook_hit" if st == "hook_split" else "whoosh")
    return payload


def _dto_to_blueprint(dto: GeminiBlueprintDTO, *, topic_slug: str = "") -> ShortBlueprint:
    """Convert unconstrained Gemini DTO into strictly validated ShortBlueprint."""
    scenes = [_dto_scene_to_dict(sc) for sc in dto.scenes]
    clean_title = _clip_ui_text(_strip_dashes(dto.title), 65)
    visual = _resolve_zackd_fields(
        dto.visual_mode,
        dto.visual_rig,
        dto.xray_focus,
        raw_env=dto.environment_id,
        raw_cutaway=dto.cutaway_style,
        raw_lighting_mood=dto.lighting_mood,
        raw_outfit_hex=dto.character_outfit_hex,
        title=clean_title,
        topic_slug=topic_slug,
        sub_niche=dto.sub_niche.strip(),
        hook_style=dto.hook_style.strip(),
    )
    _assign_scene_visual_diversity(
        scenes,
        primary_rig=visual["visual_rig"],
        primary_env=visual["environment_id"],
        primary_cutaway=visual["cutaway_style"],
        title=clean_title,
        topic_slug=topic_slug,
        sub_niche=dto.sub_niche.strip(),
        primary_lighting_mood=visual["lighting_mood"],
        outfit_hex=visual["character_outfit_hex"],
    )

    return ShortBlueprint.model_validate(
        {
            "hook_style": dto.hook_style.strip(),
            "sub_niche": dto.sub_niche.strip(),
            "accent_color": dto.accent_color.strip(),
            "title": clean_title,
            "description": _clip_ui_text(dto.description, 1480),
            "tags": [t.strip() for t in dto.tags if t.strip()][:15],
            "pinned_comment": _clip_ui_text(dto.pinned_comment, 220),
            "instagram_caption": (dto.instagram_caption or "").strip(),
            "facebook_caption": (dto.facebook_caption or "").strip(),
            "thumbnail_stat": _strip_dashes(dto.thumbnail_stat or "")[:18],
            "thumbnail_hook": _strip_dashes(dto.thumbnail_hook or "")[:36],
            "visual_mode": visual["visual_mode"],
            "visual_rig": visual["visual_rig"],
            "environment_id": visual["environment_id"],
            "cutaway_style": visual["cutaway_style"],
            "lighting_mood": visual["lighting_mood"],
            "character_outfit_hex": visual["character_outfit_hex"],
            "xray_focus": visual["xray_focus"],
            "synthetic_media_disclosure": False,
            "scenes": scenes,
        }
    )


HOOK_VARIANTS_ORDER: tuple[str, ...] = (
    "price_shock",
    "receipt_zoom",
    "split_stack",
    "spotlight_stat",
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


def pick_preferred_hook_variant(weights: dict[str, dict[str, float]], seed_key: str) -> str:
    """Deterministically rotate Scene 0 hook_variant layouts weighted by retention analytics."""
    var_w = weights.get("hook_variant", {})
    weighted_vars = [(v, max(0.2, float(var_w.get(v, 1.0)))) for v in HOOK_VARIANTS_ORDER]
    total = sum(w for _, w in weighted_vars)
    digest_int = int.from_bytes(
        hashlib.sha256(f"variant:{seed_key or 'american-markup'}".encode("utf-8")).digest()[:8],
        "big",
    )
    target = (digest_int % 10000) / 10000.0 * total
    cursor = 0.0
    for variant, weight in weighted_vars:
        cursor += weight
        if target <= cursor:
            return variant
    return HOOK_VARIANTS_ORDER[0]


def _pick_weighted_guidance(weights: dict[str, dict[str, float]]) -> str:
    hook_w = weights.get("hook_style", {})
    var_w = weights.get("hook_variant", {})
    niche_w = weights.get("sub_niche", {})
    top_hooks = sorted(hook_w.items(), key=lambda kv: kv[1], reverse=True)
    top_vars = sorted(var_w.items(), key=lambda kv: kv[1], reverse=True)
    top_niches = sorted(niche_w.items(), key=lambda kv: kv[1], reverse=True)
    return (
        f"Preferred hook styles (highest weight first): {top_hooks}\n"
        f"Preferred Scene 0 hook variants (highest weight first): {top_vars}\n"
        f"Preferred sub-niches (highest weight first): {top_niches}"
    )


def select_best_topic(
    client: genai.Client,
    model: str,
    candidates: list[TopicCandidate],
    *,
    backup_clients: list[genai.Client] | None = None,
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
        "PREFER: relatable US household brands (Costco, Starbucks, McDonald's, Walmart checkout, Amazon, Uber, Netflix, Apple, airlines, Ticketmaster), "
        "receipt markups, junk/service fees, shrinkflation, loyalty lock-in, and everyday consumer pricing psychology.\n"
        "AVOID: dry Fed rate/bond chatter, executive reshuffles, B2B ad-auction mechanics, payment API infrastructure, supplier/procurement logistics, partisan politics, or personal stock-picking advice.\n\n"
        f"Candidates:\n{listing}"
    )
    parsed = _generate_structured(
        client,
        model,
        prompt,
        TopicSelection,
        temperature=0.2,
        backup_clients=backup_clients,
    )
    idx = parsed.selected_index if 0 <= parsed.selected_index < len(batch) else 0
    return batch[idx]


def generate_blueprint(
    client: genai.Client,
    model: str,
    topic: TopicCandidate,
    weights: dict[str, dict[str, float]],
    feedback: list[str] | None = None,
    preferred_hook_style: str | None = None,
    preferred_hook_variant: str | None = None,
    backup_clients: list[genai.Client] | None = None,
    winning_hook: HookCandidatePayload | None = None,
) -> ShortBlueprint:
    """Generate a structured, loop-ready ShortBlueprint grounded in the source story."""
    feedback_block = ""
    if feedback:
        feedback_block = (
            "\n\nPREVIOUS DRAFT FAILED VALIDATION OR QA. FIX THESE EXACT ISSUES:\n- "
            + "\n- ".join(feedback)
        )

    winning_hook_block = ""
    if winning_hook is not None:
        winning_hook_block = (
            "\nWINNING 3-HOOK SHOOTOUT ANGLE (lock `title`, `hook_style`, `thumbnail_stat`, `thumbnail_hook`, and Scene 0 `hook_split` tightly to this winning angle unless a number contradicts the source):\n"
            f"- hook_style: {winning_hook.hook_style}\n"
            f"- title: {winning_hook.title}\n"
            f"- thumbnail_stat: {winning_hook.thumbnail_stat or ''}\n"
            f"- thumbnail_hook: {winning_hook.thumbnail_hook or ''}\n"
            f"- Scene 0 spoken narration: {winning_hook.narration}\n"
            f"- Scene 0 hook_split: variant={winning_hook.hook_variant!r}, kicker={winning_hook.kicker!r}, headline={winning_hook.headline!r}, "
            f"left=({winning_hook.left_label!r}: {winning_hook.left_value!r}), "
            f"right=({winning_hook.right_label!r}: {winning_hook.right_value!r})\n"
        )

    hook_directive = (
        f'- Target `hook_style`: "{winning_hook.hook_style if winning_hook else preferred_hook_style}" '
        f'and `hook_variant`: "{winning_hook.hook_variant if winning_hook else (preferred_hook_variant or "spotlight_stat")}" '
        "(unless another variant clearly fits the contrast math better)."
        if (winning_hook or preferred_hook_style in HOOK_STYLES)
        else "- Choose the sharpest `hook_style` and Scene 0 `hook_variant` for this topic."
    )

    prompt = f"""You are the lead writer and motion director for "American Markup", a viral US YouTube Shorts show explaining the hidden markups, fees, and business math behind everyday American spending.

SOURCE TOPIC (stay strictly grounded in these facts and verified context — NEVER invent fake percentages, dollar amounts, or quotes):
{format_topic_brief(topic)}
{winning_hook_block}
ADAPTIVE STRATEGY WEIGHTS:
{_pick_weighted_guidance(weights)}
{hook_directive}

HOOK STYLE PLAYBOOK (Scene 0 MUST create immediate tension in its first 7 words WITHOUT repeating `title` verbatim):
- "shock_metric": Lead with a jaw-dropping dollar figure on an everyday item (e.g. "Why a 79-dollar printer needs 3,000-dollar ink...").
- "hidden_mechanism": Expose an invisible receipt/app trick happening behind the scenes (e.g. "Every tap in this coffee app funds...").
- "costly_mistake": Show how a normal habit quietly costs regular shoppers extra money (e.g. "Paying cash at checkout quietly charges you...").
- "contrarian_myth": Frame a common belief as a trap, NEVER as a flat true-sounding statement (e.g. "Think your bank pays for two percent cash back? Think again.").

STORYTELLING & RETENTION ARCHITECTURE (ZACK D FILMS 6-BEAT CHARACTER STORY ARC):
NEVER write dry academic bullet summaries (FORBIDDEN style: "Sending two dollars ten to bank. Seventy percent pays two percent.").
Write ONE continuous second-person / character-driven story ("You walk into...", "Your friend...", "Every morning you pay...", "Wait, how did $1 vanish?") anchored on an **Expectation vs. Reality Contrast -> Step-by-Step Mechanism Escalation -> Callback Climax** across 6 to 7 snappy scenes (~68 to 125 spoken words total, sweet spot ~85 to 115 words, smooth complete conversational phrases bridged cleanly across cuts):
   - Beat 1 — S0 Hook Action (`hook_split`, `story_shot_mode="full_world_action"` or `"pov_hands_closeup"`): Concrete human action opening an immediate expectation vs. reality curiosity gap (e.g. "You hand the cashier a hundred dollar bill, thinking you skipped every card fee.").
   - Beat 2 — S1 Complication (`over_shoulder_counter` or `pov_hands_closeup`): Character interacts with a counterparty/ATM/terminal/notebook and hits a puzzling snag (e.g. "Until the register prints the exact same total, zero cash discount anywhere.").
   - Beat 3 — S2 Mechanism X-Ray (`xray_mechanism_cutaway`, `sfx="xray_scan"`): Smooth cutaway look INSIDE the machine or system (e.g. "Inside the payment network, three dollars was locked aside before you walked in.").
   - Beat 4 — S3 Struggle / Math Proof (`pov_hands_closeup` or `overhead_map_sweep`): Tangible hands-on tally/flow (e.g. "Check the split: two dollars and ten cents goes to a bank, ninety cents clears the network.").
   - Beat 5 — S4 Twist / Escalation (`over_shoulder_counter` or `full_world_action`): The unfair reversal hits home (e.g. "Meanwhile, the buyer behind you taps a rewards card, pocketing two percent back from your shelf price.").
   - Beat 6 — Final Climax Punchline (`loop_closer`, `story_shot_mode="climax_reveal_push"`): Sharp comedic or jaw-drop character ending connecting seamlessly back into Scene 0 with NO trailing period or ellipsis (e.g. "So even paying cash, your bills just bought someone else's free flight, which explains why").
1. INTERNAL `story_loop` BLUEPRINT (fill `story_loop` FIRST in JSON, NEVER speak bracket tags like `[HEAD FAKE]` aloud):
   - `consumer_stakes`: Name the exact everyday US shopper/worker, dollar/wallet downside, and present-day urgency (NO fake personal melodrama).
   - `big_question`: Formulate the burning unresolved question held open past Scene 1 (NO premature answer in Scene 0-1!).
   - `expected_path_a`: What Americans naturally assume happens.
   - `actual_twist_b`: The earned, source-grounded reversal snapping away from Path A around Scene 3-5 (40-65% mark).
   - `callback_detail`: Optional concrete receipt/price figure planted early and paid off near the end.
2. PERSONAL WALLET STAKES & VOICE vs. VISUAL SYNC:
   - Frame the opening around an everyday US shopper's receipt, bill, or habit—NOT dry corporate MBA jargon. Pull concrete figures, dates, and company names from the Verified Source Excerpt when present.
   - Spoken `narration` tells the story in punchy, natural spoken American English (use contractions like "you're", "doesn't", "that's", short active conversational clauses). Never use stiff academic filler ("Examining...", "demonstrates how", "command astonishing", "scales seamlessly"), dry bullet fragments, or leaky dead-air transitions ("Moving on to...", "Another factor is...", "So anyway, the next...").
   - On-screen visuals show PROOF ONLY (receipt line items, dollar splits, trend curves, filing clauses, numbers, 2-5 word labels). Walk listeners directly through at least 1-2 numbers visible on-screen on `receipt_breakdown`, `dollar_split`, `bar_chart`, `line_chart`, and `stat_counter` rather than speaking abstractly!
3. EXACT NUMBER PARITY, NO EM-DASHES & VERIFIABLE QUOTES:
   - Every spoken number MUST match the on-screen visual number (if screen shows "$1.6B", narration MUST say "$1.6 billion", NEVER "over one billion").
   - NEVER put em-dashes or en-dashes in on-screen labels, `xray_focus`, `callout_metric`, `world_popups`, or captions; write `"to"` for ranges (e.g. `"5 to 15%"`, `"25 to 35%"`).
   - Use `quote_highlight` ONLY when attributing a real named person, agency, or filing from the brief—NEVER fake `"Leading financial analysts"` attributions.
   - Never insert unnatural hyphens (write "unregulated", not "un-regulated").
4. DEADPAN @ZACKDFILMS 3D CUTAWAY SETS + CHARACTER ACTING + UPPER PROOF CARDS (6 to 8 snappy scenes, 7 ideal, 68 to 125 words ideal inside 55 to 155 hard cap, ~20-30 seconds):
   - DUAL-LAYER SYNC: Every frame pairs an **upper American Markup proof card** (crisp numbers, receipts, splits, charts, `callout_metric` <=24 chars, zero em/en-dashes) with a **lower grounded 3D room & character story** acting out the human drama and cause-and-effect named in your spoken voiceover.
   - Populate `story_shot_mode`, `actor_pose`, `counterparty_role`, `pov_action`, and 2-3 numeric `world_popups` on EVERY scene. NEVER repeat `pov_hands_closeup` back-to-back; set `show_character=true` on `full_world_action`, `over_shoulder_counter`, and `climax_reveal_push`, and `show_character=false` ONLY on `pov_hands_closeup` (when hands act up close)!
   - PER-SCENE 3D METADATA: Set explicit `scene_type`, `visual_rig`, `custom_3d_scene` (when `visual_rig="custom_diorama"`), `environment_id`, `cutaway_style`, `lighting_mood`, `camera_framing`, `transition_in`, `show_character`, `character_mood`, `character_prop`, `story_shot_mode`, `actor_pose`, `counterparty_role`, `pov_action`, `world_popups`, `prop_title`, `prop_metric`, `prop_sublabel`, `prop_variant`, `prop_items`, and close-up foley `sfx` on EVERY scene. **PREFER bespoke `visual_rig="custom_diorama"` + `custom_3d_scene` assemblies tailored to this topic's exact physical objects** across scenes (e.g. Starbucks: `coffee_cup_cutaway`+`smartphone_slate`+`siphon_pipe_manifold`; Ozempic/pharma: `pharma_autoinjector_pen`+`pharma_vial_tray`+`prescription_bottle`; Nvidia/data center: `gpu_heatsink_module`+`water_cooling_tower`; gas/oil: `fuel_pump_unit`+`oil_barrel_drum`; streaming/TV: `curved_tv_monitor`; tickets/concerts: `ticket_kiosk_gate`; student debt: `graduation_cap_scroll`; solar/EV: `solar_panel_array`/`ev_battery_pack`; sneakers: `sneaker_display_box`; groceries/soda: `grocery_carton_pack`/`aluminum_soda_can`), optionally pairing 1-2 specialist rigs when directly native (`tax_match_vault`, `housing_deed_model`, `airline_cabin_seat`, `vehicle_dealer_lift`, `utility_grid_meter`, `medical_billing_desk`). NEVER repeat the primary hero part (`parts[0].part`) across a Short! Change `layout`, `surface_finish`, `backdrop_style`, `environment_id`, `lighting_mood`, AND `cutaway_style` across consecutive middle scenes (never stamp identical values across all scenes!), never repeat the same `(visual_rig, camera_framing)` pair back-to-back on non-custom rigs, and NEVER spam `"hard_match"` transitions (use kinetic `"dolly_through"`, `"whip_left"`, `"crane_tilt"`, `"whip_right"`, `"iris_reveal"`, `"light_leak_warm"`). Ground EVERY `prop_title`/`prop_metric`/`prop_sublabel`/`prop_items` row and every `custom_3d_scene.parts[*].label`/`value` in THIS scene's real numbers (zero placeholders like "CRUNCH 18 OZ" or "$100" when the topic is an $800/hr legal bill). Match `environment_id` across all 12 sets (keeping Scene 0 & final closer matched for replay loop), and pair physical beats with close-up foley `sfx` (`hook_hit` S0, `xray_scan` S1/S2 cutaway reveal, `card_tap`, `printer_zip`, `coin_clink`, `vault_latch`, `stamp`, `tick`, `whoosh` on closer).
   - COMMA-BRIDGED CONTINUITY: Split flowing spoken sentences across 1.5-2.5s visual whip-cuts by ending a scene's narration on a comma "," and continuing seamlessly in the next scene so audio never pauses while the 3D rig and card swap!
   - EXACT NUMERIC PARITY: Every spoken dollar/percent/count MUST match the upper card stats digit-for-digit ("$1.6 billion" spoken = "$1.6B" on screen).
   - Scene 0 (`hook_split`): 5 to 9 spoken words (~1.6-2.1s) in punchy 2nd-person cause-and-effect shock ("What happens when you pay cash?", "You're paying $38 extra...") sparking Stakes + Big Question immediately — NEVER close the curiosity gap early with "because", "which means", or "therefore", NEVER echo `headline` words (Show X on screen, Say Y in audio), and NEVER use calm 3rd-person corporate statements ("Amazon removes friction..."). Set `sfx="hook_hit"`, pick matching `hook_variant` (`price_shock`, `receipt_zoom`, `split_stack`, `spotlight_stat`), and keep `broll_query` populated with a vivid physical US object/retail action for compatibility (NEVER "phone", "app", "screen", or "analytics").
   - Alternate heavy data cards (`receipt_breakdown`, `bar_chart`, `line_chart`, `comparison_table`, `dot_grid`, `document_zoom`) with open visual breathers (`stat_counter`, `callout_card`, `flow_diagram`) so two dense boxed cards never sit back-to-back.
   - Scene 1: Reveal the hidden internal mechanism with X-ray cause-and-effect (`sfx="xray_scan"`) + plant concrete receipt context WITHOUT giving away the full twist yet.
   - Scenes 2-5: Snap into the **Earned Head Fake (`A -> B`)** using stark escalating economic proof (`dollar_split`, `receipt_breakdown`, `bar_chart`, `dot_grid`, `callout_card`).
   - Keep every scene snappy (`8 to 15 words` per scene), rotate distinct `scene_type`s with zero consecutive duplicates, and keep `broll_query` populated cleanly on EVERY scene for compatibility.
5. SEAMLESS SPOKEN LOOP (RE-HOOK):
   - Scene N (`loop_closer`) narration MUST end mid-clause ("...which is why", "...so every time you", "...until you realize") with NO trailing period or ellipsis, connecting grammatically straight into Scene 0's first word!
   - `loop_prompt` must be a sharp 2-4 word editorial cue (e.g. "FOLLOW THE MONEY ->" or "CHECK THE RECEIPT ->"), NEVER "Watch again".
6. DEBATE-DRIVEN PINNED COMMENT:
   - Write a short two-choice opinion question under 125 chars that sparks US viewer replies (e.g. "Smart pricing model or stealth markup?" or "Worth $5,900 for local AI or pure hype?"), NEVER "Did you know...?" or trailing "Drop your take below." filler.
7. POLICY SAFE: Zero personal financial, investing, card-application, medical, or legal advice. Zero filler ("Hey guys", "Did you know", "In today's video").

FIELD ENUM & LENGTH CONTRACT:
- `story_loop`: object with `consumer_stakes`, `big_question`, `expected_path_a`, `actual_twist_b`, `callback_detail` (internal plan only)
- `hook_style`: one of "contrarian_myth", "shock_metric", "hidden_mechanism", "costly_mistake"
- `sub_niche`: one of "us_business_money", "consumer_economics", "fintech_and_cards", "ai_business_models", "big_tech_money"
- `visual_mode`: `"clay_cartoon"` (human shopper/everyday habit topics) or `"macro_object"` (machines, cards, packaging, chips, ledgers, flows)
- `visual_rig`: PREFER `"custom_diorama"` paired with `custom_3d_scene` (unique per-scene hero part from the 28-part catalog tailored to THIS topic!), or pair 1-2 directly native specialist rigs from the 16 archetypes: `"card_terminal"`, `"receipt_printer"`, `"shrink_package"`, `"subscription_vault"`, `"money_flow_scale"`, `"ai_chip_server"`, `"stock_ticker_tower"`, `"airline_cabin_seat"`, `"medical_billing_desk"`, `"drive_thru_kiosk"`, `"shipping_container"`, `"filing_ledger_press"`, `"tax_match_vault"`, `"housing_deed_model"`, `"utility_grid_meter"`, `"vehicle_dealer_lift"`
- `environment_id`: grounded US set matching the story, one of `"retail_checkout"`, `"grocery_aisle"`, `"bank_vault_desk"`, `"datacenter_aisle"`, `"subscription_office"`, `"warehouse_scale_bay"`, `"trading_floor_wall"`, `"airport_gate_desk"`, `"clinic_pharmacy_counter"`, `"port_customs_dock"`, `"treasury_audit_room"`, `"suburban_street_plot"`
- `lighting_mood`: `"warm_retail"`, `"cold_tech"`, `"noir_vault"`, `"clinical_white"`, `"market_neon"`, `"daylight_terminal"`, or `"amber_industrial"` (rotate across consecutive scenes!)
- `character_outfit_hex`: curated hex outfit color like `"#2B6CB0"`, `"#B45309"`, `"#0F766E"`, `"#6D28D9"`, `"#BE123C"`, or `"#334155"`
- `cutaway_style`: `"cross_section"`, `"exploded"`, or `"xray_shell"` (vary across scenes; do NOT stamp one style on every scene!)
- `xray_focus`: concise 3 to 6 word internal mechanism revealed inside the 3D cutaway (<=48 chars, NO em-dashes or en-dashes, e.g. `"3% hidden swipe toll"`)
- `accent_color`: hex string like "#38BDF8", "#22C55E", "#F59E0B", "#A855F7", or "#F43F5E"
- `title`: 15-58 chars, front-loaded curiosity hook (NO #hashtags, NO quotes); `description`: 40-300 chars clean 1-2 sentence search summary WITHOUT inline #hashtags or duplicate Source links; `tags`: 8-12 keyword phrases mixing exact company/product entities + conversational US search queries ("why X costs so much", "hidden X fee"); `pinned_comment`: 10-125 chars debate question.
- `instagram_caption`: Optional 1-line curiosity hook <=110 chars + 1 takeaway sentence + Save/Follow CTA (NEVER include #shorts or URLs).
- `facebook_caption`: Optional conversational debate question + 1 takeaway sentence prompting comments/shares (NEVER include #shorts or URLs).
- `thumbnail_stat`: 1 giant poster number/metric <= 8 chars (e.g. "$14T", "68%", "$1.50", "40ms") creating instant visual stop-power.
- `thumbnail_hook`: 2-4 uppercase curiosity words <= 24 chars that complement WITHOUT repeating the full title (e.g. "NEVER LENDS $1", "HIDDEN FEE TRAP", "WHO REALLY PAYS?").
- `scenes`: 6 to 8 snappy scenes total (`8 to 15 words` per scene, keeping total spoken count inside `55..155` words). Each sets `scene_type`, `narration`, `sfx`, `callout_metric` (concise <=16 char floating badge like "$3.00 FEE" or "100% PAY", NO em-dashes), `broll_query` (REQUIRED on EVERY scene — real stock B-roll backs the motion graphics! Use vivid, tangible physical/retail action queries like "hand tapping credit card terminal" or "paper receipt close up" with ZERO clutter/signage, and NEVER phone/app/analytics screens):
  * Scene 0 MUST be `"hook_split"` (narration 5-10 words <=2.3s, headline 3-6 punchy words <=46 chars) with concrete dollar/numeric values on `left_value`/`right_value` (NEVER abstract words like "Hesitation" or "Habitual Buy").
  * Middle scenes (4-6 scenes) MUST rotate distinct `scene_type`s (at least 4 distinct visual types total) with vivid physical B-roll per beat.
  * Final scene MUST be `"loop_closer"`.

{SCENE_FIELD_SPECS}{feedback_block}"""

    dto = _generate_structured(
        client,
        model,
        prompt,
        GeminiBlueprintDTO,
        temperature=0.55,
        backup_clients=backup_clients,
    )
    return _dto_to_blueprint(dto, topic_slug=topic.slug)


def _deterministic_policy_check(
    blueprint: ShortBlueprint,
    *,
    topic_title: str = "",
    topic_slug: str = "",
) -> list[str]:
    full_text = " ".join(s.narration for s in blueprint.scenes) + " " + blueprint.title
    issues = shared_scene_quality_issues(blueprint.scenes, full_text=full_text)
    opener = blueprint.scenes[0].narration
    if len(opener.split()) > 11:
        issues.append("Scene 0 hook_split narration exceeds 11 words; tighten opening hook to 5-9 words (~2.1s)")
    for pattern in STALE_OPENER_PATTERNS:
        if re.search(pattern, opener, flags=re.IGNORECASE):
            issues.append("Scene 0 uses a stale filler opener; hook immediately with tension or wallet stakes")
            break
    else:
        for pattern in DRY_HOOK_OPENER_PATTERNS:
            if re.search(pattern, opener, flags=re.IGNORECASE):
                issues.append("Scene 0 uses a dry corporate opener; hook immediately with 2nd-person wallet stakes")
                break
    if blueprint.scenes[0].scene_type == "hook_split":
        if _PREMATURE_CLOSURE_RE.search(opener):
            issues.append(
                "Scene 0 hook_split narration closes the curiosity gap early ('because'/'which means'/'therefore'); leave the answer open for middle scenes"
            )
        if _hook_echo_ratio(blueprint.scenes[0].headline, opener) >= 0.55:
            issues.append("Scene 0 headline echoes spoken narration too closely; use Show X (screen) while Say Y (audio)")
    topic_blob = f" {blueprint.title} {topic_title} {topic_slug.replace('-', ' ')} ".lower()
    scene_visual_blob = " ".join(json.dumps(sc.model_dump(exclude={"broll_query"})) for sc in blueprint.scenes).lower()
    is_retail_shrink = any(
        kw in topic_blob for kw in ("shrink", "cereal", "ounce", "oz", "grocery", "snack", "package", "box", "chip bag")
    )
    is_card_fee = any(
        kw in topic_blob for kw in ("card", "swipe", "interchange", "visa", "mastercard", "cash back", "cashback", "cash purchase")
    )
    if "crunch 18 oz" in scene_visual_blob and not is_retail_shrink:
        issues.append("Leaked placeholder prop text 'CRUNCH 18 OZ' on a non-retail/shrinkflation topic; use topic-specific figures.")
    if "card fees tax cash" in scene_visual_blob and not is_card_fee:
        issues.append("Leaked placeholder headline 'CARD FEES TAX CASH' on a non-card-fee topic; write topic-specific copy.")
    for label, val in (
        ("title", blueprint.title),
        ("xray_focus", blueprint.xray_focus),
        ("thumbnail_hook", blueprint.thumbnail_hook),
    ):
        if val and _EM_EN_DASH_RE.search(val):
            issues.append(f"Em-dash or en-dash found in blueprint.{label}; replace with plain words or 'to'.")
    for idx, sc in enumerate(blueprint.scenes):
        dash_field = _find_dash_in_obj(sc.model_dump(), f"scenes[{idx}]")
        if dash_field:
            issues.append(f"Em-dash or en-dash found in {dash_field}; replace with plain words or 'to'.")
            break
    if len(set(s.scene_type for s in blueprint.scenes)) < 4:
        issues.append("Need at least 4 distinct scene types for high visual retention")
    closer_txt = blueprint.scenes[-1].narration.strip()
    if closer_txt.endswith((".", "!", "?", "…")):
        issues.append(
            "Final loop_closer narration ends with terminal punctuation; end mid-clause with NO period/ellipsis so audio loops straight into Scene 0"
        )
    return issues


def review_blueprint(
    client: genai.Client,
    model: str,
    topic: TopicCandidate,
    blueprint: ShortBlueprint,
    *,
    backup_clients: list[genai.Client] | None = None,
    nvidia_keys: list[str] | None = None,
    nvidia_model: str = "qwen/qwen4-35b-a3b",
) -> CriticVerdict:
    """Run deterministic policy checks plus Gemini QA (and optional NVIDIA cross-check)."""
    det_issues = _deterministic_policy_check(
        blueprint,
        topic_title=topic.title,
        topic_slug=topic.slug,
    )
    if det_issues:
        return CriticVerdict(
            approved=False,
            factual_score=5,
            retention_score=5,
            policy_safe=False,
            reasons=det_issues,
        )

    pkg_lint = lint_packaging_pair(
        blueprint.title,
        thumbnail_hook=getattr(blueprint, "thumbnail_hook", None),
        thumbnail_stat=getattr(blueprint, "thumbnail_stat", None),
        mode="short",
    )
    hook_lint = score_spoken_hook(blueprint.scenes[0].narration, mode="short")
    lint_summary = (
        f"PackagingScore={pkg_lint['score']}/100 (issues={pkg_lint['issues'] or ['none']}) | "
        f"HookScore={hook_lint['verdict']}/100 (formula={hook_lint['formula']}, weakest={hook_lint['weakest']})"
    )

    prompt = (
        "Audit this YouTube Short draft for YPP 'Inauthentic Content' risk, factual accuracy, "
        "US viewer retention, and policy compliance.\n\n"
        f"Source Brief:\n{format_topic_brief(topic)}\n\n"
        f"Packaging & Hook Linter:\n{lint_summary}\n\n"
        f"Draft JSON:\n{json.dumps(blueprint.model_dump(), indent=2)}\n\n"
        "Score factual_score and retention_score from 1 to 10.\n"
        "Reject (`approved=false`) if:\n"
        "- It invents unsupported numbers/claims contradicting the source, OR spoken narration numbers mismatch on-screen scene numbers.\n"
        "- Title repeats `thumbnail_hook` words, buries the subject past mobile 40-char cutoff, or uses vague hype without concrete figures.\n"
        "- Scene 0 sounds like a slow Wikipedia definition, calm corporate statement ('Company X removes friction'), closes its curiosity gap prematurely ('because' / 'which means'), uses abstract non-numeric `hook_split` card labels (e.g. 'Hesitation' vs 'Habit') without real dollar/percent numbers, requests phone/analytics screen B-roll, or paraphrases `title` verbatim. (Showing stark dollar/number contrast on Scene 0 `hook_split` cards IS desired to open curiosity; only reject if Scene 0-1 narration prematurely explains the full hidden mechanism before middle scenes unfold.)\n"
        "- The script reads as a flat linear list with no earned assumption-vs-twist contrast (`A -> B`) or uses leaky transition filler ('Moving on to', 'Another factor is').\n"
        "- Visual cards parrot the full spoken narration sentence, OR `quote_highlight` uses generic unverified attributions like 'Financial Analysts'.\n"
        "- Narration uses stiff academic AI clichés instead of crisp spoken American English.\n"
        "- The final loop_closer narration does not connect grammatically into Scene 0's first word.\n"
        "- It gives personalized investing, medical, or legal advice.\n"
        "- Visual text exceeds container lengths or feels repetitive."
    )
    dto = _generate_structured(
        client,
        model,
        prompt,
        GeminiCriticDTO,
        temperature=0.1,
        backup_clients=backup_clients,
    )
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


def _apply_nvidia_cross_critic(
    *,
    topic: TopicCandidate,
    blueprint: ShortBlueprint,
    verdict: CriticVerdict,
    nvidia_keys: list[str],
    nvidia_model: str,
) -> CriticVerdict:
    """Run an independent second-opinion factual/YPP check via NVIDIA NIM when configured."""
    if not nvidia_keys or not verdict.approved:
        return verdict
    prompt = (
        "Audit this YouTube draft for YPP 'Inauthentic Content' risk, factual accuracy, "
        "US viewer retention, and policy compliance.\n\n"
        f"Source Brief:\n{format_topic_brief(topic)}\n\n"
        f"Draft JSON:\n{json.dumps(blueprint.model_dump(), indent=2)}"
    )
    nim_dto = _nvidia_generate_structured(
        nvidia_keys=nvidia_keys,
        primary_model=nvidia_model,
        system_prompt=(
            "You are a strict fact-checker and YouTube compliance auditor. "
            "Output ONLY valid JSON matching keys: approved (bool), factual_score (int 1-10), "
            "retention_score (int 1-10), policy_safe (bool), reasons (list of strings)."
        ),
        user_prompt=prompt,
        schema=GeminiCriticDTO,
        temperature=0.05,
        max_tokens=900,
    )
    if nim_dto is not None:
        nim_fact = max(1, min(10, nim_dto.factual_score))
        nim_ret = max(1, min(10, nim_dto.retention_score))
        print(f"[critic] NVIDIA cross-check: safe={nim_dto.policy_safe} fact={nim_fact}/10 ret={nim_ret}/10")
        if not nim_dto.policy_safe or nim_fact < 6:
            verdict.approved = False
            verdict.policy_safe = verdict.policy_safe and nim_dto.policy_safe
            verdict.factual_score = min(verdict.factual_score, nim_fact)
            verdict.reasons.extend(nim_dto.reasons or ["NVIDIA cross-critic flagged factual/policy risk"])
    return verdict


def _tag_to_hashtag(tag: str) -> str:
    tokens = re.findall(r"[A-Za-z0-9]+", tag)
    if not tokens:
        return ""
    joined = "".join(t[:1].upper() + t[1:] for t in tokens[:3])
    return f"#{joined}" if 2 <= len(joined) <= 28 else ""


def optimize_youtube_tags(
    raw_tags: list[str],
    *,
    sub_niche: str,
    topic: TopicCandidate | None = None,
    is_longform: bool = False,
) -> list[str]:
    """Assemble 4-bucket brand/entity/search/category tags within YouTube's 500-char limit."""
    brand_tags = [
        "American Markup",
        "American Markup Deep Dive" if is_longform else "American Markup Shorts",
        "US business explained",
    ]
    niche_tags = list(SUBNICHE_CLUSTER_TAGS.get(sub_niche, SUBNICHE_CLUSTER_TAGS["consumer_economics"]))
    topic_kw = list(topic.keywords) if topic and topic.keywords else []

    candidates: list[str] = []
    candidates.extend(brand_tags)
    for t in raw_tags:
        clean = re.sub(r"\s+", " ", t.replace("#", "")).strip()
        if clean and clean.lower() not in {"shorts", "short", "youtube shorts"}:
            candidates.append(clean)
    candidates.extend(topic_kw)
    candidates.extend(niche_tags)

    out: list[str] = []
    seen: set[str] = set()
    total_chars = 0
    for item in candidates:
        clean = re.sub(r"\s+", " ", item.replace("#", "")).strip()[:48]
        key = clean.lower()
        if not clean or len(clean) < 2 or key in seen:
            continue
        added_chars = len(clean) + (2 if out else 0)
        if len(out) >= 14 or (len(out) >= 6 and total_chars + added_chars > 470):
            break
        seen.add(key)
        out.append(clean)
        total_chars += added_chars
    return out


def format_pinned_comment(comment: str, *, max_chars: int = 220) -> str:
    """Pair a concise two-choice viewer question with a subscribe prompt."""
    clean = re.sub(r"\s+", " ", (comment or "")).strip()
    clean = re.sub(r"\s*Drop your take(?: below)?[.!]*$", "", clean, flags=re.IGNORECASE).strip()
    if not clean:
        clean = "Smart business strategy or sneaky consumer markup?"
    if clean[-1] not in {"?", "!", "."}:
        clean = f"{clean}?"
    if "subscribe" in clean.lower():
        return clean[:max_chars]

    combined = f"{clean}\n{PINNED_SUBSCRIBE_SUFFIX}"
    if len(combined) <= max_chars:
        return combined
    short_suffix = "👇 Vote & subscribe for daily 3 PM ET breakdowns."
    if len(clean) + 1 + len(short_suffix) <= max_chars:
        return f"{clean}\n{short_suffix}"
    return clean[:max_chars]


def _clean_description_body(raw_desc: str, topic: TopicCandidate, title: str, *, max_chars: int) -> str:
    body = re.sub(r"\s+", " ", raw_desc or "").strip()
    body = re.sub(r"\bSource:\s*[^.\n]+(?:\([^\)]*\))?\.?", " ", body, flags=re.IGNORECASE)
    body = re.sub(r"https?://\S+", " ", body)
    body = re.sub(r"(?:^|\s)#[A-Za-z][A-Za-z0-9_]*", " ", body)
    body = re.sub(r"\(\s*\)", " ", body)
    if topic.source_name:
        escaped_src = re.escape(topic.source_name.strip())
        body = re.sub(rf"\b{escaped_src}\b\.?", " ", body, flags=re.IGNORECASE)
    body = re.sub(r"\s+", " ", body).strip(" .-|,;()")
    if title and body.lower().startswith(title.strip().lower()):
        trimmed = body[len(title.strip()) :].strip(" .-|,:;")
        if len(trimmed) >= 24:
            body = trimmed
    if len(body) < 24:
        body = re.sub(r"\s+", " ", topic.summary or "").strip()
    if len(body) > max_chars:
        clipped = body[: max_chars - 1].rsplit(" ", 1)[0].rstrip(" ,;:-")
        body = f"{clipped}…"
    elif body and body[-1] not in {".", "!", "?", "…"}:
        body = f"{body}."
    return body


def format_seo_description(
    blueprint: ShortBlueprint | LongFormBlueprint,
    topic: TopicCandidate,
    *,
    is_longform: bool = False,
) -> str:
    """Format a clean YouTube description with SEO summary, subscribe CTA, source link, and bottom hashtags."""
    body = _clean_description_body(
        blueprint.description,
        topic,
        blueprint.title,
        max_chars=420 if is_longform else 260,
    )

    hashtags: list[str] = ["#DeepDive" if is_longform else "#Shorts"]
    seen_ht = {h.lower() for h in hashtags}
    for tag in blueprint.tags:
        ht = _tag_to_hashtag(tag)
        if not ht:
            continue
        low = ht.lower()
        if low in seen_ht or low in {"#shorts", "#short", "#deepdive", "#americanmarkup", "#americanmarkupshorts", "#americanmarkupdeepdive"}:
            continue
        seen_ht.add(low)
        hashtags.append(ht)
        if len(hashtags) >= 3:
            break
    if "#americanmarkup" not in seen_ht:
        hashtags.append("#AmericanMarkup")

    if is_longform:
        formatted = (
            f"{body}\n\n"
            f"🔔 New US money & tech math daily at 3 PM ET — Subscribe: {CHANNEL_SUBSCRIBE_URL}\n"
            f"📊 Full dispatches & wire: {NEWSROOM_SITE_URL}\n"
            f"Source: {topic.source_name} ({topic.source_url})\n\n"
            f"{' '.join(hashtags)}"
        )
    else:
        # Keep clickable external URLs off Shorts descriptions so new-channel anti-spam filters allow Shorts Shelf seeds
        formatted = (
            f"{body}\n\n"
            f"🔔 New US money breakdowns daily at 3 PM ET — Subscribe on @americanmarkup\n"
            f"Source: {topic.source_name}\n\n"
            f"{' '.join(hashtags)}"
        )
    limit = 4200 if is_longform else 1450
    return formatted[:limit]


def _select_meta_hashtags(
    tags: list[str],
    sub_niche: str,
    *,
    limit: int,
) -> list[str]:
    """Select clean Meta Reels hashtags (zero #Shorts/#YouTube contamination)."""
    blocked = {"#shorts", "#short", "#youtubeshorts", "#deepdive", "#americanmarkupshorts", "#americanmarkupdeepdive"}
    chosen: list[str] = ["#AmericanMarkup"]
    seen = {"#americanmarkup"}

    for tag in tags:
        ht = _tag_to_hashtag(tag)
        low = ht.lower()
        if not ht or low in seen or low in blocked:
            continue
        seen.add(low)
        chosen.append(ht)
        if len(chosen) >= limit:
            return chosen

    for fallback_ht in META_NICHE_HASHTAGS.get(sub_niche, META_NICHE_HASHTAGS["consumer_economics"]):
        low = fallback_ht.lower()
        if low in seen or low in blocked:
            continue
        seen.add(low)
        chosen.append(fallback_ht)
        if len(chosen) >= limit:
            break
    return chosen


def _strip_youtube_markers(raw_text: str) -> str:
    """Remove YouTube-specific links, hashtags, and subscribe CTAs from Meta Reels copy."""
    text = re.sub(r"https?://\S+", " ", raw_text or "")
    text = re.sub(r"(?:^|\s)#(?:shorts?|youtubeshorts|deepdive)\b", " ", text, flags=re.IGNORECASE)
    text = re.sub(r"(?:^|\s)#[A-Za-z][A-Za-z0-9_]*", " ", text)
    text = re.sub(r"👇\s*Vote\b.*$", "", text, flags=re.IGNORECASE | re.MULTILINE)
    text = re.sub(r"🔔\s*New US money\b.*$", "", text, flags=re.IGNORECASE | re.MULTILINE)
    text = re.sub(r"\bSubscribe(?:\s+on\s+@americanmarkup|\s+for\b[^.\n]*)\.?$", "", text, flags=re.IGNORECASE | re.MULTILINE)
    text = re.sub(r"[ \t]+", " ", text)
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    return "\n".join(lines).strip()


def _extract_debate_question(pinned_comment: str) -> str:
    """Extract a clean platform-neutral debate question from pinned_comment."""
    first_line = (pinned_comment or "").splitlines()[0] if pinned_comment else ""
    cleaned = _strip_youtube_markers(first_line)
    cleaned = re.sub(r"\s*Drop your take(?: below)?[.!]*$", "", cleaned, flags=re.IGNORECASE).strip()
    if len(cleaned) < 12:
        return "Fair pricing model or sneaky consumer markup?"
    if cleaned[-1] not in {"?", "!"}:
        cleaned = f"{cleaned}?"
    return cleaned[:140]


def _meta_topic_context(
    blueprint: ShortBlueprint,
    topic: TopicCandidate | None,
) -> tuple[str, TopicCandidate]:
    """Resolve source label and fallback TopicCandidate for Meta Reels caption formatting."""
    source_name = topic.source_name.strip() if topic and topic.source_name else ""
    resolved_topic = topic or TopicCandidate(
        slug="meta-caption",
        title=blueprint.title,
        source_name=source_name or "Primary Filing",
        source_url="https://americanmarkup.site/",
        summary=blueprint.description,
    )
    return source_name, resolved_topic


def format_instagram_caption(
    blueprint: ShortBlueprint,
    topic: TopicCandidate | None = None,
) -> str:
    """Format an Instagram Reels caption: above-the-fold hook, source credit, Save/Follow CTA, and 4-5 niche hashtags."""
    source_name, resolved_topic = _meta_topic_context(blueprint, topic)
    hook_line = _clean_youtube_title(blueprint.title)[:115]
    raw_ig = _strip_youtube_markers(blueprint.instagram_caption)
    if len(raw_ig) >= 35:
        body_block = raw_ig[:520]
    else:
        summary = _clean_description_body(blueprint.description, resolved_topic, blueprint.title, max_chars=240)
        body_block = f"{hook_line}\n\n{summary}"

    if source_name and source_name.lower() not in body_block.lower() and "source:" not in body_block.lower():
        body_block = f"{body_block}\nSource: {source_name}"

    cta_line = (
        ""
        if "follow @americanmarkup" in body_block.lower() or "save this" in body_block.lower()
        else "\n\nSave this breakdown & follow @americanmarkup for daily US money math."
    )
    hashtags = " ".join(_select_meta_hashtags(blueprint.tags, blueprint.sub_niche, limit=5))
    return f"{body_block}{cta_line}\n\n{hashtags}"[:2200]


def format_facebook_caption(
    blueprint: ShortBlueprint,
    topic: TopicCandidate | None = None,
) -> str:
    """Format a Facebook Reels caption optimized for comments, shares, and zero outbound-link penalties."""
    source_name, resolved_topic = _meta_topic_context(blueprint, topic)
    debate_q = _extract_debate_question(blueprint.pinned_comment)
    raw_fb = _strip_youtube_markers(blueprint.facebook_caption)
    if len(raw_fb) >= 35:
        first_line = raw_fb.splitlines()[0]
        lead_block = raw_fb[:520] if "?" in first_line[:140] else f"{debate_q}\n\n{raw_fb[:480]}"
    else:
        summary = _clean_description_body(blueprint.description, resolved_topic, blueprint.title, max_chars=240)
        lead_block = f"{debate_q}\n\n{summary}"

    source_line = (
        f"\nSource: {source_name}"
        if source_name and source_name.lower() not in lead_block.lower() and "source:" not in lead_block.lower()
        else ""
    )
    cta_line = (
        ""
        if "tag someone" in lead_block.lower() or "your take" in lead_block.lower()
        else "\n\nTag someone who pays this every week and tell us your take below."
    )
    hashtags = " ".join(_select_meta_hashtags(blueprint.tags, blueprint.sub_niche, limit=3))
    return f"{lead_block}{source_line}{cta_line}\n\n{hashtags}"[:2200]


def apply_packaging_upgrades(
    blueprint: ShortBlueprint | LongFormBlueprint,
    topic: TopicCandidate,
    *,
    is_longform: bool = False,
):
    """Apply clean SEO description, 4-bucket tags, subscriber-converting comment, and Meta Reels copy."""
    upgraded_tags = optimize_youtube_tags(
        blueprint.tags,
        sub_niche=blueprint.sub_niche,
        topic=topic,
        is_longform=is_longform,
    )
    temp_bp = blueprint.model_copy(update={"tags": upgraded_tags})
    max_comment = 240 if is_longform else 220
    updates: dict[str, Any] = {
        "title": _clean_youtube_title(blueprint.title),
        "description": format_seo_description(temp_bp, topic, is_longform=is_longform),
        "pinned_comment": format_pinned_comment(blueprint.pinned_comment, max_chars=max_comment),
    }
    if not is_longform and isinstance(temp_bp, ShortBlueprint):
        updates["instagram_caption"] = format_instagram_caption(temp_bp, topic)
        updates["facebook_caption"] = format_facebook_caption(temp_bp, topic)
    return temp_bp.model_copy(update=updates)


def _draft_and_review_topic(
    *,
    client: genai.Client,
    model: str,
    topic: TopicCandidate,
    weights: dict[str, dict[str, float]],
    max_attempts: int,
    preferred_hook_style: str | None = None,
    preferred_hook_variant: str | None = None,
    backup_clients: list[genai.Client] | None = None,
    nvidia_keys: list[str] | None = None,
    nvidia_model: str = "qwen/qwen4-35b-a3b",
) -> tuple[ShortBlueprint | None, CriticVerdict | None, Exception | None]:
    feedback: list[str] | None = None
    last_blueprint: ShortBlueprint | None = None
    last_verdict: CriticVerdict | None = None
    last_error: Exception | None = None

    winning_hook = _generate_winning_hook(
        client=client,
        backup_clients=backup_clients or [],
        gemini_model=model,
        nvidia_keys=nvidia_keys or [],
        nvidia_model=nvidia_model,
        topic=topic,
        preferred_hook_variant=preferred_hook_variant,
    )

    for _ in range(max_attempts):
        try:
            blueprint = generate_blueprint(
                client,
                model,
                topic,
                weights,
                feedback=feedback,
                preferred_hook_style=preferred_hook_style,
                preferred_hook_variant=preferred_hook_variant,
                backup_clients=backup_clients,
                winning_hook=winning_hook,
            )
        except (ValidationError, ValueError) as exc:
            last_error = exc
            feedback = [f"Schema/length validation failed: {_format_validation_feedback(exc)}"]
            continue

        review_params = inspect.signature(review_blueprint).parameters
        if "backup_clients" in review_params or any(
            p.kind is inspect.Parameter.VAR_KEYWORD for p in review_params.values()
        ):
            verdict = review_blueprint(
                client, model, topic, blueprint, backup_clients=backup_clients
            )
        else:
            verdict = review_blueprint(client, model, topic, blueprint)
        verdict = _apply_nvidia_cross_critic(
            topic=topic,
            blueprint=blueprint,
            verdict=verdict,
            nvidia_keys=nvidia_keys or [],
            nvidia_model=nvidia_model,
        )
        last_blueprint = blueprint
        last_verdict = verdict
        if verdict.approved:
            blueprint = apply_packaging_upgrades(blueprint, topic, is_longform=False)
            return blueprint, verdict, None
        feedback = verdict.reasons or ["Improve hook urgency and factual precision."]

    return last_blueprint, last_verdict, last_error


def _build_rotating_gemini_clients(
    api_key: str,
    api_keys: list[str] | None,
    seed_key: str,
    timeout_ms: int = 20_000,
) -> list[genai.Client]:
    pool: list[str] = []
    for raw in [*(api_keys or []), api_key]:
        clean = (raw or "").strip()
        if clean and clean not in pool:
            pool.append(clean)
    if not pool:
        raise ValueError("GEMINI_API_KEY is not configured")

    start = (
        int.from_bytes(hashlib.sha256(seed_key.encode("utf-8")).digest()[:4], "big") % len(pool)
        if seed_key and len(pool) > 1
        else 0
    )
    rotated = pool[start:] + pool[:start]
    # Single-attempt HTTP per client so key-pool & Flash-model fallback switch immediately
    opts = types.HttpOptions(timeout=timeout_ms, retry_options=types.HttpRetryOptions(attempts=1))
    return [genai.Client(api_key=k, http_options=opts) for k in rotated]


def synthesize_dynamic_topics(
    *,
    api_key: str,
    model: str,
    recent_rows: list[dict[str, Any]],
    count: int = 5,
    seed_key: str = "",
    api_keys: list[str] | None = None,
    nvidia_api_keys: list[str] | None = None,
    nvidia_model: str = "qwen/qwen4-35b-a3b",
) -> list[TopicCandidate]:
    """Generate fresh, verifiable US business/consumer-markup topics when evergreen pool runs low."""
    clients = _build_rotating_gemini_clients(api_key, api_keys, seed_key)
    client, backup_clients = clients[0], clients[1:]

    recent_titles = [str(r.get("title", "")).strip() for r in recent_rows[:60] if r.get("title")]
    avoid_block = "\n".join(f"- {t}" for t in recent_titles[:35]) or "- (none)"
    prompt = f"""You are the lead research producer for "American Markup", a US consumer economics & corporate business-math channel.
Generate {max(3, min(8, count))} completely NEW, evergreen US business or everyday consumer pricing breakdowns (different companies, fees, or mechanisms from everything below).

RECENT TOPICS TO STRICTLY AVOID REPEATING:
{avoid_block}

RULES FOR EVERY GENERATED TOPIC:
1. Must expose a real, widely documented US consumer cost, fee, margin, or corporate business model (e.g., car dealership F&I vs car margin, Razor/coffee pod lock-in, hospital chargemaster pricing, AppleCare+/retail protection margins, dynamic ticket/hotel pricing, baggage fee tax loopholes, supermarket end-cap slotting fees, auto-insurance float/telematics, fast-food drive-thru upsells, cloud egress fees).
2. Stay 100% factual: cite ONLY real official US government agencies (https://www.ftc.gov/, https://www.consumerfinance.gov/, https://www.sec.gov/, https://www.bls.gov/, https://www.transportation.gov/) or official investor-relations pages. Never fabricate obscure URLs or statistics you aren't certain exist.
3. Provide crisp 2-3 sentence `summary` explaining the exact consumer stake + company incentive cleanly.
4. `slug`: kebab-case prefixed with `dyn-`; `title`: 25-90 chars curiosity question/hook; `keywords`: 4-6 lowercase single-word tags."""

    batch: DynamicTopicBatchPayload | None = None
    ctx_token = _BACKUP_CLIENTS_CTX.set(backup_clients)
    try:
        try:
            batch = _generate_structured(
                client,
                model,
                prompt,
                DynamicTopicBatchPayload,
                temperature=0.65,
                backup_clients=backup_clients,
            )
        except Exception:
            batch = _nvidia_generate_structured(
                nvidia_keys=nvidia_api_keys or [],
                primary_model=nvidia_model,
                system_prompt="Generate factual US business & consumer economics topics. Output ONLY valid JSON.",
                user_prompt=prompt,
                schema=DynamicTopicBatchPayload,
                temperature=0.5,
                max_tokens=2400,
            )
    finally:
        _BACKUP_CLIENTS_CTX.reset(ctx_token)

    if not batch:
        return []

    out: list[TopicCandidate] = []
    for item in batch.topics:
        try:
            url = item.source_url.strip()
            if not url.startswith("https://"):
                url = "https://www.ftc.gov/"
            cand = TopicCandidate(
                slug=re.sub(r"[^a-z0-9-]+", "-", item.slug.lower()).strip("-")[:120] or "dyn-us-markup",
                title=item.title.strip()[:200],
                source_name=item.source_name.strip()[:80] or "US Business Case Bank",
                source_url=url,
                summary=item.summary.strip()[:1800],
                keywords=[re.sub(r"[^a-z0-9]+", "", k.lower()) for k in item.keywords if k.strip()][:8],
            )
            if not is_similar_to_recent(cand, recent_rows) and not is_similar_to_recent(cand, [t.model_dump() for t in out]):
                out.append(cand)
        except Exception:
            continue

    out.sort(key=score_us_money_appeal, reverse=True)
    print(f"[discovery] Synthesized {len(out)} novel dynamic US business topics.")
    return out


def create_verified_blueprint(
    api_key: str,
    model: str,
    candidates: list[TopicCandidate],
    weights: dict[str, dict[str, float]],
    max_attempts: int = 3,
    max_topic_fallbacks: int = 2,
    on_topic_rejected: Callable[[TopicCandidate, list[str]], None] | None = None,
    seed_key: str = "",
    api_keys: list[str] | None = None,
    nvidia_api_keys: list[str] | None = None,
    nvidia_model: str = "qwen/qwen4-35b-a3b",
) -> tuple[TopicCandidate, ShortBlueprint, CriticVerdict]:
    """Select best topic, run 3-Hook Shootout, draft blueprint, and pass multi-LLM Critic QA."""
    clients = _build_rotating_gemini_clients(api_key, api_keys, seed_key)
    client, backup_clients = clients[0], clients[1:]

    ctx_token = _BACKUP_CLIENTS_CTX.set(backup_clients)
    nim_keys_token = _NVIDIA_KEYS_CTX.set(nvidia_api_keys or [])
    nim_model_token = _NVIDIA_MODEL_CTX.set(nvidia_model)
    try:
        primary = select_best_topic(client, model, candidates)
        ordered_topics = [primary] + [c for c in candidates if c.slug != primary.slug]
        topic_pool = ordered_topics[: max(1, max_topic_fallbacks)]
        target_hook = pick_preferred_hook_style(weights, seed_key or primary.slug)
        target_variant = pick_preferred_hook_variant(weights, seed_key or primary.slug)

        last_topic = primary
        last_blueprint: ShortBlueprint | None = None
        last_verdict: CriticVerdict | None = None
        last_error: Exception | None = None

        for idx, raw_topic in enumerate(topic_pool):
            topic = enrich_topic_context(raw_topic)
            bp, verdict, err = _draft_and_review_topic(
                client=client,
                model=model,
                topic=topic,
                weights=weights,
                max_attempts=max_attempts,
                preferred_hook_style=target_hook,
                preferred_hook_variant=target_variant,
                backup_clients=backup_clients,
                nvidia_keys=nvidia_api_keys,
                nvidia_model=nvidia_model,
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
    finally:
        _BACKUP_CLIENTS_CTX.reset(ctx_token)
        _NVIDIA_KEYS_CTX.reset(nim_keys_token)
        _NVIDIA_MODEL_CTX.reset(nim_model_token)


class VisionBrollChoice(BaseModel):
    """Gemini Flash Vision selection ranking top B-roll candidate thumbnails."""

    best_index: int
    reason: str = ""


def pick_broll_thumbnail_index(
    thumb_jpegs: list[bytes],
    query: str,
    scene_context: str,
    *,
    client: genai.Client,
    model: str = "gemini-2.5-flash",
    backup_clients: list[genai.Client] | None = None,
) -> int:
    """Rank up to 4 candidate B-roll thumbnails using Gemini Vision for semantic subject + composition."""
    sample = thumb_jpegs[:4]
    if len(sample) < 2:
        return 0
    prompt = (
        "Pick the single best vertical B-roll video thumbnail (0-based `best_index`) for this YouTube Short scene.\n"
        f"Target query: {query}\nScene context: {scene_context}\n"
        "Selection rules:\n"
        "1. Physically depicts the real-world topic/object cleanly.\n"
        "2. Clean uncluttered top-half background so bold overlay headline stays readable.\n"
        "3. NO computer/phone screens, charts, distracting text/logos, or harsh white walls."
    )
    parts = [types.Part.from_bytes(data=jb, mime_type="image/jpeg") for jb in sample]
    choice = _generate_structured(
        client,
        model or "gemini-2.5-flash",
        [prompt, *parts],  # type: ignore[arg-type]
        VisionBrollChoice,
        temperature=0.05,
        backup_clients=backup_clients,
    )
    idx = int(choice.best_index)
    return idx if 0 <= idx < len(sample) else 0


def build_broll_vision_selector(
    *,
    api_key: str,
    api_keys: list[str] | None = None,
    seed_key: str = "",
) -> Callable[[list[bytes], str, str], int] | None:
    """Create a fast fault-tolerant Vision callback for Stage 0/1 B-roll picking."""
    if not (api_key or "").strip() or api_key == "dummy":
        return None
    clients = _build_rotating_gemini_clients(api_key, api_keys, seed_key, timeout_ms=15_000)
    client, backup_clients = clients[0], clients[1:]

    def _selector(thumbs: list[bytes], query: str, scene_context: str) -> int:
        return pick_broll_thumbnail_index(
            thumbs,
            query,
            scene_context,
            client=client,
            model="gemini-2.5-flash",
            backup_clients=backup_clients,
        )

    return _selector
