import React from "react";
import { loadFont as loadAnton } from "@remotion/google-fonts/Anton";
import { loadFont as loadBarlowCondensed } from "@remotion/google-fonts/BarlowCondensed";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { VisualTheme } from "../themes";
import {
  TRANSITION_CYCLE,
  resolveTransitionKind,
  type TransitionKind,
} from "../zackd/types";

export { TRANSITION_CYCLE, resolveTransitionKind };
export type { TransitionKind };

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

export type CinemaTransitionKind = TransitionKind;

function hexToRgba(hex: string, alpha: number): string {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!match) {
    return `rgba(56, 189, 248, ${alpha})`;
  }
  const r = parseInt(match[1], 16);
  const g = parseInt(match[2], 16);
  const b = parseInt(match[3], 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const CinemaTransitionBridge: React.FC<{
  readonly kind: TransitionKind;
  readonly accentColor: string;
  readonly isOutgoing?: boolean;
  readonly cutFrame?: number;
}> = ({ kind, accentColor, isOutgoing = false, cutFrame = 5 }) => {
  const frame = useCurrentFrame();
  const totalEnd = cutFrame + 7;

  if (frame < 0 || frame >= totalEnd) {
    return null;
  }

  const intensity = isOutgoing ? 0.85 : 1;

  if (kind === "hard_match") {
    // Crisp 6-frame illuminated optical exposure pulse if explicitly chosen (never flat black)
    const breathStart = Math.max(0, cutFrame - 2);
    const breathEnd = cutFrame + 3;
    if (frame < breathStart || frame > breathEnd) {
      return null;
    }
    const breath = interpolate(frame, [breathStart, cutFrame, breathEnd], [0, 1, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    });
    if (breath <= 0.005) {
      return null;
    }
    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          overflow: "hidden",
          pointerEvents: "none",
          background: `radial-gradient(ellipse 92% 84% at 50% 48%, rgba(255,252,238,0.92) 0%, rgba(255,226,148,0.58) 38%, ${hexToRgba(accentColor, 0.28)} 68%, rgba(255,245,220,0.08) 100%)`,
          opacity: Math.min(0.58, breath * 0.58 * intensity),
        }}
      />
    );
  }

  // Smooth optical envelope: strong mid-cut bridge dissolve (alpha 0.56-0.68) with high luma so geometry/set swaps blend cleanly
  const envelope = interpolate(
    frame,
    [Math.max(0, cutFrame - 5), cutFrame, cutFrame + 6],
    [0, 1, 0],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    }
  );

  if (envelope <= 0.004) {
    return null;
  }

  if (kind === "whip_left" || kind === "whip_right") {
    const isLeft = kind === "whip_left";
    const dir = isOutgoing ? -1 : 1;
    const sweepSign = (isLeft ? -1 : 1) * dir;
    const startPct = sweepSign > 0 ? -30 : 130;
    const endPct = sweepSign > 0 ? 130 : -30;
    const bandX = interpolate(frame, [0, cutFrame, cutFrame + 6], [startPct, 50, endPct], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    });
    const skewDeg = sweepSign > 0 ? -12 : 12;
    const washOpacity = Math.min(0.64, envelope * 0.64 * intensity);

    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          overflow: "hidden",
          pointerEvents: "none",
        }}
      >
        {/* Illuminated directional optical wash (never solid black, keeps frame luma high) */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              sweepSign > 0
                ? `linear-gradient(90deg, ${hexToRgba(accentColor, 0.28)} 0%, rgba(255,244,216,0.42) 48%, rgba(22,36,64,0.22) 100%)`
                : `linear-gradient(270deg, ${hexToRgba(accentColor, 0.28)} 0%, rgba(255,244,216,0.42) 48%, rgba(22,36,64,0.22) 100%)`,
            opacity: Math.min(0.56, envelope * 0.56 * intensity),
          }}
        />

        {/* Wide feathered diagonal luminous motion wipe (92% screen width) */}
        <div
          style={{
            position: "absolute",
            top: "-18%",
            bottom: "-18%",
            left: `${bandX}%`,
            width: "92%",
            transform: `translateX(-50%) skewX(${skewDeg}deg)`,
            background: `linear-gradient(90deg, transparent 0%, ${hexToRgba(accentColor, 0.34)} 22%, rgba(255,248,224,0.88) 50%, ${hexToRgba(accentColor, 0.32)} 78%, transparent 100%)`,
            opacity: washOpacity,
          }}
        />

        {/* Signature razor-sharp glowing white-core split-wipe laser seam */}
        <div
          style={{
            position: "absolute",
            top: "-6%",
            bottom: "-6%",
            left: `${bandX}%`,
            width: 4,
            transform: `translateX(-50%) skewX(${(skewDeg * 0.35).toFixed(2)}deg)`,
            background:
              "linear-gradient(180deg, rgba(255,255,255,0.2) 0%, #FFFFFF 22%, #FFFFFF 78%, rgba(255,255,255,0.2) 100%)",
            boxShadow: `0 0 22px 6px rgba(255, 255, 255, 0.85), 0 0 56px 14px ${hexToRgba(accentColor, 0.65)}`,
            opacity: Math.min(0.92, envelope * 0.95 * intensity),
          }}
        />
      </div>
    );
  }

  if (kind === "crane_tilt") {
    const dir = isOutgoing ? -1 : 1;
    const startY = dir > 0 ? 124 : -24;
    const endY = dir > 0 ? -24 : 124;
    const bandY = interpolate(frame, [0, cutFrame, cutFrame + 6], [startY, 50, endY], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    });
    const washOpacity = Math.min(0.62, envelope * 0.62 * intensity);

    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          overflow: "hidden",
          pointerEvents: "none",
        }}
      >
        {/* Warm/accent horizon pan atmospheric veil (zero flat black) */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              dir > 0
                ? `linear-gradient(180deg, rgba(22,36,64,0.22) 0%, rgba(255,244,218,0.36) 50%, ${hexToRgba(accentColor, 0.34)} 100%)`
                : `linear-gradient(0deg, rgba(22,36,64,0.22) 0%, rgba(255,244,218,0.36) 50%, ${hexToRgba(accentColor, 0.34)} 100%)`,
            opacity: Math.min(0.56, envelope * 0.56 * intensity),
          }}
        />

        {/* Wide feathered vertical luminous wash (86% height) */}
        <div
          style={{
            position: "absolute",
            left: "-12%",
            right: "-12%",
            top: `${bandY}%`,
            height: "86%",
            transform: "translateY(-50%)",
            background: `linear-gradient(180deg, transparent 0%, ${hexToRgba(accentColor, 0.32)} 24%, rgba(255,248,224,0.86) 50%, ${hexToRgba(accentColor, 0.30)} 76%, transparent 100%)`,
            opacity: washOpacity,
          }}
        />

        {/* Crisp horizontal luminous split-wipe seam */}
        <div
          style={{
            position: "absolute",
            left: "-4%",
            right: "-4%",
            top: `${bandY}%`,
            height: 4,
            transform: "translateY(-50%)",
            background:
              "linear-gradient(90deg, rgba(255,255,255,0.2) 0%, #FFFFFF 22%, #FFFFFF 78%, rgba(255,255,255,0.2) 100%)",
            boxShadow: `0 0 22px 6px rgba(255, 255, 255, 0.85), 0 0 54px 12px ${hexToRgba(accentColor, 0.62)}`,
            opacity: Math.min(0.9, envelope * 0.92 * intensity),
          }}
        />
      </div>
    );
  }

  if (kind === "iris_reveal") {
    // Illuminated radial optical aperture bloom opening cleanly around hero zone (no solid black ring)
    const openPct = interpolate(frame, [0, cutFrame, cutFrame + 6], [14, 42, 78], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    });
    const ringOuter = Math.min(100, openPct + 34);
    const bloomOpacity = Math.min(0.64, envelope * 0.64 * intensity);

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
            background: `radial-gradient(ellipse 78% 68% at 50% 54%, rgba(255,250,232,0.52) ${Math.max(0, openPct - 18)}%, ${hexToRgba(accentColor, 0.56)} ${openPct}%, rgba(26,42,74,0.34) ${ringOuter}%)`,
            opacity: bloomOpacity,
          }}
        />
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: `radial-gradient(circle at 50% 54%, rgba(255,252,240,0.88) 0%, ${hexToRgba(accentColor, 0.36)} 38%, transparent 74%)`,
            opacity: Math.min(0.58, envelope * 0.58 * intensity),
          }}
        />
      </div>
    );
  }

  if (kind === "light_leak_warm") {
    // Organic warm amber/gold optical corner wash sweeping across the cut boundary (alpha peak 0.68)
    const leakX = interpolate(frame, [0, cutFrame, cutFrame + 6], [96, 62, 26], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    });
    const leakY = interpolate(frame, [0, cutFrame, cutFrame + 6], [10, 28, 48], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    });
    const leakOpacity = Math.min(0.68, envelope * 0.68 * intensity);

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
            background: `radial-gradient(ellipse 92% 84% at ${leakX}% ${leakY}%, rgba(255,232,168,0.96) 0%, rgba(245,158,11,0.72) 32%, rgba(234,88,12,0.38) 58%, transparent 86%)`,
            opacity: leakOpacity,
          }}
        />
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              "radial-gradient(ellipse 76% 68% at 14% 86%, rgba(251,191,36,0.56) 0%, rgba(245,158,11,0.28) 44%, transparent 78%)",
            opacity: leakOpacity * 0.72,
          }}
        />
      </div>
    );
  }

  // dolly_through: luminous warm/accent radial optical push bloom dissolving set/rig swap cleanly
  const dollyStart = Math.max(0, cutFrame - 5);
  const dollyEnd = cutFrame + 5;
  const dollyEnv = interpolate(frame, [dollyStart, cutFrame, dollyEnd], [0, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  if (dollyEnv <= 0.004) {
    return null;
  }
  const bloomScale = interpolate(frame, [dollyStart, cutFrame, dollyEnd], [0.84, 1.06, 1.26], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const bloomOpacity = Math.min(0.64, dollyEnv * 0.64 * intensity);
  const rimOpacity = Math.min(0.56, dollyEnv * 0.56 * intensity);

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none",
      }}
    >
      {/* Mild atmospheric slate depth edge (never solid black) */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            `radial-gradient(ellipse 76% 66% at 50% 48%, rgba(255,246,220,0.28) 28%, ${hexToRgba(accentColor, 0.24)} 68%, rgba(22,36,64,0.34) 100%)`,
          opacity: rimOpacity,
        }}
      />

      {/* Soft warm specular optical push bloom */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: `radial-gradient(ellipse 84% 76% at 50% 48%, rgba(255,252,240,0.94) 0%, rgba(255,228,168,0.62) 28%, ${hexToRgba(accentColor, 0.36)} 56%, transparent 82%)`,
          transform: `scale(${bloomScale})`,
          opacity: bloomOpacity,
        }}
      />
    </div>
  );
};
