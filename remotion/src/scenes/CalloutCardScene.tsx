import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
};

export const CalloutCardScene: React.FC<Props> = ({ data, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const badge = String(data.badge ?? "THE INSIGHT");
  const headline = String(data.headline ?? "");
  const highlightPhrase = String(data.highlight_phrase ?? "");
  const subtext = String(data.subtext ?? "");

  const cardSpring = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 170 },
  });
  const sweepPct = interpolate(frame, [6, 26], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });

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
      <div
        style={{
          padding: "42px 36px",
          borderRadius: 22,
          backgroundColor: "#FAF8F2",
          border: `3px solid ${accentColor}`,
          boxShadow: "0 28px 70px rgba(0, 0, 0, 0.72)",
          display: "flex",
          flexDirection: "column",
          gap: 22,
          transform: `rotate(-0.8deg) scale(${interpolate(cardSpring, [0, 1], [0.93, 1])})`,
        }}
      >
        <span
          style={{
            alignSelf: "flex-start",
            padding: "8px 18px",
            borderRadius: 8,
            backgroundColor: "#0F172A",
            color: accentColor,
            fontSize: 24,
            fontWeight: 800,
            letterSpacing: "0.08em",
          }}
        >
          {badge.toUpperCase()}
        </span>

        <h2
          style={{
            margin: 0,
            fontSize: 60,
            lineHeight: 1.1,
            fontWeight: 800,
            color: "#0F172A",
          }}
        >
          {headline}
        </h2>

        <div style={{ position: "relative", alignSelf: "flex-start", padding: "8px 16px" }}>
          <div
            style={{
              position: "absolute",
              inset: 0,
              width: `${sweepPct}%`,
              borderRadius: 10,
              backgroundColor: "#FEF08A",
              borderLeft: "6px solid #E11D48",
            }}
          />
          <span
            style={{
              position: "relative",
              fontSize: 44,
              fontWeight: 800,
              color: "#0F172A",
            }}
          >
            {highlightPhrase}
          </span>
        </div>

        <p
          style={{
            margin: 0,
            fontSize: 36,
            lineHeight: 1.3,
            fontWeight: 600,
            color: "#334155",
          }}
        >
          {subtext}
        </p>
      </div>
    </AbsoluteFill>
  );
};
