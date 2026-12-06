import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  DISPLAY_FONT,
  HeadlinePlate,
  ObsidianCard,
  SCENE_PADDING,
  StampBadge,
} from "../components/MotionPrimitives";
import type { VisualTheme } from "../themes";

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
  readonly theme?: VisualTheme;
};

export const StatCounterScene: React.FC<Props> = ({ data, accentColor, theme }) => {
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
    config: { damping: 16, stiffness: 175 },
  });
  const captionReveal = spring({
    frame: Math.max(0, frame - 10),
    fps,
    config: { damping: 15, stiffness: 185 },
  });
  const peakPop = spring({
    frame: Math.max(0, frame - 24),
    fps,
    config: { damping: 12, stiffness: 260 },
  });
  const settleGlow =
    frame >= 28 ? 1 + 0.018 * Math.sin(((frame - 28) / fps) * Math.PI * 1.8) : 1;

  const sparkLength = 340;
  const dashOffset = sparkLength * (1 - progress);
  const activeAccent = theme?.accentPrimary ?? accentColor;
  const hotAccent = theme?.accentHot ?? "#FFE14D";

  return (
    <AbsoluteFill
      style={{
        padding: SCENE_PADDING,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "flex-start",
        gap: 24,
      }}
    >
      <StampBadge text={eyebrow} accentColor={activeAccent} theme={theme} />

      <div
        style={{
          position: "relative",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          gap: 22,
        }}
      >
        <HeadlinePlate theme={theme} style={{ width: "100%" }}>
          <div
            style={{
              position: "relative",
              width: "100%",
              display: "flex",
              flexDirection: "column",
              gap: 18,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "flex-end",
                justifyContent: "space-between",
                gap: 24,
              }}
            >
              <div
                style={{
                  fontFamily: DISPLAY_FONT,
                  fontSize: 184,
                  lineHeight: 0.9,
                  letterSpacing: "0.02em",
                  fontVariantNumeric: "tabular-nums",
                  color: theme?.textPrimary ?? "#FFFFFF",
                  textShadow: theme?.textShadow ?? `0 14px 40px rgba(0, 0, 0, 0.95)`,
                  scale: String(interpolate(cardSpring, [0, 1], [0.92, 1]) * settleGlow),
                  transformOrigin: "left center",
                  flexShrink: 0,
                }}
              >
                <span style={{ color: activeAccent }}>{prefix}</span>
                {currentVal}
                <span style={{ color: hotAccent }}>{suffix}</span>
              </div>

              <svg
                width="290"
                height="132"
                viewBox="0 0 320 140"
                style={{
                  flex: 1,
                  maxWidth: 320,
                  height: 132,
                  overflow: "visible",
                  pointerEvents: "none",
                }}
              >
                {[38, 76, 114].map((y) => (
                  <line
                    key={y}
                    x1="6"
                    y1={y}
                    x2="306"
                    y2={y}
                    stroke={theme?.isLight ? "rgba(11,18,32,0.12)" : "rgba(255,255,255,0.16)"}
                    strokeWidth="2"
                    strokeDasharray="6 6"
                  />
                ))}
                <path
                  d="M 10 124 C 76 118, 128 96, 184 72 C 232 52, 268 30, 302 14"
                  fill="none"
                  stroke={theme?.isLight ? hotAccent : activeAccent}
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={sparkLength}
                  strokeDashoffset={dashOffset}
                />
                {frame >= 22 ? (
                  <circle
                    cx="302"
                    cy="14"
                    r={11 * peakPop}
                    fill={theme?.isLight ? "#0B1220" : "#FFE14D"}
                    stroke={hotAccent}
                    strokeWidth="4"
                  />
                ) : null}
              </svg>
            </div>

            <div
              style={{
                position: "relative",
                width: "100%",
                height: 16,
                borderRadius: 999,
                backgroundColor: theme?.isLight
                  ? "rgba(11, 18, 32, 0.14)"
                  : "rgba(148, 163, 184, 0.22)",
              }}
            >
              <div
                style={{
                  width: `${Math.max(4, progress * 100)}%`,
                  height: "100%",
                  background: `linear-gradient(90deg, ${activeAccent} 0%, ${hotAccent} 100%)`,
                  borderRadius: 999,
                }}
              />
            </div>
          </div>
        </HeadlinePlate>

        <ObsidianCard
          accentColor={activeAccent}
          theme={theme}
          highlight={theme?.name !== "investigative_noir"}
          sheenDelay={20}
          style={{
            alignSelf: "flex-start",
            padding: "20px 26px",
            opacity:
              frame >= 10
                ? interpolate(captionReveal, [0, 1], [0.55, 1], {
                    extrapolateLeft: "clamp",
                    extrapolateRight: "clamp",
                  })
                : 0.55,
            translate: `0px ${(1 - captionReveal) * 16}px`,
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: 38,
              lineHeight: 1.24,
              fontWeight: 700,
              color:
                theme?.name !== "investigative_noir"
                  ? theme?.cardHighlightText ?? "#F8FAFC"
                  : theme?.cardText ?? "#FAF5EB",
            }}
          >
            {caption}
          </p>
        </ObsidianCard>
      </div>
    </AbsoluteFill>
  );
};
