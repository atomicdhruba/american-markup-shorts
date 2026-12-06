import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CONDENSED_FONT, CornerReticles, SCENE_PADDING } from "../components/MotionPrimitives";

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
    config: { damping: 16, stiffness: 175 },
  });
  const sweepPct = interpolate(frame, [6, 24], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const subReveal = interpolate(frame, [10, 20], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        padding: SCENE_PADDING,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 26,
      }}
    >
      <div
        style={{
          position: "relative",
          padding: "42px 38px",
          borderRadius: 24,
          backgroundColor: "#FAF8F2",
          border: `3px solid ${accentColor}`,
          boxShadow: `0 30px 75px rgba(0, 0, 0, 0.78), 0 0 36px ${accentColor}2A`,
          display: "flex",
          flexDirection: "column",
          gap: 22,
          transform: `rotate(-0.8deg) scale(${interpolate(cardSpring, [0, 1], [0.92, 1])})`,
        }}
      >
        <CornerReticles accentColor="#E11D48" inset={12} />

        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span
            style={{
              padding: "8px 18px",
              borderRadius: 8,
              backgroundColor: "#0F172A",
              color: "#FFE14D",
              fontFamily: CONDENSED_FONT,
              fontSize: 28,
              fontWeight: 800,
              letterSpacing: "0.08em",
            }}
          >
            {badge.toUpperCase()}
          </span>
          <div style={{ flex: 1, height: 3, backgroundColor: "#E2E8F0", borderRadius: 99 }} />
        </div>

        <h2
          style={{
            margin: 0,
            fontSize: 58,
            lineHeight: 1.08,
            fontWeight: 800,
            color: "#0F172A",
          }}
        >
          {headline}
        </h2>

        {/* Animated marker highlighter streak */}
        <div style={{ position: "relative", alignSelf: "flex-start", padding: "10px 18px" }}>
          <div
            style={{
              position: "absolute",
              inset: 0,
              width: `${sweepPct}%`,
              borderRadius: 10,
              background: "linear-gradient(90deg, #FEF08A 0%, #FDE047 100%)",
              borderLeft: "7px solid #FF2A4B",
            }}
          />
          <span
            style={{
              position: "relative",
              fontSize: 42,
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
            fontSize: 34,
            lineHeight: 1.3,
            fontWeight: 600,
            color: "#334155",
            opacity: subReveal,
            translate: `0px ${(1 - subReveal) * 10}px`,
          }}
        >
          {subtext}
        </p>
      </div>
    </AbsoluteFill>
  );
};
