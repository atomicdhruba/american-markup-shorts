import React from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  CONDENSED_FONT,
  KineticRule,
  SCENE_PADDING,
} from "../components/MotionPrimitives";
import type { VisualTheme } from "../themes";

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
  readonly theme?: VisualTheme;
};

export const LoopCloserScene: React.FC<Props> = ({ data, accentColor, theme }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  const headline = String(data.payoff_headline ?? "");
  const loopPrompt = String(data.loop_prompt ?? "FOLLOW THE MONEY ->");

  const pop = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 240 },
  });
  // Final 6-frame zoom match-cut pulling directly into Scene 0 Frame 0
  const matchCutZoom = interpolate(
    frame,
    [Math.max(0, durationInFrames - 6), Math.max(1, durationInFrames)],
    [1.0, 1.12],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.32, 0, 0.67, 0),
    }
  );
  const cleanPrompt = loopPrompt.replace(/\s*->\s*$/, "").toUpperCase();
  const activeAccent = theme?.accentPrimary ?? accentColor;
  const hotAccent = theme?.accentHot ?? "#FFE14D";

  return (
    <AbsoluteFill
      style={{
        padding: SCENE_PADDING,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 22,
        transform: `scale(${matchCutZoom})`,
      }}
    >
      <span
        style={{
          fontFamily: CONDENSED_FONT,
          fontSize: 22,
          fontWeight: 800,
          letterSpacing: "0.18em",
          color: theme?.name === "investigative_noir" ? "#DC2626" : hotAccent,
          textShadow: "0 4px 16px rgba(0, 0, 0, 0.92)",
        }}
      >
        {cleanPrompt}
      </span>

      <div
        style={{
          padding: "26px 28px",
          borderRadius: 20,
          background: "rgba(6, 10, 22, 0.78)",
          border: `1.5px solid ${activeAccent}44`,
          backdropFilter: "blur(8px)",
          boxShadow: "0 20px 52px rgba(0, 0, 0, 0.72)",
          display: "flex",
          flexDirection: "column",
          gap: 18,
          transform: `scale(${interpolate(pop, [0, 1], [0.96, 1])})`,
        }}
      >
        <h2
          style={{
            margin: 0,
            fontSize: 68,
            lineHeight: 1.04,
            fontWeight: 800,
            color: "#FFFFFF",
            textShadow: "0 8px 26px rgba(0, 0, 0, 0.96)",
          }}
        >
          {headline}
        </h2>

        <KineticRule accentColor={activeAccent} theme={theme} startFrame={0} maxWidth={320} />
      </div>
    </AbsoluteFill>
  );
};
