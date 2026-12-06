import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  CONDENSED_FONT,
  ObsidianCard,
  SCENE_PADDING,
  SceneTitleHeader,
} from "../components/MotionPrimitives";
import type { VisualTheme } from "../themes";

type TimelineEvent = {
  year: string;
  event: string;
  detail: string;
};

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
  readonly theme?: VisualTheme;
};

export const TimelineStackScene: React.FC<Props> = ({ data, accentColor, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const title = String(data.timeline_title ?? "TIMELINE");
  const rawEvents = Array.isArray(data.events) ? (data.events as TimelineEvent[]) : [];
  const spinePct = interpolate(frame, [2, 26], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const activeAccent = theme?.accentPrimary ?? accentColor;
  const hotAccent = theme?.accentHot ?? "#FFE14D";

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
      <SceneTitleHeader title={title} accentColor={activeAccent} theme={theme} eyebrow="EVOLUTION" />

      <ObsidianCard
        accentColor={activeAccent}
        theme={theme}
        sheenDelay={20}
        style={{
          display: "flex",
          flexDirection: "column",
          padding: "28px 28px 10px 64px",
        }}
      >
        <div
          style={{
            position: "relative",
            display: "flex",
            flexDirection: "column",
            paddingLeft: 32,
          }}
        >
          <div
            style={{
              position: "absolute",
              left: 0,
              top: 12,
              width: 4,
              height: `${spinePct * 0.9}%`,
              background: `linear-gradient(180deg, ${activeAccent} 0%, ${hotAccent} 100%)`,
              borderRadius: 99,
            }}
          />

          {rawEvents.map((evt, idx) => {
            const delay = idx * 5;
            const reveal = interpolate(frame, [delay + 2, delay + 13], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(0.16, 1, 0.3, 1),
            });
            const nodePop = spring({
              frame: Math.max(0, frame - delay),
              fps,
              config: { damping: 12, stiffness: 250 },
            });
            const isLast = idx === rawEvents.length - 1;

            return (
              <div
                key={`${evt.year}-${idx}`}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 5,
                  paddingBottom: 28,
                  position: "relative",
                  opacity: reveal,
                  translate: `${(1 - reveal) * -22}px 0px`,
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    left: -44,
                    top: 8,
                    width: 24,
                    height: 24,
                    borderRadius: "50%",
                    backgroundColor: isLast ? hotAccent : activeAccent,
                    border: `4px solid ${theme?.cardBg ?? "#040711"}`,
                    transform: `scale(${nodePop})`,
                  }}
                />
                <span
                  style={{
                    fontFamily: CONDENSED_FONT,
                    fontSize: 28,
                    fontWeight: 800,
                    color: isLast ? hotAccent : activeAccent,
                    letterSpacing: "0.08em",
                  }}
                >
                  {evt.year.toUpperCase()}
                </span>
                <span
                  style={{
                    fontSize: 34,
                    fontWeight: 800,
                    color: theme?.cardText ?? "#FFFFFF",
                    lineHeight: 1.12,
                  }}
                >
                  {evt.event}
                </span>
                <span
                  style={{
                    fontSize: 27,
                    fontWeight: 500,
                    color: theme?.cardMutedText ?? "#CBD5E1",
                    lineHeight: 1.28,
                  }}
                >
                  {evt.detail}
                </span>
              </div>
            );
          })}
        </div>
      </ObsidianCard>
    </AbsoluteFill>
  );
};
