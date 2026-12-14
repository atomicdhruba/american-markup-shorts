export type ThemeName =
  | "editorial_paper"
  | "investigative_noir"
  | "cobalt_studio";

export type VisualTheme = {
  readonly name: ThemeName;
  readonly isLight: boolean;
  readonly bgBase: string;
  readonly bgGradient: string;
  readonly gridLineColor: string;
  readonly dotColor: string;
  readonly scanColor: string;
  readonly glowPrimary: string;
  readonly glowSecondary: string;
  readonly textPrimary: string;
  readonly textMuted: string;
  readonly textShadow: string;
  readonly accentPrimary: string;
  readonly accentHot: string;
  readonly accentHighlighter: string;
  readonly onAccentText: string;
  readonly cardBg: string;
  readonly cardHighlightBg: string;
  readonly cardBorder: string;
  readonly cardHighlightBorder: string;
  readonly cardText: string;
  readonly cardMutedText: string;
  readonly cardHighlightText: string;
  readonly cardHighlightMutedText: string;
  readonly cardShadow: string;
  readonly cardHighlightShadow: string;
  readonly paperBg: string;
  readonly paperBorder: string;
  readonly paperText: string;
  readonly paperMutedText: string;
  readonly scrimGradient: string;
  readonly badgeBg: string;
  readonly badgeText: string;
  readonly badgeBorder: string;
  readonly videoGradeColor: string;
  readonly videoGlowColor: string;
  readonly decorStyle: "paper_ruled" | "noir_pins" | "ledger_brass" | "pop_blocks" | "tech_hud";
};

const THEMES: Record<ThemeName, VisualTheme> = {
  editorial_paper: {
    name: "editorial_paper",
    isLight: true,
    bgBase: "#F4EFE6",
    bgGradient: "linear-gradient(160deg, #FBF8F1 0%, #EFE6D5 100%)",
    gridLineColor: "rgba(15, 23, 42, 0.085)",
    dotColor: "rgba(15, 23, 42, 0.14)",
    scanColor: "rgba(220, 38, 38, 0.25)",
    glowPrimary: "#FACC15",
    glowSecondary: "#DC2626",
    textPrimary: "#0B1220",
    textMuted: "#334155",
    textShadow: "none",
    accentPrimary: "#1D4ED8",
    accentHot: "#DC2626",
    accentHighlighter: "#FACC15",
    onAccentText: "#FFFFFF",
    cardBg: "#FFFDF8",
    cardHighlightBg: "#0B1220",
    cardBorder: "2.5px solid #0B1220",
    cardHighlightBorder: "2.5px solid #0B1220",
    cardText: "#0B1220",
    cardMutedText: "#475569",
    cardHighlightText: "#FFFFFF",
    cardHighlightMutedText: "#CBD5E1",
    cardShadow: "8px 8px 0px #0B1220",
    cardHighlightShadow: "10px 10px 0px #DC2626",
    paperBg: "#FFFDF8",
    paperBorder: "#0B1220",
    paperText: "#0B1220",
    paperMutedText: "#475569",
    scrimGradient:
      "linear-gradient(180deg, rgba(244,239,230,0.42) 0%, rgba(244,239,230,0.14) 28%, rgba(244,239,230,0.16) 68%, rgba(244,239,230,0.48) 100%)",
    badgeBg: "#0B1220",
    badgeText: "#F8FAFC",
    badgeBorder: "#0B1220",
    videoGradeColor: "rgba(29, 78, 216, 0.34)",
    videoGlowColor: "rgba(59, 130, 246, 0.24)",
    decorStyle: "paper_ruled",
  },
  investigative_noir: {
    name: "investigative_noir",
    isLight: false,
    bgBase: "#141210",
    bgGradient: "linear-gradient(165deg, #211C17 0%, #0E0C0A 100%)",
    gridLineColor: "rgba(239, 227, 200, 0.065)",
    dotColor: "rgba(239, 68, 68, 0.2)",
    scanColor: "rgba(239, 68, 68, 0.35)",
    glowPrimary: "#EF4444",
    glowSecondary: "#F59E0B",
    textPrimary: "#FAF5EB",
    textMuted: "#D6CBB8",
    textShadow: "0 3px 10px rgba(0, 0, 0, 0.96), 0 10px 32px rgba(0, 0, 0, 0.9)",
    accentPrimary: "#F59E0B",
    accentHot: "#FFE14D",
    accentHighlighter: "#FDE047",
    onAccentText: "#141210",
    cardBg: "#211D19",
    cardHighlightBg: "#EFE3C8",
    cardBorder: "1.5px solid rgba(239, 227, 200, 0.28)",
    cardHighlightBorder: "2.5px solid #F59E0B",
    cardText: "#FAF5EB",
    cardMutedText: "#C4B7A3",
    cardHighlightText: "#181411",
    cardHighlightMutedText: "#574C3F",
    cardShadow: "0 20px 44px rgba(0, 0, 0, 0.72)",
    cardHighlightShadow: "0 22px 54px rgba(0, 0, 0, 0.8), 0 0 34px rgba(245, 158, 11, 0.28)",
    paperBg: "#F3E8CE",
    paperBorder: "#B91C1C",
    paperText: "#181411",
    paperMutedText: "#574C3F",
    scrimGradient:
      "radial-gradient(circle at 50% 45%, transparent 48%, rgba(14,12,10,0.48) 100%), linear-gradient(180deg, rgba(20,18,16,0.38) 0%, rgba(20,18,16,0.06) 28%, rgba(20,18,16,0.12) 66%, rgba(14,12,10,0.56) 100%)",
    badgeBg: "rgba(28, 24, 20, 0.94)",
    badgeText: "#FAF5EB",
    badgeBorder: "rgba(245, 158, 11, 0.75)",
    videoGradeColor: "rgba(180, 95, 24, 0.36)",
    videoGlowColor: "rgba(245, 158, 11, 0.24)",
    decorStyle: "noir_pins",
  },
  cobalt_studio: {
    name: "cobalt_studio",
    isLight: false,
    bgBase: "#0C1B47",
    bgGradient: "linear-gradient(155deg, #1E3A8A 0%, #091230 100%)",
    gridLineColor: "rgba(255, 255, 255, 0.09)",
    dotColor: "rgba(251, 113, 133, 0.24)",
    scanColor: "rgba(255, 94, 58, 0.42)",
    glowPrimary: "#FF5E3A",
    glowSecondary: "#38BDF8",
    textPrimary: "#FFFFFF",
    textMuted: "#BFDBFE",
    textShadow: "0 3px 10px rgba(4, 9, 28, 0.96), 0 10px 32px rgba(4, 9, 28, 0.9)",
    accentPrimary: "#FF5E3A",
    accentHot: "#FACC15",
    accentHighlighter: "#FDE047",
    onAccentText: "#FFFFFF",
    cardBg: "#FFFFFF",
    cardHighlightBg: "#0B1220",
    cardBorder: "2.5px solid #0B1220",
    cardHighlightBorder: "3px solid #FF5E3A",
    cardText: "#0B1220",
    cardMutedText: "#475569",
    cardHighlightText: "#FFFFFF",
    cardHighlightMutedText: "#CBD5E1",
    cardShadow: "10px 10px 0px #FF5E3A",
    cardHighlightShadow: "10px 10px 0px #FACC15",
    paperBg: "#FFFFFF",
    paperBorder: "#FF5E3A",
    paperText: "#0B1220",
    paperMutedText: "#475569",
    scrimGradient:
      "linear-gradient(180deg, rgba(14,34,94,0.44) 0%, rgba(14,34,94,0.16) 30%, rgba(14,34,94,0.20) 66%, rgba(7,12,34,0.56) 100%)",
    badgeBg: "#FFFFFF",
    badgeText: "#0B1220",
    badgeBorder: "#FF5E3A",
    videoGradeColor: "rgba(29, 78, 216, 0.42)",
    videoGlowColor: "rgba(56, 189, 248, 0.28)",
    decorStyle: "pop_blocks",
  },
};

const THEME_ROTATION: readonly ThemeName[] = [
  "editorial_paper",
  "investigative_noir",
  "cobalt_studio",
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function resolveVisualTheme(options: {
  readonly runId?: string;
  readonly hookStyle?: string;
  readonly visualTheme?: string;
  readonly accentColor?: string;
}): VisualTheme {
  const explicit = (options.visualTheme || "").trim() as ThemeName;
  if (explicit && Object.prototype.hasOwnProperty.call(THEMES, explicit)) {
    return THEMES[explicit];
  }
  const seed = `${options.runId || "default"}:${options.hookStyle || ""}`;
  const chosenName = THEME_ROTATION[hashString(seed) % THEME_ROTATION.length];
  return THEMES[chosenName];
}
