import React from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";

type Props = {
  readonly accentColor: string;
  readonly seriesBadge: string;
};

export const ProgressBar: React.FC<Props> = ({ accentColor, seriesBadge }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  const pct = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div
      style={{
        position: "absolute",
        top: 96,
        left: 72,
        right: 72,
        display: "flex",
        flexDirection: "column",
        gap: 14,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
            padding: "8px 18px",
            borderRadius: 999,
            backgroundColor: "rgba(15, 23, 42, 0.85)",
            border: `1px solid ${accentColor}55`,
          }}
        >
          <span
            style={{
              width: 10,
              height: 10,
              borderRadius: "50%",
              backgroundColor: accentColor,
            }}
          />
          <span
            style={{
              fontSize: 22,
              fontWeight: 700,
              letterSpacing: "0.08em",
              color: "#E2E8F0",
            }}
          >
            {seriesBadge}
          </span>
        </div>
      </div>

      {/* Continuous retention progress rail with glowing leading head */}
      <div
        style={{
          position: "relative",
          width: "100%",
          height: 6,
          borderRadius: 999,
          backgroundColor: "rgba(148, 163, 184, 0.22)",
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: "100%",
            background: `linear-gradient(90deg, ${accentColor} 0%, #FFE14D 100%)`,
            boxShadow: `0 0 14px ${accentColor}88`,
            borderRadius: 999,
          }}
        />
        {pct > 1 ? (
          <div
            style={{
              position: "absolute",
              left: `${pct}%`,
              top: "50%",
              width: 14,
              height: 14,
              borderRadius: "50%",
              backgroundColor: "#FFFFFF",
              border: `3px solid ${accentColor}`,
              boxShadow: `0 0 16px ${accentColor}`,
              transform: "translate(-50%, -50%)",
            }}
          />
        ) : null}
      </div>
    </div>
  );
};
