import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { ObsidianCard, SCENE_PADDING } from "../components/MotionPrimitives";
import type { VisualTheme } from "../themes";

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
  readonly theme?: VisualTheme;
};

export const QuoteHighlightScene: React.FC<Props> = ({ data, accentColor, theme }) => {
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

  const paperBg = theme?.paperBg ?? "#FAF8F2";
  const paperInk = theme?.paperText ?? "#0F172A";
  const paperBorder = theme?.paperBorder ?? accentColor;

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
          borderRadius: theme?.isLight ? 14 : 22,
          backgroundColor: paperBg,
          border: `3px solid ${paperBorder}`,
          boxShadow: theme?.isLight
            ? "10px 10px 0px #0B1220"
            : `0 30px 75px rgba(0, 0, 0, 0.78), 0 0 32px ${accentColor}2A`,
          display: "flex",
          flexDirection: "column",
          gap: 22,
          overflow: "hidden",
          transform: `rotate(0.6deg) scale(${interpolate(cardSpring, [0, 1], [0.92, 1])})`,
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: 10,
            height: `${spinePct}%`,
            backgroundColor: "#DC2626",
          }}
        />

        <span
          style={{
            fontSize: 150,
            lineHeight: 0.55,
            fontWeight: 900,
            color: paperInk,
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
            color: paperInk,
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
                backgroundColor: "#DC2626",
              }}
            />
            <span style={{ fontSize: 30, fontWeight: 800, color: paperInk }}>
              {attribution}
            </span>
          </div>
        ) : null}
      </div>

      {context ? (
        <ObsidianCard
          accentColor={theme?.accentPrimary ?? accentColor}
          theme={theme}
          highlight={theme?.isLight}
          sheenDelay={18}
          style={{
            padding: "16px 22px",
            borderRadius: 14,
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: 30,
              fontWeight: 700,
              color: theme?.isLight
                ? theme?.cardHighlightText ?? "#FFFFFF"
                : theme?.cardText ?? "#E2E8F0",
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
