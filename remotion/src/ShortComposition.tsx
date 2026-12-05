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

const { fontFamily } = loadFont("normal", {
  weights: ["500", "700"],
  subsets: ["latin"],
});

const SceneStage: React.FC<{
  readonly sceneIndex: number;
  readonly isLast: boolean;
  readonly durationInFrames: number;
  readonly children: React.ReactNode;
}> = ({ sceneIndex, isLast, durationInFrames, children }) => {
  const frame = useCurrentFrame();

  // Keep Frame 0 of Scene 0 100% sharp as a scroll-stopper thumbnail
  const enterProgress =
    sceneIndex === 0
      ? 1
      : interpolate(frame, [0, 8], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.bezier(0.16, 1, 0.3, 1),
        });

  const exitProgress =
    !isLast && durationInFrames > 14
      ? interpolate(frame, [durationInFrames - 4, durationInFrames], [1, 0.9], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;

  // Snappy cut punch-in (1.11 -> 1.0) plus continuous slow forward camera push
  const punchScale =
    sceneIndex === 0 ? 1 : interpolate(enterProgress, [0, 1], [1.11, 1]);
  const driftScale = interpolate(
    frame,
    [0, Math.max(1, durationInFrames - 1)],
    [1, 1.032],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    }
  );
  const cutFlashOpacity =
    sceneIndex > 0 && frame < 4
      ? interpolate(frame, [0, 4], [0.22, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 0;

  const enterTranslateY = sceneIndex % 2 === 1 ? (1 - enterProgress) * 14 : 0;
  const enterTranslateX = sceneIndex > 0 && sceneIndex % 2 === 0 ? (1 - enterProgress) * 16 : 0;

  return (
    <AbsoluteFill
      style={{
        opacity: enterProgress * exitProgress,
        transform: `translate(${enterTranslateX}px, ${enterTranslateY}px) scale(${punchScale * driftScale})`,
      }}
    >
      {children}
      {cutFlashOpacity > 0 ? (
        <AbsoluteFill
          style={{
            backgroundColor: "#FFFFFF",
            opacity: cutFlashOpacity,
            pointerEvents: "none",
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};

export const ShortComposition: React.FC<ShortProps> = (props) => {
  return (
    <AbsoluteFill style={{ fontFamily, backgroundColor: "#060913" }}>
      <BackgroundGrid accentColor={props.accentColor} hookStyle={props.hookStyle} />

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
              <Audio src={staticFile(`sfx/${scene.sfx}.wav`)} volume={0.35} />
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
            >
              <SceneBackdrop
                mediaFile={scene.mediaFile}
                mediaType={scene.mediaType}
                mediaFileAlt={scene.mediaFileAlt}
                mediaTypeAlt={scene.mediaTypeAlt}
                accentColor={props.accentColor}
                sceneIndex={idx}
                durationInFrames={scene.durationInFrames}
              />
              <SceneBody scene={scene} accentColor={props.accentColor} />
            </SceneStage>

            <SafeCaptions captions={scene.captions} accentColor={props.accentColor} />
          </Sequence>
        );
      })}

      <ProgressBar accentColor={props.accentColor} seriesBadge={props.seriesBadge} />
    </AbsoluteFill>
  );
};
