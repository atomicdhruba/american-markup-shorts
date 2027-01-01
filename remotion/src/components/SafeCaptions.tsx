import React, { useMemo } from "react";
import { createTikTokStyleCaptions, type TikTokToken } from "@remotion/captions";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { CaptionWord } from "../schema";
import type { VisualTheme } from "../themes";

type Props = {
  readonly captions: readonly CaptionWord[];
  readonly accentColor: string;
  readonly widescreen?: boolean;
  readonly floating?: boolean;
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

function stripEditorialDashes(text: string): string {
  const hadLeadingSpace = /^\s/.test(text);
  const cleaned = text.replace(/[\u2013\u2014]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return "";
  }
  return hadLeadingSpace ? ` ${cleaned}` : cleaned;
}

function splitTokensBalanced(tokens: readonly TikTokToken[]): TikTokToken[][] {
  const out: TikTokToken[][] = [];
  let i = 0;
  while (i < tokens.length) {
    const t0 = tokens[i]?.text.trim() ?? "";
    const t1 = tokens[i + 1]?.text.trim() ?? "";
    const t2 = tokens[i + 2]?.text.trim() ?? "";
    const t3 = tokens[i + 3]?.text.trim() ?? "";
    if (i + 3 < tokens.length && t0.length + t1.length + t2.length + t3.length <= 22) {
      out.push(tokens.slice(i, i + 4));
      i += 4;
    } else if (i + 2 < tokens.length && t0.length + t1.length + t2.length <= 22) {
      out.push(tokens.slice(i, i + 3));
      i += 3;
    } else if (i + 1 < tokens.length && t0.length + t1.length <= 24) {
      out.push(tokens.slice(i, i + 2));
      i += 2;
    } else if (out.length > 0 && out[out.length - 1].length <= 2) {
      const prevLen = out[out.length - 1].reduce((acc, tk) => acc + tk.text.trim().length, 0);
      if (prevLen + t0.length <= 24) {
        out[out.length - 1].push(tokens[i]);
      } else {
        out.push(tokens.slice(i, i + 1));
      }
      i += 1;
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

export const SafeCaptions: React.FC<Props> = ({
  captions,
  widescreen = false,
  floating = false,
  theme,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const timeMs = (frame / fps) * 1000;

  const chunks = useMemo<CaptionChunk[]>(() => {
    const sanitized = captions
      .map((c) => ({
        text: stripEditorialDashes(c.text),
        startMs: c.startMs,
        endMs: c.endMs,
        timestampMs: c.timestampMs,
        confidence: c.confidence,
      }))
      .filter((c) => c.text.length > 0);

    if (!sanitized.length) {
      return [];
    }
    const rawPages = createTikTokStyleCaptions({
      captions: sanitized,
      combineTokensWithinMilliseconds: 650,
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
  const totalChars = activeChunk.tokens.reduce((acc, t) => acc + t.text.trim().length, 0);
  const baseFontSize = widescreen
    ? totalChars > 24
      ? 42
      : 48
    : totalChars > 24
      ? 50
      : totalChars > 19
        ? 56
        : totalChars > 14
          ? 64
          : 72;

  const useLightLegacyBox = !widescreen && !floating && Boolean(theme?.isLight);
  const chunkScale = interpolate(
    chunkPop,
    [0, 1],
    [floating ? 0.91 : 0.84, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.16, 1, 0.3, 1),
    }
  );

  return (
    // Portrait Zack D captions sit at bottom: 365 (left: 72, right: 160) clear of Shorts UI while opening lower 3D desk/hand framing
    <div
      style={{
        position: "absolute",
        bottom: widescreen ? 38 : useLightLegacyBox ? 435 : 365,
        left: widescreen ? 140 : useLightLegacyBox ? 64 : 72,
        right: widescreen ? 140 : useLightLegacyBox ? 168 : 160,
        maxHeight: widescreen ? undefined : 132,
        display: "flex",
        justifyContent: "center",
        alignItems: "flex-end",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "center",
          gap: widescreen ? "6px 18px" : floating ? "6px 20px" : "4px 18px",
          padding: widescreen ? "10px 26px" : useLightLegacyBox ? "6px 20px" : "4px 8px",
          borderRadius: widescreen ? 16 : useLightLegacyBox ? 14 : 0,
          backgroundColor: widescreen
            ? "rgba(6, 9, 19, 0.84)"
            : useLightLegacyBox
              ? "rgba(11, 18, 32, 0.92)"
              : "transparent",
          border: widescreen
            ? "1px solid rgba(148, 163, 184, 0.28)"
            : useLightLegacyBox
              ? "2px solid #0B1220"
              : "none",
          boxShadow: useLightLegacyBox ? "6px 6px 0px #DC2626" : "none",
          transformOrigin: "center bottom",
          scale: String(chunkScale),
        }}
      >
        {activeChunk.tokens.map((token, idx) => {
          const wordText = token.text.replace(/[\u2013\u2014]+/g, "").trim();
          const isNumeric = /[$%\d]/.test(wordText);
          const isKeyword = idx === activeChunk.highlightIdx;
          const isSpoken = timeMs >= token.fromMs && timeMs <= token.toMs + 60;
          const isUpcoming = timeMs < token.fromMs;
          const popFrame = Math.max(0, frame - Math.floor((token.fromMs / 1000) * fps));
          const wordScale = isSpoken
            ? 1 +
              0.08 *
                spring({
                  frame: popFrame,
                  fps,
                  config: { damping: 13, stiffness: 340 },
                })
            : floating && isUpcoming
              ? 0.96
              : 1;

          // Pure color + scale pop in floating/Zack D mode (no opaque yellow rectangle box shifting word widths)
          const usePill = !floating && isSpoken;
          const isHighlighted = isSpoken || isNumeric || isKeyword;
          const wordOpacity = floating && isUpcoming ? 0.78 : 1;

          return (
            <span
              key={`${token.fromMs}-${idx}`}
              style={{
                fontFamily: '"Space Grotesk", sans-serif',
                fontSize: baseFontSize,
                fontWeight: 900,
                letterSpacing: floating ? "-0.015em" : "-0.02em",
                lineHeight: floating ? 1.08 : 1.04,
                color: usePill ? "#0B1220" : isHighlighted ? "#FFE14D" : "#FFFFFF",
                backgroundColor: usePill ? "#FFE14D" : "transparent",
                padding: usePill ? "2px 12px" : floating ? "0px 3px" : "0px 2px",
                borderRadius: usePill ? 10 : 0,
                WebkitTextStroke: usePill
                  ? "0px transparent"
                  : floating
                    ? "6px #02060E"
                    : "5px #02060E",
                paintOrder: "stroke fill",
                textShadow: usePill
                  ? "0 6px 18px rgba(0, 0, 0, 0.48)"
                  : floating
                    ? isHighlighted
                      ? "0 6px 20px rgba(0, 0, 0, 0.92), 0 0 18px rgba(255, 225, 77, 0.36)"
                      : "0 6px 20px rgba(0, 0, 0, 0.92)"
                    : isNumeric || isKeyword
                      ? "0 8px 26px rgba(0, 0, 0, 0.98), 0 0 22px rgba(255, 225, 77, 0.45)"
                      : "0 8px 24px rgba(0, 0, 0, 0.98)",
                scale: String(wordScale),
                opacity: wordOpacity,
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
