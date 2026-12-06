import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  DISPLAY_FONT,
  ObsidianCard,
  SCENE_PADDING,
  SceneTitleHeader,
} from "../components/MotionPrimitives";
import type { VisualTheme } from "../themes";

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
  readonly theme?: VisualTheme;
};

export const DotGridScene: React.FC<Props> = ({ data, accentColor, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const title = String(data.grid_title ?? "OUT OF 100");
  const highlighted = Math.min(100, Math.max(1, Number(data.highlighted_count ?? 50)));
  const extra = Math.min(20, Math.max(0, Number(data.extra_count ?? 0)));
  const statHeadline = String(data.stat_headline ?? `${highlighted}%`);
  const statLabel = String(data.stat_label ?? "");
  const subtext = String(data.subtext ?? "");

  const fillProgress = interpolate(frame, [2, 24], [0, 1], {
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
    config: { damping: 16, stiffness: 185 },
  });

  const cells = Array.from({ length: 100 }, (_, i) => i);
  const overflowCells = Array.from({ length: extra }, (_, i) => i);
  const activeAccent = theme?.accentPrimary ?? accentColor;
  const hotAccent = theme?.accentHot ?? "#FFE14D";
  const isNoirOrCyber =
    theme?.name === "cyber_terminal" || theme?.name === "financial_emerald";
  const litDotColor = theme?.isLight ? "#DC2626" : activeAccent;
  const unlitDotColor = isNoirOrCyber
    ? "rgba(148, 163, 184, 0.22)"
    : theme?.isLight
      ? "rgba(11, 18, 32, 0.14)"
      : "rgba(11, 18, 32, 0.16)";

  return (
    <AbsoluteFill
      style={{
        padding: SCENE_PADDING,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 18,
      }}
    >
      <SceneTitleHeader title={title} accentColor={activeAccent} theme={theme} eyebrow="SCALE MATRIX" />

      <ObsidianCard
        accentColor={activeAccent}
        theme={theme}
        highlight={isNoirOrCyber}
        sheenDelay={16}
        style={{
          padding: "24px 26px",
          display: "flex",
          flexDirection: "column",
          gap: 18,
        }}
      >
        <div style={{ display: "flex", alignItems: "baseline", gap: 18 }}>
          <span
            style={{
              fontFamily: DISPLAY_FONT,
              fontSize: 94,
              lineHeight: 0.94,
              letterSpacing: "0.02em",
              fontVariantNumeric: "tabular-nums",
              color: isNoirOrCyber ? "#FFE14D" : hotAccent,
            }}
          >
            {statHeadline}
          </span>
          <span
            style={{
              fontSize: 30,
              fontWeight: 700,
              color: isNoirOrCyber ? theme?.cardHighlightText ?? "#E2E8F0" : theme?.cardText ?? "#E2E8F0",
              lineHeight: 1.2,
            }}
          >
            {statLabel}
          </span>
        </div>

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
            const activationFrame = 2 + (idx / Math.max(1, highlighted)) * 22;
            const waveDiff = frame - activationFrame;
            const popScale =
              isLit && waveDiff >= 0 && waveDiff <= 8
                ? interpolate(waveDiff, [0, 3, 8], [0.75, 1.26, 1], {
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
                  backgroundColor: isLit ? litDotColor : unlitDotColor,
                  transform: `scale(${popScale})`,
                }}
              />
            );
          })}
        </div>

        {extra > 0 ? (
          <div style={{ display: "flex", alignItems: "center", gap: 10, paddingTop: 4 }}>
            <span style={{ fontSize: 22, fontWeight: 800, color: "#FF2A4B", marginRight: 6 }}>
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
                    backgroundColor: isOverflowLit ? "#FF2A4B" : "rgba(255, 42, 75, 0.2)",
                  }}
                />
              );
            })}
          </div>
        ) : null}
      </ObsidianCard>

      {subtext ? (
        <div
          style={{
            padding: "16px 22px",
            borderRadius: 14,
            backgroundColor: theme?.isLight ? "#0B1220" : theme?.cardBg ?? "rgba(7, 11, 24, 0.92)",
            borderLeft: `5px solid ${hotAccent}`,
            opacity: frame >= 20 ? subReveal : 0,
            translate: `0px ${(1 - subReveal) * 14}px`,
          }}
        >
          <span
            style={{
              fontSize: 29,
              fontWeight: 700,
              color: theme?.isLight ? "#FFFFFF" : theme?.cardText ?? "#CBD5E1",
            }}
          >
            {subtext}
          </span>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
