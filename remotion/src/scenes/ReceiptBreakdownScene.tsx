import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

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
    config: { damping: 16, stiffness: 170 },
  });

  const stampAt = Math.max(14, Math.min(26, Math.floor(durationInFrames * 0.48)));
  const stampFrame = Math.max(0, frame - stampAt);
  const stampSpring = spring({
    frame: stampFrame,
    fps,
    config: { damping: 11, stiffness: 260 },
  });
  const stampVisible = frame >= stampAt;

  return (
    <AbsoluteFill
      style={{
        padding: "185px 135px 460px 64px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "stretch",
      }}
    >
      <div
        style={{
          position: "relative",
          borderRadius: 18,
          backgroundColor: "#FAF8F2",
          color: "#0F172A",
          padding: "38px 34px 40px 34px",
          boxShadow: `0 30px 75px rgba(0, 0, 0, 0.72), 0 0 0 2px ${accentColor}66`,
          display: "flex",
          flexDirection: "column",
          gap: 20,
          transform: `rotate(-1.1deg) scale(${interpolate(cardReveal, [0, 1], [0.94, 1])}) translateY(${(1 - cardReveal) * 28}px)`,
        }}
      >
        {/* Top receipt header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "3px dashed #CBD5E1",
            paddingBottom: 18,
          }}
        >
          <span
            style={{
              fontSize: 32,
              fontWeight: 800,
              letterSpacing: "0.08em",
              color: "#0F172A",
            }}
          >
            {title.toUpperCase()}
          </span>
          <span
            style={{
              fontSize: 22,
              fontWeight: 700,
              padding: "6px 14px",
              borderRadius: 8,
              backgroundColor: "#E2E8F0",
              color: "#475569",
            }}
          >
            USD
          </span>
        </div>

        {/* Itemized rows */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {items.map((item, idx) => {
            const delay = 4 + idx * 6;
            const rowProgress = interpolate(frame, [delay, delay + 8], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(0.16, 1, 0.3, 1),
            });
            const isFee = Boolean(item.highlight);

            return (
              <div
                key={`${item.label}-${idx}`}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: isFee ? "14px 16px" : "8px 4px",
                  borderRadius: 14,
                  backgroundColor: isFee ? "rgba(244, 63, 94, 0.12)" : "transparent",
                  border: isFee ? "2px solid rgba(244, 63, 94, 0.45)" : "none",
                  opacity: rowProgress,
                  translate: `${(1 - rowProgress) * -22}px 0px`,
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span
                    style={{
                      fontSize: 32,
                      fontWeight: isFee ? 700 : 600,
                      color: isFee ? "#BE123C" : "#1E293B",
                    }}
                  >
                    {item.label}
                  </span>
                  {item.tag ? (
                    <span
                      style={{
                        fontSize: 21,
                        fontWeight: 700,
                        letterSpacing: "0.06em",
                        color: isFee ? "#E11D48" : "#64748B",
                      }}
                    >
                      {item.tag.toUpperCase()}
                    </span>
                  ) : null}
                </div>

                <span
                  style={{
                    fontSize: 36,
                    fontWeight: 800,
                    fontVariantNumeric: "tabular-nums",
                    color: isFee ? "#BE123C" : "#0F172A",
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
            paddingTop: 20,
            marginTop: 4,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
          }}
        >
          <span style={{ fontSize: 34, fontWeight: 700, color: "#334155" }}>
            {totalLabel.toUpperCase()}
          </span>
          <span
            style={{
              fontSize: 54,
              fontWeight: 800,
              fontVariantNumeric: "tabular-nums",
              color: "#0F172A",
            }}
          >
            {totalValue}
          </span>
        </div>

        {/* Slammed diagonal markup stamp */}
        {stampVisible ? (
          <div
            style={{
              position: "absolute",
              right: 26,
              top: -22,
              padding: "12px 24px",
              borderRadius: 12,
              backgroundColor: "#E11D48",
              border: "4px solid #FFF1F2",
              color: "#FFFFFF",
              fontSize: 30,
              fontWeight: 800,
              letterSpacing: "0.08em",
              boxShadow: "0 12px 28px rgba(225, 29, 72, 0.45)",
              transform: `rotate(-6deg) scale(${interpolate(stampSpring, [0, 1], [1.65, 1])})`,
              opacity: interpolate(stampSpring, [0, 0.4, 1], [0, 1, 1]),
            }}
          >
            {stampText.toUpperCase()}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
