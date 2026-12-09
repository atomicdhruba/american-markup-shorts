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

  const filterCss =
    sceneIndex === 0
      ? isLight
        ? "brightness(1.07) contrast(1.1) saturate(0.96)"
        : "brightness(1.1) contrast(1.18) saturate(1.26)"
      : isLight
        ? "brightness(1.04) contrast(1.06) saturate(0.92)"
        : "brightness(0.98) contrast(1.12) saturate(1.18)";

  return (
    <AbsoluteFill
      style={{
        filter: filterCss,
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

      {/* Editorial contrast scrim + radial lens vignette (lighter on Scene 0 for instant scroll-stop pop) */}
      <AbsoluteFill
        style={{
          opacity: sceneIndex === 0 ? 0.58 : 1,
          background:
            theme?.scrimGradient ??
            "linear-gradient(180deg, rgba(4,7,17,0.22) 0%, transparent 25%, transparent 72%, rgba(4,7,17,0.42) 100%)",
        }}
      />

      {/* Accent atmospheric edge glow */}
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 50% 34%, ${theme?.glowPrimary ?? accentColor}12 0%, transparent 62%)`,
        }}
      />
    </AbsoluteFill>
  );
};
