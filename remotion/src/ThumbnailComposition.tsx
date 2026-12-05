import React from "react";
import { loadFont as loadAnton } from "@remotion/google-fonts/Anton";
import { loadFont as loadSpaceGrotesk } from "@remotion/google-fonts/SpaceGrotesk";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { z } from "zod";

const { fontFamily: antonFamily } = loadAnton("normal", {
  weights: ["400"],
  subsets: ["latin"],
});

const { fontFamily: sansFamily } = loadSpaceGrotesk("normal", {
  weights: ["500", "700"],
  subsets: ["latin"],
});

export const ThumbnailPropsSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  accentColor: z.string(),
  badge: z.string(),
  heroStat: z.string(),
  hookLine1: z.string(),
  hookLine2: z.string(),
  leftLabel: z.string(),
  leftValue: z.string(),
  rightLabel: z.string(),
  rightValue: z.string(),
  bgImageFile: z.string().optional(),
  seriesTag: z.string(),
  hookStyle: z.string().optional(),
});

export type ThumbnailProps = z.infer<typeof ThumbnailPropsSchema>;

export const DEFAULT_THUMBNAIL_PROPS: ThumbnailProps = {
  width: 1280,
  height: 720,
  accentColor: "#38BDF8",
  badge: "THE MONEY TOLLBOOTH",
  heroStat: "$14T",
  hookLine1: "NEVER LENDS",
  hookLine2: "A SINGLE $1",
  leftLabel: "VOLUME PROCESSED",
  leftValue: "$14 Trillion",
  rightLabel: "CREDIT RISK TAKEN",
  rightValue: "$0.00",
  bgImageFile: "",
  seriesTag: "AMERICAN MARKUP",
  hookStyle: "shock_metric",
};

const getHeroStatSize = (text: string, isLandscape: boolean): number => {
  const len = text.trim().length;
  if (isLandscape) {
    if (len <= 4) return 188;
    if (len <= 6) return 154;
    if (len <= 9) return 124;
    return 96;
  }
  if (len <= 4) return 210;
  if (len <= 6) return 174;
  if (len <= 9) return 138;
  return 108;
};

const getHookLineSize = (line1: string, line2: string, isLandscape: boolean): number => {
  const longest = Math.max(line1.trim().length, line2.trim().length);
  if (isLandscape) {
    if (longest <= 11) return 86;
    if (longest <= 15) return 72;
    return 58;
  }
  if (longest <= 11) return 96;
  if (longest <= 15) return 80;
  return 66;
};

export const ThumbnailComposition: React.FC<ThumbnailProps> = (props) => {
  const isLandscape = props.width > props.height;
  const displayFont = `${antonFamily}, Impact, "Arial Black", sans-serif`;
  const uiFont = `${sansFamily}, system-ui, sans-serif`;
  const heroText = props.heroStat.trim();
  const hasComparison = Boolean(props.leftValue.trim() && props.rightValue.trim());
  const heroSize = getHeroStatSize(heroText, isLandscape);
  const hookSize = getHookLineSize(props.hookLine1, props.hookLine2, isLandscape);
  const bgSrc = props.bgImageFile ? staticFile(props.bgImageFile) : "";

  if (!isLandscape) {
    return (
      <AbsoluteFill
        style={{
          backgroundColor: "#040711",
          fontFamily: uiFont,
          overflow: "hidden",
        }}
      >
        {bgSrc ? (
          <Img
            src={bgSrc}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              filter: "contrast(1.22) saturate(1.15) brightness(0.74)",
            }}
          />
        ) : null}

        {/* Vertical dramatic vignette & glow */}
        <AbsoluteFill
          style={{
            background: `linear-gradient(180deg, rgba(4,7,17,0.92) 0%, rgba(4,7,17,0.68) 38%, rgba(4,7,17,0.74) 68%, rgba(4,7,17,0.96) 100%)`,
          }}
        />
        <AbsoluteFill
          style={{
            background: `radial-gradient(circle at 50% 34%, ${props.accentColor}40 0%, transparent 56%)`,
          }}
        />
        <AbsoluteFill
          style={{
            backgroundImage: "radial-gradient(rgba(255,255,255,0.08) 1.5px, transparent 1.5px)",
            backgroundSize: "28px 28px",
            opacity: 0.4,
          }}
        />

        {/* Rising profit chart motif behind center */}
        <svg
          width="1080"
          height="900"
          viewBox="0 0 1080 900"
          style={{ position: "absolute", top: 380, left: 0, opacity: 0.45 }}
        >
          <defs>
            <linearGradient id="shortCurveFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={props.accentColor} stopOpacity="0.45" />
              <stop offset="100%" stopColor={props.accentColor} stopOpacity="0.0" />
            </linearGradient>
          </defs>
          <path
            d="M 40 760 C 240 740, 380 640, 520 560 C 660 480, 790 360, 960 155 L 1040 820 L 40 820 Z"
            fill="url(#shortCurveFill)"
          />
          <path
            d="M 40 760 C 240 740, 380 640, 520 560 C 660 480, 790 360, 960 155"
            fill="none"
            stroke={props.accentColor}
            strokeWidth="8"
            strokeLinecap="round"
          />
          <circle cx="960" cy="155" r="16" fill="#FACC15" stroke="#040711" strokeWidth="5" />
        </svg>

        {/* Top subtle brand tag */}
        <div
          style={{
            position: "absolute",
            top: 88,
            left: 0,
            right: 0,
            display: "flex",
            justifyContent: "center",
          }}
        >
          <span
            style={{
              padding: "10px 26px",
              borderRadius: 999,
              backgroundColor: "rgba(6, 10, 22, 0.78)",
              border: `1.5px solid ${props.accentColor}77`,
              fontSize: 22,
              fontWeight: 700,
              letterSpacing: "0.14em",
              color: "#E2E8F0",
            }}
          >
            {props.seriesTag.toUpperCase()}
          </span>
        </div>

        {/* Center Safe Zone Hero Composition */}
        <div
          style={{
            position: "absolute",
            left: 68,
            right: 68,
            top: 230,
            bottom: 240,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            textAlign: "center",
            gap: 24,
          }}
        >
          {/* Alert Stamp Kicker */}
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 12,
              padding: "14px 30px",
              borderRadius: 12,
              backgroundColor: "#E11D48",
              boxShadow: "0 14px 36px rgba(225, 29, 72, 0.45)",
              transform: "rotate(-1deg)",
            }}
          >
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: "50%",
                backgroundColor: "#FACC15",
              }}
            />
            <span
              style={{
                fontSize: 30,
                fontWeight: 800,
                letterSpacing: "0.1em",
                color: "#FFFFFF",
              }}
            >
              {props.badge.toUpperCase()}
            </span>
          </div>

          {heroText ? (
            <div
              style={{
                fontFamily: displayFont,
                fontSize: heroSize,
                lineHeight: 0.9,
                letterSpacing: "0.02em",
                color: "#FACC15",
                textShadow: `0 16px 40px rgba(0, 0, 0, 0.96), 0 0 48px ${props.accentColor}55`,
                WebkitTextStroke: "3px #040711",
                marginTop: 8,
              }}
            >
              {heroText}
            </div>
          ) : null}

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 8,
            }}
          >
            {props.hookLine1 ? (
              <div
                style={{
                  fontFamily: displayFont,
                  fontSize: hookSize,
                  lineHeight: 0.96,
                  letterSpacing: "0.03em",
                  color: "#FFFFFF",
                  textShadow: "0 10px 28px rgba(0,0,0,0.98)",
                  WebkitTextStroke: "2px #040711",
                }}
              >
                {props.hookLine1.toUpperCase()}
              </div>
            ) : null}
            {props.hookLine2 ? (
              <div
                style={{
                  fontFamily: displayFont,
                  fontSize: hookSize,
                  lineHeight: 0.98,
                  letterSpacing: "0.03em",
                  color: "#040711",
                  backgroundColor: "#FACC15",
                  padding: "6px 26px 10px",
                  borderRadius: 12,
                  boxShadow: "0 16px 36px rgba(0,0,0,0.7)",
                }}
              >
                {props.hookLine2.toUpperCase()}
              </div>
            ) : null}
          </div>

          {hasComparison ? (
            <div
              style={{
                marginTop: 22,
                width: "100%",
                maxWidth: 860,
                padding: "28px 32px",
                borderRadius: 24,
                backgroundColor: "rgba(6, 10, 22, 0.9)",
                border: `2px solid ${props.accentColor}88`,
                boxShadow: "0 26px 60px rgba(0,0,0,0.8)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 18,
              }}
            >
              <div style={{ flex: 1, textAlign: "left" }}>
                <div style={{ fontSize: 20, fontWeight: 700, color: "#94A3B8", letterSpacing: "0.08em" }}>
                  {props.leftLabel.toUpperCase()}
                </div>
                <div style={{ fontSize: 48, fontWeight: 800, color: props.accentColor, marginTop: 4 }}>
                  {props.leftValue}
                </div>
              </div>

              <div
                style={{
                  width: 58,
                  height: 58,
                  borderRadius: "50%",
                  backgroundColor: "#E11D48",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 24,
                  fontWeight: 800,
                  color: "#FFFFFF",
                  flexShrink: 0,
                }}
              >
                VS
              </div>

              <div style={{ flex: 1, textAlign: "right" }}>
                <div style={{ fontSize: 20, fontWeight: 700, color: "#FDA4AF", letterSpacing: "0.08em" }}>
                  {props.rightLabel.toUpperCase()}
                </div>
                <div style={{ fontSize: 48, fontWeight: 800, color: "#FFFFFF", marginTop: 4 }}>
                  {props.rightValue}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </AbsoluteFill>
    );
  }

  /* =========================================================
     16:9 HIGH-CTR DOCUMENTARY THUMBNAIL (1280 x 720)
     ========================================================= */
  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#050811",
        fontFamily: uiFont,
        overflow: "hidden",
      }}
    >
      {/* Right-weighted atmospheric Pexels B-roll photograph (feathered seam-free edge) */}
      {bgSrc ? (
        <Img
          src={bgSrc}
          style={{
            position: "absolute",
            left: "12%",
            top: 0,
            width: "88%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "64% center",
            filter: "contrast(1.24) saturate(1.20) brightness(1.0)",
            maskImage: "linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.45) 28%, rgba(0,0,0,1) 58%)",
            WebkitMaskImage:
              "linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.45) 28%, rgba(0,0,0,1) 58%)",
          }}
        />
      ) : null}

      {/* Deep directional cinema scrim (left 14:1 legible black -> right photographic window) */}
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(96deg, rgba(4,7,17,0.99) 0%, rgba(4,7,17,0.95) 36%, rgba(4,7,17,0.72) 54%, rgba(4,7,17,0.28) 78%, rgba(4,7,17,0.44) 100%)",
        }}
      />

      {/* Edge-to-edge accent bloom & danger spotlight */}
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 78% 42%, ${props.accentColor}3A 0%, transparent 52%), radial-gradient(circle at 18% 82%, rgba(225,29,72,0.22) 0%, transparent 45%)`,
        }}
      />

      {/* Subtle architectural dot-matrix pattern */}
      <AbsoluteFill
        style={{
          backgroundImage: "radial-gradient(rgba(255,255,255,0.09) 1.25px, transparent 1.25px)",
          backgroundSize: "24px 24px",
          opacity: 0.45,
        }}
      />

      {/* Left vertical signature stripe */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          bottom: 0,
          width: 10,
          background: `linear-gradient(180deg, ${props.accentColor} 0%, #FACC15 55%, #E11D48 100%)`,
        }}
      />

      {/* Right Background Financial Surge Telemetry SVG */}
      <svg
        width="740"
        height="520"
        viewBox="0 0 740 520"
        style={{ position: "absolute", right: 0, top: 76, opacity: 0.5 }}
      >
        <defs>
          <linearGradient id="surgeArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={props.accentColor} stopOpacity="0.42" />
            <stop offset="100%" stopColor={props.accentColor} stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <line x1="60" y1="140" x2="700" y2="140" stroke="rgba(255,255,255,0.08)" strokeDasharray="8 8" strokeWidth="2" />
        <line x1="60" y1="280" x2="700" y2="280" stroke="rgba(255,255,255,0.08)" strokeDasharray="8 8" strokeWidth="2" />
        <line x1="60" y1="420" x2="700" y2="420" stroke="rgba(255,255,255,0.08)" strokeDasharray="8 8" strokeWidth="2" />
        <path
          d="M 80 430 C 210 420, 300 350, 410 300 C 500 260, 575 170, 668 54 L 690 480 L 80 480 Z"
          fill="url(#surgeArea)"
        />
        <path
          d="M 80 430 C 210 420, 300 350, 410 300 C 500 260, 575 170, 668 54"
          fill="none"
          stroke={props.accentColor}
          strokeWidth="6"
          strokeLinecap="round"
        />
        <circle cx="668" cy="54" r="12" fill="#FACC15" stroke="#040711" strokeWidth="4" />
      </svg>

      {/* Whisper-quiet brand pill (top-right, clear of primary hook & bottom-right timestamp) */}
      <div
        style={{
          position: "absolute",
          top: 26,
          right: 36,
          padding: "7px 16px",
          borderRadius: 999,
          backgroundColor: "rgba(4, 7, 17, 0.78)",
          border: "1px solid rgba(255, 255, 255, 0.16)",
          fontSize: 14,
          fontWeight: 700,
          letterSpacing: "0.14em",
          color: "rgba(241, 245, 249, 0.85)",
        }}
      >
        {props.seriesTag.toUpperCase()}
      </div>

      {/* LEFT SIDE: ULTRA-HIGH CONTRAST HOOK STACK */}
      <div
        style={{
          position: "absolute",
          left: 58,
          top: 48,
          bottom: 48,
          width: 650,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "flex-start",
          gap: 16,
        }}
      >
        {/* Crimson / Gold Tension Stamp */}
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
            padding: "9px 20px",
            borderRadius: 8,
            backgroundColor: "#E11D48",
            boxShadow: "0 12px 30px rgba(225, 29, 72, 0.45)",
            transform: "rotate(-1deg)",
          }}
        >
          <span
            style={{
              width: 10,
              height: 10,
              borderRadius: "50%",
              backgroundColor: "#FACC15",
            }}
          />
          <span
            style={{
              fontSize: 20,
              fontWeight: 800,
              letterSpacing: "0.11em",
              color: "#FFFFFF",
            }}
          >
            {props.badge.toUpperCase()}
          </span>
        </div>

        {/* Hero Giant Stat */}
        {heroText ? (
          <div
            style={{
              fontFamily: displayFont,
              fontSize: heroSize,
              lineHeight: 0.88,
              letterSpacing: "0.02em",
              color: "#FACC15",
              textShadow: `0 14px 36px rgba(0,0,0,0.96), 0 0 42px ${props.accentColor}4A`,
              WebkitTextStroke: "3px #040711",
              marginTop: 4,
            }}
          >
            {heroText}
          </div>
        ) : null}

        {/* Two-line curiosity punchline */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
          {props.hookLine1 ? (
            <div
              style={{
                fontFamily: displayFont,
                fontSize: hookSize,
                lineHeight: 0.94,
                letterSpacing: "0.03em",
                color: "#FFFFFF",
                textShadow: "0 8px 24px rgba(0, 0, 0, 0.98)",
                WebkitTextStroke: "2px #040711",
              }}
            >
              {props.hookLine1.toUpperCase()}
            </div>
          ) : null}

          {props.hookLine2 ? (
            <div
              style={{
                fontFamily: displayFont,
                fontSize: Math.max(54, hookSize - 6),
                lineHeight: 0.98,
                letterSpacing: "0.03em",
                color: "#050811",
                backgroundColor: "#FFFFFF",
                padding: "5px 22px 9px",
                borderRadius: 10,
                borderLeft: `10px solid ${props.accentColor}`,
                boxShadow: "0 14px 32px rgba(0, 0, 0, 0.72)",
              }}
            >
              {props.hookLine2.toUpperCase()}
            </div>
          ) : null}
        </div>
      </div>

      {/* RIGHT SIDE: VISUAL PROOF EXHIBIT (stays safely above bottom-right YouTube timer) */}
      {hasComparison ? (
        <div
          style={{
            position: "absolute",
            right: 52,
            top: 126,
            width: 472,
            transform: "rotate(-1.8deg)",
          }}
        >
          <div
            style={{
              padding: "26px 28px",
              borderRadius: 22,
              backgroundColor: "rgba(7, 11, 24, 0.9)",
              border: `2px solid ${props.accentColor}77`,
              boxShadow: "0 28px 64px rgba(0, 0, 0, 0.85)",
              display: "flex",
              flexDirection: "column",
              gap: 18,
            }}
          >
            {/* Top metric row */}
            <div
              style={{
                padding: "16px 20px",
                borderRadius: 14,
                backgroundColor: "rgba(15, 23, 42, 0.85)",
                border: "1px solid rgba(148, 163, 184, 0.25)",
              }}
            >
              <div
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  letterSpacing: "0.1em",
                  color: "#94A3B8",
                }}
              >
                {props.leftLabel.toUpperCase()}
              </div>
              <div
                style={{
                  fontFamily: displayFont,
                  fontSize: 58,
                  lineHeight: 1.02,
                  color: props.accentColor,
                  marginTop: 4,
                  letterSpacing: "0.02em",
                }}
              >
                {props.leftValue}
              </div>
            </div>

            {/* Dramatic Crimson Arrow + Catch Connector */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "0 12px",
              }}
            >
              <span
                style={{
                  fontSize: 15,
                  fontWeight: 800,
                  letterSpacing: "0.12em",
                  color: "#FACC15",
                }}
              >
                THE REAL CATCH
              </span>
              <svg width="86" height="44" viewBox="0 0 86 44">
                <path
                  d="M 8 6 C 34 6, 48 16, 62 34"
                  fill="none"
                  stroke="#FF3B30"
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                <path
                  d="M 48 33 L 64 36 L 67 20"
                  fill="none"
                  stroke="#FF3B30"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            {/* Bottom Shock Contrast Metric Row */}
            <div
              style={{
                padding: "18px 20px",
                borderRadius: 16,
                background: "linear-gradient(135deg, rgba(225,29,72,0.34) 0%, rgba(127,29,29,0.52) 100%)",
                border: "2.5px solid #FF3B30",
                boxShadow: "0 12px 32px rgba(225, 29, 72, 0.35)",
              }}
            >
              <div
                style={{
                  fontSize: 15,
                  fontWeight: 800,
                  letterSpacing: "0.1em",
                  color: "#FECDD3",
                }}
              >
                {props.rightLabel.toUpperCase()}
              </div>
              <div
                style={{
                  fontFamily: displayFont,
                  fontSize: 66,
                  lineHeight: 1.0,
                  color: "#FFFFFF",
                  marginTop: 4,
                  letterSpacing: "0.02em",
                  textShadow: "0 4px 16px rgba(0,0,0,0.8)",
                }}
              >
                {props.rightValue}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Fallback right exhibit card when no comparison split values exist */
        <div
          style={{
            position: "absolute",
            right: 54,
            top: 155,
            width: 440,
            padding: "28px 30px",
            borderRadius: 22,
            backgroundColor: "rgba(7, 11, 24, 0.88)",
            border: `2px solid ${props.accentColor}88`,
            boxShadow: "0 28px 64px rgba(0, 0, 0, 0.85)",
            transform: "rotate(-1.8deg)",
            display: "flex",
            flexDirection: "column",
            gap: 16,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 16, fontWeight: 800, letterSpacing: "0.1em", color: "#FACC15" }}>
              COST BREAKDOWN
            </span>
            <span
              style={{
                padding: "4px 12px",
                borderRadius: 999,
                backgroundColor: "#E11D48",
                fontSize: 13,
                fontWeight: 800,
                color: "#FFFFFF",
              }}
            >
              EXPOSED
            </span>
          </div>
          <svg width="380" height="190" viewBox="0 0 380 190">
            <rect x="20" y="120" width="66" height="55" rx="8" fill="rgba(148,163,184,0.35)" />
            <rect x="110" y="92" width="66" height="83" rx="8" fill="rgba(148,163,184,0.45)" />
            <rect x="200" y="54" width="66" height="121" rx="8" fill={props.accentColor} />
            <rect x="290" y="18" width="66" height="157" rx="8" fill="#FACC15" />
            <path
              d="M 48 106 L 142 78 L 232 42 L 320 10"
              fill="none"
              stroke="#FF3B30"
              strokeWidth="6"
              strokeLinecap="round"
            />
          </svg>
        </div>
      )}
    </AbsoluteFill>
  );
};
