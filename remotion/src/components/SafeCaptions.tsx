import React, { useMemo } from "react";
import { createTikTokStyleCaptions, type TikTokToken } from "@remotion/captions";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { CaptionWord } from "../schema";
import type { VisualTheme } from "../themes";

type Props = {
  readonly captions: readonly CaptionWord[];
  readonly accentColor: string;
  readonly widescreen?: boolean;
  readonly theme?: VisualTheme;
};

type CaptionChunk = {
  readonly startMs: number;
  readonly endMs: number;
  readonly tokens: readonly TikTokToken[];
  readonly highlightIdx: number;
};

const STOPWORDS = new Set([
  "a", "an", "the", "to", "of", "in", "on", "at", "by", "for", "and", "or",
  "but", "is", "are", "was", "were", "be", "it", "its", "this", "that", "as",
  "with", "from", "into", "up", "out", "so", "than", "you", "your",
]);

function splitTokensBalanced(tokens: readonly TikTokToken[]): TikTokToken[][] {
  const out: TikTokToken[][] = [];
  let i = 0;
  while (i < tokens.length) {
    const first = tokens[i]?.text.trim() ?? "";
    const second = tokens[i + 1]?.text.trim() ?? "";
    const third = tokens[i + 2]?.text.trim() ?? "";
    if (
      i + 2 < tokens.length &&
      first.length + second.length + third.length <= 14
    ) {
      out.push(tokens.slice(i, i + 3));
      i += 3;
    } else if (i + 1 < tokens.length && first.length + second.length <= 16) {
      out.push(tokens.slice(i, i + 2));
      i += 2;
    } else {
      out.push(tokens.slice(i, i + 1));
      i += 1;
    }
  }
  return out;
}

function pickHighlightIndex(tokens: readonly TikTokToken[]): number {
  const metricIdx = tokens.findIndex((t) => /[$%\d]/.test(t.text));
  if (metricIdx >= 0) {
    return metricIdx;
  }
  let bestIdx = 0;
  let bestScore = -1;
  tokens.forEach((t, idx) => {
    const clean = t.text.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
    const score = clean.length + (STOPWORDS.has(clean) ? 0 : 12);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

export const SafeCaptions: React.FC<Props> = ({ captions, widescreen = false, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const timeMs = (frame / fps) * 1000;

  const chunks = useMemo<CaptionChunk[]>(() => {
    if (!captions.length) {
      return [];
    }
    const rawPages = createTikTokStyleCaptions({
      captions: captions.map((c) => ({
        text: c.text,
        startMs: c.startMs,
        endMs: c.endMs,
        timestampMs: c.timestampMs,
        confidence: c.confidence,
      })),
      combineTokensWithinMilliseconds: 420,
    }).pages;

    const grouped = rawPages.flatMap((page) => splitTokensBalanced(page.tokens));
    return grouped
      .filter((toks) => toks.length > 0)
      .map((toks, idx) => {
        const rawStart = Math.max(0, toks[0].fromMs - 40);
        const nextTok = grouped[idx + 1]?.[0];
        const rawEnd = nextTok
          ? Math.max(rawStart + 120, nextTok.fromMs - 40)
          : toks[toks.length - 1].toMs + 160;
        return {
          startMs: rawStart,
          endMs: rawEnd,
          tokens: toks,
          highlightIdx: pickHighlightIndex(toks),
        };
      });
  }, [captions]);

  const activeChunk = chunks.find((c) => timeMs >= c.startMs && timeMs < c.endMs);

  if (!activeChunk) {
    return null;
  }

  const chunkEnterFrame = Math.max(0, frame - Math.floor((activeChunk.startMs / 1000) * fps));
  const chunkPop = spring({
    frame: chunkEnterFrame,
    fps,
    config: { damping: 13, stiffness: 280 },
  });
  const chunkScale = interpolate(chunkPop, [0, 1], [0.8, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  const totalChars = activeChunk.tokens.reduce((acc, t) => acc + t.text.trim().length, 0);
  const baseFontSize = widescreen
    ? totalChars > 24
      ? 42
      : 48
    : totalChars > 22
      ? 62
      : totalChars > 16
        ? 70
        : 76;

  return (
    // Locked inside unified YT Shorts + IG/FB Reels safe zone (or widescreen lower-third)
    <div
      style={{
        position: "absolute",
        bottom: widescreen ? 38 : 445,
        left: widescreen ? 140 : 60,
        right: widescreen ? 140 : 168,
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
          gap: widescreen ? "6px 18px" : "8px 26px",
          padding: widescreen ? "10px 26px" : theme?.isLight ? "10px 26px" : "8px 12px",
          borderRadius: widescreen ? 16 : theme?.isLight ? 14 : 0,
          backgroundColor: widescreen
            ? "rgba(6, 9, 19, 0.84)"
            : theme?.isLight
              ? "rgba(11, 18, 32, 0.92)"
              : "transparent",
          border: widescreen
            ? "1px solid rgba(148, 163, 184, 0.28)"
            : theme?.isLight
              ? "2px solid #0B1220"
              : "none",
          boxShadow: theme?.isLight && !widescreen ? "6px 6px 0px #DC2626" : "none",
          scale: String(chunkScale),
        }}
      >
        {activeChunk.tokens.map((token, idx) => {
          const wordText = token.text.trim();
          const isNumeric = /[$%\d]/.test(wordText);
          const isKeyword = idx === activeChunk.highlightIdx;
          const isSpoken = timeMs >= token.fromMs && timeMs <= token.toMs + 60;
          const popFrame = Math.max(0, frame - Math.floor((token.fromMs / 1000) * fps));
          const wordScale = isSpoken
            ? 1 +
              0.10 *
                spring({
                  frame: popFrame,
                  fps,
                  config: { damping: 13, stiffness: 340 },
                })
            : 1;

          const activePillBg =
            theme?.accentHot && /FACC15|FFE14D|FDE047/i.test(theme.accentHot)
              ? theme.accentHot
              : "#FFE14D";
          const usePill = isSpoken;

          return (
            <span
              key={`${token.fromMs}-${idx}`}
              style={{
                fontSize: baseFontSize,
                fontWeight: 900,
                letterSpacing: "-0.02em",
                lineHeight: 1.08,
                color: usePill ? "#0B1220" : isNumeric || isKeyword ? "#FFE14D" : "#FFFFFF",
                backgroundColor: usePill ? activePillBg : "transparent",
                padding: usePill ? "2px 12px" : "0px 2px",
                borderRadius: usePill ? 10 : 0,
                WebkitTextStroke: usePill ? "0px transparent" : "5px #02060E",
                paintOrder: "stroke fill",
                textShadow: usePill
                  ? "0 6px 18px rgba(0, 0, 0, 0.45)"
                  : isNumeric || isKeyword
                    ? "0 8px 26px rgba(0, 0, 0, 0.98), 0 0 22px rgba(255, 225, 77, 0.45)"
                    : "0 8px 24px rgba(0, 0, 0, 0.98)",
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
