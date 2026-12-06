import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CONDENSED_FONT, SCENE_PADDING } from "../components/MotionPrimitives";

type RowItem = {
  feature: string;
  left_value: string;
  right_value: string;
  winner: "left" | "right" | "tie";
};

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
};

const CheckBadge: React.FC<{ readonly color: string; readonly pop: number }> = ({ color, pop }) => (
  <svg
    width="22"
    height="22"
    viewBox="0 0 22 22"
    style={{ transform: `scale(${pop})`, flexShrink: 0 }}
  >
    <circle cx="11" cy="11" r="10" fill={color} />
    <path
      d="M 6.5 11.2 L 9.6 14.3 L 15.8 7.8"
      fill="none"
      stroke="#FFFFFF"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const ComparisonTableScene: React.FC<Props> = ({ data, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const title = String(data.table_title ?? "COMPARISON");
  const leftHeader = String(data.left_header ?? "Option A");
  const rightHeader = String(data.right_header ?? "Option B");
  const rawRows = Array.isArray(data.rows) ? (data.rows as RowItem[]) : [];

  const cardReveal = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 185 },
  });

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
      <div
        style={{
          width: "100%",
          borderRadius: 24,
          backgroundColor: "#FAF8F2",
          color: "#0F172A",
          border: `3px solid ${accentColor}`,
          boxShadow: `0 30px 75px rgba(0, 0, 0, 0.78), 0 0 32px ${accentColor}2A`,
          overflow: "hidden",
          transform: `scale(${interpolate(cardReveal, [0, 1], [0.94, 1])})`,
        }}
      >
        <div
          style={{
            padding: "22px 28px 18px 28px",
            background: "linear-gradient(135deg, #070C1B 0%, #111B33 100%)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <h2
            style={{
              margin: 0,
              fontFamily: CONDENSED_FONT,
              fontSize: 44,
              lineHeight: 1.05,
              fontWeight: 800,
              letterSpacing: "0.04em",
              color: "#FFFFFF",
            }}
          >
            {title.toUpperCase()}
          </h2>
          <span
            style={{
              padding: "5px 12px",
              borderRadius: 999,
              backgroundColor: accentColor,
              color: "#040711",
              fontSize: 16,
              fontWeight: 800,
              letterSpacing: "0.08em",
            }}
          >
            AUDIT
          </span>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1.1fr 0.9fr 0.9fr",
            padding: "16px 26px",
            borderBottom: "2px dashed #CBD5E1",
            backgroundColor: "#E2E8F0",
          }}
        >
          <span style={{ fontSize: 22, fontWeight: 800, color: "#475569", letterSpacing: "0.08em" }}>
            METRIC
          </span>
          <span
            style={{
              fontSize: 26,
              fontWeight: 800,
              color: "#334155",
              textAlign: "center",
            }}
          >
            {leftHeader}
          </span>
          <span
            style={{
              fontSize: 26,
              fontWeight: 800,
              color: "#0F172A",
              textAlign: "center",
            }}
          >
            {rightHeader}
          </span>
        </div>

        {rawRows.map((row, idx) => {
          const delay = 3 + idx * 5;
          const reveal = interpolate(frame, [delay, delay + 10], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.bezier(0.16, 1, 0.3, 1),
          });
          const checkPop = spring({
            frame: Math.max(0, frame - (delay + 6)),
            fps,
            config: { damping: 12, stiffness: 280 },
          });

          return (
            <div
              key={`${row.feature}-${idx}`}
              style={{
                display: "grid",
                gridTemplateColumns: "1.1fr 0.9fr 0.9fr",
                alignItems: "center",
                padding: "18px 26px",
                backgroundColor: idx % 2 === 1 ? "#F1F5F9" : "#FAF8F2",
                borderBottom: idx < rawRows.length - 1 ? "1px solid #CBD5E1" : "none",
                opacity: reveal,
                translate: `0px ${(1 - reveal) * 14}px`,
              }}
            >
              <span style={{ fontSize: 28, fontWeight: 700, color: "#0F172A" }}>
                {row.feature}
              </span>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                }}
              >
                {row.winner === "left" ? <CheckBadge color="#059669" pop={checkPop} /> : null}
                <span
                  style={{
                    fontSize: 28,
                    fontWeight: row.winner === "left" ? 800 : 600,
                    color: row.winner === "left" ? "#047857" : "#64748B",
                  }}
                >
                  {row.left_value}
                </span>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                }}
              >
                {row.winner === "right" ? <CheckBadge color="#E11D48" pop={checkPop} /> : null}
                <span
                  style={{
                    fontSize: 28,
                    fontWeight: row.winner === "right" ? 800 : 600,
                    color: row.winner === "right" ? "#BE123C" : "#475569",
                  }}
                >
                  {row.right_value}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
