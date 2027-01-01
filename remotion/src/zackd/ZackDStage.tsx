import React, { useLayoutEffect, useMemo, useRef } from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import * as THREE from "three";
import {
  createClayCharacter,
  type ClayCharacterHandle,
  type ClayCharacterMood,
} from "./clayCharacter";
import { createEnvironment, type EnvironmentRig } from "./environments";
import { createMacroRig, type MacroRigHandle } from "./macroRigs";
import {
  clamp,
  createStudioContext,
  easeIO,
  easeOut,
  lerp,
  sstep,
  type StudioContext,
} from "./studioCore";
import {
  resolveSceneStagePlan,
  resolveTransitionKind,
  resolveZackDDirective,
  TRANSITION_CYCLE,
  type CameraFraming,
  type CutawayStyle,
  type EnvironmentId,
  type SceneStageSlot,
  type ShotBeat,
  type ShotType,
  type TransitionKind,
  type VisualRigId,
  type ZackDCaptionWord,
  type ZackDStageProps,
} from "./types";
import type { MacroRigUpdateState } from "./macroRigs";

interface StudioRigCache {
  studio: StudioContext;
  readonly clay: ClayCharacterHandle | null;
  getClay: () => ClayCharacterHandle;
  environments: Map<EnvironmentId, EnvironmentRig>;
  getEnvironment: (id: EnvironmentId) => EnvironmentRig;
  rigs: Map<VisualRigId, MacroRigHandle>;
  getRig: (id: VisualRigId) => MacroRigHandle;
  lastRigSlotKeys: Map<VisualRigId, string>;
}

function getCaptionMouthOpen(
  captions: readonly ZackDCaptionWord[],
  timeMs: number,
  timeSec: number
): number {
  if (!captions.length) {
    return 0;
  }
  const active = captions.some(
    (w) => timeMs >= w.startMs - 20 && timeMs <= w.endMs + 40
  );
  if (!active) {
    return 0;
  }
  return 0.35 + 0.65 * Math.abs(Math.sin(timeSec * 15.5));
}

function findActiveSlot(
  plan: readonly SceneStageSlot[],
  frame: number
): { slot: SceneStageSlot; localFrame: number; localProgress: number } {
  const clampedFrame = Math.max(0, frame);
  for (let i = 0; i < plan.length; i++) {
    const slot = plan[i];
    if (clampedFrame >= slot.startFrame && clampedFrame < slot.endFrame) {
      const localFrame = clampedFrame - slot.startFrame;
      return {
        slot,
        localFrame,
        localProgress: clamp(localFrame / Math.max(1, slot.durationInFrames - 1)),
      };
    }
  }
  const last = plan[plan.length - 1];
  const localFrame = Math.max(0, clampedFrame - last.startFrame);
  return {
    slot: last,
    localFrame,
    localProgress: clamp(localFrame / Math.max(1, last.durationInFrames - 1)),
  };
}

const OUTGOING_TRANSITION_FRAMES = 8;
const INCOMING_TRANSITION_FRAMES = 10;
const SHOT_BEAT_BLEND_FRAMES = 10;

const VALID_TRANSITION_SET: ReadonlySet<TransitionKind> = new Set([
  ...TRANSITION_CYCLE,
  "hard_match",
]);

function normalizeTransitionKind(
  kind: TransitionKind | undefined,
  sceneIndex: number
): TransitionKind {
  if (kind && VALID_TRANSITION_SET.has(kind)) {
    return kind;
  }
  return resolveTransitionKind(sceneIndex);
}

function easeInExpo(k: number): number {
  const c = clamp(k);
  return c <= 0 ? 0 : Math.pow(2, 10 * (c - 1));
}

function easeOutQuart(k: number): number {
  const c = clamp(k);
  return 1 - Math.pow(1 - c, 4);
}

function buildRigSlotKey(slot: SceneStageSlot, accentColor: string): string {
  const itemsKey = (slot.propItems ?? [])
    .slice(0, 4)
    .map((it) => `${it.label}=${it.value}:${it.highlight ? 1 : 0}`)
    .join(";");
  const sceneSpec = slot.custom3dScene;
  const dioramaKey = sceneSpec
    ? [
        sceneSpec.layout,
        sceneSpec.surfaceFinish,
        sceneSpec.backdropStyle,
        sceneSpec.accentHex ?? "",
        sceneSpec.secondaryHex ?? "",
        sceneSpec.parts
          .slice(0, 4)
          .map(
            (p) =>
              `${p.part}:${p.role ?? ""}:${p.finish ?? ""}:${p.motion ?? ""}:${p.label ?? ""}=${p.value ?? ""}@${p.fillRatio ?? ""}`
          )
          .join(","),
      ].join("~")
    : "";
  return [
    slot.sceneIndex,
    slot.rig,
    slot.propTitle ?? "",
    slot.propMetric ?? "",
    slot.propSublabel ?? "",
    slot.propVariant ?? "",
    slot.lightingMood,
    slot.cameraFraming,
    slot.cutawayStyle,
    slot.calloutMetric ?? "",
    accentColor,
    itemsKey,
    dioramaKey,
  ].join("|");
}

interface ActiveShotBeatInfo {
  readonly index: number;
  readonly shotType: ShotType;
  readonly cutawayStyle: CutawayStyle;
  readonly subProgress: number;
  readonly prevShotType: ShotType | null;
  readonly blendK: number;
}

function findActiveShotBeat(
  shotBeats: readonly ShotBeat[],
  localProgress: number,
  localFrame: number,
  durationInFrames: number,
  fallbackCutaway: CutawayStyle
): ActiveShotBeatInfo {
  if (!shotBeats.length) {
    return {
      index: 0,
      shotType: "establishing_wide",
      cutawayStyle: fallbackCutaway,
      subProgress: localProgress,
      prevShotType: null,
      blendK: 1,
    };
  }
  const frameSpan = Math.max(1, durationInFrames - 1);
  for (let i = 0; i < shotBeats.length; i++) {
    const b = shotBeats[i];
    if (localProgress >= b.startRatio && (localProgress < b.endRatio || i === shotBeats.length - 1)) {
      const span = Math.max(0.01, b.endRatio - b.startRatio);
      const beatStartFrame = b.startRatio * frameSpan;
      const framesIntoBeat = localFrame - beatStartFrame;
      const isBlending = i > 0 && framesIntoBeat < SHOT_BEAT_BLEND_FRAMES;
      return {
        index: i,
        shotType: b.shotType,
        cutawayStyle: b.cutawayStyle ?? fallbackCutaway,
        subProgress: clamp((localProgress - b.startRatio) / span),
        prevShotType: isBlending ? shotBeats[i - 1].shotType : null,
        blendK: isBlending ? sstep(0, SHOT_BEAT_BLEND_FRAMES, framesIntoBeat) : 1,
      };
    }
  }
  const last = shotBeats[shotBeats.length - 1];
  return {
    index: shotBeats.length - 1,
    shotType: last.shotType,
    cutawayStyle: last.cutawayStyle ?? fallbackCutaway,
    subProgress: 1,
    prevShotType: null,
    blendK: 1,
  };
}

interface RigPortraitFit {
  readonly baseDist: number;
  readonly targetYOffset: number;
  readonly targetX: number;
  readonly baseFov: number;
}

interface CameraPose {
  dist: number;
  az: number;
  el: number;
  fov: number;
  roll: number;
  targetX: number;
  targetY: number;
  targetZ: number;
}

function computeWrapperTransform(
  kind: TransitionKind,
  k: number,
  phase: "outgoing" | "incoming"
): string | undefined {
  if (k <= 0.002) {
    return undefined;
  }
  const isOut = phase === "outgoing";
  // Ramp scale quickly to >= 1.07 bleed so whip/boom slides never expose black edges
  const bleedScale = 1 + 0.07 * Math.min(1, k * 6);
  switch (kind) {
    case "hard_match":
      return `scale(${(1 + 0.025 * k).toFixed(4)})`;
    case "whip_left": {
      const tx = (isOut ? -30 : 30) * k;
      const sc = Math.max(bleedScale, 1.07 + 0.03 * k);
      return `translate3d(${tx.toFixed(2)}px, 0px, 0px) scale(${sc.toFixed(4)})`;
    }
    case "whip_right": {
      const tx = (isOut ? 30 : -30) * k;
      const sc = Math.max(bleedScale, 1.07 + 0.03 * k);
      return `translate3d(${tx.toFixed(2)}px, 0px, 0px) scale(${sc.toFixed(4)})`;
    }
    case "crane_tilt": {
      const ty = (isOut ? 26 : -26) * k;
      const sc = Math.max(bleedScale, 1.07 + 0.025 * k);
      return `translate3d(0px, ${ty.toFixed(2)}px, 0px) scale(${sc.toFixed(4)})`;
    }
    case "dolly_through": {
      const sc = Math.max(bleedScale, 1.07 + (isOut ? 0.06 : 0.04) * k);
      return `translate3d(0px, 0px, 0px) scale(${sc.toFixed(4)})`;
    }
    case "iris_reveal": {
      const sc = Math.max(bleedScale, 1.07 + 0.03 * k);
      return `translate3d(0px, 0px, 0px) scale(${sc.toFixed(4)})`;
    }
    case "light_leak_warm": {
      const tx = (isOut ? -16 : 16) * k;
      const ty = (isOut ? -10 : 10) * k;
      const sc = Math.max(bleedScale, 1.07 + 0.02 * k);
      return `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0px) scale(${sc.toFixed(4)})`;
    }
  }
}

function computeCameraPose(
  slot: SceneStageSlot,
  fit: RigPortraitFit,
  heroHeight: number,
  isPortrait: boolean,
  showClay: boolean,
  shotType: ShotType,
  subProgress: number,
  fullK: number,
  time: number
): CameraPose {
  const ek = easeIO(subProgress);
  const framing: CameraFraming = slot.cameraFraming;
  const sideSign = slot.angleVariant % 2 === 0 ? -1 : 1;
  const isDiorama = slot.rig === "custom_diorama";

  let dist = fit.baseDist;
  let az = 0.28;
  let el = 0.24;
  let fov = fit.baseFov;
  let roll = 0;
  let targetX = fit.targetX;
  let targetY = isPortrait ? heroHeight + fit.targetYOffset : heroHeight * 0.96;
  let targetZ = 0;

  if (showClay) {
    // Sculpted human behind counter (x=-0.56, z=-0.92) paired with foreground-right hero rig (x=+0.42, z=+0.28)
    // Shift targetX slightly positive so BOTH fit inside asymmetric Shorts safe band X: 64..912 with open desk air between them
    targetX = slot.beat === "aftermath" ? 0.16 : 0.12;
    targetY = isPortrait ? (slot.beat === "aftermath" ? 0.24 : 0.28) : 0.42;
    targetZ = -0.22;
    fov = 35;
    if (framing === "over_shoulder") {
      az = lerp(-0.28, -0.14, ek);
      el = lerp(0.16, 0.14, ek);
      dist = lerp(5.75, 5.45, ek);
      targetX = 0.08;
      targetZ = -0.24;
      roll = 0.008;
    } else if (framing === "macro_tight") {
      az = lerp(0.2, 0.08, ek);
      el = lerp(0.15, 0.13, ek);
      dist = lerp(5.55, 5.28, ek);
      fov = 34;
      roll = -0.004;
    } else if (framing === "low_hero") {
      az = lerp(-0.18, -0.06, ek);
      el = lerp(0.08, 0.11, ek);
      dist = lerp(5.72, 5.42, ek);
      roll = -0.008;
    } else if (framing === "top_cutaway") {
      az = lerp(0.22, -0.06, ek);
      el = lerp(0.26, 0.32, ek);
      dist = lerp(5.85, 5.55, ek);
      roll = 0.006;
    } else if (framing === "side_profile") {
      az = lerp(0.46 * sideSign, 0.28 * sideSign, ek);
      el = lerp(0.14, 0.16, ek);
      dist = lerp(5.88, 5.55, ek);
      roll = -0.008 * sideSign;
    } else if (framing === "aftermath_pullback" || slot.beat === "aftermath") {
      az = lerp(0.1, -0.02, ek);
      el = lerp(0.13, 0.16, ek);
      dist = lerp(5.85, 6.18, ek);
      fov = lerp(34.5, 35.5, ek);
      targetX = 0.18;
      roll = 0.005;
    } else {
      az = lerp(0.18, 0.08, fullK);
      el = lerp(0.15, 0.14, fullK);
      dist = lerp(5.78, 5.45, fullK);
      roll = 0.006;
    }
    return { dist, az, el, fov, roll, targetX, targetY, targetZ };
  }

  // Modulate all 7 CameraFraming presets cleanly over RIG_PORTRAIT_FITS
  switch (framing) {
    case "establishing_wide":
      az = lerp(0.38, 0.2, ek) + Math.sin(time * 0.55) * 0.012;
      el = lerp(0.24, 0.21, ek);
      dist = fit.baseDist * lerp(1.1, 1.0, ek);
      fov = fit.baseFov + 1;
      targetY = heroHeight + fit.targetYOffset - 0.02;
      roll = 0.008;
      break;
    case "macro_tight":
      az = lerp(0.28, 0.1, ek);
      el = lerp(0.22, 0.18, ek);
      dist = fit.baseDist * (isDiorama ? lerp(1.0, 0.94, ek) : lerp(0.96, 0.89, ek));
      fov = fit.baseFov - (isDiorama ? 0.6 : 1.2);
      targetY = heroHeight + fit.targetYOffset * (isDiorama ? 1.0 : 0.72);
      roll = -0.006;
      break;
    case "low_hero":
      az = lerp(-0.32 * sideSign, -0.14 * sideSign, ek);
      el = lerp(0.08, 0.12, ek);
      dist = fit.baseDist * lerp(1.04, 0.96, ek);
      fov = fit.baseFov + 1.2;
      targetY = heroHeight + fit.targetYOffset - 0.04;
      roll = -0.01 * sideSign;
      break;
    case "top_cutaway":
      az = lerp(0.24, -0.22, ek);
      el = lerp(0.46, 0.52, ek);
      dist = fit.baseDist * lerp(1.06, 0.98, ek);
      fov = fit.baseFov;
      targetY = heroHeight + fit.targetYOffset * (isDiorama ? 1.0 : 0.85);
      roll = 0.006;
      break;
    case "over_shoulder":
      az = lerp(-0.54, -0.32, ek);
      el = lerp(0.2, 0.16, ek);
      dist = fit.baseDist * lerp(1.06, 0.96, ek);
      fov = fit.baseFov + 0.5;
      targetX = fit.targetX - 0.06;
      targetY = heroHeight + fit.targetYOffset - 0.02;
      roll = 0.008;
      break;
    case "side_profile":
      az = lerp(0.84 * sideSign, 0.58 * sideSign, ek);
      el = lerp(0.18, 0.22, ek);
      dist = fit.baseDist * lerp(1.08, 0.98, ek);
      fov = fit.baseFov;
      targetY = heroHeight + fit.targetYOffset * (isDiorama ? 1.0 : 0.9);
      roll = -0.008 * sideSign;
      break;
    case "aftermath_pullback":
      az = lerp(0.18, -0.08, ek);
      el = lerp(0.14, 0.2, ek);
      dist = fit.baseDist * lerp(0.98, 1.14, ek);
      fov = fit.baseFov + lerp(-0.8, 1.4, ek);
      targetY = heroHeight + fit.targetYOffset - 0.03;
      roll = 0.006;
      break;
  }

  // Subtle shot-beat micro-choreography within each scene (bounded for safe HUD/caption margins)
  if (shotType === "hand_macro" || shotType === "mechanism_cu") {
    dist *= 0.96;
    el = clamp(el - 0.02, 0.07, 0.55);
    fov -= 0.4;
  } else if (shotType === "cutaway_orbit") {
    az += lerp(0.08, -0.1, ek);
    el = clamp(el + 0.03, 0.07, 0.56);
  } else if (shotType === "scale_drop_cu") {
    az += sideSign * 0.06;
    dist *= 1.02;
  } else if (shotType === "aftermath_pullback" && framing !== "aftermath_pullback") {
    dist *= lerp(1.0, 1.08, ek);
  }

  // Clamp framing bounds so hero strictly stays within Y: 530..1280 and X: 64..912
  dist = clamp(dist, fit.baseDist * 0.86, fit.baseDist * 1.2);
  el = clamp(el, 0.07, 0.56);
  fov = clamp(fov, 29, 40);

  return { dist, az, el, fov, roll, targetX, targetY, targetZ };
}

function blendCameraPoses(a: CameraPose, b: CameraPose, k: number): CameraPose {
  return {
    dist: lerp(a.dist, b.dist, k),
    az: lerp(a.az, b.az, k),
    el: lerp(a.el, b.el, k),
    fov: lerp(a.fov, b.fov, k),
    roll: lerp(a.roll, b.roll, k),
    targetX: lerp(a.targetX, b.targetX, k),
    targetY: lerp(a.targetY, b.targetY, k),
    targetZ: lerp(a.targetZ, b.targetZ, k),
  };
}

function applyTransitionMotion(
  pose: CameraPose,
  kind: TransitionKind,
  k: number,
  phase: "outgoing" | "incoming"
): void {
  if (k <= 0) {
    return;
  }
  const isOut = phase === "outgoing";
  switch (kind) {
    case "hard_match":
      pose.dist *= isOut ? 1 - 0.02 * k : 1 + 0.02 * k;
      break;
    case "whip_left":
      pose.az += isOut ? k * 0.62 : -k * 0.56;
      pose.roll += isOut ? k * 0.045 : -k * 0.042;
      pose.dist *= isOut ? 1 - 0.04 * k : 1 + 0.04 * k;
      break;
    case "whip_right":
      pose.az += isOut ? -k * 0.62 : k * 0.56;
      pose.roll += isOut ? -k * 0.045 : k * 0.042;
      pose.dist *= isOut ? 1 - 0.04 * k : 1 + 0.04 * k;
      break;
    case "dolly_through":
      pose.dist *= isOut ? 1 - 0.34 * k : 1 + 0.24 * k;
      pose.fov += isOut ? -4.5 * k : 4 * k;
      break;
    case "crane_tilt":
      pose.el += isOut ? k * 0.22 : -k * 0.16;
      pose.targetY += isOut ? k * 0.28 : -k * 0.22;
      pose.roll += isOut ? k * 0.012 : -k * 0.01;
      break;
    case "iris_reveal":
      pose.dist *= isOut ? 1 - 0.16 * k : 1 + 0.16 * k;
      pose.fov += isOut ? -3 * k : 3 * k;
      pose.el += isOut ? -0.02 * k : 0.02 * k;
      break;
    case "light_leak_warm":
      pose.az += isOut ? k * 0.24 : -k * 0.2;
      pose.dist *= isOut ? 1 - 0.1 * k : 1 + 0.08 * k;
      pose.roll += isOut ? k * 0.016 : -k * 0.014;
      pose.fov += isOut ? -1.8 * k : 1.8 * k;
      break;
  }
}

// Portrait 9:16 framing keeping ENTIRE hero inside Y: 530..1280 and X: 64..912
// Lower targetY shifts the rendered hero UP above the #FFE14D caption strip (Y >= 1350)
const RIG_PORTRAIT_FITS: Record<VisualRigId, RigPortraitFit> = {
  card_terminal: { baseDist: 4.55, targetYOffset: -0.14, targetX: 0.04, baseFov: 33 },
  receipt_printer: { baseDist: 4.95, targetYOffset: -0.06, targetX: 0.05, baseFov: 34 },
  shrink_package: { baseDist: 4.85, targetYOffset: -0.1, targetX: 0.08, baseFov: 34 },
  subscription_vault: { baseDist: 5.75, targetYOffset: -0.06, targetX: -0.14, baseFov: 34 },
  money_flow_scale: { baseDist: 5.18, targetYOffset: -0.02, targetX: 0.05, baseFov: 34 },
  ai_chip_server: { baseDist: 6.55, targetYOffset: -0.06, targetX: 0.14, baseFov: 34 },
  stock_ticker_tower: { baseDist: 5.35, targetYOffset: -0.06, targetX: 0.04, baseFov: 34 },
  airline_cabin_seat: { baseDist: 5.45, targetYOffset: -0.05, targetX: 0.04, baseFov: 34 },
  medical_billing_desk: { baseDist: 5.2, targetYOffset: -0.08, targetX: 0.04, baseFov: 34 },
  drive_thru_kiosk: { baseDist: 5.35, targetYOffset: -0.06, targetX: 0.04, baseFov: 34 },
  shipping_container: { baseDist: 5.65, targetYOffset: -0.08, targetX: 0.06, baseFov: 34 },
  filing_ledger_press: { baseDist: 5.25, targetYOffset: -0.07, targetX: 0.04, baseFov: 34 },
  tax_match_vault: { baseDist: 5.35, targetYOffset: -0.07, targetX: 0.04, baseFov: 34 },
  housing_deed_model: { baseDist: 5.4, targetYOffset: -0.07, targetX: 0.04, baseFov: 34 },
  utility_grid_meter: { baseDist: 5.25, targetYOffset: -0.06, targetX: 0.04, baseFov: 34 },
  vehicle_dealer_lift: { baseDist: 5.45, targetYOffset: -0.08, targetX: 0.05, baseFov: 34 },
  custom_diorama: { baseDist: 6.3, targetYOffset: -0.68, targetX: 0.04, baseFov: 34 },
};

export const ZackDStage: React.FC<ZackDStageProps> = (props) => {
  const contextFrame = useCurrentFrame();
  const videoConfig = useVideoConfig();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cacheRef = useRef<StudioRigCache | null>(null);

  const currentFrame = props.frame ?? contextFrame;
  const effectiveFps = props.fps ?? videoConfig.fps ?? 30;
  const width = Math.max(1, Math.round(props.width));
  const height = Math.max(1, Math.round(props.height));

  const directive = useMemo(
    () =>
      resolveZackDDirective({
        runId: props.runId,
        title: props.title,
        slug: props.slug,
        subNiche: props.subNiche,
        accentColor: props.accentColor,
        visualMode: props.visualMode,
        visualRig: props.visualRig,
        environmentId: props.environmentId,
        cutawayStyle: props.cutawayStyle,
        lightingMood: props.lightingMood,
        characterOutfitHex: props.characterOutfitHex,
        xrayFocus: props.xrayFocus,
        seed: props.seed,
        scenes: props.scenes,
      }),
    [
      props.runId,
      props.title,
      props.slug,
      props.subNiche,
      props.accentColor,
      props.visualMode,
      props.visualRig,
      props.environmentId,
      props.cutawayStyle,
      props.lightingMood,
      props.characterOutfitHex,
      props.xrayFocus,
      props.seed,
      props.scenes,
    ]
  );

  const plan = useMemo(
    () => resolveSceneStagePlan(props.scenes ?? [], directive),
    [props.scenes, directive]
  );

  // Pure transition wrapper motion synced to 3D camera curve (bleed scale >= 1.07 prevents black border gaps)
  const wrapperTransform = useMemo(() => {
    const { slot, localFrame } = findActiveSlot(plan, currentFrame);
    const sceneIdx = slot.sceneIndex;
    const outStart = Math.max(0, slot.durationInFrames - OUTGOING_TRANSITION_FRAMES);
    const outK =
      sceneIdx < plan.length - 1 && localFrame >= outStart
        ? easeInExpo(clamp((localFrame - outStart) / OUTGOING_TRANSITION_FRAMES))
        : 0;
    const inK =
      sceneIdx > 0 && localFrame < INCOMING_TRANSITION_FRAMES
        ? 1 - easeOutQuart(clamp(localFrame / INCOMING_TRANSITION_FRAMES))
        : 0;
    if (outK > 0 && outK >= inK) {
      const nextSlot = plan[sceneIdx + 1];
      return computeWrapperTransform(
        normalizeTransitionKind(nextSlot?.transitionIn, sceneIdx + 1),
        outK,
        "outgoing"
      );
    }
    if (inK > 0) {
      return computeWrapperTransform(
        normalizeTransitionKind(slot.transitionIn, sceneIdx),
        inK,
        "incoming"
      );
    }
    return undefined;
  }, [plan, currentFrame]);

  // Initialize Three.js WebGL context ONCE per mount; lazily build environments, rigs & clay on demand
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    let studio: StudioContext;
    try {
      studio = createStudioContext(canvas, width, height, directive.seed);
    } catch {
      return;
    }

    // Hide bare cyclorama fallback floor when grounded environments are active
    studio.tabletop.visible = false;

    const environments = new Map<EnvironmentId, EnvironmentRig>();
    const getEnvironment = (id: EnvironmentId): EnvironmentRig => {
      const existing = environments.get(id);
      if (existing) {
        return existing;
      }
      const created = createEnvironment(id, directive.seed + 700);
      created.setVisible(false);
      studio.scene.add(created.group);
      environments.set(id, created);
      return created;
    };

    let clay: ClayCharacterHandle | null = null;
    const getClay = (): ClayCharacterHandle => {
      if (clay) {
        return clay;
      }
      const created = createClayCharacter(directive.seed + 404);
      created.root.visible = false;
      studio.scene.add(created.root);
      clay = created;
      return created;
    };

    const rigs = new Map<VisualRigId, MacroRigHandle>();
    const getRig = (id: VisualRigId): MacroRigHandle => {
      const existing = rigs.get(id);
      if (existing) {
        return existing;
      }
      const created = createMacroRig(id, directive.seed + 101);
      created.root.visible = false;
      studio.scene.add(created.root);
      rigs.set(id, created);
      return created;
    };

    // Pre-warm primary hero rig and initial environment only so Frame 0 renders synchronously
    getRig(directive.rig);
    const initEnv = getEnvironment(directive.environmentId);
    initEnv.setVisible(true);
    studio.setEnvironment(directive.environmentId, directive.lightingMood);

    const lastRigSlotKeys = new Map<VisualRigId, string>();

    cacheRef.current = {
      studio,
      get clay() {
        return clay;
      },
      getClay,
      environments,
      getEnvironment,
      rigs,
      getRig,
      lastRigSlotKeys,
    };

    return () => {
      cacheRef.current = null;
      studio.dispose();
    };
    // Mount once per seed; size updates handled cleanly below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [directive.seed]);

  // Synchronous per-frame scene, environment, cutaway & multi-beat camera update
  useLayoutEffect(() => {
    const cache = cacheRef.current;
    if (!cache) {
      return;
    }
    const {
      studio,
      clay: loadedClay,
      getClay,
      environments,
      getEnvironment,
      rigs,
      getRig,
      lastRigSlotKeys,
    } = cache;
    studio.resize(width, height);

    const { slot, localFrame, localProgress } = findActiveSlot(plan, currentFrame);
    const time = currentFrame / Math.max(1, effectiveFps);
    const isPortrait = height >= width;
    const activeRig = getRig(slot.rig);
    const activeShot = findActiveShotBeat(
      slot.shotBeats,
      localProgress,
      localFrame,
      slot.durationInFrames,
      slot.cutawayStyle
    );

    // Switch grounded environment set lazily + matching lightingMood preset (zero per-frame re-creation)
    const activeEnv = getEnvironment(slot.environmentId);
    if (
      studio.getEnvironmentId() !== slot.environmentId ||
      studio.getLightingMood() !== slot.lightingMood
    ) {
      studio.setEnvironment(slot.environmentId, slot.lightingMood);
    }
    for (const [envId, env] of environments) {
      env.setVisible(envId === slot.environmentId);
    }
    activeEnv.update(time, slot.beat);

    // Keep the closer hero rig visible on EVERY beat (paired foreground-right with clay when showCharacter=true)
    for (const [id, handle] of rigs) {
      handle.root.visible = id === slot.rig;
    }

    // Determine cutaway / reveal intensity strictly from beat
    let xray = 0;
    let payoff = 0;
    if (slot.beat === "establishing") {
      xray = activeShot.shotType === "hand_macro" ? sstep(0.55, 1.0, activeShot.subProgress) * 0.14 : 0;
      payoff = activeShot.shotType === "hand_macro" ? 0.16 : 0;
    } else if (slot.beat === "xray") {
      // Smooth surgical cutaway opening across first 12 frames (~0.4s @ 30fps)
      xray = sstep(0, 12, localFrame);
      payoff = sstep(0.28, 0.54, localProgress);
    } else if (slot.beat === "result") {
      const openCutaway =
        slot.sceneType === "receipt_breakdown" ||
        slot.sceneType === "dollar_split" ||
        slot.sceneType === "flow_diagram" ||
        slot.sceneType === "comparison_table" ||
        slot.sceneType === "bar_chart" ||
        slot.sceneType === "dot_grid";
      xray = openCutaway ? 0.92 : 0.3 + 0.65 * sstep(0.06, 0.34, localProgress);
      payoff = 0.55 + 0.45 * easeOut(clamp(localProgress * 1.3));
    } else {
      // Grounded closer showcasing a topic-unique hero rig (alongside clay character if enabled)
      xray = 0;
      payoff = 0.35;
    }

    // True human-to-prop scale standing cleanly BEHIND counter rear edge (z = -0.58)
    // clayCharacter: feet=0, waist=0.88, crown=1.715 -> root at y=-0.84 clears slab cleanly
    const showClay = slot.showCharacter;
    const activeClay = showClay ? getClay() : loadedClay;
    if (activeClay) {
      activeClay.root.visible = showClay;
    }

    if (showClay && activeClay) {
      const isDiorama = activeRig.id === "custom_diorama";
      if (slot.beat === "aftermath") {
        activeClay.root.position.set(-0.56, -0.84, -0.92);
        activeClay.root.rotation.set(0, 0.28, 0);
        activeClay.root.scale.setScalar(0.9);
        activeRig.root.position.set(isDiorama ? 0.44 : 0.42, 0, isDiorama ? 0.26 : 0.28);
        activeRig.root.rotation.set(0, -0.2, 0);
        activeRig.root.scale.setScalar(isDiorama ? 0.72 : 0.76);
      } else if (slot.cameraFraming === "over_shoulder") {
        activeClay.root.position.set(-0.58, -0.84, -0.94);
        activeClay.root.rotation.set(0, 0.36, 0);
        activeClay.root.scale.setScalar(0.9);
        activeRig.root.position.set(isDiorama ? 0.44 : 0.42, 0, isDiorama ? 0.26 : 0.28);
        activeRig.root.rotation.set(0, -0.22, 0);
        activeRig.root.scale.setScalar(isDiorama ? 0.72 : 0.78);
      } else {
        activeClay.root.position.set(-0.56, -0.84, -0.92);
        activeClay.root.rotation.set(0, 0.28, 0);
        activeClay.root.scale.setScalar(0.9);
        activeRig.root.position.set(isDiorama ? 0.44 : 0.42, 0, isDiorama ? 0.26 : 0.28);
        activeRig.root.rotation.set(0, -0.2, 0);
        activeRig.root.scale.setScalar(isDiorama ? 0.72 : 0.78);
      }
    } else {
      activeRig.root.position.set(0, 0, 0);
      activeRig.root.rotation.set(0, 0, 0);
      activeRig.root.scale.setScalar(1.0);
    }

    // Multi-beat 1.5-2.5s camera choreography with 10-frame sstep blend across internal shot cuts
    const fit = RIG_PORTRAIT_FITS[slot.rig];
    const lookTarget = new THREE.Vector3();
    const fullK = easeIO(localProgress);

    const currPose = computeCameraPose(
      slot,
      fit,
      activeRig.heroHeight,
      isPortrait,
      showClay,
      activeShot.shotType,
      activeShot.subProgress,
      fullK,
      time
    );
    const pose =
      activeShot.prevShotType !== null && activeShot.blendK < 1
        ? blendCameraPoses(
            computeCameraPose(
              slot,
              fit,
              activeRig.heroHeight,
              isPortrait,
              showClay,
              activeShot.prevShotType,
              1,
              fullK,
              time
            ),
            currPose,
            activeShot.blendK
          )
        : currPose;

    // Asymmetric 3D transition curves: 8f ease-in-expo exit -> 10f ease-out-quart settle
    const sceneIdx = slot.sceneIndex;
    const outStart = Math.max(0, slot.durationInFrames - OUTGOING_TRANSITION_FRAMES);
    const outK =
      sceneIdx < plan.length - 1 && localFrame >= outStart
        ? easeInExpo(clamp((localFrame - outStart) / OUTGOING_TRANSITION_FRAMES))
        : 0;
    const inK =
      sceneIdx > 0 && localFrame < INCOMING_TRANSITION_FRAMES
        ? 1 - easeOutQuart(clamp(localFrame / INCOMING_TRANSITION_FRAMES))
        : 0;

    if (outK > 0) {
      const nextSlot = plan[sceneIdx + 1];
      applyTransitionMotion(
        pose,
        normalizeTransitionKind(nextSlot?.transitionIn, sceneIdx + 1),
        outK,
        "outgoing"
      );
    }
    if (inK > 0) {
      applyTransitionMotion(
        pose,
        normalizeTransitionKind(slot.transitionIn, sceneIdx),
        inK,
        "incoming"
      );
    }

    // Gently breathe lighting exposure and rim kicker across peak transition frames (1 WebGL context, zero extra cost)
    const peakTransitionK = Math.max(outK, inK);
    studio.setTransitionBoost(peakTransitionK * 0.18, peakTransitionK * 0.55);

    let { dist, el, fov, targetY } = pose;
    const { az, roll, targetX, targetZ } = pose;

    // Lower portrait camera target slightly so foreground bases (z > 0) stay strictly above captions (Y >= 1350)
    // and full hero fills Y: 530..1280 cleanly below American Markup HUD cards (Y <= 495)
    if (isPortrait) {
      targetY -= 0.06;
    } else {
      dist *= 0.82;
    }

    dist = Math.max(1.8, dist);
    el = clamp(el, 0.04, 0.62);
    fov = clamp(fov, 26, 46);

    studio.camera.fov = fov;
    studio.camera.aspect = width / height;
    studio.camera.position.set(
      targetX + dist * Math.sin(az) * Math.cos(el),
      targetY + dist * Math.sin(el),
      targetZ + dist * Math.cos(az) * Math.cos(el)
    );
    studio.camera.up.set(0, 1, 0);
    lookTarget.set(targetX, targetY, targetZ);
    studio.camera.lookAt(lookTarget);
    studio.camera.rotateZ(roll);
    studio.camera.updateProjectionMatrix();

    // Always update active hero rig (including grounded closer hero rig)
    const rigState: MacroRigUpdateState = {
      time,
      localProgress,
      beat: slot.beat,
      xray,
      payoff,
      accentColor: directive.accentColor,
      calloutMetric: slot.calloutMetric,
      cutawayStyle: activeShot.cutawayStyle,
      shotType: activeShot.shotType,
      cameraQuat: studio.camera.quaternion,
      custom3dScene: slot.custom3dScene,
      propTitle: slot.propTitle,
      propMetric: slot.propMetric,
      propSublabel: slot.propSublabel,
      propVariant: slot.propVariant,
      propItems: slot.propItems,
      lightingMood: slot.lightingMood,
      cameraFraming: slot.cameraFraming,
    };
    const slotKey = buildRigSlotKey(slot, directive.accentColor);
    if (lastRigSlotKeys.get(slot.rig) !== slotKey) {
      activeRig.setProps?.(rigState);
      lastRigSlotKeys.set(slot.rig, slotKey);
    }
    activeRig.update(rigState);

    if (showClay && activeClay) {
      const timeMs = (currentFrame / Math.max(1, effectiveFps)) * 1000;
      const mouthOpen = getCaptionMouthOpen(slot.captions, timeMs, time);
      const mood: ClayCharacterMood = slot.characterMood;
      activeClay.update({
        time,
        beat: slot.beat,
        xray: slot.beat === "aftermath" ? 0.25 : 0,
        mouthOpen,
        payoff,
        cameraQuat: studio.camera.quaternion,
        showWallet: slot.beat === "aftermath" && slot.characterProp === "wallet",
        mood,
        characterProp: slot.characterProp,
        outfitHex: slot.characterOutfitHex,
        propTitle: slot.propTitle,
        propMetric: slot.propMetric,
        propItems: slot.propItems,
      });
    }

    // Subtle restrained practical accent glow near active cutaway interior
    const worldFocus = activeRig.focusAnchor.getWorldPosition(new THREE.Vector3());
    studio.glowLight.position.copy(worldFocus).add(new THREE.Vector3(0, 0.24, 0.32));
    studio.glowLight.intensity = xray > 0.15 ? 0.55 * payoff : 0.2;

    studio.keyLight.target.position.set(targetX, Math.max(0, targetY * 0.4), targetZ);

    studio.renderFrame({
      target: lookTarget,
      frame: currentFrame,
    });
  }, [currentFrame, effectiveFps, plan, directive, width, height]);

  return (
    <AbsoluteFill
      style={{
        width: "100%",
        height: "100%",
        overflow: "hidden",
        backgroundColor: "#0d1320",
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          transformOrigin: "50% 50%",
          transform: wrapperTransform,
          willChange: wrapperTransform ? "transform" : undefined,
        }}
      >
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          style={{
            width: "100%",
            height: "100%",
            display: "block",
          }}
        />
      </div>
      {props.showVignette !== false ? (
        <AbsoluteFill
          style={{
            background:
              "radial-gradient(ellipse at 50% 48%, transparent 58%, rgba(6, 10, 18, 0.38) 100%)",
            pointerEvents: "none",
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};
