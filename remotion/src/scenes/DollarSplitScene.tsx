import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

type SplitSegment = {
  label: string;
  share_pct: number;
  display_amount: string;
  highlight?: boolean;
};

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
};

const PALETTE = ["#334155", "#475569", "#64748B", "#1E293B"];

export const DollarSplitScene: React.FC<Props> = ({ data, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const title = String(data.split_title ?? "WHERE YOUR DOLLAR GOES");
  const totalBill = String(data.total_bill ?? "$100");
  const footnote = String(data.footnote ?? "");
  const rawSegments = Array.isArray(data.segments) ? (data.segments as SplitSegment[]) : [];
  const totalPct = Math.max(
    1,
    rawSegments.reduce((acc, s) => acc + (Number(s.share_pct) || 0), 0)
  );

  const barGrow = interpolate(frame, [4, 28], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  const emphasisPulse = spring({
    frame: Math.max(0, frame - 38),
    fps,
    config: { damping: 14, stiffness: 180 },
  });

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
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
        <h2
          style={{
            margin: 0,
            fontSize: 50,
            lineHeight: 1.08,
            fontWeight: 800,
            color: "#FFFFFF",
            textShadow: "0 6px 24px rgba(0, 0, 0, 0.85)",
          }}
        >
          {title}
        </h2>
        <span
          style={{
            padding: "10px 20px",
            borderRadius: 14,
            backgroundColor: "rgba(8, 12, 22, 0.78)",
            backdropFilter: "blur(12px)",
            border: `2px solid ${accentColor}`,
            color: accentColor,
            fontSize: 32,
            fontWeight: 800,
            fontVariantNumeric: "tabular-nums",
            flexShrink: 0,
          }}
        >
          {totalBill}
        </span>
      </div>

      {/* Stacked bill proportion bar */}
      <div
        style={{
          width: "100%",
          height: 68,
          borderRadius: 20,
          backgroundColor: "rgba(8, 12, 22, 0.74)",
          backdropFilter: "blur(14px)",
          border: "2px solid rgba(255, 255, 255, 0.18)",
          padding: 6,
          display: "flex",
          gap: 6,
          overflow: "hidden",
        }}
      >
        {rawSegments.map((seg, idx) => {
          const pct = ((Number(seg.share_pct) || 1) / totalPct) * 100 * barGrow;
          const isWinner = Boolean(seg.highlight);
          return (
            <div
              key={`${seg.label}-${idx}`}
              style={{
                width: `${pct}%`,
                height: "100%",
                borderRadius: 14,
                backgroundColor: isWinner ? accentColor : PALETTE[idx % PALETTE.length],
                boxShadow: isWinner ? `0 0 24px ${accentColor}66` : "none",
              }}
            />
          );
        })}
      </div>

      {/* Segment breakdown rows */}
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {rawSegments.map((seg, idx) => {
          const delay = 10 + idx * 7;
          const reveal = interpolate(frame, [delay, delay + 12], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.bezier(0.16, 1, 0.3, 1),
          });
          const isWinner = Boolean(seg.highlight);
          const winnerScale = isWinner && frame >= 38 ? interpolate(emphasisPulse, [0, 1], [1, 1.025]) : 1;

          return (
            <div
              key={`${seg.label}-card-${idx}`}
              style={{
                padding: "20px 24px",
                borderRadius: 20,
                backgroundColor: isWinner ? "rgba(8, 12, 22, 0.80)" : "rgba(8, 12, 22, 0.68)",
                backdropFilter: "blur(14px)",
                border: `2px solid ${isWinner ? accentColor : "rgba(255, 255, 255, 0.16)"}`,
                boxShadow: "0 14px 32px rgba(0, 0, 0, 0.42)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                opacity: reveal,
                translate: `0px ${(1 - reveal) * 18}px`,
                scale: String(winnerScale),
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <span
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 6,
                    backgroundColor: isWinner ? accentColor : PALETTE[idx % PALETTE.length],
                    flexShrink: 0,
                  }}
                />
                <span
                  style={{
                    fontSize: 34,
                    fontWeight: isWinner ? 800 : 600,
                    color: isWinner ? "#FFFFFF" : "#CBD5E1",
                  }}
                >
                  {seg.label}
                </span>
              </div>

              <div style={{ display: "flex", alignItems: "baseline", gap: 14 }}>
                <span
                  style={{
                    fontSize: 40,
                    fontWeight: 800,
                    fontVariantNumeric: "tabular-nums",
                    color: isWinner ? accentColor : "#E2E8F0",
                  }}
                >
                  {seg.display_amount}
                </span>
                <span
                  style={{
                    fontSize: 26,
                    fontWeight: 700,
                    fontVariantNumeric: "tabular-nums",
                    color: "#94A3B8",
                  }}
                >
                  {Math.round(Number(seg.share_pct) || 0)}%
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {footnote ? (
        <span style={{ fontSize: 28, fontWeight: 600, color: "#94A3B8" }}>{footnote}</span>
      ) : null}
    </AbsoluteFill>
  );
};
