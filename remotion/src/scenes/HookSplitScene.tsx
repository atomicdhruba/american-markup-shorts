import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  CONDENSED_FONT,
  CornerReticles,
  DISPLAY_FONT,
  HeadlinePlate,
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

  const headlineScale = interpolate(frame, [0, 8], [1.04, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const leftPop = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 260 },
  });
  const rightPop = spring({
    frame,
    fps,
    config: { damping: 13, stiffness: 280 },
  });
  const vsPop = spring({
    frame,
    fps,
    config: { damping: 12, stiffness: 300 },
  });
  const winnerPulse =
    frame >= 18 ? 1 + 0.025 * Math.sin(((frame - 18) / fps) * Math.PI * 1.6) : 1;
  const ringDeg = frame * 1.6;

  const activeAccent = theme?.accentPrimary ?? accentColor;
  const hotAccent = theme?.accentHot ?? "#FFE14D";
  const rightValColor =
    theme?.name === "investigative_noir" ? "#DC2626" : hotAccent;
  const leftValueSize = leftValue.length > 9 ? 48 : leftValue.length > 6 ? 58 : 66;
  const rightValueSize = rightValue.length > 9 ? 58 : rightValue.length > 6 ? 70 : 84;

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

      <HeadlinePlate theme={theme}>
        <h1
          style={{
            margin: 0,
            fontSize: 92,
            lineHeight: 0.96,
            letterSpacing: "-0.02em",
            fontWeight: 800,
            color: theme?.textPrimary ?? "#FFFFFF",
            textShadow: theme?.textShadow ?? "0 12px 34px rgba(0, 0, 0, 0.96)",
            scale: String(headlineScale),
            transformOrigin: "left center",
          }}
        >
          {headline}
        </h1>
        <KineticRule accentColor={activeAccent} theme={theme} startFrame={0} maxWidth={280} />
      </HeadlinePlate>

      <div
        style={{
          position: "relative",
          display: "grid",
          gridTemplateColumns: "0.94fr 1.06fr",
          alignItems: "stretch",
          gap: 22,
          marginTop: 4,
        }}
      >
        <ObsidianCard
          accentColor={activeAccent}
          theme={theme}
          sheenDelay={45}
          style={{
            padding: "24px 20px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: 10,
            opacity: 0.94,
            transform: `translateY(${interpolate(leftPop, [0, 1], [10, 0])}px) scale(${interpolate(leftPop, [0, 1], [0.95, 1])})`,
          }}
        >
          <span
            style={{
              fontFamily: CONDENSED_FONT,
              fontSize: 23,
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
              fontSize: leftValueSize,
              lineHeight: 1.0,
              letterSpacing: "0.01em",
              overflowWrap: "anywhere",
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
          sheenDelay={6}
          style={{
            padding: "28px 22px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: 10,
            opacity: 1,
            transform: `scale(${interpolate(rightPop, [0, 1], [1.07, 1.03]) * winnerPulse})`,
            boxShadow: !theme?.isLight
              ? `0 24px 60px rgba(0, 0, 0, 0.8), 0 0 42px ${hotAccent}38`
              : undefined,
          }}
        >
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: 5,
              background: theme?.isLight ? "#FF2A4B" : hotAccent,
              pointerEvents: "none",
            }}
          />
          {!theme?.isLight ? <CornerReticles accentColor={hotAccent} inset={10} /> : null}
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
                    : hotAccent,
            }}
          >
            {rightLabel.toUpperCase()}
          </span>
          <span
            style={{
              fontFamily: DISPLAY_FONT,
              fontSize: rightValueSize,
              lineHeight: 0.98,
              letterSpacing: "0.01em",
              overflowWrap: "anywhere",
              color: theme?.name === "editorial_paper" ? "#FFE14D" : rightValColor,
              textShadow: !theme?.isLight ? `0 8px 28px ${hotAccent}35` : undefined,
            }}
          >
            {rightValue}
          </span>
        </ObsidianCard>

        <div
          style={{
            position: "absolute",
            left: "47.2%",
            top: "50%",
            width: 72,
            height: 72,
            transform: `translate(-50%, -50%) scale(${interpolate(vsPop, [0, 1], [1.14, 1])})`,
            opacity: 1,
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
