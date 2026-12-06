import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  CONDENSED_FONT,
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

export const LoopCloserScene: React.FC<Props> = ({ data, accentColor, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const label = String(data.takeaway_label ?? "THE TAKEAWAY");
  const headline = String(data.payoff_headline ?? "");
  const loopPrompt = String(data.loop_prompt ?? "FOLLOW THE MONEY ->");

  const pop = spring({
    frame,
    fps,
    config: { damping: 15, stiffness: 185 },
  });
  const pulseX = interpolate(Math.sin((frame / fps) * Math.PI * 2.5), [-1, 1], [0, 12]);
  const cleanPrompt = loopPrompt.replace(/\s*->\s*$/, "").toUpperCase();
  const activeAccent = theme?.accentPrimary ?? accentColor;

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
      <StampBadge text={label} accentColor={activeAccent} theme={theme} />

      <HeadlinePlate theme={theme}>
        <h2
          style={{
            margin: 0,
            fontSize: 76,
            lineHeight: 1.05,
            fontWeight: 800,
            color: theme?.textPrimary ?? "#FFFFFF",
            textShadow: theme?.textShadow ?? "0 12px 34px rgba(0, 0, 0, 0.94)",
            scale: String(
              interpolate(pop, [0, 1], [0.92, 1], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
                easing: Easing.bezier(0.16, 1, 0.3, 1),
              })
            ),
            transformOrigin: "left center",
          }}
        >
          {headline}
        </h2>

        <KineticRule accentColor={activeAccent} theme={theme} maxWidth={360} />
      </HeadlinePlate>

      <ObsidianCard
        accentColor={activeAccent}
        theme={theme}
        highlight
        sheenDelay={10}
        style={{
          alignSelf: "flex-start",
          display: "inline-flex",
          alignItems: "center",
          gap: 16,
          padding: "16px 28px",
          borderRadius: theme?.isLight ? 10 : 999,
          translate: `${pulseX}px 0px`,
        }}
      >
        <span
          style={{
            fontFamily: CONDENSED_FONT,
            fontSize: 32,
            fontWeight: 800,
            letterSpacing: "0.08em",
            color:
              theme?.name === "investigative_noir"
                ? "#DC2626"
                : "#FFE14D",
          }}
        >
          {cleanPrompt}
        </span>

        <span style={{ display: "inline-flex", gap: 4 }}>
          {[0, 1, 2].map((i) => {
            const op = interpolate(
              Math.sin(((frame - i * 4) / fps) * Math.PI * 3),
              [-1, 1],
              [0.35, 1]
            );
            return (
              <span
                key={i}
                style={{
                  fontFamily: CONDENSED_FONT,
                  fontSize: 34,
                  fontWeight: 800,
                  color: theme?.name === "investigative_noir" ? "#DC2626" : activeAccent,
                  opacity: op,
                  lineHeight: 1,
                }}
              >
                ›
              </span>
            );
          })}
        </span>
      </ObsidianCard>
    </AbsoluteFill>
  );
};
