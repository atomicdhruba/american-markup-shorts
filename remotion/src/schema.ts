import { z } from "zod";

export const VisualModeSchema = z.enum(["clay_cartoon", "macro_object"]);

export type VisualMode = z.infer<typeof VisualModeSchema>;

export const VisualRigSchema = z.enum([
  "card_terminal",
  "receipt_printer",
  "shrink_package",
  "subscription_vault",
  "money_flow_scale",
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
]);

export type VisualRig = z.infer<typeof VisualRigSchema>;

export const EnvironmentIdSchema = z.enum([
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

export type EnvironmentId = z.infer<typeof EnvironmentIdSchema>;

export const LightingMoodSchema = z.enum([
  "warm_retail",
  "cold_tech",
  "noir_vault",
  "clinical_white",
  "market_neon",
  "daylight_terminal",
  "amber_industrial",
]);

export type LightingMood = z.infer<typeof LightingMoodSchema>;

export const CameraFramingSchema = z.enum([
  "establishing_wide",
  "macro_tight",
  "low_hero",
  "top_cutaway",
  "over_shoulder",
  "side_profile",
  "aftermath_pullback",
]);

export type CameraFraming = z.infer<typeof CameraFramingSchema>;

export const TransitionKindSchema = z.enum([
  "hard_match",
  "whip_left",
  "whip_right",
  "dolly_through",
  "crane_tilt",
  "iris_reveal",
  "light_leak_warm",
]);

export type TransitionKind = z.infer<typeof TransitionKindSchema>;

export const CharacterMoodSchema = z.enum([
  "neutral",
  "worried",
  "shock",
  "smug",
  "skeptical",
]);

export type CharacterMood = z.infer<typeof CharacterMoodSchema>;

export const CharacterPropSchema = z.enum([
  "none",
  "wallet",
  "receipt",
  "card",
  "phone_bill",
  "boarding_pass",
  "bag",
  "dossier",
]);

export type CharacterProp = z.infer<typeof CharacterPropSchema>;

export const PropItemSchema = z.object({
  label: z
    .string()
    .max(24)
    .refine((s) => !/[\u2013\u2014]/.test(s), "No em/en-dashes in prop labels"),
  value: z
    .string()
    .max(16)
    .refine((s) => !/[\u2013\u2014]/.test(s), "No em/en-dashes in prop values"),
  highlight: z.boolean().optional(),
});

export type PropItem = z.infer<typeof PropItemSchema>;

export const CutawayStyleSchema = z.enum([
  "cross_section",
  "exploded",
  "xray_shell",
]);

export type CutawayStyle = z.infer<typeof CutawayStyleSchema>;

export const ShotTypeSchema = z.enum([
  "establishing_wide",
  "hand_macro",
  "cutaway_orbit",
  "mechanism_cu",
  "scale_drop_cu",
  "aftermath_pullback",
]);

export type ShotType = z.infer<typeof ShotTypeSchema>;

export const ShotBeatSchema = z.object({
  startRatio: z.number().min(0).max(1),
  endRatio: z.number().min(0).max(1),
  shotType: ShotTypeSchema,
  cutawayStyle: CutawayStyleSchema.nullable().optional(),
  focalHint: z.string().optional(),
});

export type ShotBeat = z.infer<typeof ShotBeatSchema>;

export const CaptionWordSchema = z.object({
  text: z.string(),
  startMs: z.number(),
  endMs: z.number(),
  timestampMs: z.number().nullable(),
  confidence: z.number().nullable(),
});

export type CaptionWord = z.infer<typeof CaptionWordSchema>;

export const RenderedSceneSchema = z.object({
  scene_type: z.enum([
    "hook_split",
    "stat_counter",
    "bar_chart",
    "flow_diagram",
    "callout_card",
    "loop_closer",
    "comparison_table",
    "timeline_stack",
    "quote_highlight",
    "receipt_breakdown",
    "dollar_split",
    "dot_grid",
    "line_chart",
    "document_zoom",
  ]),
  durationInFrames: z.number().int().positive(),
  startFrame: z.number().int().nonnegative(),
  audioFile: z.string(),
  mediaFile: z.string().optional(),
  mediaType: z.enum(["video", "image", "none"]).optional(),
  mediaFileAlt: z.string().optional(),
  mediaTypeAlt: z.enum(["video", "image", "none"]).optional(),
  chapterTitle: z.string().optional(),
  sfx: z.enum([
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
  ]),
  cameraBeat: z.string().nullable().optional(),
  calloutMetric: z.string().optional(),
  visualMode: VisualModeSchema.nullable().optional(),
  visualRig: VisualRigSchema.nullable().optional(),
  environmentId: EnvironmentIdSchema.nullable().optional(),
  cutawayStyle: CutawayStyleSchema.nullable().optional(),
  propTitle: z.string().max(24).nullable().optional(),
  propMetric: z.string().max(16).nullable().optional(),
  propSublabel: z.string().max(28).nullable().optional(),
  propVariant: z.string().max(24).nullable().optional(),
  propItems: z.array(PropItemSchema).max(4).nullable().optional(),
  lightingMood: LightingMoodSchema.nullable().optional(),
  cameraFraming: CameraFramingSchema.nullable().optional(),
  showCharacter: z.boolean().nullable().optional(),
  characterMood: CharacterMoodSchema.nullable().optional(),
  characterProp: CharacterPropSchema.nullable().optional(),
  characterOutfitHex: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .nullable()
    .optional(),
  transitionIn: TransitionKindSchema.nullable().optional(),
  shotBeats: z.array(ShotBeatSchema).optional(),
  captions: z.array(CaptionWordSchema),
  data: z.record(z.string(), z.unknown()),
});

export type RenderedScene = z.infer<typeof RenderedSceneSchema>;

export const ShortPropsSchema = z.object({
  runId: z.string(),
  fps: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  totalDurationInFrames: z.number().int().positive(),
  accentColor: z.string(),
  hookStyle: z.string().optional(),
  visualTheme: z.string().optional(),
  visualStyle: z.string().optional(),
  visualMode: VisualModeSchema.nullable().optional(),
  visualRig: VisualRigSchema.nullable().optional(),
  environmentId: EnvironmentIdSchema.nullable().optional(),
  cutawayStyle: CutawayStyleSchema.nullable().optional(),
  lightingMood: LightingMoodSchema.nullable().optional(),
  characterOutfitHex: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .nullable()
    .optional(),
  xrayFocus: z.string().optional(),
  seriesBadge: z.string(),
  musicFile: z.string(),
  scenes: z.array(RenderedSceneSchema).min(1),
});

export type ShortProps = z.infer<typeof ShortPropsSchema>;
