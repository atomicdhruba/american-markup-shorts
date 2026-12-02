import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";

type BarItem = {
  label: string;
  value: number;
  display_value: string;
  highlight?: boolean;
};

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
};

export const BarChartScene: React.FC<Props> = ({ data, accentColor }) => {
  const frame = useCurrentFrame();

  const title = String(data.chart_title ?? "COMPARISON");
  const footnote = String(data.footnote ?? "");
  const rawBars = Array.isArray(data.bars) ? (data.bars as BarItem[]) : [];
  const maxVal = Math.max(1, ...rawBars.map((b) => Number(b.value) || 1));

  return (
    <AbsoluteFill
      style={{
        padding: "185px 135px 460px 64px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 28,
      }}
    >
      <h2
        style={{
          margin: 0,
          fontSize: 54,
          lineHeight: 1.1,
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
          padding: "32px 30px",
          borderRadius: 28,
          backgroundColor: "rgba(8, 12, 22, 0.74)",
          backdropFilter: "blur(14px)",
          border: "1px solid rgba(255, 255, 255, 0.18)",
          boxShadow: "0 20px 44px rgba(0, 0, 0, 0.5)",
          display: "flex",
          flexDirection: "column",
          gap: 26,
        }}
      >
        {rawBars.map((bar, idx) => {
          const delay = idx * 6;
          const grow = interpolate(frame, [delay, delay + 20], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.bezier(0.16, 1, 0.3, 1),
          });
          const widthPct = Math.max(8, ((Number(bar.value) || 1) / maxVal) * 100 * grow);
          const isWinner = Boolean(bar.highlight);

          return (
            <div key={`${bar.label}-${idx}`} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <span
                  style={{
                    fontSize: 34,
                    fontWeight: isWinner ? 800 : 600,
                    color: isWinner ? "#FFFFFF" : "#CBD5E1",
                  }}
                >
                  {bar.label}
                </span>
                <span
                  style={{
                    fontSize: 36,
                    fontWeight: 700,
                    fontVariantNumeric: "tabular-nums",
                    color: isWinner ? accentColor : "#94A3B8",
                  }}
                >
                  {bar.display_value}
                </span>
              </div>
              <div
                style={{
                  width: "100%",
                  height: 36,
                  borderRadius: 12,
                  backgroundColor: "rgba(148, 163, 184, 0.14)",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${widthPct}%`,
                    height: "100%",
                    borderRadius: 12,
                    backgroundColor: isWinner ? accentColor : "#475569",
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {footnote ? (
        <span style={{ fontSize: 30, fontWeight: 600, color: "#94A3B8" }}>{footnote}</span>
      ) : null}
    </AbsoluteFill>
  );
};
