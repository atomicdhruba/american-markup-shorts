import React from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  OffthreadVideo,
  staticFile,
  useCurrentFrame,
} from "remotion";

type Props = {
  readonly mediaFile?: string;
  readonly mediaType?: "video" | "image" | "none";
  readonly accentColor: string;
  readonly sceneIndex: number;
  readonly durationInFrames: number;
};

export const SceneBackdrop: React.FC<Props> = ({
  mediaFile,
  mediaType = "none",
  accentColor,
  sceneIndex,
  durationInFrames,
}) => {
  const frame = useCurrentFrame();
  const hasMedia = Boolean(mediaFile) && mediaType !== "none";

  const zoom = interpolate(frame, [0, Math.max(1, durationInFrames)], [1.02, 1.11], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const panDir = sceneIndex % 2 === 0 ? 1 : -1;
  const panX = interpolate(frame, [0, Math.max(1, durationInFrames)], [0, 18 * panDir], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  if (!hasMedia || !mediaFile) {
    return null;
  }

  const resolvedSrc = staticFile(mediaFile);

  return (
    <AbsoluteFill style={{ overflow: "hidden", backgroundColor: "#060913" }}>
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
