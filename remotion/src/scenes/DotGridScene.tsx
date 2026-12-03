import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
};

export const DotGridScene: React.FC<Props> = ({ data, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const title = String(data.grid_title ?? "OUT OF 100");
  const highlighted = Math.min(100, Math.max(1, Number(data.highlighted_count ?? 50)));
  const extra = Math.min(20, Math.max(0, Number(data.extra_count ?? 0)));
  const statHeadline = String(data.stat_headline ?? `${highlighted}%`);
  const statLabel = String(data.stat_label ?? "");
  const subtext = String(data.subtext ?? "");

  const fillProgress = interpolate(frame, [2, 22], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const litLimit = Math.round(highlighted * fillProgress);
  const extraProgress = interpolate(frame, [22, 30], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const extraLit = Math.round(extra * extraProgress);

  const subReveal = spring({
    frame: Math.max(0, frame - 20),
    fps,
    config: { damping: 16, stiffness: 180 },
  });

  const cells = Array.from({ length: 100 }, (_, i) => i);
  const overflowCells = Array.from({ length: extra }, (_, i) => i);

  return (
    <AbsoluteFill
      style={{
        padding: "185px 135px 460px 64px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 18,
      }}
    >
      <h2
        style={{
          margin: 0,
          fontSize: 46,
          lineHeight: 1.08,
          fontWeight: 800,
          color: "#FFFFFF",
          textShadow: "0 6px 24px rgba(0, 0, 0, 0.85)",
        }}
      >
        {title}
      </h2>

      <div
        style={{
          padding: "24px 26px",
          borderRadius: 26,
          backgroundColor: "rgba(8, 12, 22, 0.72)",
          backdropFilter: "blur(14px)",
          border: `2px solid ${accentColor}66`,
          boxShadow: "0 20px 44px rgba(0, 0, 0, 0.5)",
          display: "flex",
          flexDirection: "column",
          gap: 18,
        }}
      >
        <div style={{ display: "flex", alignItems: "baseline", gap: 18 }}>
          <span
            style={{
              fontSize: 80,
              lineHeight: 1,
              fontWeight: 800,
              fontVariantNumeric: "tabular-nums",
              color: accentColor,
            }}
          >
            {statHeadline}
          </span>
          <span style={{ fontSize: 30, fontWeight: 700, color: "#E2E8F0", lineHeight: 1.2 }}>
            {statLabel}
          </span>
        </div>

        {/* 10x10 visual dot matrix */}
        <div
          style={{
            width: "100%",
            maxWidth: 560,
            alignSelf: "center",
            display: "grid",
            gridTemplateColumns: "repeat(10, 1fr)",
            gap: 10,
          }}
        >
          {cells.map((idx) => {
            const isLit = idx < litLimit;
            return (
              <div
                key={idx}
                style={{
                  width: "100%",
                  aspectRatio: "1",
                  borderRadius: "50%",
                  backgroundColor: isLit ? accentColor : "rgba(148, 163, 184, 0.22)",
                  boxShadow: isLit ? `0 0 12px ${accentColor}55` : "none",
                }}
              />
            );
          })}
        </div>

        {/* Optional overflow row (e.g., 104 tickets sold for 100 seats) */}
        {extra > 0 ? (
          <div style={{ display: "flex", alignItems: "center", gap: 10, paddingTop: 4 }}>
            <span style={{ fontSize: 22, fontWeight: 700, color: "#F43F5E", marginRight: 6 }}>
              +{extra} EXTRA
            </span>
            {overflowCells.map((idx) => {
              const isOverflowLit = idx < extraLit;
              return (
                <div
                  key={`extra-${idx}`}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: "50%",
                    backgroundColor: isOverflowLit ? "#F43F5E" : "rgba(244, 63, 94, 0.2)",
                    boxShadow: isOverflowLit ? "0 0 12px rgba(244, 63, 94, 0.7)" : "none",
                  }}
                />
              );
            })}
          </div>
        ) : null}
      </div>

      {subtext ? (
        <div
          style={{
            padding: "16px 22px",
            borderRadius: 16,
            backgroundColor: "rgba(15, 23, 42, 0.85)",
            borderLeft: `5px solid ${accentColor}`,
            opacity: frame >= 20 ? subReveal : 0,
            translate: `0px ${(1 - subReveal) * 14}px`,
          }}
        >
          <span style={{ fontSize: 30, fontWeight: 600, color: "#CBD5E1" }}>{subtext}</span>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
