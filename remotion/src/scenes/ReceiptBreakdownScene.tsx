import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CONDENSED_FONT, DISPLAY_FONT, SCENE_PADDING } from "../components/MotionPrimitives";

type ReceiptItem = {
  label: string;
  amount: string;
  highlight?: boolean;
  tag?: string;
};

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
};

const SerratedEdge: React.FC<{ readonly flip?: boolean }> = ({ flip = false }) => (
  <svg
    width="100%"
    height="14"
    viewBox="0 0 800 14"
    preserveAspectRatio="none"
    style={{
      display: "block",
      transform: flip ? "rotate(180deg)" : "none",
    }}
  >
    <polygon
      fill="#FAF8F2"
      points="0,14 20,0 40,14 60,0 80,14 100,0 120,14 140,0 160,14 180,0 200,14 220,0 240,14 260,0 280,14 300,0 320,14 340,0 360,14 380,0 400,14 420,0 440,14 460,0 480,14 500,0 520,14 540,0 560,14 580,0 600,14 620,0 640,14 660,0 680,14 700,0 720,14 740,0 760,14 780,0 800,14"
    />
  </svg>
);

export const ReceiptBreakdownScene: React.FC<Props> = ({ data, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  const title = String(data.receipt_title ?? "CUSTOMER RECEIPT");
  const items = Array.isArray(data.items) ? (data.items as ReceiptItem[]) : [];
  const totalLabel = String(data.total_label ?? "TOTAL PAID");
  const totalValue = String(data.total_value ?? "$0.00");
  const stampText = String(data.stamp_text ?? "MARKUP");

  const cardReveal = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 175 },
  });

  const stampAt = Math.max(14, Math.min(26, Math.floor(durationInFrames * 0.48)));
  const stampFrame = Math.max(0, frame - stampAt);
  const stampSpring = spring({
    frame: stampFrame,
    fps,
    config: { damping: 10, stiffness: 280 },
  });
  const stampVisible = frame >= stampAt;

  // Physical damped recoil shockwave right when the rubber stamp slams
  const recoil =
    frame >= stampAt && frame < stampAt + 8
      ? Math.sin((frame - stampAt) * 1.9) * interpolate(frame, [stampAt, stampAt + 8], [6, 0])
      : 0;

  return (
    <AbsoluteFill
      style={{
        padding: SCENE_PADDING,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "stretch",
      }}
    >
      <div
        style={{
          position: "relative",
          filter: "drop-shadow(0 30px 70px rgba(0, 0, 0, 0.78))",
          transform: `rotate(-1.1deg) scale(${interpolate(cardReveal, [0, 1], [0.94, 1])}) translate(${recoil * 0.5}px, ${(1 - cardReveal) * 28 + recoil}px)`,
        }}
      >
        <SerratedEdge />
        <div
          style={{
            position: "relative",
            backgroundColor: "#FAF8F2",
            color: "#0F172A",
            padding: "28px 34px 32px 34px",
            borderLeft: `6px solid ${accentColor}`,
            display: "flex",
            flexDirection: "column",
            gap: 18,
          }}
        >
          {/* Thermal receipt top header */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              borderBottom: "3px dashed #CBD5E1",
              paddingBottom: 16,
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  letterSpacing: "0.14em",
                  color: "#64748B",
                }}
              >
                TERM #04 · AUTH VERIFIED
              </span>
              <span
                style={{
                  fontFamily: CONDENSED_FONT,
                  fontSize: 38,
                  fontWeight: 800,
                  letterSpacing: "0.04em",
                  color: "#0F172A",
                  lineHeight: 1.05,
                }}
              >
                {title.toUpperCase()}
              </span>
            </div>
            <span
              style={{
                fontSize: 22,
                fontWeight: 800,
                padding: "8px 16px",
                borderRadius: 8,
                backgroundColor: "#0F172A",
                color: "#FFE14D",
              }}
            >
              USD
            </span>
          </div>

          {/* Itemized rows with highlighter sweep */}
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {items.map((item, idx) => {
              const delay = 4 + idx * 6;
              const rowProgress = interpolate(frame, [delay, delay + 9], [0, 1], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
                easing: Easing.bezier(0.16, 1, 0.3, 1),
              });
              const highlightWipe = interpolate(frame, [delay + 4, delay + 16], [0, 100], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
                easing: Easing.bezier(0.22, 1, 0.36, 1),
              });
              const isFee = Boolean(item.highlight);

              return (
                <div
                  key={`${item.label}-${idx}`}
                  style={{
                    position: "relative",
                    overflow: "hidden",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: isFee ? "14px 16px" : "8px 6px",
                    borderRadius: 12,
                    border: isFee ? "2px solid rgba(225, 29, 72, 0.45)" : "none",
                    opacity: rowProgress,
                    translate: `${(1 - rowProgress) * -22}px 0px`,
                  }}
                >
                  {isFee ? (
                    <div
                      style={{
                        position: "absolute",
                        inset: 0,
                        width: `${highlightWipe}%`,
                        background:
                          "linear-gradient(90deg, rgba(254, 240, 138, 0.55) 0%, rgba(254, 205, 211, 0.52) 100%)",
                      }}
                    />
                  ) : null}

                  <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 4 }}>
                    <span
                      style={{
                        fontSize: 32,
                        fontWeight: isFee ? 800 : 600,
                        color: isFee ? "#9F1239" : "#1E293B",
                      }}
                    >
                      {item.label}
                    </span>
                    {item.tag ? (
                      <span
                        style={{
                          fontSize: 20,
                          fontWeight: 800,
                          letterSpacing: "0.08em",
                          color: isFee ? "#E11D48" : "#64748B",
                        }}
                      >
                        {item.tag.toUpperCase()}
                      </span>
                    ) : null}
                  </div>

                  <span
                    style={{
                      position: "relative",
                      fontFamily: CONDENSED_FONT,
                      fontSize: 42,
                      fontWeight: 800,
                      fontVariantNumeric: "tabular-nums",
                      color: isFee ? "#9F1239" : "#0F172A",
                    }}
                  >
                    {item.amount}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Total row */}
          <div
            style={{
              borderTop: "3px dashed #94A3B8",
              paddingTop: 18,
              marginTop: 4,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
            }}
          >
            <span style={{ fontSize: 32, fontWeight: 700, color: "#334155" }}>
              {totalLabel.toUpperCase()}
            </span>
            <span
              style={{
                fontFamily: DISPLAY_FONT,
                fontSize: 60,
                fontVariantNumeric: "tabular-nums",
                color: "#0F172A",
              }}
            >
              {totalValue}
            </span>
          </div>

          {/* Slammed kinetic rubber stamp */}
          {stampVisible ? (
            <div
              style={{
                position: "absolute",
                right: 26,
                top: -20,
                padding: "12px 26px",
                borderRadius: 12,
                background: "linear-gradient(135deg, #FF2A4B 0%, #BE123C 100%)",
                border: "4px solid #FFF1F2",
                color: "#FFFFFF",
                fontFamily: CONDENSED_FONT,
                fontSize: 34,
                fontWeight: 800,
                letterSpacing: "0.08em",
                boxShadow: "0 14px 32px rgba(225, 29, 72, 0.55)",
                transform: `rotate(-7deg) scale(${interpolate(stampSpring, [0, 1], [2.0, 1])})`,
                opacity: interpolate(stampSpring, [0, 0.35, 1], [0, 1, 1]),
              }}
            >
              {stampText.toUpperCase()}
            </div>
          ) : null}
        </div>
        <SerratedEdge flip />
      </div>
    </AbsoluteFill>
  );
};
