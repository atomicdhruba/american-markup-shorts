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
  resolveZackDDirective,
  type CutawayStyle,
  type EnvironmentId,
  type SceneStageSlot,
  type ShotBeat,
  type ShotType,
  type VisualRigId,
  type ZackDCaptionWord,
  type ZackDStageProps,
} from "./types";

interface StudioRigCache {
  studio: StudioContext;
  readonly clay: ClayCharacterHandle | null;
  getClay: () => ClayCharacterHandle;
  environments: Map<EnvironmentId, EnvironmentRig>;
  getEnvironment: (id: EnvironmentId) => EnvironmentRig;
  rigs: Map<VisualRigId, MacroRigHandle>;
  getRig: (id: VisualRigId) => MacroRigHandle;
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

type CinemaTransitionKind =
  | "dolly_push"
  | "whip_left"
  | "whip_right"
  | "crane_lift"
  | "zoom_match";

// Deterministic transition cycle synced identically with MotionPrimitives / ShortComposition
const TRANSITION_CYCLE: readonly CinemaTransitionKind[] = [
  "dolly_push",
  "whip_left",
  "whip_right",
  "crane_lift",
  "whip_left",
  "zoom_match",
];

const OUTGOING_TRANSITION_FRAMES = 6;
const INCOMING_TRANSITION_FRAMES = 9;
const SHOT_BEAT_BLEND_FRAMES = 10;

function getTransitionKindForScene(sceneIndex: number): CinemaTransitionKind {
  return TRANSITION_CYCLE[(Math.max(1, sceneIndex) - 1) % TRANSITION_CYCLE.length];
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
  let dist = fit.baseDist;
  let az = 0.28;
  let el = 0.24;
  let fov = fit.baseFov;
  let roll = 0;
  let targetX = fit.targetX;
  let targetY = isPortrait ? heroHeight + fit.targetYOffset : heroHeight * 0.96;
  let targetZ = 0;

  if (showClay) {
    if (slot.beat === "aftermath") {
      // Frame solo sculpted shopper centered behind the retail counter holding wallet & receipt
      az = lerp(0.16, -0.06, fullK);
      el = lerp(0.11, 0.14, fullK);
      dist = lerp(4.85, 4.48, fullK);
      fov = 34;
      targetX = 0.02;
      targetY = isPortrait ? 0.42 : 0.46;
      targetZ = -0.78;
      roll = 0.006;
    } else {
      az = lerp(0.22, 0.12, fullK);
      el = lerp(0.15, 0.14, fullK);
      dist = lerp(4.95, 4.55, fullK);
      fov = 34;
      targetX = 0.06;
      targetY = isPortrait ? 0.28 : 0.44;
      targetZ = -0.2;
      roll = 0.006;
    }
  } else if (slot.beat === "establishing") {
    if (shotType === "hand_macro" || shotType === "mechanism_cu") {
      az = lerp(0.32, 0.14, ek);
      el = lerp(0.28, 0.2, ek);
      dist = lerp(fit.baseDist * 0.96, fit.baseDist * 0.88, ek);
      fov = fit.baseFov - 1;
      targetY = heroHeight + fit.targetYOffset * 0.9;
      roll = 0.012;
    } else {
      az = lerp(0.36, 0.22, ek) + Math.sin(time * 0.6) * 0.012;
      el = lerp(0.24, 0.22, ek);
      dist = lerp(fit.baseDist * 1.06, fit.baseDist * 0.98, ek);
      fov = fit.baseFov;
      roll = 0.008;
    }
  } else if (slot.beat === "xray") {
    if (shotType === "cutaway_orbit") {
      az = lerp(0.22, -0.34, ek);
      el = lerp(0.22, 0.28, ek);
      dist = lerp(fit.baseDist * 0.98, fit.baseDist * 0.92, ek);
      fov = fit.baseFov;
      roll = -0.01;
    } else {
      az = lerp(-0.32, -0.12, ek);
      el = lerp(0.26, 0.2, ek);
      dist = lerp(fit.baseDist * 0.92, fit.baseDist * 0.86, ek);
      fov = fit.baseFov - 1;
      targetY = heroHeight + fit.targetYOffset * 0.7;
      roll = -0.006;
    }
  } else {
    // Escalating result beats across distinct rigs/angles every ~1.5-2.5s
    const angleBase = slot.angleVariant % 3;
    if (shotType === "scale_drop_cu") {
      az = lerp(angleBase === 1 ? 0.56 : -0.44, angleBase === 1 ? 0.34 : -0.22, ek);
      el = lerp(0.2, 0.26, ek);
      dist = lerp(fit.baseDist * 1.04, fit.baseDist * 0.94, ek);
      roll = angleBase === 1 ? 0.014 : -0.014;
    } else if (shotType === "mechanism_cu") {
      az = lerp(angleBase === 2 ? -0.62 : 0.42, angleBase === 2 ? -0.36 : 0.22, ek);
      el = lerp(0.28, 0.22, ek);
      dist = lerp(fit.baseDist * 0.96, fit.baseDist * 0.88, ek);
      fov = fit.baseFov - 1;
      roll = 0.008;
    } else {
      az =
        angleBase === 0
          ? lerp(-0.5, -0.28, ek)
          : angleBase === 1
            ? lerp(0.58, 0.34, ek)
            : lerp(-0.68, -0.42, ek);
      el = angleBase === 1 ? lerp(0.32, 0.24, ek) : lerp(0.2, 0.24, ek);
      dist = lerp(fit.baseDist * 1.02, fit.baseDist * 0.94, ek);
      roll = angleBase === 1 ? 0.012 : -0.012;
    }
  }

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
  kind: CinemaTransitionKind,
  k: number,
  phase: "outgoing" | "incoming"
): void {
  if (k <= 0) {
    return;
  }
  const isOut = phase === "outgoing";
  switch (kind) {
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
    case "dolly_push":
      pose.dist *= isOut ? 1 - 0.36 * k : 1 + 0.24 * k;
      pose.fov += isOut ? -4 * k : 4 * k;
      break;
    case "crane_lift":
      pose.el += isOut ? k * 0.22 : -k * 0.18;
      pose.targetY += isOut ? k * 0.34 : -k * 0.28;
      pose.roll += isOut ? k * 0.012 : -k * 0.01;
      break;
    case "zoom_match":
      pose.dist *= isOut ? 1 - 0.34 * k : 1 - 0.24 * k;
      pose.fov += isOut ? -5 * k : -3.5 * k;
      break;
  }
}

// Portrait 9:16 framing keeping ENTIRE hero inside Y: 530..1280 and X: 64..912
// Lower targetY shifts the rendered hero UP above the #FFE14D caption strip (Y >= 1350)
const RIG_PORTRAIT_FITS: Record<VisualRigId, RigPortraitFit> = {
  card_terminal: { baseDist: 4.55, targetYOffset: -0.14, targetX: 0.04, baseFov: 33 },
  receipt_printer: { baseDist: 4.95, targetYOffset: -0.06, targetX: 0.05, baseFov: 34 },
  shrink_package: { baseDist: 4.85, targetYOffset: -0.1, targetX: 0.08, baseFov: 34 },
  ai_chip_server: { baseDist: 6.55, targetYOffset: -0.06, targetX: 0.14, baseFov: 34 },
  subscription_vault: { baseDist: 5.75, targetYOffset: -0.06, targetX: -0.14, baseFov: 34 },
  money_flow_scale: { baseDist: 5.18, targetYOffset: -0.02, targetX: 0.05, baseFov: 34 },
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
      props.xrayFocus,
      props.seed,
      props.scenes,
    ]
  );

  const plan = useMemo(
    () => resolveSceneStagePlan(props.scenes ?? [], directive),
    [props.scenes, directive]
  );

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
    studio.setEnvironment(directive.environmentId);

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

    // Switch grounded environment set lazily + matching high-contrast 3-point lighting preset
    const activeEnv = getEnvironment(slot.environmentId);
    if (studio.getEnvironmentId() !== slot.environmentId) {
      studio.setEnvironment(slot.environmentId);
    }
    for (const [envId, env] of environments) {
      env.setVisible(envId === slot.environmentId);
    }
    activeEnv.update(time, slot.beat);

    // On solo human aftermath closer, hide all macro rigs so S6 never echoes S0's terminal
    const soloHumanAftermath = slot.beat === "aftermath";
    for (const [id, handle] of rigs) {
      handle.root.visible = !soloHumanAftermath && id === slot.rig;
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
      // Solo shopper closer with subtle wallet emphasis
      xray = 0;
      payoff = 0.35;
    }

    // True human-to-prop scale standing cleanly BEHIND counter rear edge (z = -0.58)
    // clayCharacter: feet=0, waist=0.88, crown=1.715 -> root at y=-0.84 clears slab cleanly
    const showClay = soloHumanAftermath || (slot.beat === "establishing" && slot.showClayOverlay);
    const activeClay = showClay ? getClay() : loadedClay;
    if (activeClay) {
      activeClay.root.visible = showClay;
    }

    if (showClay && activeClay) {
      if (soloHumanAftermath) {
        activeClay.root.position.set(0, -0.84, -0.78);
        activeClay.root.rotation.set(0, 0.16, 0);
        activeClay.root.scale.setScalar(1.02);
      } else {
        activeClay.root.position.set(-0.46, -0.84, -0.92);
        activeClay.root.rotation.set(0, 0.28, 0);
        activeClay.root.scale.setScalar(0.92);
        activeRig.root.position.set(0.36, 0, 0.3);
        activeRig.root.rotation.set(0, -0.2, 0);
        activeRig.root.scale.setScalar(0.86);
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

    // Deterministic 3D outgoing exit (final 6f) & incoming settle (first 9f) synced to transition bridge
    const sceneIdx = slot.sceneIndex;
    const outK =
      sceneIdx < plan.length - 1
        ? sstep(
            Math.max(0, slot.durationInFrames - OUTGOING_TRANSITION_FRAMES),
            slot.durationInFrames,
            localFrame
          )
        : 0;
    const inK =
      sceneIdx > 0 ? 1 - easeOut(clamp(localFrame / INCOMING_TRANSITION_FRAMES)) : 0;

    if (outK > 0) {
      applyTransitionMotion(pose, getTransitionKindForScene(sceneIdx + 1), outK, "outgoing");
    }
    if (inK > 0) {
      applyTransitionMotion(pose, getTransitionKindForScene(sceneIdx), inK, "incoming");
    }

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
    el = clamp(el, 0.04, 0.68);
    fov = clamp(fov, 24, 48);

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

    // Update hero rig with cutaway style & active shot type (skip when hidden on solo closer)
    if (!soloHumanAftermath) {
      activeRig.update({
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
      });
    }

    if (showClay && activeClay) {
      const timeMs = (currentFrame / Math.max(1, effectiveFps)) * 1000;
      const mouthOpen = getCaptionMouthOpen(slot.captions, timeMs, time);
      const mood: ClayCharacterMood =
        soloHumanAftermath
          ? "shock"
          : activeShot.shotType === "hand_macro"
            ? "worried"
            : "neutral";
      activeClay.update({
        time,
        beat: slot.beat,
        xray: soloHumanAftermath ? 0.35 : 0,
        mouthOpen,
        payoff,
        cameraQuat: studio.camera.quaternion,
        showWallet: soloHumanAftermath,
        mood,
      });
    }

    // Subtle restrained practical accent glow near active cutaway interior (or wallet on solo closer)
    const worldFocus =
      soloHumanAftermath && activeClay
        ? activeClay.anatomyFocusWorld
        : activeRig.focusAnchor.getWorldPosition(new THREE.Vector3());
    studio.glowLight.position.copy(worldFocus).add(new THREE.Vector3(0, 0.24, 0.32));
    studio.glowLight.intensity = !soloHumanAftermath && xray > 0.15 ? 0.55 * payoff : 0.18;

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
