import React from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { RenderedScene } from "../schema";
import type { VisualTheme } from "../themes";
import { CONDENSED_FONT, DISPLAY_FONT, KineticRule } from "./MotionPrimitives";

type Props = {
  readonly scene: RenderedScene;
  readonly sceneIndex: number;
  readonly totalScenes: number;
  readonly accentColor: string;
  readonly theme?: VisualTheme;
};

type ReceiptItem = {
  label: string;
  amount: string;
  highlight?: boolean;
  tag?: string;
};

type SplitSegment = {
  label: string;
  share_pct: number;
  display_amount: string;
  highlight?: boolean;
};

type BarItem = {
  label: string;
  value: number;
  display_value: string;
  highlight?: boolean;
};

type TrendPoint = {
  label: string;
  value: number;
  display_value: string;
  highlight?: boolean;
};

type FlowStep = {
  title: string;
  detail: string;
};

type TimelineEvent = {
  year: string;
  event: string;
  detail: string;
};

type TableRow = {
  feature: string;
  left_value: string;
  right_value: string;
  winner: "left" | "right" | "tie";
};

const HOT_YELLOW = "#FFE14D";
const INK_DARK = "#0B1220";
const PAPER_GLASS_BG = "rgba(250, 248, 242, 0.90)";
const PAPER_SOLID = "#FAF8F2";
const DARK_GLASS_BG = "rgba(7, 11, 24, 0.78)";
const SIGNAL_RED = "#DC2626";

function cleanText(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\u2013\u2014]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveHudAccent(theme: VisualTheme | undefined, fallback: string): string {
  if (theme?.name === "editorial_paper") {
    return "#38BDF8";
  }
  if (theme?.name === "investigative_noir") {
    return "#F59E0B";
  }
  if (theme?.name === "cobalt_studio") {
    return "#FF5E3A";
  }
  return fallback || "#38BDF8";
}

function buildRuleTheme(accent: string): VisualTheme {
  return {
    name: "cobalt_studio",
    isLight: false,
    bgBase: "#070B18",
    bgGradient: "linear-gradient(160deg, #070B18 0%, #050811 100%)",
    gridLineColor: "rgba(255, 255, 255, 0.08)",
    dotColor: "rgba(56, 189, 248, 0.25)",
    scanColor: "rgba(56, 189, 248, 0.35)",
    glowPrimary: accent,
    glowSecondary: HOT_YELLOW,
    textPrimary: "#FFFFFF",
    textMuted: "#CBD5E1",
    textShadow: "0 4px 16px rgba(0, 0, 0, 0.85)",
    accentPrimary: accent,
    accentHot: HOT_YELLOW,
    accentHighlighter: HOT_YELLOW,
    onAccentText: INK_DARK,
    cardBg: DARK_GLASS_BG,
    cardHighlightBg: DARK_GLASS_BG,
    cardBorder: "1.5px solid rgba(255, 255, 255, 0.16)",
    cardHighlightBorder: `1.5px solid ${accent}B8`,
    cardText: "#FFFFFF",
    cardMutedText: "#CBD5E1",
    cardHighlightText: "#FFFFFF",
    cardHighlightMutedText: HOT_YELLOW,
    cardShadow: "0 12px 28px rgba(2, 6, 20, 0.42)",
    cardHighlightShadow: `0 12px 28px rgba(2, 6, 20, 0.48), 0 0 18px ${accent}22`,
    paperBg: PAPER_SOLID,
    paperBorder: INK_DARK,
    paperText: INK_DARK,
    paperMutedText: "#475569",
    scrimGradient: "none",
    badgeBg: "rgba(7, 11, 24, 0.84)",
    badgeText: "#F8FAFC",
    badgeBorder: `${accent}88`,
    videoGradeColor: "rgba(0, 0, 0, 0)",
    videoGlowColor: "rgba(0, 0, 0, 0)",
    decorStyle: "tech_hud",
  };
}

function pickPrioritizedRows<T extends { highlight?: boolean }>(
  items: readonly T[],
  maxCount: number
): T[] {
  if (items.length <= maxCount) {
    return [...items];
  }
  const picked = new Set<number>();
  items.forEach((item, idx) => {
    if (item.highlight && picked.size < maxCount) {
      picked.add(idx);
    }
  });
  for (let i = 0; i < items.length && picked.size < maxCount; i++) {
    picked.add(i);
  }
  return items.filter((_, idx) => picked.has(idx));
}

const HudGlassPanel: React.FC<{
  readonly accent: string;
  readonly highlight?: boolean;
  readonly maxHeight?: number;
  readonly style?: React.CSSProperties;
  readonly children: React.ReactNode;
}> = ({ accent, highlight = false, maxHeight = 138, style, children }) => (
  <div
    style={{
      position: "relative",
      width: "100%",
      maxHeight,
      boxSizing: "border-box",
      borderRadius: 14,
      backgroundColor: DARK_GLASS_BG,
      backdropFilter: "blur(10px)",
      WebkitBackdropFilter: "blur(10px)",
      border: highlight
        ? `1.5px solid ${accent}C4`
        : "1.5px solid rgba(255, 255, 255, 0.16)",
      borderLeft: `3.5px solid ${highlight ? HOT_YELLOW : accent}`,
      boxShadow: highlight
        ? `0 10px 26px rgba(2, 6, 20, 0.44), 0 0 18px ${accent}20`
        : "0 10px 24px rgba(2, 6, 20, 0.38)",
      overflow: "hidden",
      ...style,
    }}
  >
    <div
      style={{
        position: "absolute",
        top: 0,
        left: 16,
        right: 16,
        height: 1,
        background:
          "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.28) 50%, transparent 100%)",
        pointerEvents: "none",
      }}
    />
    {children}
  </div>
);

const HudPaperStrip: React.FC<{
  readonly accentColor?: string;
  readonly maxHeight?: number;
  readonly style?: React.CSSProperties;
  readonly children: React.ReactNode;
}> = ({ accentColor = SIGNAL_RED, maxHeight = 138, style, children }) => (
  <div
    style={{
      position: "relative",
      width: "100%",
      maxHeight,
      boxSizing: "border-box",
      borderRadius: 12,
      backgroundColor: PAPER_GLASS_BG,
      backdropFilter: "blur(8px)",
      WebkitBackdropFilter: "blur(8px)",
      color: INK_DARK,
      border: "1.5px solid rgba(11, 18, 32, 0.72)",
      borderLeft: `4px solid ${accentColor}`,
      boxShadow: "0 10px 24px rgba(2, 6, 20, 0.36)",
      overflow: "hidden",
      ...style,
    }}
  >
    {children}
  </div>
);

const SerratedEdge: React.FC<{ readonly fill: string; readonly flip?: boolean }> = ({
  fill,
  flip = false,
}) => (
  <svg
    width="100%"
    height="5"
    viewBox="0 0 800 5"
    preserveAspectRatio="none"
    style={{
      display: "block",
      transform: flip ? "rotate(180deg)" : "none",
    }}
  >
    <polygon
      fill={fill}
      points="0,5 16,0 32,5 48,0 64,5 80,0 96,5 112,0 128,5 144,0 160,5 176,0 192,5 208,0 224,5 240,0 256,5 272,0 288,5 304,0 320,5 336,0 352,5 368,0 384,5 400,0 416,5 432,0 448,5 464,0 480,5 496,0 512,5 528,0 544,5 560,0 576,5 592,0 608,5 624,0 640,5 656,0 672,5 688,0 704,5 720,0 736,5 752,0 768,5 784,0 800,5"
    />
  </svg>
);

const CompactHeader: React.FC<{
  readonly eyebrow: string;
  readonly title: string;
  readonly accent: string;
  readonly rightSlot?: React.ReactNode;
}> = ({ eyebrow, title, accent, rightSlot }) => (
  <div
    style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 10,
      minHeight: 22,
    }}
  >
    <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0, flex: 1 }}>
      <span
        style={{
          fontFamily: CONDENSED_FONT,
          fontSize: 12,
          fontWeight: 800,
          letterSpacing: "0.11em",
          color: INK_DARK,
          backgroundColor: accent,
          padding: "2px 7px",
          borderRadius: 4,
          lineHeight: 1.15,
          whiteSpace: "nowrap",
          flexShrink: 0,
        }}
      >
        {eyebrow.toUpperCase()}
      </span>
      <span
        style={{
          fontSize: title.length > 34 ? 16 : 18,
          fontWeight: 800,
          lineHeight: 1.1,
          color: "#FFFFFF",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {title}
      </span>
    </div>
    {rightSlot ? <div style={{ flexShrink: 0 }}>{rightSlot}</div> : null}
  </div>
);

const HookSplitDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
  readonly ruleTheme: VisualTheme;
}> = ({ data, accent, ruleTheme }) => {
  const frame = useCurrentFrame();
  const kicker = cleanText(data.kicker || "MONEY MATH").toUpperCase();
  const headline = cleanText(data.headline || "");
  const leftLabel = cleanText(data.left_label || "EXPECTED").toUpperCase();
  const leftValue = cleanText(data.left_value || "$0");
  const rightLabel = cleanText(data.right_label || "ACTUAL").toUpperCase();
  const rightValue = cleanText(data.right_value || "$100");
  const rawDelta = cleanText(data.delta_label || data.callout_badge || "");

  // Zero overshoot at frame 0 for a crisp grounded thumbnail
  const revealLine = interpolate(frame, [2, 16], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  const rightFontSize =
    rightValue.length > 10 ? 28 : rightValue.length > 7 ? 34 : rightValue.length > 4 ? 38 : 42;
  const leftFontSize = leftValue.length > 9 ? 22 : leftValue.length > 6 ? 26 : 30;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 174 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          height: 24,
        }}
      >
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "3px 10px",
            borderRadius: 5,
            backgroundColor: accent,
            color: INK_DARK,
            fontFamily: CONDENSED_FONT,
            fontSize: 14,
            fontWeight: 800,
            letterSpacing: "0.09em",
            lineHeight: 1,
            whiteSpace: "nowrap",
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              backgroundColor: INK_DARK,
            }}
          />
          {kicker}
        </span>

        {rawDelta ? (
          <span
            style={{
              padding: "3px 10px",
              borderRadius: 5,
              backgroundColor: SIGNAL_RED,
              color: "#FFFFFF",
              fontFamily: CONDENSED_FONT,
              fontSize: 14,
              fontWeight: 800,
              letterSpacing: "0.08em",
              lineHeight: 1,
              boxShadow: "0 4px 14px rgba(220, 38, 38, 0.38)",
              whiteSpace: "nowrap",
            }}
          >
            {rawDelta.toUpperCase()}
          </span>
        ) : null}
      </div>

      <HudGlassPanel
        accent={accent}
        highlight
        maxHeight={148}
        style={{
          padding: "10px 18px 11px 18px",
          display: "flex",
          flexDirection: "column",
          gap: 8,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 14,
            flexWrap: "nowrap",
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignItems: "baseline",
              gap: 9,
              padding: "5px 12px",
              borderRadius: 8,
              backgroundColor: "rgba(220, 38, 38, 0.22)",
              border: "1px solid rgba(248, 113, 113, 0.65)",
              minWidth: 0,
              flexShrink: 0,
            }}
          >
            <span
              style={{
                fontFamily: CONDENSED_FONT,
                fontSize: 13,
                fontWeight: 800,
                letterSpacing: "0.08em",
                color: "#FCA5A5",
                whiteSpace: "nowrap",
              }}
            >
              {leftLabel}
            </span>
            <span
              style={{
                fontFamily: DISPLAY_FONT,
                fontSize: leftFontSize,
                lineHeight: 1,
                color: "#F1F5F9",
                textDecoration: "line-through",
                textDecorationColor: "#EF4444",
                textDecorationThickness: "2.5px",
                whiteSpace: "nowrap",
              }}
            >
              {leftValue}
            </span>
          </div>

          <svg
            width="36"
            height="18"
            viewBox="0 0 36 18"
            style={{ flexShrink: 0, opacity: 0.72 + 0.28 * revealLine }}
          >
            <line
              x1="2"
              y1="9"
              x2="27"
              y2="9"
              stroke={HOT_YELLOW}
              strokeWidth="3"
              strokeLinecap="round"
            />
            <polygon points="24,3 35,9 24,15" fill={HOT_YELLOW} />
          </svg>

          <div
            style={{
              display: "inline-flex",
              alignItems: "baseline",
              justifyContent: "flex-end",
              gap: 10,
              minWidth: 0,
              flex: 1,
            }}
          >
            <span
              style={{
                fontFamily: CONDENSED_FONT,
                fontSize: 13,
                fontWeight: 800,
                letterSpacing: "0.09em",
                color: "#CBD5E1",
                whiteSpace: "nowrap",
              }}
            >
              {rightLabel}
            </span>
            <span
              style={{
                fontFamily: DISPLAY_FONT,
                fontSize: rightFontSize,
                lineHeight: 0.94,
                letterSpacing: "-0.01em",
                color: HOT_YELLOW,
                textShadow: "0 4px 18px rgba(255, 225, 77, 0.30)",
                whiteSpace: "nowrap",
              }}
            >
              {rightValue}
            </span>
          </div>
        </div>

        <KineticRule accentColor={accent} theme={ruleTheme} startFrame={0} maxWidth="100%" />

        {headline ? (
          <h1
            style={{
              margin: 0,
              fontSize: headline.length > 44 ? 19 : 22,
              lineHeight: 1.08,
              letterSpacing: "-0.015em",
              fontWeight: 800,
              color: "#FFFFFF",
              display: "-webkit-box",
              WebkitLineClamp: headline.length > 44 ? 2 : 1,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {headline}
          </h1>
        ) : null}
      </HudGlassPanel>
    </div>
  );
};

const ReceiptDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly durationInFrames: number;
  readonly scene: RenderedScene;
}> = ({ data, durationInFrames, scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const title = cleanText(data.receipt_title || "CUSTOMER RECEIPT").toUpperCase();
  const receiptMeta = cleanText(
    data.receipt_code || scene.propSublabel || scene.calloutMetric || "AUDIT"
  ).toUpperCase();
  const rawItems = Array.isArray(data.items) ? (data.items as ReceiptItem[]) : [];
  const items = pickPrioritizedRows(rawItems, 2);

  const totalLabel = cleanText(data.total_label || "TOTAL").toUpperCase();
  const totalValue = cleanText(data.total_value || "$0.00");
  const stampText = cleanText(data.stamp_text || "HIDDEN FEE").toUpperCase();

  const stampAt = Math.max(12, Math.min(22, Math.floor(durationInFrames * 0.42)));
  const stampSpring = spring({
    frame: Math.max(0, frame - stampAt),
    fps,
    config: { damping: 10, stiffness: 280 },
  });
  const stampVisible = frame >= stampAt;
  const recoil =
    frame >= stampAt && frame < stampAt + 6
      ? Math.sin((frame - stampAt) * 2.1) * interpolate(frame, [stampAt, stampAt + 6], [2, 0])
      : 0;

  return (
    <div
      style={{
        position: "relative",
        transform: `translateY(${recoil}px)`,
        filter: "drop-shadow(0 10px 22px rgba(2, 6, 20, 0.40))",
        maxHeight: 138,
        overflow: "hidden",
      }}
    >
      <SerratedEdge fill={PAPER_GLASS_BG} />
      <div
        style={{
          position: "relative",
          backgroundColor: PAPER_GLASS_BG,
          backdropFilter: "blur(8px)",
          WebkitBackdropFilter: "blur(8px)",
          color: INK_DARK,
          padding: "5px 16px 5px 16px",
          borderLeft: `4px solid ${SIGNAL_RED}`,
          borderRight: "1.5px solid rgba(11, 18, 32, 0.65)",
          display: "flex",
          flexDirection: "column",
          gap: 3,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "1.5px dashed #94A3B8",
            paddingBottom: 3,
            gap: 8,
          }}
        >
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
            <span
              style={{
                fontFamily: CONDENSED_FONT,
                fontSize: 12,
                fontWeight: 800,
                letterSpacing: "0.1em",
                color: "#64748B",
                whiteSpace: "nowrap",
              }}
            >
              {receiptMeta}
            </span>
            <span
              style={{
                fontFamily: CONDENSED_FONT,
                fontSize: 18,
                fontWeight: 800,
                letterSpacing: "0.04em",
                color: INK_DARK,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {title}
            </span>
          </div>
          <span
            style={{
              fontSize: 11,
              fontWeight: 800,
              padding: "2px 7px",
              borderRadius: 4,
              backgroundColor: INK_DARK,
              color: HOT_YELLOW,
              flexShrink: 0,
            }}
          >
            USD
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          {items.map((item, idx) => {
            const delay = 2 + idx * 5;
            const rowProgress = interpolate(frame, [delay, delay + 8], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(0.16, 1, 0.3, 1),
            });
            const wipe = interpolate(frame, [delay + 3, delay + 14], [0, 100], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(0.22, 1, 0.36, 1),
            });
            const isFee = Boolean(item.highlight);
            const tag = cleanText(item.tag);

            return (
              <div
                key={`${cleanText(item.label)}-${idx}`}
                style={{
                  position: "relative",
                  overflow: "hidden",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: isFee ? "2px 8px" : "1px 4px",
                  borderRadius: 5,
                  border: isFee ? "1px solid rgba(225, 29, 72, 0.60)" : "none",
                  opacity: rowProgress,
                  transform: `translateX(${(1 - rowProgress) * -10}px)`,
                  minHeight: 24,
                }}
              >
                {isFee ? (
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      width: `${wipe}%`,
                      background:
                        "linear-gradient(90deg, rgba(254, 240, 138, 0.78) 0%, rgba(254, 205, 211, 0.70) 100%)",
                    }}
                  />
                ) : null}
                <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                  <span
                    style={{
                      fontSize: 16,
                      fontWeight: isFee ? 800 : 600,
                      color: isFee ? "#9F1239" : INK_DARK,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {cleanText(item.label)}
                  </span>
                  {tag ? (
                    <span
                      style={{
                        fontFamily: CONDENSED_FONT,
                        fontSize: 11,
                        fontWeight: 800,
                        letterSpacing: "0.06em",
                        padding: "1px 5px",
                        borderRadius: 3,
                        backgroundColor: isFee ? "#E11D48" : "#E2E8F0",
                        color: isFee ? "#FFFFFF" : "#334155",
                        whiteSpace: "nowrap",
                        flexShrink: 0,
                      }}
                    >
                      {tag.toUpperCase()}
                    </span>
                  ) : null}
                </div>
                <span
                  style={{
                    position: "relative",
                    fontFamily: CONDENSED_FONT,
                    fontSize: 20,
                    fontWeight: 800,
                    fontVariantNumeric: "tabular-nums",
                    color: isFee ? "#9F1239" : INK_DARK,
                    flexShrink: 0,
                  }}
                >
                  {cleanText(item.amount)}
                </span>
              </div>
            );
          })}
        </div>

        <div
          style={{
            borderTop: "1.5px dashed #94A3B8",
            paddingTop: 3,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
          }}
        >
          <span style={{ fontSize: 14, fontWeight: 800, color: "#334155", letterSpacing: "0.05em" }}>
            {totalLabel}
          </span>
          <span
            style={{
              fontFamily: DISPLAY_FONT,
              fontSize: 24,
              lineHeight: 1,
              fontVariantNumeric: "tabular-nums",
              color: INK_DARK,
            }}
          >
            {totalValue}
          </span>
        </div>

        {stampVisible ? (
          <div
            style={{
              position: "absolute",
              right: 68,
              top: 2,
              padding: "2px 8px",
              borderRadius: 4,
              background: "linear-gradient(135deg, #FF2A4B 0%, #BE123C 100%)",
              border: "1.5px solid #FFF1F2",
              color: "#FFFFFF",
              fontFamily: CONDENSED_FONT,
              fontSize: 13,
              fontWeight: 800,
              letterSpacing: "0.07em",
              boxShadow: "0 4px 12px rgba(225, 29, 72, 0.42)",
              transform: `rotate(-5deg) scale(${interpolate(stampSpring, [0, 1], [1.6, 1])})`,
              opacity: interpolate(stampSpring, [0, 0.35, 1], [0, 1, 1]),
              pointerEvents: "none",
            }}
          >
            {stampText}
          </div>
        ) : null}
      </div>
      <SerratedEdge fill={PAPER_GLASS_BG} flip />
    </div>
  );
};

const DollarSplitDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
}> = ({ data, accent }) => {
  const frame = useCurrentFrame();
  const title = cleanText(data.split_title || "WHERE YOUR DOLLAR GOES").toUpperCase();
  const totalBill = cleanText(data.total_bill || "$100");
  const rawSegments = Array.isArray(data.segments) ? (data.segments as SplitSegment[]) : [];
  const totalPct = Math.max(
    1,
    rawSegments.reduce((acc, s) => acc + (Number(s.share_pct) || 0), 0)
  );
  const heroSegment = rawSegments.find((s) => s.highlight) ?? rawSegments[0] ?? { share_pct: 50 };
  const heroPct = Math.round(((Number(heroSegment.share_pct) || 0) / totalPct) * 100);

  const barGrow = interpolate(frame, [2, 20], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  const ringR = 14;
  const ringCirc = 2 * Math.PI * ringR;
  const ringDash = ringCirc * (heroPct / 100) * barGrow;
  const mutedPalette = ["#334155", "#475569", "#64748B", "#1E293B"];
  const ledgerRows = pickPrioritizedRows(rawSegments, 2);

  return (
    <HudGlassPanel
      accent={accent}
      highlight
      style={{
        padding: "8px 16px 9px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <CompactHeader
        eyebrow="DOLLAR SPLIT"
        title={title}
        accent={accent}
        rightSlot={
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <svg width="34" height="34" viewBox="0 0 36 36">
              <circle
                cx="18"
                cy="18"
                r={ringR}
                fill="none"
                stroke="rgba(148,163,184,0.28)"
                strokeWidth="4.5"
              />
              <circle
                cx="18"
                cy="18"
                r={ringR}
                fill="none"
                stroke={HOT_YELLOW}
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray={`${ringDash} ${ringCirc}`}
                transform="rotate(-90 18 18)"
              />
              <text
                x="18"
                y="21.5"
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="9.5"
                fontWeight="800"
              >
                {Math.round(heroPct * barGrow)}%
              </text>
            </svg>
            <span
              style={{
                fontFamily: DISPLAY_FONT,
                fontSize: 26,
                color: HOT_YELLOW,
                lineHeight: 1,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {totalBill}
            </span>
          </div>
        }
      />

      <div
        style={{
          width: "100%",
          height: 15,
          borderRadius: 6,
          backgroundColor: "rgba(5, 8, 18, 0.85)",
          border: "1px solid rgba(255,255,255,0.16)",
          padding: 2,
          display: "flex",
          gap: 3,
          overflow: "hidden",
        }}
      >
        {rawSegments.map((seg, idx) => {
          const pct = Math.max(4, ((Number(seg.share_pct) || 1) / totalPct) * 100 * barGrow);
          const isWinner = Boolean(seg.highlight);
          return (
            <div
              key={`${cleanText(seg.label)}-${idx}`}
              style={{
                width: `${pct}%`,
                height: "100%",
                borderRadius: 4,
                background: isWinner
                  ? `linear-gradient(90deg, ${accent} 0%, ${HOT_YELLOW} 100%)`
                  : mutedPalette[idx % mutedPalette.length],
              }}
            />
          );
        })}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, ledgerRows.length)}, 1fr)`, gap: 8 }}>
        {ledgerRows.map((seg, idx) => {
          const isWinner = Boolean(seg.highlight);
          return (
            <div
              key={`row-${cleanText(seg.label)}-${idx}`}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
                padding: "4px 10px",
                borderRadius: 7,
                backgroundColor: isWinner
                  ? "rgba(255, 225, 77, 0.14)"
                  : "rgba(255, 255, 255, 0.06)",
                border: isWinner
                  ? `1px solid ${HOT_YELLOW}B8`
                  : "1px solid rgba(255,255,255,0.10)",
                minWidth: 0,
              }}
            >
              <span
                style={{
                  fontSize: 16,
                  fontWeight: isWinner ? 800 : 600,
                  color: isWinner ? "#FFFFFF" : "#CBD5E1",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {cleanText(seg.label)}
              </span>
              <span
                style={{
                  fontFamily: CONDENSED_FONT,
                  fontSize: 20,
                  fontWeight: 800,
                  fontVariantNumeric: "tabular-nums",
                  color: isWinner ? HOT_YELLOW : "#FFFFFF",
                  flexShrink: 0,
                }}
              >
                {cleanText(seg.display_amount)}
              </span>
            </div>
          );
        })}
      </div>
    </HudGlassPanel>
  );
};

const BarChartDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
}> = ({ data, accent }) => {
  const frame = useCurrentFrame();
  const title = cleanText(data.chart_title || "DATA BREAKDOWN").toUpperCase();
  const rawBars = Array.isArray(data.bars) ? (data.bars as BarItem[]) : [];
  const bars = pickPrioritizedRows(rawBars, 2);
  const maxVal = Math.max(1, ...bars.map((b) => Number(b.value) || 1));

  return (
    <HudGlassPanel
      accent={accent}
      style={{
        padding: "8px 16px 9px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <CompactHeader eyebrow="BREAKDOWN" title={title} accent={accent} />

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {bars.map((bar, idx) => {
          const delay = idx * 4;
          const grow = interpolate(frame, [delay, delay + 14], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.bezier(0.16, 1, 0.3, 1),
          });
          const widthPct = Math.max(8, ((Number(bar.value) || 1) / maxVal) * 100 * grow);
          const isWinner = Boolean(bar.highlight);

          return (
            <div
              key={`${cleanText(bar.label)}-${idx}`}
              style={{ display: "flex", flexDirection: "column", gap: 2 }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                <span
                  style={{
                    fontSize: 16,
                    fontWeight: isWinner ? 800 : 600,
                    color: isWinner ? "#FFFFFF" : "#CBD5E1",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {cleanText(bar.label)}
                </span>
                <span
                  style={{
                    fontFamily: DISPLAY_FONT,
                    fontSize: 21,
                    lineHeight: 1,
                    fontVariantNumeric: "tabular-nums",
                    color: isWinner ? HOT_YELLOW : "#CBD5E1",
                    flexShrink: 0,
                  }}
                >
                  {cleanText(bar.display_value)}
                </span>
              </div>
              <div
                style={{
                  width: "100%",
                  height: 11,
                  borderRadius: 5,
                  backgroundColor: "rgba(148, 163, 184, 0.16)",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${widthPct}%`,
                    height: "100%",
                    borderRadius: 5,
                    background: isWinner
                      ? `linear-gradient(90deg, ${accent} 0%, ${HOT_YELLOW} 100%)`
                      : "linear-gradient(90deg, #334155 0%, #64748B 100%)",
                    borderRight: isWinner ? "2.5px solid #FFFFFF" : "none",
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </HudGlassPanel>
  );
};

const LineChartDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
}> = ({ data, accent }) => {
  const frame = useCurrentFrame();
  const title = cleanText(data.chart_title || "TREND OVER TIME").toUpperCase();
  const trendBadge = cleanText(data.trend_badge);
  const rawPoints = Array.isArray(data.points) ? (data.points as TrendPoint[]) : [];

  const vbW = 820;
  const vbH = 82;
  const padL = 32;
  const padR = 32;
  const padT = 22;
  const padB = 20;
  const plotW = vbW - padL - padR;
  const plotH = vbH - padT - padB;

  const vals = rawPoints.map((p) => Number(p.value) || 0);
  const rawMin = vals.length ? Math.min(...vals) : 0;
  const rawMax = vals.length ? Math.max(...vals) : 100;
  const span = rawMax - rawMin || Math.max(1, Math.abs(rawMax));
  const yMin = rawMin - span * 0.16;
  const yMax = rawMax + span * 0.18;
  const ySpan = yMax - yMin || 1;

  const coords = rawPoints.map((p, idx) => {
    const t = rawPoints.length > 1 ? idx / (rawPoints.length - 1) : 0.5;
    const val = Number(p.value) || 0;
    return {
      x: padL + t * plotW,
      y: padT + plotH - ((val - yMin) / ySpan) * plotH,
      label: cleanText(p.label),
      displayValue: cleanText(p.display_value),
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

  const drawProgress = interpolate(frame, [2, 22], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const dashOffset = pathLen * (1 - drawProgress);
  const pulse = coords.length > 0 ? 1 + Math.sin(Math.max(0, frame - 20) * 0.25) * 0.15 : 1;

  return (
    <HudGlassPanel
      accent={accent}
      style={{
        padding: "8px 16px 6px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 3,
      }}
    >
      <CompactHeader
        eyebrow="TREND"
        title={title}
        accent={accent}
        rightSlot={
          trendBadge ? (
            <span
              style={{
                padding: "2px 8px",
                borderRadius: 5,
                backgroundColor: HOT_YELLOW,
                color: INK_DARK,
                fontFamily: CONDENSED_FONT,
                fontSize: 13,
                fontWeight: 800,
                letterSpacing: "0.06em",
                whiteSpace: "nowrap",
              }}
            >
              {trendBadge.toUpperCase()}
            </span>
          ) : null
        }
      />

      <svg
        width="100%"
        height={82}
        viewBox={`0 0 ${vbW} ${vbH}`}
        style={{ display: "block", overflow: "visible" }}
      >
        <defs>
          <linearGradient id="amHudLineAreaCompact" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity={0.34} />
            <stop offset="100%" stopColor={accent} stopOpacity={0.0} />
          </linearGradient>
        </defs>

        {[0, 1].map((g) => (
          <line
            key={g}
            x1={padL}
            y1={padT + plotH * g}
            x2={vbW - padR}
            y2={padT + plotH * g}
            stroke="rgba(226,232,240,0.16)"
            strokeWidth="1"
            strokeDasharray={g === 1 ? undefined : "4 4"}
          />
        ))}

        {areaPath ? (
          <path
            d={areaPath}
            fill="url(#amHudLineAreaCompact)"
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
            stroke={accent}
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={pathLen}
            strokeDashoffset={dashOffset}
          />
        ) : null}

        {coords.map((pt, idx) => {
          const tPos = coords.length > 1 ? idx / (coords.length - 1) : 0;
          const dotOp = interpolate(
            drawProgress,
            [Math.max(0, tPos - 0.1), Math.min(1, tPos + 0.12)],
            [0, 1],
            { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
          );
          const isLast = idx === coords.length - 1;
          const showVal = isLast || idx === 0 || pt.highlight;

          return (
            <g key={`${pt.label}-${idx}`} opacity={dotOp}>
              {isLast ? (
                <circle cx={pt.x} cy={pt.y} r={9 * pulse} fill={HOT_YELLOW} opacity={0.28} />
              ) : null}
              <circle
                cx={pt.x}
                cy={pt.y}
                r={pt.highlight ? 5.5 : 4}
                fill={pt.highlight ? HOT_YELLOW : "#FFFFFF"}
                stroke="#070B18"
                strokeWidth={2}
              />
              {showVal ? (
                <text
                  x={pt.x}
                  y={Math.max(14, pt.y - 9)}
                  textAnchor={idx === 0 ? "start" : isLast ? "end" : "middle"}
                  fontFamily={CONDENSED_FONT}
                  fontSize={pt.highlight ? 18 : 15}
                  fontWeight={800}
                  fill={pt.highlight ? HOT_YELLOW : "#FFFFFF"}
                >
                  {pt.displayValue}
                </text>
              ) : null}
              <text
                x={pt.x}
                y={vbH - 4}
                textAnchor={idx === 0 ? "start" : isLast ? "end" : "middle"}
                fontFamily={CONDENSED_FONT}
                fontSize={14}
                fontWeight={700}
                fill="#94A3B8"
              >
                {pt.label}
              </text>
            </g>
          );
        })}
      </svg>
    </HudGlassPanel>
  );
};

const StatCounterDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
}> = ({ data, accent }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const eyebrow = cleanText(data.eyebrow || "KEY METRIC").toUpperCase();
  const prefix = cleanText(data.number_prefix);
  const target = Number(data.target_number ?? 100);
  const suffix = cleanText(data.number_suffix);
  const decimals = Math.min(2, Math.max(0, Number(data.decimals ?? 0)));
  const caption = cleanText(data.caption);

  const currentNum = interpolate(frame, [0, 14], [target * 0.42, target], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const progress = interpolate(frame, [0, 14], [0.42, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const currentVal = currentNum.toFixed(decimals);
  const displayLen = `${prefix}${target.toFixed(decimals)}${suffix}`.length;
  const counterSize = displayLen > 9 ? 42 : displayLen > 6 ? 50 : 58;
  const peakPop = spring({
    frame: Math.max(0, frame - 12),
    fps,
    config: { damping: 12, stiffness: 260 },
  });
  const sparkLen = 220;

  return (
    <HudGlassPanel
      accent={accent}
      highlight
      style={{
        padding: "9px 18px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0, flex: 1 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12, minWidth: 0 }}>
            <span
              style={{
                fontFamily: DISPLAY_FONT,
                fontSize: counterSize,
                lineHeight: 0.92,
                fontVariantNumeric: "tabular-nums",
                color: "#FFFFFF",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              <span style={{ color: accent }}>{prefix}</span>
              {currentVal}
              <span style={{ color: HOT_YELLOW }}>{suffix}</span>
            </span>
            <span
              style={{
                fontFamily: CONDENSED_FONT,
                fontSize: 13,
                fontWeight: 800,
                letterSpacing: "0.1em",
                color: HOT_YELLOW,
                whiteSpace: "nowrap",
              }}
            >
              {eyebrow}
            </span>
          </div>
          {caption ? (
            <span
              style={{
                fontSize: 16,
                fontWeight: 600,
                lineHeight: 1.15,
                color: "#E2E8F0",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {caption}
            </span>
          ) : null}
        </div>

        <svg width="190" height="54" viewBox="0 0 210 58" style={{ flexShrink: 0, overflow: "visible" }}>
          {[14, 34, 52].map((y) => (
            <line
              key={y}
              x1="4"
              y1={y}
              x2="202"
              y2={y}
              stroke="rgba(255,255,255,0.14)"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
          ))}
          <path
            d="M 8 52 C 50 48, 86 38, 122 28 C 156 18, 180 12, 198 8"
            fill="none"
            stroke={accent}
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={sparkLen}
            strokeDashoffset={sparkLen * (1 - progress)}
          />
          {frame >= 12 ? (
            <circle
              cx="198"
              cy="8"
              r={6 * peakPop}
              fill={HOT_YELLOW}
              stroke="#FFFFFF"
              strokeWidth="2"
            />
          ) : null}
        </svg>
      </div>

      <div
        style={{
          width: "100%",
          height: 5,
          borderRadius: 999,
          backgroundColor: "rgba(148, 163, 184, 0.22)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${Math.max(4, progress * 100)}%`,
            height: "100%",
            background: `linear-gradient(90deg, ${accent} 0%, ${HOT_YELLOW} 100%)`,
            borderRadius: 999,
          }}
        />
      </div>
    </HudGlassPanel>
  );
};

const DotGridDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
}> = ({ data, accent }) => {
  const frame = useCurrentFrame();
  const title = cleanText(data.grid_title || "OUT OF 100").toUpperCase();
  const highlighted = Math.min(100, Math.max(1, Number(data.highlighted_count ?? 50)));
  const statHeadline = cleanText(data.stat_headline || `${highlighted}%`);
  const statLabel = cleanText(data.stat_label);
  const subtext = cleanText(data.subtext);

  const litTotal = Math.max(1, Math.min(20, Math.round((highlighted / 100) * 20)));
  const fillProgress = interpolate(frame, [2, 22], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const litLimit = Math.round(litTotal * fillProgress);
  const cells = Array.from({ length: 20 }, (_, i) => i);

  return (
    <HudGlassPanel
      accent={accent}
      style={{
        padding: "8px 16px 9px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <CompactHeader eyebrow="SCALE" title={title} accent={accent} />

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 18 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, minWidth: 0, flex: 1 }}>
          <span
            style={{
              fontFamily: DISPLAY_FONT,
              fontSize: statHeadline.length > 5 ? 40 : 48,
              lineHeight: 0.92,
              color: HOT_YELLOW,
              fontVariantNumeric: "tabular-nums",
              flexShrink: 0,
            }}
          >
            {statHeadline}
          </span>
          <span
            style={{
              fontSize: 15,
              fontWeight: 600,
              color: "#CBD5E1",
              lineHeight: 1.15,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {statLabel || subtext}
          </span>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(10, 1fr)",
            gap: 6,
            width: 300,
            flexShrink: 0,
          }}
        >
          {cells.map((idx) => {
            const isLit = idx < litLimit;
            const act = 2 + (idx / Math.max(1, litTotal)) * 20;
            const diff = frame - act;
            const pop =
              isLit && diff >= 0 && diff <= 7
                ? interpolate(diff, [0, 3, 7], [0.78, 1.22, 1], {
                    extrapolateLeft: "clamp",
                    extrapolateRight: "clamp",
                  })
                : 1;
            return (
              <div
                key={idx}
                style={{
                  width: "100%",
                  aspectRatio: "1",
                  borderRadius: "50%",
                  backgroundColor: isLit ? HOT_YELLOW : "rgba(255, 255, 255, 0.16)",
                  boxShadow: isLit ? "0 0 8px rgba(255, 225, 77, 0.40)" : "none",
                  transform: `scale(${pop})`,
                }}
              />
            );
          })}
        </div>
      </div>

      {subtext && statLabel ? (
        <span
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: "#CBD5E1",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {subtext}
        </span>
      ) : null}
    </HudGlassPanel>
  );
};

const FlowDiagramDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
}> = ({ data, accent }) => {
  const frame = useCurrentFrame();
  const title = cleanText(data.diagram_title || "HOW IT WORKS").toUpperCase();
  const steps = Array.isArray(data.steps) ? (data.steps as FlowStep[]).slice(0, 3) : [];

  return (
    <HudGlassPanel
      accent={accent}
      style={{
        padding: "8px 16px 9px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <CompactHeader eyebrow="FLOW" title={title} accent={accent} />

      <div style={{ display: "flex", alignItems: "stretch", gap: 6 }}>
        {steps.map((step, idx) => {
          const reveal = interpolate(frame, [idx * 5, idx * 5 + 9], [0.28, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.bezier(0.16, 1, 0.3, 1),
          });
          const isFinal = idx === steps.length - 1;
          return (
            <React.Fragment key={`${cleanText(step.title)}-${idx}`}>
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: "6px 9px",
                  borderRadius: 8,
                  backgroundColor: isFinal
                    ? "rgba(255, 225, 77, 0.14)"
                    : "rgba(255, 255, 255, 0.06)",
                  border: isFinal
                    ? `1px solid ${HOT_YELLOW}B8`
                    : `1px solid ${accent}66`,
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                  opacity: reveal,
                  transform: `translateY(${(1 - reveal) * 8}px)`,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span
                    style={{
                      width: 19,
                      height: 19,
                      borderRadius: 4,
                      backgroundColor: isFinal ? HOT_YELLOW : accent,
                      color: INK_DARK,
                      fontFamily: CONDENSED_FONT,
                      fontSize: 12,
                      fontWeight: 800,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    {idx + 1}
                  </span>
                  <span
                    style={{
                      fontSize: 16,
                      fontWeight: 800,
                      color: isFinal ? HOT_YELLOW : "#FFFFFF",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {cleanText(step.title)}
                  </span>
                </div>
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    lineHeight: 1.15,
                    color: "#CBD5E1",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {cleanText(step.detail)}
                </span>
              </div>
              {!isFinal ? (
                <div style={{ display: "flex", alignItems: "center", opacity: reveal, flexShrink: 0 }}>
                  <svg width="12" height="16" viewBox="0 0 12 16">
                    <polygon points="1,2 11,8 1,14" fill={HOT_YELLOW} />
                  </svg>
                </div>
              ) : null}
            </React.Fragment>
          );
        })}
      </div>
    </HudGlassPanel>
  );
};

const TimelineDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
}> = ({ data, accent }) => {
  const frame = useCurrentFrame();
  const title = cleanText(data.timeline_title || "TIMELINE").toUpperCase();
  const events = Array.isArray(data.events) ? (data.events as TimelineEvent[]).slice(0, 3) : [];
  const spinePct = interpolate(frame, [2, 22], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  return (
    <HudGlassPanel
      accent={accent}
      style={{
        padding: "8px 16px 9px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <CompactHeader eyebrow="TIMELINE" title={title} accent={accent} />

      <div style={{ position: "relative", paddingTop: 12 }}>
        <div
          style={{
            position: "absolute",
            top: 4,
            left: 6,
            right: 6,
            height: 2.5,
            backgroundColor: "rgba(255,255,255,0.16)",
            borderRadius: 99,
          }}
        >
          <div
            style={{
              width: `${spinePct}%`,
              height: "100%",
              background: `linear-gradient(90deg, ${accent} 0%, ${HOT_YELLOW} 100%)`,
              borderRadius: 99,
            }}
          />
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${Math.max(1, events.length)}, 1fr)`,
            gap: 12,
          }}
        >
          {events.map((evt, idx) => {
            const isLast = idx === events.length - 1;
            const reveal = interpolate(frame, [idx * 5, idx * 5 + 10], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            });
            return (
              <div
                key={`${cleanText(evt.year)}-${idx}`}
                style={{
                  position: "relative",
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                  opacity: reveal,
                  minWidth: 0,
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    top: -12,
                    left: 0,
                    width: 10,
                    height: 10,
                    borderRadius: "50%",
                    backgroundColor: isLast ? HOT_YELLOW : accent,
                    border: "2px solid #070B18",
                  }}
                />
                <span
                  style={{
                    fontFamily: CONDENSED_FONT,
                    fontSize: 14,
                    fontWeight: 800,
                    letterSpacing: "0.07em",
                    color: isLast ? HOT_YELLOW : accent,
                    marginTop: 2,
                  }}
                >
                  {cleanText(evt.year).toUpperCase()}
                </span>
                <span
                  style={{
                    fontSize: 16,
                    fontWeight: 800,
                    color: "#FFFFFF",
                    lineHeight: 1.1,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {cleanText(evt.event)}
                </span>
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 500,
                    color: "#CBD5E1",
                    lineHeight: 1.15,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {cleanText(evt.detail)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </HudGlassPanel>
  );
};

const ComparisonTableDeck: React.FC<{ readonly data: Record<string, unknown> }> = ({ data }) => {
  const frame = useCurrentFrame();
  const title = cleanText(data.table_title || "COMPARISON").toUpperCase();
  const leftHeader = cleanText(data.left_header || "Option A");
  const rightHeader = cleanText(data.right_header || "Option B");
  const rows = Array.isArray(data.rows) ? (data.rows as TableRow[]).slice(0, 2) : [];

  return (
    <HudPaperStrip accentColor={INK_DARK}>
      <div
        style={{
          padding: "5px 14px",
          background: "linear-gradient(135deg, rgba(7,12,27,0.96) 0%, rgba(17,27,51,0.96) 100%)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <span
          style={{
            fontFamily: CONDENSED_FONT,
            fontSize: 17,
            fontWeight: 800,
            letterSpacing: "0.05em",
            color: "#FFFFFF",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {title}
        </span>
        <span
          style={{
            padding: "2px 8px",
            borderRadius: 999,
            backgroundColor: HOT_YELLOW,
            color: INK_DARK,
            fontSize: 11,
            fontWeight: 800,
            letterSpacing: "0.08em",
            flexShrink: 0,
          }}
        >
          AUDIT
        </span>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1.15fr 0.9fr 0.9fr",
          padding: "3px 14px",
          borderBottom: "1.5px dashed #CBD5E1",
          backgroundColor: "rgba(226, 232, 240, 0.85)",
          fontSize: 12,
          fontWeight: 800,
          color: "#334155",
        }}
      >
        <span>METRIC</span>
        <span style={{ textAlign: "center" }}>{leftHeader}</span>
        <span style={{ textAlign: "center", color: INK_DARK }}>{rightHeader}</span>
      </div>

      {rows.map((row, idx) => {
        const reveal = interpolate(frame, [2 + idx * 4, 10 + idx * 4], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });
        return (
          <div
            key={`${cleanText(row.feature)}-${idx}`}
            style={{
              display: "grid",
              gridTemplateColumns: "1.15fr 0.9fr 0.9fr",
              alignItems: "center",
              padding: "5px 14px",
              backgroundColor: idx % 2 === 1 ? "rgba(241, 245, 249, 0.85)" : "transparent",
              borderBottom: idx < rows.length - 1 ? "1px solid #CBD5E1" : "none",
              opacity: reveal,
              fontSize: 16,
            }}
          >
            <span style={{ fontWeight: 700, color: INK_DARK, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {cleanText(row.feature)}
            </span>
            <span
              style={{
                textAlign: "center",
                fontWeight: row.winner === "left" ? 800 : 600,
                color: row.winner === "left" ? "#047857" : "#64748B",
                whiteSpace: "nowrap",
              }}
            >
              {cleanText(row.left_value)}
            </span>
            <span
              style={{
                textAlign: "center",
                fontWeight: row.winner === "right" ? 800 : 600,
                color: row.winner === "right" ? "#BE123C" : "#475569",
                whiteSpace: "nowrap",
              }}
            >
              {cleanText(row.right_value)}
            </span>
          </div>
        );
      })}
    </HudPaperStrip>
  );
};

const CalloutDeck: React.FC<{ readonly data: Record<string, unknown> }> = ({ data }) => {
  const frame = useCurrentFrame();
  const badge = cleanText(data.badge || "THE INSIGHT").toUpperCase();
  const headline = cleanText(data.headline);
  const highlightPhrase = cleanText(data.highlight_phrase);
  const subtext = cleanText(data.subtext);
  const sweepPct = interpolate(frame, [4, 20], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });

  return (
    <HudPaperStrip
      accentColor={SIGNAL_RED}
      style={{
        padding: "8px 16px 9px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 5,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span
          style={{
            padding: "2px 8px",
            borderRadius: 4,
            backgroundColor: "#0F172A",
            color: HOT_YELLOW,
            fontFamily: CONDENSED_FONT,
            fontSize: 13,
            fontWeight: 800,
            letterSpacing: "0.08em",
            whiteSpace: "nowrap",
          }}
        >
          {badge}
        </span>
        <div style={{ flex: 1, height: 1.5, backgroundColor: "#CBD5E1", borderRadius: 99 }} />
        {subtext && !highlightPhrase ? (
          <span
            style={{
              fontSize: 13,
              fontWeight: 700,
              color: "#475569",
              whiteSpace: "nowrap",
            }}
          >
            {subtext}
          </span>
        ) : null}
      </div>

      <span
        style={{
          fontSize: headline.length > 44 ? 19 : 21,
          lineHeight: 1.1,
          fontWeight: 800,
          color: INK_DARK,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {headline}
      </span>

      {highlightPhrase ? (
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <div style={{ position: "relative", padding: "3px 10px", flexShrink: 0, maxWidth: "100%" }}>
            <div
              style={{
                position: "absolute",
                inset: 0,
                width: `${sweepPct}%`,
                borderRadius: 5,
                background: "linear-gradient(90deg, #FEF08A 0%, #FDE047 100%)",
                borderLeft: `4px solid ${SIGNAL_RED}`,
              }}
            />
            <span
              style={{
                position: "relative",
                fontSize: 17,
                fontWeight: 800,
                color: INK_DARK,
                whiteSpace: "nowrap",
              }}
            >
              {highlightPhrase}
            </span>
          </div>
          {subtext ? (
            <span
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: "#334155",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {subtext}
            </span>
          ) : null}
        </div>
      ) : subtext ? (
        <span
          style={{
            fontSize: 14,
            fontWeight: 600,
            color: "#334155",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {subtext}
        </span>
      ) : null}
    </HudPaperStrip>
  );
};

const DocumentZoomDeck: React.FC<{ readonly data: Record<string, unknown> }> = ({ data }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sourceHeader = cleanText(data.source_header || "OFFICIAL FILING").toUpperCase();
  const docDate = cleanText(data.doc_date);
  const excerptBefore = cleanText(data.excerpt_before);
  const highlightText = cleanText(data.highlight_text);
  const excerptAfter = cleanText(data.excerpt_after);
  const stampText = cleanText(data.stamp_text).toUpperCase();

  const sweepPct = interpolate(frame, [6, 22], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const stampSpring = spring({
    frame: Math.max(0, frame - 18),
    fps,
    config: { damping: 11, stiffness: 290 },
  });

  return (
    <HudPaperStrip
      accentColor={SIGNAL_RED}
      style={{
        padding: "7px 16px 8px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 5,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          borderBottom: "1.5px solid rgba(15,23,42,0.16)",
          paddingBottom: 3,
        }}
      >
        <span
          style={{
            fontFamily: CONDENSED_FONT,
            fontSize: 13,
            fontWeight: 800,
            letterSpacing: "0.1em",
            color: SIGNAL_RED,
          }}
        >
          {sourceHeader}
        </span>
        {docDate ? (
          <span
            style={{
              fontFamily: CONDENSED_FONT,
              fontSize: 13,
              fontWeight: 700,
              color: "rgba(15, 23, 42, 0.56)",
            }}
          >
            {docDate}
          </span>
        ) : null}
      </div>

      <div
        style={{
          fontSize: 17,
          lineHeight: 1.24,
          fontWeight: 700,
          color: INK_DARK,
          display: "-webkit-box",
          WebkitLineClamp: 3,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }}
      >
        {excerptBefore ? <span style={{ opacity: 0.62 }}>{excerptBefore} </span> : null}
        <span
          style={{
            display: "inline",
            padding: "0px 5px",
            borderRadius: 4,
            fontWeight: 900,
            color: INK_DARK,
            backgroundImage: `linear-gradient(90deg, ${HOT_YELLOW} 0%, ${HOT_YELLOW} 100%)`,
            backgroundRepeat: "no-repeat",
            backgroundSize: `${sweepPct}% 100%`,
            boxDecorationBreak: "clone",
            WebkitBoxDecorationBreak: "clone",
          }}
        >
          {highlightText}
        </span>
        {excerptAfter ? <span style={{ opacity: 0.62 }}> {excerptAfter}</span> : null}
      </div>

      {stampText && frame >= 18 ? (
        <div
          style={{
            position: "absolute",
            right: 12,
            bottom: 8,
            padding: "2px 8px",
            border: `2px solid ${SIGNAL_RED}`,
            borderRadius: 4,
            color: SIGNAL_RED,
            fontFamily: DISPLAY_FONT,
            fontSize: 14,
            letterSpacing: "0.06em",
            backgroundColor: "rgba(250,248,242,0.94)",
            opacity: interpolate(stampSpring, [0, 1], [0, 0.94]),
            transform: `rotate(-6deg) scale(${interpolate(stampSpring, [0, 1], [1.5, 1])})`,
          }}
        >
          {stampText}
        </div>
      ) : null}
    </HudPaperStrip>
  );
};

const QuoteHighlightDeck: React.FC<{ readonly data: Record<string, unknown> }> = ({ data }) => {
  const frame = useCurrentFrame();
  const quote = cleanText(data.quote);
  const attribution = cleanText(data.attribution);
  const spinePct = interpolate(frame, [2, 20], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });

  return (
    <HudPaperStrip
      accentColor="transparent"
      style={{
        padding: "8px 16px 8px 20px",
        borderLeft: "1.5px solid rgba(11, 18, 32, 0.72)",
        display: "flex",
        flexDirection: "column",
        gap: 5,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: 6,
          height: `${spinePct}%`,
          backgroundColor: SIGNAL_RED,
        }}
      />
      <p
        style={{
          margin: 0,
          fontSize: 19,
          lineHeight: 1.18,
          fontWeight: 800,
          fontStyle: "italic",
          color: INK_DARK,
          display: "-webkit-box",
          WebkitLineClamp: 3,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }}
      >
        {`"${quote}"`}
      </p>
      {attribution ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ width: 20, height: 3, borderRadius: 2, backgroundColor: SIGNAL_RED }} />
          <span style={{ fontSize: 14, fontWeight: 800, color: INK_DARK }}>{attribution}</span>
        </div>
      ) : null}
    </HudPaperStrip>
  );
};

const LoopCloserDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly durationInFrames: number;
  readonly accent: string;
  readonly ruleTheme: VisualTheme;
}> = ({ data, durationInFrames, accent, ruleTheme }) => {
  const frame = useCurrentFrame();
  const headline = cleanText(data.payoff_headline || "");
  const takeawayLabel = cleanText(data.takeaway_label || "").toUpperCase();
  const rawPrompt = cleanText(data.loop_prompt || "FOLLOW THE MONEY").replace(/\s*->\s*$/, "");
  const displayTakeaway =
    takeawayLabel && takeawayLabel === rawPrompt.toUpperCase() ? "KEY TAKEAWAY" : takeawayLabel;
  const matchCut = interpolate(
    frame,
    [Math.max(0, durationInFrames - 6), Math.max(1, durationInFrames)],
    [1.0, 1.028],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.32, 0, 0.67, 0),
    }
  );

  return (
    <HudGlassPanel
      accent={accent}
      highlight
      style={{
        padding: "9px 18px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
        transform: `scale(${matchCut})`,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <span
          style={{
            fontFamily: CONDENSED_FONT,
            fontSize: 14,
            fontWeight: 800,
            letterSpacing: "0.12em",
            color: HOT_YELLOW,
            lineHeight: 1,
          }}
        >
          {rawPrompt.toUpperCase()}
        </span>
        {displayTakeaway ? (
          <span
            style={{
              padding: "2px 8px",
              borderRadius: 4,
              backgroundColor: "rgba(255, 255, 255, 0.14)",
              fontFamily: CONDENSED_FONT,
              fontSize: 12,
              fontWeight: 800,
              letterSpacing: "0.09em",
              color: "#E2E8F0",
              whiteSpace: "nowrap",
            }}
          >
            {displayTakeaway}
          </span>
        ) : null}
      </div>

      <h2
        style={{
          margin: 0,
          fontSize: headline.length > 48 ? 22 : headline.length > 34 ? 25 : 28,
          lineHeight: 1.08,
          fontWeight: 800,
          color: "#FFFFFF",
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }}
      >
        {headline}
      </h2>

      <KineticRule accentColor={accent} theme={ruleTheme} startFrame={0} maxWidth={220} />
    </HudGlassPanel>
  );
};

export const AmericanMarkupHud: React.FC<Props> = ({
  scene,
  sceneIndex,
  totalScenes,
  accentColor,
  theme,
}) => {
  const frame = useCurrentFrame();
  const hudAccent = resolveHudAccent(theme, accentColor);
  const ruleTheme = buildRuleTheme(hudAccent);

  const isHook = sceneIndex === 0 || scene.scene_type === "hook_split";
  const isCloser =
    (totalScenes > 1 && sceneIndex === totalScenes - 1) || scene.scene_type === "loop_closer";

  // Crisp 5-frame entrance synced to cut landing; Scene 0 stays 100% opaque & grounded at frame 0
  const enterOpacity =
    sceneIndex === 0
      ? 1
      : interpolate(frame, [0, 4], [0.25, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.bezier(0.16, 1, 0.3, 1),
        });
  const enterY =
    sceneIndex === 0
      ? 0
      : interpolate(frame, [0, 5], [12, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.bezier(0.16, 1, 0.3, 1),
        });

  const renderCard = () => {
    if (isHook) {
      return <HookSplitDeck data={scene.data} accent={hudAccent} ruleTheme={ruleTheme} />;
    }
    if (isCloser) {
      return (
        <LoopCloserDeck
          data={scene.data}
          durationInFrames={scene.durationInFrames}
          accent={hudAccent}
          ruleTheme={ruleTheme}
        />
      );
    }

    switch (scene.scene_type) {
      case "receipt_breakdown":
        return (
          <ReceiptDeck
            data={scene.data}
            durationInFrames={scene.durationInFrames}
            scene={scene}
          />
        );
      case "dollar_split":
        return <DollarSplitDeck data={scene.data} accent={hudAccent} />;
      case "bar_chart":
        return <BarChartDeck data={scene.data} accent={hudAccent} />;
      case "line_chart":
        return <LineChartDeck data={scene.data} accent={hudAccent} />;
      case "stat_counter":
        return <StatCounterDeck data={scene.data} accent={hudAccent} />;
      case "dot_grid":
        return <DotGridDeck data={scene.data} accent={hudAccent} />;
      case "flow_diagram":
        return <FlowDiagramDeck data={scene.data} accent={hudAccent} />;
      case "timeline_stack":
        return <TimelineDeck data={scene.data} accent={hudAccent} />;
      case "comparison_table":
        return <ComparisonTableDeck data={scene.data} />;
      case "callout_card":
        return <CalloutDeck data={scene.data} />;
      case "document_zoom":
        return <DocumentZoomDeck data={scene.data} />;
      case "quote_highlight":
        return <QuoteHighlightDeck data={scene.data} />;
      default:
        return <CalloutDeck data={scene.data} />;
    }
  };

  return (
    // Compact cinema-first upper band (top: 108, maxHeight: 168 hook / 138 middle), keeping y: 276..1420 completely open for full-screen 3D story action
    <div
      style={{
        position: "absolute",
        top: 108,
        left: 56,
        right: 152,
        maxHeight: isHook ? 168 : 138,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        pointerEvents: "none",
        opacity: enterOpacity,
        transform: sceneIndex === 0 ? undefined : `translateY(${enterY}px)`,
      }}
    >
      {renderCard()}
    </div>
  );
};
