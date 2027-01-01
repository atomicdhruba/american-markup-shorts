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


SfxName = Literal[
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
]
HookVariant = Literal["price_shock", "receipt_zoom", "split_stack", "spotlight_stat"]
VisualMode = Literal["clay_cartoon", "macro_object"]
VisualRigId = Literal[
    "card_terminal",
    "receipt_printer",
    "shrink_package",
    "ai_chip_server",
    "subscription_vault",
    "money_flow_scale",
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
    "custom_diorama",
]
DioramaLayout = Literal[
    "hero_center",
    "duo_comparison",
    "flow_pipeline",
    "cutaway_chamber",
    "stack_vs_board",
    "scale_fulcrum",
]
StudioSurfaceFinish = Literal[
    "walnut_wood",
    "brushed_steel",
    "slate_marble",
    "matte_concrete",
    "obsidian_glass",
    "clinical_corian",
]
StudioBackdropStyle = Literal[
    "vertical_louvers",
    "grid_blueprint",
    "vault_ribs",
    "tile_wall",
    "server_perforated",
    "clean_studio",
]
StudioPartFinish = Literal[
    "brushed_steel",
    "anodized_dark",
    "matte_ceramic",
    "smoked_glass",
    "copper_brass",
    "pharma_amber",
    "clinical_white",
    "cash_green",
    "alert_coral",
    "ice_cyan",
    "gold_alloy",
]
StudioPartMotion = Literal[
    "float_inspect",
    "spin_mechanism",
    "piston_compress",
    "fluid_fill",
    "flow_stream",
    "needle_surge",
    "xray_explode",
    "stamp_impact",
]
StudioPartRole = Literal[
    "hero",
    "left",
    "right",
    "conduit",
    "board",
    "accent",
]
StudioPartKind = Literal[
    "coffee_cup_cutaway",
    "pharma_autoinjector_pen",
    "pharma_vial_tray",
    "gpu_heatsink_module",
    "water_cooling_tower",
    "fuel_pump_unit",
    "oil_barrel_drum",
    "smartphone_slate",
    "curved_tv_monitor",
    "prescription_bottle",
    "grocery_carton_pack",
    "aluminum_soda_can",
    "sneaker_display_box",
    "graduation_cap_scroll",
    "airplane_tail_fin",
    "ev_battery_pack",
    "solar_panel_array",
    "ticket_kiosk_gate",
    "hydraulic_press_head",
    "gear_mechanism_box",
    "siphon_pipe_manifold",
    "balance_beam_scale",
    "led_price_billboard",
    "bar_pillar_cluster",
    "gauge_dial_console",
    "coin_mint_stack",
    "cash_bale_palette",
    "dossier_stamp_rig",
]
EnvironmentId = Literal[
    "retail_checkout",
    "grocery_aisle",
    "bank_vault_desk",
    "datacenter_aisle",
    "subscription_office",
    "warehouse_scale_bay",
    "trading_floor_wall",
    "airport_gate_desk",
    "clinic_pharmacy_counter",
    "port_customs_dock",
    "treasury_audit_room",
    "suburban_street_plot",
]
LightingMood = Literal[
    "warm_retail",
    "cold_tech",
    "noir_vault",
    "clinical_white",
    "market_neon",
    "daylight_terminal",
    "amber_industrial",
]
CameraFraming = Literal[
    "establishing_wide",
    "macro_tight",
    "low_hero",
    "top_cutaway",
    "over_shoulder",
    "side_profile",
    "aftermath_pullback",
]
TransitionKind = Literal[
    "hard_match",
    "whip_left",
    "whip_right",
    "dolly_through",
    "crane_tilt",
    "iris_reveal",
    "light_leak_warm",
]
CharacterMood = Literal["neutral", "worried", "shock", "smug", "skeptical"]
CharacterProp = Literal[
    "none",
    "wallet",
    "receipt",
    "card",
    "phone_bill",
    "boarding_pass",
    "bag",
    "dossier",
]
StoryShotMode = Literal[
    "full_world_action",
    "pov_hands_closeup",
    "over_shoulder_counter",
    "xray_mechanism_cutaway",
    "overhead_map_sweep",
    "climax_reveal_push",
]
ActorPose = Literal[
    "stand_idle",
    "walk_in",
    "slam_prop",
    "hand_over_prop",
    "count_cash_hands",
    "write_notebook",
    "tap_keypad",
    "scratch_chin_think",
    "point_at_board",
    "celebrate",
    "shock_recoil",
    "slump_exhausted",
]
CounterpartyRole = Literal[
    "none",
    "clerk",
    "banker",
    "executive",
    "doctor",
    "official",
    "friend",
]
PovActionKind = Literal[
    "none",
    "insert_card",
    "write_ledger",
    "count_cash",
    "circle_calendar",
    "hold_invoice",
    "tap_phone",
]
WorldPopupTone = Literal["neutral", "cash", "alert", "info"]
WorldPopupKind = Literal["pill", "check", "cross", "arrow_up", "arrow_down"]
CutawayStyle = Literal["cross_section", "exploded", "xray_shell"]
ShotType = Literal[
    "establishing_wide",
    "hand_macro",
    "cutaway_orbit",
    "mechanism_cu",
    "scale_drop_cu",
    "aftermath_pullback",
]

_ZACKD_VALID_MODES: frozenset[str] = frozenset({"clay_cartoon", "macro_object"})
# Core 6 rigs currently built in Three.js (kept stable for legacy router/tests until Wave 2 expands rigs/*).
_ZACKD_VALID_RIGS: frozenset[str] = frozenset(
    {
        "card_terminal",
        "receipt_printer",
        "shrink_package",
        "ai_chip_server",
        "subscription_vault",
        "money_flow_scale",
    }
)
# Full 16 specialist rigs + custom_diorama schema contract accepted by Pydantic models & validators.
_ZACKD_ALL_RIGS: frozenset[str] = _ZACKD_VALID_RIGS | frozenset(
    {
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
        "custom_diorama",
    }
)
_DIORAMA_LAYOUTS: tuple[DioramaLayout, ...] = (
    "hero_center",
    "duo_comparison",
    "flow_pipeline",
    "cutaway_chamber",
    "stack_vs_board",
    "scale_fulcrum",
)
_STUDIO_SURFACE_FINISHES: tuple[StudioSurfaceFinish, ...] = (
    "walnut_wood",
    "brushed_steel",
    "slate_marble",
    "matte_concrete",
    "obsidian_glass",
    "clinical_corian",
)
_STUDIO_BACKDROP_STYLES: tuple[StudioBackdropStyle, ...] = (
    "vertical_louvers",
    "grid_blueprint",
    "vault_ribs",
    "tile_wall",
    "server_perforated",
    "clean_studio",
)
_STUDIO_PART_FINISHES: tuple[StudioPartFinish, ...] = (
    "brushed_steel",
    "anodized_dark",
    "matte_ceramic",
    "smoked_glass",
    "copper_brass",
    "pharma_amber",
    "clinical_white",
    "cash_green",
    "alert_coral",
    "ice_cyan",
    "gold_alloy",
)
_STUDIO_PART_MOTIONS: tuple[StudioPartMotion, ...] = (
    "float_inspect",
    "spin_mechanism",
    "piston_compress",
    "fluid_fill",
    "flow_stream",
    "needle_surge",
    "xray_explode",
    "stamp_impact",
)
_STUDIO_PART_ROLES: tuple[StudioPartRole, ...] = (
    "hero",
    "left",
    "right",
    "conduit",
    "board",
    "accent",
)
_STUDIO_PART_KINDS: tuple[StudioPartKind, ...] = (
    "coffee_cup_cutaway",
    "pharma_autoinjector_pen",
    "pharma_vial_tray",
    "gpu_heatsink_module",
    "water_cooling_tower",
    "fuel_pump_unit",
    "oil_barrel_drum",
    "smartphone_slate",
    "curved_tv_monitor",
    "prescription_bottle",
    "grocery_carton_pack",
    "aluminum_soda_can",
    "sneaker_display_box",
    "graduation_cap_scroll",
    "airplane_tail_fin",
    "ev_battery_pack",
    "solar_panel_array",
    "ticket_kiosk_gate",
    "hydraulic_press_head",
    "gear_mechanism_box",
    "siphon_pipe_manifold",
    "balance_beam_scale",
    "led_price_billboard",
    "bar_pillar_cluster",
    "gauge_dial_console",
    "coin_mint_stack",
    "cash_bale_palette",
    "dossier_stamp_rig",
)
_VALID_DIORAMA_LAYOUTS: frozenset[str] = frozenset(_DIORAMA_LAYOUTS)
_VALID_STUDIO_SURFACES: frozenset[str] = frozenset(_STUDIO_SURFACE_FINISHES)
_VALID_STUDIO_BACKDROPS: frozenset[str] = frozenset(_STUDIO_BACKDROP_STYLES)
_VALID_STUDIO_PART_FINISHES: frozenset[str] = frozenset(_STUDIO_PART_FINISHES)
_VALID_STUDIO_PART_MOTIONS: frozenset[str] = frozenset(_STUDIO_PART_MOTIONS)
_VALID_STUDIO_PART_ROLES: frozenset[str] = frozenset(_STUDIO_PART_ROLES)
_VALID_STUDIO_PART_KINDS: frozenset[str] = frozenset(_STUDIO_PART_KINDS)
_ZACKD_VALID_ENVIRONMENTS: frozenset[str] = frozenset(
    {
        "retail_checkout",
        "grocery_aisle",
        "bank_vault_desk",
        "datacenter_aisle",
        "subscription_office",
        "warehouse_scale_bay",
    }
)
_ZACKD_ALL_ENVIRONMENTS: frozenset[str] = _ZACKD_VALID_ENVIRONMENTS | frozenset(
    {
        "trading_floor_wall",
        "airport_gate_desk",
        "clinic_pharmacy_counter",
        "port_customs_dock",
        "treasury_audit_room",
        "suburban_street_plot",
    }
)
_ZACKD_VALID_LIGHTING_MOODS: frozenset[str] = frozenset(
    {
        "warm_retail",
        "cold_tech",
        "noir_vault",
        "clinical_white",
        "market_neon",
        "daylight_terminal",
        "amber_industrial",
    }
)
_ZACKD_VALID_CAMERA_FRAMINGS: frozenset[str] = frozenset(
    {
        "establishing_wide",
        "macro_tight",
        "low_hero",
        "top_cutaway",
        "over_shoulder",
        "side_profile",
        "aftermath_pullback",
    }
)
_ZACKD_VALID_TRANSITION_KINDS: frozenset[str] = frozenset(
    {
        "hard_match",
        "whip_left",
        "whip_right",
        "dolly_through",
        "crane_tilt",
        "iris_reveal",
        "light_leak_warm",
    }
)
_ZACKD_VALID_CHARACTER_MOODS: frozenset[str] = frozenset(
    {"neutral", "worried", "shock", "smug", "skeptical"}
)
_ZACKD_VALID_CHARACTER_PROPS: frozenset[str] = frozenset(
    {
        "none",
        "wallet",
        "receipt",
        "card",
        "phone_bill",
        "boarding_pass",
        "bag",
        "dossier",
    }
)
_STORY_SHOT_MODES: tuple[StoryShotMode, ...] = (
    "full_world_action",
    "pov_hands_closeup",
    "over_shoulder_counter",
    "xray_mechanism_cutaway",
    "overhead_map_sweep",
    "climax_reveal_push",
)
_ACTOR_POSES: tuple[ActorPose, ...] = (
    "stand_idle",
    "walk_in",
    "slam_prop",
    "hand_over_prop",
    "count_cash_hands",
    "write_notebook",
    "tap_keypad",
    "scratch_chin_think",
    "point_at_board",
    "celebrate",
    "shock_recoil",
    "slump_exhausted",
)
_COUNTERPARTY_ROLES: tuple[CounterpartyRole, ...] = (
    "none",
    "clerk",
    "banker",
    "executive",
    "doctor",
    "official",
    "friend",
)
_POV_ACTION_KINDS: tuple[PovActionKind, ...] = (
    "none",
    "insert_card",
    "write_ledger",
    "count_cash",
    "circle_calendar",
    "hold_invoice",
    "tap_phone",
)
_WORLD_POPUP_TONES: tuple[WorldPopupTone, ...] = ("neutral", "cash", "alert", "info")
_WORLD_POPUP_KINDS: tuple[WorldPopupKind, ...] = (
    "pill",
    "check",
    "cross",
    "arrow_up",
    "arrow_down",
)
_VALID_STORY_SHOT_MODES: frozenset[str] = frozenset(_STORY_SHOT_MODES)
_VALID_ACTOR_POSES: frozenset[str] = frozenset(_ACTOR_POSES)
_VALID_COUNTERPARTY_ROLES: frozenset[str] = frozenset(_COUNTERPARTY_ROLES)
_VALID_POV_ACTION_KINDS: frozenset[str] = frozenset(_POV_ACTION_KINDS)
_VALID_WORLD_POPUP_TONES: frozenset[str] = frozenset(_WORLD_POPUP_TONES)
_VALID_WORLD_POPUP_KINDS: frozenset[str] = frozenset(_WORLD_POPUP_KINDS)
_ZACKD_VALID_CUTAWAYS: frozenset[str] = frozenset(
    {"cross_section", "exploded", "xray_shell"}
)
_HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
_ZACKD_DEFAULT_ENV_BY_RIG: dict[VisualRigId, EnvironmentId] = {
    "card_terminal": "retail_checkout",
    "receipt_printer": "subscription_office",
    "shrink_package": "grocery_aisle",
    "ai_chip_server": "datacenter_aisle",
    "subscription_vault": "bank_vault_desk",
    "money_flow_scale": "warehouse_scale_bay",
    "stock_ticker_tower": "trading_floor_wall",
    "airline_cabin_seat": "airport_gate_desk",
    "medical_billing_desk": "clinic_pharmacy_counter",
    "drive_thru_kiosk": "retail_checkout",
    "shipping_container": "port_customs_dock",
    "filing_ledger_press": "bank_vault_desk",
    "tax_match_vault": "treasury_audit_room",
    "housing_deed_model": "suburban_street_plot",
    "utility_grid_meter": "warehouse_scale_bay",
    "vehicle_dealer_lift": "port_customs_dock",
    "custom_diorama": "bank_vault_desk",
}
# Broad non-grocery analytical fallback rigs used only when a Short exceeds its 6-rig domain pool
# or Long-Form cooldown needs extra distinct sets without leaking cereal boxes into finance/IRS topics.
_ZACKD_ANALYTICAL_FALLBACK_RIGS: tuple[VisualRigId, ...] = (
    "money_flow_scale",
    "receipt_printer",
    "filing_ledger_press",
    "subscription_vault",
    "stock_ticker_tower",
    "card_terminal",
    "tax_match_vault",
    "utility_grid_meter",
    "shipping_container",
)
_ZACKD_ENV_ROTATION_ORDER: tuple[EnvironmentId, ...] = (
    "treasury_audit_room",
    "suburban_street_plot",
    "trading_floor_wall",
    "warehouse_scale_bay",
    "bank_vault_desk",
    "subscription_office",
    "datacenter_aisle",
    "port_customs_dock",
    "retail_checkout",
    "airport_gate_desk",
    "clinic_pharmacy_counter",
    "grocery_aisle",
)
_ZACKD_TOPIC_RIG_POOLS: tuple[tuple[tuple[str, ...], tuple[VisualRigId, ...]], ...] = (
    (
        ("housing", "rent", "mortgage", "real estate", "property tax", "home insurance", "homeowner", "homeowners", "landlord", "apartment", "lease"),
        ("housing_deed_model", "filing_ledger_press", "money_flow_scale", "subscription_vault", "card_terminal", "receipt_printer"),
    ),
    (
        ("irs", "retirement", "401k", "401(k)", "roth", "saver", "savers", "pension", "social security", "medicare", "treasury", "paycheck", "refund", "payroll", "ira", "tax return", "tax refund", "tax credit", "tax bracket", "income tax", "capital gains"),
        ("tax_match_vault", "filing_ledger_press", "subscription_vault", "money_flow_scale", "stock_ticker_tower", "receipt_printer"),
    ),
    (
        ("lawyer", "lawyers", "law firm", "attorney", "attorneys", "legal", "billable", "hourly billing", "retainer", "lawsuit", "sec", "10-k", "ftc", "doj", "antitrust", "ruling", "contract", "settlement", "filing", "filings", "regulation", "fine"),
        ("filing_ledger_press", "medical_billing_desk", "receipt_printer", "money_flow_scale", "subscription_vault", "tax_match_vault"),
    ),
    (
        ("airline", "airlines", "flight", "flights", "airport", "tsa", "boeing", "plane", "baggage", "carry-on", "delta", "united", "american airlines", "spirit", "frontier", "overbooking", "hotel", "resort fee", "airbnb"),
        ("airline_cabin_seat", "receipt_printer", "money_flow_scale", "filing_ledger_press", "shipping_container", "subscription_vault"),
    ),
    (
        ("hospital", "hospitals", "er bill", "medical", "healthcare", "clinic", "doctor", "pbm", "pharmacy", "drug", "prescription", "insulin", "copay", "deductible", "health insurance", "insurance"),
        ("medical_billing_desk", "receipt_printer", "filing_ledger_press", "money_flow_scale", "subscription_vault", "tax_match_vault"),
    ),
    (
        ("stock", "stocks", "market", "markets", "wall street", "s&p", "nasdaq", "etf", "earnings", "buyback", "dividend", "ipo", "fed", "interest rate", "bond", "yield", "short squeeze", "hedge fund"),
        ("stock_ticker_tower", "filing_ledger_press", "money_flow_scale", "subscription_vault", "tax_match_vault", "receipt_printer"),
    ),
    (
        ("tariff", "tariffs", "shipping", "freight", "container", "port", "customs", "supply chain", "import", "imports", "cargo", "logistics", "warehouse"),
        ("shipping_container", "money_flow_scale", "receipt_printer", "filing_ledger_press", "utility_grid_meter", "vehicle_dealer_lift"),
    ),
    (
        ("mcdonald", "mcdonalds", "fast food", "drive-thru", "burger", "doordash", "ubereats", "grubhub", "delivery", "restaurant", "diner", "tipping", "tip screen", "tip screens", "self checkout", "starbucks", "coffee"),
        ("drive_thru_kiosk", "receipt_printer", "card_terminal", "money_flow_scale", "subscription_vault", "filing_ledger_press"),
    ),
    (
        ("nvidia", "gpu", "gpus", "chip", "chips", "semiconductor", "openai", "chatgpt", "ai", "cloud", "server", "data center", "datacenter", "compute", "token", "tokens", "cuda", "tsmc", "microsoft", "apple", "tesla"),
        ("ai_chip_server", "stock_ticker_tower", "money_flow_scale", "shipping_container", "utility_grid_meter", "filing_ledger_press"),
    ),
    (
        ("utility", "utilities", "electric", "electricity", "power grid", "energy", "ev", "ev charging", "battery", "telecom", "phone plan", "internet", "cable", "water bill", "wireless", "broadband"),
        ("utility_grid_meter", "ai_chip_server", "money_flow_scale", "receipt_printer", "subscription_vault", "shipping_container"),
    ),
    (
        ("credit card", "debit card", "card", "swipe", "interchange", "visa", "mastercard", "amex", "chase", "sapphire", "bnpl", "pay-in-4", "klarna", "affirm", "gift card", "float", "stripe", "fintech", "bank"),
        ("card_terminal", "receipt_printer", "money_flow_scale", "subscription_vault", "filing_ledger_press", "stock_ticker_tower"),
    ),
    (
        ("subscription", "subscriptions", "membership", "costco", "prime", "netflix", "spotify", "gym", "warranty", "protection plan", "auto-renew", "renewal", "lock-in", "churn", "saas", "bundle", "ticketmaster", "concert"),
        ("subscription_vault", "receipt_printer", "filing_ledger_press", "money_flow_scale", "card_terminal", "stock_ticker_tower"),
    ),
    (
        ("car", "cars", "vehicle", "vehicles", "dealer", "dealership", "dealerships", "car loan", "auto loan", "auto insurance", "auto dealer", "automobile", "rideshare", "uber", "lyft"),
        ("vehicle_dealer_lift", "money_flow_scale", "receipt_printer", "card_terminal", "subscription_vault", "filing_ledger_press"),
    ),
    (
        ("shrinkflation", "shrink", "ounce", "ounces", "oz", "package", "packaging", "cereal", "chip bag", "chip bags", "snack bag", "snack bags", "grocery", "supermarket", "printer ink", "ink", "toner", "cartridge", "coffee pod", "keurig", "razor", "retail"),
        ("shrink_package", "receipt_printer", "money_flow_scale", "shipping_container", "card_terminal", "subscription_vault"),
    ),
    (
        ("tax", "taxes"),
        ("tax_match_vault", "filing_ledger_press", "subscription_vault", "money_flow_scale", "stock_ticker_tower", "receipt_printer"),
    ),
)

_ZACKD_TOPIC_ENV_ROTATIONS: tuple[tuple[tuple[str, ...], tuple[EnvironmentId, ...]], ...] = (
    (
        (
            "housing",
            "rent",
            "mortgage",
            "real estate",
            "property tax",
            "home insurance",
            "homeowner",
            "homeowners",
            "landlord",
            "apartment",
            "lease",
        ),
        ("suburban_street_plot", "bank_vault_desk", "treasury_audit_room", "subscription_office"),
    ),
    (
        (
            "ozempic",
            "wegovy",
            "glp-1",
            "glp1",
            "mounjaro",
            "zepbound",
            "insulin",
            "pharma",
            "pharmacy",
            "pbm",
            "prescription",
            "medication",
            "drug",
            "drugs",
            "pill",
            "hospital",
            "hospitals",
            "clinic",
            "doctor",
            "medical",
            "healthcare",
            "er bill",
            "copay",
            "deductible",
            "health insurance",
            "novo nordisk",
            "eli lilly",
            "pfizer",
            "autoinjector",
            "injection",
        ),
        (
            "clinic_pharmacy_counter",
            "treasury_audit_room",
            "datacenter_aisle",
            "warehouse_scale_bay",
            "subscription_office",
        ),
    ),
    (
        (
            "irs",
            "retirement",
            "401k",
            "401(k)",
            "roth",
            "saver",
            "savers",
            "pension",
            "social security",
            "medicare",
            "treasury",
            "paycheck",
            "refund",
            "payroll",
            "ira",
            "tax return",
            "tax refund",
            "tax credit",
            "tax bracket",
            "income tax",
            "capital gains",
        ),
        ("treasury_audit_room", "bank_vault_desk", "subscription_office", "trading_floor_wall"),
    ),
    (
        (
            "airline",
            "airlines",
            "flight",
            "flights",
            "airport",
            "tsa",
            "boeing",
            "plane",
            "baggage",
            "carry-on",
            "delta",
            "united",
            "american airlines",
            "spirit",
            "frontier",
            "overbooking",
            "hotel",
            "resort fee",
            "airbnb",
            "ticket",
            "tickets",
            "ticketmaster",
            "live nation",
            "concert",
            "concerts",
            "stadium",
            "travel",
        ),
        ("airport_gate_desk", "retail_checkout", "trading_floor_wall", "subscription_office"),
    ),
    (
        (
            "nvidia",
            "gpu",
            "gpus",
            "h100",
            "h200",
            "blackwell",
            "cuda",
            "chip",
            "chips",
            "semiconductor",
            "tsmc",
            "amd",
            "intel",
            "data center",
            "datacenter",
            "cooling water",
            "cooling",
            "openai",
            "chatgpt",
            "anthropic",
            "claude",
            "ai",
            "cloud",
            "server",
            "compute",
            "token",
            "tokens",
            "inference",
            "llm",
            "water bill",
            "internet",
            "broadband",
            "microsoft",
            "apple",
        ),
        (
            "datacenter_aisle",
            "warehouse_scale_bay",
            "trading_floor_wall",
            "port_customs_dock",
            "treasury_audit_room",
        ),
    ),
    (
        (
            "gas",
            "gasoline",
            "oil",
            "crude",
            "opec",
            "fuel",
            "refinery",
            "diesel",
            "petrol",
            "barrel",
            "solar",
            "rooftop",
            "ev",
            "electric vehicle",
            "ev charging",
            "tesla",
            "battery",
            "charging",
            "power grid",
            "utility",
            "utilities",
            "electric",
            "electricity",
            "power bill",
            "energy",
            "car",
            "cars",
            "vehicle",
            "vehicles",
            "auto",
            "auto insurance",
            "car insurance",
            "dealer",
            "dealership",
            "dealerships",
            "car loan",
            "auto loan",
            "automobile",
            "uber",
            "lyft",
            "rideshare",
        ),
        (
            "port_customs_dock",
            "warehouse_scale_bay",
            "suburban_street_plot",
            "trading_floor_wall",
            "retail_checkout",
        ),
    ),
    (
        ("insurance",),
        (
            "clinic_pharmacy_counter",
            "treasury_audit_room",
            "datacenter_aisle",
            "warehouse_scale_bay",
            "subscription_office",
        ),
    ),
    (
        (
            "starbucks",
            "coffee",
            "cafe",
            "latte",
            "espresso",
            "dunkin",
            "frappuccino",
            "beverage",
            "tea",
            "stored value",
            "mcdonald",
            "mcdonalds",
            "fast food",
            "drive-thru",
            "burger",
            "doordash",
            "ubereats",
            "grubhub",
            "delivery",
            "restaurant",
            "diner",
            "tipping",
            "tip screen",
            "tip screens",
            "self checkout",
            "grocery",
            "groceries",
            "supermarket",
            "cereal",
            "shrinkflation",
            "shrink",
            "ounce",
            "ounces",
            "oz",
            "chip bag",
            "snack bag",
            "soda",
            "cola",
            "pepsi",
            "coke",
            "costco",
            "walmart",
            "target",
            "carton",
            "milk",
            "egg",
            "eggs",
            "retail",
            "sneaker",
            "sneakers",
            "nike",
            "shoe",
            "shoes",
            "printer ink",
            "ink",
            "toner",
            "cartridge",
            "coffee pod",
            "keurig",
            "razor",
        ),
        (
            "retail_checkout",
            "grocery_aisle",
            "subscription_office",
            "warehouse_scale_bay",
            "bank_vault_desk",
        ),
    ),
    (
        (
            "credit card",
            "debit card",
            "interchange",
            "visa",
            "mastercard",
            "amex",
            "chase",
            "sapphire",
            "bnpl",
            "pay-in-4",
            "klarna",
            "affirm",
            "cash back",
            "cashback",
            "cash purchase",
            "swipe",
            "stripe",
            "fintech",
        ),
        (
            "retail_checkout",
            "subscription_office",
            "warehouse_scale_bay",
            "bank_vault_desk",
            "treasury_audit_room",
            "trading_floor_wall",
        ),
    ),
    (
        ("tax", "taxes"),
        ("treasury_audit_room", "bank_vault_desk", "subscription_office", "trading_floor_wall"),
    ),
)


def _clean_no_dashes(raw: object, max_len: int) -> str:
    """Strip em/en-dashes and clamp text cleanly for 3D on-screen editorial labels."""
    text = str(raw or "").replace("\u2014", " ").replace("\u2013", " to ")
    text = re.sub(r"\s+", " ", text).strip()
    return text[:max_len]


# Exact deterministic Zack D 3D visual mapping for all 32 evergreen American Markup topics
_ZACKD_EVERGREEN_SPECS: dict[str, tuple[VisualMode, VisualRigId, str]] = {
    "evergreen-costco-membership-model": ("clay_cartoon", "subscription_vault", "90% renewal profit vault"),
    "evergreen-starbucks-stored-float-bank": ("macro_object", "card_terminal", "$1B gift card cash float"),
    "evergreen-credit-card-interchange-fees": ("macro_object", "card_terminal", "3% hidden swipe toll"),
    "evergreen-mcdonalds-app-pricing": ("clay_cartoon", "receipt_printer", "30% drive-thru menu markup"),
    "evergreen-airline-overbooking-math": ("macro_object", "money_flow_scale", "no-show seat oversell math"),
    "evergreen-netflix-churn-price-hikes": ("clay_cartoon", "subscription_vault", "95% subscriber lock-in"),
    "evergreen-amazon-prime-flywheel": ("clay_cartoon", "subscription_vault", "2.5x Prime member spend"),
    "evergreen-uber-surge-pricing-algorithm": ("clay_cartoon", "money_flow_scale", "30s surge zone pricing"),
    "evergreen-apple-services-margin-shift": ("macro_object", "ai_chip_server", "72% services profit margin"),
    "evergreen-visa-network-economics": ("macro_object", "card_terminal", "per-swipe toll, zero loans"),
    "evergreen-nvidia-gpu-moat": ("macro_object", "ai_chip_server", "CUDA lock-in chip margin"),
    "evergreen-walmart-everyday-low-price": ("macro_object", "money_flow_scale", "25% grocery supplier squeeze"),
    "evergreen-tesla-fsd-deferred-revenue": ("macro_object", "ai_chip_server", "deferred software cash engine"),
    "evergreen-doordash-unit-economics": ("clay_cartoon", "receipt_printer", "fees offset delivery loss"),
    "evergreen-chase-sapphire-acquisition-cost": ("macro_object", "card_terminal", "$500 bonus vs $1.2K yield"),
    "evergreen-self-checkout-tip-screens": ("clay_cartoon", "card_terminal", "20% pre-selected tip prompt"),
    "evergreen-airbnb-trust-system": ("clay_cartoon", "subscription_vault", "trust unlocks 7.7M homes"),
    "evergreen-insurance-float-warren-buffett": ("macro_object", "money_flow_scale", "interest-free premium float"),
    "evergreen-pharmacy-benefit-manager": ("macro_object", "money_flow_scale", "hidden rebate spread"),
    "evergreen-spotify-royalty-math": ("clay_cartoon", "subscription_vault", "70% pool to $0.003/stream"),
    "evergreen-openai-compute-cost": ("macro_object", "ai_chip_server", "GPU cost per prompt"),
    "evergreen-boeing-737-max-cost": ("macro_object", "money_flow_scale", "retrofit savings vs $20B cost"),
    "evergreen-tipping-point-economics": ("clay_cartoon", "receipt_printer", "$2.13 wage shifted to diners"),
    "evergreen-shrinkflation-hidden-price": ("macro_object", "shrink_package", "5 to 15% smaller package"),
    "evergreen-hotel-resort-fees": ("macro_object", "receipt_printer", "$45 nightly checkout fee"),
    "evergreen-concert-service-fees": ("clay_cartoon", "receipt_printer", "25 to 35% ticket fee split"),
    "evergreen-printer-ink-markup": ("macro_object", "shrink_package", "60%+ locked cartridge margin"),
    "evergreen-gym-membership-math": ("clay_cartoon", "subscription_vault", "two-thirds unused dues"),
    "evergreen-airport-water-markup": ("clay_cartoon", "shrink_package", "300%+ post-TSA rent markup"),
    "evergreen-extended-warranty-margin": ("clay_cartoon", "subscription_vault", "50%+ warranty profit margin"),
    "evergreen-bnpl-merchant-fees": ("macro_object", "card_terminal", "4 to 6% pay-in-4 toll"),
    "evergreen-grocery-loyalty-pricing": ("clay_cartoon", "receipt_printer", "25% non-app shelf markup"),
}

_ZACKD_KEYWORD_RULES: tuple[tuple[tuple[str, ...], VisualMode, VisualRigId, str], ...] = (
    (("housing", "rent", "mortgage", "real estate", "property tax", "home insurance", "homeowner", "homeowners", "landlord", "apartment", "lease"), "macro_object", "housing_deed_model", "home cost breakdown"),
    (("irs", "tax", "taxes", "retirement", "401k", "401(k)", "roth", "saver", "savers", "pension", "social security", "medicare", "treasury", "paycheck", "refund", "payroll", "ira"), "macro_object", "tax_match_vault", "federal contribution match"),
    (("utility", "utilities", "electric", "electricity", "power grid", "energy", "ev charging", "battery", "telecom", "phone plan", "internet", "cable", "water bill", "wireless", "broadband"), "macro_object", "utility_grid_meter", "tiered utility rate meter"),
    (("shrinkflation", "shrink", "ounce", "ounces", "oz", "package", "packaging", "cereal", "chip bag", "chip bags", "snack bag", "snack bags", "grocery", "supermarket", "shelf"), "macro_object", "shrink_package", "smaller box, same price"),
    (("printer", "ink", "toner", "cartridge", "coffee pod", "keurig", "razor"), "macro_object", "shrink_package", "locked refill margin"),
    (("airline", "airlines", "flight", "airport", "tsa", "boeing", "plane", "baggage", "carry-on", "delta", "united", "seat"), "macro_object", "money_flow_scale", "seat capacity and fee math"),
    (("nvidia", "gpu", "gpus", "chip", "chips", "semiconductor", "openai", "chatgpt", "ai", "cloud", "server", "compute", "apple", "tesla", "hardware", "data center", "microsoft"), "macro_object", "ai_chip_server", "compute and margin lock-in"),
    (("card", "swipe", "credit", "debit", "interchange", "visa", "mastercard", "chase", "sapphire", "bnpl", "pay-in-4", "klarna", "affirm", "starbucks", "gift card", "float", "stripe", "fintech", "tip screen"), "macro_object", "card_terminal", "hidden payment toll"),
    (("receipt", "ticket", "concert", "ticketmaster", "resort", "hotel", "drive-thru", "mcdonald", "mcdonalds", "fast food", "doordash", "delivery", "tipping", "checkout", "junk fee", "service fee", "surcharge"), "clay_cartoon", "receipt_printer", "hidden checkout line items"),
    (("subscription", "membership", "costco", "prime", "netflix", "spotify", "gym", "warranty", "protection plan", "airbnb", "renewal", "lock-in", "churn", "bundle"), "clay_cartoon", "subscription_vault", "recurring renewal lock-in"),
    (("car", "cars", "vehicle", "vehicles", "dealer", "dealership", "dealerships", "car loan", "auto loan", "auto insurance", "auto dealer", "automobile", "rideshare", "uber", "lyft"), "macro_object", "vehicle_dealer_lift", "hidden dealer margin lift"),
    (("surge", "walmart", "supplier", "insurance", "buffett", "pbm", "pharmacy", "drug", "prescription", "hospital", "fee", "fees", "price", "markup", "profit"), "macro_object", "money_flow_scale", "who keeps the dollar"),
)


def _has_keyword(blob: str, keyword: str) -> bool:
    return bool(re.search(rf"(?<![a-z0-9]){re.escape(keyword.strip().lower())}(?![a-z0-9])", blob))


# Explicit grounded environment mapping for all 32 evergreen American Markup topics
_ZACKD_EVERGREEN_ENVS: dict[str, EnvironmentId] = {
    "evergreen-costco-membership-model": "bank_vault_desk",
    "evergreen-starbucks-stored-float-bank": "bank_vault_desk",
    "evergreen-credit-card-interchange-fees": "retail_checkout",
    "evergreen-mcdonalds-app-pricing": "retail_checkout",
    "evergreen-airline-overbooking-math": "warehouse_scale_bay",
    "evergreen-netflix-churn-price-hikes": "subscription_office",
    "evergreen-amazon-prime-flywheel": "subscription_office",
    "evergreen-uber-surge-pricing-algorithm": "warehouse_scale_bay",
    "evergreen-apple-services-margin-shift": "datacenter_aisle",
    "evergreen-visa-network-economics": "bank_vault_desk",
    "evergreen-nvidia-gpu-moat": "datacenter_aisle",
    "evergreen-walmart-everyday-low-price": "grocery_aisle",
    "evergreen-tesla-fsd-deferred-revenue": "datacenter_aisle",
    "evergreen-doordash-unit-economics": "retail_checkout",
    "evergreen-chase-sapphire-acquisition-cost": "bank_vault_desk",
    "evergreen-self-checkout-tip-screens": "retail_checkout",
    "evergreen-airbnb-trust-system": "subscription_office",
    "evergreen-insurance-float-warren-buffett": "bank_vault_desk",
    "evergreen-pharmacy-benefit-manager": "warehouse_scale_bay",
    "evergreen-spotify-royalty-math": "subscription_office",
    "evergreen-openai-compute-cost": "datacenter_aisle",
    "evergreen-boeing-737-max-cost": "warehouse_scale_bay",
    "evergreen-tipping-point-economics": "retail_checkout",
    "evergreen-shrinkflation-hidden-price": "grocery_aisle",
    "evergreen-hotel-resort-fees": "retail_checkout",
    "evergreen-concert-service-fees": "retail_checkout",
    "evergreen-printer-ink-markup": "grocery_aisle",
    "evergreen-gym-membership-math": "subscription_office",
    "evergreen-airport-water-markup": "grocery_aisle",
    "evergreen-extended-warranty-margin": "subscription_office",
    "evergreen-bnpl-merchant-fees": "retail_checkout",
    "evergreen-grocery-loyalty-pricing": "grocery_aisle",
}


def resolve_default_environment(rig: VisualRigId) -> EnvironmentId:
    """Map a visual rig deterministically to its grounded real-world US set."""
    return _ZACKD_DEFAULT_ENV_BY_RIG.get(rig, "retail_checkout")


def resolve_topic_env_rotation(
    title: str,
    topic_slug: str = "",
    sub_niche: str = "consumer_economics",
    rig: str = "custom_diorama",
) -> tuple[EnvironmentId, ...]:
    """Return a story-coherent ordered studio environment rotation for a topic domain."""
    blob = f" {title or ''} {(topic_slug or '').replace('-', ' ')} ".lower()
    for keywords, envs in _ZACKD_TOPIC_ENV_ROTATIONS:
        if any(_has_keyword(blob, kw) for kw in keywords):
            return envs

    niche = (sub_niche or "").strip().lower()
    if niche in {
        "ai_business_models",
        "big_tech_money",
        "ai_architecture",
        "internet_infrastructure",
        "chip_hardware",
    }:
        return (
            "datacenter_aisle",
            "warehouse_scale_bay",
            "trading_floor_wall",
            "port_customs_dock",
            "treasury_audit_room",
        )
    if niche == "fintech_and_cards":
        return (
            "retail_checkout",
            "subscription_office",
            "warehouse_scale_bay",
            "bank_vault_desk",
            "treasury_audit_room",
            "trading_floor_wall",
        )
    if niche == "us_business_money":
        return (
            "treasury_audit_room",
            "bank_vault_desk",
            "subscription_office",
            "trading_floor_wall",
        )
    if rig and rig != "custom_diorama":
        default_env = resolve_default_environment(rig)  # type: ignore[arg-type]
        return (default_env, *(e for e in _ZACKD_ENV_ROTATION_ORDER if e != default_env))
    return (
        "retail_checkout",
        "grocery_aisle",
        "subscription_office",
        "warehouse_scale_bay",
        "bank_vault_desk",
    )


_resolve_topic_env_rotation = resolve_topic_env_rotation


def resolve_topic_rig_pool(
    title: str,
    slug: str = "",
    sub_niche: str = "consumer_economics",
) -> list[VisualRigId]:
    """Return a story-coherent pool of 4-5 visual rigs tailored to the topic domain."""
    raw_slug = (slug or "").strip().lower()
    norm_slug = raw_slug.replace("-", " ")
    blob = f" {title or ''} {norm_slug} ".lower()
    pool: list[VisualRigId] | None = None
    for keywords, rigs in _ZACKD_TOPIC_RIG_POOLS:
        if any(_has_keyword(blob, kw) for kw in keywords):
            pool = list(rigs)
            break

    if pool is None:
        niche = (sub_niche or "").strip().lower()
        if niche in {"ai_business_models", "big_tech_money", "ai_architecture", "internet_infrastructure", "chip_hardware"}:
            pool = ["ai_chip_server", "stock_ticker_tower", "utility_grid_meter", "shipping_container", "money_flow_scale", "filing_ledger_press"]
        elif niche == "fintech_and_cards":
            pool = ["card_terminal", "receipt_printer", "money_flow_scale", "subscription_vault", "filing_ledger_press", "stock_ticker_tower"]
        elif niche == "us_business_money":
            pool = ["stock_ticker_tower", "filing_ledger_press", "money_flow_scale", "tax_match_vault", "receipt_printer", "subscription_vault"]
        else:
            pool = ["receipt_printer", "money_flow_scale", "subscription_vault", "card_terminal", "filing_ledger_press", "stock_ticker_tower"]

    if raw_slug in _ZACKD_EVERGREEN_SPECS:
        spec_rig = _ZACKD_EVERGREEN_SPECS[raw_slug][1]
        if spec_rig not in pool:
            pool = [spec_rig, *pool]
    return pool


def resolve_zackd_visual_spec(
    title: str,
    slug: str = "",
    sub_niche: str = "consumer_economics",
    hook_style: str = "hidden_mechanism",
) -> dict[str, str]:
    """Deterministically resolve Zack D 3D visual mode, rig ID, environment, cutaway, and dash-free focus."""
    norm_slug = (slug or "").strip().lower()
    if norm_slug in _ZACKD_EVERGREEN_SPECS:
        mode, rig, focus = _ZACKD_EVERGREEN_SPECS[norm_slug]
        env_id = _ZACKD_EVERGREEN_ENVS.get(norm_slug, resolve_default_environment(rig))
        return {
            "visual_mode": mode,
            "visual_rig": rig,
            "xray_focus": _clean_no_dashes(focus, 64),
            "environment_id": env_id,
            "cutaway_style": "cross_section",
        }

    blob = f" {title or ''} {norm_slug.replace('-', ' ')} ".lower()
    for keywords, mode, rig, focus in _ZACKD_KEYWORD_RULES:
        if any(_has_keyword(blob, kw) for kw in keywords):
            env_id = resolve_default_environment(rig)
            if rig == "subscription_vault" and any(
                _has_keyword(blob, kw) for kw in ("subscription", "netflix", "spotify", "gym", "warranty", "airbnb", "churn", "auto-renew", "saas")
            ):
                env_id = "subscription_office"
            elif rig == "card_terminal" and any(
                _has_keyword(blob, kw) for kw in ("visa", "mastercard", "chase", "bank", "float", "sapphire", "interchange")
            ):
                env_id = "bank_vault_desk"
            return {
                "visual_mode": mode,
                "visual_rig": rig,
                "xray_focus": _clean_no_dashes(focus, 64),
                "environment_id": env_id,
                "cutaway_style": "cross_section",
            }

    niche = (sub_niche or "").strip().lower()
    if niche in {"ai_business_models", "big_tech_money", "ai_architecture", "internet_infrastructure", "chip_hardware"}:
        return {
            "visual_mode": "macro_object",
            "visual_rig": "ai_chip_server",
            "xray_focus": "platform margin engine",
            "environment_id": "datacenter_aisle",
            "cutaway_style": "cross_section",
        }
    if niche == "fintech_and_cards":
        return {
            "visual_mode": "macro_object",
            "visual_rig": "card_terminal",
            "xray_focus": "hidden swipe toll",
            "environment_id": "retail_checkout",
            "cutaway_style": "cross_section",
        }
    if hook_style == "costly_mistake":
        return {
            "visual_mode": "clay_cartoon",
            "visual_rig": "receipt_printer",
            "xray_focus": "hidden checkout markup",
            "environment_id": "retail_checkout",
            "cutaway_style": "cross_section",
        }
    return {
        "visual_mode": "clay_cartoon",
        "visual_rig": "money_flow_scale",
        "xray_focus": "hidden cost split",
        "environment_id": "warehouse_scale_bay",
        "cutaway_style": "cross_section",
    }


class ShotBeatProps(BaseModel):
    """Normalized sub-beat camera & cutaway cue within a scene (~1.5-2.5s pacing)."""

    startRatio: float = Field(..., ge=0.0, le=1.0)
    endRatio: float = Field(..., ge=0.0, le=1.0)
    shotType: ShotType
    cutawayStyle: CutawayStyle | None = None
    focalHint: str = Field(default="", max_length=48)

    @field_validator("focalHint", mode="before")
    @classmethod
    def clamp_focal_hint(cls, v: object) -> str:
        return _clean_no_dashes(v, 48)

    @field_validator("cutawayStyle", mode="before")
    @classmethod
    def clamp_beat_cutaway(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_VALID_CUTAWAYS else None


class PropItemProps(BaseModel):
    """Single dynamic text/metric row rendered onto a 3D prop canvas texture."""

    label: str = Field(..., max_length=24)
    value: str = Field(..., max_length=16)
    highlight: bool = False

    @field_validator("label", mode="before")
    @classmethod
    def clamp_prop_item_label(cls, v: object) -> str:
        return _clean_no_dashes(v, 24)

    @field_validator("value", mode="before")
    @classmethod
    def clamp_prop_item_value(cls, v: object) -> str:
        return _clean_no_dashes(v, 16)


def _clamp_hex_color(v: object) -> str | None:
    if v is None:
        return None
    clean = str(v).strip()
    return clean if _HEX_COLOR_RE.match(clean) else None


class Custom3DPartProps(BaseModel):
    """Single procedural 3D studio assembly part mirroring Remotion Custom3DPartSchema."""

    part: StudioPartKind
    role: StudioPartRole | None = None
    finish: StudioPartFinish | None = None
    motion: StudioPartMotion | None = None
    label: str | None = Field(default=None, max_length=20)
    value: str | None = Field(default=None, max_length=16)
    fillRatio: float | None = Field(default=None, ge=0.05, le=1.0)

    @field_validator("role", mode="before")
    @classmethod
    def clamp_part_role(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _VALID_STUDIO_PART_ROLES else None

    @field_validator("finish", mode="before")
    @classmethod
    def clamp_part_finish(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _VALID_STUDIO_PART_FINISHES else None

    @field_validator("motion", mode="before")
    @classmethod
    def clamp_part_motion(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _VALID_STUDIO_PART_MOTIONS else None

    @field_validator("label", mode="before")
    @classmethod
    def clamp_part_label(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = _clean_no_dashes(v, 20)
        return clean or None

    @field_validator("value", mode="before")
    @classmethod
    def clamp_part_value(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = _clean_no_dashes(v, 16)
        return clean or None

    @field_validator("fillRatio", mode="before")
    @classmethod
    def clamp_part_fill_ratio(cls, v: object) -> float | None:
        if v is None or v == "":
            return None
        try:
            num = float(v)
        except (TypeError, ValueError):
            return None
        return max(0.05, min(1.0, num))


class Custom3DSceneProps(BaseModel):
    """Per-scene bespoke procedural 3D diorama mirroring Remotion Custom3DSceneSchema."""

    layout: DioramaLayout
    surfaceFinish: StudioSurfaceFinish
    backdropStyle: StudioBackdropStyle
    accentHex: str | None = None
    secondaryHex: str | None = None
    propGroupTag: str | None = Field(default=None, max_length=32)
    parts: list[Custom3DPartProps] = Field(..., min_length=2, max_length=4)

    @field_validator("accentHex", "secondaryHex", mode="before")
    @classmethod
    def clamp_scene_hex(cls, v: object) -> str | None:
        return _clamp_hex_color(v)

    @field_validator("propGroupTag", mode="before")
    @classmethod
    def clamp_prop_group_tag(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = _clean_no_dashes(v, 32)
        return clean or None


class WorldPopupSpec(BaseModel):
    """In-world floating editorial popup mirroring Remotion WorldPopupSchema."""

    text: str = Field(..., max_length=18)
    subtext: str | None = Field(default=None, max_length=24)
    tone: WorldPopupTone | None = None
    kind: WorldPopupKind | None = None

    @field_validator("text", mode="before")
    @classmethod
    def clamp_popup_text(cls, v: object) -> str:
        return _clean_no_dashes(v, 18)

    @field_validator("subtext", mode="before")
    @classmethod
    def clamp_popup_subtext(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = _clean_no_dashes(v, 24)
        return clean or None

    @field_validator("tone", mode="before")
    @classmethod
    def clamp_popup_tone(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _VALID_WORLD_POPUP_TONES else None

    @field_validator("kind", mode="before")
    @classmethod
    def clamp_popup_kind(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _VALID_WORLD_POPUP_KINDS else None


class _SceneBase(BaseModel):
    """Common optional Zack D 3D & X-ray metadata shared across all scene templates."""

    callout_metric: str = Field(default="", max_length=28)
    visual_mode: VisualMode | None = None
    visual_rig: VisualRigId | None = None
    environment_id: EnvironmentId | None = None
    cutaway_style: CutawayStyle | None = None
    prop_title: str | None = Field(default=None, max_length=24)
    prop_metric: str | None = Field(default=None, max_length=16)
    prop_sublabel: str | None = Field(default=None, max_length=28)
    prop_variant: str | None = Field(default=None, max_length=24)
    prop_items: list[PropItemProps] | None = Field(default=None, max_length=4)
    custom_3d_scene: Custom3DSceneProps | None = None
    lighting_mood: LightingMood | None = None
    camera_framing: CameraFraming | None = None
    show_character: bool | None = None
    character_mood: CharacterMood | None = None
    character_prop: CharacterProp | None = None
    character_outfit_hex: str | None = None
    transition_in: TransitionKind | None = None
    story_shot_mode: StoryShotMode | None = None
    actor_pose: ActorPose | None = None
    counterparty_role: CounterpartyRole | None = None
    pov_action: PovActionKind | None = None
    world_popups: list[WorldPopupSpec] | None = Field(default=None, max_length=3)

    @field_validator("callout_metric", mode="before")
    @classmethod
    def clamp_callout_metric(cls, v: object) -> str:
        return _clean_no_dashes(v, 28)

    @field_validator("visual_mode", mode="before")
    @classmethod
    def clamp_scene_visual_mode(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_VALID_MODES else None

    @field_validator("visual_rig", mode="before")
    @classmethod
    def clamp_scene_visual_rig(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_ALL_RIGS else None

    @field_validator("environment_id", mode="before")
    @classmethod
    def clamp_scene_environment_id(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_ALL_ENVIRONMENTS else None

    @field_validator("cutaway_style", mode="before")
    @classmethod
    def clamp_scene_cutaway_style(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_VALID_CUTAWAYS else None

    @field_validator("prop_title", mode="before")
    @classmethod
    def clamp_scene_prop_title(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = _clean_no_dashes(v, 24)
        return clean or None

    @field_validator("prop_metric", mode="before")
    @classmethod
    def clamp_scene_prop_metric(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = _clean_no_dashes(v, 16)
        return clean or None

    @field_validator("prop_sublabel", mode="before")
    @classmethod
    def clamp_scene_prop_sublabel(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = _clean_no_dashes(v, 28)
        return clean or None

    @field_validator("prop_variant", mode="before")
    @classmethod
    def clamp_scene_prop_variant(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = _clean_no_dashes(v, 24).lower()
        return clean or None

    @field_validator("prop_items", mode="before")
    @classmethod
    def clamp_scene_prop_items(cls, v: object) -> object:
        if v is None:
            return None
        if isinstance(v, list):
            return v[:4]
        return None

    @field_validator("lighting_mood", mode="before")
    @classmethod
    def clamp_scene_lighting_mood(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_VALID_LIGHTING_MOODS else None

    @field_validator("camera_framing", mode="before")
    @classmethod
    def clamp_scene_camera_framing(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_VALID_CAMERA_FRAMINGS else None

    @field_validator("character_mood", mode="before")
    @classmethod
    def clamp_scene_character_mood(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_VALID_CHARACTER_MOODS else None

    @field_validator("character_prop", mode="before")
    @classmethod
    def clamp_scene_character_prop(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_VALID_CHARACTER_PROPS else None

    @field_validator("character_outfit_hex", mode="before")
    @classmethod
    def clamp_scene_character_outfit_hex(cls, v: object) -> str | None:
        return _clamp_hex_color(v)

    @field_validator("transition_in", mode="before")
    @classmethod
    def clamp_scene_transition_in(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_VALID_TRANSITION_KINDS else None

    @field_validator("story_shot_mode", mode="before")
    @classmethod
    def clamp_scene_story_shot_mode(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _VALID_STORY_SHOT_MODES else None

    @field_validator("actor_pose", mode="before")
    @classmethod
    def clamp_scene_actor_pose(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _VALID_ACTOR_POSES else None

    @field_validator("counterparty_role", mode="before")
    @classmethod
    def clamp_scene_counterparty_role(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _VALID_COUNTERPARTY_ROLES else None

    @field_validator("pov_action", mode="before")
    @classmethod
    def clamp_scene_pov_action(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _VALID_POV_ACTION_KINDS else None

    @field_validator("world_popups", mode="before")
    @classmethod
    def clamp_scene_world_popups(cls, v: object) -> object:
        if v is None:
            return None
        if isinstance(v, list):
            return v[:3]
        return None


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


class HookSplitScene(_SceneBase):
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


class StatCounterScene(_SceneBase):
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


class BarChartScene(_SceneBase):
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


class FlowDiagramScene(_SceneBase):
    """3-step architectural mechanism flow diagram."""

    scene_type: Literal["flow_diagram"] = "flow_diagram"
    diagram_title: str = Field(..., max_length=44)
    steps: list[FlowStep] = Field(..., min_length=3, max_length=3)
    broll_query: str = Field(default="credit card terminal payment", max_length=60)
    narration: str = Field(..., min_length=20, max_length=420)
    sfx: SfxName = "whoosh"


class CalloutCardScene(_SceneBase):
    """High-contrast terminal/highlight card showing a mechanism or twist."""

    scene_type: Literal["callout_card"] = "callout_card"
    badge: str = Field(..., max_length=26)
    headline: str = Field(..., max_length=54)
    highlight_phrase: str = Field(..., max_length=42)
    subtext: str = Field(..., max_length=80)
    broll_query: str = Field(default="person checking receipt", max_length=60)
    narration: str = Field(..., min_length=15, max_length=420)
    sfx: SfxName = "pop"


class LoopCloserScene(_SceneBase):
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


class ComparisonTableScene(_SceneBase):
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


class TimelineStackScene(_SceneBase):
    """Vertical timeline of key events or milestones."""

    scene_type: Literal["timeline_stack"] = "timeline_stack"
    timeline_title: str = Field(..., max_length=44)
    events: list[TimelineEvent] = Field(..., min_length=3, max_length=5)
    broll_query: str = Field(default="wall street city skyline", max_length=60)
    narration: str = Field(..., min_length=15, max_length=420)
    sfx: SfxName = "tick"


class QuoteHighlightScene(_SceneBase):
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


class ReceiptBreakdownScene(_SceneBase):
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


class DollarSplitScene(_SceneBase):
    """Visualizes how $1 or $100 splits across stakeholders."""

    scene_type: Literal["dollar_split"] = "dollar_split"
    split_title: str = Field(..., max_length=40)
    total_bill: str = Field(..., max_length=18)
    segments: list[DollarSplitSegment] = Field(..., min_length=2, max_length=4)
    footnote: str = Field(default="", max_length=48)
    broll_query: str = Field(default="counting dollar bills cash", max_length=60)
    narration: str = Field(..., min_length=15, max_length=420)
    sfx: SfxName = "cash"


class DotGridScene(_SceneBase):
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


class LineChartScene(_SceneBase):
    """Animated SVG trend line showing multi-year price, margin, or inflation moves."""

    scene_type: Literal["line_chart"] = "line_chart"
    chart_title: str = Field(..., max_length=44)
    points: list[LineChartPoint] = Field(..., min_length=3, max_length=6)
    trend_badge: str = Field(default="", max_length=18)
    footnote: str = Field(default="", max_length=48)
    broll_query: str = Field(default="us dollar bills dark table", max_length=60)
    narration: str = Field(..., min_length=15, max_length=420)
    sfx: SfxName = "tick"


class DocumentZoomScene(_SceneBase):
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
    visual_mode: VisualMode | None = None
    visual_rig: VisualRigId | None = None
    environment_id: EnvironmentId | None = None
    cutaway_style: CutawayStyle | None = None
    lighting_mood: LightingMood | None = None
    character_outfit_hex: str | None = None
    xray_focus: str = Field(default="", max_length=64)
    synthetic_media_disclosure: bool = False
    scenes: list[SceneInput] = Field(..., min_length=5, max_length=9)

    @field_validator("visual_mode", mode="before")
    @classmethod
    def clamp_visual_mode(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_VALID_MODES else None

    @field_validator("visual_rig", mode="before")
    @classmethod
    def clamp_visual_rig(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_ALL_RIGS else None

    @field_validator("environment_id", mode="before")
    @classmethod
    def clamp_environment_id(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_ALL_ENVIRONMENTS else None

    @field_validator("cutaway_style", mode="before")
    @classmethod
    def clamp_cutaway_style(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_VALID_CUTAWAYS else None

    @field_validator("lighting_mood", mode="before")
    @classmethod
    def clamp_lighting_mood(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_VALID_LIGHTING_MOODS else None

    @field_validator("character_outfit_hex", mode="before")
    @classmethod
    def clamp_character_outfit_hex(cls, v: object) -> str | None:
        return _clamp_hex_color(v)

    @field_validator("xray_focus", mode="before")
    @classmethod
    def clamp_xray_focus(cls, v: object) -> str:
        return _clean_no_dashes(v, 64)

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
    visualMode: VisualMode | None = None
    visualRig: VisualRigId | None = None
    environmentId: EnvironmentId | None = None
    cutawayStyle: CutawayStyle | None = None
    propTitle: str | None = None
    propMetric: str | None = None
    propSublabel: str | None = None
    propVariant: str | None = None
    propItems: list[PropItemProps] | None = None
    custom3dScene: Custom3DSceneProps | None = None
    lightingMood: LightingMood | None = None
    cameraFraming: CameraFraming | None = None
    showCharacter: bool | None = None
    characterMood: CharacterMood | None = None
    characterProp: CharacterProp | None = None
    characterOutfitHex: str | None = None
    transitionIn: TransitionKind | None = None
    storyShotMode: StoryShotMode | None = None
    actorPose: ActorPose | None = None
    counterpartyRole: CounterpartyRole | None = None
    povAction: PovActionKind | None = None
    worldPopups: list[WorldPopupSpec] | None = Field(default=None, max_length=3)
    cameraBeat: str | None = None
    shotBeats: list[ShotBeatProps] = Field(default_factory=list)
    calloutMetric: str = ""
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
    visualStyle: str = "zackd_editorial"
    visualMode: VisualMode | None = None
    visualRig: VisualRigId | None = None
    environmentId: EnvironmentId | None = None
    cutawayStyle: CutawayStyle | None = None
    lightingMood: LightingMood | None = None
    characterOutfitHex: str | None = None
    xrayFocus: str = ""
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
    visual_mode: VisualMode | None = None
    visual_rig: VisualRigId | None = None
    environment_id: EnvironmentId | None = None
    cutaway_style: CutawayStyle | None = None
    lighting_mood: LightingMood | None = None
    character_outfit_hex: str | None = None
    xray_focus: str = Field(default="", max_length=64)
    synthetic_media_disclosure: bool = False
    chapters: list[LongFormChapter] = Field(..., min_length=3, max_length=6)

    @field_validator("visual_mode", mode="before")
    @classmethod
    def clamp_lf_visual_mode(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_VALID_MODES else None

    @field_validator("visual_rig", mode="before")
    @classmethod
    def clamp_lf_visual_rig(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_ALL_RIGS else None

    @field_validator("environment_id", mode="before")
    @classmethod
    def clamp_lf_environment_id(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_ALL_ENVIRONMENTS else None

    @field_validator("cutaway_style", mode="before")
    @classmethod
    def clamp_lf_cutaway_style(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_VALID_CUTAWAYS else None

    @field_validator("lighting_mood", mode="before")
    @classmethod
    def clamp_lf_lighting_mood(cls, v: object) -> str | None:
        if v is None:
            return None
        clean = str(v).strip().lower()
        return clean if clean in _ZACKD_VALID_LIGHTING_MOODS else None

    @field_validator("character_outfit_hex", mode="before")
    @classmethod
    def clamp_lf_character_outfit_hex(cls, v: object) -> str | None:
        return _clamp_hex_color(v)

    @field_validator("xray_focus", mode="before")
    @classmethod
    def clamp_lf_xray_focus(cls, v: object) -> str:
        return _clean_no_dashes(v, 64)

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
