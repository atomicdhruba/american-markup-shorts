import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";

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

  const title = String(data.table_title ?? "COMPARISON");
  const leftHeader = String(data.left_header ?? "Option A");
  const rightHeader = String(data.right_header ?? "Option B");
  const rawRows = Array.isArray(data.rows) ? (data.rows as RowItem[]) : [];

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
          width: "100%",
          borderRadius: 26,
          backgroundColor: "rgba(8, 12, 22, 0.76)",
          backdropFilter: "blur(14px)",
          border: "1px solid rgba(255, 255, 255, 0.18)",
          boxShadow: "0 20px 44px rgba(0, 0, 0, 0.5)",
          overflow: "hidden",
        }}
      >
        {/* Header row */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1.1fr 0.9fr 0.9fr",
            padding: "22px 28px",
            borderBottom: "2px solid rgba(148, 163, 184, 0.15)",
          }}
        >
          <span style={{ fontSize: 28, fontWeight: 600, color: "#64748B" }} />
          <span
            style={{
              fontSize: 30,
              fontWeight: 700,
              color: "#94A3B8",
              textAlign: "center",
            }}
          >
            {leftHeader}
          </span>
          <span
            style={{
              fontSize: 30,
              fontWeight: 700,
              color: accentColor,
              textAlign: "center",
            }}
          >
            {rightHeader}
          </span>
        </div>

        {/* Data rows */}
        {rawRows.map((row, idx) => {
          const delay = idx * 5;
          const reveal = interpolate(frame, [delay + 4, delay + 16], [0, 1], {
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
                padding: "20px 28px",
                borderBottom:
                  idx < rawRows.length - 1
                    ? "1px solid rgba(148, 163, 184, 0.08)"
                    : "none",
                opacity: reveal,
                translate: `0px ${(1 - reveal) * 14}px`,
              }}
            >
              <span style={{ fontSize: 30, fontWeight: 600, color: "#CBD5E1" }}>
                {row.feature}
              </span>
              <span
                style={{
                  fontSize: 30,
                  fontWeight: row.winner === "left" ? 800 : 500,
                  color:
                    row.winner === "left" ? accentColor : "#64748B",
                  textAlign: "center",
                }}
              >
                {row.left_value}
              </span>
              <span
                style={{
                  fontSize: 30,
                  fontWeight: row.winner === "right" ? 800 : 500,
                  color:
                    row.winner === "right" ? accentColor : "#64748B",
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
