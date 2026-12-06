import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  CONDENSED_FONT,
  CornerReticles,
  DISPLAY_FONT,
  KineticRule,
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

export const HookSplitScene: React.FC<Props> = ({ data, accentColor, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const kicker = String(data.kicker ?? "TECH BREAKDOWN");
  const headline = String(data.headline ?? "");
  const leftLabel = String(data.left_label ?? "Before");
  const leftValue = String(data.left_value ?? "Slow");
  const rightLabel = String(data.right_label ?? "After");
  const rightValue = String(data.right_value ?? "Fast");

  const headlineScale = interpolate(frame, [0, 12], [0.95, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const leftSlide = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 185 },
  });
  const rightSlide = spring({
    frame: Math.max(0, frame - 5),
    fps,
    config: { damping: 15, stiffness: 195 },
  });
  const vsPop = spring({
    frame: Math.max(0, frame - 9),
    fps,
    config: { damping: 11, stiffness: 280 },
  });
  const winnerPulse =
    frame >= 24 ? 1 + 0.024 * Math.sin(((frame - 24) / fps) * Math.PI * 1.5) : 1;
  const ringDeg = frame * 1.6;

  const activeAccent = theme?.accentPrimary ?? accentColor;
  const hotAccent = theme?.accentHot ?? "#FFE14D";
  const rightValColor =
    theme?.name === "investigative_noir" ? "#DC2626" : hotAccent;

  return (
    <AbsoluteFill
      style={{
        padding: SCENE_PADDING,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 28,
      }}
    >
      <StampBadge text={kicker} accentColor={activeAccent} theme={theme} />

      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <h1
          style={{
            margin: 0,
            fontSize: 80,
            lineHeight: 1.02,
            fontWeight: 800,
            color: theme?.textPrimary ?? "#FFFFFF",
            textShadow: theme?.textShadow ?? "0 10px 32px rgba(0, 0, 0, 0.92)",
            scale: String(headlineScale),
            transformOrigin: "left center",
          }}
        >
          {headline}
        </h1>
        <KineticRule accentColor={activeAccent} theme={theme} maxWidth={260} />
      </div>

      <div
        style={{
          position: "relative",
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 22,
          marginTop: 6,
        }}
      >
        <ObsidianCard
          accentColor={activeAccent}
          theme={theme}
          sheenDelay={45}
          style={{
            padding: "28px 24px",
            display: "flex",
            flexDirection: "column",
            gap: 10,
            translate: `${(1 - leftSlide) * -44}px 0px`,
            opacity: interpolate(leftSlide, [0, 1], [0.55, 1]),
          }}
        >
          <span
            style={{
              fontFamily: CONDENSED_FONT,
              fontSize: 24,
              fontWeight: 700,
              letterSpacing: "0.08em",
              color: theme?.cardMutedText ?? "#94A3B8",
            }}
          >
            {leftLabel.toUpperCase()}
          </span>
          <span
            style={{
              fontFamily: DISPLAY_FONT,
              fontSize: 64,
              lineHeight: 1.04,
              letterSpacing: "0.02em",
              color: theme?.cardText ?? "#F1F5F9",
            }}
          >
            {leftValue}
          </span>
        </ObsidianCard>

        <ObsidianCard
          accentColor={activeAccent}
          theme={theme}
          highlight
          sheenDelay={14}
          style={{
            padding: "28px 24px",
            display: "flex",
            flexDirection: "column",
            gap: 10,
            translate: `${(1 - rightSlide) * 44}px 0px`,
            opacity: interpolate(rightSlide, [0, 1], [0.45, 1]),
            scale: String(winnerPulse),
          }}
        >
          {!theme?.isLight ? <CornerReticles accentColor={activeAccent} inset={10} /> : null}
          <span
            style={{
              fontFamily: CONDENSED_FONT,
              fontSize: 24,
              fontWeight: 800,
              letterSpacing: "0.08em",
              color:
                theme?.name === "investigative_noir"
                  ? "#DC2626"
                  : theme?.isLight
                    ? "#93C5FD"
                    : activeAccent,
            }}
          >
            {rightLabel.toUpperCase()}
          </span>
          <span
            style={{
              fontFamily: DISPLAY_FONT,
              fontSize: 64,
              lineHeight: 1.04,
              letterSpacing: "0.02em",
              color: theme?.name === "editorial_paper" ? "#FFE14D" : rightValColor,
            }}
          >
            {rightValue}
          </span>
        </ObsidianCard>

        <div
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            width: 72,
            height: 72,
            transform: `translate(-50%, -50%) scale(${interpolate(vsPop, [0, 1], [0.45, 1])})`,
            opacity: frame >= 9 ? 1 : 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <svg
            width="72"
            height="72"
            viewBox="0 0 72 72"
            style={{ position: "absolute", transform: `rotate(${ringDeg}deg)` }}
          >
            <circle
              cx="36"
              cy="36"
              r="32"
              fill="none"
              stroke={theme?.isLight ? "#0B1220" : activeAccent}
              strokeWidth="2.5"
              strokeDasharray="10 7"
            />
          </svg>
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: "50%",
              background: "linear-gradient(135deg, #FF2A4B 0%, #BE123C 100%)",
              border: `2.5px solid ${theme?.isLight ? "#0B1220" : "#FFE14D"}`,
              boxShadow: "0 10px 26px rgba(255, 42, 75, 0.55)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: CONDENSED_FONT,
              fontSize: 24,
              fontWeight: 800,
              color: "#FFFFFF",
              letterSpacing: "0.05em",
            }}
          >
            VS
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
