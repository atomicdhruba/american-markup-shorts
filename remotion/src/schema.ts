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
  "custom_diorama",
]);

export type VisualRig = z.infer<typeof VisualRigSchema>;

export const DioramaLayoutSchema = z.enum([
  "hero_center",
  "duo_comparison",
  "flow_pipeline",
  "cutaway_chamber",
  "stack_vs_board",
  "scale_fulcrum",
]);

export type DioramaLayout = z.infer<typeof DioramaLayoutSchema>;

export const StudioSurfaceFinishSchema = z.enum([
  "walnut_wood",
  "brushed_steel",
  "slate_marble",
  "matte_concrete",
  "obsidian_glass",
  "clinical_corian",
]);

export type StudioSurfaceFinish = z.infer<typeof StudioSurfaceFinishSchema>;

export const StudioBackdropStyleSchema = z.enum([
  "vertical_louvers",
  "grid_blueprint",
  "vault_ribs",
  "tile_wall",
  "server_perforated",
  "clean_studio",
]);

export type StudioBackdropStyle = z.infer<typeof StudioBackdropStyleSchema>;

export const StudioPartFinishSchema = z.enum([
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
]);

export type StudioPartFinish = z.infer<typeof StudioPartFinishSchema>;

export const StudioPartMotionSchema = z.enum([
  "float_inspect",
  "spin_mechanism",
  "piston_compress",
  "fluid_fill",
  "flow_stream",
  "needle_surge",
  "xray_explode",
  "stamp_impact",
]);

export type StudioPartMotion = z.infer<typeof StudioPartMotionSchema>;

export const StudioPartRoleSchema = z.enum([
  "hero",
  "left",
  "right",
  "conduit",
  "board",
  "accent",
]);

export type StudioPartRole = z.infer<typeof StudioPartRoleSchema>;

export const StudioPartKindSchema = z.enum([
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
]);

export type StudioPartKind = z.infer<typeof StudioPartKindSchema>;

export const Custom3DPartSchema = z.object({
  part: StudioPartKindSchema,
  role: StudioPartRoleSchema.nullable().optional(),
  finish: StudioPartFinishSchema.nullable().optional(),
  motion: StudioPartMotionSchema.nullable().optional(),
  label: z
    .string()
    .max(20)
    .refine((s) => !/[\u2013\u2014]/.test(s), "No em/en-dashes in custom 3D part labels")
    .nullable()
    .optional(),
  value: z
    .string()
    .max(16)
    .refine((s) => !/[\u2013\u2014]/.test(s), "No em/en-dashes in custom 3D part values")
    .nullable()
    .optional(),
  fillRatio: z.number().min(0.05).max(1).nullable().optional(),
});

export type Custom3DPartSpec = z.infer<typeof Custom3DPartSchema>;

export const Custom3DSceneSchema = z.object({
  layout: DioramaLayoutSchema,
  surfaceFinish: StudioSurfaceFinishSchema,
  backdropStyle: StudioBackdropStyleSchema,
  accentHex: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .nullable()
    .optional(),
  secondaryHex: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .nullable()
    .optional(),
  propGroupTag: z.string().max(32).nullable().optional(),
  parts: z.array(Custom3DPartSchema).min(2).max(4),
});

export type Custom3DSceneSpec = z.infer<typeof Custom3DSceneSchema>;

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

export const StoryShotModeSchema = z.enum([
  "full_world_action",
  "pov_hands_closeup",
  "over_shoulder_counter",
  "xray_mechanism_cutaway",
  "overhead_map_sweep",
  "climax_reveal_push",
]);

export type StoryShotMode = z.infer<typeof StoryShotModeSchema>;

export const ActorPoseSchema = z.enum([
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

export type ActorPose = z.infer<typeof ActorPoseSchema>;

export const CounterpartyRoleSchema = z.enum([
  "none",
  "clerk",
  "banker",
  "executive",
  "doctor",
  "official",
  "friend",
]);

export type CounterpartyRole = z.infer<typeof CounterpartyRoleSchema>;

export const PovActionKindSchema = z.enum([
  "none",
  "insert_card",
  "write_ledger",
  "count_cash",
  "circle_calendar",
  "hold_invoice",
  "tap_phone",
]);

export type PovActionKind = z.infer<typeof PovActionKindSchema>;

export const WorldPopupToneSchema = z.enum([
  "neutral",
  "cash",
  "alert",
  "info",
]);

export type WorldPopupTone = z.infer<typeof WorldPopupToneSchema>;

export const WorldPopupKindSchema = z.enum([
  "pill",
  "check",
  "cross",
  "arrow_up",
  "arrow_down",
]);

export type WorldPopupKind = z.infer<typeof WorldPopupKindSchema>;

export const WorldPopupSchema = z.object({
  text: z
    .string()
    .max(18)
    .refine((s) => !/[\u2013\u2014]/.test(s), "No em/en-dashes in world popup text"),
  subtext: z
    .string()
    .max(24)
    .refine((s) => !/[\u2013\u2014]/.test(s), "No em/en-dashes in world popup subtext")
    .nullable()
    .optional(),
  tone: WorldPopupToneSchema.nullable().optional(),
  kind: WorldPopupKindSchema.nullable().optional(),
});

export type WorldPopupSpec = z.infer<typeof WorldPopupSchema>;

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
  custom3dScene: Custom3DSceneSchema.nullable().optional(),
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
  storyShotMode: StoryShotModeSchema.nullable().optional(),
  actorPose: ActorPoseSchema.nullable().optional(),
  counterpartyRole: CounterpartyRoleSchema.nullable().optional(),
  povAction: PovActionKindSchema.nullable().optional(),
  worldPopups: z.array(WorldPopupSchema).max(3).nullable().optional(),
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
