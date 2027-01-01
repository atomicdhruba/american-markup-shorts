import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { EnvironmentId, LightingMood } from "./types";

export const UP = new THREE.Vector3(0, 1, 0);

export const clamp = (x: number, a = 0, b = 1): number =>
  Math.min(b, Math.max(a, x));

export const lerp = (a: number, b: number, k: number): number =>
  a + (b - a) * k;

export const sstep = (a: number, b: number, x: number): number => {
  const k = clamp((x - a) / Math.max(1e-6, b - a));
  return k * k * (3 - 2 * k);
};

export const easeIO = (k: number): number => {
  const c = clamp(k);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
};

export const easeOut = (k: number): number => 1 - Math.pow(1 - clamp(k), 3);

export const easeIn = (k: number): number => Math.pow(clamp(k), 2);

export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SOFTWARE_GL_RE = /swiftshader|llvmpipe|softpipe|software|subzero/i;
let cachedSoftwareWebGL: boolean | null = null;

/**
 * Probes WebGL renderer strings on a 1x1 offscreen canvas so the real canvas's
 * context attributes (e.g., `antialias: true` on hardware GPUs) are never locked.
 */
export function detectSoftwareWebGL(canvas?: HTMLCanvasElement): boolean {
  if (cachedSoftwareWebGL !== null) {
    return cachedSoftwareWebGL;
  }
  void canvas;
  try {
    const probe = document.createElement("canvas");
    probe.width = 1;
    probe.height = 1;
    const gl =
      (probe.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) as WebGL2RenderingContext | null) ||
      (probe.getContext("webgl", { failIfMajorPerformanceCaveat: false }) as WebGLRenderingContext | null) ||
      (probe.getContext("experimental-webgl") as WebGLRenderingContext | null);
    if (!gl) {
      cachedSoftwareWebGL = false;
      return false;
    }
    const parts: string[] = [];
    try {
      const rendererStr = gl.getParameter(gl.RENDERER);
      if (typeof rendererStr === "string") {
        parts.push(rendererStr);
      }
    } catch {
      // Ignore probe error
    }
    try {
      const vendorStr = gl.getParameter(gl.VENDOR);
      if (typeof vendorStr === "string") {
        parts.push(vendorStr);
      }
    } catch {
      // Ignore probe error
    }
    try {
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      if (dbg) {
        const unmaskedRenderer = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
        if (typeof unmaskedRenderer === "string") {
          parts.push(unmaskedRenderer);
        }
        const unmaskedVendor = gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL);
        if (typeof unmaskedVendor === "string") {
          parts.push(unmaskedVendor);
        }
      }
    } catch {
      // Ignore probe error
    }
    try {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      // Ignore context cleanup error
    }
    cachedSoftwareWebGL = SOFTWARE_GL_RE.test(parts.join(" | "));
    return cachedSoftwareWebGL;
  } catch {
    cachedSoftwareWebGL = false;
    return false;
  }
}

export function createCanvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
  srgb = true,
  repeat: readonly [number, number] = [1, 1]
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    draw(ctx, w, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = detectSoftwareWebGL() ? 1 : 4;
  tex.needsUpdate = true;
  return tex;
}

function createProceduralStudioEnvTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    // High-contrast HDRI-style architectural sky dome + crisp studio softbox horizon for PMREM specular glints
    const base = ctx.createLinearGradient(0, 0, 0, 256);
    base.addColorStop(0.0, "#f8fbff");
    base.addColorStop(0.24, "#bdd6f2");
    base.addColorStop(0.47, "#647a96");
    base.addColorStop(0.50, "#e6edf7"); // Crisp specular skyline horizon break
    base.addColorStop(0.54, "#3b4c63");
    base.addColorStop(0.82, "#1f2937");
    base.addColorStop(1.0, "#111827");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 512, 256);

    // Crisp overhead architectural skylight softbox strip (creates sharp rectangular reflections on glass/metal)
    ctx.fillStyle = "rgba(255, 252, 244, 0.96)";
    ctx.fillRect(110, 20, 290, 28);
    ctx.fillStyle = "rgba(255, 244, 214, 0.55)";
    ctx.fillRect(88, 14, 336, 44);

    // Warm key softbox panel (right-front specular reflection on brass, gold coins & lacquered trim)
    const warmSide = ctx.createRadialGradient(388, 96, 8, 388, 96, 92);
    warmSide.addColorStop(0.0, "rgba(255, 236, 178, 0.98)");
    warmSide.addColorStop(0.38, "rgba(251, 191, 92, 0.62)");
    warmSide.addColorStop(1.0, "rgba(245, 158, 11, 0.0)");
    ctx.fillStyle = warmSide;
    ctx.fillRect(280, 0, 232, 190);
    ctx.fillStyle = "rgba(255, 245, 218, 0.86)";
    ctx.fillRect(362, 68, 52, 46);

    // Cool sky/cyan left rim softbox panel (edge separation on steel & dark housings)
    const coolSide = ctx.createRadialGradient(92, 92, 8, 92, 92, 96);
    coolSide.addColorStop(0.0, "rgba(186, 240, 255, 0.96)");
    coolSide.addColorStop(0.42, "rgba(76, 201, 240, 0.56)");
    coolSide.addColorStop(1.0, "rgba(56, 189, 248, 0.0)");
    ctx.fillStyle = coolSide;
    ctx.fillRect(0, 0, 210, 190);
    ctx.fillStyle = "rgba(224, 246, 255, 0.82)";
    ctx.fillRect(72, 66, 44, 42);

    // Bright horizon rim specular band
    ctx.fillStyle = "rgba(255, 250, 240, 0.58)";
    ctx.fillRect(0, 123, 512, 6);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return tex;
}

let cachedGlowTexture: THREE.CanvasTexture | null = null;

/**
 * Shared 64x64 additive radial falloff sprite texture for practical room lamp/LED halos (zero per-frame cost).
 */
export function getRadialGlowTexture(): THREE.CanvasTexture {
  if (cachedGlowTexture) {
    return cachedGlowTexture;
  }
  cachedGlowTexture = createCanvasTex(64, 64, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, w * 0.48);
    g.addColorStop(0.0, "rgba(255, 255, 255, 1.0)");
    g.addColorStop(0.24, "rgba(255, 255, 255, 0.62)");
    g.addColorStop(0.58, "rgba(255, 255, 255, 0.16)");
    g.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
  cachedGlowTexture.wrapS = THREE.ClampToEdgeWrapping;
  cachedGlowTexture.wrapT = THREE.ClampToEdgeWrapping;
  return cachedGlowTexture;
}

export interface StudioAtmosphereHandle {
  readonly points: THREE.Points;
  readonly update: (time: number, accentHex: string) => void;
}

/**
 * Lightweight floating light-cone dust motes for living camera parallax across depth planes.
 */
export function createStudioAtmosphere(seed = 909): StudioAtmosphereHandle {
  const count = 22;
  const rng = mulberry32(seed);
  const basePos = new Float32Array(count * 3);
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const x = (rng() - 0.5) * 4.8;
    const y = 0.28 + rng() * 2.15;
    const z = -3.1 + rng() * 3.8;
    basePos[i * 3] = x;
    basePos[i * 3 + 1] = y;
    basePos[i * 3 + 2] = z;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    phases[i] = rng() * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  geo.setAttribute("position", posAttr);

  const mat = new THREE.PointsMaterial({
    color: 0xe2f2ff,
    map: getRadialGlowTexture(),
    size: 0.068,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const points = new THREE.Points(geo, mat);
  points.name = "studioAtmosphereMotes";
  points.frustumCulled = false;

  const baseWhite = new THREE.Color(0xf8fafc);
  const tmpTint = new THREE.Color();

  const update = (time: number, accentHex: string) => {
    for (let i = 0; i < count; i++) {
      const ph = phases[i];
      positions[i * 3] = basePos[i * 3] + Math.sin(time * 0.42 + ph) * 0.14;
      positions[i * 3 + 1] = basePos[i * 3 + 1] + Math.cos(time * 0.55 + ph * 1.3) * 0.1;
      positions[i * 3 + 2] = basePos[i * 3 + 2] + Math.sin(time * 0.33 + ph * 0.7) * 0.09;
    }
    posAttr.needsUpdate = true;
    if (/^#[0-9A-Fa-f]{6}$/.test(accentHex)) {
      tmpTint.set(accentHex).lerp(baseWhite, 0.72);
      mat.color.copy(tmpTint);
    }
  };

  return { points, update };
}

export interface EnvironmentLightingPreset {
  readonly id: EnvironmentId;
  readonly skyTopHex: string;
  readonly skyBottomHex: string;
  readonly skyAccentHex: string;
  readonly fogHex: number;
  readonly fogNear: number;
  readonly fogFar: number;
  readonly keyHex: number;
  readonly keyIntensity: number;
  readonly keyPos: readonly [number, number, number];
  readonly fillHex: number;
  readonly fillIntensity: number;
  readonly fillPos: readonly [number, number, number];
  readonly rimHex: number;
  readonly rimIntensity: number;
  readonly rimPos: readonly [number, number, number];
  readonly hemiSkyHex: number;
  readonly hemiGroundHex: number;
  readonly hemiIntensity: number;
  readonly exposure: number;
  readonly envIntensity: number;
}

const ENVIRONMENT_LIGHTING_PRESETS: Record<EnvironmentId, EnvironmentLightingPreset> = {
  retail_checkout: {
    id: "retail_checkout",
    skyTopHex: "#3c4b63",
    skyBottomHex: "#243044",
    skyAccentHex: "#5f799e",
    fogHex: 0x2b384d,
    fogNear: 11,
    fogFar: 28,
    keyHex: 0xfff0db,
    keyIntensity: 2.55,
    keyPos: [-5, 9, 6],
    fillHex: 0xa6c4e3,
    fillIntensity: 0.72,
    fillPos: [6, 4.5, 5],
    rimHex: 0x67d2f5,
    rimIntensity: 1.35,
    rimPos: [4, 6, -8],
    hemiSkyHex: 0xc2d8f0,
    hemiGroundHex: 0x453930,
    hemiIntensity: 0.88,
    exposure: 1.1,
    envIntensity: 0.56,
  },
  grocery_aisle: {
    id: "grocery_aisle",
    skyTopHex: "#46586e",
    skyBottomHex: "#283647",
    skyAccentHex: "#6987a8",
    fogHex: 0x324256,
    fogNear: 11,
    fogFar: 29,
    keyHex: 0xfff8ef,
    keyIntensity: 2.45,
    keyPos: [0, 10, 5],
    fillHex: 0xb8d4ed,
    fillIntensity: 0.78,
    fillPos: [6, 4.5, 5],
    rimHex: 0xffe67a,
    rimIntensity: 1.2,
    rimPos: [5, 5, -7],
    hemiSkyHex: 0xd4e5f7,
    hemiGroundHex: 0x48525e,
    hemiIntensity: 0.96,
    exposure: 1.1,
    envIntensity: 0.58,
  },
  bank_vault_desk: {
    id: "bank_vault_desk",
    skyTopHex: "#1f3b5c",
    skyBottomHex: "#142336",
    skyAccentHex: "#3e6287",
    fogHex: 0x1f334b,
    fogNear: 10.5,
    fogFar: 26,
    keyHex: 0xffe1ad,
    keyIntensity: 2.75,
    keyPos: [-6, 8, 5],
    fillHex: 0x8fb0d4,
    fillIntensity: 0.62,
    fillPos: [6, 3.8, 5],
    rimHex: 0xf6b03d,
    rimIntensity: 1.38,
    rimPos: [4, 6, -8],
    hemiSkyHex: 0x99b8d9,
    hemiGroundHex: 0x362c22,
    hemiIntensity: 0.78,
    exposure: 1.12,
    envIntensity: 0.52,
  },
  datacenter_aisle: {
    id: "datacenter_aisle",
    skyTopHex: "#1e334f",
    skyBottomHex: "#0f1d33",
    skyAccentHex: "#2e5e8c",
    fogHex: 0x172840,
    fogNear: 10.5,
    fogFar: 28,
    keyHex: 0xe6f0ff,
    keyIntensity: 2.38,
    keyPos: [-4, 9, 6],
    fillHex: 0x67caf7,
    fillIntensity: 0.68,
    fillPos: [6, 4.2, 5],
    rimHex: 0x22d3ee,
    rimIntensity: 1.5,
    rimPos: [5, 5, -7],
    hemiSkyHex: 0x7ac7f8,
    hemiGroundHex: 0x1f2d40,
    hemiIntensity: 0.78,
    exposure: 1.1,
    envIntensity: 0.56,
  },
  subscription_office: {
    id: "subscription_office",
    skyTopHex: "#3b322a",
    skyBottomHex: "#241e1a",
    skyAccentHex: "#695543",
    fogHex: 0x2f2822,
    fogNear: 10.5,
    fogFar: 27,
    keyHex: 0xffecd6,
    keyIntensity: 2.5,
    keyPos: [-5, 8.5, 6],
    fillHex: 0xa3bad4,
    fillIntensity: 0.7,
    fillPos: [6, 4.2, 5],
    rimHex: 0xff8a65,
    rimIntensity: 1.25,
    rimPos: [4, 6, -8],
    hemiSkyHex: 0xd6c7b6,
    hemiGroundHex: 0x3b3129,
    hemiIntensity: 0.86,
    exposure: 1.1,
    envIntensity: 0.54,
  },
  warehouse_scale_bay: {
    id: "warehouse_scale_bay",
    skyTopHex: "#443b32",
    skyBottomHex: "#29231d",
    skyAccentHex: "#6e5c47",
    fogHex: 0x342d26,
    fogNear: 10.5,
    fogFar: 27,
    keyHex: 0xffe4b8,
    keyIntensity: 2.65,
    keyPos: [-2.5, 11, 5],
    fillHex: 0xa6b4c7,
    fillIntensity: 0.66,
    fillPos: [6, 4.2, 5],
    rimHex: 0xffe36e,
    rimIntensity: 1.3,
    rimPos: [5, 5, -8],
    hemiSkyHex: 0xc4cdd9,
    hemiGroundHex: 0x3d352c,
    hemiIntensity: 0.84,
    exposure: 1.1,
    envIntensity: 0.52,
  },
  trading_floor_wall: {
    id: "trading_floor_wall",
    skyTopHex: "#1c3542",
    skyBottomHex: "#0e1f29",
    skyAccentHex: "#27636e",
    fogHex: 0x152a35,
    fogNear: 10.5,
    fogFar: 28,
    keyHex: 0xe6f5ff,
    keyIntensity: 2.4,
    keyPos: [-4, 9, 6],
    fillHex: 0x34d399,
    fillIntensity: 0.64,
    fillPos: [6, 4.2, 5],
    rimHex: 0x38bdf8,
    rimIntensity: 1.5,
    rimPos: [5, 6, -8],
    hemiSkyHex: 0x7dd3fc,
    hemiGroundHex: 0x1a2e38,
    hemiIntensity: 0.8,
    exposure: 1.1,
    envIntensity: 0.56,
  },
  airport_gate_desk: {
    id: "airport_gate_desk",
    skyTopHex: "#3b6ea5",
    skyBottomHex: "#244263",
    skyAccentHex: "#7db2e3",
    fogHex: 0x345c87,
    fogNear: 12,
    fogFar: 32,
    keyHex: 0xf7fbff,
    keyIntensity: 2.6,
    keyPos: [-3, 11, 6],
    fillHex: 0xbfdbfe,
    fillIntensity: 0.86,
    fillPos: [6, 5, 5],
    rimHex: 0xfef08a,
    rimIntensity: 1.15,
    rimPos: [4, 7, -8],
    hemiSkyHex: 0xdbeafe,
    hemiGroundHex: 0x3c4d63,
    hemiIntensity: 1.08,
    exposure: 1.12,
    envIntensity: 0.62,
  },
  clinic_pharmacy_counter: {
    id: "clinic_pharmacy_counter",
    skyTopHex: "#cbd5e1",
    skyBottomHex: "#475569",
    skyAccentHex: "#e2e8f0",
    fogHex: 0x64748b,
    fogNear: 12,
    fogFar: 30,
    keyHex: 0xfaffff,
    keyIntensity: 2.55,
    keyPos: [-2, 10, 6],
    fillHex: 0xcffafe,
    fillIntensity: 0.88,
    fillPos: [6, 5, 5],
    rimHex: 0x38bdf8,
    rimIntensity: 1.15,
    rimPos: [4, 6, -8],
    hemiSkyHex: 0xf1f5f9,
    hemiGroundHex: 0x475569,
    hemiIntensity: 1.12,
    exposure: 1.08,
    envIntensity: 0.64,
  },
  port_customs_dock: {
    id: "port_customs_dock",
    skyTopHex: "#3f4b59",
    skyBottomHex: "#242c36",
    skyAccentHex: "#6e5d48",
    fogHex: 0x323d4a,
    fogNear: 11,
    fogFar: 30,
    keyHex: 0xffdca3,
    keyIntensity: 2.6,
    keyPos: [-5, 10, 5],
    fillHex: 0xa4b7cc,
    fillIntensity: 0.68,
    fillPos: [6, 4.2, 5],
    rimHex: 0xfbbf24,
    rimIntensity: 1.35,
    rimPos: [5, 5, -8],
    hemiSkyHex: 0xbfd0e3,
    hemiGroundHex: 0x38342e,
    hemiIntensity: 0.84,
    exposure: 1.1,
    envIntensity: 0.54,
  },
  treasury_audit_room: {
    id: "treasury_audit_room",
    skyTopHex: "#343b36",
    skyBottomHex: "#1d2420",
    skyAccentHex: "#3e6958",
    fogHex: 0x28302b,
    fogNear: 10.5,
    fogFar: 27,
    keyHex: 0xffe6bd,
    keyIntensity: 2.62,
    keyPos: [-5, 8.5, 5.5],
    fillHex: 0x7ac7ad,
    fillIntensity: 0.66,
    fillPos: [6, 3.8, 4.5],
    rimHex: 0xf7ca72,
    rimIntensity: 1.3,
    rimPos: [4, 6, -8],
    hemiSkyHex: 0xa8cbbd,
    hemiGroundHex: 0x3b2c20,
    hemiIntensity: 0.82,
    exposure: 1.1,
    envIntensity: 0.54,
  },
  suburban_street_plot: {
    id: "suburban_street_plot",
    skyTopHex: "#3b6ea5",
    skyBottomHex: "#1f3d61",
    skyAccentHex: "#699ed1",
    fogHex: 0x2f5a8a,
    fogNear: 10,
    fogFar: 26,
    keyHex: 0xf0f6ff,
    keyIntensity: 2.55,
    keyPos: [-4.5, 9.5, 5.5],
    fillHex: 0x93c5fd,
    fillIntensity: 0.76,
    fillPos: [6, 4.5, 4.5],
    rimHex: 0xfcd34d,
    rimIntensity: 1.3,
    rimPos: [4.5, 5.8, -8],
    hemiSkyHex: 0xbfdbfe,
    hemiGroundHex: 0x303b4a,
    hemiIntensity: 0.94,
    exposure: 1.1,
    envIntensity: 0.58,
  },
};

export interface LightingMoodOverride {
  readonly skyTopHex: string;
  readonly skyBottomHex: string;
  readonly skyAccentHex: string;
  readonly fogHex: number;
  readonly keyHex: number;
  readonly keyIntensity: number;
  readonly fillHex: number;
  readonly fillIntensity: number;
  readonly rimHex: number;
  readonly rimIntensity: number;
  readonly hemiSkyHex: number;
  readonly hemiGroundHex: number;
  readonly hemiIntensity: number;
  readonly exposure: number;
  readonly envIntensity: number;
}

export const LIGHTING_MOOD_OVERRIDES: Record<LightingMood, LightingMoodOverride> = {
  warm_retail: {
    skyTopHex: "#3b322a",
    skyBottomHex: "#24201c",
    skyAccentHex: "#6e553e",
    fogHex: 0x2f2923,
    keyHex: 0xffecd6,
    keyIntensity: 2.55,
    fillHex: 0xa6c4e3,
    fillIntensity: 0.72,
    rimHex: 0xffc266,
    rimIntensity: 1.28,
    hemiSkyHex: 0xd1c4b2,
    hemiGroundHex: 0x42352a,
    hemiIntensity: 0.88,
    exposure: 1.1,
    envIntensity: 0.56,
  },
  cold_tech: {
    skyTopHex: "#1f3552",
    skyBottomHex: "#101e33",
    skyAccentHex: "#2e6499",
    fogHex: 0x182b44,
    keyHex: 0xe8f1ff,
    keyIntensity: 2.4,
    fillHex: 0x67caf7,
    fillIntensity: 0.68,
    rimHex: 0x22d3ee,
    rimIntensity: 1.52,
    hemiSkyHex: 0x8cc8f8,
    hemiGroundHex: 0x202e42,
    hemiIntensity: 0.82,
    exposure: 1.1,
    envIntensity: 0.56,
  },
  noir_vault: {
    skyTopHex: "#2c3a4f",
    skyBottomHex: "#161f2e",
    skyAccentHex: "#594528",
    fogHex: 0x1e2838,
    keyHex: 0xffd58f,
    keyIntensity: 2.85,
    fillHex: 0x7b93b5,
    fillIntensity: 0.56,
    rimHex: 0xf7b239,
    rimIntensity: 1.55,
    hemiSkyHex: 0x8ea4c4,
    hemiGroundHex: 0x2e251c,
    hemiIntensity: 0.68,
    exposure: 1.12,
    envIntensity: 0.48,
  },
  clinical_white: {
    skyTopHex: "#cbd5e1",
    skyBottomHex: "#475569",
    skyAccentHex: "#e2e8f0",
    fogHex: 0x64748b,
    keyHex: 0xfaffff,
    keyIntensity: 2.6,
    fillHex: 0xcffafe,
    fillIntensity: 0.9,
    rimHex: 0x38bdf8,
    rimIntensity: 1.18,
    hemiSkyHex: 0xf1f5f9,
    hemiGroundHex: 0x475569,
    hemiIntensity: 1.15,
    exposure: 1.09,
    envIntensity: 0.66,
  },
  market_neon: {
    skyTopHex: "#1b3a3e",
    skyBottomHex: "#0f2329",
    skyAccentHex: "#246e5d",
    fogHex: 0x163036,
    keyHex: 0xdffcf0,
    keyIntensity: 2.42,
    fillHex: 0x34d399,
    fillIntensity: 0.66,
    rimHex: 0xfbbf24,
    rimIntensity: 1.48,
    hemiSkyHex: 0x6ee7b7,
    hemiGroundHex: 0x1d302c,
    hemiIntensity: 0.8,
    exposure: 1.1,
    envIntensity: 0.56,
  },
  daylight_terminal: {
    skyTopHex: "#3b6ea5",
    skyBottomHex: "#234366",
    skyAccentHex: "#7db2e3",
    fogHex: 0x325e8c,
    keyHex: 0xfffaf0,
    keyIntensity: 2.62,
    fillHex: 0xbfdbfe,
    fillIntensity: 0.88,
    rimHex: 0x7dd3fc,
    rimIntensity: 1.15,
    hemiSkyHex: 0xe0eeff,
    hemiGroundHex: 0x3c4d63,
    hemiIntensity: 1.12,
    exposure: 1.12,
    envIntensity: 0.64,
  },
  amber_industrial: {
    skyTopHex: "#443a31",
    skyBottomHex: "#26201a",
    skyAccentHex: "#735a38",
    fogHex: 0x362d26,
    keyHex: 0xffd996,
    keyIntensity: 2.7,
    fillHex: 0xa4b4c9,
    fillIntensity: 0.62,
    rimHex: 0xffe46b,
    rimIntensity: 1.38,
    hemiSkyHex: 0xbfccd9,
    hemiGroundHex: 0x3d3328,
    hemiIntensity: 0.78,
    exposure: 1.11,
    envIntensity: 0.52,
  },
};

export function createEnvironmentLightingPreset(
  envId: EnvironmentId,
  lightingMood?: LightingMood | null
): EnvironmentLightingPreset {
  const base =
    ENVIRONMENT_LIGHTING_PRESETS[envId] ?? ENVIRONMENT_LIGHTING_PRESETS.retail_checkout;
  if (!lightingMood) {
    return base;
  }
  const ov = LIGHTING_MOOD_OVERRIDES[lightingMood];
  if (!ov) {
    return base;
  }
  return {
    ...base,
    ...ov,
  };
}

export function createMoodyBackdropTexture(
  topHex: string,
  bottomHex: string,
  accentHex?: string
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gr = ctx.createLinearGradient(0, 0, canvas.width * 0.4, canvas.height);
    gr.addColorStop(0, topHex);
    gr.addColorStop(0.58, bottomHex);
    gr.addColorStop(1, bottomHex);
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle soft key glow pool centered above the 3D hero stage
    if (accentHex) {
      const rad = ctx.createRadialGradient(
        canvas.width * 0.48,
        canvas.height * 0.42,
        12,
        canvas.width * 0.48,
        canvas.height * 0.42,
        canvas.width * 0.92
      );
      rad.addColorStop(0, `${accentHex}66`);
      rad.addColorStop(0.55, `${accentHex}1f`);
      rad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    // Subtle vertical vignette to ground bottom platform gently without crushing rooms dark
    const low = ctx.createLinearGradient(0, canvas.height * 0.72, 0, canvas.height);
    low.addColorStop(0, "rgba(0,0,0,0)");
    low.addColorStop(1, "rgba(0,0,0,0.22)");
    ctx.fillStyle = low;
    ctx.fillRect(0, canvas.height * 0.72, canvas.width, canvas.height * 0.28);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createStudioSkyTexture(
  variant: "hero" | "aftermath"
): THREE.CanvasTexture {
  // Crisp readable Zack D architectural studio backdrop
  return variant === "aftermath"
    ? createMoodyBackdropTexture("#3b6ea5", "#203b5c", "#6fa3d6")
    : createMoodyBackdropTexture("#3c4b63", "#243044", "#5f799e");
}

export function createRoundedBoxGeometry(
  w: number,
  h: number,
  d: number,
  radius = 0.08,
  bevel = 0.024
): THREE.BufferGeometry {
  const safeBevel = Math.min(bevel, w * 0.18, h * 0.18, d * 0.28);
  const innerW = Math.max(0.008, w - safeBevel * 2);
  const innerH = Math.max(0.008, h - safeBevel * 2);
  const r = Math.max(0.002, Math.min(radius, innerW * 0.48, innerH * 0.48));
  const hw = innerW / 2;
  const hh = innerH / 2;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const depth = Math.max(0.004, d - safeBevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: safeBevel > 0.001,
    bevelThickness: safeBevel,
    bevelSize: safeBevel,
    bevelSegments: 4,
    curveSegments: 10,
  });
  geo.center();

  // Normalize front/back UVs into [0,1]x[0,1] so procedural canvas maps wrap cleanly
  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  if (uv && pos && norm) {
    for (let i = 0; i < pos.count; i++) {
      const nz = Math.abs(norm.getZ(i));
      const ny = Math.abs(norm.getY(i));
      if (nz >= 0.5) {
        uv.setXY(i, pos.getX(i) / Math.max(1e-4, w) + 0.5, pos.getY(i) / Math.max(1e-4, h) + 0.5);
      } else if (ny >= 0.5) {
        uv.setXY(i, pos.getX(i) / Math.max(1e-4, w) + 0.5, pos.getZ(i) / Math.max(1e-4, d) + 0.5);
      } else {
        uv.setXY(i, pos.getZ(i) / Math.max(1e-4, d) + 0.5, pos.getY(i) / Math.max(1e-4, h) + 0.5);
      }
    }
    uv.needsUpdate = true;
  }
  geo.computeVertexNormals();
  return geo;
}

export interface CutawayClipController {
  readonly plane: THREE.Plane;
  readonly setProgress: (t: number) => void;
  readonly attachMaterial: (mat: THREE.Material) => void;
}

/**
 * Hardware-free WebGL clipping-plane cutaway helper (zero stencil cost on --gl=swangle).
 * `progress = 0` keeps shell closed at `max`; `progress = 1` slices open to `min`.
 */
export function createCutawayClipController(
  axis: "x" | "y" | "z" | THREE.Vector3,
  closedConstant: number,
  openConstant: number,
  rimMesh?: THREE.Object3D
): CutawayClipController {
  const normal =
    typeof axis === "string"
      ? axis === "x"
        ? new THREE.Vector3(-1, 0, 0)
        : axis === "y"
          ? new THREE.Vector3(0, -1, 0)
          : new THREE.Vector3(0, 0, -1)
      : axis.clone().normalize();

  const plane = new THREE.Plane(normal, closedConstant);
  const attachMaterial = (mat: THREE.Material) => {
    const existing = mat.clippingPlanes ? [...mat.clippingPlanes] : [];
    if (!existing.includes(plane)) {
      existing.push(plane);
    }
    mat.clippingPlanes = existing;
    mat.clipShadows = !detectSoftwareWebGL();
    mat.side = THREE.DoubleSide;
    mat.needsUpdate = true;
  };

  const setProgress = (t: number) => {
    const k = easeIO(clamp(t));
    const c = lerp(closedConstant, openConstant, k);
    plane.constant = c;
    if (rimMesh) {
      rimMesh.visible = k > 0.02 && k < 0.99;
      if (axis === "x") {
        rimMesh.position.x = c;
      } else if (axis === "y") {
        rimMesh.position.y = c;
      } else if (axis === "z") {
        rimMesh.position.z = c;
      } else {
        rimMesh.position.copy(normal).multiplyScalar(-c);
      }
    }
  };

  setProgress(0);
  return { plane, setProgress, attachMaterial };
}

export interface XrayShaderUniforms {
  uXray: { value: number };
  uTint: { value: THREE.Color };
  uRimColor: { value: THREE.Color };
  uOpacityFloor: { value: number };
  uRimStrength: { value: number };
}

export function applyXrayPhysicalShader(
  material: THREE.MeshPhysicalMaterial,
  options?: {
    tintHex?: number;
    rimHex?: number;
    opacityFloor?: number;
    rimStrength?: number;
    cacheKey?: string;
    initialXray?: number;
  }
): {
  uniforms: XrayShaderUniforms;
  setXray: (xray: number) => void;
} {
  // Refined charcoal-slate shell fallback (replaces milky frosted teal gelatin)
  const clampedOpacityFloor = Math.min(0.28, options?.opacityFloor ?? 0.24);
  const uniforms: XrayShaderUniforms = {
    uXray: { value: options?.initialXray ?? 0 },
    uTint: { value: new THREE.Color(options?.tintHex ?? 0x182232) },
    uRimColor: { value: new THREE.Color(options?.rimHex ?? 0x62a8d8) },
    uOpacityFloor: { value: clampedOpacityFloor },
    uRimStrength: { value: Math.min(0.65, options?.rimStrength ?? 0.52) },
  };
  const baseRoughness = material.roughness;
  const baseClearcoat = material.clearcoat;
  const baseEnv = material.envMapIntensity;
  const key = options?.cacheKey ?? `xray-slate-${options?.tintHex ?? 0}-${options?.rimHex ?? 0}`;

  material.transparent = true;
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uXray;
uniform vec3 uTint;
uniform vec3 uRimColor;
uniform float uOpacityFloor;
uniform float uRimStrength;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
diffuseColor.rgb = mix(diffuseColor.rgb, uTint, uXray * 0.85);
diffuseColor.a *= mix(1.0, uOpacityFloor, uXray);`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
float xFres = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.65);
float xEdge = mix(0.02, 1.0, xFres);
totalEmissiveRadiance += uRimColor * xEdge * uXray * uRimStrength;
diffuseColor.a = clamp(diffuseColor.a + xFres * uXray * 0.24, 0.0, 1.0);`
      );
  };

  const setXray = (xray: number) => {
    const k = clamp(xray);
    uniforms.uXray.value = k;
    material.depthWrite = k < 0.42;
    material.roughness = lerp(baseRoughness, Math.min(0.62, Math.max(0.38, baseRoughness + 0.06)), k);
    material.clearcoat = lerp(baseClearcoat, 0.08, k);
    material.envMapIntensity = lerp(baseEnv, 0.22, k);
  };

  return { uniforms, setXray };
}

export function buildTaperedTube(
  pts: readonly THREE.Vector3[],
  r0: number,
  r1: number,
  radialSegments = 12,
  tubularSegments?: number
): { geometry: THREE.BufferGeometry; curve: THREE.CatmullRomCurve3 } {
  const curve = new THREE.CatmullRomCurve3([...pts]);
  const seg = tubularSegments ?? Math.max(12, pts.length * 6);
  const geo = new THREE.TubeGeometry(curve, seg, 1, radialSegments, false);
  const pos = geo.attributes.position;
  const ringStride = radialSegments + 1;
  const center = new THREE.Vector3();
  const vertex = new THREE.Vector3();

  for (let i = 0; i <= seg; i++) {
    const u = i / seg;
    curve.getPointAt(u, center);
    const radius = lerp(r0, r1, u);
    for (let j = 0; j < ringStride; j++) {
      const idx = i * ringStride + j;
      vertex.set(pos.getX(idx), pos.getY(idx), pos.getZ(idx));
      vertex.sub(center).multiplyScalar(radius).add(center);
      pos.setXYZ(idx, vertex.x, vertex.y, vertex.z);
    }
  }
  geo.computeVertexNormals();
  return { geometry: geo, curve };
}

export function createLimestoneTabletop(seed = 101): THREE.Group {
  const group = new THREE.Group();
  const R = 10.0;
  const WIDTH = 30.0;

  const diffuse = createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed);
      ctx.fillStyle = "#2b3340";
      ctx.fillRect(0, 0, w, h);

      for (let i = 0; i < 320; i++) {
        const cx = rng() * w;
        const cy = rng() * h;
        const rad = 16 + rng() * 64;
        ctx.fillStyle =
          rng() < 0.5
            ? `rgba(26, 32, 42, ${0.09 + rng() * 0.06})`
            : `rgba(62, 74, 92, ${0.06 + rng() * 0.05})`;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 3600; i++) {
        const dark = rng() < 0.55;
        ctx.fillStyle = dark
          ? `rgba(14, 18, 24, ${0.1 + rng() * 0.12})`
          : `rgba(110, 126, 148, ${0.05 + rng() * 0.07})`;
        const sz = 1 + rng() * 1.4;
        ctx.fillRect(rng() * w, rng() * h, sz, sz);
      }
    },
    true,
    [4, 4]
  );

  const bump = createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed + 17);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 4800; i++) {
        const v = rng() < 0.5 ? 58 : 198;
        ctx.fillStyle = `rgba(${v},${v},${v},${0.14 + rng() * 0.18})`;
        const sz = 1 + rng() * 1.8;
        ctx.fillRect(rng() * w, rng() * h, sz, sz);
      }
    },
    false,
    [4, 4]
  );

  // Curved slate stage floor fallback (hidden when grounded environment set is mounted)
  const geo = new THREE.CylinderGeometry(R, R, WIDTH, 96, 24, true);
  geo.rotateZ(-Math.PI / 2);
  geo.translate(0, -R, 0);

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: diffuse,
    bumpMap: bump,
    bumpScale: 0.018,
    roughness: 0.86,
    metalness: 0.08,
    envMapIntensity: 0.24,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  group.add(mesh);

  return group;
}

/**
 * Compatibility stub: legacy yellow sausage orbs stay hidden so new cutaway rigs
 * use realistic coins, parts, and chutes instead of floating capsules.
 */
export class FlowOrbsSystem {
  readonly mesh: THREE.InstancedMesh;
  private curves: readonly THREE.CatmullRomCurve3[] = [];

  constructor(count = 16, seed = 313, colorHex = 0xffc857) {
    void seed;
    const geo = new THREE.CapsuleGeometry(0.016, 0.04, 4, 6);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0,
      toneMapped: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, count);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
  }

  setCurves(curves: readonly THREE.CatmullRomCurve3[]): void {
    this.curves = curves;
  }

  setColor(hex: number | string): void {
    (this.mesh.material as THREE.MeshBasicMaterial).color.set(hex);
  }

  update(time: number, intensity: number): void {
    // Intentionally suppressed per american-markup-cinema rule (no floating capsule chains)
    void this.curves;
    void time;
    void intensity;
    this.mesh.visible = false;
  }
}

/**
 * Compatibility stub: blinding depthTest:false flare blobs stay permanently hidden
 * so internal ASIC chips, GPU dies, scale fulcrums, and vault ratchets stay razor crisp.
 */
export function createPayoffGlowSprite(): {
  group: THREE.Group;
  update: (
    position: THREE.Vector3,
    intensity: number,
    scaleBase?: number,
    colorHex?: number | string
  ) => void;
} {
  const group = new THREE.Group();
  group.visible = false;

  const update = (
    position: THREE.Vector3,
    intensity: number,
    scaleBase?: number,
    colorHex?: number | string
  ) => {
    void position;
    void intensity;
    void scaleBase;
    void colorHex;
    group.visible = false;
  };

  return { group, update };
}

/**
 * Compatibility stub: giant neon bullseye torus rings stay permanently hidden
 * so 3D frames never look like cheap HUD spam or overlap upper American Markup cards.
 */
export class BurstRingsSystem {
  readonly group = new THREE.Group();

  constructor(ringCount = 0, colorHex = 0xff3b30) {
    void ringCount;
    void colorHex;
    this.group.visible = false;
  }

  update(
    time: number,
    center: THREE.Vector3,
    intensity: number,
    maxRadius?: number,
    cameraQuat?: THREE.Quaternion,
    colorHex?: number | string
  ): void {
    void time;
    void center;
    void intensity;
    void maxRadius;
    void cameraQuat;
    void colorHex;
    this.group.visible = false;
  }
}

export interface StudioContext {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly skyHero: THREE.CanvasTexture;
  readonly skyAftermath: THREE.CanvasTexture;
  readonly keyLight: THREE.DirectionalLight;
  readonly fillLight: THREE.DirectionalLight;
  readonly rimLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly glowLight: THREE.PointLight;
  readonly tabletop: THREE.Group;
  readonly setEnvironment: (
    envId: EnvironmentId,
    lightingMood?: LightingMood | null
  ) => EnvironmentLightingPreset;
  readonly setTransitionBoost: (
    exposureBoost?: number,
    rimBoost?: number
  ) => void;
  readonly getEnvironmentId: () => EnvironmentId;
  readonly getLightingMood: () => LightingMood | null;
  readonly renderFrame: (opts: {
    target: THREE.Vector3;
    frame: number;
    aperture?: number;
    maxblur?: number;
    bloomStrength?: number;
    vignette?: number;
    exposureBoost?: number;
    rimBoost?: number;
  }) => void;
  readonly resize: (width: number, height: number) => void;
  readonly dispose: () => void;
}

export function applyEnvironmentContext(
  ctx: Pick<
    StudioContext,
    | "renderer"
    | "scene"
    | "keyLight"
    | "fillLight"
    | "rimLight"
    | "hemiLight"
  >,
  envId: EnvironmentId,
  backdropTexCache?: Map<string, THREE.CanvasTexture>,
  lightingMood?: LightingMood | null
): EnvironmentLightingPreset {
  const preset = createEnvironmentLightingPreset(envId, lightingMood);
  const cacheKey = `${envId}|${lightingMood ?? "default"}`;

  let bgTex = backdropTexCache?.get(cacheKey);
  if (!bgTex) {
    bgTex = createMoodyBackdropTexture(
      preset.skyTopHex,
      preset.skyBottomHex,
      preset.skyAccentHex
    );
    backdropTexCache?.set(cacheKey, bgTex);
  }
  ctx.scene.background = bgTex;

  if (ctx.scene.fog instanceof THREE.Fog) {
    ctx.scene.fog.color.setHex(preset.fogHex);
    ctx.scene.fog.near = preset.fogNear;
    ctx.scene.fog.far = preset.fogFar;
  } else {
    ctx.scene.fog = new THREE.Fog(preset.fogHex, preset.fogNear, preset.fogFar);
  }

  ctx.keyLight.color.setHex(preset.keyHex);
  ctx.keyLight.intensity = preset.keyIntensity;
  ctx.keyLight.position.set(preset.keyPos[0], preset.keyPos[1], preset.keyPos[2]);

  ctx.fillLight.color.setHex(preset.fillHex);
  ctx.fillLight.intensity = preset.fillIntensity;
  ctx.fillLight.position.set(preset.fillPos[0], preset.fillPos[1], preset.fillPos[2]);

  ctx.rimLight.color.setHex(preset.rimHex);
  ctx.rimLight.intensity = preset.rimIntensity;
  ctx.rimLight.position.set(preset.rimPos[0], preset.rimPos[1], preset.rimPos[2]);

  ctx.hemiLight.color.setHex(preset.hemiSkyHex);
  ctx.hemiLight.groundColor.setHex(preset.hemiGroundHex);
  ctx.hemiLight.intensity = preset.hemiIntensity;

  ctx.renderer.toneMappingExposure = preset.exposure;
  // Lift specular reflection clarity so coins, chrome dividers, glass & screens reflect studio softboxes cleanly
  ctx.scene.environmentIntensity = Math.min(0.95, Math.max(0.72, preset.envIntensity + 0.22));

  return preset;
}

function disposeObjectTree(root: THREE.Object3D): void {
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !seenGeos.has(mesh.geometry)) {
      seenGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const mats = Array.isArray(mesh.material)
      ? mesh.material
      : mesh.material
        ? [mesh.material]
        : [];
    for (const mat of mats) {
      if (seenMats.has(mat)) {
        continue;
      }
      seenMats.add(mat);
      const std = mat as THREE.MeshPhysicalMaterial;
      std.map?.dispose();
      std.bumpMap?.dispose();
      std.roughnessMap?.dispose();
      std.metalnessMap?.dispose();
      std.emissiveMap?.dispose();
      mat.dispose();
    }
  });
}

export function createStudioContext(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  seed = 101
): StudioContext {
  let curW = Math.max(1, Math.round(width));
  let curH = Math.max(1, Math.round(height));
  let activeEnvId: EnvironmentId = "retail_checkout";
  let activeLightingMood: LightingMood | null = null;
  const backdropCache = new Map<string, THREE.CanvasTexture>();

  const isSoftwareGl = detectSoftwareWebGL(canvas);
  const renderScale = isSoftwareGl ? 0.58 : 1.0;

  canvas.style.width = "100%";
  canvas.style.height = "100%";

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isSoftwareGl,
    preserveDrawingBuffer: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(1);
  renderer.setSize(
    Math.max(1, Math.round(curW * renderScale)),
    Math.max(1, Math.round(curH * renderScale)),
    false
  );
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = isSoftwareGl
    ? THREE.BasicShadowMap
    : THREE.PCFShadowMap;
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  const skyHero = createStudioSkyTexture("hero");
  const skyAftermath = createStudioSkyTexture("aftermath");
  scene.background = skyHero;
  scene.fog = new THREE.Fog(0x2b384d, 11, 28);

  // Environment reflection map: one-time PMREM prefilter from crisp studio dome + softboxes
  // so metallic, glass & glossy surfaces catch sharp sky/softbox highlights on both Swangle and GPU!
  let envRT: THREE.WebGLRenderTarget | null = null;
  let envTex: THREE.CanvasTexture | null = null;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    if (isSoftwareGl) {
      envTex = createProceduralStudioEnvTexture();
      envRT = pmrem.fromEquirectangular(envTex);
      scene.environment = envRT.texture;
      scene.environmentIntensity = 0.82;
    } else {
      const envScene = new RoomEnvironment();
      envRT = pmrem.fromScene(envScene, 0.04);
      scene.environment = envRT.texture;
      scene.environmentIntensity = 0.78;
      envScene.dispose();
    }
    pmrem.dispose();
  } catch {
    envTex = envTex ?? createProceduralStudioEnvTexture();
    scene.environment = envTex;
    scene.environmentIntensity = 0.72;
  }

  const camera = new THREE.PerspectiveCamera(34, curW / Math.max(1, curH), 0.05, 160);

  // Crisp bright 3-point + soft studio hemisphere bounce (defaults synced via setEnvironment)
  const keyLight = new THREE.DirectionalLight(0xfff0db, 2.55);
  keyLight.position.set(-5, 9, 6);
  keyLight.castShadow = true;
  if (isSoftwareGl) {
    keyLight.shadow.mapSize.set(512, 512);
    keyLight.shadow.bias = -0.0008;
    keyLight.shadow.normalBias = 0.035;
  } else {
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.00035;
    keyLight.shadow.normalBias = 0.02;
    keyLight.shadow.radius = 2.0;
  }
  Object.assign(keyLight.shadow.camera, {
    left: -4.2,
    right: 4.2,
    top: 4.5,
    bottom: -3.5,
    near: 1,
    far: 24,
  });
  scene.add(keyLight);
  scene.add(keyLight.target);

  const fillLight = new THREE.DirectionalLight(0xa6c4e3, 0.72);
  fillLight.position.set(6, 4.5, 5);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0x67d2f5, 1.35);
  rimLight.position.set(4, 6, -8);
  scene.add(rimLight);

  const hemiLight = new THREE.HemisphereLight(0xc2d8f0, 0x453930, 0.88);
  scene.add(hemiLight);

  // Subtle short-range practical accent light (kept restrained to avoid blowing out cutaways)
  const glowLight = new THREE.PointLight(0xffc98a, 0, 1.9, 2);
  scene.add(glowLight);

  // Slate fallback floor (Stage hides this whenever a grounded environment rig is active)
  const tabletop = createLimestoneTabletop(seed);
  scene.add(tabletop);

  let baseExposure = 1.04;
  let baseKeyIntensity = 2.35;
  let baseRimIntensity = 1.35;
  let transitionExposureBoost = 0;
  let transitionRimBoost = 0;

  const applyTransitionBoost = () => {
    const safeExp = clamp(transitionExposureBoost, -0.35, 0.85);
    const safeRim = clamp(transitionRimBoost, -0.5, 2.5);
    renderer.toneMappingExposure = Math.max(0.2, baseExposure + safeExp);
    keyLight.intensity = Math.max(0, baseKeyIntensity + safeExp * 0.4);
    rimLight.intensity = Math.max(0, baseRimIntensity + safeRim);
  };

  const setTransitionBoost: StudioContext["setTransitionBoost"] = (
    exposureBoost = 0,
    rimBoost = 0
  ) => {
    transitionExposureBoost = Number.isFinite(exposureBoost) ? exposureBoost : 0;
    transitionRimBoost = Number.isFinite(rimBoost) ? rimBoost : 0;
    applyTransitionBoost();
  };

  const setEnvironment: StudioContext["setEnvironment"] = (envId, lightingMood = null) => {
    activeEnvId = envId;
    activeLightingMood = lightingMood ?? null;
    const preset = applyEnvironmentContext(
      { renderer, scene, keyLight, fillLight, rimLight, hemiLight },
      envId,
      backdropCache,
      activeLightingMood
    );
    baseExposure = preset.exposure;
    baseKeyIntensity = preset.keyIntensity;
    baseRimIntensity = preset.rimIntensity;
    applyTransitionBoost();
    return preset;
  };

  setEnvironment("retail_checkout");

  const renderFrame: StudioContext["renderFrame"] = (opts) => {
    if (opts.exposureBoost !== undefined || opts.rimBoost !== undefined) {
      setTransitionBoost(
        opts.exposureBoost ?? transitionExposureBoost,
        opts.rimBoost ?? transitionRimBoost
      );
    }
    renderer.render(scene, camera);
  };

  const resize: StudioContext["resize"] = (nextW, nextH) => {
    const safeW = Math.max(1, Math.round(nextW));
    const safeH = Math.max(1, Math.round(nextH));
    if (safeW === curW && safeH === curH) {
      return;
    }
    curW = safeW;
    curH = safeH;
    renderer.setSize(
      Math.max(1, Math.round(safeW * renderScale)),
      Math.max(1, Math.round(safeH * renderScale)),
      false
    );
    camera.aspect = safeW / safeH;
    camera.updateProjectionMatrix();
  };

  const dispose = () => {
    disposeObjectTree(scene);
    skyHero.dispose();
    skyAftermath.dispose();
    for (const tex of backdropCache.values()) {
      tex.dispose();
    }
    backdropCache.clear();
    envRT?.dispose();
    envTex?.dispose();
    renderer.dispose();
  };

  return {
    renderer,
    scene,
    camera,
    skyHero,
    skyAftermath,
    keyLight,
    fillLight,
    rimLight,
    hemiLight,
    glowLight,
    tabletop,
    setEnvironment,
    setTransitionBoost,
    getEnvironmentId: () => activeEnvId,
    getLightingMood: () => activeLightingMood,
    renderFrame,
    resize,
    dispose,
  };
}
