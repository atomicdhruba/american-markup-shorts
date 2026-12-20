import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import {
  CONDENSED_FONT,
  ObsidianCard,
  SCENE_PADDING,
  SceneTitleHeader,
} from "../components/MotionPrimitives";
import type { VisualTheme } from "../themes";

type TrendPoint = {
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

export const LineChartScene: React.FC<Props> = ({ data, accentColor, theme }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const isWidescreen = width > height;

  const title = String(data.chart_title ?? "TREND OVER TIME");
  const trendBadge = String(data.trend_badge ?? "").trim();
  const footnote = String(data.footnote ?? "").trim();
  const rawPoints = Array.isArray(data.points) ? (data.points as TrendPoint[]) : [];

  const activeAccent = theme?.accentPrimary ?? accentColor;
  const hotAccent = theme?.accentHot ?? "#FFE14D";
  const isLightCard =
    theme?.name === "editorial_paper" || theme?.name === "cobalt_studio";

  const vbW = isWidescreen ? 960 : 760;
  const vbH = isWidescreen ? 320 : 380;
  const padL = 56;
  const padR = 56;
  const padT = 68;
  const padB = 64;
  const plotW = vbW - padL - padR;
  const plotH = vbH - padT - padB;

  const numericVals = rawPoints.map((p) => Number(p.value) || 0);
  const rawMin = numericVals.length ? Math.min(...numericVals) : 0;
  const rawMax = numericVals.length ? Math.max(...numericVals) : 100;
  const span = rawMax - rawMin || Math.max(1, Math.abs(rawMax));
  const yMin = rawMin - span * 0.14;
  const yMax = rawMax + span * 0.16;
  const ySpan = yMax - yMin || 1;

  const coords = rawPoints.map((p, idx) => {
    const t = rawPoints.length > 1 ? idx / (rawPoints.length - 1) : 0.5;
    const val = Number(p.value) || 0;
    return {
      x: padL + t * plotW,
      y: padT + plotH - ((val - yMin) / ySpan) * plotH,
      label: p.label,
      displayValue: p.display_value,
      highlight: Boolean(p.highlight) || idx === rawPoints.length - 1,
    };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(" ");

  const areaPath =
    coords.length >= 2
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : "";

  let pathLen = 1;
  for (let i = 1; i < coords.length; i++) {
    pathLen += Math.hypot(coords[i].x - coords[i - 1].x, coords[i].y - coords[i - 1].y);
  }

  const drawProgress = interpolate(frame, [3, 24], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const dashOffset = pathLen * (1 - drawProgress);
  const strokeColor = isLightCard ? "#DC2626" : activeAccent;
  const endpointColor = isLightCard ? "#DC2626" : hotAccent;
  const gridColor = isLightCard ? "rgba(11,18,32,0.16)" : "rgba(226,232,240,0.18)";
  const textColor = theme?.cardText ?? "#FFFFFF";
  const mutedColor = theme?.cardMutedText ?? "#CBD5E1";

  const pulse = coords.length > 0 ? 1 + Math.sin(Math.max(0, frame - 22) * 0.25) * 0.14 : 1;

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
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16 }}>
        <SceneTitleHeader
          title={title}
          accentColor={activeAccent}
          theme={theme}
          eyebrow="TREND CURVE"
        />
        {trendBadge ? (
          <div
            style={{
              padding: "10px 18px",
              borderRadius: 10,
              backgroundColor: hotAccent,
              color: "#050811",
              fontFamily: CONDENSED_FONT,
              fontSize: 30,
              fontWeight: 800,
              letterSpacing: "0.06em",
              whiteSpace: "nowrap",
              transform: `scale(${interpolate(drawProgress, [0.4, 1], [0.85, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })})`,
              opacity: interpolate(drawProgress, [0.3, 0.85], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            }}
          >
            {trendBadge.toUpperCase()}
          </div>
        ) : null}
      </div>

      <ObsidianCard
        accentColor={activeAccent}
        theme={theme}
        sheenDelay={20}
        style={{
          width: "100%",
          padding: isWidescreen ? "24px 28px" : "30px 20px",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <svg
          width="100%"
          height={isWidescreen ? 320 : 380}
          viewBox={`0 0 ${vbW} ${vbH}`}
          style={{ display: "block", overflow: "visible" }}
        >
          <defs>
            <linearGradient id="amLineAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity={isLightCard ? 0.24 : 0.34} />
              <stop offset="100%" stopColor={strokeColor} stopOpacity={0.0} />
            </linearGradient>
          </defs>

          {[0, 0.33, 0.66, 1].map((g) => {
            const gy = padT + plotH * g;
            return (
              <line
                key={g}
                x1={padL}
                y1={gy}
                x2={vbW - padR}
                y2={gy}
                stroke={gridColor}
                strokeWidth="1.5"
                strokeDasharray={g === 1 ? undefined : "6 6"}
              />
            );
          })}

          {areaPath ? (
            <path
              d={areaPath}
              fill="url(#amLineAreaGrad)"
              opacity={interpolate(drawProgress, [0.25, 1], [0, 1], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
              })}
            />
          ) : null}

          {linePath ? (
            <path
              d={linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth={7}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={pathLen}
              strokeDashoffset={dashOffset}
            />
          ) : null}

          {coords.map((pt, idx) => {
            const tPos = coords.length > 1 ? idx / (coords.length - 1) : 0;
            const dotOp = interpolate(drawProgress, [Math.max(0, tPos - 0.1), Math.min(1, tPos + 0.12)], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            });
            const isLast = idx === coords.length - 1;
            const showVal = isLast || idx === 0 || pt.highlight || coords.length <= 4;

            return (
              <g key={`${pt.label}-${idx}`} opacity={dotOp}>
                {isLast ? (
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={18 * pulse}
                    fill={endpointColor}
                    opacity={0.22}
                  />
                ) : null}
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={pt.highlight ? 10 : 7}
                  fill={pt.highlight ? endpointColor : textColor}
                  stroke={isLightCard ? "#FFFFFF" : "#070B14"}
                  strokeWidth={3}
                />
                {showVal ? (
                  <text
                    x={pt.x}
                    y={Math.max(24, pt.y - 22)}
                    textAnchor={idx === 0 ? "start" : isLast ? "end" : "middle"}
                    fontFamily={CONDENSED_FONT}
                    fontSize={pt.highlight ? 34 : 26}
                    fontWeight={800}
                    fill={pt.highlight ? (isLightCard ? "#0B1220" : hotAccent) : textColor}
                  >
                    {pt.displayValue}
                  </text>
                ) : null}
                <text
                  x={pt.x}
                  y={vbH - 18}
                  textAnchor={idx === 0 ? "start" : isLast ? "end" : "middle"}
                  fontFamily={CONDENSED_FONT}
                  fontSize={24}
                  fontWeight={700}
                  fill={mutedColor}
                >
                  {pt.label}
                </text>
              </g>
            );
          })}
        </svg>

        {footnote ? (
          <div
            style={{
              fontFamily: CONDENSED_FONT,
              fontSize: 23,
              fontWeight: 600,
              letterSpacing: "0.03em",
              color: mutedColor,
              borderTop: `1px solid ${gridColor}`,
              paddingTop: 12,
            }}
          >
            {footnote}
          </div>
        ) : null}
      </ObsidianCard>
    </AbsoluteFill>
  );
};
