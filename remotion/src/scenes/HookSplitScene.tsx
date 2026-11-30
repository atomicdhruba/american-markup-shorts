import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
};

export const HookSplitScene: React.FC<Props> = ({ data, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const kicker = String(data.kicker ?? "TECH BREAKDOWN");
  const headline = String(data.headline ?? "");
  const leftLabel = String(data.left_label ?? "Before");
  const leftValue = String(data.left_value ?? "Slow");
  const rightLabel = String(data.right_label ?? "After");
  const rightValue = String(data.right_value ?? "Fast");

  // Frame 0 starts visually crisp (0.94 -> 1.0) so scroll-stoppers never see a blank frame
  const headlineScale = interpolate(frame, [0, 12], [0.94, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  const leftSlide = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 180 },
  });
  const rightSlide = spring({
    frame: Math.max(0, frame - 6),
    fps,
    config: { damping: 16, stiffness: 180 },
  });

  return (
    <AbsoluteFill
      style={{
        padding: "240px 140px 580px 72px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 36,
      }}
    >
      <div
        style={{
          alignSelf: "flex-start",
          padding: "10px 22px",
          borderRadius: 10,
          backgroundColor: `${accentColor}22`,
          border: `2px solid ${accentColor}`,
          color: accentColor,
          fontSize: 28,
          fontWeight: 700,
          letterSpacing: "0.08em",
        }}
      >
        {kicker.toUpperCase()}
      </div>

      <h1
        style={{
          margin: 0,
          fontSize: 84,
          lineHeight: 1.05,
          fontWeight: 700,
          color: "#F8FAFC",
          scale: String(headlineScale),
          transformOrigin: "left center",
        }}
      >
        {headline}
      </h1>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 24,
          marginTop: 12,
        }}
      >
        {/* Left contrasting card */}
        <div
          style={{
            padding: "34px 26px",
            borderRadius: 24,
            backgroundColor: "rgba(30, 41, 59, 0.85)",
            border: "2px solid rgba(148, 163, 184, 0.25)",
            display: "flex",
            flexDirection: "column",
            gap: 14,
            translate: `${(1 - leftSlide) * -50}px 0px`,
            opacity: interpolate(leftSlide, [0, 1], [0.5, 1]),
          }}
        >
          <span style={{ fontSize: 28, fontWeight: 600, color: "#94A3B8" }}>
            {leftLabel}
          </span>
          <span style={{ fontSize: 64, fontWeight: 800, color: "#E2E8F0" }}>
            {leftValue}
          </span>
        </div>

        {/* Right highlighted winner card */}
        <div
          style={{
            padding: "34px 26px",
            borderRadius: 24,
            backgroundColor: `${accentColor}20`,
            border: `3px solid ${accentColor}`,
            display: "flex",
            flexDirection: "column",
            gap: 14,
            translate: `${(1 - rightSlide) * 50}px 0px`,
            opacity: interpolate(rightSlide, [0, 1], [0.4, 1]),
          }}
        >
          <span style={{ fontSize: 28, fontWeight: 700, color: accentColor }}>
            {rightLabel}
          </span>
          <span style={{ fontSize: 64, fontWeight: 800, color: "#FFFFFF" }}>
            {rightValue}
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};
