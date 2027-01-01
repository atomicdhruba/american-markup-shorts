import React, { useLayoutEffect, useMemo, useRef } from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import * as THREE from "three";
import {
  createClayCharacter,
  type ClayCharacterHandle,
  type ClayCharacterMood,
} from "./clayCharacter";
import { createEnvironment, type EnvironmentRig } from "./environments";
import {
  createInWorldPopupGroup,
  type InWorldPopupHandle,
} from "./inWorldPopups";
import { createMacroRig, type MacroRigHandle } from "./macroRigs";
import { createStoryCast, type StoryCastHandle } from "./storyCast";
import {
  clamp,
  createStudioAtmosphere,
  createStudioContext,
  easeIO,
  easeOut,
  lerp,
  sstep,
  type StudioAtmosphereHandle,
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
  type StoryShotMode,
  type TransitionKind,
  type VisualRigId,
  type ZackDCaptionWord,
  type ZackDStageProps,
} from "./types";
import type { MacroRigUpdateState } from "./macroRigs";

interface StudioRigCache {
  studio: StudioContext;
  atmosphere: StudioAtmosphereHandle;
  readonly clay: ClayCharacterHandle | null;
  getClay: () => ClayCharacterHandle;
  storyCast: StoryCastHandle;
  worldPopups: InWorldPopupHandle;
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
  hasCounterparty: boolean,
  isPovShot: boolean,
  shotType: ShotType,
  subProgress: number,
  fullK: number,
  time: number
): CameraPose {
  const ek = easeIO(subProgress);
  const framing: CameraFraming = slot.cameraFraming;
  const storyMode: StoryShotMode = slot.storyShotMode;
  const sideSign = slot.angleVariant % 2 === 0 ? -1 : 1;
  const isDiorama = slot.rig === "custom_diorama";

  // Subtle explicit cameraFraming offsets honored cleanly atop storyShotMode choreography
  let azOffset = 0;
  let elOffset = 0;
  let distScale = 1;
  if (framing === "low_hero") {
    elOffset = -0.04;
    azOffset = -0.08 * sideSign;
  } else if (framing === "side_profile") {
    azOffset = 0.14 * sideSign;
  } else if (framing === "top_cutaway") {
    elOffset = 0.08;
  } else if (framing === "macro_tight") {
    distScale = 0.94;
  } else if (framing === "aftermath_pullback") {
    distScale = 1.07;
  } else if (framing === "over_shoulder") {
    azOffset = -0.1;
  }

  let dist = fit.baseDist;
  let az = 0.24;
  let el = 0.2;
  let fov = fit.baseFov;
  let roll = 0;
  let targetX = fit.targetX;
  let targetY = isPortrait ? heroHeight + fit.targetYOffset : heroHeight * 0.92;
  let targetZ = 0;

  // 1) Crisp tight first-person POV macro shot (fills screen with ledger/bills/phone + natural short foreground hands)
  if (isPovShot) {
    az = lerp(0.06 * sideSign, -0.03 * sideSign, ek) + azOffset * 0.35;
    el = clamp(lerp(0.50, 0.56, ek) + elOffset * 0.5, 0.44, 0.62);
    dist = clamp(lerp(2.26, 2.02, ek) * distScale, 1.85, 2.55);
    fov = 36;
    targetX = 0.0;
    targetY = isPortrait ? 0.07 : 0.12;
    targetZ = 0.24;
    roll = -0.005 * sideSign;
    return { dist, az, el, fov, roll, targetX, targetY, targetZ };
  }

  // 2) Hero 3/4 establishing story action (closer waist-up characters + rich foreground counter surface)
  if (storyMode === "full_world_action" && showClay) {
    az = lerp(0.32, 0.16, fullK) + azOffset;
    el = clamp(lerp(0.21, 0.18, fullK) + elOffset, 0.10, 0.34);
    dist = (hasCounterparty ? lerp(4.78, 4.42, fullK) : lerp(4.18, 3.86, fullK)) * distScale;
    fov = 36;
    targetX = hasCounterparty ? 0.09 : 0.04;
    targetY = isPortrait ? 0.40 : 0.48;
    targetZ = hasCounterparty ? -0.30 : -0.20;
    roll = 0.006;
    return { dist, az, el, fov, roll, targetX, targetY, targetZ };
  }

  // 3) Alternating reverse 3/4 over-shoulder shot framing BOTH protagonist + counterparty comfortably inside 9:16 margins
  if (storyMode === "over_shoulder_counter" && showClay) {
    const revSign = (slot.sceneIndex + slot.angleVariant) % 2 === 1 ? -1 : 1;
    az = revSign * lerp(0.32, 0.18, ek) + azOffset * 0.35;
    el = clamp(lerp(0.20, 0.17, ek) + elOffset, 0.10, 0.32);
    dist = (hasCounterparty ? lerp(5.12, 4.78, ek) : lerp(4.48, 4.12, ek)) * distScale;
    fov = 36;
    targetX = hasCounterparty ? (revSign < 0 ? 0.04 : 0.10) : lerp(0.06, 0.10, ek);
    targetY = isPortrait ? 0.42 : 0.48;
    targetZ = hasCounterparty ? -0.34 : -0.24;
    roll = -0.006 * revSign;
    return { dist, az, el, fov, roll, targetX, targetY, targetZ };
  }

  // 4) Dramatic intimate climax push-in angled toward payoff & reaction (distinct from S0 establishing)
  if (storyMode === "climax_reveal_push" && showClay) {
    az = lerp(-0.28, -0.08, ek) + azOffset * 0.35;
    el = clamp(lerp(0.13, 0.11, ek) + elOffset * 0.5, 0.08, 0.24);
    dist = (hasCounterparty ? lerp(4.46, 4.02, ek) : lerp(3.82, 3.44, ek)) * distScale;
    fov = lerp(34.5, 33.0, ek);
    targetX = hasCounterparty ? 0.08 : 0.02;
    targetY = isPortrait ? 0.48 : 0.54;
    targetZ = hasCounterparty ? -0.38 : -0.22;
    roll = -0.008;
    return { dist, az, el, fov, roll, targetX, targetY, targetZ };
  }

  // 5) Sweeping bird's-eye isometric table dolly keeping desk mat & parts centered without top void
  if (storyMode === "overhead_map_sweep") {
    az = lerp(0.38 * sideSign, -0.30 * sideSign, ek) + Math.sin(time * 0.45) * 0.02;
    el = clamp(lerp(0.50, 0.56, ek), 0.46, 0.62);
    dist = fit.baseDist * (isDiorama ? lerp(0.86, 0.78, ek) : lerp(0.88, 0.80, ek)) * distScale;
    fov = fit.baseFov + 1.0;
    targetX = 0.0;
    targetY = isPortrait ? 0.14 : 0.22;
    targetZ = 0.14;
    roll = 0.005 * sideSign;
    return { dist, az, el, fov, roll, targetX, targetY, targetZ };
  }

  // 6) Tight surgical X-ray mechanism cutaway push-in filling hero band cleanly
  if (storyMode === "xray_mechanism_cutaway") {
    az = lerp(0.30, 0.08, ek) + azOffset * 0.6;
    el = clamp(lerp(0.25, 0.20, ek) + elOffset, 0.10, 0.46);
    dist = fit.baseDist * (isDiorama ? lerp(0.84, 0.78, ek) : lerp(0.82, 0.75, ek)) * distScale;
    fov = isDiorama ? clamp(fit.baseFov, 33, 37) : clamp(fit.baseFov - 1.2, 28, 38);
    targetX = fit.targetX;
    targetY = isPortrait ? heroHeight + fit.targetYOffset - 0.05 : heroHeight * 0.90;
    targetZ = 0.06;
    roll = -0.006;
    return { dist, az, el, fov, roll, targetX, targetY, targetZ };
  }

  // Fallback for any other combination with visible protagonist
  if (showClay) {
    targetX = hasCounterparty ? 0.09 : 0.06;
    targetY = isPortrait ? 0.24 : 0.36;
    targetZ = hasCounterparty ? -0.34 : -0.22;
    fov = 35.5;
    az = lerp(0.2, 0.08, fullK) + azOffset;
    el = clamp(lerp(0.15, 0.14, fullK) + elOffset, 0.08, 0.34);
    dist = (hasCounterparty ? lerp(5.95, 5.55, fullK) : lerp(5.25, 4.92, fullK)) * distScale;
    roll = 0.006;
    return { dist, az, el, fov, roll, targetX, targetY, targetZ };
  }

  // Modulate all 7 CameraFraming presets cleanly over RIG_PORTRAIT_FITS (no clay)
  switch (framing) {
    case "establishing_wide":
      az = lerp(0.36, 0.18, ek) + Math.sin(time * 0.55) * 0.012;
      el = lerp(0.22, 0.19, ek);
      dist = fit.baseDist * lerp(1.06, 0.96, ek);
      fov = fit.baseFov + 1;
      targetY = heroHeight + fit.targetYOffset - 0.02;
      roll = 0.008;
      break;
    case "macro_tight":
      az = lerp(0.26, 0.08, ek);
      el = lerp(0.21, 0.17, ek);
      dist = fit.baseDist * (isDiorama ? lerp(0.96, 0.9, ek) : lerp(0.92, 0.85, ek));
      fov = fit.baseFov - (isDiorama ? 0.6 : 1.2);
      targetY = heroHeight + fit.targetYOffset * (isDiorama ? 1.0 : 0.78);
      roll = -0.006;
      break;
    case "low_hero":
      az = lerp(-0.3 * sideSign, -0.12 * sideSign, ek);
      el = lerp(0.08, 0.12, ek);
      dist = fit.baseDist * lerp(1.0, 0.92, ek);
      fov = fit.baseFov + 1.2;
      targetY = heroHeight + fit.targetYOffset - 0.03;
      roll = -0.01 * sideSign;
      break;
    case "top_cutaway":
      az = lerp(0.24, -0.22, ek);
      el = lerp(0.46, 0.52, ek);
      dist = fit.baseDist * lerp(1.02, 0.94, ek);
      fov = fit.baseFov;
      targetY = heroHeight + fit.targetYOffset * (isDiorama ? 1.0 : 0.88);
      roll = 0.006;
      break;
    case "over_shoulder":
      az = lerp(-0.5, -0.3, ek);
      el = lerp(0.18, 0.15, ek);
      dist = fit.baseDist * lerp(1.02, 0.93, ek);
      fov = fit.baseFov + 0.5;
      targetX = fit.targetX - 0.05;
      targetY = heroHeight + fit.targetYOffset - 0.02;
      roll = 0.008;
      break;
    case "side_profile":
      az = lerp(0.78 * sideSign, 0.52 * sideSign, ek);
      el = lerp(0.17, 0.21, ek);
      dist = fit.baseDist * lerp(1.04, 0.95, ek);
      fov = fit.baseFov;
      targetY = heroHeight + fit.targetYOffset * (isDiorama ? 1.0 : 0.9);
      roll = -0.008 * sideSign;
      break;
    case "aftermath_pullback":
      az = lerp(0.18, -0.08, ek);
      el = lerp(0.14, 0.2, ek);
      dist = fit.baseDist * lerp(0.96, 1.1, ek);
      fov = fit.baseFov + lerp(-0.8, 1.2, ek);
      targetY = heroHeight + fit.targetYOffset - 0.02;
      roll = 0.006;
      break;
  }

  // Subtle shot-beat micro-choreography within each scene
  if (shotType === "hand_macro" || shotType === "mechanism_cu") {
    dist *= 0.95;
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

  // Clamp framing bounds cleanly inside open cinema window Y: 280..1340 and X: 60..920
  dist = clamp(dist, fit.baseDist * 0.82, fit.baseDist * 1.18);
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

// Portrait 9:16 framing tuned for open cinema window Y: 280..1340 and X: 60..920
// (sleek top HUD y<=255, captions bottom~365px -> ~60% taller vertical canvas!)
const RIG_PORTRAIT_FITS: Record<VisualRigId, RigPortraitFit> = {
  card_terminal: { baseDist: 4.15, targetYOffset: -0.18, targetX: 0.04, baseFov: 34 },
  receipt_printer: { baseDist: 4.5, targetYOffset: -0.12, targetX: 0.05, baseFov: 34 },
  shrink_package: { baseDist: 4.45, targetYOffset: -0.16, targetX: 0.06, baseFov: 34 },
  subscription_vault: { baseDist: 5.25, targetYOffset: -0.12, targetX: -0.12, baseFov: 35 },
  money_flow_scale: { baseDist: 4.75, targetYOffset: -0.08, targetX: 0.05, baseFov: 34 },
  ai_chip_server: { baseDist: 5.95, targetYOffset: -0.12, targetX: 0.12, baseFov: 35 },
  stock_ticker_tower: { baseDist: 4.85, targetYOffset: -0.12, targetX: 0.04, baseFov: 34 },
  airline_cabin_seat: { baseDist: 4.95, targetYOffset: -0.1, targetX: 0.04, baseFov: 34 },
  medical_billing_desk: { baseDist: 4.75, targetYOffset: -0.14, targetX: 0.04, baseFov: 34 },
  drive_thru_kiosk: { baseDist: 4.9, targetYOffset: -0.12, targetX: 0.04, baseFov: 34 },
  shipping_container: { baseDist: 5.15, targetYOffset: -0.14, targetX: 0.06, baseFov: 34 },
  filing_ledger_press: { baseDist: 4.8, targetYOffset: -0.12, targetX: 0.04, baseFov: 34 },
  tax_match_vault: { baseDist: 4.9, targetYOffset: -0.12, targetX: 0.04, baseFov: 34 },
  housing_deed_model: { baseDist: 4.95, targetYOffset: -0.12, targetX: 0.04, baseFov: 34 },
  utility_grid_meter: { baseDist: 4.8, targetYOffset: -0.12, targetX: 0.04, baseFov: 34 },
  vehicle_dealer_lift: { baseDist: 5.0, targetYOffset: -0.14, targetX: 0.05, baseFov: 34 },
  custom_diorama: { baseDist: 6.25, targetYOffset: -0.68, targetX: 0.03, baseFov: 35 },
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

    const storyCast = createStoryCast(directive.seed + 505);
    studio.scene.add(storyCast.root);

    const worldPopups = createInWorldPopupGroup();
    studio.scene.add(worldPopups.root);

    const atmosphere = createStudioAtmosphere(directive.seed + 909);
    studio.scene.add(atmosphere.points);

    // Pre-warm primary hero rig and initial environment only so Frame 0 renders synchronously
    getRig(directive.rig);
    const initEnv = getEnvironment(directive.environmentId);
    initEnv.setVisible(true);
    studio.setEnvironment(directive.environmentId, directive.lightingMood);

    const lastRigSlotKeys = new Map<VisualRigId, string>();

    cacheRef.current = {
      studio,
      atmosphere,
      get clay() {
        return clay;
      },
      getClay,
      storyCast,
      worldPopups,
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
      atmosphere,
      clay: loadedClay,
      getClay,
      storyCast,
      worldPopups,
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

    const isPovShot =
      slot.storyShotMode === "pov_hands_closeup" && slot.povAction !== "none";
    const activeCounterpartyRole =
      slot.storyShotMode === "xray_mechanism_cutaway" ||
      slot.storyShotMode === "overhead_map_sweep"
        ? "none"
        : slot.counterpartyRole;
    const hasCounterparty = activeCounterpartyRole !== "none";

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

    // Hide tabletop hero rig during POV hands closeup so articulated hands own the clean counter unobstructed
    for (const [id, handle] of rigs) {
      handle.root.visible = !isPovShot && id === slot.rig;
    }

    // Determine cutaway / reveal intensity strictly from beat & storyShotMode
    let xray = 0;
    let payoff = 0;
    if (slot.storyShotMode === "xray_mechanism_cutaway") {
      xray = sstep(0, 12, localFrame);
      payoff = sstep(0.22, 0.52, localProgress);
    } else if (slot.storyShotMode === "climax_reveal_push") {
      xray = 0.25 * sstep(0.05, 0.35, localProgress);
      payoff = sstep(0.08, 0.65, localProgress);
    } else if (isPovShot) {
      xray = 0;
      payoff = sstep(0.12, 0.72, localProgress);
    } else if (slot.beat === "establishing") {
      xray = activeShot.shotType === "hand_macro" ? sstep(0.55, 1.0, activeShot.subProgress) * 0.14 : 0;
      payoff = activeShot.shotType === "hand_macro" ? 0.16 : 0;
    } else if (slot.beat === "xray") {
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
      xray = 0;
      payoff = 0.35;
    }

    // Protagonist body hidden ONLY on POV hands closeup so camera IS their first-person view
    const showClay =
      !isPovShot &&
      (slot.showCharacter ||
        slot.storyShotMode === "full_world_action" ||
        slot.storyShotMode === "over_shoulder_counter" ||
        slot.storyShotMode === "climax_reveal_push");
    const activeClay = showClay ? getClay() : loadedClay;
    if (activeClay) {
      activeClay.root.visible = showClay;
    }

    if (showClay && activeClay) {
      const isDiorama = activeRig.id === "custom_diorama";
      if (hasCounterparty) {
        // Protagonist left (-0.50, -0.84, -0.86) + hero prop substantial (0.74x) + counterparty across desk
        activeClay.root.position.set(-0.50, -0.84, -0.86);
        activeClay.root.rotation.set(
          0,
          slot.storyShotMode === "over_shoulder_counter" ? 0.46 : 0.34,
          0
        );
        activeClay.root.scale.setScalar(0.92);
        activeRig.root.position.set(0.06, 0, isDiorama ? 0.24 : 0.22);
        activeRig.root.rotation.set(0, -0.06, 0);
        activeRig.root.scale.setScalar(isDiorama ? 0.74 : 0.78);
      } else if (slot.cameraFraming === "over_shoulder" || slot.storyShotMode === "over_shoulder_counter") {
        activeClay.root.position.set(-0.52, -0.84, -0.88);
        activeClay.root.rotation.set(0, 0.38, 0);
        activeClay.root.scale.setScalar(0.92);
        activeRig.root.position.set(isDiorama ? 0.38 : 0.36, 0, isDiorama ? 0.24 : 0.26);
        activeRig.root.rotation.set(0, -0.22, 0);
        activeRig.root.scale.setScalar(isDiorama ? 0.80 : 0.84);
      } else {
        activeClay.root.position.set(-0.50, -0.84, -0.86);
        activeClay.root.rotation.set(0, 0.30, 0);
        activeClay.root.scale.setScalar(0.92);
        activeRig.root.position.set(isDiorama ? 0.38 : 0.36, 0, isDiorama ? 0.24 : 0.26);
        activeRig.root.rotation.set(0, -0.2, 0);
        activeRig.root.scale.setScalar(isDiorama ? 0.80 : 0.84);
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
      hasCounterparty,
      isPovShot,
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
              hasCounterparty,
              isPovShot,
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
    const { az, targetX, targetZ } = pose;
    let { roll } = pose;

    // Subtle damped spring suspension settle on incoming cut arrival (organic camera & rig weight)
    if (sceneIdx > 0 && localFrame < 18) {
      const springAmp = Math.exp(-0.24 * localFrame) * Math.sin(0.64 * localFrame);
      roll += springAmp * 0.011;
      el = clamp(el + springAmp * 0.008, 0.04, 0.62);
      if (!isPovShot) {
        activeRig.root.position.y += Math.max(0, springAmp * 0.018);
      }
    }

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

    const timeMs = (currentFrame / Math.max(1, effectiveFps)) * 1000;
    const mouthOpen = getCaptionMouthOpen(slot.captions, timeMs, time) * 0.28;

    if (showClay && activeClay) {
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
        actorPose: slot.actorPose,
        outfitHex: slot.characterOutfitHex,
        propTitle: slot.propTitle,
        propMetric: slot.propMetric,
        propItems: slot.propItems,
      });
    }

    // Update lazy counterparty actor & articulated first-person POV hands
    storyCast.update({
      time,
      localProgress,
      beat: slot.beat,
      actorPose: slot.actorPose,
      counterpartyRole: activeCounterpartyRole,
      povAction: isPovShot ? slot.povAction : "none",
      mouthOpen,
      payoff,
      characterMood: slot.characterMood,
      characterProp: slot.characterProp,
      characterOutfitHex: slot.characterOutfitHex,
      accentColor: directive.accentColor,
      cameraQuat: studio.camera.quaternion,
      propTitle: slot.propTitle,
      propMetric: slot.propMetric,
      propItems: slot.propItems,
    });

    const worldFocus = isPovShot
      ? new THREE.Vector3(0.0, 0.14, 0.34)
      : activeRig.focusAnchor.getWorldPosition(new THREE.Vector3());

    // Update diegetic world-space callout popups anchored cleanly inside open cinema window
    if (slot.worldPopups.length > 0) {
      worldPopups.root.visible = true;
      const isMiddleMechanical =
        slot.storyShotMode === "xray_mechanism_cutaway" ||
        slot.storyShotMode === "overhead_map_sweep";
      const popupAnchor = isPovShot
        ? new THREE.Vector3(0.0, 0.02, -0.24)
        : showClay
          ? new THREE.Vector3(
              hasCounterparty ? 0.06 : 0.24,
              hasCounterparty ? 0.86 : 0.72,
              hasCounterparty ? -0.82 : -0.45
            )
          : isMiddleMechanical && slot.rig === "custom_diorama"
            ? new THREE.Vector3(0.0, 0.78, 0.0)
            : new THREE.Vector3(
                worldFocus.x,
                Math.min(0.84, Math.max(0.30, activeRig.heroHeight * 0.68)),
                worldFocus.z - 0.12
              );
      // Guard portrait top margin using actual staggered slot Z & height so popups NEVER touch HUD cards (y_top >= 375)
      if (isPortrait) {
        studio.camera.updateMatrixWorld(true);
        const count = Math.min(3, slot.worldPopups.length);
        const highestSlot: readonly [number, number, number] =
          count === 1
            ? [0.0, 0.36, 0.10]
            : count === 2
              ? [0.17, 0.48, 0.06]
              : [0.0, 0.56, 0.06];
        const minAnchorY = isPovShot ? -0.26 : showClay ? 0.64 : 0.16;
        const minTopPx = isPovShot ? 440 : 375;
        const probe = new THREE.Vector3();
        for (let step = 0; step < 18; step++) {
          probe.set(
            popupAnchor.x + highestSlot[0],
            popupAnchor.y + highestSlot[1] + 0.11,
            popupAnchor.z + highestSlot[2]
          );
          probe.project(studio.camera);
          const topPx = (-probe.y * 0.5 + 0.5) * height;
          if (topPx >= minTopPx || popupAnchor.y <= minAnchorY) {
            break;
          }
          popupAnchor.y = Math.max(minAnchorY, popupAnchor.y - 0.035);
        }
      }
      worldPopups.update({
        time,
        localProgress,
        payoff,
        accentColor: directive.accentColor,
        cameraQuat: studio.camera.quaternion,
        anchorPos: popupAnchor,
        popups: slot.worldPopups,
      });
    } else {
      worldPopups.root.visible = false;
    }

    // Subtle restrained practical accent glow near active cutaway interior or POV hands
    studio.glowLight.position.copy(worldFocus).add(new THREE.Vector3(0, 0.24, 0.32));
    studio.glowLight.intensity = xray > 0.15 ? 0.55 * payoff : isPovShot ? 0.35 : 0.24;

    atmosphere.update(time, directive.accentColor);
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
        backgroundColor: "#243044",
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
              "radial-gradient(ellipse at 50% 48%, transparent 62%, rgba(12, 18, 30, 0.22) 100%)",
            pointerEvents: "none",
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};
