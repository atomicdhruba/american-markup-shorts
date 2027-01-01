import React from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { RenderedScene } from "../schema";
import type { VisualTheme } from "../themes";
import {
  CONDENSED_FONT,
  CornerReticles,
  DISPLAY_FONT,
  KineticRule,
  ObsidianCard,
  StampBadge,
} from "./MotionPrimitives";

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
const PAPER_BG = "#FAF8F2";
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

function buildObsidianTheme(accent: string): VisualTheme {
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
    cardBg: "linear-gradient(155deg, rgba(7, 11, 24, 0.94) 0%, rgba(4, 7, 16, 0.97) 100%)",
    cardHighlightBg:
      "linear-gradient(155deg, rgba(10, 16, 36, 0.96) 0%, rgba(5, 8, 18, 0.98) 100%)",
    cardBorder: "1.5px solid rgba(255, 255, 255, 0.20)",
    cardHighlightBorder: `2.5px solid ${accent}`,
    cardText: "#FFFFFF",
    cardMutedText: "#CBD5E1",
    cardHighlightText: "#FFFFFF",
    cardHighlightMutedText: HOT_YELLOW,
    cardShadow: "0 18px 42px rgba(2, 6, 20, 0.62)",
    cardHighlightShadow: `0 20px 46px rgba(2, 6, 20, 0.68), 0 0 28px ${accent}33`,
    paperBg: PAPER_BG,
    paperBorder: INK_DARK,
    paperText: INK_DARK,
    paperMutedText: "#475569",
    scrimGradient: "none",
    badgeBg: "rgba(7, 11, 24, 0.90)",
    badgeText: "#F8FAFC",
    badgeBorder: `${accent}88`,
    videoGradeColor: "rgba(0, 0, 0, 0)",
    videoGlowColor: "rgba(0, 0, 0, 0)",
    decorStyle: "tech_hud",
  };
}

const SerratedEdge: React.FC<{ readonly fill: string; readonly flip?: boolean }> = ({
  fill,
  flip = false,
}) => (
  <svg
    width="100%"
    height="10"
    viewBox="0 0 800 10"
    preserveAspectRatio="none"
    style={{
      display: "block",
      transform: flip ? "rotate(180deg)" : "none",
    }}
  >
    <polygon
      fill={fill}
      points="0,10 20,0 40,10 60,0 80,10 100,0 120,10 140,0 160,10 180,0 200,10 220,0 240,10 260,0 280,10 300,0 320,10 340,0 360,10 380,0 400,10 420,0 440,10 460,0 480,10 500,0 520,10 540,0 560,10 580,0 600,10 620,0 640,10 660,0 680,10 700,0 720,10 740,0 760,10 780,0 800,10"
    />
  </svg>
);

const EyebrowHeader: React.FC<{
  readonly eyebrow: string;
  readonly title: string;
  readonly accent: string;
  readonly hudTheme: VisualTheme;
  readonly rightSlot?: React.ReactNode;
}> = ({ eyebrow, title, accent, hudTheme, rightSlot }) => (
  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
    <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0, flex: 1 }}>
      <span
        style={{
          fontFamily: CONDENSED_FONT,
          fontSize: 16,
          fontWeight: 800,
          letterSpacing: "0.14em",
          color: HOT_YELLOW,
          lineHeight: 1,
        }}
      >
        {eyebrow.toUpperCase()}
      </span>
      <span
        style={{
          fontSize: title.length > 30 ? 22 : 25,
          fontWeight: 800,
          lineHeight: 1.08,
          color: "#FFFFFF",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {title}
      </span>
      <KineticRule accentColor={accent} theme={hudTheme} startFrame={1} maxWidth={140} />
    </div>
    {rightSlot ? <div style={{ flexShrink: 0 }}>{rightSlot}</div> : null}
  </div>
);

const HookSplitDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
  readonly hudTheme: VisualTheme;
}> = ({ data, accent, hudTheme }) => {
  const frame = useCurrentFrame();
  const kicker = cleanText(data.kicker || "MONEY MATH").toUpperCase();
  const headline = cleanText(data.headline || "");
  const leftLabel = cleanText(data.left_label || "EXPECTED").toUpperCase();
  const leftValue = cleanText(data.left_value || "$0");
  const rightLabel = cleanText(data.right_label || "ACTUAL").toUpperCase();
  const rightValue = cleanText(data.right_value || "$100");
  const rawDelta = cleanText(data.delta_label || data.callout_badge || "");

  // Zero spring overshoot at frame 0: crisp, grounded hero card from the first pixel
  const revealLine = interpolate(frame, [2, 16], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  const rightFontSize =
    rightValue.length > 9 ? 44 : rightValue.length > 6 ? 54 : rightValue.length > 4 ? 64 : 72;
  const leftFontSize =
    leftValue.length > 9 ? 32 : leftValue.length > 6 ? 38 : 44;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 7, maxHeight: 270 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          height: 34,
        }}
      >
        <div style={{ transform: "scale(0.8)", transformOrigin: "left center" }}>
          <StampBadge text={kicker} accentColor={accent} theme={hudTheme} />
        </div>
        {rawDelta ? (
          <span
            style={{
              padding: "5px 12px",
              borderRadius: 6,
              backgroundColor: SIGNAL_RED,
              color: "#FFFFFF",
              fontFamily: CONDENSED_FONT,
              fontSize: 18,
              fontWeight: 800,
              letterSpacing: "0.08em",
              boxShadow: "0 8px 20px rgba(220, 38, 38, 0.45)",
              whiteSpace: "nowrap",
            }}
          >
            {rawDelta.toUpperCase()}
          </span>
        ) : null}
      </div>

      <ObsidianCard
        accentColor={accent}
        theme={hudTheme}
        highlight
        sheenDelay={4}
        style={{
          padding: "13px 20px 12px 20px",
          display: "flex",
          flexDirection: "column",
          gap: 8,
          maxHeight: 222,
          overflow: "hidden",
        }}
      >
        <CornerReticles accentColor={HOT_YELLOW} inset={8} />

        {/* Left -> Right comparison row */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 16,
            flexWrap: "nowrap",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 2,
              padding: "8px 14px",
              borderRadius: 10,
              backgroundColor: "rgba(220, 38, 38, 0.20)",
              border: "1.5px solid rgba(239, 68, 68, 0.70)",
              minWidth: 0,
              flexShrink: 0,
            }}
          >
            <span
              style={{
                fontFamily: CONDENSED_FONT,
                fontSize: 17,
                fontWeight: 700,
                letterSpacing: "0.09em",
                color: "#FCA5A5",
                lineHeight: 1,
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
                textDecorationThickness: "3px",
                whiteSpace: "nowrap",
              }}
            >
              {leftValue}
            </span>
          </div>

          <svg
            width="48"
            height="28"
            viewBox="0 0 48 28"
            style={{ flexShrink: 0, opacity: 0.7 + 0.3 * revealLine }}
          >
            <line
              x1="2"
              y1="14"
              x2="38"
              y2="14"
              stroke={HOT_YELLOW}
              strokeWidth="4"
              strokeLinecap="round"
            />
            <polygon points="34,5 47,14 34,23" fill={HOT_YELLOW} />
          </svg>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-end",
              gap: 2,
              minWidth: 0,
              flex: 1,
            }}
          >
            <span
              style={{
                fontFamily: CONDENSED_FONT,
                fontSize: 17,
                fontWeight: 800,
                letterSpacing: "0.10em",
                color: "#CBD5E1",
                lineHeight: 1,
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
                textShadow: "0 8px 26px rgba(255, 225, 77, 0.32)",
                whiteSpace: "nowrap",
              }}
            >
              {rightValue}
            </span>
          </div>
        </div>

        <KineticRule accentColor={accent} theme={hudTheme} startFrame={0} maxWidth="100%" />

        {headline ? (
          <h1
            style={{
              margin: 0,
              fontSize: headline.length > 36 ? 27 : 31,
              lineHeight: 1.08,
              letterSpacing: "-0.02em",
              fontWeight: 800,
              color: "#FFFFFF",
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {headline}
          </h1>
        ) : null}
      </ObsidianCard>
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
    data.receipt_code || scene.propSublabel || scene.calloutMetric || "ITEMIZED AUDIT"
  ).toUpperCase();
  const rawItems = Array.isArray(data.items) ? (data.items as ReceiptItem[]) : [];
  // Keep up to 3 items, always guaranteeing highlighted fee line stays visible
  const highlighted = rawItems.filter((it) => it.highlight);
  const normals = rawItems.filter((it) => !it.highlight);
  const items = rawItems.length <= 3 ? rawItems : [...normals.slice(0, 3 - Math.min(2, highlighted.length)), ...highlighted.slice(0, 2)];

  const totalLabel = cleanText(data.total_label || "TOTAL PAID").toUpperCase();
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
      ? Math.sin((frame - stampAt) * 2.1) * interpolate(frame, [stampAt, stampAt + 6], [3.5, 0])
      : 0;

  return (
    <div
      style={{
        position: "relative",
        transform: `rotate(-0.8deg) translateY(${recoil}px)`,
        filter: "drop-shadow(0 18px 34px rgba(2, 6, 20, 0.56))",
        maxHeight: 256,
      }}
    >
      <SerratedEdge fill={PAPER_BG} />
      <div
        style={{
          position: "relative",
          backgroundColor: PAPER_BG,
          color: INK_DARK,
          padding: "8px 20px 9px 20px",
          borderLeft: `6px solid ${SIGNAL_RED}`,
          borderRight: `2px solid ${INK_DARK}`,
          display: "flex",
          flexDirection: "column",
          gap: 5,
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "2px dashed #CBD5E1",
            paddingBottom: 5,
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, minWidth: 0 }}>
            <span
              style={{
                fontFamily: CONDENSED_FONT,
                fontSize: 15,
                fontWeight: 800,
                letterSpacing: "0.12em",
                color: "#64748B",
                whiteSpace: "nowrap",
              }}
            >
              {receiptMeta}
            </span>
            <span
              style={{
                fontFamily: CONDENSED_FONT,
                fontSize: 23,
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
              fontSize: 14,
              fontWeight: 800,
              padding: "3px 9px",
              borderRadius: 5,
              backgroundColor: INK_DARK,
              color: HOT_YELLOW,
              flexShrink: 0,
            }}
          >
            USD
          </span>
        </div>

        {/* Items */}
        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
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
                  padding: isFee ? "6px 10px" : "3px 6px",
                  borderRadius: 7,
                  border: isFee ? "1.5px solid rgba(225, 29, 72, 0.65)" : "none",
                  opacity: rowProgress,
                  transform: `translateX(${(1 - rowProgress) * -14}px)`,
                }}
              >
                {isFee ? (
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      width: `${wipe}%`,
                      background:
                        "linear-gradient(90deg, rgba(254, 240, 138, 0.72) 0%, rgba(254, 205, 211, 0.66) 100%)",
                    }}
                  />
                ) : null}
                <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  <span
                    style={{
                      fontSize: 21,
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
                        fontSize: 13,
                        fontWeight: 800,
                        letterSpacing: "0.08em",
                        padding: "2px 6px",
                        borderRadius: 4,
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
                    fontSize: 26,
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

        {/* Total */}
        <div
          style={{
            borderTop: "2px dashed #94A3B8",
            paddingTop: 5,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
          }}
        >
          <span style={{ fontSize: 18, fontWeight: 800, color: "#334155", letterSpacing: "0.04em" }}>
            {totalLabel}
          </span>
          <span
            style={{
              fontFamily: DISPLAY_FONT,
              fontSize: 31,
              lineHeight: 1,
              fontVariantNumeric: "tabular-nums",
              color: INK_DARK,
            }}
          >
            {totalValue}
          </span>
        </div>

        {/* Angled red stamp slam */}
        {stampVisible ? (
          <div
            style={{
              position: "absolute",
              right: 96,
              top: 4,
              padding: "4px 12px",
              borderRadius: 6,
              background: "linear-gradient(135deg, #FF2A4B 0%, #BE123C 100%)",
              border: "2.5px solid #FFF1F2",
              color: "#FFFFFF",
              fontFamily: CONDENSED_FONT,
              fontSize: 19,
              fontWeight: 800,
              letterSpacing: "0.08em",
              boxShadow: "0 10px 22px rgba(225, 29, 72, 0.50)",
              transform: `rotate(-7deg) scale(${interpolate(stampSpring, [0, 1], [1.8, 1])})`,
              opacity: interpolate(stampSpring, [0, 0.35, 1], [0, 1, 1]),
              pointerEvents: "none",
            }}
          >
            {stampText}
          </div>
        ) : null}
      </div>
      <SerratedEdge fill={PAPER_BG} flip />
    </div>
  );
};

const DollarSplitDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
  readonly hudTheme: VisualTheme;
}> = ({ data, accent, hudTheme }) => {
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

  const barGrow = interpolate(frame, [2, 22], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  const ringR = 25;
  const ringCirc = 2 * Math.PI * ringR;
  const ringDash = ringCirc * (heroPct / 100) * barGrow;
  const mutedPalette = ["#334155", "#475569", "#64748B", "#1E293B"];

  // Compact 2-row ledger prioritizing highlighted segment
  const highlightedSegs = rawSegments.filter((s) => s.highlight);
  const otherSegs = rawSegments.filter((s) => !s.highlight);
  const ledgerRows =
    rawSegments.length <= 2
      ? rawSegments
      : [...highlightedSegs.slice(0, 1), ...otherSegs.slice(0, 1)];

  return (
    <ObsidianCard
      accentColor={accent}
      theme={hudTheme}
      highlight
      sheenDelay={10}
      style={{
        padding: "12px 20px",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        maxHeight: 256,
        overflow: "hidden",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0, flex: 1 }}>
          <span
            style={{
              fontFamily: CONDENSED_FONT,
              fontSize: 16,
              fontWeight: 800,
              letterSpacing: "0.14em",
              color: HOT_YELLOW,
              lineHeight: 1,
            }}
          >
            DOLLAR SPLIT
          </span>
          <span
            style={{
              fontSize: 25,
              fontWeight: 800,
              color: "#FFFFFF",
              lineHeight: 1.08,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {title}
          </span>
          <KineticRule accentColor={accent} theme={hudTheme} startFrame={1} maxWidth={140} />
        </div>

        {/* Signature SVG donut ring + total bill */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "4px 10px 4px 6px",
            borderRadius: 12,
            backgroundColor: "rgba(5, 8, 18, 0.90)",
            border: `2px solid ${accent}`,
            flexShrink: 0,
          }}
        >
          <svg width="62" height="62" viewBox="0 0 62 62">
            <circle
              cx="31"
              cy="31"
              r={ringR}
              fill="none"
              stroke="rgba(148,163,184,0.28)"
              strokeWidth="7"
            />
            <circle
              cx="31"
              cy="31"
              r={ringR}
              fill="none"
              stroke={HOT_YELLOW}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={`${ringDash} ${ringCirc}`}
              transform="rotate(-90 31 31)"
            />
            <text
              x="31"
              y="36"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="15"
              fontWeight="800"
            >
              {Math.round(heroPct * barGrow)}%
            </text>
          </svg>
          <span
            style={{
              fontFamily: DISPLAY_FONT,
              fontSize: 32,
              color: HOT_YELLOW,
              lineHeight: 1,
            }}
          >
            {totalBill}
          </span>
        </div>
      </div>

      {/* Gradient horizontal split bar */}
      <div
        style={{
          width: "100%",
          height: 24,
          borderRadius: 9,
          backgroundColor: "rgba(5, 8, 18, 0.92)",
          border: "1.5px solid rgba(255,255,255,0.18)",
          padding: 3,
          display: "flex",
          gap: 4,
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
                borderRadius: 6,
                background: isWinner
                  ? `linear-gradient(90deg, ${accent} 0%, ${HOT_YELLOW} 100%)`
                  : mutedPalette[idx % mutedPalette.length],
              }}
            />
          );
        })}
      </div>

      {/* Compact 2-row ledger */}
      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        {ledgerRows.map((seg, idx) => {
          const isWinner = Boolean(seg.highlight);
          return (
            <div
              key={`row-${cleanText(seg.label)}-${idx}`}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "5px 12px",
                borderRadius: 9,
                backgroundColor: isWinner
                  ? "rgba(255, 225, 77, 0.14)"
                  : "rgba(255, 255, 255, 0.06)",
                border: isWinner
                  ? `1.5px solid ${HOT_YELLOW}`
                  : "1px solid rgba(255,255,255,0.10)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                <span
                  style={{
                    width: 11,
                    height: 11,
                    borderRadius: 3,
                    backgroundColor: isWinner ? HOT_YELLOW : mutedPalette[idx % mutedPalette.length],
                    flexShrink: 0,
                  }}
                />
                <span
                  style={{
                    fontSize: 21,
                    fontWeight: isWinner ? 800 : 600,
                    color: isWinner ? "#FFFFFF" : "#CBD5E1",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {cleanText(seg.label)}
                </span>
              </div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexShrink: 0 }}>
                <span
                  style={{
                    fontFamily: CONDENSED_FONT,
                    fontSize: 26,
                    fontWeight: 800,
                    fontVariantNumeric: "tabular-nums",
                    color: isWinner ? HOT_YELLOW : "#FFFFFF",
                  }}
                >
                  {cleanText(seg.display_amount)}
                </span>
                <span
                  style={{
                    fontSize: 17,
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
    </ObsidianCard>
  );
};

const BarChartDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
  readonly hudTheme: VisualTheme;
}> = ({ data, accent, hudTheme }) => {
  const frame = useCurrentFrame();
  const title = cleanText(data.chart_title || "DATA BREAKDOWN").toUpperCase();
  const rawBars = Array.isArray(data.bars) ? (data.bars as BarItem[]).slice(0, 3) : [];
  const maxVal = Math.max(1, ...rawBars.map((b) => Number(b.value) || 1));

  return (
    <ObsidianCard
      accentColor={accent}
      theme={hudTheme}
      sheenDelay={10}
      style={{
        padding: "12px 20px",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        maxHeight: 256,
        overflow: "hidden",
      }}
    >
      <EyebrowHeader eyebrow="DATA BREAKDOWN" title={title} accent={accent} hudTheme={hudTheme} />

      <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 7 }}>
        {rawBars.map((bar, idx) => {
          const delay = idx * 4;
          const grow = interpolate(frame, [delay, delay + 14], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.bezier(0.16, 1, 0.3, 1),
          });
          const widthPct = Math.max(8, ((Number(bar.value) || 1) / maxVal) * 100 * grow);
          const isWinner = Boolean(bar.highlight);

          return (
            <div key={`${cleanText(bar.label)}-${idx}`} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
                <span
                  style={{
                    fontSize: 20,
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
                    fontSize: 26,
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
                  height: rawBars.length <= 2 ? 20 : 15,
                  borderRadius: 7,
                  backgroundColor: "rgba(148, 163, 184, 0.16)",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${widthPct}%`,
                    height: "100%",
                    borderRadius: 7,
                    background: isWinner
                      ? `linear-gradient(90deg, ${accent} 0%, ${HOT_YELLOW} 100%)`
                      : "linear-gradient(90deg, #334155 0%, #64748B 100%)",
                    borderRight: isWinner ? "3px solid #FFFFFF" : "none",
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </ObsidianCard>
  );
};

const LineChartDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
  readonly hudTheme: VisualTheme;
}> = ({ data, accent, hudTheme }) => {
  const frame = useCurrentFrame();
  const title = cleanText(data.chart_title || "TREND OVER TIME").toUpperCase();
  const trendBadge = cleanText(data.trend_badge);
  const rawPoints = Array.isArray(data.points) ? (data.points as TrendPoint[]) : [];

  const vbW = 780;
  const vbH = 140;
  const padL = 42;
  const padR = 42;
  const padT = 34;
  const padB = 30;
  const plotW = vbW - padL - padR;
  const plotH = vbH - padT - padB;

  const vals = rawPoints.map((p) => Number(p.value) || 0);
  const rawMin = vals.length ? Math.min(...vals) : 0;
  const rawMax = vals.length ? Math.max(...vals) : 100;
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
    <ObsidianCard
      accentColor={accent}
      theme={hudTheme}
      sheenDelay={10}
      style={{
        padding: "12px 20px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
        maxHeight: 256,
        overflow: "hidden",
      }}
    >
      <EyebrowHeader
        eyebrow="TREND CURVE"
        title={title}
        accent={accent}
        hudTheme={hudTheme}
        rightSlot={
          trendBadge ? (
            <div
              style={{
                padding: "6px 12px",
                borderRadius: 7,
                backgroundColor: HOT_YELLOW,
                color: INK_DARK,
                fontFamily: CONDENSED_FONT,
                fontSize: 20,
                fontWeight: 800,
                letterSpacing: "0.06em",
                whiteSpace: "nowrap",
              }}
            >
              {trendBadge.toUpperCase()}
            </div>
          ) : null
        }
      />

      <svg
        width="100%"
        height={136}
        viewBox={`0 0 ${vbW} ${vbH}`}
        style={{ display: "block", overflow: "visible" }}
      >
        <defs>
          <linearGradient id="amHudLineArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity={0.36} />
            <stop offset="100%" stopColor={accent} stopOpacity={0.0} />
          </linearGradient>
          <filter id="amHudGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {[0, 0.5, 1].map((g) => (
          <line
            key={g}
            x1={padL}
            y1={padT + plotH * g}
            x2={vbW - padR}
            y2={padT + plotH * g}
            stroke="rgba(226,232,240,0.18)"
            strokeWidth="1.2"
            strokeDasharray={g === 1 ? undefined : "5 5"}
          />
        ))}

        {areaPath ? (
          <path
            d={areaPath}
            fill="url(#amHudLineArea)"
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
            strokeWidth={5.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={pathLen}
            strokeDashoffset={dashOffset}
            filter="url(#amHudGlow)"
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
                <circle cx={pt.x} cy={pt.y} r={14 * pulse} fill={HOT_YELLOW} opacity={0.25} />
              ) : null}
              <circle
                cx={pt.x}
                cy={pt.y}
                r={pt.highlight ? 7.5 : 5}
                fill={pt.highlight ? HOT_YELLOW : "#FFFFFF"}
                stroke="#070B18"
                strokeWidth={2.5}
              />
              {showVal ? (
                <text
                  x={pt.x}
                  y={Math.max(18, pt.y - 14)}
                  textAnchor={idx === 0 ? "start" : isLast ? "end" : "middle"}
                  fontFamily={CONDENSED_FONT}
                  fontSize={pt.highlight ? 24 : 19}
                  fontWeight={800}
                  fill={pt.highlight ? HOT_YELLOW : "#FFFFFF"}
                >
                  {pt.displayValue}
                </text>
              ) : null}
              <text
                x={pt.x}
                y={vbH - 7}
                textAnchor={idx === 0 ? "start" : isLast ? "end" : "middle"}
                fontFamily={CONDENSED_FONT}
                fontSize={18}
                fontWeight={700}
                fill="#94A3B8"
              >
                {pt.label}
              </text>
            </g>
          );
        })}
      </svg>
    </ObsidianCard>
  );
};

const StatCounterDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
  readonly hudTheme: VisualTheme;
}> = ({ data, accent, hudTheme }) => {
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
  const counterSize = displayLen > 9 ? 58 : displayLen > 6 ? 74 : 90;
  const peakPop = spring({
    frame: Math.max(0, frame - 12),
    fps,
    config: { damping: 12, stiffness: 260 },
  });
  const sparkLen = 280;

  return (
    <ObsidianCard
      accentColor={accent}
      theme={hudTheme}
      highlight
      sheenDelay={8}
      style={{
        padding: "12px 22px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
        maxHeight: 256,
        overflow: "hidden",
      }}
    >
      <CornerReticles accentColor={HOT_YELLOW} inset={8} />

      <span
        style={{
          fontFamily: CONDENSED_FONT,
          fontSize: 16,
          fontWeight: 800,
          letterSpacing: "0.14em",
          color: HOT_YELLOW,
          lineHeight: 1,
        }}
      >
        {eyebrow}
      </span>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 18 }}>
        <div
          style={{
            fontFamily: DISPLAY_FONT,
            fontSize: counterSize,
            lineHeight: 0.92,
            letterSpacing: "0.01em",
            fontVariantNumeric: "tabular-nums",
            color: "#FFFFFF",
            whiteSpace: "nowrap",
            flexShrink: 0,
          }}
        >
          <span style={{ color: accent }}>{prefix}</span>
          {currentVal}
          <span style={{ color: HOT_YELLOW }}>{suffix}</span>
        </div>

        <svg width="240" height="84" viewBox="0 0 260 94" style={{ flex: 1, maxWidth: 260, overflow: "visible" }}>
          {[24, 52, 80].map((y) => (
            <line
              key={y}
              x1="4"
              y1={y}
              x2="250"
              y2={y}
              stroke="rgba(255,255,255,0.16)"
              strokeWidth="1.5"
              strokeDasharray="5 5"
            />
          ))}
          <path
            d="M 8 84 C 62 78, 106 64, 150 48 C 192 34, 222 18, 246 10"
            fill="none"
            stroke={accent}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={sparkLen}
            strokeDashoffset={sparkLen * (1 - progress)}
          />
          {frame >= 12 ? (
            <circle
              cx="246"
              cy="10"
              r={8 * peakPop}
              fill={HOT_YELLOW}
              stroke="#FFFFFF"
              strokeWidth="2.5"
            />
          ) : null}
        </svg>
      </div>

      <div
        style={{
          width: "100%",
          height: 8,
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

      {caption ? (
        <span
          style={{
            fontSize: 20,
            fontWeight: 700,
            lineHeight: 1.18,
            color: "#E2E8F0",
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
          }}
        >
          {caption}
        </span>
      ) : null}
    </ObsidianCard>
  );
};

const DotGridDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
  readonly hudTheme: VisualTheme;
}> = ({ data, accent, hudTheme }) => {
  const frame = useCurrentFrame();
  const title = cleanText(data.grid_title || "OUT OF 100").toUpperCase();
  const highlighted = Math.min(100, Math.max(1, Number(data.highlighted_count ?? 50)));
  const statHeadline = cleanText(data.stat_headline || `${highlighted}%`);
  const statLabel = cleanText(data.stat_label);
  const subtext = cleanText(data.subtext);

  // Proportional 20-dot (10x2) crisp matrix
  const litTotal = Math.max(1, Math.min(20, Math.round((highlighted / 100) * 20)));
  const fillProgress = interpolate(frame, [2, 22], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const litLimit = Math.round(litTotal * fillProgress);
  const cells = Array.from({ length: 20 }, (_, i) => i);

  return (
    <ObsidianCard
      accentColor={accent}
      theme={hudTheme}
      sheenDelay={10}
      style={{
        padding: "12px 20px",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        maxHeight: 256,
        overflow: "hidden",
      }}
    >
      <EyebrowHeader eyebrow="SCALE MATRIX" title={title} accent={accent} hudTheme={hudTheme} />

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 22 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 165, flexShrink: 0 }}>
          <span
            style={{
              fontFamily: DISPLAY_FONT,
              fontSize: statHeadline.length > 5 ? 54 : 72,
              lineHeight: 0.92,
              color: HOT_YELLOW,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {statHeadline}
          </span>
          {statLabel ? (
            <span
              style={{
                fontSize: 18,
                fontWeight: 700,
                color: "#CBD5E1",
                lineHeight: 1.15,
                maxWidth: 210,
              }}
            >
              {statLabel}
            </span>
          ) : null}
        </div>

        {/* 10x2 proportional matrix */}
        <div
          style={{
            flex: 1,
            display: "grid",
            gridTemplateColumns: "repeat(10, 1fr)",
            gap: 9,
            maxWidth: 420,
          }}
        >
          {cells.map((idx) => {
            const isLit = idx < litLimit;
            const act = 2 + (idx / Math.max(1, litTotal)) * 20;
            const diff = frame - act;
            const pop =
              isLit && diff >= 0 && diff <= 7
                ? interpolate(diff, [0, 3, 7], [0.75, 1.24, 1], {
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
                  boxShadow: isLit ? "0 0 12px rgba(255, 225, 77, 0.45)" : "none",
                  transform: `scale(${pop})`,
                }}
              />
            );
          })}
        </div>
      </div>

      {subtext ? (
        <span
          style={{
            fontSize: 18,
            fontWeight: 600,
            color: "#CBD5E1",
            borderTop: "1px solid rgba(255,255,255,0.14)",
            paddingTop: 5,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {subtext}
        </span>
      ) : null}
    </ObsidianCard>
  );
};

const FlowDiagramDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
  readonly hudTheme: VisualTheme;
}> = ({ data, accent, hudTheme }) => {
  const frame = useCurrentFrame();
  const title = cleanText(data.diagram_title || "HOW IT WORKS").toUpperCase();
  const steps = Array.isArray(data.steps) ? (data.steps as FlowStep[]).slice(0, 3) : [];

  return (
    <ObsidianCard
      accentColor={accent}
      theme={hudTheme}
      sheenDelay={10}
      style={{
        padding: "12px 20px",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        maxHeight: 256,
        overflow: "hidden",
      }}
    >
      <EyebrowHeader eyebrow="MECHANISM FLOW" title={title} accent={accent} hudTheme={hudTheme} />

      <div style={{ display: "flex", alignItems: "stretch", gap: 8 }}>
        {steps.map((step, idx) => {
          const reveal = interpolate(frame, [idx * 5, idx * 5 + 9], [0.25, 1], {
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
                  padding: "9px 11px",
                  borderRadius: 11,
                  backgroundColor: isFinal
                    ? "rgba(255, 225, 77, 0.14)"
                    : "rgba(255, 255, 255, 0.06)",
                  border: isFinal
                    ? `1.5px solid ${HOT_YELLOW}`
                    : `1px solid ${accent}66`,
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                  opacity: reveal,
                  transform: `translateY(${(1 - reveal) * 10}px)`,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                  <span
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 6,
                      backgroundColor: isFinal ? HOT_YELLOW : accent,
                      color: INK_DARK,
                      fontFamily: CONDENSED_FONT,
                      fontSize: 15,
                      fontWeight: 800,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    {String(idx + 1).padStart(2, "0")}
                  </span>
                  <span
                    style={{
                      fontSize: 19,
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
                    fontSize: 17,
                    fontWeight: 600,
                    lineHeight: 1.2,
                    color: "#CBD5E1",
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical",
                    overflow: "hidden",
                  }}
                >
                  {cleanText(step.detail)}
                </span>
              </div>
              {!isFinal ? (
                <div style={{ display: "flex", alignItems: "center", opacity: reveal, flexShrink: 0 }}>
                  <svg width="16" height="20" viewBox="0 0 16 20">
                    <polygon points="2,3 14,10 2,17" fill={HOT_YELLOW} />
                  </svg>
                </div>
              ) : null}
            </React.Fragment>
          );
        })}
      </div>
    </ObsidianCard>
  );
};

const TimelineDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly accent: string;
  readonly hudTheme: VisualTheme;
}> = ({ data, accent, hudTheme }) => {
  const frame = useCurrentFrame();
  const title = cleanText(data.timeline_title || "TIMELINE").toUpperCase();
  const events = Array.isArray(data.events) ? (data.events as TimelineEvent[]).slice(0, 3) : [];
  const spinePct = interpolate(frame, [2, 22], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  return (
    <ObsidianCard
      accentColor={accent}
      theme={hudTheme}
      sheenDelay={10}
      style={{
        padding: "12px 20px",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        maxHeight: 256,
        overflow: "hidden",
      }}
    >
      <EyebrowHeader eyebrow="EVOLUTION" title={title} accent={accent} hudTheme={hudTheme} />

      <div style={{ position: "relative", paddingTop: 14 }}>
        <div
          style={{
            position: "absolute",
            top: 6,
            left: 10,
            right: 10,
            height: 3,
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

        <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, events.length)}, 1fr)`, gap: 14 }}>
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
                  gap: 3,
                  opacity: reveal,
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    top: -13,
                    left: 0,
                    width: 12,
                    height: 12,
                    borderRadius: "50%",
                    backgroundColor: isLast ? HOT_YELLOW : accent,
                    border: "2.5px solid #070B18",
                  }}
                />
                <span
                  style={{
                    fontFamily: CONDENSED_FONT,
                    fontSize: 18,
                    fontWeight: 800,
                    letterSpacing: "0.08em",
                    color: isLast ? HOT_YELLOW : accent,
                    marginTop: 6,
                  }}
                >
                  {cleanText(evt.year).toUpperCase()}
                </span>
                <span
                  style={{
                    fontSize: 20,
                    fontWeight: 800,
                    color: "#FFFFFF",
                    lineHeight: 1.12,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {cleanText(evt.event)}
                </span>
                <span
                  style={{
                    fontSize: 16,
                    fontWeight: 500,
                    color: "#CBD5E1",
                    lineHeight: 1.2,
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical",
                    overflow: "hidden",
                  }}
                >
                  {cleanText(evt.detail)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </ObsidianCard>
  );
};

const ComparisonTableDeck: React.FC<{ readonly data: Record<string, unknown> }> = ({ data }) => {
  const frame = useCurrentFrame();
  const title = cleanText(data.table_title || "COMPARISON").toUpperCase();
  const leftHeader = cleanText(data.left_header || "Option A");
  const rightHeader = cleanText(data.right_header || "Option B");
  const rows = Array.isArray(data.rows) ? (data.rows as TableRow[]).slice(0, 3) : [];

  return (
    <div
      style={{
        width: "100%",
        maxHeight: 256,
        borderRadius: 14,
        backgroundColor: PAPER_BG,
        color: INK_DARK,
        border: `2.5px solid ${INK_DARK}`,
        boxShadow: "0 18px 36px rgba(2, 6, 20, 0.56)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "9px 18px",
          background: "linear-gradient(135deg, #070C1B 0%, #111B33 100%)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <span
          style={{
            fontFamily: CONDENSED_FONT,
            fontSize: 23,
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
            padding: "3px 10px",
            borderRadius: 999,
            backgroundColor: HOT_YELLOW,
            color: INK_DARK,
            fontSize: 13,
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
          padding: "6px 18px",
          borderBottom: "2px dashed #CBD5E1",
          backgroundColor: "#E2E8F0",
          fontSize: 15,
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
              padding: "7px 18px",
              backgroundColor: idx % 2 === 1 ? "#F1F5F9" : PAPER_BG,
              borderBottom: idx < rows.length - 1 ? "1px solid #CBD5E1" : "none",
              opacity: reveal,
              fontSize: 19,
            }}
          >
            <span style={{ fontWeight: 700, color: INK_DARK }}>{cleanText(row.feature)}</span>
            <span
              style={{
                textAlign: "center",
                fontWeight: row.winner === "left" ? 800 : 600,
                color: row.winner === "left" ? "#047857" : "#64748B",
              }}
            >
              {cleanText(row.left_value)}
            </span>
            <span
              style={{
                textAlign: "center",
                fontWeight: row.winner === "right" ? 800 : 600,
                color: row.winner === "right" ? "#BE123C" : "#475569",
              }}
            >
              {cleanText(row.right_value)}
            </span>
          </div>
        );
      })}
    </div>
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
    <div
      style={{
        position: "relative",
        maxHeight: 256,
        padding: "13px 20px",
        borderRadius: 14,
        backgroundColor: PAPER_BG,
        border: `2.5px solid ${INK_DARK}`,
        boxShadow: "0 18px 36px rgba(2, 6, 20, 0.56)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        transform: "rotate(-0.6deg)",
        overflow: "hidden",
      }}
    >
      <CornerReticles accentColor={SIGNAL_RED} inset={8} />
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span
          style={{
            padding: "4px 12px",
            borderRadius: 5,
            backgroundColor: "#0F172A",
            color: HOT_YELLOW,
            fontFamily: CONDENSED_FONT,
            fontSize: 18,
            fontWeight: 800,
            letterSpacing: "0.08em",
          }}
        >
          {badge}
        </span>
        <div style={{ flex: 1, height: 2, backgroundColor: "#CBD5E1", borderRadius: 99 }} />
      </div>
      <span
        style={{
          fontSize: 28,
          lineHeight: 1.1,
          fontWeight: 800,
          color: INK_DARK,
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }}
      >
        {headline}
      </span>
      {highlightPhrase ? (
        <div style={{ position: "relative", alignSelf: "flex-start", padding: "5px 12px" }}>
          <div
            style={{
              position: "absolute",
              inset: 0,
              width: `${sweepPct}%`,
              borderRadius: 6,
              background: "linear-gradient(90deg, #FEF08A 0%, #FDE047 100%)",
              borderLeft: `5px solid ${SIGNAL_RED}`,
            }}
          />
          <span style={{ position: "relative", fontSize: 23, fontWeight: 800, color: INK_DARK }}>
            {highlightPhrase}
          </span>
        </div>
      ) : null}
      {subtext ? (
        <span
          style={{
            fontSize: 19,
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
    <div
      style={{
        position: "relative",
        maxHeight: 256,
        padding: "12px 20px",
        borderRadius: 14,
        backgroundColor: PAPER_BG,
        border: `2.5px solid ${INK_DARK}`,
        boxShadow: "0 18px 36px rgba(2, 6, 20, 0.56)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        transform: "rotate(-0.6deg)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          borderBottom: "2px solid rgba(15,23,42,0.18)",
          paddingBottom: 6,
        }}
      >
        <span
          style={{
            fontFamily: CONDENSED_FONT,
            fontSize: 18,
            fontWeight: 800,
            letterSpacing: "0.12em",
            color: SIGNAL_RED,
          }}
        >
          {sourceHeader}
        </span>
        {docDate ? (
          <span
            style={{
              fontFamily: CONDENSED_FONT,
              fontSize: 17,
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
          fontSize: 22,
          lineHeight: 1.28,
          fontWeight: 700,
          color: INK_DARK,
          display: "-webkit-box",
          WebkitLineClamp: 4,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }}
      >
        {excerptBefore ? <span style={{ opacity: 0.62 }}>{excerptBefore} </span> : null}
        <span
          style={{
            display: "inline",
            padding: "1px 6px",
            borderRadius: 5,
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
            right: 16,
            bottom: 12,
            padding: "4px 12px",
            border: `3px solid ${SIGNAL_RED}`,
            borderRadius: 6,
            color: SIGNAL_RED,
            fontFamily: DISPLAY_FONT,
            fontSize: 22,
            letterSpacing: "0.08em",
            backgroundColor: "rgba(250,248,242,0.92)",
            opacity: interpolate(stampSpring, [0, 1], [0, 0.94]),
            transform: `rotate(-8deg) scale(${interpolate(stampSpring, [0, 1], [1.6, 1])})`,
          }}
        >
          {stampText}
        </div>
      ) : null}
    </div>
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
    <div
      style={{
        position: "relative",
        maxHeight: 256,
        padding: "14px 22px 14px 26px",
        borderRadius: 14,
        backgroundColor: PAPER_BG,
        border: `2.5px solid ${INK_DARK}`,
        boxShadow: "0 18px 36px rgba(2, 6, 20, 0.56)",
        display: "flex",
        flexDirection: "column",
        gap: 9,
        overflow: "hidden",
        transform: "rotate(0.5deg)",
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: 8,
          height: `${spinePct}%`,
          backgroundColor: SIGNAL_RED,
        }}
      />
      <p
        style={{
          margin: 0,
          fontSize: 25,
          lineHeight: 1.22,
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
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 28, height: 4, borderRadius: 2, backgroundColor: SIGNAL_RED }} />
          <span style={{ fontSize: 19, fontWeight: 800, color: INK_DARK }}>{attribution}</span>
        </div>
      ) : null}
    </div>
  );
};

const LoopCloserDeck: React.FC<{
  readonly data: Record<string, unknown>;
  readonly durationInFrames: number;
  readonly accent: string;
  readonly hudTheme: VisualTheme;
}> = ({ data, durationInFrames, accent, hudTheme }) => {
  const frame = useCurrentFrame();
  const headline = cleanText(data.payoff_headline || "");
  const takeawayLabel = cleanText(data.takeaway_label || "").toUpperCase();
  const rawPrompt = cleanText(data.loop_prompt || "FOLLOW THE MONEY").replace(/\s*->\s*$/, "");
  const matchCut = interpolate(
    frame,
    [Math.max(0, durationInFrames - 6), Math.max(1, durationInFrames)],
    [1.0, 1.035],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.32, 0, 0.67, 0),
    }
  );

  return (
    <ObsidianCard
      accentColor={accent}
      theme={hudTheme}
      highlight
      sheenDelay={4}
      style={{
        padding: "14px 22px",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        maxHeight: 196,
        overflow: "hidden",
        transform: `scale(${matchCut})`,
      }}
    >
      <CornerReticles accentColor={HOT_YELLOW} inset={8} />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <span
          style={{
            fontFamily: CONDENSED_FONT,
            fontSize: 20,
            fontWeight: 800,
            letterSpacing: "0.14em",
            color: HOT_YELLOW,
            lineHeight: 1,
          }}
        >
          {rawPrompt.toUpperCase()}
        </span>
        {takeawayLabel ? (
          <span
            style={{
              padding: "3px 10px",
              borderRadius: 5,
              backgroundColor: "rgba(255, 255, 255, 0.12)",
              fontFamily: CONDENSED_FONT,
              fontSize: 15,
              fontWeight: 800,
              letterSpacing: "0.10em",
              color: "#E2E8F0",
              whiteSpace: "nowrap",
            }}
          >
            {takeawayLabel}
          </span>
        ) : null}
      </div>

      <h2
        style={{
          margin: 0,
          fontSize: headline.length > 42 ? 32 : 38,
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

      <KineticRule accentColor={accent} theme={hudTheme} startFrame={0} maxWidth={280} />
    </ObsidianCard>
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
  const hudTheme = buildObsidianTheme(hudAccent);

  const isHook = sceneIndex === 0 || scene.scene_type === "hook_split";
  const isCloser =
    (totalScenes > 1 && sceneIndex === totalScenes - 1) || scene.scene_type === "loop_closer";

  // Crisp 5-frame slide/fade entrance synced to whip-cut landing; Scene 0 stays 100% opaque & unshifted at frame 0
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
      : interpolate(frame, [0, 5], [16, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.bezier(0.16, 1, 0.3, 1),
        });

  const renderCard = () => {
    if (isHook) {
      return <HookSplitDeck data={scene.data} accent={hudAccent} hudTheme={hudTheme} />;
    }
    if (isCloser) {
      return (
        <LoopCloserDeck
          data={scene.data}
          durationInFrames={scene.durationInFrames}
          accent={hudAccent}
          hudTheme={hudTheme}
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
        return <DollarSplitDeck data={scene.data} accent={hudAccent} hudTheme={hudTheme} />;
      case "bar_chart":
        return <BarChartDeck data={scene.data} accent={hudAccent} hudTheme={hudTheme} />;
      case "line_chart":
        return <LineChartDeck data={scene.data} accent={hudAccent} hudTheme={hudTheme} />;
      case "stat_counter":
        return <StatCounterDeck data={scene.data} accent={hudAccent} hudTheme={hudTheme} />;
      case "dot_grid":
        return <DotGridDeck data={scene.data} accent={hudAccent} hudTheme={hudTheme} />;
      case "flow_diagram":
        return <FlowDiagramDeck data={scene.data} accent={hudAccent} hudTheme={hudTheme} />;
      case "timeline_stack":
        return <TimelineDeck data={scene.data} accent={hudAccent} hudTheme={hudTheme} />;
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
    // Strict upper editorial deck (y: 215..485, left: 64, right: 168), leaving y: 500..1330 completely open for the 3D hero
    <div
      style={{
        position: "absolute",
        top: isCloser ? 222 : 215,
        left: 64,
        right: 168,
        maxHeight: isCloser ? 198 : 270,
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
