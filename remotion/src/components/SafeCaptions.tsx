import React, { useMemo } from "react";
import { createTikTokStyleCaptions } from "@remotion/captions";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { CaptionWord } from "../schema";

type Props = {
  readonly captions: readonly CaptionWord[];
  readonly accentColor: string;
};

export const SafeCaptions: React.FC<Props> = ({ captions, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const timeMs = (frame / fps) * 1000;

  const pages = useMemo(() => {
    if (!captions.length) {
      return [];
    }
    return createTikTokStyleCaptions({
      captions: captions.map((c) => ({
        text: c.text,
        startMs: c.startMs,
        endMs: c.endMs,
        timestampMs: c.timestampMs,
        confidence: c.confidence,
      })),
      combineTokensWithinMilliseconds: 680,
    }).pages;
  }, [captions]);

  const activePage = pages.find(
    (p) => timeMs >= p.startMs && timeMs <= p.startMs + p.durationMs + 100
  );

  if (!activePage) {
    return null;
  }

  return (
    // Locked inside Shorts UI Safe Zone (above bottom 25% overlay & left of right-side icons)
    <div
      style={{
        position: "absolute",
        bottom: 350,
        left: 64,
        right: 155,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "center",
          gap: "8px 18px",
          padding: "8px 12px",
        }}
      >
        {activePage.tokens.map((token, idx) => {
          const wordText = token.text.trim();
          const isSpoken = timeMs >= token.fromMs && timeMs <= token.toMs + 60;
          const isMetric = /[$%\d]/.test(wordText);
          const popFrame = Math.max(0, frame - Math.floor((token.fromMs / 1000) * fps));
          const wordScale = isSpoken
            ? 1 +
              0.08 *
                spring({
                  frame: popFrame,
                  fps,
                  config: { damping: 14, stiffness: 300 },
                })
            : 1;

          const wordColor = isSpoken
            ? accentColor
            : isMetric
              ? "#FDE047"
              : "#FFFFFF";

          return (
            <span
              key={`${token.fromMs}-${idx}`}
              style={{
                fontSize: 58,
                fontWeight: 800,
                lineHeight: 1.12,
                color: wordColor,
                WebkitTextStroke: "3px #020617",
                paintOrder: "stroke fill",
                textShadow: "0 6px 20px rgba(0, 0, 0, 0.95)",
                scale: String(wordScale),
                display: "inline-block",
              }}
            >
              {wordText}
            </span>
          );
        })}
      </div>
    </div>
  );
};
