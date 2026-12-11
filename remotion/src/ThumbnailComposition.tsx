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
  fullBleedBg: z.boolean().optional(),
  seriesTag: z.string(),
  hookStyle: z.string().optional(),
  subNiche: z.string().optional(),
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
  leftLabel: "VOLUME",
  leftValue: "$14T",
  rightLabel: "CREDIT RISK",
  rightValue: "$0.00",
  bgImageFile: "",
  seriesTag: "AMERICAN MARKUP",
  hookStyle: "shock_metric",
  subNiche: "fintech_and_cards",
};

const getHeroStatSize = (text: string, isLandscape: boolean): number => {
  const len = text.trim().length;
  if (isLandscape) {
    if (len <= 4) return 226;
    if (len <= 6) return 180;
    if (len <= 9) return 140;
    return 108;
  }
  if (len <= 4) return 244;
  if (len <= 6) return 196;
  if (len <= 9) return 152;
  return 118;
};

const getHookLineSize = (line1: string, line2: string, isLandscape: boolean): number => {
  const longest = Math.max(line1.trim().length, line2.trim().length);
  if (isLandscape) {
    if (longest <= 11) return 96;
    if (longest <= 15) return 80;
    return 66;
  }
  if (longest <= 11) return 108;
  if (longest <= 15) return 88;
  return 72;
};

const ContextualVectorMotif: React.FC<{
  readonly subNiche?: string;
  readonly accentColor: string;
}> = ({ subNiche = "", accentColor }) => {
  if (subNiche.includes("fintech") || subNiche.includes("card")) {
    return (
      <svg
        width="340"
        height="220"
        viewBox="0 0 340 220"
        style={{
          position: "absolute",
          right: 68,
          bottom: 92,
          opacity: 0.72,
          transform: "rotate(-6deg)",
          filter: "drop-shadow(0 20px 40px rgba(0,0,0,0.8))",
        }}
      >
        <defs>
          <linearGradient id="cardMetal" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="rgba(15,23,42,0.92)" />
            <stop offset="55%" stopColor="rgba(30,41,59,0.88)" />
            <stop offset="100%" stopColor="rgba(2,6,23,0.95)" />
          </linearGradient>
        </defs>
        <rect
          x="6"
          y="6"
          width="328"
          height="208"
          rx="20"
          fill="url(#cardMetal)"
          stroke={accentColor}
          strokeOpacity="0.65"
          strokeWidth="2.5"
        />
        {/* Metallic EMV Chip */}
        <rect x="34" y="68" width="54" height="40" rx="7" fill="#FACC15" fillOpacity="0.92" />
        <line x1="34" y1="88" x2="88" y2="88" stroke="#78350F" strokeWidth="2" />
        <line x1="61" y1="68" x2="61" y2="108" stroke="#78350F" strokeWidth="2" />
        {/* Contactless NFC arcs */}
        <path d="M 106 78 A 18 18 0 0 1 106 98" fill="none" stroke="#E2E8F0" strokeWidth="3" strokeLinecap="round" />
        <path d="M 114 72 A 26 26 0 0 1 114 104" fill="none" stroke="#E2E8F0" strokeWidth="3" strokeLinecap="round" />
        <path d="M 122 66 A 34 34 0 0 1 122 110" fill="none" stroke={accentColor} strokeWidth="3" strokeLinecap="round" />
        <text
          x="34"
          y="168"
          fill="rgba(248,250,252,0.55)"
          fontSize="16"
          fontWeight="700"
          letterSpacing="3"
        >
          4000 •••• •••• 9912
        </text>
      </svg>
    );
  }

  return (
    <svg
      width="360"
      height="220"
      viewBox="0 0 360 220"
      style={{
        position: "absolute",
        right: 60,
        bottom: 92,
        opacity: 0.72,
        filter: "drop-shadow(0 20px 36px rgba(0,0,0,0.8))",
      }}
    >
      <rect x="30" y="134" width="58" height="72" rx="8" fill="rgba(148,163,184,0.4)" />
      <rect x="106" y="102" width="58" height="104" rx="8" fill="rgba(148,163,184,0.55)" />
      <rect x="182" y="64" width="58" height="142" rx="8" fill={accentColor} fillOpacity="0.85" />
      <rect x="258" y="20" width="58" height="186" rx="8" fill="#FACC15" fillOpacity="0.95" />
      <path d="M 48 112 L 135 84 L 210 48 L 288 12" fill="none" stroke="#FF2A4B" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
};

export const ThumbnailComposition: React.FC<ThumbnailProps> = (props) => {
  const isLandscape = props.width > props.height;
  const displayFont = `${antonFamily}, Impact, "Arial Black", sans-serif`;
  const uiFont = `${sansFamily}, system-ui, sans-serif`;
  const heroText = props.heroStat.trim();
  const shockVal = props.rightValue.trim();
  const shockLbl = props.rightLabel.trim();
  const hasShockCallout = Boolean(shockVal && shockVal.toUpperCase() !== heroText.toUpperCase());
  const heroSize = getHeroStatSize(heroText, isLandscape);
  const hookSize = getHookLineSize(props.hookLine1, props.hookLine2, isLandscape);
  const bgSrc = props.bgImageFile ? staticFile(props.bgImageFile) : "";

  if (!isLandscape) {
    /* =========================================================
       9:16 SHORTS POSTER COVER (1080 x 1920)
       ========================================================= */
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
              filter: "contrast(1.26) saturate(1.24) brightness(0.92)",
            }}
          />
        ) : null}

        <AbsoluteFill
          style={{
            background:
              "linear-gradient(180deg, rgba(4,7,17,0.92) 0%, rgba(4,7,17,0.56) 35%, rgba(4,7,17,0.58) 65%, rgba(4,7,17,0.95) 100%)",
          }}
        />
        <AbsoluteFill
          style={{
            background: `radial-gradient(circle at 50% 42%, ${props.accentColor}4A 0%, transparent 56%), radial-gradient(circle at 50% 72%, rgba(255,42,75,0.28) 0%, transparent 45%)`,
          }}
        />

        {/* Dynamic diagonal profit curve */}
        <svg
          width="1080"
          height="900"
          viewBox="0 0 1080 900"
          style={{ position: "absolute", top: 340, left: 0, opacity: 0.45 }}
        >
          <defs>
            <linearGradient id="shortAreaV2" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={props.accentColor} stopOpacity="0.45" />
              <stop offset="100%" stopColor={props.accentColor} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M 40 780 C 260 740, 420 620, 560 510 C 700 400, 820 260, 975 110 L 1040 840 L 40 840 Z"
            fill="url(#shortAreaV2)"
          />
          <path
            d="M 40 780 C 260 740, 420 620, 560 510 C 700 400, 820 260, 975 110"
            fill="none"
            stroke={props.accentColor}
            strokeWidth="9"
            strokeLinecap="round"
          />
          <circle cx="975" cy="110" r="18" fill="#FACC15" stroke="#040711" strokeWidth="5" />
        </svg>

        <div
          style={{
            position: "absolute",
            left: 56,
            right: 56,
            top: 285,
            bottom: 285,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            textAlign: "center",
            gap: 24,
          }}
        >
          {/* Red Editorial Alert Stamp */}
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 12,
              padding: "12px 28px",
              borderRadius: 10,
              backgroundColor: "#FF2A4B",
              boxShadow: "0 14px 38px rgba(255, 42, 75, 0.55)",
              transform: "rotate(-1.8deg)",
            }}
          >
            <span
              style={{
                fontSize: 30,
                fontWeight: 800,
                letterSpacing: "0.11em",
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
                lineHeight: 0.88,
                color: "#FFE14D",
                textShadow: `0 18px 44px rgba(0,0,0,0.98), 0 0 56px ${props.accentColor}66`,
                WebkitTextStroke: "4px #040711",
              }}
            >
              {heroText}
            </div>
          ) : null}

          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
            {props.hookLine1 ? (
              <div
                style={{
                  fontFamily: displayFont,
                  fontSize: hookSize,
                  lineHeight: 0.94,
                  color: "#FFFFFF",
                  textShadow: "0 12px 32px rgba(0,0,0,0.98)",
                  WebkitTextStroke: "3px #040711",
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
                  lineHeight: 0.96,
                  color: "#040711",
                  backgroundColor: "#FFE14D",
                  padding: "6px 30px 10px",
                  borderRadius: 10,
                  transform: "skewX(-6deg)",
                  boxShadow: "0 18px 40px rgba(0,0,0,0.82)",
                }}
              >
                {props.hookLine2.toUpperCase()}
              </div>
            ) : null}
          </div>

          {hasShockCallout ? (
            <div
              style={{
                marginTop: 18,
                padding: "16px 34px",
                borderRadius: 16,
                backgroundColor: "rgba(225, 29, 72, 0.92)",
                border: "3px solid #FFE14D",
                boxShadow: "0 20px 44px rgba(0,0,0,0.85)",
                transform: "rotate(-1.5deg)",
                display: "inline-flex",
                alignItems: "center",
                gap: 18,
              }}
            >
              <span style={{ fontSize: 24, fontWeight: 800, color: "#FECDD3", letterSpacing: "0.08em" }}>
                {shockLbl ? `${shockLbl.toUpperCase()}:` : "VS"}
              </span>
              <span style={{ fontFamily: displayFont, fontSize: 58, color: "#FFFFFF", lineHeight: 1 }}>
                {shockVal}
              </span>
            </div>
          ) : null}
        </div>
      </AbsoluteFill>
    );
  }

  /* =========================================================
     16:9 HIGH-CTR DOCUMENTARY POSTER (1280 x 720)
     V2: Brighter hero photo, zero bulky KPI boxes, single shock focus + crimson pointer
     ========================================================= */
  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#040711",
        fontFamily: uiFont,
        overflow: "hidden",
      }}
    >
      {/* Full-impact Pexels documentary photo illuminated brightly on the right */}
      {bgSrc ? (
        <Img
          src={bgSrc}
          style={
            props.fullBleedBg
              ? {
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: "center center",
                  filter: "contrast(1.16) saturate(1.18) brightness(1.06)",
                }
              : {
                  position: "absolute",
                  left: "16%",
                  top: 0,
                  width: "84%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: "64% center",
                  filter: "contrast(1.26) saturate(1.24) brightness(1.12)",
                  maskImage:
                    "linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.35) 24%, rgba(0,0,0,0.92) 48%, rgba(0,0,0,1) 70%)",
                  WebkitMaskImage:
                    "linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.35) 24%, rgba(0,0,0,0.92) 48%, rgba(0,0,0,1) 70%)",
                }
          }
        />
      ) : null}

      {/* Focused left dark legibility scrim (leaves right photo crystal bright) */}
      <AbsoluteFill
        style={{
          background: props.fullBleedBg
            ? "linear-gradient(92deg, rgba(4,7,17,0.98) 0%, rgba(4,7,17,0.90) 32%, rgba(4,7,17,0.38) 50%, rgba(4,7,17,0) 68%)"
            : "linear-gradient(94deg, rgba(4,7,17,0.99) 0%, rgba(4,7,17,0.94) 34%, rgba(4,7,17,0.62) 52%, rgba(4,7,17,0.14) 76%, rgba(4,7,17,0.28) 100%)",
        }}
      />

      {/* Volumetric dual-tone cyan + crimson cinema spotlight */}
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 76% 44%, ${props.accentColor}44 0%, transparent 48%), radial-gradient(circle at 80% 24%, rgba(255,42,75,0.28) 0%, transparent 38%), radial-gradient(circle at 18% 82%, ${props.accentColor}26 0%, transparent 45%)`,
        }}
      />

      {/* Crisp financial surge telemetry line (omitted on full-bleed composed posters to avoid cutting subjects) */}
      {!props.fullBleedBg ? (
        <svg
          width="740"
          height="520"
          viewBox="0 0 740 520"
          style={{ position: "absolute", right: 0, top: 64, opacity: 0.42 }}
        >
          <defs>
            <linearGradient id="surgeAreaV2" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={props.accentColor} stopOpacity="0.4" />
              <stop offset="100%" stopColor={props.accentColor} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M 110 450 C 230 430, 320 350, 430 280 C 520 225, 595 160, 645 92 L 710 490 L 110 490 Z"
            fill="url(#surgeAreaV2)"
          />
          <path
            d="M 110 450 C 230 430, 320 350, 430 280 C 520 225, 595 160, 645 92"
            fill="none"
            stroke={props.accentColor}
            strokeWidth="6"
            strokeLinecap="round"
          />
          <circle cx="645" cy="92" r="10" fill={props.accentColor} stroke="#040711" strokeWidth="3" />
        </svg>
      ) : null}

      {/* Clean vector card/chart graphic when no photographic backdrop exists */}
      {!bgSrc ? (
        <ContextualVectorMotif subNiche={props.subNiche} accentColor={props.accentColor} />
      ) : null}

      {/* Crisp top-left edge bar */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          bottom: 0,
          width: 10,
          background: `linear-gradient(180deg, ${props.accentColor} 0%, #FFE14D 52%, #FF2A4B 100%)`,
        }}
      />

      {/* Whisper-clean channel stamp (top right) */}
      <div
        style={{
          position: "absolute",
          top: 24,
          right: 34,
          padding: "6px 14px",
          borderRadius: 999,
          backgroundColor: "rgba(4, 7, 17, 0.72)",
          border: "1px solid rgba(255, 255, 255, 0.18)",
          fontSize: 13,
          fontWeight: 700,
          letterSpacing: "0.14em",
          color: "rgba(241, 245, 249, 0.85)",
        }}
      >
        {props.seriesTag.toUpperCase()}
      </div>

      {/* LEFT SIDE: MASSIVE 3-PART CURIOSITY FOCAL STACK */}
      <div
        style={{
          position: "absolute",
          left: 56,
          top: 40,
          bottom: 40,
          width: 670,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "flex-start",
          gap: 14,
        }}
      >
        {/* High-energy Crimson Stamp */}
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
            padding: "8px 18px",
            borderRadius: 6,
            backgroundColor: "#FF2A4B",
            boxShadow: "0 12px 30px rgba(255, 42, 75, 0.55)",
            transform: "rotate(-1.5deg)",
          }}
        >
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

        {/* Hero Giant Number ($14T) with bold outline & glowing depth */}
        {heroText ? (
          <div
            style={{
              fontFamily: displayFont,
              fontSize: heroSize,
              lineHeight: 0.86,
              letterSpacing: "0.015em",
              color: "#FFE14D",
              textShadow: `0 18px 42px rgba(0, 0, 0, 0.98), 0 0 54px ${props.accentColor}58`,
              WebkitTextStroke: "4px #040711",
              marginTop: 6,
            }}
          >
            {heroText}
          </div>
        ) : null}

        {/* Two-line punchy curiosity hook */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10 }}>
          {props.hookLine1 ? (
            <div
              style={{
                fontFamily: displayFont,
                fontSize: hookSize,
                lineHeight: 0.92,
                letterSpacing: "0.025em",
                color: "#FFFFFF",
                textShadow: "0 10px 28px rgba(0, 0, 0, 0.98)",
                WebkitTextStroke: "3px #040711",
              }}
            >
              {props.hookLine1.toUpperCase()}
            </div>
          ) : null}

          {props.hookLine2 ? (
            <div
              style={{
                fontFamily: displayFont,
                fontSize: Math.max(60, hookSize - 6),
                lineHeight: 0.96,
                letterSpacing: "0.025em",
                color: "#040711",
                backgroundColor: "#FFE14D",
                padding: "5px 24px 9px",
                borderRadius: 8,
                transform: "skewX(-6deg)",
                boxShadow: "0 16px 36px rgba(0, 0, 0, 0.82)",
              }}
            >
              {props.hookLine2.toUpperCase()}
            </div>
          ) : null}
        </div>
      </div>

      {/* RIGHT SIDE: CLEAN FLOATING ANOMALY LENS + VECTOR ARROW POINTING DIRECTLY AT SHOCK VALUE */}
      {hasShockCallout ? (
        <>
          <svg
            width="240"
            height="120"
            viewBox="0 0 240 120"
            style={{
              position: "absolute",
              right: props.fullBleedBg ? 295 : 335,
              top: props.fullBleedBg ? 88 : 146,
              filter: "drop-shadow(0 10px 22px rgba(0,0,0,0.92))",
            }}
          >
            <path
              d="M 18 104 C 66 36, 138 24, 218 44"
              fill="none"
              stroke="#FF2A4B"
              strokeWidth="12"
              strokeLinecap="round"
            />
            <path
              d="M 190 22 L 226 45 L 196 68"
              fill="none"
              stroke="#FF2A4B"
              strokeWidth="12"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          {/* Compact high-contrast shock callout stamp over the upper-right focal zone */}
          <div
            style={{
              position: "absolute",
              right: props.fullBleedBg ? 44 : 54,
              top: props.fullBleedBg ? 74 : 116,
              transform: "rotate(2.2deg)",
              padding: "16px 28px",
              borderRadius: 16,
              background: "linear-gradient(135deg, rgba(225,29,72,0.96) 0%, rgba(153,27,27,0.97) 100%)",
              border: "3px solid #FFE14D",
              boxShadow: "0 24px 52px rgba(0, 0, 0, 0.9), 0 0 38px rgba(255,42,75,0.48)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
            }}
          >
            {shockLbl ? (
              <span
                style={{
                  fontSize: props.fullBleedBg ? 18 : 15,
                  fontWeight: 800,
                  letterSpacing: "0.12em",
                  color: "#FFE14D",
                }}
              >
                {shockLbl.toUpperCase()}
              </span>
            ) : null}
            <span
              style={{
                fontFamily: displayFont,
                fontSize: 82,
                lineHeight: 0.96,
                color: "#FFFFFF",
                letterSpacing: "0.02em",
                textShadow: "0 6px 18px rgba(0,0,0,0.85)",
              }}
            >
              {shockVal}
            </span>
          </div>
        </>
      ) : null}
    </AbsoluteFill>
  );
};
