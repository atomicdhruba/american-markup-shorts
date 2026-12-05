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

type MediaKind = "video" | "image" | "none";

type Props = {
  readonly mediaFile?: string;
  readonly mediaType?: MediaKind;
  readonly mediaFileAlt?: string;
  readonly mediaTypeAlt?: MediaKind;
  readonly accentColor: string;
  readonly sceneIndex: number;
  readonly durationInFrames: number;
};

const BackdropLayer: React.FC<{
  readonly mediaFile: string;
  readonly mediaType: MediaKind;
  readonly sceneIndex: number;
  readonly segmentDuration: number;
  readonly isSecondCut?: boolean;
}> = ({ mediaFile, mediaType, sceneIndex, segmentDuration, isSecondCut = false }) => {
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
        filter: "brightness(0.68) contrast(1.10) saturate(1.04)",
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
}) => {
  const hasPrimary = Boolean(mediaFile) && mediaType !== "none";
  if (!hasPrimary || !mediaFile) {
    return null;
  }

  const hasAlt =
    Boolean(mediaFileAlt) && mediaTypeAlt !== "none" && durationInFrames >= 72;
  const splitFrame = hasAlt ? Math.floor(durationInFrames / 2) : durationInFrames;

  return (
    <AbsoluteFill style={{ overflow: "hidden", backgroundColor: "#060913" }}>
      {hasAlt && mediaFileAlt ? (
        <>
          <Sequence durationInFrames={splitFrame}>
            <BackdropLayer
              mediaFile={mediaFile}
              mediaType={mediaType}
              sceneIndex={sceneIndex}
              segmentDuration={splitFrame}
            />
          </Sequence>
          <Sequence from={splitFrame} durationInFrames={durationInFrames - splitFrame}>
            <BackdropLayer
              mediaFile={mediaFileAlt}
              mediaType={mediaTypeAlt}
              sceneIndex={sceneIndex}
              segmentDuration={durationInFrames - splitFrame}
              isSecondCut
            />
          </Sequence>
        </>
      ) : (
        <BackdropLayer
          mediaFile={mediaFile}
          mediaType={mediaType}
          sceneIndex={sceneIndex}
          segmentDuration={durationInFrames}
        />
      )}

      {/* Editorial contrast scrim so graphics & captions always pop over any footage */}
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(180deg, rgba(6,9,19,0.65) 0%, rgba(6,9,19,0.18) 28%, rgba(6,9,19,0.28) 58%, rgba(6,9,19,0.86) 100%)",
        }}
      />

      {/* Subtle accent edge glow */}
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 50% 35%, ${accentColor}1C 0%, transparent 65%)`,
        }}
      />
    </AbsoluteFill>
  );
};
