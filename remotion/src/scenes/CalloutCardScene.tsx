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
        padding: "240px 140px 580px 72px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 28,
      }}
    >
      <div
        style={{
          padding: "44px 36px",
          borderRadius: 32,
          backgroundColor: "rgba(15, 23, 42, 0.92)",
          border: `2px solid ${accentColor}77`,
          display: "flex",
          flexDirection: "column",
          gap: 26,
          scale: String(interpolate(cardSpring, [0, 1], [0.93, 1])),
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
            fontWeight: 700,
            letterSpacing: "0.08em",
          }}
        >
          {badge.toUpperCase()}
        </span>

        <h2
          style={{
            margin: 0,
            fontSize: 64,
            lineHeight: 1.12,
            fontWeight: 700,
            color: "#F8FAFC",
          }}
        >
          {headline}
        </h2>

        <div style={{ position: "relative", alignSelf: "flex-start", padding: "10px 18px" }}>
          <div
            style={{
              position: "absolute",
              inset: 0,
              width: `${sweepPct}%`,
              borderRadius: 14,
              backgroundColor: `${accentColor}33`,
              borderLeft: `6px solid ${accentColor}`,
            }}
          />
          <span
            style={{
              position: "relative",
              fontSize: 46,
              fontWeight: 700,
              color: accentColor,
            }}
          >
            {highlightPhrase}
          </span>
        </div>

        <p
          style={{
            margin: 0,
            fontSize: 38,
            lineHeight: 1.3,
            fontWeight: 500,
            color: "#CBD5E1",
          }}
        >
          {subtext}
        </p>
      </div>
    </AbsoluteFill>
  );
};
