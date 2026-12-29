import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import { CONDENSED_FONT } from "./MotionPrimitives";
import type { VisualTheme } from "../themes";

type Props = {
  readonly cameraBeat?: string | null;
  readonly sfx?: string;
  readonly sceneType?: string;
  readonly durationInFrames?: number;
  readonly accentColor?: string;
  readonly hotColor?: string;
  readonly xrayFocus?: string;
  readonly theme?: VisualTheme;
  readonly compact?: boolean;
};

function cleanFocusText(raw: string | undefined): string {
  return (raw ?? "")
    .replace(/[\u2013\u2014]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export const XrayRevealFX: React.FC<Props> = ({
  cameraBeat,
  sfx,
  xrayFocus,
  compact = false,
}) => {
  const frame = useCurrentFrame();
  const isXray = cameraBeat === "xray" || sfx === "xray_scan";

  if (!isXray) {
    return null;
  }

  const cyanCore = "#38BDF8";

  // Ultra-subtle crisp cutaway scan hairline (opacity <= 0.18 so 3D cross-sections stay razor clear)
  const scanProgress = interpolate(frame, [0, 20], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const scanTopPct = interpolate(scanProgress, [0, 1], [-4, 104]);
  const scanOpacity =
    frame <= 22
      ? interpolate(frame, [0, 2, 16, 22], [0, 0.18, 0.14, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 0;

  const tagEnter = interpolate(frame, [1, 9], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  const cleanFocus = cleanFocusText(xrayFocus);
  const tagText = cleanFocus ? `X-RAY · ${cleanFocus.toUpperCase()}` : "X-RAY SCAN";

  return (
    <AbsoluteFill style={{ pointerEvents: "none", overflow: "hidden" }}>
      {/* Razor-subtle cyan scanline beam sweeping top-to-bottom over frames 0..22 */}
      {scanOpacity > 0.01 ? (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: `${scanTopPct}%`,
            transform: "translateY(-50%)",
            opacity: scanOpacity,
          }}
        >
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: compact ? -14 : -22,
              height: compact ? 28 : 44,
              background:
                "linear-gradient(180deg, rgba(56,189,248,0) 0%, rgba(56,189,248,0.18) 46%, rgba(56,189,248,0.28) 50%, rgba(56,189,248,0.10) 56%, rgba(56,189,248,0) 100%)",
            }}
          />
          <div
            style={{
              height: compact ? 1.5 : 2,
              width: "100%",
              background: `linear-gradient(90deg, rgba(56,189,248,0.18) 0%, ${cyanCore} 18%, #E0F2FE 50%, ${cyanCore} 82%, rgba(56,189,248,0.18) 100%)`,
              boxShadow: "0 0 12px 1px rgba(56, 189, 248, 0.55)",
            }}
          />
        </div>
      ) : null}

      {/* Compact telemetry tag pinned cleanly beside the series badge / above the upper HUD card */}
      <div
        style={{
          position: "absolute",
          top: compact ? 16 : 148,
          right: compact ? 16 : 168,
          maxWidth: compact ? 290 : 420,
          display: "inline-flex",
          alignItems: "center",
          gap: compact ? 6 : 8,
          padding: compact ? "5px 11px" : "8px 14px",
          borderRadius: 999,
          backgroundColor: "rgba(4, 18, 34, 0.88)",
          border: "1.5px solid rgba(56, 189, 248, 0.65)",
          boxShadow: "0 8px 20px rgba(0, 0, 0, 0.45)",
          opacity: tagEnter,
          transform: `translateY(${(1 - tagEnter) * -6}px)`,
        }}
      >
        <span
          style={{
            width: compact ? 6 : 8,
            height: compact ? 6 : 8,
            borderRadius: "50%",
            backgroundColor: cyanCore,
            opacity: 0.72 + 0.28 * Math.sin(frame * 0.35),
            flexShrink: 0,
          }}
        />
        <span
          style={{
            fontFamily: CONDENSED_FONT,
            fontSize: compact ? 13 : 18,
            fontWeight: 800,
            letterSpacing: "0.09em",
            color: "#E0F2FE",
            lineHeight: 1,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {tagText}
        </span>
      </div>
    </AbsoluteFill>
  );
};
