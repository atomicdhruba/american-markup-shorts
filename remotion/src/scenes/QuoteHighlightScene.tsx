import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { ObsidianCard, SCENE_PADDING } from "../components/MotionPrimitives";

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
    config: { damping: 17, stiffness: 165 },
  });
  const spinePct = interpolate(frame, [4, 24], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const quoteMarkReveal = interpolate(frame, [0, 14], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });

  return (
    <AbsoluteFill
      style={{
        padding: SCENE_PADDING,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 24,
      }}
    >
      <div
        style={{
          position: "relative",
          padding: "44px 36px 44px 42px",
          borderRadius: 22,
          backgroundColor: "#FAF8F2",
          border: `3px solid ${accentColor}`,
          boxShadow: `0 30px 75px rgba(0, 0, 0, 0.78), 0 0 32px ${accentColor}2A`,
          display: "flex",
          flexDirection: "column",
          gap: 22,
          overflow: "hidden",
          transform: `rotate(0.6deg) scale(${interpolate(cardSpring, [0, 1], [0.92, 1])})`,
        }}
      >
        {/* Growing crimson documentary evidence bar */}
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: 10,
            height: `${spinePct}%`,
            backgroundColor: "#FF2A4B",
          }}
        />

        <span
          style={{
            fontSize: 150,
            lineHeight: 0.55,
            fontWeight: 900,
            color: "#0F172A",
            opacity: quoteMarkReveal * 0.22,
            userSelect: "none",
          }}
        >
          "
        </span>

        <p
          style={{
            margin: "-34px 0 0 0",
            fontSize: 48,
            lineHeight: 1.2,
            fontWeight: 800,
            color: "#0F172A",
            fontStyle: "italic",
          }}
        >
          {quote}
        </p>

        {attribution ? (
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div
              style={{
                width: `${spinePct * 0.55}%`,
                maxWidth: 52,
                height: 5,
                borderRadius: 2,
                backgroundColor: "#FF2A4B",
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

      {context ? (
        <ObsidianCard
          accentColor={accentColor}
          sheenDelay={18}
          style={{
            padding: "16px 22px",
            borderRadius: 16,
            borderLeft: `5px solid ${accentColor}`,
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: 30,
              fontWeight: 600,
              color: "#E2E8F0",
              lineHeight: 1.3,
            }}
          >
            {context}
          </p>
        </ObsidianCard>
      ) : null}
    </AbsoluteFill>
  );
};
