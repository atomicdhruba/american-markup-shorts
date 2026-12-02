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
  const vsPop = spring({
    frame: Math.max(0, frame - 10),
    fps,
    config: { damping: 12, stiffness: 260 },
  });
  const winnerPulse =
    frame >= 26
      ? 1 + 0.025 * Math.sin(((frame - 26) / fps) * Math.PI * 1.4)
      : 1;

  return (
    <AbsoluteFill
      style={{
        padding: "185px 135px 460px 64px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 32,
      }}
    >
      <div
        style={{
          alignSelf: "flex-start",
          padding: "10px 22px",
          borderRadius: 10,
          backgroundColor: accentColor,
          color: "#060913",
          fontSize: 26,
          fontWeight: 800,
          letterSpacing: "0.08em",
          boxShadow: "0 10px 26px rgba(0, 0, 0, 0.45)",
        }}
      >
        {kicker.toUpperCase()}
      </div>

      <h1
        style={{
          margin: 0,
          fontSize: 82,
          lineHeight: 1.04,
          fontWeight: 800,
          color: "#FFFFFF",
          textShadow: "0 8px 28px rgba(0, 0, 0, 0.85)",
          scale: String(headlineScale),
          transformOrigin: "left center",
        }}
      >
        {headline}
      </h1>

      <div
        style={{
          position: "relative",
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 22,
          marginTop: 8,
        }}
      >
        {/* Left contrasting frosted card */}
        <div
          style={{
            padding: "30px 24px",
            borderRadius: 24,
            backgroundColor: "rgba(8, 12, 22, 0.74)",
            backdropFilter: "blur(14px)",
            border: "2px solid rgba(255, 255, 255, 0.16)",
            boxShadow: "0 18px 40px rgba(0, 0, 0, 0.45)",
            display: "flex",
            flexDirection: "column",
            gap: 12,
            translate: `${(1 - leftSlide) * -50}px 0px`,
            opacity: interpolate(leftSlide, [0, 1], [0.5, 1]),
          }}
        >
          <span style={{ fontSize: 26, fontWeight: 700, color: "#CBD5E1" }}>
            {leftLabel}
          </span>
          <span style={{ fontSize: 54, fontWeight: 800, color: "#F8FAFC" }}>
            {leftValue}
          </span>
        </div>

        {/* Right highlighted winner card */}
        <div
          style={{
            padding: "30px 24px",
            borderRadius: 24,
            backgroundColor: "rgba(8, 12, 22, 0.80)",
            backdropFilter: "blur(14px)",
            border: `3px solid ${accentColor}`,
            boxShadow: `0 18px 44px rgba(0, 0, 0, 0.55), 0 0 32px ${accentColor}30`,
            display: "flex",
            flexDirection: "column",
            gap: 12,
            translate: `${(1 - rightSlide) * 50}px 0px`,
            opacity: interpolate(rightSlide, [0, 1], [0.4, 1]),
            scale: String(winnerPulse),
          }}
        >
          <span style={{ fontSize: 26, fontWeight: 800, color: accentColor }}>
            {rightLabel}
          </span>
          <span style={{ fontSize: 54, fontWeight: 800, color: "#FFFFFF" }}>
            {rightValue}
          </span>
        </div>

        {/* Center VS tension badge */}
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            transform: `translate(-50%, -50%) scale(${interpolate(vsPop, [0, 1], [0.4, 1])})`,
            width: 56,
            height: 56,
            borderRadius: "50%",
            backgroundColor: "#060913",
            border: `2px solid ${accentColor}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 22,
            fontWeight: 800,
            color: accentColor,
            opacity: frame >= 10 ? 1 : 0,
            boxShadow: "0 8px 20px rgba(0, 0, 0, 0.65)",
          }}
        >
          VS
        </div>
      </div>
    </AbsoluteFill>
  );
};
