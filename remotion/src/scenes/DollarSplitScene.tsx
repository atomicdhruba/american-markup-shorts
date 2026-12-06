import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  CONDENSED_FONT,
  DISPLAY_FONT,
  HeadlinePlate,
  KineticRule,
  ObsidianCard,
  SCENE_PADDING,
} from "../components/MotionPrimitives";
import type { VisualTheme } from "../themes";

type SplitSegment = {
  label: string;
  share_pct: number;
  display_amount: string;
  highlight?: boolean;
};

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
  readonly theme?: VisualTheme;
};

const PALETTE = ["#334155", "#475569", "#64748B", "#1E293B"];
const LIGHT_PALETTE = ["#94A3B8", "#CBD5E1", "#64748B", "#475569"];

export const DollarSplitScene: React.FC<Props> = ({ data, accentColor, theme }) => {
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
  const activeAccent = theme?.accentPrimary ?? accentColor;
  const hotAccent = theme?.accentHot ?? "#FFE14D";
  const isPrint = theme?.name === "editorial_paper" || theme?.name === "cobalt_studio";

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
        <HeadlinePlate theme={theme} style={{ flex: 1 }}>
          <h2
            style={{
              margin: 0,
              fontSize: 48,
              lineHeight: 1.06,
              fontWeight: 800,
              color: theme?.textPrimary ?? "#FFFFFF",
              textShadow: theme?.textShadow ?? "0 8px 28px rgba(0, 0, 0, 0.9)",
            }}
          >
            {title}
          </h2>
          <KineticRule accentColor={activeAccent} theme={theme} maxWidth={180} />
        </HeadlinePlate>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            padding: "10px 18px",
            borderRadius: 16,
            backgroundColor: theme?.isLight ? "#0B1220" : "rgba(7, 11, 24, 0.92)",
            border: `2.5px solid ${activeAccent}`,
            boxShadow: isPrint ? "6px 6px 0px #DC2626" : "0 12px 30px rgba(0, 0, 0, 0.55)",
            flexShrink: 0,
          }}
        >
          <svg width="84" height="84" viewBox="0 0 84 84">
            <circle cx="42" cy="42" r={ringRadius} fill="none" stroke="rgba(148,163,184,0.25)" strokeWidth="8" />
            <circle
              cx="42"
              cy="42"
              r={ringRadius}
              fill="none"
              stroke={theme?.isLight ? "#FFE14D" : activeAccent}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={`${ringDash} ${ringCircumference}`}
              transform="rotate(-90 42 42)"
            />
            <text x="42" y="48" textAnchor="middle" fill="#FFFFFF" fontSize="20" fontWeight="800">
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

      <div
        style={{
          position: "relative",
          width: "100%",
          height: 64,
          borderRadius: isPrint ? 12 : 20,
          backgroundColor: theme?.isLight ? "#FFFDF8" : "rgba(6, 10, 22, 0.9)",
          border: theme?.cardBorder ?? "2px solid rgba(255, 255, 255, 0.18)",
          boxShadow: theme?.cardShadow ?? "none",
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
                borderRadius: isPrint ? 8 : 14,
                background: isWinner
                  ? `linear-gradient(90deg, ${activeAccent} 0%, ${hotAccent} 100%)`
                  : (isPrint ? LIGHT_PALETTE : PALETTE)[idx % PALETTE.length],
              }}
            />
          );
        })}
      </div>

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
          const rowText = isWinner
            ? theme?.cardHighlightText ?? "#FFFFFF"
            : theme?.cardText ?? "#CBD5E1";
          const rowMuted = isWinner
            ? theme?.cardHighlightMutedText ?? "#FFE14D"
            : theme?.cardMutedText ?? "#94A3B8";

          return (
            <ObsidianCard
              key={`${seg.label}-card-${idx}`}
              accentColor={activeAccent}
              theme={theme}
              highlight={isWinner}
              sheenDelay={18 + idx * 10}
              style={{
                padding: "18px 24px",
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
                    backgroundColor: isWinner
                      ? theme?.name === "investigative_noir"
                        ? "#DC2626"
                        : "#FFE14D"
                      : (isPrint ? LIGHT_PALETTE : PALETTE)[idx % PALETTE.length],
                    flexShrink: 0,
                  }}
                />
                <span style={{ fontSize: 32, fontWeight: isWinner ? 800 : 600, color: rowText }}>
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
                    color: isWinner
                      ? theme?.name === "investigative_noir"
                        ? "#DC2626"
                        : "#FFE14D"
                      : rowText,
                  }}
                >
                  {seg.display_amount}
                </span>
                <span
                  style={{
                    fontSize: 24,
                    fontWeight: 700,
                    fontVariantNumeric: "tabular-nums",
                    color: rowMuted,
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
        <span
          style={{
            alignSelf: "flex-start",
            padding: "8px 16px",
            borderRadius: 8,
            backgroundColor: theme?.isLight ? "rgba(255, 253, 248, 0.94)" : "rgba(4, 7, 17, 0.76)",
            border: theme?.isLight ? "2px solid #0B1220" : "1px solid rgba(255, 255, 255, 0.14)",
            fontSize: 26,
            fontWeight: 700,
            color: theme?.isLight ? "#0B1220" : theme?.textMuted ?? "#CBD5E1",
          }}
        >
          {footnote}
        </span>
      ) : null}
    </AbsoluteFill>
  );
};
