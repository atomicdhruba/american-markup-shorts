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
      combineTokensWithinMilliseconds: 950,
    }).pages;
  }, [captions]);

  const activePage = pages.find(
    (p) => timeMs >= p.startMs && timeMs <= p.startMs + p.durationMs + 120
  );

  if (!activePage) {
    return null;
  }

  return (
    // Locked inside Shorts UI Safe Zone (above bottom 25% overlay & left of right-side icons)
    <div
      style={{
        position: "absolute",
        bottom: 430,
        left: 72,
        right: 170,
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
          gap: "12px 22px",
          padding: "16px 24px",
          borderRadius: 20,
          backgroundColor: "rgba(6, 9, 19, 0.72)",
          border: "1px solid rgba(255, 255, 255, 0.12)",
        }}
      >
        {activePage.tokens.map((token, idx) => {
          const isSpoken = timeMs >= token.fromMs && timeMs <= token.toMs + 60;
          const popFrame = Math.max(0, frame - Math.floor((token.fromMs / 1000) * fps));
          const wordScale = isSpoken
            ? 1 +
              0.1 *
                spring({
                  frame: popFrame,
                  fps,
                  config: { damping: 14, stiffness: 280 },
                })
            : 1;

          return (
            <span
              key={`${token.fromMs}-${idx}`}
              style={{
                fontSize: 50,
                fontWeight: 700,
                lineHeight: 1.15,
                color: isSpoken ? accentColor : "#F8FAFC",
                textShadow: "0 4px 18px rgba(0, 0, 0, 0.9)",
                scale: String(wordScale),
                display: "inline-block",
              }}
            >
              {token.text.trim()}
            </span>
          );
        })}
      </div>
    </div>
  );
};
