import { z } from "zod";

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
  sfx: z.enum(["whoosh", "pop", "tick", "stamp", "cash", "hook_hit", "riser_snap"]),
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
  seriesBadge: z.string(),
  musicFile: z.string(),
  scenes: z.array(RenderedSceneSchema).min(1),
});

export type ShortProps = z.infer<typeof ShortPropsSchema>;
