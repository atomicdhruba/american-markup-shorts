export type VisualMode = "clay_cartoon" | "macro_object";

export type VisualRigId =
  | "card_terminal"
  | "receipt_printer"
  | "shrink_package"
  | "ai_chip_server"
  | "subscription_vault"
  | "money_flow_scale";

export type CameraBeat = "establishing" | "xray" | "result" | "aftermath";

export type EnvironmentId =
  | "retail_checkout"
  | "grocery_aisle"
  | "bank_vault_desk"
  | "datacenter_aisle"
  | "subscription_office"
  | "warehouse_scale_bay";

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
  readonly shotBeats?: readonly ShotBeat[];
  readonly captions?: readonly ZackDCaptionWord[];
  readonly data?: Record<string, unknown>;
}

export interface ZackDDirective {
  readonly mode: VisualMode;
  readonly rig: VisualRigId;
  readonly environmentId: EnvironmentId;
  readonly cutawayStyle: CutawayStyle;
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
]);

const VALID_ENVIRONMENTS: ReadonlySet<string> = new Set<EnvironmentId>([
  "retail_checkout",
  "grocery_aisle",
  "bank_vault_desk",
  "datacenter_aisle",
  "subscription_office",
  "warehouse_scale_bay",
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

const MIDDLE_ROTATION_RIGS: readonly VisualRigId[] = [
  "card_terminal",
  "receipt_printer",
  "money_flow_scale",
  "subscription_vault",
  "shrink_package",
  "ai_chip_server",
];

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
    default:
      return "retail_checkout";
  }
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

  const firstSceneRig = props.scenes?.find((s) => s.visualRig && VALID_RIGS.has(s.visualRig))?.visualRig ?? null;
  const firstSceneMode = props.scenes?.find((s) => s.visualMode && VALID_MODES.has(s.visualMode))?.visualMode ?? null;
  const firstSceneEnv =
    props.scenes?.find((s) => s.environmentId && VALID_ENVIRONMENTS.has(s.environmentId))
      ?.environmentId ?? null;
  const firstSceneCutaway =
    props.scenes?.find((s) => s.cutawayStyle && VALID_CUTAWAYS.has(s.cutawayStyle))
      ?.cutawayStyle ?? null;

  const rig: VisualRigId =
    props.visualRig && VALID_RIGS.has(props.visualRig)
      ? props.visualRig
      : firstSceneRig ?? inferRigFromText(contextText);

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

  const seed =
    typeof props.seed === "number" && Number.isFinite(props.seed) && props.seed !== 0
      ? Math.abs(Math.floor(props.seed))
      : hashSeed(`${props.runId ?? "american-markup"}|${rig}|${mode}|${environmentId}|${props.slug ?? ""}`);

  return {
    mode,
    rig,
    environmentId,
    cutawayStyle,
    xrayFocus: props.xrayFocus?.trim() || "hidden markup mechanism",
    accentColor: props.accentColor?.trim() || "#FFE14D",
    seed,
  };
}

function pickLeastUsedRig(
  preferredRig: VisualRigId,
  rigCounts: Readonly<Record<VisualRigId, number>>,
  prevRig: VisualRigId | null,
  seedOffset: number,
  avoidRig: VisualRigId | null = null
): VisualRigId {
  const prefCount = rigCounts[preferredRig] ?? 0;
  if (preferredRig !== prevRig && prefCount === 0) {
    return preferredRig;
  }

  const total = MIDDLE_ROTATION_RIGS.length;
  const nonPrev: VisualRigId[] = [];
  for (let i = 0; i < total; i++) {
    const cand = MIDDLE_ROTATION_RIGS[(seedOffset + i) % total];
    if (cand !== prevRig) {
      nonPrev.push(cand);
    }
  }
  const minCount = nonPrev.reduce(
    (minVal, r) => Math.min(minVal, rigCounts[r] ?? 0),
    Number.POSITIVE_INFINITY
  );
  const leastUsed = nonPrev.filter((r) => (rigCounts[r] ?? 0) === minCount);

  if (preferredRig !== prevRig && (rigCounts[preferredRig] ?? 0) === minCount && preferredRig !== avoidRig) {
    return preferredRig;
  }
  if (avoidRig) {
    const withoutAvoid = leastUsed.filter((r) => r !== avoidRig);
    if (withoutAvoid.length > 0) {
      return withoutAvoid[0];
    }
  }
  return leastUsed[0] ?? (prevRig === "money_flow_scale" ? "receipt_printer" : "money_flow_scale");
}

function pickMiddleRig(
  scene: ZackDSceneInput,
  heroRig: VisualRigId
): VisualRigId {
  if (scene.visualRig && VALID_RIGS.has(scene.visualRig)) {
    return scene.visualRig;
  }
  switch (scene.scene_type) {
    case "receipt_breakdown":
    case "document_zoom":
      return "receipt_printer";
    case "dollar_split":
    case "comparison_table":
      return "money_flow_scale";
    case "bar_chart":
    case "timeline_stack":
      return "subscription_vault";
    case "dot_grid":
    case "stat_counter":
      return "shrink_package";
    case "flow_diagram":
    case "line_chart":
      return "ai_chip_server";
    default:
      return heroRig;
  }
}

export function resolveSceneStagePlan(
  scenes: readonly ZackDSceneInput[],
  directive: ZackDDirective
): SceneStageSlot[] {
  if (!scenes.length) {
    const secondRig: VisualRigId =
      directive.rig === "receipt_printer" ? "money_flow_scale" : "receipt_printer";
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
        shotBeats: resolveDefaultShotBeats("xray", secondRig, directive.cutawayStyle),
        angleVariant: 1,
        showClayOverlay: directive.mode === "clay_cartoon",
        captions: [],
      },
    ];
  }

  const total = scenes.length;
  const rigCounts: Record<VisualRigId, number> = {
    card_terminal: 0,
    receipt_printer: 0,
    shrink_package: 0,
    ai_chip_server: 0,
    subscription_vault: 0,
    money_flow_scale: 0,
  };
  const baseCutawayIdx = Math.max(0, ALL_CUTAWAY_STYLES.indexOf(directive.cutawayStyle));
  let prevRig: VisualRigId | null = null;
  let firstRig: VisualRigId = directive.rig;

  return scenes.map((scene, idx) => {
    const startFrame = Math.max(0, Math.floor(scene.startFrame));
    const durationInFrames = Math.max(1, Math.floor(scene.durationInFrames));
    const endFrame = startFrame + durationInFrames;
    const beat = resolveCameraBeat(idx, total, scene.scene_type, scene.cameraBeat, scene.sfx);

    const isFinalAftermath = total > 2 && idx === total - 1;
    const hasExplicitRig = Boolean(scene.visualRig && VALID_RIGS.has(scene.visualRig));
    const hasExplicitEnv = Boolean(
      scene.environmentId && VALID_ENVIRONMENTS.has(scene.environmentId)
    );

    const cutawayStyle: CutawayStyle =
      scene.cutawayStyle && VALID_CUTAWAYS.has(scene.cutawayStyle)
        ? scene.cutawayStyle
        : idx >= 6
          ? ALL_CUTAWAY_STYLES[(baseCutawayIdx + (idx - 5)) % ALL_CUTAWAY_STYLES.length]
          : directive.cutawayStyle;

    let mode: VisualMode;
    let rig: VisualRigId;
    let environmentId: EnvironmentId;
    let angleVariant: number;
    let showClayOverlay: boolean;

    if (idx === 0) {
      mode =
        scene.visualMode && VALID_MODES.has(scene.visualMode)
          ? scene.visualMode
          : directive.mode;
      rig = hasExplicitRig ? (scene.visualRig as VisualRigId) : directive.rig;
      environmentId = hasExplicitEnv
        ? (scene.environmentId as EnvironmentId)
        : directive.environmentId;
      angleVariant = 0;
      showClayOverlay = mode === "clay_cartoon";
      firstRig = rig;
    } else if (isFinalAftermath) {
      // Scene N-1 closer: clay_cartoon solo human aftermath with distinct angle framing
      mode = "clay_cartoon";
      const preferredRig = hasExplicitRig
        ? (scene.visualRig as VisualRigId)
        : pickMiddleRig(scene, directive.rig);
      rig = pickLeastUsedRig(preferredRig, rigCounts, prevRig, idx, firstRig);
      environmentId = hasExplicitEnv
        ? (scene.environmentId as EnvironmentId)
        : resolveDefaultEnvironment(rig);
      angleVariant = 3;
      showClayOverlay = true;
    } else {
      // Scenes 1..N-2: strictly unique rigs across all 6 rigs before any rig repeats
      mode =
        scene.visualMode && VALID_MODES.has(scene.visualMode)
          ? scene.visualMode
          : directive.mode;
      const preferredRig = pickMiddleRig(scene, directive.rig);
      rig = pickLeastUsedRig(preferredRig, rigCounts, prevRig, idx);
      environmentId = hasExplicitEnv
        ? (scene.environmentId as EnvironmentId)
        : resolveDefaultEnvironment(rig);
      angleVariant = idx % 3;
      showClayOverlay = mode === "clay_cartoon";
    }

    rigCounts[rig] = (rigCounts[rig] ?? 0) + 1;
    prevRig = rig;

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
      shotBeats,
      angleVariant,
      showClayOverlay,
      calloutMetric: scene.calloutMetric,
      captions: scene.captions ?? [],
      data: scene.data,
    };
  });
}
