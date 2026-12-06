export type ThemeName =
  | "editorial_paper"
  | "investigative_noir"
  | "financial_emerald"
  | "cobalt_studio"
  | "cyber_terminal";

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
      "linear-gradient(180deg, rgba(244,239,230,0.90) 0%, rgba(244,239,230,0.82) 38%, rgba(244,239,230,0.84) 68%, rgba(244,239,230,0.96) 100%)",
    badgeBg: "#0B1220",
    badgeText: "#F8FAFC",
    badgeBorder: "#0B1220",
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
    textShadow: "0 10px 28px rgba(0, 0, 0, 0.92)",
    accentPrimary: "#F59E0B",
    accentHot: "#EF4444",
    accentHighlighter: "#FDE047",
    onAccentText: "#141210",
    cardBg: "#211D19",
    cardHighlightBg: "#EFE3C8",
    cardBorder: "1.5px solid rgba(239, 227, 200, 0.28)",
    cardHighlightBorder: "3px solid #EF4444",
    cardText: "#FAF5EB",
    cardMutedText: "#C4B7A3",
    cardHighlightText: "#181411",
    cardHighlightMutedText: "#574C3F",
    cardShadow: "0 20px 44px rgba(0, 0, 0, 0.72)",
    cardHighlightShadow: "10px 10px 0px #EF4444",
    paperBg: "#F3E8CE",
    paperBorder: "#B91C1C",
    paperText: "#181411",
    paperMutedText: "#574C3F",
    scrimGradient:
      "radial-gradient(circle at 50% 42%, transparent 25%, rgba(14,12,10,0.78) 100%), linear-gradient(180deg, rgba(20,18,16,0.72) 0%, rgba(20,18,16,0.34) 36%, rgba(20,18,16,0.52) 66%, rgba(14,12,10,0.92) 100%)",
    badgeBg: "rgba(28, 24, 20, 0.94)",
    badgeText: "#FAF5EB",
    badgeBorder: "rgba(239, 68, 68, 0.75)",
    decorStyle: "noir_pins",
  },
  financial_emerald: {
    name: "financial_emerald",
    isLight: false,
    bgBase: "#03150F",
    bgGradient: "linear-gradient(160deg, #06291E 0%, #020E0A 100%)",
    gridLineColor: "rgba(234, 179, 8, 0.08)",
    dotColor: "rgba(16, 185, 129, 0.18)",
    scanColor: "rgba(250, 204, 21, 0.34)",
    glowPrimary: "#10B981",
    glowSecondary: "#EAB308",
    textPrimary: "#F8FAFC",
    textMuted: "#A7F3D0",
    textShadow: "0 10px 30px rgba(0, 0, 0, 0.92)",
    accentPrimary: "#10B981",
    accentHot: "#FACC15",
    accentHighlighter: "#FDE047",
    onAccentText: "#03150F",
    cardBg: "rgba(6, 32, 23, 0.92)",
    cardHighlightBg: "rgba(9, 46, 33, 0.96)",
    cardBorder: "1.5px solid rgba(250, 204, 21, 0.32)",
    cardHighlightBorder: "2.5px solid #FACC15",
    cardText: "#F8FAFC",
    cardMutedText: "#A7F3D0",
    cardHighlightText: "#FFFFFF",
    cardHighlightMutedText: "#D1FAE5",
    cardShadow: "0 20px 46px rgba(0, 0, 0, 0.72)",
    cardHighlightShadow: "0 22px 54px rgba(0, 0, 0, 0.8), 0 0 28px rgba(250, 204, 21, 0.25)",
    paperBg: "#FBF9F2",
    paperBorder: "#D97706",
    paperText: "#062017",
    paperMutedText: "#3F5D52",
    scrimGradient:
      "radial-gradient(circle at 50% 42%, transparent 30%, rgba(2,14,10,0.78) 100%), linear-gradient(180deg, rgba(3,21,15,0.7) 0%, rgba(3,21,15,0.22) 34%, rgba(3,21,15,0.45) 64%, rgba(2,14,10,0.92) 100%)",
    badgeBg: "rgba(6, 34, 24, 0.9)",
    badgeText: "#FEF08A",
    badgeBorder: "rgba(250, 204, 21, 0.55)",
    decorStyle: "ledger_brass",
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
    textShadow: "0 10px 30px rgba(4, 9, 28, 0.9)",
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
      "linear-gradient(180deg, rgba(12,27,71,0.74) 0%, rgba(12,27,71,0.34) 35%, rgba(12,27,71,0.52) 65%, rgba(7,12,34,0.92) 100%)",
    badgeBg: "#FFFFFF",
    badgeText: "#0B1220",
    badgeBorder: "#FF5E3A",
    decorStyle: "pop_blocks",
  },
  cyber_terminal: {
    name: "cyber_terminal",
    isLight: false,
    bgBase: "#040711",
    bgGradient: "linear-gradient(160deg, #091126 0%, #03060E 100%)",
    gridLineColor: "rgba(148, 163, 184, 0.085)",
    dotColor: "rgba(255, 255, 255, 0.09)",
    scanColor: "rgba(56, 189, 248, 0.42)",
    glowPrimary: "#38BDF8",
    glowSecondary: "#FF2A4B",
    textPrimary: "#FFFFFF",
    textMuted: "#CBD5E1",
    textShadow: "0 10px 30px rgba(0, 0, 0, 0.92)",
    accentPrimary: "#38BDF8",
    accentHot: "#FFE14D",
    accentHighlighter: "#FFE14D",
    onAccentText: "#040711",
    cardBg: "linear-gradient(155deg, rgba(10, 16, 32, 0.92) 0%, rgba(4, 7, 15, 0.96) 100%)",
    cardHighlightBg: "linear-gradient(155deg, rgba(14, 21, 40, 0.95) 0%, rgba(5, 8, 18, 0.98) 100%)",
    cardBorder: "1.5px solid rgba(255, 255, 255, 0.16)",
    cardHighlightBorder: "2.5px solid #38BDF8",
    cardText: "#F8FAFC",
    cardMutedText: "#CBD5E1",
    cardHighlightText: "#FFFFFF",
    cardHighlightMutedText: "#E2E8F0",
    cardShadow: "0 20px 48px rgba(0, 0, 0, 0.65)",
    cardHighlightShadow: "0 22px 54px rgba(0, 0, 0, 0.72), 0 0 32px rgba(56, 189, 248, 0.25)",
    paperBg: "#FAF8F2",
    paperBorder: "#38BDF8",
    paperText: "#0F172A",
    paperMutedText: "#475569",
    scrimGradient:
      "radial-gradient(circle at 50% 44%, transparent 32%, rgba(4,7,17,0.68) 100%), linear-gradient(180deg, rgba(4,7,17,0.66) 0%, rgba(4,7,17,0.14) 30%, rgba(4,7,17,0.28) 58%, rgba(4,7,17,0.88) 100%)",
    badgeBg: "rgba(15, 23, 42, 0.88)",
    badgeText: "#E2E8F0",
    badgeBorder: "rgba(56, 189, 248, 0.5)",
    decorStyle: "tech_hud",
  },
};

const THEME_ROTATION: readonly ThemeName[] = [
  "editorial_paper",
  "investigative_noir",
  "cobalt_studio",
  "financial_emerald",
  "cyber_terminal",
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
  if (explicit && THEMES[explicit]) {
    return THEMES[explicit];
  }
  const seed = `${options.runId || "default"}:${options.hookStyle || ""}`;
  const chosenName = THEME_ROTATION[hashString(seed) % THEME_ROTATION.length];
  const base = THEMES[chosenName];

  if (chosenName === "cyber_terminal" && options.accentColor) {
    return {
      ...base,
      accentPrimary: options.accentColor,
      glowPrimary: options.accentColor,
      cardHighlightBorder: `2.5px solid ${options.accentColor}`,
      cardHighlightShadow: `0 22px 54px rgba(0, 0, 0, 0.72), 0 0 32px ${options.accentColor}40`,
    };
  }
  return base;
}
