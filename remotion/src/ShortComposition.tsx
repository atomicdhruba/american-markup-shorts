import React from "react";
import { Audio } from "@remotion/media";
import { loadFont } from "@remotion/google-fonts/SpaceGrotesk";
import {
  AbsoluteFill,
  Easing,
  interpolate,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { AmericanMarkupHud } from "./components/AmericanMarkupHud";
import { BackgroundGrid } from "./components/BackgroundGrid";
import {
  CinemaTransitionBridge,
  resolveTransitionKind,
} from "./components/MotionPrimitives";
import { ProgressBar } from "./components/ProgressBar";
import { SafeCaptions } from "./components/SafeCaptions";
import { SceneBackdrop } from "./components/SceneBackdrop";
import { XrayRevealFX } from "./components/XrayRevealFX";
import { computeMusicVolume, getBeatSfxFrames, SceneBody } from "./sceneHelpers";
import type { ShortProps } from "./schema";
import { resolveVisualTheme, type VisualTheme } from "./themes";
import { ZackDStage, type ZackDSceneInput } from "./zackd";

const { fontFamily } = loadFont("normal", {
  weights: ["500", "700"],
  subsets: ["latin"],
});

export const WhipSweepStreak: React.FC<{
  readonly accentColor: string;
}> = ({ accentColor }) => {
  const frame = useCurrentFrame();
  if (frame >= 7) {
    return null;
  }
  const whipSweepX = interpolate(frame, [0, 7], [-24, 124], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const envelope = interpolate(frame, [0, 2, 7], [0, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const hexMatch = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(accentColor.trim());
  const accentSoft = hexMatch
    ? `rgba(${parseInt(hexMatch[1], 16)}, ${parseInt(hexMatch[2], 16)}, ${parseInt(hexMatch[3], 16)}, 0.06)`
    : "rgba(56, 189, 248, 0.06)";
  const accentTail = hexMatch
    ? `rgba(${parseInt(hexMatch[1], 16)}, ${parseInt(hexMatch[2], 16)}, ${parseInt(hexMatch[3], 16)}, 0.05)`
    : "rgba(56, 189, 248, 0.05)";
  return (
    <div
      style={{
        position: "absolute",
        top: "-15%",
        bottom: "-15%",
        left: `${whipSweepX}%`,
        width: "66%",
        background: `linear-gradient(90deg, transparent 0%, ${accentSoft} 24%, rgba(255,255,255,0.14) 50%, ${accentTail} 76%, transparent 100%)`,
        opacity: envelope,
        transform: "translateX(-50%) skewX(-10deg)",
        pointerEvents: "none",
      }}
    />
  );
};

const SceneStage: React.FC<{
  readonly sceneIndex: number;
  readonly durationInFrames: number;
  readonly accentColor: string;
  readonly continuousXrayPush?: boolean;
  readonly children: React.ReactNode;
}> = ({
  sceneIndex,
  durationInFrames,
  accentColor,
  continuousXrayPush = false,
  children,
}) => {
  const frame = useCurrentFrame();

  // Keep Frame 0 of Scene 0 100% sharp as a scroll-stopper thumbnail; snappy 6-frame kinetic snap on cuts
  const enterProgress =
    sceneIndex === 0
      ? 1
      : interpolate(frame, [0, 6], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.bezier(0.16, 1, 0.3, 1),
        });

  const variant = sceneIndex % 4;
  const punchScale =
    sceneIndex === 0
      ? 1
      : continuousXrayPush
        ? interpolate(enterProgress, [0, 1], [1.0, 1.03])
        : variant === 1
          ? interpolate(enterProgress, [0, 1], [1.09, 1])
          : interpolate(enterProgress, [0, 1], [1.06, 1]);
  const driftScale = interpolate(
    frame,
    [0, Math.max(1, durationInFrames - 1)],
    [1, 1.036],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    }
  );
  const enterX =
    sceneIndex === 0 || continuousXrayPush
      ? 0
      : variant === 0
        ? (1 - enterProgress) * 32
        : variant === 2
          ? (1 - enterProgress) * -28
          : 0;
  const enterY =
    sceneIndex === 0 || continuousXrayPush
      ? 0
      : variant === 1
        ? (1 - enterProgress) * 24
        : variant === 3
          ? (1 - enterProgress) * -18
          : 0;
  const enterTilt =
    sceneIndex > 0 && !continuousXrayPush && variant === 2
      ? (1 - enterProgress) * -1.1
      : 0;

  return (
    <AbsoluteFill
      style={{
        opacity: 1,
        transform: `translate(${enterX}px, ${enterY}px) scale(${punchScale * driftScale}) rotate(${enterTilt}deg)`,
      }}
    >
      {children}
      {sceneIndex > 0 && !continuousXrayPush ? (
        <WhipSweepStreak accentColor={accentColor} />
      ) : null}
    </AbsoluteFill>
  );
};

function buildZackDProgressTheme(theme: VisualTheme): VisualTheme {
  const hudAccent =
    theme.name === "editorial_paper"
      ? "#38BDF8"
      : theme.name === "investigative_noir"
        ? "#F59E0B"
        : theme.accentPrimary;
  return {
    ...theme,
    isLight: false,
    accentPrimary: hudAccent,
    accentHot: "#FFE14D",
    badgeBg: "rgba(7, 11, 24, 0.80)",
    badgeText: "#F8FAFC",
    badgeBorder: `${hudAccent}88`,
  };
}

// Compact top progress strip kept strictly inside y: 60..98 so zero overlap with AmericanMarkupHud at top: 108
const ZackDProgressStrip: React.FC<{
  readonly accentColor: string;
  readonly seriesBadge: string;
  readonly theme: VisualTheme;
  readonly hideSeriesBadge: boolean;
}> = ({ accentColor, seriesBadge, theme, hideSeriesBadge }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  if (hideSeriesBadge) {
    return null;
  }

  const pct = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const showDot = pct > 1;

  return (
    <div
      style={{
        position: "absolute",
        top: 60,
        left: 56,
        right: 152,
        maxHeight: 38,
        display: "flex",
        flexDirection: "column",
        gap: 6,
        pointerEvents: "none",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", height: 24 }}>
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 7,
            padding: "4px 12px",
            borderRadius: 999,
            backgroundColor: theme.badgeBg,
            backdropFilter: "blur(8px)",
            WebkitBackdropFilter: "blur(8px)",
            border: `1.5px solid ${theme.badgeBorder}`,
          }}
        >
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              backgroundColor: theme.accentHot,
            }}
          />
          <span
            style={{
              fontSize: 13,
              fontWeight: 700,
              letterSpacing: "0.09em",
              lineHeight: 1,
              color: theme.badgeText,
            }}
          >
            {seriesBadge}
          </span>
        </div>
      </div>

      <div
        style={{
          position: "relative",
          width: "100%",
          height: 4,
          borderRadius: 999,
          backgroundColor: "rgba(148, 163, 184, 0.24)",
        }}
      >
        {pct > 0.1 ? (
          <div
            style={{
              width: `${pct}%`,
              height: "100%",
              background: `linear-gradient(90deg, ${accentColor} 0%, ${theme.accentHot} 100%)`,
              borderRadius: 999,
            }}
          />
        ) : null}
        {showDot ? (
          <div
            style={{
              position: "absolute",
              left: `${pct}%`,
              top: "50%",
              width: 10,
              height: 10,
              borderRadius: "50%",
              backgroundColor: "#FFFFFF",
              border: `2px solid ${theme.accentHot}`,
              transform: "translate(-50%, -50%)",
            }}
          />
        ) : null}
      </div>
    </div>
  );
};

export const ShortComposition: React.FC<ShortProps> = (props) => {
  const frame = useCurrentFrame();
  const isZackD = props.visualStyle !== "legacy_cards";
  const theme = resolveVisualTheme({
    runId: props.runId,
    hookStyle: props.hookStyle,
    visualTheme: props.visualTheme,
    accentColor: props.accentColor,
  });
  const needsGrid =
    !isZackD && props.scenes.some((s) => !s.mediaFile || s.mediaType === "none");
  const hideSeriesBadge =
    props.scenes.length > 0 &&
    props.scenes[0].scene_type === "hook_split" &&
    frame < props.scenes[0].durationInFrames;

  const stageScenes: ZackDSceneInput[] = React.useMemo(
    () =>
      props.scenes.map((s) => ({
        scene_type: s.scene_type,
        startFrame: s.startFrame,
        durationInFrames: s.durationInFrames,
        sfx: s.sfx,
        cameraBeat: s.cameraBeat ?? undefined,
        calloutMetric: s.calloutMetric,
        visualMode: s.visualMode ?? undefined,
        visualRig: s.visualRig ?? undefined,
        environmentId: s.environmentId ?? undefined,
        cutawayStyle: s.cutawayStyle ?? undefined,
        custom3dScene: s.custom3dScene ?? undefined,
        propTitle: s.propTitle ?? undefined,
        propMetric: s.propMetric ?? undefined,
        propSublabel: s.propSublabel ?? undefined,
        propVariant: s.propVariant ?? undefined,
        propItems: s.propItems ?? undefined,
        lightingMood: s.lightingMood ?? undefined,
        cameraFraming: s.cameraFraming ?? undefined,
        showCharacter: s.showCharacter ?? undefined,
        characterMood: s.characterMood ?? undefined,
        characterProp: s.characterProp ?? undefined,
        characterOutfitHex: s.characterOutfitHex ?? undefined,
        transitionIn: s.transitionIn ?? undefined,
        storyShotMode: s.storyShotMode ?? undefined,
        actorPose: s.actorPose ?? undefined,
        counterpartyRole: s.counterpartyRole ?? undefined,
        povAction: s.povAction ?? undefined,
        worldPopups: s.worldPopups ?? undefined,
        shotBeats: s.shotBeats,
        captions: s.captions,
        data: s.data,
      })),
    [props.scenes]
  );

  const progressTheme = isZackD ? buildZackDProgressTheme(theme) : theme;

  return (
    <AbsoluteFill
      style={{
        fontFamily,
        backgroundColor: isZackD ? "#0D1320" : theme.bgBase,
      }}
    >
      {isZackD ? (
        <ZackDStage
          width={props.width}
          height={props.height}
          frame={frame}
          fps={props.fps}
          totalDurationInFrames={props.totalDurationInFrames}
          runId={props.runId}
          hookStyle={props.hookStyle}
          accentColor={theme.accentPrimary}
          visualMode={props.visualMode ?? undefined}
          visualRig={props.visualRig ?? undefined}
          environmentId={props.environmentId ?? undefined}
          cutawayStyle={props.cutawayStyle ?? undefined}
          lightingMood={props.lightingMood ?? undefined}
          characterOutfitHex={props.characterOutfitHex ?? undefined}
          xrayFocus={props.xrayFocus}
          scenes={stageScenes}
          showVignette
        />
      ) : needsGrid ? (
        <BackgroundGrid
          accentColor={theme.accentPrimary}
          hookStyle={props.hookStyle}
          theme={theme}
        />
      ) : null}

      {props.musicFile ? (
        <Audio
          src={staticFile(props.musicFile)}
          loop
          loopVolumeCurveBehavior="extend"
          volume={(f) => computeMusicVolume(props.scenes, props.fps, f)}
        />
      ) : null}

      {props.scenes.map((scene, idx) => {
        const beatSfx = getBeatSfxFrames(scene);
        const showXray =
          scene.storyShotMode === "xray_mechanism_cutaway" ||
          (scene.storyShotMode == null && idx === 1);
        const continuousXrayPush =
          showXray && (scene.cameraBeat === "xray" || scene.sfx === "xray_scan");

        return (
          <Sequence
            key={`${scene.scene_type}-${idx}`}
            name={`${idx + 1}-${scene.scene_type}`}
            from={scene.startFrame}
            durationInFrames={scene.durationInFrames}
          >
            {scene.audioFile ? <Audio src={staticFile(scene.audioFile)} volume={1} /> : null}
            {scene.sfx ? (
              <Audio
                src={staticFile(`sfx/${scene.sfx}.wav`)}
                volume={idx === 0 ? 0.48 : 0.35}
              />
            ) : null}

            {beatSfx.map((b, bIdx) => (
              <Sequence
                key={`beat-${idx}-${bIdx}`}
                from={b.frame}
                durationInFrames={Math.max(1, Math.min(24, scene.durationInFrames - b.frame))}
              >
                <Audio src={staticFile(b.file)} volume={b.vol} />
              </Sequence>
            ))}

            {isZackD ? (
              <>
                {showXray ? (
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      transform: "translateY(-86px)",
                      pointerEvents: "none",
                    }}
                  >
                    <XrayRevealFX
                      cameraBeat={
                        scene.storyShotMode === "xray_mechanism_cutaway"
                          ? "xray"
                          : scene.cameraBeat
                      }
                      sfx={scene.sfx}
                      xrayFocus={props.xrayFocus}
                      accentColor={progressTheme.accentPrimary}
                      hotColor="#FFE14D"
                      theme={progressTheme}
                    />
                  </div>
                ) : null}

                <AmericanMarkupHud
                  scene={scene}
                  sceneIndex={idx}
                  totalScenes={props.scenes.length}
                  accentColor={theme.accentPrimary}
                  theme={theme}
                />

                <SafeCaptions
                  captions={scene.captions}
                  accentColor={theme.accentPrimary}
                  theme={theme}
                  floating
                />
              </>
            ) : (
              <>
                <SceneStage
                  sceneIndex={idx}
                  durationInFrames={scene.durationInFrames}
                  accentColor={theme.accentPrimary}
                  continuousXrayPush={continuousXrayPush}
                >
                  <SceneBackdrop
                    mediaFile={scene.mediaFile}
                    mediaType={scene.mediaType}
                    mediaFileAlt={scene.mediaFileAlt}
                    mediaTypeAlt={scene.mediaTypeAlt}
                    accentColor={theme.accentPrimary}
                    sceneIndex={idx}
                    sceneType={scene.scene_type}
                    durationInFrames={scene.durationInFrames}
                    theme={theme}
                    cameraBeat={scene.cameraBeat}
                  />
                  <XrayRevealFX
                    cameraBeat={scene.cameraBeat}
                    sfx={scene.sfx}
                    sceneType={scene.scene_type}
                    durationInFrames={scene.durationInFrames}
                    accentColor={theme.accentPrimary}
                    hotColor={theme.accentHot}
                    xrayFocus={props.xrayFocus}
                    theme={theme}
                  />
                  <SceneBody scene={scene} accentColor={theme.accentPrimary} theme={theme} />
                </SceneStage>

                <SafeCaptions
                  captions={scene.captions}
                  accentColor={theme.accentPrimary}
                  theme={theme}
                />
              </>
            )}
          </Sequence>
        );
      })}

      {props.scenes.map((scene, idx) => {
        if (idx === 0) {
          return null;
        }
        const bridgeFrom = Math.max(0, scene.startFrame - 5);
        const cutFrame = scene.startFrame - bridgeFrom;
        const transitionKind = scene.transitionIn ?? resolveTransitionKind(idx);
        const hasLeadingSweep =
          scene.sfx === "whoosh" || scene.sfx === "xray_scan" || scene.sfx === "riser_snap";
        return (
          <Sequence
            key={`bridge-${idx}`}
            name={`bridge-${idx}-${transitionKind}`}
            from={bridgeFrom}
            durationInFrames={14}
          >
            <CinemaTransitionBridge
              kind={transitionKind}
              accentColor={progressTheme.accentPrimary}
              cutFrame={cutFrame}
            />
            {!hasLeadingSweep ? (
              <Sequence from={Math.max(0, cutFrame - 3)} durationInFrames={11}>
                <Audio src={staticFile("sfx/whoosh.wav")} volume={0.18} />
              </Sequence>
            ) : null}
          </Sequence>
        );
      })}

      {isZackD ? (
        <ZackDProgressStrip
          accentColor={progressTheme.accentPrimary}
          seriesBadge={props.seriesBadge}
          theme={progressTheme}
          hideSeriesBadge={hideSeriesBadge}
        />
      ) : (
        <ProgressBar
          accentColor={progressTheme.accentPrimary}
          seriesBadge={props.seriesBadge}
          theme={progressTheme}
          hideSeriesBadge={hideSeriesBadge}
        />
      )}
    </AbsoluteFill>
  );
};
