import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

type Step = {
  title: string;
  detail: string;
};

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
};

export const FlowDiagramScene: React.FC<Props> = ({ data, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const title = String(data.diagram_title ?? "HOW IT WORKS");
  const steps = Array.isArray(data.steps) ? (data.steps as Step[]) : [];

  return (
    <AbsoluteFill
      style={{
        padding: "185px 135px 460px 64px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 24,
      }}
    >
      <h2
        style={{
          margin: 0,
          fontSize: 52,
          lineHeight: 1.08,
          fontWeight: 800,
          color: "#FFFFFF",
          textShadow: "0 6px 24px rgba(0, 0, 0, 0.85)",
        }}
      >
        {title}
      </h2>

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {steps.map((step, idx) => {
          const stepStart = idx * 14;
          const anim = spring({
            frame: Math.max(0, frame - stepStart),
            fps,
            config: { damping: 16, stiffness: 180 },
          });
          const opacity = interpolate(frame, [stepStart, stepStart + 10], [0.15, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });

          return (
            <React.Fragment key={`${step.title}-${idx}`}>
              <div
                style={{
                  padding: "22px 26px",
                  borderRadius: 22,
                  backgroundColor: "rgba(8, 12, 22, 0.74)",
                  backdropFilter: "blur(14px)",
                  border: `2px solid ${idx === steps.length - 1 ? accentColor : "rgba(255, 255, 255, 0.16)"}`,
                  boxShadow: "0 16px 36px rgba(0, 0, 0, 0.45)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  opacity,
                  translate: `0px ${(1 - anim) * 28}px`,
                }}
              >
                <span style={{ fontSize: 38, fontWeight: 800, color: accentColor }}>
                  {step.title}
                </span>
                <span style={{ fontSize: 34, fontWeight: 500, color: "#E2E8F0" }}>
                  {step.detail}
                </span>
              </div>

              {idx < steps.length - 1 ? (
                <div
                  style={{
                    alignSelf: "center",
                    width: 4,
                    height: 24,
                    backgroundColor: accentColor,
                    opacity,
                    borderRadius: 99,
                  }}
                />
              ) : null}
            </React.Fragment>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
