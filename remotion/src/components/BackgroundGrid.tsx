import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";

type Props = {
  readonly accentColor: string;
};

export const BackgroundGrid: React.FC<Props> = ({ accentColor }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  const shiftY = interpolate(frame, [0, durationInFrames], [0, -72], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const pulseOpacity = interpolate(
    Math.sin((frame / 30) * Math.PI * 0.6),
    [-1, 1],
    [0.14, 0.26]
  );

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#060913",
        overflow: "hidden",
      }}
    >
      {/* Subtle drifting architectural grid */}
      <div
        style={{
          position: "absolute",
          inset: "-120px",
          backgroundImage:
            "linear-gradient(to right, rgba(148, 163, 184, 0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.08) 1px, transparent 1px)",
          backgroundSize: "72px 72px",
          translate: `0px ${shiftY}px`,
        }}
      />

      {/* Ambient top radial glow */}
      <div
        style={{
          position: "absolute",
          top: -220,
          left: "50%",
          width: 920,
          height: 920,
          marginLeft: -460,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${accentColor} 0%, transparent 68%)`,
          opacity: pulseOpacity,
        }}
      />

      {/* Bottom vignette so captions always pop */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(180deg, rgba(6,9,19,0.55) 0%, rgba(6,9,19,0.10) 35%, rgba(6,9,19,0.72) 78%, rgba(6,9,19,0.95) 100%)",
        }}
      />
    </AbsoluteFill>
  );
};
