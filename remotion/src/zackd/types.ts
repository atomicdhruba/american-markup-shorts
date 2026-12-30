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
  | "filing_ledger_press";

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
  | "port_customs_dock";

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

export interface PropItemProps {
  readonly label: string;
  readonly value: string;
  readonly highlight?: boolean;
}

export const TRANSITION_CYCLE: readonly TransitionKind[] = [
  "dolly_through",
  "whip_left",
  "hard_match",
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
};

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

const TOPIC_RIG_POOLS: readonly (readonly [readonly string[], readonly VisualRigId[]])[] = [
  [
    ["lawyer", "lawyers", "law firm", "attorney", "attorneys", "legal", "billable", "hourly billing", "retainer", "lawsuit", "sec", "10-k", "ftc", "doj", "antitrust", "ruling", "contract", "settlement", "filing", "filings", "regulation", "fine"],
    ["filing_ledger_press", "medical_billing_desk", "receipt_printer", "money_flow_scale", "subscription_vault"],
  ],
  [
    ["airline", "airlines", "flight", "flights", "airport", "tsa", "boeing", "plane", "baggage", "carry-on", "delta", "united", "american airlines", "spirit", "frontier", "overbooking", "hotel", "resort fee", "airbnb"],
    ["airline_cabin_seat", "receipt_printer", "money_flow_scale", "filing_ledger_press"],
  ],
  [
    ["hospital", "hospitals", "er bill", "medical", "healthcare", "clinic", "doctor", "pbm", "pharmacy", "drug", "prescription", "insulin", "copay", "deductible", "health insurance", "insurance"],
    ["medical_billing_desk", "receipt_printer", "filing_ledger_press", "money_flow_scale"],
  ],
  [
    ["stock", "stocks", "market", "markets", "wall street", "s&p", "nasdaq", "etf", "earnings", "buyback", "dividend", "ipo", "fed", "interest rate", "bond", "yield", "short squeeze", "hedge fund"],
    ["stock_ticker_tower", "filing_ledger_press", "money_flow_scale", "subscription_vault"],
  ],
  [
    ["tariff", "tariffs", "shipping", "freight", "container", "port", "customs", "supply chain", "import", "imports", "cargo", "logistics", "warehouse"],
    ["shipping_container", "money_flow_scale", "receipt_printer", "filing_ledger_press"],
  ],
  [
    ["mcdonald", "mcdonalds", "fast food", "drive-thru", "burger", "doordash", "ubereats", "grubhub", "delivery", "restaurant", "diner", "tipping", "tip screen", "starbucks", "coffee"],
    ["drive_thru_kiosk", "receipt_printer", "card_terminal", "money_flow_scale"],
  ],
  [
    ["nvidia", "gpu", "gpus", "chip", "chips", "semiconductor", "openai", "chatgpt", "ai", "cloud", "server", "data center", "datacenter", "compute", "token", "tokens", "cuda", "tsmc", "microsoft", "apple", "tesla"],
    ["ai_chip_server", "stock_ticker_tower", "money_flow_scale", "shipping_container"],
  ],
  [
    ["credit card", "debit card", "card", "swipe", "interchange", "visa", "mastercard", "amex", "chase", "sapphire", "bnpl", "pay-in-4", "klarna", "affirm", "gift card", "float", "stripe", "fintech", "bank"],
    ["card_terminal", "receipt_printer", "money_flow_scale", "subscription_vault"],
  ],
  [
    ["subscription", "subscriptions", "membership", "costco", "prime", "netflix", "spotify", "gym", "warranty", "protection plan", "auto-renew", "renewal", "lock-in", "churn", "saas", "bundle", "ticketmaster", "concert"],
    ["subscription_vault", "receipt_printer", "filing_ledger_press", "money_flow_scale"],
  ],
  [
    ["shrinkflation", "shrink", "ounce", "ounces", "oz", "package", "packaging", "cereal", "chip bag", "chip bags", "snack bag", "snack bags", "grocery", "supermarket", "printer ink", "ink", "toner", "cartridge", "coffee pod", "keurig", "razor", "retail"],
    ["shrink_package", "receipt_printer", "money_flow_scale", "shipping_container"],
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
    return ["ai_chip_server", "stock_ticker_tower", "money_flow_scale", "shipping_container"];
  }
  if (niche === "fintech_and_cards") {
    return ["card_terminal", "receipt_printer", "money_flow_scale", "subscription_vault"];
  }
  if (niche === "us_business_money") {
    return ["stock_ticker_tower", "filing_ledger_press", "money_flow_scale", "receipt_printer"];
  }
  return ["receipt_printer", "money_flow_scale", "subscription_vault", "shrink_package"];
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
      return "receipt";
    case "airline_cabin_seat":
      return "boarding_pass";
    case "filing_ledger_press":
      return "dossier";
    case "medical_billing_desk":
      return "phone_bill";
    case "shrink_package":
    case "drive_thru_kiosk":
      return "bag";
    default:
      return "wallet";
  }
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
  prevRig: VisualRigId | null,
  seedOffset: number,
  avoidRig: VisualRigId | null = null
): VisualRigId {
  const safePool: readonly VisualRigId[] =
    pool.length > 0 ? pool : ["receipt_printer", "money_flow_scale"];
  if (preferredRig && safePool.includes(preferredRig) && preferredRig !== prevRig) {
    return preferredRig;
  }

  const nonPrev = safePool.filter((r) => r !== prevRig);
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

  if (!scenes.length) {
    const secondRig: VisualRigId =
      pool.find((r) => r !== directive.rig) ??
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
        cutawayStyle: directive.cutawayStyle,
        lightingMood: resolveDefaultLightingMood(secondEnv),
        cameraFraming: "macro_tight",
        showCharacter: false,
        characterMood: "worried",
        characterProp: defaultCharacterPropForRig(secondRig),
        characterOutfitHex: directive.characterOutfitHex,
        transitionIn: resolveTransitionKind(1),
        shotBeats: resolveDefaultShotBeats("xray", secondRig, directive.cutawayStyle),
        angleVariant: 1,
        showClayOverlay: false,
        captions: [],
      },
    ];
  }

  const total = scenes.length;
  const rigCounts: Partial<Record<VisualRigId, number>> = {};
  const baseCutawayIdx = Math.max(0, ALL_CUTAWAY_STYLES.indexOf(directive.cutawayStyle));
  let prevRig: VisualRigId | null = null;
  let prevFraming: CameraFraming | null = null;
  let firstRig: VisualRigId = directive.rig;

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

    const cutawayStyle: CutawayStyle =
      scene.cutawayStyle && VALID_CUTAWAYS.has(scene.cutawayStyle)
        ? scene.cutawayStyle
        : idx >= 2
          ? ALL_CUTAWAY_STYLES[(baseCutawayIdx + idx) % ALL_CUTAWAY_STYLES.length]
          : directive.cutawayStyle;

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
    } else if (isFinalAftermath) {
      mode = explicitMode ?? "clay_cartoon";
      rig =
        explicitRig ??
        pickPoolRig(null, pool, rigCounts, prevRig, idx, pool.length > 2 ? firstRig : null);
      environmentId = explicitEnv ?? directive.environmentId;
      angleVariant = 3;
    } else {
      mode = explicitMode ?? directive.mode;
      rig = explicitRig ?? pickPoolRig(null, pool, rigCounts, prevRig, idx);
      environmentId = explicitEnv ?? resolveDefaultEnvironment(rig);
      angleVariant = idx % 3;
    }

    const cameraFraming = pickFramingForScene(
      idx,
      beat,
      rig,
      prevRig,
      prevFraming,
      explicitFraming
    );
    const lightingMood =
      explicitMood ??
      (idx === 0 || isFinalAftermath
        ? directive.lightingMood
        : resolveDefaultLightingMood(environmentId));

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

    const derivedProps = derivePropDefaultsFromData(scene);
    const propVariant = scene.propVariant ? cleanNoDashes(scene.propVariant, 24).toLowerCase() : undefined;

    rigCounts[rig] = (rigCounts[rig] ?? 0) + 1;
    prevRig = rig;
    prevFraming = cameraFraming;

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
