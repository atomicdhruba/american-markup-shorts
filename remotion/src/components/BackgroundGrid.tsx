import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { VisualTheme } from "../themes";

type Props = {
  readonly accentColor: string;
  readonly hookStyle?: string;
  readonly theme?: VisualTheme;
};

export const BackgroundGrid: React.FC<Props> = ({ accentColor, hookStyle, theme }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  const shiftY = interpolate(frame, [0, Math.max(1, durationInFrames)], [0, -96], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const gridScale = interpolate(frame, [0, Math.max(1, durationInFrames)], [1, 1.045], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const pulseOpacity = interpolate(
    Math.sin((frame / 30) * Math.PI * 0.65),
    [-1, 1],
    [0.16, 0.32]
  );
  const scanTopPct = ((frame * 0.55) % 130) - 15;

  const bgBase = theme?.bgBase ?? "#040711";
  const bgGradient = theme?.bgGradient ?? "linear-gradient(160deg, #091126 0%, #03060E 100%)";
  const gridCol = theme?.gridLineColor ?? "rgba(148, 163, 184, 0.085)";
  const dotCol = theme?.dotColor ?? "rgba(255, 255, 255, 0.09)";
  const scanCol = theme?.scanColor ?? `${accentColor}66`;
  const glow1 = theme?.glowPrimary ?? accentColor;
  const glow2 =
    theme?.glowSecondary ??
    (hookStyle === "costly_mistake" || hookStyle === "shock_metric" ? "#FF2A4B" : accentColor);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: bgBase,
        backgroundImage: bgGradient,
        overflow: "hidden",
      }}
    >
      {/* Editorial ruled grid / technical ledger lines */}
      <div
        style={{
          position: "absolute",
          inset: "-160px",
          backgroundImage: `linear-gradient(to right, ${gridCol} 1px, transparent 1px), linear-gradient(to bottom, ${gridCol} 1px, transparent 1px)`,
          backgroundSize: theme?.decorStyle === "paper_ruled" ? "84px 48px" : "72px 72px",
          transform: `translateY(${shiftY}px) scale(${gridScale})`,
        }}
      />

      <div
        style={{
          position: "absolute",
          inset: "-80px",
          backgroundImage: `radial-gradient(${dotCol} 1.3px, transparent 1.3px)`,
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
          background: `radial-gradient(circle, ${glow1} 0%, transparent 66%)`,
          opacity: theme?.isLight ? pulseOpacity * 0.55 : pulseOpacity,
        }}
      />

      {/* Secondary lower tension wash */}
      <div
        style={{
          position: "absolute",
          bottom: -300,
          right: -160,
          width: 780,
          height: 780,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${glow2} 0%, transparent 68%)`,
          opacity: theme?.isLight ? pulseOpacity * 0.35 : pulseOpacity * 0.72,
        }}
      />

      {/* Telemetry / reading scan rule */}
      <div
        style={{
          position: "absolute",
          top: `${scanTopPct}%`,
          left: 0,
          right: 0,
          height: 2,
          background: `linear-gradient(90deg, transparent 0%, ${scanCol} 50%, transparent 100%)`,
          opacity: 0.75,
        }}
      />

      {/* Subtle framing edge vignette (gentle cream frame on light paper vs deep vignette on dark themes) */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: theme?.isLight
            ? "radial-gradient(circle at 50% 45%, transparent 52%, rgba(214, 200, 174, 0.45) 100%)"
            : "radial-gradient(circle at 50% 42%, transparent 40%, rgba(2, 4, 12, 0.76) 100%), linear-gradient(180deg, rgba(4,7,17,0.55) 0%, rgba(4,7,17,0.08) 34%, rgba(4,7,17,0.72) 80%, rgba(4,7,17,0.95) 100%)",
        }}
      />
    </AbsoluteFill>
  );
};
