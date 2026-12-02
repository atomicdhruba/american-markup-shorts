import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";

type TimelineEvent = {
  year: string;
  event: string;
  detail: string;
};

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
};

export const TimelineStackScene: React.FC<Props> = ({ data, accentColor }) => {
  const frame = useCurrentFrame();

  const title = String(data.timeline_title ?? "TIMELINE");
  const rawEvents = Array.isArray(data.events) ? (data.events as TimelineEvent[]) : [];

  return (
    <AbsoluteFill
      style={{
        padding: "185px 135px 460px 64px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 26,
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

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 0,
          padding: "26px 26px 8px 64px",
          borderRadius: 26,
          backgroundColor: "rgba(8, 12, 22, 0.72)",
          backdropFilter: "blur(14px)",
          border: "1px solid rgba(255, 255, 255, 0.16)",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 0,
            paddingLeft: 32,
            borderLeft: `4px solid ${accentColor}66`,
          }}
        >
        {rawEvents.map((evt, idx) => {
          const delay = idx * 8;
          const reveal = interpolate(frame, [delay + 4, delay + 18], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.bezier(0.16, 1, 0.3, 1),
          });

          return (
            <div
              key={`${evt.year}-${idx}`}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                paddingBottom: 32,
                position: "relative",
                opacity: reveal,
                translate: `${(1 - reveal) * -24}px 0px`,
              }}
            >
              {/* Timeline dot */}
              <div
                style={{
                  position: "absolute",
                  left: -46,
                  top: 10,
                  width: 24,
                  height: 24,
                  borderRadius: "50%",
                  backgroundColor: accentColor,
                  border: "4px solid #060913",
                  boxShadow: `0 0 12px ${accentColor}66`,
                }}
              />
              <span
                style={{
                  fontSize: 28,
                  fontWeight: 700,
                  color: accentColor,
                  letterSpacing: "0.06em",
                }}
              >
                {evt.year}
              </span>
              <span
                style={{
                  fontSize: 36,
                  fontWeight: 700,
                  color: "#F8FAFC",
                  lineHeight: 1.15,
                }}
              >
                {evt.event}
              </span>
              <span
                style={{
                  fontSize: 28,
                  fontWeight: 500,
                  color: "#CBD5E1",
                  lineHeight: 1.3,
                }}
              >
                {evt.detail}
              </span>
            </div>
          );
        })}
        </div>
      </div>
    </AbsoluteFill>
  );
};
