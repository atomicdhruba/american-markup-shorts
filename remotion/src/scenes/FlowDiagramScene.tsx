import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  CONDENSED_FONT,
  ObsidianCard,
  SCENE_PADDING,
  SceneTitleHeader,
} from "../components/MotionPrimitives";
import type { VisualTheme } from "../themes";

type Step = {
  title: string;
  detail: string;
};

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
  readonly theme?: VisualTheme;
};

export const FlowDiagramScene: React.FC<Props> = ({ data, accentColor, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const title = String(data.diagram_title ?? "HOW IT WORKS");
  const steps = Array.isArray(data.steps) ? (data.steps as Step[]) : [];
  const marchOffset = -(frame * 2.2);
  const activeAccent = theme?.accentPrimary ?? accentColor;
  const hotAccent = theme?.accentHot ?? "#FFE14D";

  return (
    <AbsoluteFill
      style={{
        padding: SCENE_PADDING,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 22,
      }}
    >
      <SceneTitleHeader title={title} accentColor={activeAccent} theme={theme} eyebrow="MECHANISM FLOW" />

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {steps.map((step, idx) => {
          const stepStart = idx * 8;
          const anim = spring({
            frame: Math.max(0, frame - stepStart),
            fps,
            config: { damping: 15, stiffness: 210 },
          });
          const opacity = interpolate(frame, [stepStart, stepStart + 7], [0.25, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          const isFinal = idx === steps.length - 1;
          const stepTitleCol = isFinal
            ? theme?.name === "editorial_paper"
              ? "#FFE14D"
              : theme?.name === "investigative_noir"
                ? "#DC2626"
                : hotAccent
            : activeAccent;
          const stepBodyCol = isFinal
            ? theme?.cardHighlightText ?? "#E2E8F0"
            : theme?.cardText ?? "#E2E8F0";

          return (
            <React.Fragment key={`${step.title}-${idx}`}>
              <ObsidianCard
                accentColor={activeAccent}
                theme={theme}
                highlight={isFinal}
                sheenDelay={14 + idx * 12}
                style={{
                  padding: "20px 24px",
                  display: "flex",
                  alignItems: "center",
                  gap: 20,
                  opacity,
                  translate: `0px ${(1 - anim) * 26}px`,
                }}
              >
                <div
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 12,
                    backgroundColor: isFinal
                      ? hotAccent
                      : theme?.isLight
                        ? "#0B1220"
                        : "rgba(148, 163, 184, 0.16)",
                    border: `2px solid ${isFinal ? "#FFFFFF" : activeAccent}`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: CONDENSED_FONT,
                    fontSize: 28,
                    fontWeight: 800,
                    color: isFinal
                      ? theme?.name === "cyber_terminal"
                        ? "#040711"
                        : "#FFFFFF"
                      : theme?.isLight
                        ? "#FFFFFF"
                        : activeAccent,
                    flexShrink: 0,
                  }}
                >
                  {String(idx + 1).padStart(2, "0")}
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={{ fontSize: 36, fontWeight: 800, color: stepTitleCol, lineHeight: 1.1 }}>
                    {step.title}
                  </span>
                  <span style={{ fontSize: 32, fontWeight: 600, color: stepBodyCol, lineHeight: 1.22 }}>
                    {step.detail}
                  </span>
                </div>
              </ObsidianCard>

              {!isFinal ? (
                <div style={{ alignSelf: "center", height: 34, display: "flex", alignItems: "center", opacity }}>
                  <svg width="28" height="34" viewBox="0 0 28 34">
                    <line
                      x1="14"
                      y1="0"
                      x2="14"
                      y2="24"
                      stroke={theme?.isLight ? hotAccent : activeAccent}
                      strokeWidth="4"
                      strokeDasharray="6 4"
                      strokeDashoffset={marchOffset}
                    />
                    <polygon points="7,20 21,20 14,32" fill={theme?.isLight ? hotAccent : activeAccent} />
                  </svg>
                </div>
              ) : null}
            </React.Fragment>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
