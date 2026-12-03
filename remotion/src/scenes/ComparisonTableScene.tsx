import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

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
    config: { damping: 16, stiffness: 180 },
  });

  return (
    <AbsoluteFill
      style={{
        padding: "185px 135px 460px 64px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 22,
      }}
    >
      <div
        style={{
          width: "100%",
          borderRadius: 22,
          backgroundColor: "#FAF8F2",
          color: "#0F172A",
          border: `3px solid ${accentColor}`,
          boxShadow: "0 28px 70px rgba(0, 0, 0, 0.72)",
          overflow: "hidden",
          transform: `scale(${interpolate(cardReveal, [0, 1], [0.94, 1])})`,
        }}
      >
        {/* Editorial audit table title bar */}
        <div
          style={{
            padding: "22px 28px 16px 28px",
            backgroundColor: "#0F172A",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <h2
            style={{
              margin: 0,
              fontSize: 38,
              lineHeight: 1.08,
              fontWeight: 800,
              letterSpacing: "0.04em",
              color: "#FFFFFF",
            }}
          >
            {title.toUpperCase()}
          </h2>
          <span
            style={{
              width: 12,
              height: 12,
              borderRadius: "50%",
              backgroundColor: accentColor,
              flexShrink: 0,
            }}
          />
        </div>

        {/* Column headers */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1.1fr 0.9fr 0.9fr",
            padding: "18px 26px",
            borderBottom: "2px dashed #CBD5E1",
            backgroundColor: "#F1F5F9",
          }}
        >
          <span style={{ fontSize: 24, fontWeight: 700, color: "#64748B", letterSpacing: "0.05em" }}>
            ITEM
          </span>
          <span
            style={{
              fontSize: 26,
              fontWeight: 800,
              color: "#475569",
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

        {/* Data rows */}
        {rawRows.map((row, idx) => {
          const delay = idx * 4;
          const reveal = interpolate(frame, [delay + 2, delay + 11], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.bezier(0.16, 1, 0.3, 1),
          });

          return (
            <div
              key={`${row.feature}-${idx}`}
              style={{
                display: "grid",
                gridTemplateColumns: "1.1fr 0.9fr 0.9fr",
                alignItems: "center",
                padding: "18px 26px",
                backgroundColor: idx % 2 === 1 ? "#F8FAFC" : "#FAF8F2",
                borderBottom: idx < rawRows.length - 1 ? "1px solid #E2E8F0" : "none",
                opacity: reveal,
                translate: `0px ${(1 - reveal) * 12}px`,
              }}
            >
              <span style={{ fontSize: 28, fontWeight: 700, color: "#1E293B" }}>
                {row.feature}
              </span>
              <span
                style={{
                  fontSize: 29,
                  fontWeight: row.winner === "left" ? 800 : 600,
                  color: row.winner === "left" ? "#047857" : "#64748B",
                  textAlign: "center",
                }}
              >
                {row.left_value}
              </span>
              <span
                style={{
                  fontSize: 29,
                  fontWeight: row.winner === "right" ? 800 : 600,
                  color: row.winner === "right" ? "#BE123C" : "#475569",
                  textAlign: "center",
                }}
              >
                {row.right_value}
              </span>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
