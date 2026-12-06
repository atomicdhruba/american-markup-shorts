import React from "react";
import { loadFont as loadAnton } from "@remotion/google-fonts/Anton";
import { loadFont as loadBarlowCondensed } from "@remotion/google-fonts/BarlowCondensed";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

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
export const SCENE_PADDING = "185px 135px 460px 64px";

export const StampBadge: React.FC<{
  readonly text: string;
  readonly accentColor: string;
  readonly urgent?: boolean;
}> = ({ text, accentColor, urgent = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({
    frame,
    fps,
    config: { damping: 14, stiffness: 240 },
  });
  const bg = urgent ? "#FF2A4B" : accentColor;
  const fg = urgent ? "#FFFFFF" : "#050811";
  const dotBg = urgent ? "#FFE14D" : "#050811";

  return (
    <div
      style={{
        alignSelf: "flex-start",
        display: "inline-flex",
        alignItems: "center",
        gap: 12,
        padding: "10px 22px",
        borderRadius: 10,
        backgroundColor: bg,
        boxShadow: urgent
          ? "0 12px 32px rgba(255, 42, 75, 0.48)"
          : `0 12px 32px ${accentColor}44`,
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
  readonly startFrame?: number;
  readonly maxWidth?: number | string;
}> = ({ accentColor, startFrame = 2, maxWidth = "100%" }) => {
  const frame = useCurrentFrame();
  const pct = interpolate(frame, [startFrame, startFrame + 16], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  return (
    <div
      style={{
        width: maxWidth,
        height: 4,
        borderRadius: 99,
        backgroundColor: "rgba(148, 163, 184, 0.2)",
        overflow: "hidden",
        position: "relative",
      }}
    >
      <div
        style={{
          width: `${pct}%`,
          height: "100%",
          background: `linear-gradient(90deg, ${accentColor} 0%, #FFE14D 100%)`,
          boxShadow: `0 0 14px ${accentColor}88`,
          borderRadius: 99,
        }}
      />
    </div>
  );
};

export const ObsidianCard: React.FC<{
  readonly accentColor: string;
  readonly highlight?: boolean;
  readonly style?: React.CSSProperties;
  readonly sheenDelay?: number;
  readonly children: React.ReactNode;
}> = ({ accentColor, highlight = false, style, sheenDelay = 12, children }) => {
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

  return (
    <div
      style={{
        position: "relative",
        overflow: "hidden",
        borderRadius: 24,
        background: highlight
          ? "linear-gradient(155deg, rgba(14, 21, 40, 0.94) 0%, rgba(5, 8, 18, 0.96) 100%)"
          : "linear-gradient(155deg, rgba(9, 14, 28, 0.90) 0%, rgba(4, 7, 15, 0.94) 100%)",
        border: highlight
          ? `2.5px solid ${accentColor}`
          : "1.5px solid rgba(255, 255, 255, 0.16)",
        boxShadow: highlight
          ? `0 22px 54px rgba(0, 0, 0, 0.72), 0 0 32px ${accentColor}30`
          : "0 20px 48px rgba(0, 0, 0, 0.65)",
        ...style,
      }}
    >
      {/* Subtle top specular rim line */}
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
      {sheenX > -50 ? (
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
  const opacity = interpolate(frame, [0, 10], [0, 0.8], {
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

export const SceneTitleHeader: React.FC<{
  readonly title: string;
  readonly accentColor: string;
  readonly eyebrow?: string;
}> = ({ title, accentColor, eyebrow }) => {
  const frame = useCurrentFrame();
  const enter = interpolate(frame, [0, 10], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 10,
        opacity: interpolate(enter, [0, 1], [0.7, 1]),
        translate: `0px ${(1 - enter) * 14}px`,
      }}
    >
      {eyebrow ? (
        <span
          style={{
            fontFamily: CONDENSED_FONT,
            fontSize: 24,
            fontWeight: 800,
            letterSpacing: "0.14em",
            color: accentColor,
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
          color: "#FFFFFF",
          textShadow: "0 8px 28px rgba(0, 0, 0, 0.9)",
        }}
      >
        {title}
      </h2>
      <KineticRule accentColor={accentColor} maxWidth={220} />
    </div>
  );
};
