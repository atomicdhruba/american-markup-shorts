import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  CONDENSED_FONT,
  DISPLAY_FONT,
  KineticRule,
  ObsidianCard,
  SCENE_PADDING,
} from "../components/MotionPrimitives";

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
  const heroSegment =
    rawSegments.find((s) => s.highlight) ?? rawSegments[0] ?? { share_pct: 50 };
  const heroPct = Math.round(((Number(heroSegment.share_pct) || 0) / totalPct) * 100);

  const barGrow = interpolate(frame, [4, 26], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const emphasisPulse = spring({
    frame: Math.max(0, frame - 36),
    fps,
    config: { damping: 14, stiffness: 190 },
  });

  const ringRadius = 34;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDash = ringCircumference * (heroPct / 100) * barGrow;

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
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 18 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1 }}>
          <h2
            style={{
              margin: 0,
              fontSize: 48,
              lineHeight: 1.06,
              fontWeight: 800,
              color: "#FFFFFF",
              textShadow: "0 8px 28px rgba(0, 0, 0, 0.9)",
            }}
          >
            {title}
          </h2>
          <KineticRule accentColor={accentColor} maxWidth={180} />
        </div>

        {/* Animated donut ring summary + total bill chip */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            padding: "10px 18px",
            borderRadius: 18,
            backgroundColor: "rgba(7, 11, 24, 0.92)",
            border: `2px solid ${accentColor}`,
            boxShadow: `0 12px 30px rgba(0, 0, 0, 0.55)`,
            flexShrink: 0,
          }}
        >
          <svg width="84" height="84" viewBox="0 0 84 84">
            <circle cx="42" cy="42" r={ringRadius} fill="none" stroke="rgba(148,163,184,0.22)" strokeWidth="8" />
            <circle
              cx="42"
              cy="42"
              r={ringRadius}
              fill="none"
              stroke={accentColor}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={`${ringDash} ${ringCircumference}`}
              transform="rotate(-90 42 42)"
            />
            <text
              x="42"
              y="48"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="20"
              fontWeight="800"
            >
              {Math.round(heroPct * barGrow)}%
            </text>
          </svg>
          <span
            style={{
              fontFamily: DISPLAY_FONT,
              fontSize: 40,
              color: "#FFE14D",
              letterSpacing: "0.02em",
            }}
          >
            {totalBill}
          </span>
        </div>
      </div>

      {/* Stacked proportion bar with quarter calibration ticks */}
      <div
        style={{
          position: "relative",
          width: "100%",
          height: 66,
          borderRadius: 20,
          backgroundColor: "rgba(6, 10, 22, 0.9)",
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
                background: isWinner
                  ? `linear-gradient(90deg, ${accentColor} 0%, #FFE14D 100%)`
                  : PALETTE[idx % PALETTE.length],
                boxShadow: isWinner ? `0 0 24px ${accentColor}66` : "none",
              }}
            />
          );
        })}
      </div>

      {/* Segment breakdown rows */}
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {rawSegments.map((seg, idx) => {
          const delay = 10 + idx * 6;
          const reveal = interpolate(frame, [delay, delay + 12], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.bezier(0.16, 1, 0.3, 1),
          });
          const isWinner = Boolean(seg.highlight);
          const winnerScale =
            isWinner && frame >= 36 ? interpolate(emphasisPulse, [0, 1], [1, 1.028]) : 1;

          return (
            <ObsidianCard
              key={`${seg.label}-card-${idx}`}
              accentColor={accentColor}
              highlight={isWinner}
              sheenDelay={18 + idx * 10}
              style={{
                padding: "18px 24px",
                borderRadius: 20,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                opacity: reveal,
                translate: `0px ${(1 - reveal) * 18}px`,
                scale: String(winnerScale),
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <span
                  style={{
                    width: 16,
                    height: 16,
                    borderRadius: 5,
                    backgroundColor: isWinner ? "#FFE14D" : PALETTE[idx % PALETTE.length],
                    flexShrink: 0,
                  }}
                />
                <span
                  style={{
                    fontSize: 32,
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
                    fontFamily: CONDENSED_FONT,
                    fontSize: 44,
                    fontWeight: 800,
                    fontVariantNumeric: "tabular-nums",
                    color: isWinner ? "#FFE14D" : "#E2E8F0",
                  }}
                >
                  {seg.display_amount}
                </span>
                <span
                  style={{
                    fontSize: 24,
                    fontWeight: 700,
                    fontVariantNumeric: "tabular-nums",
                    color: "#94A3B8",
                  }}
                >
                  {Math.round(Number(seg.share_pct) || 0)}%
                </span>
              </div>
            </ObsidianCard>
          );
        })}
      </div>

      {footnote ? (
        <span style={{ fontSize: 28, fontWeight: 600, color: "#94A3B8" }}>{footnote}</span>
      ) : null}
    </AbsoluteFill>
  );
};
