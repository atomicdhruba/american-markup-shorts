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
} from "remotion";
import { BackgroundGrid } from "./components/BackgroundGrid";
import { ProgressBar } from "./components/ProgressBar";
import { SafeCaptions } from "./components/SafeCaptions";
import { SceneBackdrop } from "./components/SceneBackdrop";
import { computeMusicVolume, getBeatSfxFrames, SceneBody } from "./sceneHelpers";
import type { ShortProps } from "./schema";
import { resolveVisualTheme } from "./themes";

const { fontFamily } = loadFont("normal", {
  weights: ["500", "700"],
  subsets: ["latin"],
});

const SceneStage: React.FC<{
  readonly sceneIndex: number;
  readonly isLast: boolean;
  readonly durationInFrames: number;
  readonly accentColor: string;
  readonly children: React.ReactNode;
}> = ({ sceneIndex, isLast, durationInFrames, accentColor, children }) => {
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

  // Varied kinetic entry choreography cycling per beat (keep opacity 1 to avoid dim flash)
  const variant = sceneIndex % 4;
  const punchScale =
    sceneIndex === 0
      ? 1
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
  const whipSweepX =
    sceneIndex > 0 && frame < 7
      ? interpolate(frame, [0, 7], [-10, 110], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.bezier(0.22, 1, 0.36, 1),
        })
      : -100;

  const enterX =
    sceneIndex === 0
      ? 0
      : variant === 0
        ? (1 - enterProgress) * 32
        : variant === 2
          ? (1 - enterProgress) * -28
          : 0;
  const enterY =
    sceneIndex === 0
      ? 0
      : variant === 1
        ? (1 - enterProgress) * 24
        : variant === 3
          ? (1 - enterProgress) * -18
          : 0;
  const enterTilt =
    sceneIndex > 0 && variant === 2 ? (1 - enterProgress) * -1.1 : 0;

  return (
    <AbsoluteFill
      style={{
        opacity: 1,
        transform: `translate(${enterX}px, ${enterY}px) scale(${punchScale * driftScale}) rotate(${enterTilt}deg)`,
      }}
    >
      {children}
      {whipSweepX > -50 ? (
        <div
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: `${whipSweepX}%`,
            width: 14,
            background: `linear-gradient(180deg, ${accentColor} 0%, #FFE14D 50%, ${accentColor} 100%)`,
            boxShadow: `0 0 36px 8px ${accentColor}`,
            opacity: interpolate(frame, [0, 7], [0.85, 0], { extrapolateRight: "clamp" }),
            transform: "skewX(-12deg)",
            pointerEvents: "none",
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};

export const ShortComposition: React.FC<ShortProps> = (props) => {
  const frame = useCurrentFrame();
  const theme = resolveVisualTheme({
    runId: props.runId,
    hookStyle: props.hookStyle,
    visualTheme: props.visualTheme,
    accentColor: props.accentColor,
  });
  const needsGrid = props.scenes.some((s) => !s.mediaFile || s.mediaType === "none");
  const hideSeriesBadge =
    props.scenes.length > 0 &&
    props.scenes[0].scene_type === "hook_split" &&
    frame < props.scenes[0].durationInFrames;

  return (
    <AbsoluteFill style={{ fontFamily, backgroundColor: theme.bgBase }}>
      {needsGrid ? (
        <BackgroundGrid accentColor={theme.accentPrimary} hookStyle={props.hookStyle} theme={theme} />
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
        const isLast = idx === props.scenes.length - 1;

        return (
          <Sequence
            key={`${scene.scene_type}-${idx}`}
            name={`${idx + 1}-${scene.scene_type}`}
            from={scene.startFrame}
            durationInFrames={scene.durationInFrames}
          >
            {scene.audioFile ? <Audio src={staticFile(scene.audioFile)} volume={1} /> : null}
            {scene.sfx ? (
              <Audio src={staticFile(`sfx/${scene.sfx}.wav`)} volume={idx === 0 ? 0.48 : 0.35} />
            ) : null}

            {beatSfx.map((b, bIdx) => (
              <Sequence key={`beat-${idx}-${bIdx}`} from={b.frame} durationInFrames={18}>
                <Audio src={staticFile(b.file)} volume={b.vol} />
              </Sequence>
            ))}

            <SceneStage
              sceneIndex={idx}
              isLast={isLast}
              durationInFrames={scene.durationInFrames}
              accentColor={theme.accentPrimary}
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
              />
              <SceneBody scene={scene} accentColor={theme.accentPrimary} theme={theme} />
            </SceneStage>

            <SafeCaptions captions={scene.captions} accentColor={theme.accentPrimary} theme={theme} />
          </Sequence>
        );
      })}

      <ProgressBar
        accentColor={theme.accentPrimary}
        seriesBadge={props.seriesBadge}
        theme={theme}
        hideSeriesBadge={hideSeriesBadge}
      />
    </AbsoluteFill>
  );
};
