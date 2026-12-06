import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";

type Props = {
  readonly accentColor: string;
  readonly hookStyle?: string;
};

export const BackgroundGrid: React.FC<Props> = ({ accentColor, hookStyle }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  const shiftY = interpolate(frame, [0, Math.max(1, durationInFrames)], [0, -96], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const gridScale = interpolate(frame, [0, Math.max(1, durationInFrames)], [1, 1.055], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const pulseOpacity = interpolate(
    Math.sin((frame / 30) * Math.PI * 0.65),
    [-1, 1],
    [0.18, 0.34]
  );

  // Subtle horizontal telemetry scan beam moving down canvas
  const scanTopPct = ((frame * 0.55) % 130) - 15;

  const secondaryGlowColor =
    hookStyle === "costly_mistake" || hookStyle === "shock_metric"
      ? "#FF2A4B"
      : accentColor;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#040711",
        overflow: "hidden",
      }}
    >
      {/* Drifting precision financial blueprint grid */}
      <div
        style={{
          position: "absolute",
          inset: "-160px",
          backgroundImage:
            "linear-gradient(to right, rgba(148, 163, 184, 0.085) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.085) 1px, transparent 1px)",
          backgroundSize: "72px 72px",
          transform: `translateY(${shiftY}px) scale(${gridScale})`,
        }}
      />

      {/* Micro coordinate dot matrix */}
      <div
        style={{
          position: "absolute",
          inset: "-80px",
          backgroundImage: "radial-gradient(rgba(255, 255, 255, 0.09) 1.2px, transparent 1.2px)",
          backgroundSize: "36px 36px",
          transform: `translateY(${shiftY * 0.5}px)`,
        }}
      />

      {/* Ambient top spotlight halo */}
      <div
        style={{
          position: "absolute",
          top: -240,
          left: "50%",
          width: 980,
          height: 980,
          marginLeft: -490,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${accentColor} 0%, transparent 66%)`,
          opacity: pulseOpacity,
        }}
      />

      {/* Secondary asymmetric tension glow */}
      <div
        style={{
          position: "absolute",
          bottom: -300,
          right: -160,
          width: 780,
          height: 780,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${secondaryGlowColor} 0%, transparent 68%)`,
          opacity: pulseOpacity * 0.72,
        }}
      />

      {/* Telemetry scan hairline */}
      <div
        style={{
          position: "absolute",
          top: `${scanTopPct}%`,
          left: 0,
          right: 0,
          height: 2,
          background: `linear-gradient(90deg, transparent 0%, ${accentColor}44 50%, transparent 100%)`,
          opacity: 0.7,
        }}
      />

      {/* Cinema edge & bottom vignette */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(circle at 50% 42%, transparent 40%, rgba(2, 4, 12, 0.78) 100%), linear-gradient(180deg, rgba(4,7,17,0.6) 0%, rgba(4,7,17,0.08) 34%, rgba(4,7,17,0.74) 80%, rgba(4,7,17,0.96) 100%)",
        }}
      />
    </AbsoluteFill>
  );
};
