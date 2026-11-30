import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
};

export const QuoteHighlightScene: React.FC<Props> = ({ data, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const quote = String(data.quote ?? "");
  const attribution = String(data.attribution ?? "");
  const context = String(data.context ?? "");

  const cardSpring = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 160 },
  });

  const quoteMarkReveal = interpolate(frame, [0, 14], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });

  return (
    <AbsoluteFill
      style={{
        padding: "240px 72px 580px 72px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 32,
      }}
    >
      <div
        style={{
          padding: "48px 40px",
          borderRadius: 32,
          backgroundColor: "rgba(15, 23, 42, 0.92)",
          border: `2px solid ${accentColor}55`,
          display: "flex",
          flexDirection: "column",
          gap: 28,
          scale: String(interpolate(cardSpring, [0, 1], [0.92, 1])),
        }}
      >
        {/* Giant quote mark */}
        <span
          style={{
            fontSize: 160,
            lineHeight: 0.6,
            fontWeight: 900,
            color: accentColor,
            opacity: quoteMarkReveal * 0.35,
            userSelect: "none",
          }}
        >
          "
        </span>

        {/* Quote text */}
        <p
          style={{
            margin: "-40px 0 0 0",
            fontSize: 52,
            lineHeight: 1.22,
            fontWeight: 700,
            color: "#F8FAFC",
            fontStyle: "italic",
          }}
        >
          {quote}
        </p>

        {/* Attribution */}
        {attribution ? (
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div
              style={{
                width: 48,
                height: 4,
                borderRadius: 2,
                backgroundColor: accentColor,
              }}
            />
            <span
              style={{
                fontSize: 32,
                fontWeight: 700,
                color: accentColor,
              }}
            >
              {attribution}
            </span>
          </div>
        ) : null}
      </div>

      {/* Context line below card */}
      {context ? (
        <p
          style={{
            margin: 0,
            fontSize: 34,
            fontWeight: 500,
            color: "#94A3B8",
            lineHeight: 1.3,
          }}
        >
          {context}
        </p>
      ) : null}
    </AbsoluteFill>
  );
};
