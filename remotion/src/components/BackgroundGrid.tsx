import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";

type Props = {
  readonly accentColor: string;
  readonly hookStyle?: string;
};

export const BackgroundGrid: React.FC<Props> = ({ accentColor, hookStyle }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  const shiftY = interpolate(frame, [0, durationInFrames], [0, -84], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const gridScale = interpolate(frame, [0, durationInFrames], [1, 1.045], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const pulseOpacity = interpolate(
    Math.sin((frame / 30) * Math.PI * 0.6),
    [-1, 1],
    [0.16, 0.28]
  );

  const secondaryGlowColor =
    hookStyle === "costly_mistake" || hookStyle === "shock_metric"
      ? "#F43F5E"
      : accentColor;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#060913",
        overflow: "hidden",
      }}
    >
      {/* Subtle drifting architectural grid with slow camera drift */}
      <div
        style={{
          position: "absolute",
          inset: "-140px",
          backgroundImage:
            "linear-gradient(to right, rgba(148, 163, 184, 0.085) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.085) 1px, transparent 1px)",
          backgroundSize: "72px 72px",
          transform: `translateY(${shiftY}px) scale(${gridScale})`,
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

      {/* Secondary lower mood glow */}
      <div
        style={{
          position: "absolute",
          bottom: -320,
          right: -180,
          width: 720,
          height: 720,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${secondaryGlowColor} 0%, transparent 70%)`,
          opacity: pulseOpacity * 0.65,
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
