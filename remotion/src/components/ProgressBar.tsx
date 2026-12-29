import React from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { VisualTheme } from "../themes";

type Props = {
  readonly accentColor: string;
  readonly seriesBadge: string;
  readonly theme?: VisualTheme;
  readonly hideSeriesBadge?: boolean;
};

export const ProgressBar: React.FC<Props> = ({
  accentColor,
  seriesBadge,
  theme,
  hideSeriesBadge = false,
}) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  const pct = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const progress = pct / 100;
  const showFill = !hideSeriesBadge && progress > 0.001;
  const showDot = showFill && pct > 1;

  const barCol1 = theme ? theme.accentPrimary : accentColor;
  const barCol2 = theme ? theme.accentHot : "#FFE14D";

  return (
    <div
      style={{
        position: "absolute",
        top: hideSeriesBadge ? 0 : 146,
        left: hideSeriesBadge ? 0 : 64,
        right: hideSeriesBadge ? 0 : 168,
        display: hideSeriesBadge ? "none" : "flex",
        opacity: hideSeriesBadge ? 0 : 1,
        flexDirection: "column",
        gap: 14,
      }}
    >
      {!hideSeriesBadge ? (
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
              borderRadius: theme?.isLight ? 6 : 999,
              backgroundColor: theme?.badgeBg ?? "rgba(15, 23, 42, 0.85)",
              border: `1.5px solid ${theme?.badgeBorder ?? `${accentColor}55`}`,
              boxShadow: theme?.isLight ? "4px 4px 0px #DC2626" : "none",
            }}
          >
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: "50%",
                backgroundColor: theme?.accentHot ?? accentColor,
              }}
            />
            <span
              style={{
                fontSize: 22,
                fontWeight: 700,
                letterSpacing: "0.08em",
                color: theme?.badgeText ?? "#E2E8F0",
              }}
            >
              {seriesBadge}
            </span>
          </div>
        </div>
      ) : null}

      <div
        style={{
          position: "relative",
          width: "100%",
          height: 6,
          borderRadius: 999,
          opacity: hideSeriesBadge ? 0 : 1,
          backgroundColor: theme?.isLight
            ? "rgba(11, 18, 32, 0.16)"
            : "rgba(148, 163, 184, 0.22)",
        }}
      >
        <div
          style={{
            display: showFill ? "block" : "none",
            opacity: showFill ? 1 : 0,
            width: `${pct}%`,
            height: "100%",
            background: `linear-gradient(90deg, ${barCol1} 0%, ${barCol2} 100%)`,
            borderRadius: 999,
          }}
        />
        {showDot ? (
          <div
            style={{
              position: "absolute",
              left: `${pct}%`,
              top: "50%",
              width: 14,
              height: 14,
              borderRadius: "50%",
              backgroundColor: theme?.isLight ? "#0B1220" : "#FFFFFF",
              border: `3px solid ${barCol2}`,
              transform: "translate(-50%, -50%)",
            }}
          />
        ) : null}
      </div>
    </div>
  );
};
