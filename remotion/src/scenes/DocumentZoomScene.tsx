import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CONDENSED_FONT, DISPLAY_FONT, SCENE_PADDING } from "../components/MotionPrimitives";
import type { VisualTheme } from "../themes";

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
  readonly theme?: VisualTheme;
};

export const DocumentZoomScene: React.FC<Props> = ({ data, accentColor, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const sourceHeader = String(data.source_header ?? "OFFICIAL FILING").toUpperCase();
  const docDate = String(data.doc_date ?? "").trim();
  const excerptBefore = String(data.excerpt_before ?? "").trim();
  const highlightText = String(data.highlight_text ?? "").trim();
  const excerptAfter = String(data.excerpt_after ?? "").trim();
  const stampText = String(data.stamp_text ?? "").trim().toUpperCase();
  const footnote = String(data.footnote ?? "").trim();

  const paperBg = theme?.paperBg ?? "#FAF8F2";
  const paperInk = theme?.paperText ?? "#0F172A";
  const paperBorder = theme?.paperBorder ?? accentColor;
  const mutedInk = "rgba(15, 23, 42, 0.56)";

  const cardSpring = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 175 },
  });
  const docZoom = interpolate(frame, [0, 38], [0.97, 1.03], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const sweepPct = interpolate(frame, [8, 26], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const stampSpring = spring({
    frame: Math.max(0, frame - 20),
    fps,
    config: { damping: 11, stiffness: 290 },
  });

  return (
    <AbsoluteFill
      style={{
        padding: SCENE_PADDING,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 20,
      }}
    >
      <div
        style={{
          position: "relative",
          padding: "36px 34px 38px 34px",
          borderRadius: theme?.isLight ? 12 : 18,
          backgroundColor: paperBg,
          border: `3px solid ${paperBorder}`,
          boxShadow: theme?.isLight
            ? "10px 10px 0px #0B1220"
            : `0 28px 72px rgba(0,0,0,0.8), 0 0 30px ${accentColor}28`,
          display: "flex",
          flexDirection: "column",
          gap: 20,
          overflow: "hidden",
          transform: `rotate(-0.7deg) scale(${interpolate(cardSpring, [0, 1], [0.92, 1]) * docZoom})`,
        }}
      >
        {/* Top filing rule & metadata */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "2px solid rgba(15,23,42,0.18)",
            paddingBottom: 14,
            gap: 12,
          }}
        >
          <span
            style={{
              fontFamily: CONDENSED_FONT,
              fontSize: 25,
              fontWeight: 800,
              letterSpacing: "0.14em",
              color: "#DC2626",
            }}
          >
            {sourceHeader}
          </span>
          {docDate ? (
            <span
              style={{
                fontFamily: CONDENSED_FONT,
                fontSize: 22,
                fontWeight: 700,
                letterSpacing: "0.08em",
                color: mutedInk,
              }}
            >
              {docDate}
            </span>
          ) : null}
        </div>

        {/* Redacted decorative text line above excerpt */}
        <div style={{ display: "flex", gap: 12, opacity: 0.2 }}>
          <div style={{ height: 10, width: "52%", borderRadius: 4, backgroundColor: paperInk }} />
          <div style={{ height: 10, width: "26%", borderRadius: 4, backgroundColor: paperInk }} />
        </div>

        {/* Main clause with animated highlighter sweep */}
        <div
          style={{
            fontSize: 38,
            lineHeight: 1.38,
            fontWeight: 700,
            color: paperInk,
          }}
        >
          {excerptBefore ? (
            <span style={{ opacity: 0.62 }}>{excerptBefore} </span>
          ) : null}
          <span
            style={{
              position: "relative",
              display: "inline",
              padding: "2px 8px",
              borderRadius: 6,
              fontWeight: 900,
              color: "#0B1220",
              backgroundImage: "linear-gradient(90deg, #FFE14D 0%, #FFE14D 100%)",
              backgroundRepeat: "no-repeat",
              backgroundSize: `${sweepPct}% 100%`,
              boxDecorationBreak: "clone",
              WebkitBoxDecorationBreak: "clone",
            }}
          >
            {highlightText}
          </span>
          {excerptAfter ? (
            <span style={{ opacity: 0.62 }}> {excerptAfter}</span>
          ) : null}
        </div>

        {/* Redacted decorative line below excerpt */}
        <div style={{ display: "flex", gap: 10, opacity: 0.16 }}>
          <div style={{ height: 10, width: "38%", borderRadius: 4, backgroundColor: paperInk }} />
          <div style={{ height: 10, width: "44%", borderRadius: 4, backgroundColor: paperInk }} />
        </div>

        {footnote ? (
          <div
            style={{
              fontFamily: CONDENSED_FONT,
              fontSize: 22,
              fontWeight: 700,
              color: mutedInk,
              borderTop: "1px solid rgba(15,23,42,0.14)",
              paddingTop: 12,
            }}
          >
            {footnote}
          </div>
        ) : null}

        {stampText && frame >= 20 ? (
          <div
            style={{
              position: "absolute",
              right: 22,
              bottom: footnote ? 48 : 22,
              padding: "8px 18px",
              border: "4px solid #DC2626",
              borderRadius: 8,
              color: "#DC2626",
              fontFamily: DISPLAY_FONT,
              fontSize: 32,
              letterSpacing: "0.08em",
              opacity: interpolate(stampSpring, [0, 1], [0, 0.92]),
              transform: `rotate(-9deg) scale(${interpolate(stampSpring, [0, 1], [1.7, 1])})`,
              backgroundColor: "rgba(250,248,242,0.88)",
              pointerEvents: "none",
            }}
          >
            {stampText}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
