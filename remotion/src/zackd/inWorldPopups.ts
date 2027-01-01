import * as THREE from "three";
import { cleanPropText, getCachedPropTexture } from "./propCanvas";
import { clamp, lerp } from "./studioCore";
import type { WorldPopupKind, WorldPopupSpec, WorldPopupTone } from "./types";

export interface InWorldPopupUpdateState {
  readonly time: number;
  readonly localProgress: number;
  readonly payoff: number;
  readonly accentColor: string;
  readonly cameraQuat: THREE.Quaternion;
  readonly anchorPos: THREE.Vector3;
  readonly popups: readonly WorldPopupSpec[];
}

export interface InWorldPopupHandle {
  readonly root: THREE.Group;
  readonly update: (state: InWorldPopupUpdateState) => void;
}

const MAX_POPUPS = 3;
const STAGGER_STARTS: readonly number[] = [0.08, 0.34, 0.62];

const TONE_COLORS: Readonly<Record<WorldPopupTone, string>> = {
  cash: "#22c55e",
  alert: "#ef4444",
  info: "#38bdf8",
  neutral: "#ffe14d",
};

const TONE_BG: Readonly<Record<WorldPopupTone, string>> = {
  cash: "rgba(6, 28, 16, 0.90)",
  alert: "rgba(38, 10, 14, 0.92)",
  info: "rgba(8, 22, 42, 0.90)",
  neutral: "rgba(20, 22, 34, 0.92)",
};

const LAYOUT_OFFSETS: Readonly<Record<number, readonly [number, number, number][]>> = {
  1: [[0.0, 0.36, 0.10]],
  2: [
    [-0.17, 0.28, 0.10],
    [0.17, 0.48, 0.06],
  ],
  3: [
    [-0.16, 0.18, 0.10],
    [0.16, 0.37, 0.08],
    [0.0, 0.56, 0.06],
  ],
};

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawBadgeIcon(
  ctx: CanvasRenderingContext2D,
  kind: WorldPopupKind,
  cx: number,
  cy: number,
  toneColor: string
): void {
  const r = 34;
  ctx.save();
  if (kind === "check") {
    ctx.fillStyle = "#22c55e";
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx - 16, cy + 2);
    ctx.lineTo(cx - 4, cy + 14);
    ctx.lineTo(cx + 18, cy - 12);
    ctx.stroke();
  } else if (kind === "cross") {
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx - 14, cy - 14);
    ctx.lineTo(cx + 14, cy + 14);
    ctx.moveTo(cx + 14, cy - 14);
    ctx.lineTo(cx - 14, cy + 14);
    ctx.stroke();
  } else if (kind === "arrow_up" || kind === "arrow_down") {
    ctx.fillStyle = toneColor;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#081018";
    const dir = kind === "arrow_up" ? -1 : 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy + dir * 20);
    ctx.lineTo(cx + 16, cy - dir * 2);
    ctx.lineTo(cx + 6, cy - dir * 2);
    ctx.lineTo(cx + 6, cy - dir * 18);
    ctx.lineTo(cx - 6, cy - dir * 18);
    ctx.lineTo(cx - 6, cy - dir * 2);
    ctx.lineTo(cx - 16, cy - dir * 2);
    ctx.closePath();
    ctx.fill();
  } else {
    // "pill": clean glowing status dot emblem
    ctx.fillStyle = toneColor;
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.65)";
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  ctx.restore();
}

function getPopupTexture(spec: WorldPopupSpec, fallbackAccent: string): THREE.CanvasTexture {
  const tone: WorldPopupTone = spec.tone ?? "neutral";
  const kind: WorldPopupKind = spec.kind ?? "pill";
  const text = cleanPropText(spec.text, 22).toUpperCase();
  const subtext = cleanPropText(spec.subtext ?? "", 26).toUpperCase();
  const toneColor = TONE_COLORS[tone] ?? fallbackAccent;
  const bg = TONE_BG[tone] ?? "rgba(18, 22, 34, 0.92)";
  const key = `wp_${tone}_${kind}_${text}_${subtext}_${toneColor}`;

  return getCachedPropTexture(key, 512, 160, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);

    // Subtle crisp outer glow border + dark glass capsule
    const pad = 14;
    const bw = w - pad * 2;
    const bh = h - pad * 2;
    ctx.save();
    ctx.shadowColor = toneColor;
    ctx.shadowBlur = 18;
    drawRoundRect(ctx, pad, pad, bw, bh, bh * 0.44);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.restore();

    drawRoundRect(ctx, pad, pad, bw, bh, bh * 0.44);
    ctx.strokeStyle = toneColor;
    ctx.lineWidth = 6;
    ctx.stroke();

    // Left vector badge icon
    const iconCenterX = kind === "pill" ? pad + 44 : pad + 56;
    drawBadgeIcon(ctx, kind, iconCenterX, h * 0.5, toneColor);

    const textX = kind === "pill" ? pad + 82 : pad + 108;
    const maxTextW = Math.max(80, w - pad - 28 - textX);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    if (subtext) {
      ctx.fillStyle = "#ffffff";
      ctx.font = `900 ${text.length > 11 ? 42 : 52}px sans-serif`;
      ctx.fillText(text, textX, h * 0.40, maxTextW);

      ctx.fillStyle = toneColor;
      ctx.font = "800 28px monospace";
      ctx.fillText(subtext, textX, h * 0.72, maxTextW);
    } else {
      ctx.fillStyle = "#ffffff";
      ctx.font = `900 ${text.length > 12 ? 46 : 58}px sans-serif`;
      ctx.fillText(text, textX, h * 0.52, maxTextW);
    }
  });
}

interface PopupSlot {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.MeshBasicMaterial;
  lastKey: string;
}

export function createInWorldPopupGroup(): InWorldPopupHandle {
  const root = new THREE.Group();
  root.name = "inWorldPopupsGroup";
  root.renderOrder = 25;

  // Compact portrait-safe badge quad (~3.09:1 matching 512x160 sharp canvas text)
  const quadGeo = new THREE.PlaneGeometry(0.50, 0.162);
  const slots: PopupSlot[] = [];

  for (let i = 0; i < MAX_POPUPS; i++) {
    const mat = new THREE.MeshBasicMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      opacity: 1,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(quadGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 25 + i;
    root.add(mesh);
    slots.push({ mesh, mat, lastKey: "" });
  }

  const update = (state: InWorldPopupUpdateState): void => {
    const list = state.popups.slice(0, MAX_POPUPS);
    const count = list.length;
    const offsets = LAYOUT_OFFSETS[count] ?? LAYOUT_OFFSETS[3];
    const lp = clamp(state.localProgress);
    const accent = /^#[0-9a-fA-F]{6}$/.test(state.accentColor)
      ? state.accentColor
      : "#ffe14d";

    for (let i = 0; i < MAX_POPUPS; i++) {
      const slot = slots[i];
      if (i >= count) {
        slot.mesh.visible = false;
        continue;
      }

      const spec = list[i];
      const safeText = cleanPropText(spec.text, 22);
      if (!safeText) {
        slot.mesh.visible = false;
        continue;
      }

      const key = `${spec.tone ?? "neutral"}|${spec.kind ?? "pill"}|${safeText}|${spec.subtext ?? ""}|${accent}`;
      if (key !== slot.lastKey) {
        slot.lastKey = key;
        slot.mat.map = getPopupTexture(spec, accent);
        slot.mat.needsUpdate = true;
      }

      // Staggered spring pop-in at 0.08 / 0.34 / 0.62
      const start = STAGGER_STARTS[i] ?? 0.62;
      const u = clamp((lp - start) / 0.22);
      if (u <= 0.001) {
        slot.mesh.visible = false;
        continue;
      }

      // Subtle damped overshoot spring
      const inv = 1 - u;
      const spring = 1 - Math.cos(u * Math.PI * 2.15) * inv * inv * 0.55;
      const scale = Math.max(0.01, spring * lerp(0.88, 1.04, clamp(state.payoff)));

      const [ox, oy, oz] = offsets[i];
      const hoverY = Math.sin(state.time * 2.2 + i * 1.4) * 0.022;

      slot.mesh.visible = true;
      slot.mesh.position.set(
        state.anchorPos.x + ox,
        state.anchorPos.y + oy + hoverY,
        state.anchorPos.z + oz
      );
      slot.mesh.quaternion.copy(state.cameraQuat);
      slot.mesh.scale.setScalar(scale);
      slot.mat.opacity = clamp(u * 2.4);
    }
  };

  return { root, update };
}
