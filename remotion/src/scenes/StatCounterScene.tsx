import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
};

export const StatCounterScene: React.FC<Props> = ({ data, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const eyebrow = String(data.eyebrow ?? "KEY METRIC");
  const prefix = String(data.number_prefix ?? "");
  const target = Number(data.target_number ?? 100);
  const suffix = String(data.number_suffix ?? "");
  const decimals = Math.min(2, Math.max(0, Number(data.decimals ?? 0)));
  const caption = String(data.caption ?? "");

  const progress = interpolate(frame, [2, 34], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  const currentVal = (target * progress).toFixed(decimals);
  const cardSpring = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 160 },
  });

  return (
    <AbsoluteFill
      style={{
        padding: "240px 140px 580px 72px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "flex-start",
        gap: 28,
      }}
    >
      <span
        style={{
          fontSize: 30,
          fontWeight: 700,
          letterSpacing: "0.1em",
          color: accentColor,
        }}
      >
        {eyebrow.toUpperCase()}
      </span>

      <div
        style={{
          width: "100%",
          padding: "48px 40px",
          borderRadius: 32,
          backgroundColor: "rgba(15, 23, 42, 0.88)",
          border: `2px solid ${accentColor}66`,
          display: "flex",
          flexDirection: "column",
          gap: 24,
          scale: String(interpolate(cardSpring, [0, 1], [0.92, 1])),
        }}
      >
        <div
          style={{
            fontSize: 136,
            fontWeight: 700,
            lineHeight: 1,
            fontVariantNumeric: "tabular-nums",
            color: "#FFFFFF",
          }}
        >
          <span style={{ color: accentColor }}>{prefix}</span>
          {currentVal}
          <span style={{ color: accentColor }}>{suffix}</span>
        </div>

        {/* Animated meter fill */}
        <div
          style={{
            width: "100%",
            height: 14,
            borderRadius: 999,
            backgroundColor: "rgba(148, 163, 184, 0.2)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              width: `${progress * 100}%`,
              height: "100%",
              backgroundColor: accentColor,
              borderRadius: 999,
            }}
          />
        </div>

        <p
          style={{
            margin: 0,
            fontSize: 44,
            lineHeight: 1.25,
            fontWeight: 600,
            color: "#CBD5E1",
          }}
        >
          {caption}
        </p>
      </div>
    </AbsoluteFill>
  );
};
