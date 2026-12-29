import React from "react";
import { loadFont as loadAnton } from "@remotion/google-fonts/Anton";
import { loadFont as loadBarlowCondensed } from "@remotion/google-fonts/BarlowCondensed";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { VisualTheme } from "../themes";

const { fontFamily: antonFamily } = loadAnton("normal", {
  weights: ["400"],
  subsets: ["latin"],
});

const { fontFamily: condensedFamily } = loadBarlowCondensed("normal", {
  weights: ["700", "800"],
  subsets: ["latin"],
});

export const DISPLAY_FONT = `${antonFamily}, ${condensedFamily}, Impact, sans-serif`;
export const CONDENSED_FONT = `${condensedFamily}, "Arial Narrow", sans-serif`;
// Unified 9:16 safe window across YouTube Shorts, Instagram Reels, Facebook Reels, and IG 4:5 grid crops
export const SCENE_PADDING = "220px 168px 540px 64px";

export const StampBadge: React.FC<{
  readonly text: string;
  readonly accentColor: string;
  readonly theme?: VisualTheme;
  readonly urgent?: boolean;
}> = ({ text, accentColor, theme, urgent = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({
    frame,
    fps,
    config: { damping: 14, stiffness: 240 },
  });

  const bg = urgent ? "#DC2626" : theme ? (theme.isLight ? "#0B1220" : theme.accentPrimary) : accentColor;
  const fg = urgent ? "#FFFFFF" : theme ? (theme.isLight ? "#FFE14D" : theme.onAccentText) : "#050811";
  const dotBg = urgent ? "#FFE14D" : theme ? (theme.isLight ? "#DC2626" : theme.accentHot) : "#050811";
  const radius = theme?.decorStyle === "paper_ruled" || theme?.decorStyle === "pop_blocks" ? 4 : 10;

  return (
    <div
      style={{
        alignSelf: "flex-start",
        display: "inline-flex",
        alignItems: "center",
        gap: 12,
        padding: "10px 22px",
        borderRadius: radius,
        backgroundColor: bg,
        boxShadow:
          theme?.decorStyle === "paper_ruled" || theme?.decorStyle === "pop_blocks"
            ? "5px 5px 0px rgba(220, 38, 38, 0.9)"
            : `0 12px 30px ${bg}44`,
        transform: `rotate(-0.8deg) scale(${interpolate(pop, [0, 1], [0.92, 1])})`,
      }}
    >
      <span
        style={{
          width: 10,
          height: 10,
          borderRadius: "50%",
          backgroundColor: dotBg,
        }}
      />
      <span
        style={{
          fontFamily: CONDENSED_FONT,
          fontSize: 28,
          fontWeight: 800,
          letterSpacing: "0.08em",
          color: fg,
          lineHeight: 1,
        }}
      >
        {text.toUpperCase()}
      </span>
    </div>
  );
};

export const KineticRule: React.FC<{
  readonly accentColor: string;
  readonly theme?: VisualTheme;
  readonly startFrame?: number;
  readonly maxWidth?: number | string;
}> = ({ accentColor, theme, startFrame = 2, maxWidth = "100%" }) => {
  const frame = useCurrentFrame();
  const pct = interpolate(frame, [startFrame, startFrame + 16], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const col1 = theme ? theme.accentPrimary : accentColor;
  const col2 = theme ? theme.accentHot : "#FFE14D";

  return (
    <div
      style={{
        width: maxWidth,
        height: theme?.isLight ? 6 : 4,
        borderRadius: theme?.isLight ? 2 : 99,
        backgroundColor: theme?.isLight ? "rgba(15, 23, 42, 0.14)" : "rgba(148, 163, 184, 0.2)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          width: `${pct}%`,
          height: "100%",
          background: `linear-gradient(90deg, ${col1} 0%, ${col2} 100%)`,
          borderRadius: theme?.isLight ? 2 : 99,
        }}
      />
    </div>
  );
};

export const ObsidianCard: React.FC<{
  readonly accentColor: string;
  readonly theme?: VisualTheme;
  readonly highlight?: boolean;
  readonly style?: React.CSSProperties;
  readonly sheenDelay?: number;
  readonly children: React.ReactNode;
}> = ({ accentColor, theme, highlight = false, style, sheenDelay = 12, children }) => {
  const frame = useCurrentFrame();
  const loopFrame = (frame - sheenDelay) % 85;
  const sheenX =
    frame >= sheenDelay && loopFrame >= 0 && loopFrame <= 26
      ? interpolate(loopFrame, [0, 26], [-35, 135], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.bezier(0.22, 1, 0.36, 1),
        })
      : -100;

  const isPrintLike =
    theme?.decorStyle === "paper_ruled" ||
    theme?.decorStyle === "pop_blocks" ||
    theme?.decorStyle === "noir_pins";
  const bg = theme
    ? highlight
      ? theme.cardHighlightBg
      : theme.cardBg
    : highlight
      ? "linear-gradient(155deg, rgba(14, 21, 40, 0.94) 0%, rgba(5, 8, 18, 0.96) 100%)"
      : "linear-gradient(155deg, rgba(9, 14, 28, 0.90) 0%, rgba(4, 7, 15, 0.94) 100%)";
  const border = theme
    ? highlight
      ? theme.cardHighlightBorder
      : theme.cardBorder
    : highlight
      ? `2.5px solid ${accentColor}`
      : "1.5px solid rgba(255, 255, 255, 0.16)";
  const boxShadow = theme
    ? highlight
      ? theme.cardHighlightShadow
      : theme.cardShadow
    : highlight
      ? `0 22px 54px rgba(0, 0, 0, 0.72), 0 0 32px ${accentColor}30`
      : "0 20px 48px rgba(0, 0, 0, 0.65)";

  const { transform: callerTransform, ...restStyle } = style ?? {};
  const microTiltDeg = interpolate(frame, [0, 6], [2, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const mergedTransform =
    microTiltDeg > 0.01
      ? callerTransform
        ? `perspective(1200px) rotateX(${microTiltDeg.toFixed(3)}deg) ${callerTransform}`
        : `perspective(1200px) rotateX(${microTiltDeg.toFixed(3)}deg)`
      : callerTransform;

  return (
    <div
      style={{
        position: "relative",
        overflow: "hidden",
        borderRadius: isPrintLike ? 14 : 24,
        background: bg,
        border,
        boxShadow,
        backdropFilter: !isPrintLike ? "blur(12px)" : undefined,
        ...restStyle,
        ...(mergedTransform ? { transform: mergedTransform } : {}),
      }}
    >
      {theme?.decorStyle === "noir_pins" && highlight ? (
        <div
          style={{
            position: "absolute",
            top: 10,
            right: 14,
            width: 14,
            height: 14,
            borderRadius: "50%",
            backgroundColor: "#DC2626",
            border: "2px solid #FFF1F2",
            boxShadow: "0 3px 8px rgba(0,0,0,0.45)",
            pointerEvents: "none",
          }}
        />
      ) : null}

      {!isPrintLike ? (
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 16,
            right: 16,
            height: 1.5,
            background:
              "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.34) 50%, transparent 100%)",
            pointerEvents: "none",
          }}
        />
      ) : null}

      {!isPrintLike && sheenX > -50 ? (
        <div
          style={{
            position: "absolute",
            top: "-20%",
            left: `${sheenX}%`,
            width: "24%",
            height: "140%",
            background:
              "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.08) 50%, transparent 100%)",
            transform: "skewX(-20deg)",
            pointerEvents: "none",
          }}
        />
      ) : null}
      {children}
    </div>
  );
};

export const CornerReticles: React.FC<{
  readonly accentColor: string;
  readonly inset?: number;
}> = ({ accentColor, inset = 12 }) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 10], [0, 0.85], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const base: React.CSSProperties = {
    position: "absolute",
    width: 18,
    height: 18,
    pointerEvents: "none",
    opacity,
  };
  const stroke = `2.5px solid ${accentColor}`;
  return (
    <>
      <div style={{ ...base, top: inset, left: inset, borderTop: stroke, borderLeft: stroke }} />
      <div style={{ ...base, top: inset, right: inset, borderTop: stroke, borderRight: stroke }} />
      <div style={{ ...base, bottom: inset, left: inset, borderBottom: stroke, borderLeft: stroke }} />
      <div style={{ ...base, bottom: inset, right: inset, borderBottom: stroke, borderRight: stroke }} />
    </>
  );
};

export const HeadlinePlate: React.FC<{
  readonly theme?: VisualTheme;
  readonly style?: React.CSSProperties;
  readonly children: React.ReactNode;
}> = ({ theme, style, children }) => {
  if (theme?.isLight) {
    return (
      <div
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          gap: 12,
          padding: "20px 26px",
          borderRadius: 14,
          backgroundColor: "rgba(255, 253, 248, 0.94)",
          border: theme.cardBorder,
          boxShadow: `8px 8px 0px ${theme.accentHot}`,
          ...style,
        }}
      >
        {children}
      </div>
    );
  }
  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        gap: 12,
        ...style,
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: "-18px -26px",
          background:
            theme?.name === "cobalt_studio"
              ? "radial-gradient(ellipse at 45% 50%, rgba(7, 14, 42, 0.62) 0%, transparent 74%)"
              : "radial-gradient(ellipse at 45% 50%, rgba(4, 7, 17, 0.56) 0%, transparent 74%)",
          pointerEvents: "none",
        }}
      />
      <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 12 }}>
        {children}
      </div>
    </div>
  );
};

export const SceneTitleHeader: React.FC<{
  readonly title: string;
  readonly accentColor: string;
  readonly theme?: VisualTheme;
  readonly eyebrow?: string;
}> = ({ title, accentColor, theme, eyebrow }) => {
  const frame = useCurrentFrame();
  const enter = interpolate(frame, [0, 10], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const eyeColor = theme ? (theme.isLight ? theme.accentHot : theme.accentPrimary) : accentColor;

  return (
    <HeadlinePlate
      theme={theme}
      style={{
        opacity: interpolate(enter, [0, 1], [0.7, 1]),
        translate: `0px ${(1 - enter) * 14}px`,
      }}
    >
      {eyebrow ? (
        <span
          style={{
            fontFamily: CONDENSED_FONT,
            fontSize: 25,
            fontWeight: 800,
            letterSpacing: "0.14em",
            color: eyeColor,
          }}
        >
          {eyebrow.toUpperCase()}
        </span>
      ) : null}
      <h2
        style={{
          margin: 0,
          fontSize: 52,
          lineHeight: 1.06,
          fontWeight: 800,
          color: theme ? theme.textPrimary : "#FFFFFF",
          textShadow: theme ? theme.textShadow : "0 8px 28px rgba(0, 0, 0, 0.9)",
        }}
      >
        {title}
      </h2>
      <KineticRule accentColor={accentColor} theme={theme} maxWidth={220} />
    </HeadlinePlate>
  );
};

export const TRANSITION_CYCLE = [
  "dolly_push",
  "whip_left",
  "whip_right",
  "crane_lift",
  "whip_left",
  "zoom_match",
] as const;

export type CinemaTransitionKind = (typeof TRANSITION_CYCLE)[number];

export function resolveTransitionKind(sceneIndex: number): CinemaTransitionKind {
  const idx = Math.max(1, sceneIndex);
  return TRANSITION_CYCLE[(idx - 1) % TRANSITION_CYCLE.length];
}

export const CinemaTransitionBridge: React.FC<{
  readonly kind: CinemaTransitionKind;
  readonly accentColor: string;
  readonly isOutgoing?: boolean;
  readonly cutFrame?: number;
}> = ({ kind, accentColor, isOutgoing = false, cutFrame = 5 }) => {
  const frame = useCurrentFrame();
  const totalEnd = cutFrame + 8;

  if (frame < 0 || frame >= totalEnd) {
    return null;
  }

  // Sharp symmetric-ish envelope: fast build to exact cutFrame, clean 7-frame dissolve
  const envelope = interpolate(frame, [0, cutFrame, cutFrame + 7], [0, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });

  if (envelope <= 0.004) {
    return null;
  }

  const intensity = isOutgoing ? 0.85 : 1;

  if (kind === "whip_left" || kind === "whip_right") {
    const isLeft = kind === "whip_left";
    const dir = isOutgoing ? -1 : 1;
    const sweepSign = (isLeft ? -1 : 1) * dir;
    const startPct = sweepSign > 0 ? -36 : 136;
    const endPct = sweepSign > 0 ? 136 : -36;
    // Band center crosses exact screen midline (50%) on cutFrame
    const bandX = interpolate(frame, [0, cutFrame, cutFrame + 7], [startPct, 50, endPct], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    const trailX = bandX - sweepSign * 14;
    const leadX = bandX + sweepSign * 11;
    const skewDeg = sweepSign > 0 ? -14 : 14;
    const shadeOpacity = Math.min(0.26, envelope * 0.24 * intensity);

    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          overflow: "hidden",
          pointerEvents: "none",
        }}
      >
        {/* Directional contrast veil (capped well below 0.32 for zero blackdetect hits) */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              sweepSign > 0
                ? "linear-gradient(90deg, rgba(6,10,22,0.22) 0%, rgba(6,10,22,0.92) 50%, rgba(6,10,22,0.18) 100%)"
                : "linear-gradient(270deg, rgba(6,10,22,0.22) 0%, rgba(6,10,22,0.92) 50%, rgba(6,10,22,0.18) 100%)",
            opacity: shadeOpacity,
          }}
        />

        {/* Wide directional light-sheen sweep */}
        <div
          style={{
            position: "absolute",
            top: "-12%",
            bottom: "-12%",
            left: `${bandX}%`,
            width: "46%",
            transform: `translateX(-50%) skewX(${skewDeg}deg)`,
            background: `linear-gradient(90deg, transparent 0%, ${accentColor}30 28%, rgba(255,255,255,0.24) 50%, ${accentColor}36 72%, transparent 100%)`,
            opacity: envelope * 0.92 * intensity,
          }}
        />

        {/* Primary kinetic speed-streak band */}
        <div
          style={{
            position: "absolute",
            top: "-12%",
            bottom: "-12%",
            left: `${bandX}%`,
            width: "14%",
            transform: `translateX(-50%) skewX(${skewDeg}deg)`,
            background: `linear-gradient(90deg, transparent 0%, ${accentColor}78 30%, rgba(255,225,77,0.82) 52%, rgba(255,255,255,0.72) 66%, transparent 100%)`,
            opacity: envelope * 0.56 * intensity,
          }}
        />

        {/* Crisp trailing & leading motion-smear lines (zero CSS blur filters) */}
        <div
          style={{
            position: "absolute",
            top: "-12%",
            bottom: "-12%",
            left: `${trailX}%`,
            width: 10,
            transform: `translateX(-50%) skewX(${skewDeg}deg)`,
            background: `linear-gradient(180deg, transparent 6%, ${accentColor} 32%, #FFE14D 54%, ${accentColor} 78%, transparent 94%)`,
            opacity: envelope * 0.7 * intensity,
          }}
        />
        <div
          style={{
            position: "absolute",
            top: "-12%",
            bottom: "-12%",
            left: `${leadX}%`,
            width: 5,
            transform: `translateX(-50%) skewX(${skewDeg}deg)`,
            background:
              "linear-gradient(180deg, transparent 10%, rgba(255,255,255,0.85) 50%, transparent 90%)",
            opacity: envelope * 0.58 * intensity,
          }}
        />
      </div>
    );
  }

  if (kind === "crane_lift") {
    const dir = isOutgoing ? -1 : 1;
    const startY = dir > 0 ? 122 : -22;
    const endY = dir > 0 ? -22 : 122;
    const barY = interpolate(frame, [0, cutFrame, cutFrame + 7], [startY, 50, endY], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    const echoY = barY + dir * 8.5;
    const shadeOpacity = Math.min(0.24, envelope * 0.22 * intensity);

    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          overflow: "hidden",
          pointerEvents: "none",
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              "linear-gradient(180deg, rgba(6,10,22,0.55) 0%, rgba(6,10,22,0.12) 50%, rgba(6,10,22,0.60) 100%)",
            opacity: shadeOpacity,
          }}
        />

        {/* Vertical parallax sheen band */}
        <div
          style={{
            position: "absolute",
            left: "-6%",
            right: "-6%",
            top: `${barY}%`,
            height: "28%",
            transform: "translateY(-50%)",
            background: `linear-gradient(180deg, transparent 0%, ${accentColor}34 30%, rgba(255,255,255,0.24) 50%, rgba(255,225,77,0.22) 68%, transparent 100%)`,
            opacity: envelope * 0.9 * intensity,
          }}
        />

        {/* Crisp horizon sweep line */}
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: `${barY}%`,
            height: 8,
            transform: "translateY(-50%)",
            background: `linear-gradient(90deg, transparent 0%, ${accentColor} 22%, #FFE14D 50%, #FFFFFF 64%, ${accentColor} 82%, transparent 100%)`,
            opacity: envelope * 0.66 * intensity,
          }}
        />

        {/* Parallax trailing echo bar */}
        <div
          style={{
            position: "absolute",
            left: "6%",
            right: "6%",
            top: `${echoY}%`,
            height: 3,
            transform: "translateY(-50%)",
            background: `linear-gradient(90deg, transparent 0%, ${accentColor} 50%, transparent 100%)`,
            opacity: envelope * 0.52 * intensity,
          }}
        />
      </div>
    );
  }

  // dolly_push and zoom_match: radial zoom vignette ring + crisp center specular bloom
  const isMatch = kind === "zoom_match";
  const ringScale = isMatch
    ? interpolate(frame, [0, cutFrame, cutFrame + 7], [0.58, 1.0, 1.62], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : interpolate(frame, [0, cutFrame, cutFrame + 7], [0.72, 1.0, 1.44], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
  const outerRingScale = ringScale * 1.18;
  const vignetteOpacity = Math.min(0.28, envelope * (isMatch ? 0.28 : 0.24) * intensity);
  const bloomOpacity = Math.min(0.34, envelope * (isMatch ? 0.34 : 0.30) * intensity);

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {/* Rapid radial zoom vignette (transparent center, strictly <= 0.28 dark) */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(ellipse 68% 58% at 50% 48%, rgba(6,10,22,0) 42%, rgba(6,10,22,0.72) 84%, rgba(4,7,16,0.96) 100%)",
          opacity: vignetteOpacity,
        }}
      />

      {/* Crisp center specular bloom pulse (peaking <= 0.34) */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: `radial-gradient(circle at 50% 48%, rgba(255,255,255,0.95) 0%, rgba(255,225,77,0.48) 18%, ${accentColor}30 38%, transparent 66%)`,
          transform: `scale(${interpolate(frame, [0, cutFrame, cutFrame + 7], [0.78, 1.04, 1.32], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          })})`,
          opacity: bloomOpacity,
        }}
      />

      {/* Primary radial zoom ring */}
      <div
        style={{
          position: "absolute",
          top: "48%",
          left: "50%",
          width: 760,
          height: 760,
          borderRadius: "50%",
          border: `3px solid ${isMatch ? "#FFE14D" : accentColor}`,
          transform: `translate(-50%, -50%) scale(${ringScale})`,
          opacity: envelope * (isMatch ? 0.52 : 0.38) * intensity,
        }}
      />

      {/* Secondary concentric pulse ring */}
      <div
        style={{
          position: "absolute",
          top: "48%",
          left: "50%",
          width: 900,
          height: 900,
          borderRadius: "50%",
          border: `2px solid ${accentColor}`,
          transform: `translate(-50%, -50%) scale(${outerRingScale})`,
          opacity: envelope * (isMatch ? 0.34 : 0.22) * intensity,
        }}
      />
    </div>
  );
};
