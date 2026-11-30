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
        padding: "240px 140px 580px 72px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 28,
      }}
    >
      <h2
        style={{
          margin: 0,
          fontSize: 56,
          lineHeight: 1.1,
          fontWeight: 700,
          color: "#F8FAFC",
        }}
      >
        {title}
      </h2>

      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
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
                  padding: "26px 28px",
                  borderRadius: 24,
                  backgroundColor: "rgba(15, 23, 42, 0.9)",
                  border: `2px solid ${idx === steps.length - 1 ? accentColor : "rgba(148,163,184,0.28)"}`,
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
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
