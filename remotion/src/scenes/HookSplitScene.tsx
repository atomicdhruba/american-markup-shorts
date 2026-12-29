import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  CONDENSED_FONT,
  CornerReticles,
  DISPLAY_FONT,
  HeadlinePlate,
  KineticRule,
  ObsidianCard,
  SCENE_PADDING,
  StampBadge,
} from "../components/MotionPrimitives";
import type { VisualTheme } from "../themes";

type HookVariant = "price_shock" | "receipt_zoom" | "split_stack" | "spotlight_stat";

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
  readonly theme?: VisualTheme;
};

export const HookSplitScene: React.FC<Props> = ({ data, accentColor, theme }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const isWidescreen = width > height;

  const rawVariant = String(data.hook_variant ?? "spotlight_stat") as HookVariant;
  const variant: HookVariant = (
    ["price_shock", "receipt_zoom", "split_stack", "spotlight_stat"].includes(rawVariant)
      ? rawVariant
      : "spotlight_stat"
  ) as HookVariant;

  const kicker = String(data.kicker ?? "MONEY MATH").toUpperCase();
  const headline = String(data.headline ?? "");
  const leftLabel = String(data.left_label ?? "Expected").toUpperCase();
  const leftValue = String(data.left_value ?? "$0");
  const rightLabel = String(data.right_label ?? "Actual").toUpperCase();
  const rightValue = String(data.right_value ?? "$100");

  const activeAccent = theme?.accentPrimary ?? accentColor;
  const hotAccent = theme?.accentHot ?? "#FFE14D";

  // Frame 0 crisp snap (already 100% opaque at frame=0, zero fade-in)
  const heroSnap = interpolate(frame, [0, 6], [1.06, 1.0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const revealSpring = spring({
    frame: Math.max(0, frame - 8),
    fps,
    config: { damping: 12, stiffness: 320 },
  });
  const recoilY =
    frame >= 10 && frame <= 16
      ? interpolate(frame, [10, 12, 16], [0, 4, 0], { extrapolateRight: "clamp" })
      : 0;

  if (isWidescreen) {
    return (
      <AbsoluteFill
        style={{
          padding: SCENE_PADDING,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 28,
        }}
      >
        <StampBadge text={kicker} accentColor={activeAccent} theme={theme} />
        <HeadlinePlate theme={theme}>
          <h1
            style={{
              margin: 0,
              fontSize: 78,
              lineHeight: 0.98,
              fontWeight: 800,
              color: theme?.textPrimary ?? "#FFFFFF",
              textShadow: theme?.textShadow ?? "0 10px 32px rgba(0,0,0,0.92)",
            }}
          >
            {headline}
          </h1>
          <KineticRule accentColor={activeAccent} theme={theme} startFrame={0} maxWidth={280} />
        </HeadlinePlate>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
          <ObsidianCard accentColor={activeAccent} theme={theme} style={{ padding: "24px 22px" }}>
            <div style={{ fontFamily: CONDENSED_FONT, fontSize: 22, color: theme?.cardMutedText ?? "#94A3B8" }}>
              {leftLabel}
            </div>
            <div style={{ fontFamily: DISPLAY_FONT, fontSize: 64, color: theme?.cardText ?? "#F1F5F9" }}>
              {leftValue}
            </div>
          </ObsidianCard>
          <ObsidianCard accentColor={activeAccent} theme={theme} highlight style={{ padding: "24px 22px" }}>
            <div style={{ fontFamily: CONDENSED_FONT, fontSize: 22, color: hotAccent }}>{rightLabel}</div>
            <div style={{ fontFamily: DISPLAY_FONT, fontSize: 72, color: hotAccent }}>{rightValue}</div>
          </ObsidianCard>
        </div>
      </AbsoluteFill>
    );
  }

  const headlineShadow = "0 8px 26px rgba(0, 0, 0, 0.96), 0 2px 6px rgba(0, 0, 0, 0.92)";
  const eyebrowEl = (
    <span
      style={{
        fontFamily: CONDENSED_FONT,
        fontSize: 22,
        fontWeight: 800,
        letterSpacing: "0.16em",
        color: hotAccent,
        textShadow: "0 4px 14px rgba(0, 0, 0, 0.95)",
      }}
    >
      {kicker}
    </span>
  );

  const tensionHeadline = (size = 68) => (
    <h1
      style={{
        margin: 0,
        fontSize: headline.length > 26 ? Math.max(54, size - 10) : size,
        lineHeight: 0.98,
        letterSpacing: "-0.02em",
        fontWeight: 800,
        color: "#FFFFFF",
        textShadow: headlineShadow,
      }}
    >
      {headline}
    </h1>
  );

  return (
    <AbsoluteFill
      style={{
        padding: "285px 168px 560px 64px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-start",
        gap: 24,
        transform: `translateY(${recoilY}px)`,
      }}
    >
      {variant === "price_shock" ? (
        <>
          <ObsidianCard
            accentColor={hotAccent}
            theme={theme}
            highlight
            sheenDelay={2}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              padding: "24px 26px",
              background: "rgba(6, 10, 22, 0.84)",
              border: `2px solid ${hotAccent}88`,
              boxShadow: `0 24px 60px rgba(0, 0, 0, 0.84), 0 0 40px ${hotAccent}30`,
              transform: `scale(${heroSnap})`,
            }}
          >
            <CornerReticles accentColor={hotAccent} inset={10} />
            {eyebrowEl}
            {rightValue.length <= 7 ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 20,
                  width: "100%",
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                  <span
                    style={{
                      fontFamily: CONDENSED_FONT,
                      fontSize: 24,
                      fontWeight: 700,
                      letterSpacing: "0.10em",
                      color: "#CBD5E1",
                    }}
                  >
                    {rightLabel}
                  </span>
                  <span
                    style={{
                      fontFamily: DISPLAY_FONT,
                      fontSize: rightValue.length > 5 ? 124 : 156,
                      lineHeight: 0.92,
                      letterSpacing: "-0.02em",
                      color: hotAccent,
                      textShadow: `0 12px 36px ${hotAccent}45, 0 6px 20px rgba(0,0,0,0.95)`,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {rightValue}
                  </span>
                </div>
                <div
                  style={{
                    display: "inline-flex",
                    flexDirection: "column",
                    alignItems: "flex-end",
                    gap: 4,
                    padding: "12px 18px",
                    borderRadius: 12,
                    background: "rgba(220, 38, 38, 0.24)",
                    border: "1.5px solid rgba(239, 68, 68, 0.72)",
                    flexShrink: 0,
                    transform: `scale(${interpolate(revealSpring, [0, 1], [1.08, 1])})`,
                  }}
                >
                  <span
                    style={{
                      fontFamily: CONDENSED_FONT,
                      fontSize: 22,
                      fontWeight: 700,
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
                      fontSize: 48,
                      lineHeight: 1,
                      color: "#E2E8F0",
                      textDecoration: "line-through",
                      textDecorationColor: "#EF4444",
                      textDecorationThickness: "3px",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {leftValue}
                  </span>
                </div>
              </div>
            ) : (
              <>
                <span
                  style={{
                    fontFamily: CONDENSED_FONT,
                    fontSize: 26,
                    fontWeight: 700,
                    letterSpacing: "0.10em",
                    color: "#CBD5E1",
                  }}
                >
                  {rightLabel}
                </span>
                <span
                  style={{
                    fontFamily: DISPLAY_FONT,
                    fontSize: 112,
                    lineHeight: 0.92,
                    letterSpacing: "-0.02em",
                    color: hotAccent,
                    textShadow: `0 12px 36px ${hotAccent}45, 0 6px 20px rgba(0,0,0,0.95)`,
                  }}
                >
                  {rightValue}
                </span>
                <div
                  style={{
                    marginTop: 8,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 14,
                    alignSelf: "flex-start",
                    padding: "8px 16px",
                    borderRadius: 10,
                    background: "rgba(220, 38, 38, 0.24)",
                    border: "1.5px solid rgba(239, 68, 68, 0.72)",
                    transform: `scale(${interpolate(revealSpring, [0, 1], [1.08, 1])})`,
                  }}
                >
                  <span style={{ fontFamily: CONDENSED_FONT, fontSize: 24, fontWeight: 700, color: "#FCA5A5" }}>
                    {leftLabel}:
                  </span>
                  <span
                    style={{
                      fontFamily: DISPLAY_FONT,
                      fontSize: 38,
                      color: "#E2E8F0",
                      textDecoration: "line-through",
                      textDecorationColor: "#EF4444",
                      textDecorationThickness: "3px",
                    }}
                  >
                    {leftValue}
                  </span>
                </div>
              </>
            )}
          </ObsidianCard>
          {tensionHeadline(66)}
        </>
      ) : null}

      {variant === "receipt_zoom" ? (
        <>
          {eyebrowEl}
          <ObsidianCard
            accentColor={hotAccent}
            theme={theme}
            highlight
            sheenDelay={4}
            style={{
              padding: "26px 28px",
              borderRadius: 18,
              background: "rgba(8, 12, 24, 0.88)",
              border: "2px solid rgba(255, 255, 255, 0.26)",
              boxShadow: "0 24px 58px rgba(0, 0, 0, 0.84)",
              transform: `rotate(-1.2deg) scale(${heroSnap})`,
              display: "flex",
              flexDirection: "column",
              gap: 16,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 16 }}>
              <span style={{ fontFamily: CONDENSED_FONT, fontSize: 28, fontWeight: 700, color: "#94A3B8" }}>
                {leftLabel}
              </span>
              <span style={{ fontFamily: DISPLAY_FONT, fontSize: 54, color: "#E2E8F0" }}>
                {leftValue}
              </span>
            </div>
            <div style={{ height: 2, background: "repeating-linear-gradient(90deg, #475569 0 10px, transparent 10px 18px)" }} />
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 16,
                padding: "14px 18px",
                borderRadius: 12,
                background: "rgba(220, 38, 38, 0.24)",
                border: "2px solid #FF2A4B",
                transform: `scale(${interpolate(revealSpring, [0, 1], [1.06, 1])})`,
              }}
            >
              <span style={{ fontFamily: CONDENSED_FONT, fontSize: 30, fontWeight: 800, color: "#FCA5A5" }}>
                {rightLabel}
              </span>
              <span style={{ fontFamily: DISPLAY_FONT, fontSize: rightValue.length > 7 ? 62 : 76, color: hotAccent }}>
                {rightValue}
              </span>
            </div>
          </ObsidianCard>
          {tensionHeadline(64)}
        </>
      ) : null}

      {variant === "split_stack" ? (
        <>
          {eyebrowEl}
          <div style={{ display: "flex", flexDirection: "column", gap: 14, transform: `scale(${heroSnap})` }}>
            <ObsidianCard
              accentColor={activeAccent}
              theme={theme}
              sheenDelay={40}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "18px 24px",
                borderRadius: 16,
                background: "rgba(9, 14, 28, 0.80)",
                border: "1.5px solid rgba(148, 163, 184, 0.28)",
                boxShadow: "0 14px 36px rgba(0, 0, 0, 0.55)",
              }}
            >
              <span style={{ fontFamily: CONDENSED_FONT, fontSize: 26, fontWeight: 700, color: "#94A3B8" }}>
                {leftLabel}
              </span>
              <span style={{ fontFamily: DISPLAY_FONT, fontSize: 58, color: "#E2E8F0" }}>
                {leftValue}
              </span>
            </ObsidianCard>
            <ObsidianCard
              accentColor={hotAccent}
              theme={theme}
              highlight
              sheenDelay={3}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "24px 26px",
                borderRadius: 18,
                background: "rgba(10, 15, 32, 0.90)",
                border: `2.5px solid ${hotAccent}`,
                boxShadow: `0 22px 54px rgba(0,0,0,0.82), 0 0 38px ${hotAccent}38`,
                transform: `scale(${interpolate(revealSpring, [0, 1], [1.05, 1])})`,
              }}
            >
              <CornerReticles accentColor={hotAccent} inset={8} />
              <span style={{ fontFamily: CONDENSED_FONT, fontSize: 28, fontWeight: 800, color: hotAccent }}>
                {rightLabel}
              </span>
              <span
                style={{
                  fontFamily: DISPLAY_FONT,
                  fontSize: rightValue.length > 8 ? 64 : 86,
                  lineHeight: 0.96,
                  color: "#FFFFFF",
                }}
              >
                {rightValue}
              </span>
            </ObsidianCard>
          </div>
          {tensionHeadline(64)}
        </>
      ) : null}

      {variant === "spotlight_stat" ? (
        <>
          <ObsidianCard
            accentColor={hotAccent}
            theme={theme}
            highlight
            sheenDelay={2}
            style={{
              padding: "24px 26px",
              borderRadius: 20,
              background: "rgba(6, 10, 22, 0.82)",
              border: `2px solid ${activeAccent}88`,
              boxShadow: `0 22px 56px rgba(0, 0, 0, 0.82), 0 0 36px ${activeAccent}2e`,
              transform: `scale(${heroSnap})`,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <CornerReticles accentColor={hotAccent} inset={10} />
            {eyebrowEl}
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 16 }}>
              <span
                style={{
                  fontFamily: DISPLAY_FONT,
                  fontSize: rightValue.length > 8 ? 92 : rightValue.length > 5 ? 118 : 138,
                  lineHeight: 0.94,
                  color: hotAccent,
                  textShadow: `0 10px 30px ${hotAccent}40`,
                }}
              >
                {rightValue}
              </span>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontFamily: CONDENSED_FONT, fontSize: 22, color: "#94A3B8" }}>{leftLabel}</div>
                <div style={{ fontFamily: DISPLAY_FONT, fontSize: 44, color: "#FFFFFF" }}>{leftValue}</div>
              </div>
            </div>
            <div style={{ fontFamily: CONDENSED_FONT, fontSize: 26, fontWeight: 700, color: "#E2E8F0" }}>
              {rightLabel}
            </div>
          </ObsidianCard>
          <div>
            {tensionHeadline(68)}
            <KineticRule accentColor={hotAccent} theme={theme} startFrame={0} maxWidth={260} />
          </div>
        </>
      ) : null}
    </AbsoluteFill>
  );
};
