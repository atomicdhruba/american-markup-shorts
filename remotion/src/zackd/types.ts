export type VisualMode = "clay_cartoon" | "macro_object";

export type VisualRigId =
  | "card_terminal"
  | "receipt_printer"
  | "shrink_package"
  | "subscription_vault"
  | "money_flow_scale"
  | "ai_chip_server"
  | "stock_ticker_tower"
  | "airline_cabin_seat"
  | "medical_billing_desk"
  | "drive_thru_kiosk"
  | "shipping_container"
  | "filing_ledger_press"
  | "tax_match_vault"
  | "housing_deed_model"
  | "utility_grid_meter"
  | "vehicle_dealer_lift"
  | "custom_diorama";

export type DioramaLayout =
  | "hero_center"
  | "duo_comparison"
  | "flow_pipeline"
  | "cutaway_chamber"
  | "stack_vs_board"
  | "scale_fulcrum";

export type StudioSurfaceFinish =
  | "walnut_wood"
  | "brushed_steel"
  | "slate_marble"
  | "matte_concrete"
  | "obsidian_glass"
  | "clinical_corian";

export type StudioBackdropStyle =
  | "vertical_louvers"
  | "grid_blueprint"
  | "vault_ribs"
  | "tile_wall"
  | "server_perforated"
  | "clean_studio";

export type StudioPartFinish =
  | "brushed_steel"
  | "anodized_dark"
  | "matte_ceramic"
  | "smoked_glass"
  | "copper_brass"
  | "pharma_amber"
  | "clinical_white"
  | "cash_green"
  | "alert_coral"
  | "ice_cyan"
  | "gold_alloy";

export type StudioPartMotion =
  | "float_inspect"
  | "spin_mechanism"
  | "piston_compress"
  | "fluid_fill"
  | "flow_stream"
  | "needle_surge"
  | "xray_explode"
  | "stamp_impact";

export type StudioPartRole =
  | "hero"
  | "left"
  | "right"
  | "conduit"
  | "board"
  | "accent";

export type StudioPartKind =
  | "coffee_cup_cutaway"
  | "pharma_autoinjector_pen"
  | "pharma_vial_tray"
  | "gpu_heatsink_module"
  | "water_cooling_tower"
  | "fuel_pump_unit"
  | "oil_barrel_drum"
  | "smartphone_slate"
  | "curved_tv_monitor"
  | "prescription_bottle"
  | "grocery_carton_pack"
  | "aluminum_soda_can"
  | "sneaker_display_box"
  | "graduation_cap_scroll"
  | "airplane_tail_fin"
  | "ev_battery_pack"
  | "solar_panel_array"
  | "ticket_kiosk_gate"
  | "hydraulic_press_head"
  | "gear_mechanism_box"
  | "siphon_pipe_manifold"
  | "balance_beam_scale"
  | "led_price_billboard"
  | "bar_pillar_cluster"
  | "gauge_dial_console"
  | "coin_mint_stack"
  | "cash_bale_palette"
  | "dossier_stamp_rig";

export interface Custom3DPartSpec {
  readonly part: StudioPartKind;
  readonly role?: StudioPartRole | null;
  readonly finish?: StudioPartFinish | null;
  readonly motion?: StudioPartMotion | null;
  readonly label?: string | null;
  readonly value?: string | null;
  readonly fillRatio?: number | null;
}

export interface Custom3DSceneSpec {
  readonly layout: DioramaLayout;
  readonly surfaceFinish: StudioSurfaceFinish;
  readonly backdropStyle: StudioBackdropStyle;
  readonly accentHex?: string | null;
  readonly secondaryHex?: string | null;
  readonly propGroupTag?: string | null;
  readonly parts: readonly Custom3DPartSpec[];
}

export type CameraBeat = "establishing" | "xray" | "result" | "aftermath";

export type EnvironmentId =
  | "retail_checkout"
  | "grocery_aisle"
  | "bank_vault_desk"
  | "datacenter_aisle"
  | "subscription_office"
  | "warehouse_scale_bay"
  | "trading_floor_wall"
  | "airport_gate_desk"
  | "clinic_pharmacy_counter"
  | "port_customs_dock"
  | "treasury_audit_room"
  | "suburban_street_plot";

export type LightingMood =
  | "warm_retail"
  | "cold_tech"
  | "noir_vault"
  | "clinical_white"
  | "market_neon"
  | "daylight_terminal"
  | "amber_industrial";

export type CameraFraming =
  | "establishing_wide"
  | "macro_tight"
  | "low_hero"
  | "top_cutaway"
  | "over_shoulder"
  | "side_profile"
  | "aftermath_pullback";

export type TransitionKind =
  | "hard_match"
  | "whip_left"
  | "whip_right"
  | "dolly_through"
  | "crane_tilt"
  | "iris_reveal"
  | "light_leak_warm";

export type CharacterMood =
  | "neutral"
  | "worried"
  | "shock"
  | "smug"
  | "skeptical";

export type CharacterProp =
  | "none"
  | "wallet"
  | "receipt"
  | "card"
  | "phone_bill"
  | "boarding_pass"
  | "bag"
  | "dossier";

export type StoryShotMode =
  | "full_world_action"
  | "pov_hands_closeup"
  | "over_shoulder_counter"
  | "xray_mechanism_cutaway"
  | "overhead_map_sweep"
  | "climax_reveal_push";

export type ActorPose =
  | "stand_idle"
  | "walk_in"
  | "slam_prop"
  | "hand_over_prop"
  | "count_cash_hands"
  | "write_notebook"
  | "tap_keypad"
  | "scratch_chin_think"
  | "point_at_board"
  | "celebrate"
  | "shock_recoil"
  | "slump_exhausted";

export type CounterpartyRole =
  | "none"
  | "clerk"
  | "banker"
  | "executive"
  | "doctor"
  | "official"
  | "friend";

export type PovActionKind =
  | "none"
  | "insert_card"
  | "write_ledger"
  | "count_cash"
  | "circle_calendar"
  | "hold_invoice"
  | "tap_phone";

export type WorldPopupTone = "neutral" | "cash" | "alert" | "info";

export type WorldPopupKind =
  | "pill"
  | "check"
  | "cross"
  | "arrow_up"
  | "arrow_down";

export interface WorldPopupSpec {
  readonly text: string;
  readonly subtext?: string | null;
  readonly tone?: WorldPopupTone | null;
  readonly kind?: WorldPopupKind | null;
}

export interface PropItemProps {
  readonly label: string;
  readonly value: string;
  readonly highlight?: boolean;
}

export const TRANSITION_CYCLE: readonly TransitionKind[] = [
  "dolly_through",
  "whip_left",
  "crane_tilt",
  "whip_right",
  "iris_reveal",
  "light_leak_warm",
];

export type CutawayStyle = "cross_section" | "exploded" | "xray_shell";

export type ShotType =
  | "establishing_wide"
  | "hand_macro"
  | "cutaway_orbit"
  | "mechanism_cu"
  | "scale_drop_cu"
  | "aftermath_pullback";

export interface ShotBeat {
  readonly startRatio: number;
  readonly endRatio: number;
  readonly shotType: ShotType;
  readonly cutawayStyle?: CutawayStyle | null;
  readonly focalHint?: string;
}

export interface ZackDCaptionWord {
  readonly text: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly timestampMs?: number | null;
  readonly confidence?: number | null;
}

export interface ZackDSceneInput {
  readonly scene_type: string;
  readonly durationInFrames: number;
  readonly startFrame: number;
  readonly sfx?: string;
  readonly cameraBeat?: string | null;
  readonly calloutMetric?: string;
  readonly visualMode?: VisualMode | null;
  readonly visualRig?: VisualRigId | null;
  readonly environmentId?: EnvironmentId | null;
  readonly cutawayStyle?: CutawayStyle | null;
  readonly custom3dScene?: Custom3DSceneSpec | null;
  readonly propTitle?: string | null;
  readonly propMetric?: string | null;
  readonly propSublabel?: string | null;
  readonly propVariant?: string | null;
  readonly propItems?: readonly PropItemProps[] | null;
  readonly lightingMood?: LightingMood | null;
  readonly cameraFraming?: CameraFraming | null;
  readonly showCharacter?: boolean | null;
  readonly characterMood?: CharacterMood | null;
  readonly characterProp?: CharacterProp | null;
  readonly characterOutfitHex?: string | null;
  readonly transitionIn?: TransitionKind | null;
  readonly storyShotMode?: StoryShotMode | null;
  readonly actorPose?: ActorPose | null;
  readonly counterpartyRole?: CounterpartyRole | null;
  readonly povAction?: PovActionKind | null;
  readonly worldPopups?: readonly WorldPopupSpec[] | null;
  readonly shotBeats?: readonly ShotBeat[];
  readonly captions?: readonly ZackDCaptionWord[];
  readonly data?: Record<string, unknown>;
}

export interface ZackDDirective {
  readonly mode: VisualMode;
  readonly rig: VisualRigId;
  readonly environmentId: EnvironmentId;
  readonly cutawayStyle: CutawayStyle;
  readonly lightingMood: LightingMood;
  readonly characterOutfitHex: string | null;
  readonly topicRigPool: readonly VisualRigId[];
  readonly xrayFocus: string;
  readonly accentColor: string;
  readonly seed: number;
}

export interface ZackDStageProps {
  readonly width: number;
  readonly height: number;
  readonly frame?: number;
  readonly fps?: number;
  readonly totalDurationInFrames?: number;
  readonly runId?: string;
  readonly title?: string;
  readonly slug?: string;
  readonly subNiche?: string;
  readonly hookStyle?: string;
  readonly accentColor?: string;
  readonly visualMode?: VisualMode | null;
  readonly visualRig?: VisualRigId | null;
  readonly environmentId?: EnvironmentId | null;
  readonly cutawayStyle?: CutawayStyle | null;
  readonly lightingMood?: LightingMood | null;
  readonly characterOutfitHex?: string | null;
  readonly xrayFocus?: string;
  readonly scenes?: readonly ZackDSceneInput[];
  readonly showVignette?: boolean;
  readonly seed?: number;
}

export interface SceneStageSlot {
  readonly sceneIndex: number;
  readonly sceneType: string;
  readonly startFrame: number;
  readonly durationInFrames: number;
  readonly endFrame: number;
  readonly beat: CameraBeat;
  readonly mode: VisualMode;
  readonly rig: VisualRigId;
  readonly environmentId: EnvironmentId;
  readonly cutawayStyle: CutawayStyle;
  readonly lightingMood: LightingMood;
  readonly cameraFraming: CameraFraming;
  readonly showCharacter: boolean;
  readonly characterMood: CharacterMood;
  readonly characterProp: CharacterProp;
  readonly characterOutfitHex: string | null;
  readonly transitionIn: TransitionKind;
  readonly storyShotMode: StoryShotMode;
  readonly actorPose: ActorPose;
  readonly counterpartyRole: CounterpartyRole;
  readonly povAction: PovActionKind;
  readonly worldPopups: readonly WorldPopupSpec[];
  readonly custom3dScene?: Custom3DSceneSpec | null;
  readonly propTitle?: string;
  readonly propMetric?: string;
  readonly propSublabel?: string;
  readonly propVariant?: string;
  readonly propItems?: readonly PropItemProps[];
  readonly shotBeats: readonly ShotBeat[];
  readonly angleVariant: number;
  readonly showClayOverlay: boolean;
  readonly calloutMetric?: string;
  readonly captions: readonly ZackDCaptionWord[];
  readonly data?: Record<string, unknown>;
}

const VALID_MODES: ReadonlySet<string> = new Set<VisualMode>([
  "clay_cartoon",
  "macro_object",
]);

const VALID_RIGS: ReadonlySet<string> = new Set<VisualRigId>([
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
]);

const VALID_ENVIRONMENTS: ReadonlySet<string> = new Set<EnvironmentId>([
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
]);

const VALID_LIGHTING_MOODS: ReadonlySet<string> = new Set<LightingMood>([
  "warm_retail",
  "cold_tech",
  "noir_vault",
  "clinical_white",
  "market_neon",
  "daylight_terminal",
  "amber_industrial",
]);

const VALID_CAMERA_FRAMINGS: ReadonlySet<string> = new Set<CameraFraming>([
  "establishing_wide",
  "macro_tight",
  "low_hero",
  "top_cutaway",
  "over_shoulder",
  "side_profile",
  "aftermath_pullback",
]);

const VALID_TRANSITIONS: ReadonlySet<string> = new Set<TransitionKind>([
  "hard_match",
  "whip_left",
  "whip_right",
  "dolly_through",
  "crane_tilt",
  "iris_reveal",
  "light_leak_warm",
]);

const VALID_CHARACTER_MOODS: ReadonlySet<string> = new Set<CharacterMood>([
  "neutral",
  "worried",
  "shock",
  "smug",
  "skeptical",
]);

const VALID_CHARACTER_PROPS: ReadonlySet<string> = new Set<CharacterProp>([
  "none",
  "wallet",
  "receipt",
  "card",
  "phone_bill",
  "boarding_pass",
  "bag",
  "dossier",
]);

const VALID_STORY_SHOT_MODES: ReadonlySet<string> = new Set<StoryShotMode>([
  "full_world_action",
  "pov_hands_closeup",
  "over_shoulder_counter",
  "xray_mechanism_cutaway",
  "overhead_map_sweep",
  "climax_reveal_push",
]);

const VALID_ACTOR_POSES: ReadonlySet<string> = new Set<ActorPose>([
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
]);

const VALID_COUNTERPARTY_ROLES: ReadonlySet<string> = new Set<CounterpartyRole>([
  "none",
  "clerk",
  "banker",
  "executive",
  "doctor",
  "official",
  "friend",
]);

const VALID_POV_ACTION_KINDS: ReadonlySet<string> = new Set<PovActionKind>([
  "none",
  "insert_card",
  "write_ledger",
  "count_cash",
  "circle_calendar",
  "hold_invoice",
  "tap_phone",
]);

const VALID_WORLD_POPUP_TONES: ReadonlySet<string> = new Set<WorldPopupTone>([
  "neutral",
  "cash",
  "alert",
  "info",
]);

const VALID_WORLD_POPUP_KINDS: ReadonlySet<string> = new Set<WorldPopupKind>([
  "pill",
  "check",
  "cross",
  "arrow_up",
  "arrow_down",
]);

const MIDDLE_STORY_SHOT_CYCLE: readonly StoryShotMode[] = [
  "over_shoulder_counter",
  "pov_hands_closeup",
  "xray_mechanism_cutaway",
  "overhead_map_sweep",
  "full_world_action",
];

const VALID_CUTAWAYS: ReadonlySet<string> = new Set<CutawayStyle>([
  "cross_section",
  "exploded",
  "xray_shell",
]);

const VALID_BEATS: ReadonlySet<string> = new Set<CameraBeat>([
  "establishing",
  "xray",
  "result",
  "aftermath",
]);

const ALL_CUTAWAY_STYLES: readonly CutawayStyle[] = [
  "cross_section",
  "exploded",
  "xray_shell",
];

const MIDDLE_FRAMING_CYCLE: readonly CameraFraming[] = [
  "macro_tight",
  "side_profile",
  "low_hero",
  "top_cutaway",
  "over_shoulder",
  "establishing_wide",
];

const ALL_ENVIRONMENTS: readonly EnvironmentId[] = [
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
];

const ALL_LIGHTING_MOODS: readonly LightingMood[] = [
  "warm_retail",
  "cold_tech",
  "noir_vault",
  "clinical_white",
  "market_neon",
  "daylight_terminal",
  "amber_industrial",
];

const FALLBACK_NON_GROCERY_RIGS: readonly VisualRigId[] = [
  "receipt_printer",
  "money_flow_scale",
  "subscription_vault",
  "filing_ledger_press",
  "card_terminal",
  "stock_ticker_tower",
  "tax_match_vault",
  "housing_deed_model",
  "utility_grid_meter",
  "vehicle_dealer_lift",
  "ai_chip_server",
  "shipping_container",
  "medical_billing_desk",
  "airline_cabin_seat",
  "drive_thru_kiosk",
];

const DEFAULT_MOOD_BY_ENV: Record<EnvironmentId, LightingMood> = {
  retail_checkout: "warm_retail",
  grocery_aisle: "warm_retail",
  bank_vault_desk: "noir_vault",
  datacenter_aisle: "cold_tech",
  subscription_office: "warm_retail",
  warehouse_scale_bay: "amber_industrial",
  trading_floor_wall: "market_neon",
  airport_gate_desk: "daylight_terminal",
  clinic_pharmacy_counter: "clinical_white",
  port_customs_dock: "amber_industrial",
  treasury_audit_room: "noir_vault",
  suburban_street_plot: "warm_retail",
};

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

const TOPIC_RIG_POOLS: readonly (readonly [readonly string[], readonly VisualRigId[]])[] = [
  [
    ["housing", "rent", "mortgage", "real estate", "property tax", "home insurance", "homeowner", "homeowners", "landlord", "apartment", "hoa", "closing cost", "closing costs", "escrow"],
    ["housing_deed_model", "filing_ledger_press", "money_flow_scale", "subscription_vault", "card_terminal", "receipt_printer"],
  ],
  [
    ["irs", "tax", "taxes", "retirement", "401k", "401(k)", "ira", "roth", "saver", "savers", "pension", "social security", "medicare", "treasury", "paycheck", "refund", "payroll", "withholding"],
    ["tax_match_vault", "filing_ledger_press", "subscription_vault", "money_flow_scale", "stock_ticker_tower", "receipt_printer"],
  ],
  [
    ["utility", "utilities", "electric", "electricity", "power grid", "energy", "ev", "evs", "ev charging", "battery", "batteries", "telecom", "phone plan", "internet", "cable", "water bill", "wireless", "broadband"],
    ["utility_grid_meter", "ai_chip_server", "money_flow_scale", "receipt_printer", "subscription_vault", "shipping_container"],
  ],
  [
    ["car", "cars", "auto", "vehicle", "vehicles", "dealer", "dealership", "dealerships", "car loan", "auto loan", "auto insurance", "auto dealer", "automobile", "rideshare", "uber", "lyft", "used car"],
    ["vehicle_dealer_lift", "money_flow_scale", "receipt_printer", "card_terminal", "subscription_vault", "filing_ledger_press"],
  ],
  [
    ["lawyer", "lawyers", "law firm", "attorney", "attorneys", "legal", "billable", "hourly billing", "retainer", "lawsuit", "sec", "10-k", "ftc", "doj", "antitrust", "ruling", "contract", "settlement", "filing", "filings", "regulation", "fine"],
    ["filing_ledger_press", "medical_billing_desk", "receipt_printer", "money_flow_scale", "subscription_vault", "tax_match_vault"],
  ],
  [
    ["airline", "airlines", "flight", "flights", "airport", "tsa", "boeing", "plane", "baggage", "carry-on", "delta", "united", "american airlines", "spirit", "frontier", "overbooking", "hotel", "resort fee", "airbnb"],
    ["airline_cabin_seat", "receipt_printer", "money_flow_scale", "filing_ledger_press", "shipping_container", "subscription_vault"],
  ],
  [
    ["hospital", "hospitals", "er bill", "medical", "healthcare", "clinic", "doctor", "pbm", "pharmacy", "drug", "prescription", "insulin", "copay", "deductible", "health insurance", "insurance"],
    ["medical_billing_desk", "receipt_printer", "filing_ledger_press", "money_flow_scale", "subscription_vault", "tax_match_vault"],
  ],
  [
    ["stock", "stocks", "market", "markets", "wall street", "s&p", "nasdaq", "etf", "earnings", "buyback", "dividend", "ipo", "fed", "interest rate", "bond", "yield", "short squeeze", "hedge fund"],
    ["stock_ticker_tower", "filing_ledger_press", "money_flow_scale", "subscription_vault", "tax_match_vault", "receipt_printer"],
  ],
  [
    ["tariff", "tariffs", "shipping", "freight", "container", "port", "customs", "supply chain", "import", "imports", "cargo", "logistics", "warehouse"],
    ["shipping_container", "money_flow_scale", "receipt_printer", "filing_ledger_press", "utility_grid_meter", "vehicle_dealer_lift"],
  ],
  [
    ["mcdonald", "mcdonalds", "fast food", "drive-thru", "burger", "doordash", "ubereats", "grubhub", "delivery", "restaurant", "diner", "tipping", "tip screen", "tip screens", "self checkout", "starbucks", "coffee"],
    ["drive_thru_kiosk", "receipt_printer", "card_terminal", "money_flow_scale", "subscription_vault", "filing_ledger_press"],
  ],
  [
    ["nvidia", "gpu", "gpus", "chip", "chips", "semiconductor", "openai", "chatgpt", "ai", "cloud", "server", "data center", "datacenter", "compute", "token", "tokens", "cuda", "tsmc", "microsoft", "apple", "tesla"],
    ["ai_chip_server", "stock_ticker_tower", "money_flow_scale", "shipping_container", "utility_grid_meter", "filing_ledger_press"],
  ],
  [
    ["credit card", "debit card", "card", "swipe", "interchange", "visa", "mastercard", "amex", "chase", "sapphire", "bnpl", "pay-in-4", "klarna", "affirm", "gift card", "float", "stripe", "fintech", "bank"],
    ["card_terminal", "receipt_printer", "money_flow_scale", "subscription_vault", "filing_ledger_press", "stock_ticker_tower"],
  ],
  [
    ["subscription", "subscriptions", "membership", "costco", "prime", "netflix", "spotify", "gym", "warranty", "protection plan", "auto-renew", "renewal", "lock-in", "churn", "saas", "bundle", "ticketmaster", "concert"],
    ["subscription_vault", "receipt_printer", "filing_ledger_press", "money_flow_scale", "card_terminal", "stock_ticker_tower"],
  ],
  [
    ["shrinkflation", "shrink", "ounce", "ounces", "oz", "package", "packaging", "cereal", "chip bag", "chip bags", "snack bag", "snack bags", "grocery", "supermarket", "printer ink", "ink", "toner", "cartridge", "coffee pod", "keurig", "razor", "retail"],
    ["shrink_package", "receipt_printer", "money_flow_scale", "shipping_container", "card_terminal", "subscription_vault"],
  ],
];

function cleanNoDashes(raw: unknown, maxLen: number): string {
  const s = String(raw ?? "")
    .replace(/\u2014/g, " ")
    .replace(/\u2013/g, " to ")
    .replace(/\s+/g, " ")
    .trim();
  return s.slice(0, maxLen);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasKeyword(blob: string, keyword: string): boolean {
  const kw = escapeRegExp(keyword.trim().toLowerCase());
  return new RegExp(`(?<![a-z0-9])${kw}(?![a-z0-9])`).test(blob);
}

export function resolveTransitionKind(sceneIndex: number): TransitionKind {
  return TRANSITION_CYCLE[Math.max(0, sceneIndex - 1) % TRANSITION_CYCLE.length];
}

export function resolveTopicRigPool(
  title = "",
  slug = "",
  subNiche = "consumer_economics"
): VisualRigId[] {
  const normSlug = slug.trim().toLowerCase().replace(/-/g, " ");
  const blob = ` ${title} ${normSlug} `.toLowerCase();
  for (const [keywords, pool] of TOPIC_RIG_POOLS) {
    if (keywords.some((kw) => hasKeyword(blob, kw))) {
      return [...pool];
    }
  }
  const niche = subNiche.trim().toLowerCase();
  if (
    niche === "ai_business_models" ||
    niche === "big_tech_money" ||
    niche === "ai_architecture" ||
    niche === "internet_infrastructure" ||
    niche === "chip_hardware"
  ) {
    return [
      "ai_chip_server",
      "utility_grid_meter",
      "stock_ticker_tower",
      "money_flow_scale",
      "shipping_container",
      "subscription_vault",
    ];
  }
  if (niche === "fintech_and_cards") {
    return [
      "card_terminal",
      "receipt_printer",
      "money_flow_scale",
      "subscription_vault",
      "tax_match_vault",
      "filing_ledger_press",
    ];
  }
  if (niche === "us_business_money") {
    return [
      "stock_ticker_tower",
      "filing_ledger_press",
      "money_flow_scale",
      "receipt_printer",
      "tax_match_vault",
      "subscription_vault",
    ];
  }
  return [
    "receipt_printer",
    "money_flow_scale",
    "subscription_vault",
    "card_terminal",
    "filing_ledger_press",
    "tax_match_vault",
  ];
}

export function resolveDefaultEnvironment(rig: VisualRigId): EnvironmentId {
  switch (rig) {
    case "card_terminal":
      return "retail_checkout";
    case "receipt_printer":
      return "subscription_office";
    case "shrink_package":
      return "grocery_aisle";
    case "ai_chip_server":
      return "datacenter_aisle";
    case "subscription_vault":
      return "bank_vault_desk";
    case "money_flow_scale":
      return "warehouse_scale_bay";
    case "stock_ticker_tower":
      return "trading_floor_wall";
    case "airline_cabin_seat":
      return "airport_gate_desk";
    case "medical_billing_desk":
      return "clinic_pharmacy_counter";
    case "drive_thru_kiosk":
      return "retail_checkout";
    case "shipping_container":
      return "port_customs_dock";
    case "filing_ledger_press":
      return "bank_vault_desk";
    case "tax_match_vault":
      return "treasury_audit_room";
    case "housing_deed_model":
      return "suburban_street_plot";
    case "utility_grid_meter":
      return "warehouse_scale_bay";
    case "vehicle_dealer_lift":
      return "port_customs_dock";
    case "custom_diorama":
      return "bank_vault_desk";
    default:
      return "retail_checkout";
  }
}

export function resolveDefaultLightingMood(envId: EnvironmentId): LightingMood {
  return DEFAULT_MOOD_BY_ENV[envId] ?? "warm_retail";
}

function defaultCharacterPropForRig(rig: VisualRigId): CharacterProp {
  switch (rig) {
    case "card_terminal":
      return "card";
    case "receipt_printer":
    case "vehicle_dealer_lift":
      return "receipt";
    case "airline_cabin_seat":
      return "boarding_pass";
    case "filing_ledger_press":
    case "tax_match_vault":
    case "housing_deed_model":
    case "custom_diorama":
      return "dossier";
    case "medical_billing_desk":
    case "utility_grid_meter":
      return "phone_bill";
    case "shrink_package":
    case "drive_thru_kiosk":
      return "bag";
    default:
      return "wallet";
  }
}

function resolveDefaultStoryShotMode(
  beat: CameraBeat,
  sceneIndex: number,
  isFinalAftermath: boolean,
  sceneType: string,
  prevShotMode: StoryShotMode | null
): StoryShotMode {
  if (isFinalAftermath || beat === "aftermath" || sceneType === "loop_closer") {
    return "climax_reveal_push";
  }
  if (sceneIndex === 0 || beat === "establishing") {
    return "full_world_action";
  }
  if (beat === "xray") {
    return "xray_mechanism_cutaway";
  }
  let preferred: StoryShotMode;
  if (sceneType === "receipt_breakdown" || sceneType === "document_zoom") {
    preferred = "pov_hands_closeup";
  } else if (sceneType === "comparison_table" || sceneType === "dollar_split") {
    preferred = "over_shoulder_counter";
  } else if (sceneType === "flow_diagram" || sceneType === "timeline_stack") {
    preferred = "overhead_map_sweep";
  } else {
    preferred =
      MIDDLE_STORY_SHOT_CYCLE[sceneIndex % MIDDLE_STORY_SHOT_CYCLE.length] ??
      "over_shoulder_counter";
  }
  if (preferred !== prevShotMode) {
    return preferred;
  }
  for (let i = 0; i < MIDDLE_STORY_SHOT_CYCLE.length; i++) {
    const cand = MIDDLE_STORY_SHOT_CYCLE[(sceneIndex + i) % MIDDLE_STORY_SHOT_CYCLE.length];
    if (cand !== prevShotMode) {
      return cand;
    }
  }
  return preferred;
}

function resolveDefaultActorPose(
  beat: CameraBeat,
  storyShotMode: StoryShotMode,
  sceneIndex: number,
  sceneType: string,
  characterMood: CharacterMood
): ActorPose {
  if (beat === "aftermath" || sceneType === "loop_closer") {
    if (characterMood === "shock") return "shock_recoil";
    if (characterMood === "smug") return "celebrate";
    return "slump_exhausted";
  }
  if (storyShotMode === "pov_hands_closeup") {
    return sceneType === "receipt_breakdown" || sceneType === "document_zoom"
      ? "write_notebook"
      : "count_cash_hands";
  }
  if (storyShotMode === "over_shoulder_counter") {
    return sceneIndex % 2 === 0 ? "hand_over_prop" : "tap_keypad";
  }
  if (storyShotMode === "xray_mechanism_cutaway") {
    return "point_at_board";
  }
  if (storyShotMode === "overhead_map_sweep") {
    return "scratch_chin_think";
  }
  if (storyShotMode === "climax_reveal_push") {
    return "shock_recoil";
  }
  if (beat === "establishing") {
    return sceneIndex === 0 ? "walk_in" : "slam_prop";
  }
  return "stand_idle";
}

function resolveDefaultCounterpartyRole(
  environmentId: EnvironmentId,
  storyShotMode: StoryShotMode
): CounterpartyRole {
  if (
    storyShotMode === "pov_hands_closeup" ||
    storyShotMode === "xray_mechanism_cutaway" ||
    storyShotMode === "overhead_map_sweep"
  ) {
    return "none";
  }
  switch (environmentId) {
    case "clinic_pharmacy_counter":
      return "doctor";
    case "bank_vault_desk":
      return "banker";
    case "treasury_audit_room":
    case "warehouse_scale_bay":
    case "port_customs_dock":
      return "official";
    case "datacenter_aisle":
    case "trading_floor_wall":
    case "subscription_office":
      return "executive";
    case "suburban_street_plot":
      return "friend";
    case "retail_checkout":
    case "grocery_aisle":
    case "airport_gate_desk":
    default:
      return "clerk";
  }
}

function resolveDefaultPovAction(
  storyShotMode: StoryShotMode,
  rig: VisualRigId,
  sceneType: string,
  characterProp: CharacterProp
): PovActionKind {
  if (storyShotMode !== "pov_hands_closeup") {
    return "none";
  }
  if (sceneType === "receipt_breakdown" || sceneType === "document_zoom") {
    return "write_ledger";
  }
  if (sceneType === "timeline_stack") {
    return "circle_calendar";
  }
  if (rig === "card_terminal" || characterProp === "card") {
    return "insert_card";
  }
  if (characterProp === "phone_bill") {
    return "tap_phone";
  }
  if (rig === "money_flow_scale" || sceneType === "dollar_split") {
    return "count_cash";
  }
  return "hold_invoice";
}

function sanitizeWorldPopups(
  raw: readonly WorldPopupSpec[] | null | undefined
): WorldPopupSpec[] {
  if (!raw || raw.length === 0) {
    return [];
  }
  const out: WorldPopupSpec[] = [];
  for (const item of raw.slice(0, 3)) {
    const text = cleanNoDashes(item.text, 18);
    if (!text) continue;
    const subtextClean =
      item.subtext !== null && item.subtext !== undefined
        ? cleanNoDashes(item.subtext, 24)
        : "";
    const tone =
      item.tone && VALID_WORLD_POPUP_TONES.has(item.tone)
        ? (item.tone as WorldPopupTone)
        : null;
    const kind =
      item.kind && VALID_WORLD_POPUP_KINDS.has(item.kind)
        ? (item.kind as WorldPopupKind)
        : null;
    out.push({
      text,
      subtext: subtextClean || null,
      tone,
      kind,
    });
  }
  return out;
}

function derivePropDefaultsFromData(
  scene: ZackDSceneInput
): {
  propTitle?: string;
  propMetric?: string;
  propSublabel?: string;
  propItems?: PropItemProps[];
} {
  const data = scene.data ?? {};
  const str = (key: string): string => cleanNoDashes(data[key], 48);
  let title = cleanNoDashes(scene.propTitle ?? "", 24);
  let metric = cleanNoDashes(scene.propMetric ?? scene.calloutMetric ?? "", 16);
  let sublabel = cleanNoDashes(scene.propSublabel ?? "", 28);
  let items: PropItemProps[] | undefined =
    scene.propItems && scene.propItems.length > 0
      ? scene.propItems.slice(0, 4).map((it) => ({
          label: cleanNoDashes(it.label, 24),
          value: cleanNoDashes(it.value, 16),
          highlight: Boolean(it.highlight),
        }))
      : undefined;

  switch (scene.scene_type) {
    case "hook_split": {
      if (!title) title = cleanNoDashes(str("kicker") || str("headline"), 24);
      if (!metric) metric = cleanNoDashes(str("right_value"), 16);
      if (!sublabel && str("left_value") && str("right_value")) {
        sublabel = cleanNoDashes(`${str("left_value")} to ${str("right_value")}`, 28);
      }
      if (!items && str("left_label") && str("right_label")) {
        items = [
          { label: cleanNoDashes(str("left_label"), 24), value: cleanNoDashes(str("left_value"), 16), highlight: false },
          { label: cleanNoDashes(str("right_label"), 24), value: cleanNoDashes(str("right_value"), 16), highlight: true },
        ];
      }
      break;
    }
    case "receipt_breakdown": {
      if (!title) title = cleanNoDashes(str("receipt_title"), 24);
      if (!metric) metric = cleanNoDashes(str("total_value"), 16);
      if (!sublabel) sublabel = cleanNoDashes(str("stamp_text"), 28);
      const rawItems = Array.isArray(data.items) ? (data.items as Record<string, unknown>[]) : [];
      if (!items && rawItems.length > 0) {
        items = rawItems.slice(0, 4).map((it) => ({
          label: cleanNoDashes(it.label, 24),
          value: cleanNoDashes(it.amount, 16),
          highlight: Boolean(it.highlight),
        }));
      }
      break;
    }
    case "dollar_split": {
      if (!title) title = cleanNoDashes(str("split_title"), 24);
      if (!metric) metric = cleanNoDashes(str("total_bill"), 16);
      if (!sublabel) sublabel = cleanNoDashes(str("footnote"), 28);
      const segs = Array.isArray(data.segments) ? (data.segments as Record<string, unknown>[]) : [];
      if (!items && segs.length > 0) {
        items = segs.slice(0, 4).map((s) => ({
          label: cleanNoDashes(s.label, 24),
          value: cleanNoDashes(s.display_amount || `${s.share_pct ?? ""}%`, 16),
          highlight: Boolean(s.highlight),
        }));
      }
      break;
    }
    case "bar_chart": {
      if (!title) title = cleanNoDashes(str("chart_title"), 24);
      if (!sublabel) sublabel = cleanNoDashes(str("footnote"), 28);
      const bars = Array.isArray(data.bars) ? (data.bars as Record<string, unknown>[]) : [];
      if (!items && bars.length > 0) {
        items = bars.slice(0, 4).map((b) => ({
          label: cleanNoDashes(b.label, 24),
          value: cleanNoDashes(b.display_value, 16),
          highlight: Boolean(b.highlight),
        }));
      }
      if (!metric && bars.length > 0) {
        const hi = bars.find((b) => Boolean(b.highlight)) ?? bars[0];
        metric = cleanNoDashes(hi.display_value, 16);
      }
      break;
    }
    case "line_chart": {
      if (!title) title = cleanNoDashes(str("chart_title"), 24);
      if (!metric) metric = cleanNoDashes(str("trend_badge"), 16);
      if (!sublabel) sublabel = cleanNoDashes(str("footnote"), 28);
      const pts = Array.isArray(data.points) ? (data.points as Record<string, unknown>[]) : [];
      if (!items && pts.length > 0) {
        items = pts.slice(-4).map((p) => ({
          label: cleanNoDashes(p.label, 24),
          value: cleanNoDashes(p.display_value, 16),
          highlight: Boolean(p.highlight),
        }));
      }
      break;
    }
    case "comparison_table": {
      if (!title) title = cleanNoDashes(str("table_title"), 24);
      if (!sublabel && str("left_header") && str("right_header")) {
        sublabel = cleanNoDashes(`${str("left_header")} vs ${str("right_header")}`, 28);
      }
      const rows = Array.isArray(data.rows) ? (data.rows as Record<string, unknown>[]) : [];
      if (!items && rows.length > 0) {
        items = rows.slice(0, 4).map((r) => ({
          label: cleanNoDashes(r.feature, 24),
          value: cleanNoDashes(r.right_value || r.left_value, 16),
          highlight: r.winner === "right",
        }));
      }
      if (!metric && rows.length > 0) metric = cleanNoDashes(rows[0].right_value, 16);
      break;
    }
    case "stat_counter": {
      if (!title) title = cleanNoDashes(str("eyebrow"), 24);
      if (!metric) {
        metric = cleanNoDashes(
          `${str("number_prefix")}${data.target_number ?? ""}${str("number_suffix")}`,
          16
        );
      }
      if (!sublabel) sublabel = cleanNoDashes(str("caption"), 28);
      break;
    }
    case "dot_grid": {
      if (!title) title = cleanNoDashes(str("grid_title"), 24);
      if (!metric) metric = cleanNoDashes(str("stat_headline"), 16);
      if (!sublabel) sublabel = cleanNoDashes(str("stat_label"), 28);
      break;
    }
    case "document_zoom": {
      if (!title) title = cleanNoDashes(str("source_header"), 24);
      if (!metric) metric = cleanNoDashes(str("stamp_text") || str("doc_date"), 16);
      if (!sublabel) sublabel = cleanNoDashes(str("highlight_text"), 28);
      break;
    }
    case "flow_diagram": {
      if (!title) title = cleanNoDashes(str("diagram_title"), 24);
      const steps = Array.isArray(data.steps) ? (data.steps as Record<string, unknown>[]) : [];
      if (!items && steps.length > 0) {
        items = steps.slice(0, 4).map((st, idx) => ({
          label: cleanNoDashes(st.title, 24),
          value: cleanNoDashes(`STEP ${idx + 1}`, 16),
          highlight: idx === steps.length - 1,
        }));
      }
      break;
    }
    case "timeline_stack": {
      if (!title) title = cleanNoDashes(str("timeline_title"), 24);
      const evs = Array.isArray(data.events) ? (data.events as Record<string, unknown>[]) : [];
      if (!items && evs.length > 0) {
        items = evs.slice(0, 4).map((ev, idx) => ({
          label: cleanNoDashes(ev.event, 24),
          value: cleanNoDashes(ev.year, 16),
          highlight: idx === evs.length - 1,
        }));
      }
      break;
    }
    case "quote_highlight": {
      if (!title) title = cleanNoDashes(str("attribution"), 24);
      if (!sublabel) sublabel = cleanNoDashes(str("quote"), 28);
      break;
    }
    case "callout_card": {
      if (!title) title = cleanNoDashes(str("badge"), 24);
      if (!metric) metric = cleanNoDashes(str("highlight_phrase"), 16);
      if (!sublabel) sublabel = cleanNoDashes(str("headline"), 28);
      break;
    }
    case "loop_closer": {
      if (!title) title = cleanNoDashes(str("takeaway_label"), 24);
      if (!sublabel) sublabel = cleanNoDashes(str("payoff_headline"), 28);
      if (!metric) metric = cleanNoDashes(str("loop_prompt"), 16);
      break;
    }
    default:
      break;
  }

  return {
    propTitle: title || undefined,
    propMetric: metric || undefined,
    propSublabel: sublabel || undefined,
    propItems: items,
  };
}

export function resolveDefaultShotBeats(
  beat: CameraBeat,
  rig: VisualRigId,
  cutawayStyle: CutawayStyle
): ShotBeat[] {
  if (beat === "establishing") {
    return [
      {
        startRatio: 0,
        endRatio: 0.55,
        shotType: "establishing_wide",
        cutawayStyle,
        focalHint: "grounded set action hook",
      },
      {
        startRatio: 0.55,
        endRatio: 1,
        shotType: rig === "card_terminal" ? "hand_macro" : "mechanism_cu",
        cutawayStyle,
        focalHint: "contact point push in",
      },
    ];
  }
  if (beat === "xray") {
    return [
      {
        startRatio: 0,
        endRatio: 0.48,
        shotType: "cutaway_orbit",
        cutawayStyle,
        focalHint: "slice open mechanism",
      },
      {
        startRatio: 0.48,
        endRatio: 1,
        shotType: rig === "money_flow_scale" ? "scale_drop_cu" : "mechanism_cu",
        cutawayStyle,
        focalHint: "internal payoff reveal",
      },
    ];
  }
  if (beat === "aftermath") {
    return [
      {
        startRatio: 0,
        endRatio: 0.5,
        shotType: "mechanism_cu",
        cutawayStyle,
        focalHint: "final consequence",
      },
      {
        startRatio: 0.5,
        endRatio: 1,
        shotType: "aftermath_pullback",
        cutawayStyle,
        focalHint: "loop match establishing frame",
      },
    ];
  }
  return [
    {
      startRatio: 0,
      endRatio: 0.52,
      shotType: rig === "money_flow_scale" ? "scale_drop_cu" : "cutaway_orbit",
      cutawayStyle,
      focalHint: "proof angle cutaway",
    },
    {
      startRatio: 0.52,
      endRatio: 1,
      shotType: "mechanism_cu",
      cutawayStyle,
      focalHint: "tight mechanism close up",
    },
  ];
}

export function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h === 0 ? 1337 : h;
}

function inferRigFromText(text: string): VisualRigId {
  const s = text.toLowerCase();
  if (/(irs|tax|401k|retirement|roth|pension|social security|medicare|treasury)/.test(s)) {
    return "tax_match_vault";
  }
  if (/(housing|rent|mortgage|real estate|homeowner|property tax|landlord)/.test(s)) {
    return "housing_deed_model";
  }
  if (/(utility|electric|power grid|energy|\bev\b|battery|telecom|broadband|phone plan)/.test(s)) {
    return "utility_grid_meter";
  }
  if (/(car loan|auto loan|dealer|vehicle|rideshare|uber|lyft|auto insurance)/.test(s)) {
    return "vehicle_dealer_lift";
  }
  if (/(shrink|package|box|cereal|ounce|oz\b|weight|chips|grocery|bag|portion|carton)/.test(s)) {
    return "shrink_package";
  }
  if (/(ai\b|chip|gpu|server|cloud|data center|compute|token|model|nvidia)/.test(s)) {
    return "ai_chip_server";
  }
  if (/(subscri|recurring|cancel|vault|lock|membership|auto.?renew|retention|dark pattern|trap)/.test(s)) {
    return "subscription_vault";
  }
  if (/(receipt|invoice|bill|itemized|fee|surcharge|checkout|ticket|statement|tip)/.test(s)) {
    return "receipt_printer";
  }
  if (/(split|scale|margin|ratio|markup|wholesale|retail|profit|compare|balance|share|percent|vs\b)/.test(s)) {
    return "money_flow_scale";
  }
  return "card_terminal";
}

function inferModeFromText(text: string, rig: VisualRigId): VisualMode {
  const s = text.toLowerCase();
  if (/(brain|mind|psycholog|dopamine|you\b|your wallet|shopper|consumer|fatigue|habit|impulse)/.test(s)) {
    return rig === "shrink_package" || rig === "subscription_vault"
      ? "clay_cartoon"
      : "macro_object";
  }
  return "macro_object";
}

export function resolveCameraBeat(
  sceneIndex: number,
  totalScenes: number,
  sceneType?: string,
  explicitBeat?: string | null,
  sfx?: string
): CameraBeat {
  if (explicitBeat && VALID_BEATS.has(explicitBeat)) {
    return explicitBeat as CameraBeat;
  }
  if (sfx === "xray_scan") {
    return "xray";
  }
  if (sceneType === "loop_closer" || (totalScenes > 2 && sceneIndex >= totalScenes - 1)) {
    return "aftermath";
  }
  if (sceneIndex <= 0) {
    return "establishing";
  }
  if (sceneIndex === 1) {
    return "xray";
  }
  return "result";
}

export function resolveZackDDirective(
  props: Pick<
    ZackDStageProps,
    | "runId"
    | "title"
    | "slug"
    | "subNiche"
    | "accentColor"
    | "visualMode"
    | "visualRig"
    | "environmentId"
    | "cutawayStyle"
    | "lightingMood"
    | "characterOutfitHex"
    | "xrayFocus"
    | "seed"
    | "scenes"
  >
): ZackDDirective {
  const contextText = [
    props.title ?? "",
    props.slug ?? "",
    props.subNiche ?? "",
    props.xrayFocus ?? "",
    props.runId ?? "",
  ]
    .join(" ")
    .trim();

  const topicRigPool = resolveTopicRigPool(
    contextText,
    props.slug ?? "",
    props.subNiche ?? "consumer_economics"
  );

  const firstSceneRig = props.scenes?.find((s) => s.visualRig && VALID_RIGS.has(s.visualRig))?.visualRig ?? null;
  const firstSceneMode = props.scenes?.find((s) => s.visualMode && VALID_MODES.has(s.visualMode))?.visualMode ?? null;
  const firstSceneEnv =
    props.scenes?.find((s) => s.environmentId && VALID_ENVIRONMENTS.has(s.environmentId))
      ?.environmentId ?? null;
  const firstSceneCutaway =
    props.scenes?.find((s) => s.cutawayStyle && VALID_CUTAWAYS.has(s.cutawayStyle))
      ?.cutawayStyle ?? null;
  const firstSceneMood =
    props.scenes?.find((s) => s.lightingMood && VALID_LIGHTING_MOODS.has(s.lightingMood))
      ?.lightingMood ?? null;

  const rig: VisualRigId =
    props.visualRig && VALID_RIGS.has(props.visualRig)
      ? props.visualRig
      : firstSceneRig ?? topicRigPool[0] ?? inferRigFromText(contextText);

  const orderedPool: VisualRigId[] = [rig];
  for (const cand of topicRigPool) {
    if (!orderedPool.includes(cand)) {
      orderedPool.push(cand);
    }
  }

  const mode: VisualMode =
    props.visualMode && VALID_MODES.has(props.visualMode)
      ? props.visualMode
      : firstSceneMode ?? inferModeFromText(contextText, rig);

  const environmentId: EnvironmentId =
    props.environmentId && VALID_ENVIRONMENTS.has(props.environmentId)
      ? props.environmentId
      : firstSceneEnv ?? resolveDefaultEnvironment(rig);

  const cutawayStyle: CutawayStyle =
    props.cutawayStyle && VALID_CUTAWAYS.has(props.cutawayStyle)
      ? props.cutawayStyle
      : firstSceneCutaway ?? "cross_section";

  const lightingMood: LightingMood =
    props.lightingMood && VALID_LIGHTING_MOODS.has(props.lightingMood)
      ? props.lightingMood
      : firstSceneMood ?? resolveDefaultLightingMood(environmentId);

  const characterOutfitHex =
    props.characterOutfitHex && HEX_COLOR_RE.test(props.characterOutfitHex)
      ? props.characterOutfitHex
      : null;

  const seed =
    typeof props.seed === "number" && Number.isFinite(props.seed) && props.seed !== 0
      ? Math.abs(Math.floor(props.seed))
      : hashSeed(`${props.runId ?? "american-markup"}|${rig}|${mode}|${environmentId}|${props.slug ?? ""}`);

  return {
    mode,
    rig,
    environmentId,
    cutawayStyle,
    lightingMood,
    characterOutfitHex,
    topicRigPool: orderedPool,
    xrayFocus: props.xrayFocus?.trim() || "hidden markup mechanism",
    accentColor: props.accentColor?.trim() || "#FFE14D",
    seed,
  };
}

function pickPoolRig(
  preferredRig: VisualRigId | null,
  pool: readonly VisualRigId[],
  rigCounts: Readonly<Partial<Record<VisualRigId, number>>>,
  usedRigs: ReadonlySet<VisualRigId>,
  recentRigs: readonly VisualRigId[],
  prevRig: VisualRigId | null,
  seedOffset: number,
  enforceUnique: boolean,
  avoidRig: VisualRigId | null = null
): VisualRigId {
  const allowShrink = pool.includes("shrink_package");
  const candidatePool: VisualRigId[] = [...pool];
  for (const fb of FALLBACK_NON_GROCERY_RIGS) {
    if (!candidatePool.includes(fb)) {
      candidatePool.push(fb);
    }
  }
  const safePool: readonly VisualRigId[] = allowShrink
    ? candidatePool
    : candidatePool.filter((r) => r !== "shrink_package");

  if (
    preferredRig &&
    preferredRig !== prevRig &&
    (!enforceUnique || !usedRigs.has(preferredRig)) &&
    (allowShrink || preferredRig !== "shrink_package") &&
    (pool.includes(preferredRig) || !enforceUnique)
  ) {
    return preferredRig;
  }

  // Strictly prefer unused rigs when total <= 8 so Shorts get 0 repeated rigs
  if (enforceUnique) {
    const unusedInDomain = pool.filter(
      (r) => !usedRigs.has(r) && r !== prevRig && r !== avoidRig
    );
    if (unusedInDomain.length > 0) {
      if (preferredRig && unusedInDomain.includes(preferredRig)) {
        return preferredRig;
      }
      return unusedInDomain[seedOffset % unusedInDomain.length] ?? unusedInDomain[0];
    }
    const unusedAny = safePool.filter(
      (r) => !usedRigs.has(r) && r !== prevRig && r !== avoidRig
    );
    if (unusedAny.length > 0) {
      return unusedAny[seedOffset % unusedAny.length] ?? unusedAny[0];
    }
  }

  const cooldownBlocked = new Set<VisualRigId>(recentRigs.slice(-3));
  const cooled = safePool.filter(
    (r) => r !== prevRig && r !== avoidRig && !cooldownBlocked.has(r)
  );
  const nonPrev = cooled.length > 0 ? cooled : safePool.filter((r) => r !== prevRig);
  const candidates = nonPrev.length > 0 ? nonPrev : safePool;
  const minCount = candidates.reduce(
    (minVal, r) => Math.min(minVal, rigCounts[r] ?? 0),
    Number.POSITIVE_INFINITY
  );
  const leastUsed = candidates.filter((r) => (rigCounts[r] ?? 0) === minCount);

  if (preferredRig && leastUsed.includes(preferredRig) && preferredRig !== avoidRig) {
    return preferredRig;
  }
  const withoutAvoid = avoidRig ? leastUsed.filter((r) => r !== avoidRig) : leastUsed;
  const pickList = withoutAvoid.length > 0 ? withoutAvoid : leastUsed;
  return pickList[seedOffset % pickList.length] ?? safePool[0];
}

function pickDistinctEnvironment(
  preferred: EnvironmentId | null,
  rig: VisualRigId,
  prevEnv: EnvironmentId | null,
  envCounts: Readonly<Partial<Record<EnvironmentId, number>>>,
  seedOffset: number,
  isFinalAftermath: boolean,
  primaryEnv: EnvironmentId
): EnvironmentId {
  const rigDefault = resolveDefaultEnvironment(rig);
  if (isFinalAftermath) {
    if (preferred && preferred !== prevEnv) {
      return preferred;
    }
    if (primaryEnv !== prevEnv) {
      return primaryEnv;
    }
    if (rigDefault !== prevEnv) {
      return rigDefault;
    }
  } else if (preferred && preferred !== prevEnv && (envCounts[preferred] ?? 0) < 2) {
    return preferred;
  } else if (rigDefault !== prevEnv && (envCounts[rigDefault] ?? 0) < 2) {
    return rigDefault;
  }

  const nonPrev = ALL_ENVIRONMENTS.filter((e) => e !== prevEnv);
  const minCount = nonPrev.reduce(
    (minVal, e) => Math.min(minVal, envCounts[e] ?? 0),
    Number.POSITIVE_INFINITY
  );
  const leastUsed = nonPrev.filter((e) => (envCounts[e] ?? 0) === minCount);
  return leastUsed[seedOffset % leastUsed.length] ?? rigDefault;
}

function pickDistinctMood(
  preferred: LightingMood | null,
  envId: EnvironmentId,
  prevMood: LightingMood | null,
  seedOffset: number
): LightingMood {
  const envDefault = resolveDefaultLightingMood(envId);
  if (preferred && preferred !== prevMood) {
    return preferred;
  }
  if (envDefault !== prevMood) {
    return envDefault;
  }
  for (let i = 0; i < ALL_LIGHTING_MOODS.length; i++) {
    const cand = ALL_LIGHTING_MOODS[(seedOffset + i) % ALL_LIGHTING_MOODS.length];
    if (cand !== prevMood) {
      return cand;
    }
  }
  return envDefault;
}

function pickFramingForScene(
  sceneIndex: number,
  beat: CameraBeat,
  rig: VisualRigId,
  prevRig: VisualRigId | null,
  prevFraming: CameraFraming | null,
  explicit: CameraFraming | null
): CameraFraming {
  if (explicit && !(rig === prevRig && explicit === prevFraming)) {
    return explicit;
  }
  if (beat === "establishing" && sceneIndex === 0) {
    return "establishing_wide";
  }
  if (beat === "aftermath") {
    return "aftermath_pullback";
  }
  for (let i = 0; i < MIDDLE_FRAMING_CYCLE.length; i++) {
    const cand = MIDDLE_FRAMING_CYCLE[(sceneIndex + i) % MIDDLE_FRAMING_CYCLE.length];
    if (cand !== prevFraming) {
      return cand;
    }
  }
  return beat === "xray" ? "top_cutaway" : "macro_tight";
}

export function resolveSceneStagePlan(
  scenes: readonly ZackDSceneInput[],
  directive: ZackDDirective
): SceneStageSlot[] {
  const fallbackSecondRig: VisualRigId =
    directive.rig === "receipt_printer" ? "money_flow_scale" : "receipt_printer";
  const pool: readonly VisualRigId[] =
    directive.topicRigPool && directive.topicRigPool.length > 0
      ? directive.topicRigPool
      : [directive.rig, fallbackSecondRig];
  const autoPoolBase = pool.filter((r) => r !== "custom_diorama");
  const autoPool: readonly VisualRigId[] =
    autoPoolBase.length > 0 ? autoPoolBase : FALLBACK_NON_GROCERY_RIGS;

  if (!scenes.length) {
    const secondRig: VisualRigId =
      autoPool.find((r) => r !== directive.rig) ??
      (directive.rig === "receipt_printer" ? "money_flow_scale" : "receipt_printer");
    const secondEnv = resolveDefaultEnvironment(secondRig);
    return [
      {
        sceneIndex: 0,
        sceneType: "hook_split",
        startFrame: 0,
        durationInFrames: 90,
        endFrame: 90,
        beat: "establishing",
        mode: directive.mode,
        rig: directive.rig,
        environmentId: directive.environmentId,
        cutawayStyle: directive.cutawayStyle,
        lightingMood: directive.lightingMood,
        cameraFraming: "establishing_wide",
        showCharacter: directive.mode === "clay_cartoon",
        characterMood: "neutral",
        characterProp: defaultCharacterPropForRig(directive.rig),
        characterOutfitHex: directive.characterOutfitHex,
        transitionIn: resolveTransitionKind(0),
        storyShotMode: "full_world_action",
        actorPose: "walk_in",
        counterpartyRole: resolveDefaultCounterpartyRole(
          directive.environmentId,
          "full_world_action"
        ),
        povAction: "none",
        worldPopups: [],
        custom3dScene: null,
        shotBeats: resolveDefaultShotBeats("establishing", directive.rig, directive.cutawayStyle),
        angleVariant: 0,
        showClayOverlay: directive.mode === "clay_cartoon",
        captions: [],
      },
      {
        sceneIndex: 1,
        sceneType: "receipt_breakdown",
        startFrame: 90,
        durationInFrames: 90,
        endFrame: 180,
        beat: "xray",
        mode: directive.mode,
        rig: secondRig,
        environmentId: secondEnv,
        cutawayStyle: "exploded",
        lightingMood: pickDistinctMood(
          resolveDefaultLightingMood(secondEnv),
          secondEnv,
          directive.lightingMood,
          1
        ),
        cameraFraming: "macro_tight",
        showCharacter: false,
        characterMood: "worried",
        characterProp: defaultCharacterPropForRig(secondRig),
        characterOutfitHex: directive.characterOutfitHex,
        transitionIn: resolveTransitionKind(1),
        storyShotMode: "xray_mechanism_cutaway",
        actorPose: "point_at_board",
        counterpartyRole: "none",
        povAction: "none",
        worldPopups: [],
        custom3dScene: null,
        shotBeats: resolveDefaultShotBeats("xray", secondRig, "exploded"),
        angleVariant: 1,
        showClayOverlay: false,
        captions: [],
      },
    ];
  }

  const total = scenes.length;
  const enforceUniqueRigs = total <= 8;
  const rigCounts: Partial<Record<VisualRigId, number>> = {};
  const envCounts: Partial<Record<EnvironmentId, number>> = {};
  const usedRigs = new Set<VisualRigId>();
  const recentRigs: VisualRigId[] = [];
  const baseCutawayIdx = Math.max(0, ALL_CUTAWAY_STYLES.indexOf(directive.cutawayStyle));
  let prevRig: VisualRigId | null = null;
  let prevEnv: EnvironmentId | null = null;
  let prevMood: LightingMood | null = null;
  let prevCutaway: CutawayStyle | null = null;
  let prevFraming: CameraFraming | null = null;
  let prevStoryShotMode: StoryShotMode | null = null;
  let firstRig: VisualRigId = directive.rig;
  let primaryEnv: EnvironmentId = directive.environmentId;

  return scenes.map((scene, idx) => {
    const startFrame = Math.max(0, Math.floor(scene.startFrame));
    const durationInFrames = Math.max(1, Math.floor(scene.durationInFrames));
    const endFrame = startFrame + durationInFrames;
    const beat = resolveCameraBeat(idx, total, scene.scene_type, scene.cameraBeat, scene.sfx);

    const isFinalAftermath = total > 2 && idx === total - 1;
    const explicitRig =
      scene.visualRig && VALID_RIGS.has(scene.visualRig) ? scene.visualRig : null;
    const explicitEnv =
      scene.environmentId && VALID_ENVIRONMENTS.has(scene.environmentId)
        ? scene.environmentId
        : null;
    const explicitMode =
      scene.visualMode && VALID_MODES.has(scene.visualMode) ? scene.visualMode : null;
    const explicitMood =
      scene.lightingMood && VALID_LIGHTING_MOODS.has(scene.lightingMood)
        ? scene.lightingMood
        : null;
    const explicitFraming =
      scene.cameraFraming && VALID_CAMERA_FRAMINGS.has(scene.cameraFraming)
        ? scene.cameraFraming
        : null;
    const explicitCutaway =
      scene.cutawayStyle && VALID_CUTAWAYS.has(scene.cutawayStyle)
        ? scene.cutawayStyle
        : null;
    const explicitCharMood =
      scene.characterMood && VALID_CHARACTER_MOODS.has(scene.characterMood)
        ? scene.characterMood
        : null;
    const explicitCharProp =
      scene.characterProp && VALID_CHARACTER_PROPS.has(scene.characterProp)
        ? scene.characterProp
        : null;
    const explicitTransition =
      scene.transitionIn && VALID_TRANSITIONS.has(scene.transitionIn)
        ? scene.transitionIn
        : null;
    const explicitStoryShotMode =
      scene.storyShotMode && VALID_STORY_SHOT_MODES.has(scene.storyShotMode)
        ? scene.storyShotMode
        : null;
    const explicitActorPose =
      scene.actorPose && VALID_ACTOR_POSES.has(scene.actorPose)
        ? scene.actorPose
        : null;
    const explicitCounterpartyRole =
      scene.counterpartyRole && VALID_COUNTERPARTY_ROLES.has(scene.counterpartyRole)
        ? scene.counterpartyRole
        : null;
    const explicitPovAction =
      scene.povAction && VALID_POV_ACTION_KINDS.has(scene.povAction)
        ? scene.povAction
        : null;

    const cutawayStyle: CutawayStyle =
      explicitCutaway ??
      (() => {
        const rot = ALL_CUTAWAY_STYLES[(baseCutawayIdx + idx) % ALL_CUTAWAY_STYLES.length];
        if (idx > 0 && rot === prevCutaway) {
          return ALL_CUTAWAY_STYLES[(baseCutawayIdx + idx + 1) % ALL_CUTAWAY_STYLES.length];
        }
        return rot;
      })();

    let mode: VisualMode;
    let rig: VisualRigId;
    let environmentId: EnvironmentId;
    let angleVariant: number;

    if (idx === 0) {
      mode = explicitMode ?? directive.mode;
      rig = explicitRig ?? directive.rig;
      environmentId = explicitEnv ?? directive.environmentId;
      angleVariant = 0;
      firstRig = rig;
      primaryEnv = environmentId;
    } else if (isFinalAftermath) {
      mode = explicitMode ?? "clay_cartoon";
      rig =
        explicitRig ??
        pickPoolRig(
          null,
          autoPool,
          rigCounts,
          usedRigs,
          recentRigs,
          prevRig,
          idx,
          enforceUniqueRigs,
          autoPool.length > 2 && firstRig !== "custom_diorama" ? firstRig : null
        );
      environmentId =
        explicitEnv ??
        pickDistinctEnvironment(
          primaryEnv,
          rig,
          prevEnv,
          envCounts,
          idx,
          true,
          primaryEnv
        );
      angleVariant = 3;
    } else {
      mode = explicitMode ?? directive.mode;
      rig =
        explicitRig ??
        pickPoolRig(
          null,
          autoPool,
          rigCounts,
          usedRigs,
          recentRigs,
          prevRig,
          idx,
          enforceUniqueRigs
        );
      environmentId =
        explicitEnv ??
        pickDistinctEnvironment(
          null,
          rig,
          prevEnv,
          envCounts,
          idx,
          false,
          primaryEnv
        );
      angleVariant = idx % 3;
    }

    const cameraFraming =
      explicitFraming ??
      pickFramingForScene(idx, beat, rig, prevRig, prevFraming, null);
    const lightingMood =
      explicitMood ??
      (idx === 0
        ? directive.lightingMood
        : pickDistinctMood(
            isFinalAftermath ? directive.lightingMood : null,
            environmentId,
            prevMood,
            idx
          ));

    const showCharacter =
      typeof scene.showCharacter === "boolean"
        ? scene.showCharacter
        : isFinalAftermath || (idx === 0 && mode === "clay_cartoon");
    const characterMood: CharacterMood =
      explicitCharMood ?? (isFinalAftermath ? "shock" : beat === "xray" ? "worried" : "neutral");
    const characterProp: CharacterProp =
      explicitCharProp ?? defaultCharacterPropForRig(rig);
    const characterOutfitHex =
      scene.characterOutfitHex && HEX_COLOR_RE.test(scene.characterOutfitHex)
        ? scene.characterOutfitHex
        : directive.characterOutfitHex;
    const transitionIn: TransitionKind = explicitTransition ?? resolveTransitionKind(idx);
    const storyShotMode: StoryShotMode =
      explicitStoryShotMode ??
      resolveDefaultStoryShotMode(
        beat,
        idx,
        isFinalAftermath,
        scene.scene_type,
        prevStoryShotMode
      );
    const actorPose: ActorPose =
      explicitActorPose ??
      resolveDefaultActorPose(beat, storyShotMode, idx, scene.scene_type, characterMood);
    const counterpartyRole: CounterpartyRole =
      explicitCounterpartyRole ??
      resolveDefaultCounterpartyRole(environmentId, storyShotMode);
    const povAction: PovActionKind =
      explicitPovAction ??
      resolveDefaultPovAction(storyShotMode, rig, scene.scene_type, characterProp);
    const worldPopups: WorldPopupSpec[] = sanitizeWorldPopups(scene.worldPopups);

    const derivedProps = derivePropDefaultsFromData(scene);
    const propVariant = scene.propVariant ? cleanNoDashes(scene.propVariant, 24).toLowerCase() : undefined;
    const isCustomWithSpec = rig === "custom_diorama" && Boolean(scene.custom3dScene);

    if (!isCustomWithSpec) {
      rigCounts[rig] = (rigCounts[rig] ?? 0) + 1;
      usedRigs.add(rig);
      recentRigs.push(rig);
    }
    envCounts[environmentId] = (envCounts[environmentId] ?? 0) + 1;
    prevRig = isCustomWithSpec ? null : rig;
    prevEnv = environmentId;
    prevMood = lightingMood;
    prevCutaway = cutawayStyle;
    prevFraming = cameraFraming;
    prevStoryShotMode = storyShotMode;

    const shotBeats =
      scene.shotBeats && scene.shotBeats.length > 0
        ? scene.shotBeats
        : resolveDefaultShotBeats(beat, rig, cutawayStyle);

    return {
      sceneIndex: idx,
      sceneType: scene.scene_type,
      startFrame,
      durationInFrames,
      endFrame,
      beat,
      mode,
      rig,
      environmentId,
      cutawayStyle,
      lightingMood,
      cameraFraming,
      showCharacter,
      characterMood,
      characterProp,
      characterOutfitHex,
      transitionIn,
      storyShotMode,
      actorPose,
      counterpartyRole,
      povAction,
      worldPopups,
      custom3dScene: scene.custom3dScene ?? null,
      propTitle: derivedProps.propTitle,
      propMetric: derivedProps.propMetric,
      propSublabel: derivedProps.propSublabel,
      propVariant,
      propItems: derivedProps.propItems,
      shotBeats,
      angleVariant,
      showClayOverlay: showCharacter,
      calloutMetric: scene.calloutMetric ?? derivedProps.propMetric,
      captions: scene.captions ?? [],
      data: scene.data,
    };
  });
}
