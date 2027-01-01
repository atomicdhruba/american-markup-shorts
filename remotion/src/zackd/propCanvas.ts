import * as THREE from "three";
import { clamp, detectSoftwareWebGL, mulberry32 } from "./studioCore";
import type { PropItemProps } from "./types";

export interface DynamicPropSpec {
  readonly propTitle?: string;
  readonly propMetric?: string;
  readonly propSublabel?: string;
  readonly propVariant?: string;
  readonly propItems?: readonly PropItemProps[];
  readonly accentColor?: string;
  readonly seed?: number;
}

export function cleanPropText(raw: unknown, maxLen = 32): string {
  return String(raw ?? "")
    .replace(/\u2014/g, " ")
    .replace(/\u2013/g, " to ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function parseLeadingNumber(raw: unknown): number | null {
  const s = String(raw ?? "").replace(/,/g, "");
  const m = s.match(/-?\d+(?:\.\d+)?/);
  if (!m) {
    return null;
  }
  const n = Number.parseFloat(m[0]);
  return Number.isFinite(n) && Math.abs(n) > 1e-6 ? Math.abs(n) : null;
}

/**
 * Pure ratio helper deriving a 0..1 share from prop items (e.g. "$2.10" vs "$0.90",
 * "70%" vs "30%", "18 OZ" vs "14.2 OZ") or metric text (e.g. "72%", "-21%").
 */
export function deriveRatioFromItems(
  items?: readonly PropItemProps[],
  metric?: string,
  fallback = 0.7
): number {
  const safeFallback = clamp(fallback, 0.08, 0.94);
  if (items && items.length >= 2) {
    const nums = items.map((it) => ({
      n: parseLeadingNumber(it.value),
      hi: Boolean(it.highlight),
    }));
    const valid = nums.filter((x): x is { n: number; hi: boolean } => x.n !== null);
    if (valid.length >= 2) {
      const total = valid.reduce((acc, x) => acc + x.n, 0);
      if (total > 1e-5) {
        const hi = valid.find((x) => x.hi) ?? valid[0];
        // Handle percent pairs summing ~100 or dollar/unit splits cleanly
        if (Math.abs(hi.n / total) > 0.02) {
          return clamp(hi.n / total, 0.08, 0.94);
        }
      }
    }
  }
  if (metric) {
    const pctMatch = metric.replace(/,/g, "").match(/(-?\d+(?:\.\d+)?)\s*%/);
    if (pctMatch) {
      const v = Math.abs(Number.parseFloat(pctMatch[1]));
      if (Number.isFinite(v) && v > 0) {
        return clamp(v > 1 ? v / 100 : v, 0.08, 0.94);
      }
    }
  }
  return safeFallback;
}

export function buildPropCacheKey(tag: string, spec: DynamicPropSpec): string {
  const itemsKey = (spec.propItems ?? [])
    .slice(0, 4)
    .map((it) => `${cleanPropText(it.label, 24)}=${cleanPropText(it.value, 16)}:${it.highlight ? 1 : 0}`)
    .join(";");
  return [
    tag,
    cleanPropText(spec.propTitle, 24),
    cleanPropText(spec.propMetric, 16),
    cleanPropText(spec.propSublabel, 28),
    cleanPropText(spec.propVariant, 24).toLowerCase(),
    cleanPropText(spec.accentColor, 12),
    spec.seed ?? 0,
    itemsKey,
  ].join("|");
}

const MAX_PROP_CACHE = 48;
const _propTexCache = new Map<string, THREE.CanvasTexture>();

/**
 * LRU-bounded CanvasTexture cache capped at 512px per edge so steady-state frame
 * updates perform zero per-frame allocations or canvas redraws on CPU SwiftShader.
 */
export function getCachedPropTexture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  opts?: { srgb?: boolean; repeat?: readonly [number, number] }
): THREE.CanvasTexture {
  const existing = _propTexCache.get(key);
  if (existing) {
    // Refresh LRU order
    _propTexCache.delete(key);
    _propTexCache.set(key, existing);
    return existing;
  }

  const safeW = Math.max(64, Math.min(512, Math.round(width)));
  const safeH = Math.max(64, Math.min(512, Math.round(height)));
  const canvas = document.createElement("canvas");
  canvas.width = safeW;
  canvas.height = safeH;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    draw(ctx, safeW, safeH);
  }
  const tex = new THREE.CanvasTexture(canvas);
  if (opts?.srgb !== false) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  if (opts?.repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  tex.anisotropy = detectSoftwareWebGL() ? 1 : 4;
  tex.needsUpdate = true;

  if (_propTexCache.size >= MAX_PROP_CACHE) {
    const oldestKey = _propTexCache.keys().next().value;
    if (oldestKey !== undefined) {
      _propTexCache.get(oldestKey)?.dispose();
      _propTexCache.delete(oldestKey);
    }
  }
  _propTexCache.set(key, tex);
  return tex;
}

export function clearPropTextureCache(): void {
  for (const tex of _propTexCache.values()) {
    tex.dispose();
  }
  _propTexCache.clear();
}

function accentOr(spec: DynamicPropSpec, fallback: string): string {
  const a = cleanPropText(spec.accentColor, 12);
  return /^#[0-9A-Fa-f]{6}$/.test(a) ? a : fallback;
}

export function drawDynamicScreenCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: DynamicPropSpec,
  mode: "due" | "approved" | "approved_cut" = "due"
): void {
  const isCut = mode === "approved_cut";
  const isApproved = mode === "approved" || isCut;
  const title = cleanPropText(spec.propTitle || "PAYMENT", 20).toUpperCase();
  const metric = cleanPropText(spec.propMetric || "$0.00", 14).toUpperCase();
  const sublabel = cleanPropText(spec.propSublabel || "TAP TO PAY", 24).toUpperCase();
  const accent = accentOr(spec, "#FFE14D");
  const cx = isCut ? Math.round(w * 0.34) : Math.round(w * 0.5);

  const gr = ctx.createLinearGradient(0, 0, 0, h);
  if (isApproved) {
    gr.addColorStop(0, "#0b221a");
    gr.addColorStop(1, "#060e12");
  } else {
    gr.addColorStop(0, "#0c192c");
    gr.addColorStop(1, "#060d18");
  }
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = isApproved ? "rgba(34,197,94,0.22)" : "rgba(255,255,255,0.08)";
  ctx.fillRect(0, 0, w, Math.round(h * 0.11));
  ctx.font = `bold ${Math.round(h * 0.045)}px sans-serif`;
  ctx.textAlign = "left";
  ctx.fillStyle = isApproved ? "#4ade80" : "#7dd3fc";
  ctx.fillText(
    isApproved ? "VERIFIED" : title,
    Math.round(w * 0.055),
    Math.round(h * 0.07),
    Math.round(w * 0.89)
  );

  ctx.textAlign = "center";
  if (mode === "due") {
    ctx.fillStyle = "rgba(15,34,58,0.92)";
    ctx.strokeStyle = "rgba(56,189,248,0.5)";
    ctx.lineWidth = 3;
    ctx.fillRect(w * 0.08, h * 0.36, w * 0.84, h * 0.36);
    ctx.strokeRect(w * 0.08, h * 0.36, w * 0.84, h * 0.36);

    ctx.fillStyle = "#94a3b8";
    ctx.font = `bold ${Math.round(h * 0.046)}px sans-serif`;
    ctx.fillText(title, cx, h * 0.46, Math.round(w * 0.78));

    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${Math.round(h * (metric.length > 7 ? 0.12 : 0.16))}px sans-serif`;
    ctx.fillText(metric, cx, h * 0.64, Math.round(w * 0.78));

    ctx.fillStyle = accent;
    ctx.font = `bold ${Math.round(h * 0.046)}px sans-serif`;
    ctx.fillText(sublabel, cx, h * 0.84, Math.round(w * 0.88));
  } else {
    const hiItem = spec.propItems?.find((it) => it.highlight) ?? spec.propItems?.[0];
    const bannerText = cleanPropText(
      hiItem ? `${hiItem.label} ${hiItem.value}` : metric,
      18
    ).toUpperCase();

    ctx.fillStyle = "#16a34a";
    ctx.beginPath();
    ctx.arc(cx, h * 0.23, h * 0.068, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(cx - h * 0.03, h * 0.23);
    ctx.lineTo(cx - h * 0.006, h * 0.255);
    ctx.lineTo(cx + h * 0.034, h * 0.2);
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${Math.round(h * (metric.length > 7 ? 0.1 : 0.125))}px sans-serif`;
    ctx.fillText(metric, cx, h * 0.43, isCut ? Math.round(w * 0.6) : Math.round(w * 0.86));

    const bx = isCut ? Math.round(w * 0.04) : Math.round(w * 0.07);
    const bw = isCut ? Math.round(w * 0.58) : Math.round(w * 0.86);
    ctx.fillStyle = "#dc2626";
    ctx.fillRect(bx, h * 0.51, bw, h * 0.18);
    ctx.strokeStyle = "#fca5a5";
    ctx.lineWidth = 3;
    ctx.strokeRect(bx, h * 0.51, bw, h * 0.18);

    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${Math.round(h * (bannerText.length > 13 ? 0.056 : 0.07))}px sans-serif`;
    ctx.fillText(bannerText, cx, h * 0.625, Math.max(40, bw - 16));

    ctx.fillStyle = accent;
    ctx.font = `bold ${Math.round(h * 0.042)}px monospace`;
    ctx.fillText(sublabel, cx, h * 0.82, isCut ? Math.round(w * 0.6) : Math.round(w * 0.88));
  }
  ctx.textAlign = "left";
}

export function drawDynamicReceiptCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: DynamicPropSpec
): void {
  const rng = mulberry32(spec.seed ?? 202);
  const title = cleanPropText(spec.propTitle || "ITEMIZED BILL", 20).toUpperCase();
  const sublabel = cleanPropText(spec.propSublabel || "VERIFIED STATEMENT", 26).toUpperCase();
  const totalMetric = cleanPropText(spec.propMetric || "TOTAL DUE", 14).toUpperCase();
  const rows = (spec.propItems && spec.propItems.length > 0
    ? spec.propItems.slice(0, 4)
    : [
        { label: "BASE CHARGE", value: "INCLUDED", highlight: false },
        { label: "ADDED FEE", value: totalMetric, highlight: true },
      ]);

  ctx.fillStyle = "#f4f1e8";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 600; i++) {
    ctx.fillStyle = `rgba(120,110,98,${0.03 + rng() * 0.03})`;
    ctx.fillRect(rng() * w, rng() * h, 2, 2);
  }

  ctx.textAlign = "center";
  ctx.fillStyle = "#18181b";
  ctx.font = `900 ${Math.round(w * 0.082)}px monospace`;
  ctx.fillText(title, w * 0.5, h * 0.1, Math.round(w * 0.86));
  ctx.fillStyle = "#52525b";
  ctx.font = `bold ${Math.round(w * 0.044)}px monospace`;
  ctx.fillText(sublabel, w * 0.5, h * 0.145, Math.round(w * 0.86));

  ctx.strokeStyle = "#3f3f46";
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(w * 0.07, h * 0.185);
  ctx.lineTo(w * 0.93, h * 0.185);
  ctx.stroke();
  ctx.setLineDash([]);

  let y = h * 0.255;
  const rowStep = h * 0.11;
  for (const row of rows) {
    const lbl = cleanPropText(row.label, 18).toUpperCase();
    const val = cleanPropText(row.value, 12).toUpperCase();
    if (row.highlight) {
      ctx.fillStyle = "rgba(220,38,38,0.22)";
      ctx.fillRect(w * 0.05, y - rowStep * 0.58, w * 0.9, rowStep * 0.85);
      ctx.strokeStyle = "#dc2626";
      ctx.lineWidth = 4;
      ctx.strokeRect(w * 0.05, y - rowStep * 0.58, w * 0.9, rowStep * 0.85);
    }
    ctx.textAlign = "left";
    ctx.fillStyle = row.highlight ? "#991b1b" : "#18181b";
    ctx.font = `${row.highlight ? "900" : "bold"} ${Math.round(w * 0.055)}px monospace`;
    ctx.fillText(lbl, w * 0.08, y, Math.round(w * 0.56));
    ctx.textAlign = "right";
    ctx.fillStyle = row.highlight ? "#dc2626" : "#18181b";
    ctx.fillText(val, w * 0.92, y, Math.round(w * 0.28));
    y += rowStep;
  }

  ctx.strokeStyle = "#18181b";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(w * 0.07, h * 0.69);
  ctx.lineTo(w * 0.93, h * 0.69);
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = "#09090b";
  ctx.font = `900 ${Math.round(w * 0.078)}px monospace`;
  ctx.fillText("TOTAL", w * 0.08, h * 0.77, Math.round(w * 0.36));
  ctx.textAlign = "right";
  ctx.fillText(totalMetric, w * 0.92, h * 0.77, Math.round(w * 0.46));

  // Barcode
  let bx = w * 0.12;
  ctx.fillStyle = "#18181b";
  while (bx < w * 0.88) {
    const bw = 2 + Math.floor(rng() * 6);
    ctx.fillRect(bx, h * 0.82, bw, h * 0.11);
    bx += bw + 3 + Math.floor(rng() * 5);
  }
  ctx.textAlign = "left";
}

const PACKAGE_PALETTES: Readonly<Record<string, readonly [string, string, string]>> = {
  cereal: ["#e89d2f", "#162d4c", "#b91c1c"],
  chip_bag: ["#dc2626", "#18181b", "#f59e0b"],
  detergent_jug: ["#0284c7", "#0f172a", "#f97316"],
  ink_cartridge: ["#334155", "#09090b", "#22d3ee"],
  default: ["#d97706", "#162d4c", "#b91c1c"],
};

export function drawDynamicPackageCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: DynamicPropSpec
): void {
  const variant = cleanPropText(spec.propVariant || "cereal", 24).toLowerCase();
  const [bodyHex, hdrHex, pillHex] = PACKAGE_PALETTES[variant] ?? PACKAGE_PALETTES.default;
  const title = cleanPropText(spec.propTitle || "FAMILY SIZE", 16).toUpperCase();
  const sublabel = cleanPropText(spec.propSublabel || "STANDARD PACK", 22).toUpperCase();
  const metric = cleanPropText(spec.propMetric || "NET WT", 14).toUpperCase();
  const accent = accentOr(spec, "#FFE14D");

  const gr = ctx.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, bodyHex);
  gr.addColorStop(1, "#1f2937");
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = hdrHex;
  ctx.fillRect(0, 0, w, h * 0.17);
  ctx.fillStyle = accent;
  ctx.fillRect(0, h * 0.17, w, h * 0.015);

  ctx.textAlign = "center";
  ctx.fillStyle = accent;
  ctx.font = `900 ${Math.round(w * 0.088)}px sans-serif`;
  ctx.fillText(title, w * 0.5, h * 0.11, Math.round(w * 0.88));

  ctx.fillStyle = "#faf6ec";
  ctx.fillRect(0, h * 0.22, w, h * 0.2);
  ctx.fillStyle = hdrHex;
  ctx.font = `900 ${Math.round(w * (title.length > 11 ? 0.1 : 0.13))}px sans-serif`;
  ctx.fillText(title, w * 0.5, h * 0.325, Math.round(w * 0.9));
  ctx.fillStyle = "#334155";
  ctx.font = `bold ${Math.round(w * 0.05)}px sans-serif`;
  ctx.fillText(sublabel, w * 0.5, h * 0.39, Math.round(w * 0.9));

  // Clean stylized fill graphic bars
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.fillRect(w * 0.16, h * 0.5, w * 0.68, h * 0.22);
  const ratio = deriveRatioFromItems(spec.propItems, spec.propMetric, 0.72);
  ctx.fillStyle = accent;
  ctx.fillRect(w * 0.18, h * (0.7 - 0.18 * ratio), w * 0.64, h * (0.18 * ratio));

  // Bottom metric badge
  ctx.fillStyle = pillHex;
  ctx.fillRect(w * 0.09, h * 0.81, w * 0.82, h * 0.13);
  ctx.strokeStyle = "#fde68a";
  ctx.lineWidth = 4;
  ctx.strokeRect(w * 0.09, h * 0.81, w * 0.82, h * 0.13);
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${Math.round(w * 0.08)}px sans-serif`;
  ctx.fillText(metric, w * 0.5, h * 0.9, Math.round(w * 0.74));
  ctx.textAlign = "left";
}

export function drawDynamicNameplateCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: DynamicPropSpec
): void {
  const title = cleanPropText(spec.propTitle || "RECURRING LOCK", 18).toUpperCase();
  const sublabel = cleanPropText(spec.propSublabel || "", 24).toUpperCase();

  const gr = ctx.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, "#d7a94e");
  gr.addColorStop(0.5, "#f0cf7b");
  gr.addColorStop(1, "#a97c2d");
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = "#4b3511";
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  const maxTextW = Math.round(w * 0.84);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#1b1409";
  if (sublabel) {
    ctx.font = `800 ${Math.round(h * (title.length > 13 ? 0.24 : 0.31))}px sans-serif`;
    ctx.fillText(title, w * 0.5, h * 0.41, maxTextW);
    ctx.font = `700 ${Math.round(h * 0.16)}px monospace`;
    ctx.fillStyle = "#3f2c0d";
    ctx.fillText(sublabel, w * 0.5, h * 0.72, maxTextW);
  } else {
    ctx.font = `800 ${Math.round(h * (title.length > 12 ? 0.28 : 0.35))}px sans-serif`;
    ctx.fillText(title, w * 0.5, h * 0.51, maxTextW);
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}

export function drawDynamicTickerCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: DynamicPropSpec
): void {
  const title = cleanPropText(spec.propTitle || "MARKET INDEX", 18).toUpperCase();
  const metric = cleanPropText(spec.propMetric || "+0.0%", 14).toUpperCase();
  const sublabel = cleanPropText(spec.propSublabel || "LIVE TAPE", 24).toUpperCase();
  const accent = accentOr(spec, "#10b981");
  const rng = mulberry32(spec.seed ?? 707);

  ctx.fillStyle = "#06111c";
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal grid
  ctx.strokeStyle = "rgba(56,189,248,0.14)";
  ctx.lineWidth = 1.5;
  for (let y = h * 0.22; y < h * 0.85; y += h * 0.12) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  ctx.fillStyle = "#94a3b8";
  ctx.font = `700 ${Math.round(h * 0.068)}px monospace`;
  ctx.fillText(title, w * 0.06, h * 0.13, Math.round(w * 0.88));

  ctx.fillStyle = accent;
  ctx.font = `900 ${Math.round(h * 0.15)}px sans-serif`;
  ctx.fillText(metric, w * 0.06, h * 0.32, Math.round(w * 0.88));

  // Bars from propItems or deterministic sparkline
  const itemVals = (spec.propItems ?? []).map((it) => ({
    n: parseLeadingNumber(it.value) ?? 50,
    hi: Boolean(it.highlight),
  }));
  const count = itemVals.length >= 2 ? itemVals.length : 12;
  const maxVal = itemVals.length >= 2 ? Math.max(...itemVals.map((x) => x.n), 1) : 100;
  const pad = w * 0.06;
  const gap = w * 0.02;
  const bw = (w - pad * 2 - gap * (count - 1)) / count;
  const baseBottom = h * 0.8;
  const maxBarH = h * 0.38;

  for (let i = 0; i < count; i++) {
    const val = itemVals.length >= 2 ? itemVals[i].n / maxVal : 0.25 + rng() * 0.72;
    const isHi = itemVals.length >= 2 ? itemVals[i].hi : i === count - 1;
    const bh = Math.max(8, val * maxBarH);
    ctx.fillStyle = isHi ? accent : i % 3 === 0 ? "#ef4444" : "#38bdf8";
    ctx.fillRect(pad + i * (bw + gap), baseBottom - bh, bw, bh);
  }

  ctx.fillStyle = "#e2e8f0";
  ctx.font = `700 ${Math.round(h * 0.056)}px monospace`;
  ctx.fillText(sublabel, w * 0.06, h * 0.92, Math.round(w * 0.88));
}

export function drawDynamicDossierCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: DynamicPropSpec
): void {
  const title = cleanPropText(spec.propTitle || "OFFICIAL FILING", 20).toUpperCase();
  const sublabel = cleanPropText(spec.propSublabel || "PUBLIC RECORD", 26).toUpperCase();
  const stamp = cleanPropText(spec.propMetric || "VERIFIED", 14).toUpperCase();
  const rows =
    spec.propItems && spec.propItems.length > 0
      ? spec.propItems.slice(0, 4)
      : [{ label: "KEY CLAUSE", value: stamp, highlight: true }];

  ctx.fillStyle = "#f4efe2";
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "#111827";
  ctx.fillRect(0, 0, w, h * 0.14);
  ctx.fillStyle = "#ffe14d";
  ctx.font = `900 ${Math.round(w * 0.068)}px sans-serif`;
  ctx.fillText(title, w * 0.06, h * 0.092, Math.round(w * 0.88));

  ctx.fillStyle = "#475569";
  ctx.font = `700 ${Math.round(w * 0.04)}px monospace`;
  ctx.fillText(sublabel, w * 0.06, h * 0.21, Math.round(w * 0.88));

  let y = h * 0.31;
  const step = h * 0.13;
  for (const row of rows) {
    if (row.highlight) {
      ctx.fillStyle = "rgba(255, 225, 77, 0.72)";
      ctx.fillRect(w * 0.04, y - step * 0.56, w * 0.92, step * 0.8);
    }
    ctx.textAlign = "left";
    ctx.fillStyle = "#0f172a";
    ctx.font = `${row.highlight ? "900" : "700"} ${Math.round(w * 0.046)}px serif`;
    ctx.fillText(cleanPropText(row.label, 20), w * 0.06, y, Math.round(w * 0.56));
    ctx.textAlign = "right";
    ctx.fillStyle = row.highlight ? "#b91c1c" : "#1e293b";
    ctx.font = `900 ${Math.round(w * 0.048)}px monospace`;
    ctx.fillText(cleanPropText(row.value, 14), w * 0.94, y, Math.round(w * 0.3));
    y += step;
  }

  // Red ink stamp box
  ctx.save();
  ctx.translate(w * 0.72, h * 0.86);
  ctx.rotate(-0.14);
  ctx.strokeStyle = "#dc2626";
  ctx.lineWidth = 5;
  ctx.strokeRect(-w * 0.2, -h * 0.05, w * 0.4, h * 0.1);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#dc2626";
  ctx.font = `900 ${Math.round(w * 0.052)}px sans-serif`;
  ctx.fillText(stamp, 0, 0, Math.round(w * 0.35));
  ctx.restore();
  ctx.textAlign = "left";
}

export function drawDynamicCardCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: DynamicPropSpec
): void {
  const variant = cleanPropText(spec.propVariant || "debit", 24).toLowerCase();
  const title = cleanPropText(
    spec.propTitle ||
      (variant === "hotel_key"
        ? "ROOM KEY"
        : variant === "boarding_pass"
          ? "BOARDING PASS"
          : variant === "transit"
            ? "TRANSIT PASS"
            : "MEMBER CARD"),
    18
  ).toUpperCase();
  const sublabel = cleanPropText(spec.propSublabel || "ACTIVE", 20).toUpperCase();
  const accent = accentOr(spec, "#FFE14D");
  const rng = mulberry32(spec.seed ?? 404);

  const gr = ctx.createLinearGradient(0, 0, w, h);
  if (variant === "hotel_key") {
    gr.addColorStop(0, "#1c3b3a");
    gr.addColorStop(1, "#0d1f21");
  } else if (variant === "boarding_pass") {
    gr.addColorStop(0, "#1d4ed8");
    gr.addColorStop(1, "#0f172a");
  } else if (variant === "transit") {
    gr.addColorStop(0, "#b45309");
    gr.addColorStop(1, "#1c1917");
  } else {
    gr.addColorStop(0, "#141b26");
    gr.addColorStop(0.5, "#27344d");
    gr.addColorStop(1, "#0e141e");
  }
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = accent;
  ctx.fillRect(0, h - Math.round(h * 0.08), w, Math.round(h * 0.03));

  ctx.fillStyle = "#e2e8f0";
  ctx.font = `700 ${Math.round(h * 0.065)}px sans-serif`;
  ctx.fillText(title, w * 0.07, h * 0.17, Math.round(w * 0.86));

  const d1 = 1000 + Math.floor(rng() * 8999);
  const d2 = 1000 + Math.floor(rng() * 8999);
  ctx.font = `700 ${Math.round(h * 0.082)}px monospace`;
  ctx.fillText(`${d1}  ****  ****  ${d2}`, w * 0.07, h * 0.7, Math.round(w * 0.86));

  ctx.fillStyle = "#94a3b8";
  ctx.font = `700 ${Math.round(h * 0.052)}px sans-serif`;
  ctx.fillText(sublabel, w * 0.07, h * 0.84, Math.round(w * 0.86));
}
