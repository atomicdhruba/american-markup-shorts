import { z } from "zod";

export const VisualModeSchema = z.enum(["clay_cartoon", "macro_object"]);

export type VisualMode = z.infer<typeof VisualModeSchema>;

export const VisualRigSchema = z.enum([
  "card_terminal",
  "receipt_printer",
  "shrink_package",
  "ai_chip_server",
  "subscription_vault",
  "money_flow_scale",
]);

export type VisualRig = z.infer<typeof VisualRigSchema>;

export const EnvironmentIdSchema = z.enum([
  "retail_checkout",
  "grocery_aisle",
  "bank_vault_desk",
  "datacenter_aisle",
  "subscription_office",
  "warehouse_scale_bay",
]);

export type EnvironmentId = z.infer<typeof EnvironmentIdSchema>;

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
  xrayFocus: z.string().optional(),
  seriesBadge: z.string(),
  musicFile: z.string(),
  scenes: z.array(RenderedSceneSchema).min(1),
});

export type ShortProps = z.infer<typeof ShortPropsSchema>;
