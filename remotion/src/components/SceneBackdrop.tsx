import React from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  staticFile,
  useCurrentFrame,
} from "remotion";
import type { VisualTheme } from "../themes";

type MediaKind = "video" | "image" | "none";

type Props = {
  readonly mediaFile?: string;
  readonly mediaType?: MediaKind;
  readonly mediaFileAlt?: string;
  readonly mediaTypeAlt?: MediaKind;
  readonly accentColor: string;
  readonly sceneIndex: number;
  readonly durationInFrames: number;
  readonly theme?: VisualTheme;
};

const BackdropLayer: React.FC<{
  readonly mediaFile: string;
  readonly mediaType: MediaKind;
  readonly sceneIndex: number;
  readonly segmentDuration: number;
  readonly isSecondCut?: boolean;
  readonly isLight?: boolean;
}> = ({
  mediaFile,
  mediaType,
  sceneIndex,
  segmentDuration,
  isSecondCut = false,
  isLight = false,
}) => {
  const frame = useCurrentFrame();
  const baseStart = isSecondCut ? 1.07 : 1.02;
  const cutPunch = isSecondCut
    ? interpolate(frame, [0, 4], [1.07, 1.03], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : baseStart;
  const zoom = interpolate(frame, [0, Math.max(1, segmentDuration)], [cutPunch, 1.11], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const panDir = (sceneIndex + (isSecondCut ? 1 : 0)) % 2 === 0 ? 1 : -1;
  const panX = interpolate(frame, [0, Math.max(1, segmentDuration)], [0, 18 * panDir], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const resolvedSrc = staticFile(mediaFile);

  return (
    <AbsoluteFill
      style={{
        filter: isLight
          ? "grayscale(85%) brightness(1.08) contrast(0.95)"
          : "brightness(0.76) contrast(1.18) saturate(1.16)",
        transform: `scale(${zoom}) translateX(${mediaType === "image" ? panX : 0}px)`,
      }}
    >
      {mediaType === "video" ? (
        <OffthreadVideo
          src={resolvedSrc}
          muted
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        <Img
          src={resolvedSrc}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      )}
    </AbsoluteFill>
  );
};

export const SceneBackdrop: React.FC<Props> = ({
  mediaFile,
  mediaType = "none",
  mediaFileAlt,
  mediaTypeAlt = "none",
  accentColor,
  sceneIndex,
  durationInFrames,
  theme,
}) => {
  const hasPrimary = Boolean(mediaFile) && mediaType !== "none";
  if (!hasPrimary || !mediaFile) {
    return null;
  }

  const hasAlt =
    Boolean(mediaFileAlt) && mediaTypeAlt !== "none" && durationInFrames >= 72;
  const splitFrame = hasAlt ? Math.floor(durationInFrames / 2) : durationInFrames;

  return (
    <AbsoluteFill style={{ overflow: "hidden", backgroundColor: theme?.bgBase ?? "#040711" }}>
      {hasAlt && mediaFileAlt ? (
        <>
          <Sequence durationInFrames={splitFrame}>
            <BackdropLayer
              mediaFile={mediaFile}
              mediaType={mediaType}
              sceneIndex={sceneIndex}
              segmentDuration={splitFrame}
              isLight={theme?.isLight}
            />
          </Sequence>
          <Sequence from={splitFrame} durationInFrames={durationInFrames - splitFrame}>
            <BackdropLayer
              mediaFile={mediaFileAlt}
              mediaType={mediaTypeAlt}
              sceneIndex={sceneIndex}
              segmentDuration={durationInFrames - splitFrame}
              isSecondCut
              isLight={theme?.isLight}
            />
          </Sequence>
        </>
      ) : (
        <BackdropLayer
          mediaFile={mediaFile}
          mediaType={mediaType}
          sceneIndex={sceneIndex}
          segmentDuration={durationInFrames}
          isLight={theme?.isLight}
        />
      )}

      {/* Editorial contrast scrim + radial lens vignette */}
      <AbsoluteFill
        style={{
          background:
            theme?.scrimGradient ??
            "radial-gradient(circle at 50% 44%, transparent 32%, rgba(4,7,17,0.68) 100%), linear-gradient(180deg, rgba(4,7,17,0.66) 0%, rgba(4,7,17,0.14) 30%, rgba(4,7,17,0.28) 58%, rgba(4,7,17,0.88) 100%)",
        }}
      />

      {/* Accent atmospheric edge glow */}
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 50% 34%, ${theme?.glowPrimary ?? accentColor}24 0%, transparent 62%)`,
        }}
      />
    </AbsoluteFill>
  );
};
