import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
};

export const LoopCloserScene: React.FC<Props> = ({ data, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const label = String(data.takeaway_label ?? "THE TAKEAWAY");
  const headline = String(data.payoff_headline ?? "");
  const loopPrompt = String(data.loop_prompt ?? "FOLLOW THE MONEY ->");

  const pop = spring({
    frame,
    fps,
    config: { damping: 15, stiffness: 180 },
  });

  const underlinePct = interpolate(frame, [8, 28], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const pulseX = interpolate(Math.sin((frame / fps) * Math.PI * 2.5), [-1, 1], [0, 12]);

  return (
    <AbsoluteFill
      style={{
        padding: "185px 135px 460px 64px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 28,
      }}
    >
      <span
        style={{
          alignSelf: "flex-start",
          padding: "8px 18px",
          borderRadius: 10,
          backgroundColor: accentColor,
          color: "#060913",
          fontSize: 26,
          fontWeight: 800,
          letterSpacing: "0.08em",
        }}
      >
        {label.toUpperCase()}
      </span>

      <h2
        style={{
          margin: 0,
          fontSize: 78,
          lineHeight: 1.06,
          fontWeight: 800,
          color: "#FFFFFF",
          textShadow: "0 10px 30px rgba(0, 0, 0, 0.9)",
          scale: String(interpolate(pop, [0, 1], [0.92, 1])),
          transformOrigin: "left center",
        }}
      >
        {headline}
      </h2>

      <div
        style={{
          width: `${underlinePct}%`,
          maxWidth: 340,
          height: 8,
          borderRadius: 99,
          backgroundColor: accentColor,
        }}
      />

      <div
        style={{
          alignSelf: "flex-start",
          display: "inline-flex",
          alignItems: "center",
          gap: 14,
          padding: "14px 24px",
          borderRadius: 999,
          backgroundColor: "rgba(8, 12, 22, 0.78)",
          backdropFilter: "blur(12px)",
          border: `2px solid ${accentColor}`,
          color: "#F8FAFC",
          fontSize: 28,
          fontWeight: 800,
          letterSpacing: "0.06em",
          translate: `${pulseX}px 0px`,
        }}
      >
        <span style={{ color: accentColor }}>{loopPrompt.toUpperCase()}</span>
      </div>
    </AbsoluteFill>
  );
};
