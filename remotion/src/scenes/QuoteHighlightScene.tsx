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
        padding: "185px 135px 460px 64px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 28,
      }}
    >
      <div
        style={{
          padding: "44px 36px",
          borderRadius: 22,
          backgroundColor: "#FAF8F2",
          border: `3px solid ${accentColor}`,
          boxShadow: "0 28px 70px rgba(0, 0, 0, 0.72)",
          display: "flex",
          flexDirection: "column",
          gap: 24,
          transform: `rotate(0.7deg) scale(${interpolate(cardSpring, [0, 1], [0.92, 1])})`,
        }}
      >
        {/* Giant quote mark */}
        <span
          style={{
            fontSize: 150,
            lineHeight: 0.6,
            fontWeight: 900,
            color: "#0F172A",
            opacity: quoteMarkReveal * 0.22,
            userSelect: "none",
          }}
        >
          "
        </span>

        {/* Quote text */}
        <p
          style={{
            margin: "-36px 0 0 0",
            fontSize: 50,
            lineHeight: 1.2,
            fontWeight: 800,
            color: "#0F172A",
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
                width: 44,
                height: 5,
                borderRadius: 2,
                backgroundColor: "#E11D48",
              }}
            />
            <span
              style={{
                fontSize: 30,
                fontWeight: 800,
                color: "#0F172A",
              }}
            >
              {attribution}
            </span>
          </div>
        ) : null}
      </div>

      {/* Context line below card */}
      {context ? (
        <div
          style={{
            padding: "14px 20px",
            borderRadius: 14,
            backgroundColor: "rgba(8, 12, 22, 0.76)",
            backdropFilter: "blur(12px)",
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: 32,
              fontWeight: 600,
              color: "#E2E8F0",
              lineHeight: 1.3,
            }}
          >
            {context}
          </p>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
