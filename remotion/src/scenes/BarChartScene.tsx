import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import {
  CONDENSED_FONT,
  ObsidianCard,
  SCENE_PADDING,
  SceneTitleHeader,
} from "../components/MotionPrimitives";
import type { VisualTheme } from "../themes";

type BarItem = {
  label: string;
  value: number;
  display_value: string;
  highlight?: boolean;
};

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
  readonly theme?: VisualTheme;
};

export const BarChartScene: React.FC<Props> = ({ data, accentColor, theme }) => {
  const frame = useCurrentFrame();

  const title = String(data.chart_title ?? "COMPARISON");
  const footnote = String(data.footnote ?? "");
  const rawBars = Array.isArray(data.bars) ? (data.bars as BarItem[]) : [];
  const maxVal = Math.max(1, ...rawBars.map((b) => Number(b.value) || 1));

  const activeAccent = theme?.accentPrimary ?? accentColor;
  const hotAccent = theme?.accentHot ?? "#FFE14D";
  const isLightCard =
    theme?.name === "editorial_paper" || theme?.name === "cobalt_studio";

  return (
    <AbsoluteFill
      style={{
        padding: SCENE_PADDING,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 24,
      }}
    >
      <SceneTitleHeader
        title={title}
        accentColor={activeAccent}
        theme={theme}
        eyebrow="DATA BREAKDOWN"
      />

      <ObsidianCard
        accentColor={activeAccent}
        theme={theme}
        sheenDelay={18}
        style={{
          width: "100%",
          padding: "32px 30px",
          display: "flex",
          flexDirection: "column",
          gap: 26,
        }}
      >
        <svg
          width="100%"
          height="100%"
          viewBox="0 0 800 320"
          preserveAspectRatio="none"
          style={{ position: "absolute", inset: 0, opacity: isLightCard ? 0.18 : 0.14, pointerEvents: "none" }}
        >
          {[200, 400, 600].map((x) => (
            <line
              key={x}
              x1={x}
              y1="0"
              x2={x}
              y2="320"
              stroke={isLightCard ? "#0B1220" : "#E2E8F0"}
              strokeWidth="1.5"
              strokeDasharray="6 6"
            />
          ))}
        </svg>

        {rawBars.map((bar, idx) => {
          const delay = idx * 4;
          const grow = interpolate(frame, [delay, delay + 16], [0, 1], {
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
                    color: isWinner
                      ? theme?.cardText ?? "#FFFFFF"
                      : theme?.cardMutedText ?? "#CBD5E1",
                  }}
                >
                  {bar.label}
                </span>
                <span
                  style={{
                    fontFamily: CONDENSED_FONT,
                    fontSize: 40,
                    fontWeight: 800,
                    fontVariantNumeric: "tabular-nums",
                    color: isWinner
                      ? isLightCard
                        ? hotAccent
                        : "#FFE14D"
                      : theme?.cardMutedText ?? "#94A3B8",
                    letterSpacing: "0.02em",
                  }}
                >
                  {bar.display_value}
                </span>
              </div>
              <div
                style={{
                  width: "100%",
                  height: 36,
                  borderRadius: isLightCard ? 8 : 12,
                  backgroundColor: isLightCard
                    ? "rgba(11, 18, 32, 0.1)"
                    : "rgba(148, 163, 184, 0.14)",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${widthPct}%`,
                    height: "100%",
                    borderRadius: isLightCard ? 8 : 12,
                    background: isWinner
                      ? `linear-gradient(90deg, ${activeAccent} 0%, ${hotAccent} 100%)`
                      : isLightCard
                        ? "#94A3B8"
                        : "linear-gradient(90deg, #334155 0%, #64748B 100%)",
                    borderRight: isWinner && !isLightCard ? "4px solid #FFFFFF" : "none",
                  }}
                />
              </div>
            </div>
          );
        })}
      </ObsidianCard>

      {footnote ? (
        <div
          style={{
            padding: "12px 18px",
            borderLeft: `5px solid ${hotAccent}`,
            backgroundColor: theme?.cardBg ?? "rgba(6, 10, 22, 0.85)",
            border: theme?.isLight ? "2px solid #0B1220" : undefined,
            borderRadius: "0 12px 12px 0",
          }}
        >
          <span
            style={{
              fontSize: 28,
              fontWeight: 700,
              color: theme?.cardText ?? "#CBD5E1",
            }}
          >
            {footnote}
          </span>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
