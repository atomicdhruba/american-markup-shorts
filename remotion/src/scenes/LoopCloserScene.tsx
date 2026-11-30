import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

type Props = {
  readonly data: Record<string, unknown>;
  readonly accentColor: string;
};

export const LoopCloserScene: React.FC<Props> = ({ data, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const label = String(data.takeaway_label ?? "THE TAKEAWAY");
  const headline = String(data.payoff_headline ?? "");
  const loopPrompt = String(data.loop_prompt ?? "And that's why ->");

  const pop = spring({
    frame,
    fps,
    config: { damping: 15, stiffness: 180 },
  });

  const pulseX = interpolate(Math.sin((frame / fps) * Math.PI * 2.5), [-1, 1], [0, 14]);

  return (
    <AbsoluteFill
      style={{
        padding: "240px 140px 580px 72px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 32,
      }}
    >
      <span
        style={{
          fontSize: 30,
          fontWeight: 700,
          letterSpacing: "0.1em",
          color: accentColor,
        }}
      >
        {label.toUpperCase()}
      </span>

      <h2
        style={{
          margin: 0,
          fontSize: 78,
          lineHeight: 1.08,
          fontWeight: 700,
          color: "#FFFFFF",
          scale: String(interpolate(pop, [0, 1], [0.92, 1])),
        }}
      >
        {headline}
      </h2>

      <div
        style={{
          alignSelf: "flex-start",
          padding: "18px 28px",
          borderRadius: 18,
          backgroundColor: accentColor,
          color: "#060913",
          fontSize: 38,
          fontWeight: 700,
          translate: `${pulseX}px 0px`,
        }}
      >
        {loopPrompt}
      </div>
    </AbsoluteFill>
  );
};
