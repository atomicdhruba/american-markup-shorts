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

  const progress = interpolate(frame, [2, 26], [0, 1], {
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
  const captionReveal = spring({
    frame: Math.max(0, frame - 26),
    fps,
    config: { damping: 16, stiffness: 170 },
  });
  const settleGlow = frame >= 28 ? 1 + 0.015 * Math.sin(((frame - 28) / fps) * Math.PI * 1.6) : 1;

  return (
    <AbsoluteFill
      style={{
        padding: "185px 135px 460px 64px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "flex-start",
        gap: 26,
      }}
    >
      <span
        style={{
          padding: "8px 18px",
          borderRadius: 10,
          backgroundColor: accentColor,
          color: "#060913",
          fontSize: 26,
          fontWeight: 800,
          letterSpacing: "0.08em",
          boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
        }}
      >
        {eyebrow.toUpperCase()}
      </span>

      <div
        style={{
          width: "100%",
          display: "flex",
          flexDirection: "column",
          gap: 22,
          scale: String(interpolate(cardSpring, [0, 1], [0.92, 1]) * settleGlow),
        }}
      >
        <div
          style={{
            fontSize: 164,
            fontWeight: 800,
            lineHeight: 0.95,
            fontVariantNumeric: "tabular-nums",
            color: "#FFFFFF",
            textShadow: "0 10px 34px rgba(0, 0, 0, 0.92)",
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
            height: 16,
            borderRadius: 999,
            backgroundColor: "rgba(255, 255, 255, 0.22)",
            overflow: "hidden",
            boxShadow: "0 6px 20px rgba(0, 0, 0, 0.55)",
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

        <div
          style={{
            alignSelf: "flex-start",
            padding: "18px 24px",
            borderRadius: 18,
            backgroundColor: "rgba(8, 12, 22, 0.74)",
            backdropFilter: "blur(14px)",
            border: "1px solid rgba(255, 255, 255, 0.16)",
            opacity: frame >= 20 ? captionReveal : 0.35,
            translate: `0px ${(1 - captionReveal) * 12}px`,
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: 40,
              lineHeight: 1.24,
              fontWeight: 700,
              color: "#F8FAFC",
            }}
          >
            {caption}
          </p>
        </div>
      </div>
    </AbsoluteFill>
  );
};
