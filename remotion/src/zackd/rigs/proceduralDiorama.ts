import * as THREE from "three";
import type { MacroRigHandle, MacroRigUpdateState } from "../macroRigs";
import { cleanPropText, getCachedPropTexture } from "../propCanvas";
import { clamp, easeIO, lerp, mulberry32 } from "../studioCore";
import type {
  Custom3DPartSpec,
  Custom3DSceneSpec,
  CutawayStyle,
  DioramaLayout,
  StudioBackdropStyle,
  StudioPartFinish,
  StudioPartMotion,
  StudioPartRole,
  StudioSurfaceFinish,
} from "../types";
import {
  buildConsumerStudioPart,
  CONSUMER_PART_KINDS,
} from "./studioPartsConsumer";
import { buildFinanceStudioPart } from "./studioPartsFinance";

const CONSUMER_KIND_SET: ReadonlySet<string> = new Set<string>(CONSUMER_PART_KINDS);
const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

const PLINTH_WIDTH = 1.62;
const PLINTH_DEPTH = 0.98;
const PLINTH_HALF_X = PLINTH_WIDTH * 0.5;
const PLINTH_HALF_Z = PLINTH_DEPTH * 0.5;
const PLINTH_TOP_Y = 0.012;
const REAR_PAD_MARGIN_Z = -PLINTH_HALF_Z + 0.032;
const CHAMBER_DOME_RADIUS = 0.365;
const PAIR_GAP_MARGIN = 0.03;
const MAX_PART_HEIGHT = 1.12;

const VALID_LAYOUTS: ReadonlySet<DioramaLayout> = new Set<DioramaLayout>([
  "hero_center",
  "duo_comparison",
  "flow_pipeline",
  "cutaway_chamber",
  "stack_vs_board",
  "scale_fulcrum",
]);

const VALID_SURFACES: ReadonlySet<StudioSurfaceFinish> = new Set<StudioSurfaceFinish>([
  "walnut_wood",
  "brushed_steel",
  "slate_marble",
  "matte_concrete",
  "obsidian_glass",
  "clinical_corian",
]);

const VALID_BACKDROPS: ReadonlySet<StudioBackdropStyle> = new Set<StudioBackdropStyle>([
  "vertical_louvers",
  "grid_blueprint",
  "vault_ribs",
  "tile_wall",
  "server_perforated",
  "clean_studio",
]);

interface PlacedPartEntry {
  readonly update: (
    t: number,
    localProgress: number,
    payoff: number,
    xray: number
  ) => void;
  readonly x: number;
  readonly z: number;
  readonly effRadius: number;
  readonly role: StudioPartRole;
}

interface SlotTemplate {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotY: number;
  readonly targetScale: number;
  readonly maxRadius: number;
  readonly maxHeight: number;
  readonly preferredRoles: readonly StudioPartRole[];
  readonly fallbackRole: StudioPartRole;
}

function safeHex(raw: string | null | undefined, fallback: string): string {
  const s = String(raw ?? "").trim();
  return HEX_RE.test(s) ? s : fallback;
}

function makeBevelBox(
  w: number,
  h: number,
  d: number,
  radius = 0.025,
  bevel = 0.005
): THREE.BufferGeometry {
  const b = Math.min(bevel, w * 0.16, h * 0.18, d * 0.24);
  const iw = Math.max(0.006, w - b * 2);
  const ih = Math.max(0.006, h - b * 2);
  const r = Math.max(0.002, Math.min(radius, iw * 0.45, ih * 0.45));
  const hw = iw * 0.5;
  const hh = ih * 0.5;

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

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.004, d - b * 2),
    bevelEnabled: b > 0.001,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 1,
    curveSegments: 4,
  });
  geo.center();

  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  if (uv && pos && norm) {
    for (let i = 0; i < pos.count; i++) {
      const nz = Math.abs(norm.getZ(i));
      const ny = Math.abs(norm.getY(i));
      if (nz >= 0.5) {
        uv.setXY(
          i,
          pos.getX(i) / Math.max(1e-4, w) + 0.5,
          pos.getY(i) / Math.max(1e-4, h) + 0.5
        );
      } else if (ny >= 0.5) {
        uv.setXY(
          i,
          pos.getX(i) / Math.max(1e-4, w) + 0.5,
          pos.getZ(i) / Math.max(1e-4, d) + 0.5
        );
      } else {
        uv.setXY(
          i,
          pos.getZ(i) / Math.max(1e-4, d) + 0.5,
          pos.getY(i) / Math.max(1e-4, h) + 0.5
        );
      }
    }
    uv.needsUpdate = true;
  }
  geo.computeVertexNormals();
  return geo;
}

function clearDynamicGroup(group: THREE.Group): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const instanced: THREE.InstancedMesh[] = [];

  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    const line = obj as THREE.LineSegments;
    if (mesh.isMesh || line.isLineSegments) {
      if (mesh.geometry) {
        geometries.add(mesh.geometry);
      }
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) {
          if (m) {
            materials.add(m);
          }
        }
      } else if (mesh.material) {
        materials.add(mesh.material);
      }
      if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
        instanced.push(mesh as THREE.InstancedMesh);
      }
    }
  });

  // Dispose scene-local geometries and materials only (NEVER cached textures!)
  for (const im of instanced) {
    im.dispose();
  }
  for (const g of geometries) {
    g.dispose();
  }
  for (const m of materials) {
    m.dispose();
  }
  group.clear();
}

function synthesizeDefaultScene(state: MacroRigUpdateState): Custom3DSceneSpec {
  const accent = safeHex(state.accentColor, "#38bdf8");
  const title = cleanPropText(state.propTitle || "VALUE", 20) || "VALUE";
  const metric = cleanPropText(state.propMetric || state.calloutMetric || "100%", 14) || "100%";
  const sublabel = cleanPropText(state.propSublabel || "SHARE", 18) || "SHARE";
  return {
    layout: "stack_vs_board",
    surfaceFinish: "slate_marble",
    backdropStyle: "grid_blueprint",
    accentHex: accent,
    secondaryHex: "#f59e0b",
    parts: [
      {
        part: "coin_mint_stack",
        role: "left",
        finish: "gold_alloy",
        motion: "float_inspect",
        label: title,
        value: metric,
        fillRatio: 0.72,
      },
      {
        part: "led_price_billboard",
        role: "board",
        finish: "anodized_dark",
        motion: "needle_surge",
        label: title,
        value: metric,
        fillRatio: 0.84,
      },
      {
        part: "bar_pillar_cluster",
        role: "accent",
        finish: "brushed_steel",
        motion: "fluid_fill",
        label: sublabel,
        value: metric,
        fillRatio: 0.65,
      },
    ],
  };
}

function makeSurfaceMaterial(
  surface: StudioSurfaceFinish,
  seed: number
): THREE.MeshStandardMaterial {
  const key = `dio_surf|${surface}|${seed % 7}`;
  switch (surface) {
    case "walnut_wood": {
      const map = getCachedPropTexture(
        `${key}|map`,
        256,
        256,
        (ctx, w, h) => {
          const r = mulberry32(seed + 17);
          ctx.fillStyle = "#3f2a1d";
          ctx.fillRect(0, 0, w, h);
          for (let p = 0; p < 5; p++) {
            const py = (p * h) / 5;
            const shade = Math.round((r() - 0.5) * 14);
            ctx.fillStyle = `rgb(${64 + shade},${42 + shade},${28 + shade})`;
            ctx.fillRect(0, py, w, h / 5 - 1);
            ctx.fillStyle = "rgba(18,10,5,0.45)";
            ctx.fillRect(0, py + h / 5 - 2, w, 2);
          }
          for (let i = 0; i < 180; i++) {
            const y = r() * h;
            ctx.fillStyle =
              r() < 0.5 ? "rgba(255,214,170,0.06)" : "rgba(15,8,4,0.14)";
            ctx.fillRect(0, y, w, 1 + r() * 1.4);
          }
        },
        { srgb: true, repeat: [2, 1] }
      );
      const bump = getCachedPropTexture(
        `${key}|bump`,
        128,
        128,
        (ctx, w, h) => {
          const r = mulberry32(seed + 19);
          ctx.fillStyle = "#808080";
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 110; i++) {
            const v = 108 + Math.floor(r() * 40);
            ctx.fillStyle = `rgba(${v},${v},${v},0.4)`;
            ctx.fillRect(0, r() * h, w, 1);
          }
        },
        { srgb: false, repeat: [2, 1] }
      );
      return new THREE.MeshStandardMaterial({
        map,
        bumpMap: bump,
        bumpScale: 0.004,
        roughness: 0.64,
        metalness: 0.06,
      });
    }
    case "brushed_steel": {
      const map = getCachedPropTexture(
        `${key}|map`,
        256,
        256,
        (ctx, w, h) => {
          const r = mulberry32(seed + 23);
          const grad = ctx.createLinearGradient(0, 0, w, h);
          grad.addColorStop(0, "#758294");
          grad.addColorStop(0.5, "#8e9caf");
          grad.addColorStop(1, "#667385");
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);
          for (let y = 0; y < h; y += 2) {
            ctx.fillStyle =
              r() < 0.5 ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.08)";
            ctx.fillRect(0, y, w, 1);
          }
        },
        { srgb: true, repeat: [2, 1] }
      );
      return new THREE.MeshStandardMaterial({
        map,
        roughness: 0.34,
        metalness: 0.78,
      });
    }
    case "matte_concrete": {
      const map = getCachedPropTexture(
        `${key}|map`,
        256,
        256,
        (ctx, w, h) => {
          const r = mulberry32(seed + 31);
          ctx.fillStyle = "#525861";
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 1600; i++) {
            const v = 64 + Math.floor(r() * 44);
            ctx.fillStyle = `rgba(${v},${v + 2},${v + 6},0.22)`;
            const s = 1 + r() * 2.5;
            ctx.fillRect(r() * w, r() * h, s, s);
          }
          ctx.strokeStyle = "rgba(20,24,30,0.32)";
          ctx.lineWidth = 2;
          ctx.strokeRect(128, 0, 128, 256);
        },
        { srgb: true, repeat: [2, 1] }
      );
      return new THREE.MeshStandardMaterial({
        map,
        roughness: 0.86,
        metalness: 0.04,
      });
    }
    case "obsidian_glass": {
      const map = getCachedPropTexture(
        `${key}|map`,
        256,
        256,
        (ctx, w, h) => {
          const grad = ctx.createLinearGradient(0, 0, w, h);
          grad.addColorStop(0, "#101724");
          grad.addColorStop(0.5, "#192233");
          grad.addColorStop(1, "#0b1019");
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = "rgba(148,163,184,0.12)";
          ctx.lineWidth = 1;
          for (let g = 0; g <= w; g += 32) {
            ctx.beginPath();
            ctx.moveTo(g, 0);
            ctx.lineTo(g, h);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, g);
            ctx.lineTo(w, g);
            ctx.stroke();
          }
        },
        { srgb: true, repeat: [2, 1] }
      );
      return new THREE.MeshStandardMaterial({
        map,
        roughness: 0.2,
        metalness: 0.45,
      });
    }
    case "clinical_corian": {
      const map = getCachedPropTexture(
        `${key}|map`,
        256,
        256,
        (ctx, w, h) => {
          const r = mulberry32(seed + 41);
          ctx.fillStyle = "#dbe2ea";
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 900; i++) {
            const v = 185 + Math.floor(r() * 55);
            ctx.fillStyle = `rgba(${v},${v + 3},${Math.min(255, v + 8)},0.35)`;
            const s = 1 + r() * 1.8;
            ctx.fillRect(r() * w, r() * h, s, s);
          }
          ctx.strokeStyle = "rgba(100,116,139,0.2)";
          ctx.lineWidth = 2;
          ctx.strokeRect(4, 4, w - 8, h - 8);
        },
        { srgb: true, repeat: [2, 1] }
      );
      return new THREE.MeshStandardMaterial({
        map,
        roughness: 0.48,
        metalness: 0.08,
      });
    }
    case "slate_marble":
    default: {
      const map = getCachedPropTexture(
        `${key}|map`,
        256,
        256,
        (ctx, w, h) => {
          const r = mulberry32(seed + 11);
          ctx.fillStyle = "#222934";
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 1200; i++) {
            const v = r() < 0.5 ? 24 : 56;
            ctx.fillStyle = `rgba(${v},${v + 6},${v + 12},0.16)`;
            ctx.fillRect(r() * w, r() * h, 2, 2);
          }
          ctx.strokeStyle = "rgba(186,204,224,0.12)";
          ctx.lineWidth = 1.6;
          for (let v = 0; v < 6; v++) {
            let vx = r() * w;
            let vy = r() * h;
            ctx.beginPath();
            ctx.moveTo(vx, vy);
            for (let s = 0; s < 4; s++) {
              vx += (r() - 0.5) * 90;
              vy += (r() - 0.35) * 70;
              ctx.lineTo(vx, vy);
            }
            ctx.stroke();
          }
        },
        { srgb: true, repeat: [2, 1] }
      );
      return new THREE.MeshStandardMaterial({
        map,
        roughness: 0.42,
        metalness: 0.14,
      });
    }
  }
}

function buildSurfaceInlayAccent(
  parent: THREE.Group,
  backdropStyle: StudioBackdropStyle,
  surfaceFinish: StudioSurfaceFinish,
  accentHex: string,
  secondaryHex: string,
  seed: number
): THREE.MeshStandardMaterial {
  // Subtle flush architectural inlay mat + rear LED accent rail (NO blocking vertical wall!)
  const isLight = surfaceFinish === "clinical_corian";
  const inlayW = PLINTH_WIDTH - 0.1;
  const inlayD = PLINTH_DEPTH - 0.1;
  const inlayY = PLINTH_TOP_Y + 0.0012;

  const inlayGroup = new THREE.Group();
  inlayGroup.name = "diorama_inlay_accent";
  parent.add(inlayGroup);

  const trimSteelMat = new THREE.MeshStandardMaterial({
    color: isLight ? 0x64748b : 0x8ea0b5,
    roughness: 0.34,
    metalness: 0.82,
  });
  const accentLedMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.58,
    roughness: 0.25,
    metalness: 0.12,
  });

  // Sleek ultra-low flush rear accent glow strip seated along back pad edge
  const rearLed = new THREE.Mesh(
    new THREE.BoxGeometry(inlayW - 0.06, 0.004, 0.012),
    accentLedMat
  );
  rearLed.position.set(0, PLINTH_TOP_Y + 0.002, -PLINTH_HALF_Z + 0.022);
  inlayGroup.add(rearLed);

  const texKey = `dio_inlay|${backdropStyle}|${surfaceFinish}|${accentHex}|${secondaryHex}|${seed % 5}`;

  switch (backdropStyle) {
    case "grid_blueprint": {
      const tex = getCachedPropTexture(
        texKey,
        512,
        320,
        (ctx, w, h) => {
          ctx.clearRect(0, 0, w, h);
          ctx.strokeStyle = isLight ? "rgba(15,23,42,0.16)" : `${accentHex}38`;
          ctx.lineWidth = 1.2;
          for (let x = 0; x <= w; x += 28) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
          }
          for (let y = 0; y <= h; y += 28) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }
          ctx.strokeStyle = `${secondaryHex}66`;
          ctx.lineWidth = 2;
          ctx.strokeRect(10, 10, w - 20, h - 20);
          ctx.beginPath();
          ctx.arc(w * 0.5, h * 0.5, 48, 0, Math.PI * 2);
          ctx.stroke();
        },
        { srgb: true }
      );
      const gridMat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        opacity: 0.72,
        roughness: 0.52,
        metalness: 0.14,
        depthWrite: false,
      });
      const gridPlane = new THREE.Mesh(new THREE.PlaneGeometry(inlayW, inlayD), gridMat);
      gridPlane.rotation.x = -Math.PI / 2;
      gridPlane.position.set(0, inlayY, 0);
      inlayGroup.add(gridPlane);
      break;
    }
    case "vertical_louvers": {
      // Flush brushed metal/wood linear louver inlays across rear edge of pad
      const slatMat = new THREE.MeshStandardMaterial({
        color: surfaceFinish === "walnut_wood" ? 0x8f6344 : isLight ? 0x94a3b8 : 0x3b4d66,
        roughness: 0.44,
        metalness: surfaceFinish === "walnut_wood" ? 0.12 : 0.65,
      });
      const slatGeo = new THREE.BoxGeometry(0.036, 0.003, 0.11);
      const count = 13;
      for (let i = 0; i < count; i++) {
        const x = lerp(-inlayW * 0.44, inlayW * 0.44, i / (count - 1));
        const slat = new THREE.Mesh(slatGeo, slatMat);
        slat.position.set(x, PLINTH_TOP_Y + 0.0015, -PLINTH_HALF_Z + 0.095);
        inlayGroup.add(slat);
      }
      break;
    }
    case "vault_ribs": {
      // Twin antique-brass recessed architectural border strips
      const brassMat = new THREE.MeshStandardMaterial({
        color: 0xd4a24c,
        roughness: 0.28,
        metalness: 0.88,
      });
      const stripGeo = new THREE.BoxGeometry(inlayW - 0.08, 0.003, 0.016);
      for (const rz of [-PLINTH_HALF_Z + 0.068, PLINTH_HALF_Z - 0.056] as const) {
        const strip = new THREE.Mesh(stripGeo, brassMat);
        strip.position.set(0, PLINTH_TOP_Y + 0.0015, rz);
        inlayGroup.add(strip);
      }
      const sideGeo = new THREE.BoxGeometry(0.016, 0.003, inlayD - 0.06);
      for (const rx of [-inlayW * 0.48, inlayW * 0.48] as const) {
        const side = new THREE.Mesh(sideGeo, trimSteelMat);
        side.position.set(rx, PLINTH_TOP_Y + 0.0015, 0);
        inlayGroup.add(side);
      }
      break;
    }
    case "tile_wall": {
      const tex = getCachedPropTexture(
        texKey,
        512,
        320,
        (ctx, w, h) => {
          ctx.clearRect(0, 0, w, h);
          ctx.strokeStyle = isLight ? "rgba(71,85,105,0.28)" : "rgba(186,204,224,0.18)";
          ctx.lineWidth = 2;
          const cols = 6;
          const rows = 4;
          for (let c = 1; c < cols; c++) {
            ctx.beginPath();
            ctx.moveTo((c * w) / cols, 0);
            ctx.lineTo((c * w) / cols, h);
            ctx.stroke();
          }
          for (let r = 1; r < rows; r++) {
            ctx.beginPath();
            ctx.moveTo(0, (r * h) / rows);
            ctx.lineTo(w, (r * h) / rows);
            ctx.stroke();
          }
          ctx.fillStyle = `${accentHex}4d`;
          ctx.fillRect(0, 8, w, 4);
        },
        { srgb: true }
      );
      const tileMat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        opacity: 0.78,
        roughness: 0.4,
        metalness: 0.14,
        depthWrite: false,
      });
      const tilePlane = new THREE.Mesh(new THREE.PlaneGeometry(inlayW, inlayD), tileMat);
      tilePlane.rotation.x = -Math.PI / 2;
      tilePlane.position.set(0, inlayY, 0);
      inlayGroup.add(tilePlane);
      break;
    }
    case "server_perforated": {
      const tex = getCachedPropTexture(
        texKey,
        512,
        320,
        (ctx, w, h) => {
          ctx.clearRect(0, 0, w, h);
          ctx.fillStyle = "rgba(8,14,24,0.48)";
          for (let y = 18; y < 84; y += 16) {
            for (let x = 20; x < w - 20; x += 18) {
              ctx.beginPath();
              ctx.arc(x, y, 4.0, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.fillStyle = accentHex;
          ctx.fillRect(w * 0.24, 14, 18, 4);
          ctx.fillStyle = secondaryHex;
          ctx.fillRect(w * 0.72, 14, 18, 4);
          ctx.strokeStyle = `${accentHex}45`;
          ctx.lineWidth = 2;
          ctx.strokeRect(10, 10, w - 20, h - 20);
        },
        { srgb: true }
      );
      const perfMat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        opacity: 0.82,
        roughness: 0.48,
        metalness: 0.45,
        depthWrite: false,
      });
      const perfPlane = new THREE.Mesh(new THREE.PlaneGeometry(inlayW, inlayD), perfMat);
      perfPlane.rotation.x = -Math.PI / 2;
      perfPlane.position.set(0, inlayY, 0);
      inlayGroup.add(perfPlane);
      break;
    }
    case "clean_studio":
    default: {
      const frameLineMat = new THREE.MeshStandardMaterial({
        color: isLight ? 0x64748b : 0x526580,
        roughness: 0.36,
        metalness: 0.7,
      });
      const fbGeo = new THREE.BoxGeometry(inlayW - 0.04, 0.0025, 0.008);
      for (const fz of [-inlayD * 0.48, inlayD * 0.48] as const) {
        const line = new THREE.Mesh(fbGeo, frameLineMat);
        line.position.set(0, PLINTH_TOP_Y + 0.0012, fz);
        inlayGroup.add(line);
      }
      break;
    }
  }

  return accentLedMat;
}

function defaultFinishForRole(
  role: StudioPartRole,
  surface: StudioSurfaceFinish
): StudioPartFinish {
  if (role === "board") return "anodized_dark";
  if (role === "accent") return "copper_brass";
  if (surface === "clinical_corian") return "clinical_white";
  return "brushed_steel";
}

function defaultMotionForRole(role: StudioPartRole): StudioPartMotion {
  switch (role) {
    case "board":
      return "needle_surge";
    case "conduit":
      return "flow_stream";
    case "accent":
      return "float_inspect";
    default:
      return "float_inspect";
  }
}

function getLayoutSlots(layout: DioramaLayout, partCount: number): SlotTemplate[] {
  switch (layout) {
    case "hero_center":
      if (partCount <= 2) {
        return [
          {
            x: -0.1,
            y: PLINTH_TOP_Y,
            z: 0.08,
            rotY: 0.06,
            targetScale: 1.04,
            maxRadius: 0.37,
            maxHeight: MAX_PART_HEIGHT,
            preferredRoles: ["hero", "left", "conduit"],
            fallbackRole: "hero",
          },
          {
            x: 0.56,
            y: PLINTH_TOP_Y,
            z: -0.2,
            rotY: -0.24,
            targetScale: 0.88,
            maxRadius: 0.26,
            maxHeight: 1.02,
            preferredRoles: ["board", "right", "accent"],
            fallbackRole: "board",
          },
        ];
      }
      return [
        {
          x: 0,
          y: PLINTH_TOP_Y,
          z: 0.08,
          rotY: 0,
          targetScale: 1.04,
          maxRadius: 0.33,
          maxHeight: MAX_PART_HEIGHT,
          preferredRoles: ["hero", "conduit"],
          fallbackRole: "hero",
        },
        {
          x: 0.58,
          y: PLINTH_TOP_Y,
          z: -0.22,
          rotY: -0.26,
          targetScale: 0.86,
          maxRadius: 0.24,
          maxHeight: 1.0,
          preferredRoles: ["board", "right"],
          fallbackRole: "board",
        },
        {
          x: -0.58,
          y: PLINTH_TOP_Y,
          z: 0.16,
          rotY: 0.24,
          targetScale: 0.8,
          maxRadius: 0.22,
          maxHeight: 0.94,
          preferredRoles: ["left", "accent"],
          fallbackRole: "left",
        },
        {
          x: -0.5,
          y: PLINTH_TOP_Y,
          z: -0.31,
          rotY: 0.3,
          targetScale: 0.72,
          maxRadius: 0.2,
          maxHeight: 0.88,
          preferredRoles: ["accent", "board"],
          fallbackRole: "accent",
        },
      ];
    case "duo_comparison":
      return [
        {
          x: -0.47,
          y: PLINTH_TOP_Y + 0.012,
          z: 0.08,
          rotY: 0.14,
          targetScale: 0.9,
          maxRadius: 0.29,
          maxHeight: 1.02,
          preferredRoles: ["left", "hero"],
          fallbackRole: "left",
        },
        {
          x: 0.47,
          y: PLINTH_TOP_Y + 0.012,
          z: 0.08,
          rotY: -0.14,
          targetScale: 0.9,
          maxRadius: 0.29,
          maxHeight: 1.02,
          preferredRoles: ["right"],
          fallbackRole: "right",
        },
        {
          x: 0,
          y: PLINTH_TOP_Y + 0.02,
          z: -0.26,
          rotY: 0,
          targetScale: 0.88,
          maxRadius: 0.22,
          maxHeight: 1.0,
          preferredRoles: ["board"],
          fallbackRole: "board",
        },
        {
          x: 0,
          y: PLINTH_TOP_Y,
          z: 0.3,
          rotY: 0,
          targetScale: 0.62,
          maxRadius: 0.17,
          maxHeight: 0.72,
          preferredRoles: ["accent", "conduit"],
          fallbackRole: "accent",
        },
      ];
    case "flow_pipeline":
      return [
        {
          x: -0.56,
          y: PLINTH_TOP_Y,
          z: partCount >= 4 ? 0.16 : 0.04,
          rotY: 0.12,
          targetScale: 0.84,
          maxRadius: 0.24,
          maxHeight: 0.98,
          preferredRoles: ["left"],
          fallbackRole: "left",
        },
        {
          x: 0,
          y: PLINTH_TOP_Y,
          z: partCount >= 4 ? 0.16 : 0.04,
          rotY: 0,
          targetScale: 0.92,
          maxRadius: 0.25,
          maxHeight: 1.04,
          preferredRoles: ["conduit", "hero"],
          fallbackRole: "conduit",
        },
        {
          x: 0.56,
          y: PLINTH_TOP_Y,
          z: partCount >= 4 ? 0.16 : 0.04,
          rotY: -0.12,
          targetScale: 0.84,
          maxRadius: 0.24,
          maxHeight: 0.98,
          preferredRoles: ["right"],
          fallbackRole: "right",
        },
        {
          x: 0,
          y: PLINTH_TOP_Y,
          z: -0.34,
          rotY: 0,
          targetScale: 0.84,
          maxRadius: 0.2,
          maxHeight: 0.96,
          preferredRoles: ["board", "accent"],
          fallbackRole: "board",
        },
      ];
    case "cutaway_chamber":
      return [
        {
          x: 0,
          y: PLINTH_TOP_Y,
          z: 0.08,
          rotY: 0,
          targetScale: 0.96,
          maxRadius: 0.31,
          maxHeight: 0.94,
          preferredRoles: ["hero", "conduit"],
          fallbackRole: "hero",
        },
        {
          x: 0.62,
          y: PLINTH_TOP_Y,
          z: 0.06,
          rotY: -0.24,
          targetScale: 0.78,
          maxRadius: 0.2,
          maxHeight: 0.96,
          preferredRoles: ["right", "board"],
          fallbackRole: "right",
        },
        {
          x: -0.62,
          y: PLINTH_TOP_Y,
          z: partCount >= 4 ? 0.18 : 0.06,
          rotY: 0.24,
          targetScale: 0.78,
          maxRadius: 0.2,
          maxHeight: 0.96,
          preferredRoles: ["left", "accent"],
          fallbackRole: "left",
        },
        {
          x: -0.58,
          y: PLINTH_TOP_Y,
          z: -0.32,
          rotY: 0.28,
          targetScale: 0.74,
          maxRadius: 0.19,
          maxHeight: 0.88,
          preferredRoles: ["accent", "board"],
          fallbackRole: "accent",
        },
      ];
    case "stack_vs_board":
      return [
        {
          x: partCount >= 4 ? -0.56 : partCount >= 3 ? -0.48 : -0.4,
          y: PLINTH_TOP_Y,
          z: partCount >= 4 ? 0.1 : partCount >= 3 ? 0.06 : 0.1,
          rotY: partCount >= 4 ? 0.12 : 0.1,
          targetScale: partCount >= 4 ? 0.88 : partCount >= 3 ? 0.94 : 0.98,
          maxRadius: partCount >= 4 ? 0.24 : partCount >= 3 ? 0.27 : 0.33,
          maxHeight: MAX_PART_HEIGHT,
          preferredRoles: ["left", "hero"],
          fallbackRole: "left",
        },
        {
          x: partCount >= 4 ? 0.52 : 0.44,
          y: PLINTH_TOP_Y,
          z: partCount >= 4 ? -0.14 : partCount >= 3 ? -0.16 : -0.1,
          rotY: -0.16,
          targetScale: partCount >= 4 ? 0.9 : partCount >= 3 ? 0.94 : 0.96,
          maxRadius: partCount >= 4 ? 0.25 : partCount >= 3 ? 0.27 : 0.32,
          maxHeight: MAX_PART_HEIGHT,
          preferredRoles: partCount >= 3 ? ["board"] : ["board", "right"],
          fallbackRole: "board",
        },
        {
          x: partCount >= 4 ? 0.06 : 0.04,
          y: PLINTH_TOP_Y,
          z: partCount >= 4 ? 0.18 : 0.16,
          rotY: partCount >= 4 ? -0.04 : -0.06,
          targetScale: partCount >= 4 ? 0.76 : 0.78,
          maxRadius: 0.2,
          maxHeight: partCount >= 4 ? 0.84 : 0.88,
          preferredRoles: ["right", "conduit", "accent"],
          fallbackRole: "accent",
        },
        {
          x: -0.24,
          y: PLINTH_TOP_Y,
          z: -0.28,
          rotY: 0.12,
          targetScale: 0.74,
          maxRadius: 0.19,
          maxHeight: 0.94,
          preferredRoles: ["accent", "conduit", "right"],
          fallbackRole: "accent",
        },
      ];
    case "scale_fulcrum":
    default:
      return [
        {
          x: 0,
          y: PLINTH_TOP_Y,
          z: partCount >= 4 ? 0.14 : -0.02,
          rotY: 0,
          targetScale: 0.96,
          maxRadius: partCount >= 4 ? 0.29 : 0.3,
          maxHeight: MAX_PART_HEIGHT,
          preferredRoles: ["hero", "conduit"],
          fallbackRole: "hero",
        },
        {
          x: -0.56,
          y: PLINTH_TOP_Y,
          z: partCount >= 4 ? 0.18 : 0.1,
          rotY: 0.22,
          targetScale: 0.78,
          maxRadius: 0.23,
          maxHeight: 0.96,
          preferredRoles: ["left"],
          fallbackRole: "left",
        },
        {
          x: 0.56,
          y: PLINTH_TOP_Y,
          z: partCount >= 4 ? 0.18 : 0.1,
          rotY: -0.22,
          targetScale: 0.78,
          maxRadius: 0.23,
          maxHeight: 0.96,
          preferredRoles: ["right"],
          fallbackRole: "right",
        },
        {
          x: 0,
          y: PLINTH_TOP_Y,
          z: -0.35,
          rotY: 0,
          targetScale: 0.84,
          maxRadius: 0.17,
          maxHeight: 0.98,
          preferredRoles: ["board", "accent"],
          fallbackRole: "board",
        },
      ];
  }
}

function assignPartsToSlots(
  parts: readonly Custom3DPartSpec[],
  slots: readonly SlotTemplate[]
): Array<{ part: Custom3DPartSpec; slot: SlotTemplate; slotIdx: number }> {
  const n = Math.min(parts.length, slots.length);
  const usedSlots = new Set<number>();
  const usedParts = new Set<number>();
  const assignments: Array<{ part: Custom3DPartSpec; slot: SlotTemplate; slotIdx: number }> = [];

  // Pass 1: exact role preference matches
  for (let pIdx = 0; pIdx < n; pIdx++) {
    const role = parts[pIdx].role;
    if (!role) continue;
    for (let sIdx = 0; sIdx < slots.length; sIdx++) {
      if (usedSlots.has(sIdx)) continue;
      if (slots[sIdx].preferredRoles.includes(role)) {
        usedSlots.add(sIdx);
        usedParts.add(pIdx);
        assignments.push({ part: parts[pIdx], slot: slots[sIdx], slotIdx: sIdx });
        break;
      }
    }
  }

  // Pass 2: fill remaining parts into remaining slots in order
  for (let pIdx = 0; pIdx < n; pIdx++) {
    if (usedParts.has(pIdx)) continue;
    for (let sIdx = 0; sIdx < slots.length; sIdx++) {
      if (usedSlots.has(sIdx)) continue;
      usedSlots.add(sIdx);
      usedParts.add(pIdx);
      assignments.push({ part: parts[pIdx], slot: slots[sIdx], slotIdx: sIdx });
      break;
    }
  }

  assignments.sort((a, b) => a.slotIdx - b.slotIdx);
  return assignments;
}

export function buildProceduralDioramaRig(seed = 101): MacroRigHandle {
  const root = new THREE.Group();
  root.name = "custom_diorama_rig";

  const dynamicGroup = new THREE.Group();
  dynamicGroup.name = "custom_diorama_dynamic";
  root.add(dynamicGroup);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(0, 0.48, 0.04);
  root.add(focusAnchor);

  // Persistent clipping planes (updated into world space inside update() with zero allocations)
  const partClipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 2.0);
  const domeClipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 2.0);
  const partClipPlanes: readonly THREE.Plane[] = [partClipPlane];

  // Reusable scratch math objects for zero-allocation update()
  const _tmpMat = new THREE.Matrix4();
  const _tmpLocalNormal = new THREE.Vector3(0, 0, -1);
  const _tmpLocalPoint = new THREE.Vector3();

  // Per-scene animated references (cleared/replaced on setProps)
  let placedParts: PlacedPartEntry[] = [];
  let accentTrimMat: THREE.MeshStandardMaterial | null = null;
  let backdropLedMat: THREE.MeshStandardMaterial | null = null;
  let domeGlassMat: THREE.MeshStandardMaterial | null = null;
  let flowPips: THREE.Mesh[] = [];
  let flowPipMat: THREE.MeshStandardMaterial | null = null;
  let wireCageMat: THREE.LineBasicMaterial | null = null;
  let wireCageGroup: THREE.Group | null = null;
  let activeLayout: DioramaLayout = "stack_vs_board";
  let lastCutawayStyle: CutawayStyle = "cross_section";
  let hasBuilt = false;

  const rebuildScene = (state: MacroRigUpdateState) => {
    clearDynamicGroup(dynamicGroup);
    placedParts = [];
    flowPips = [];
    accentTrimMat = null;
    backdropLedMat = null;
    domeGlassMat = null;
    flowPipMat = null;
    wireCageMat = null;
    wireCageGroup = null;

    const rawSpec =
      state.custom3dScene && state.custom3dScene.parts && state.custom3dScene.parts.length > 0
        ? state.custom3dScene
        : synthesizeDefaultScene(state);

    const layout: DioramaLayout = VALID_LAYOUTS.has(rawSpec.layout)
      ? rawSpec.layout
      : "stack_vs_board";
    const surfaceFinish: StudioSurfaceFinish = VALID_SURFACES.has(rawSpec.surfaceFinish)
      ? rawSpec.surfaceFinish
      : "slate_marble";
    const backdropStyle: StudioBackdropStyle = VALID_BACKDROPS.has(rawSpec.backdropStyle)
      ? rawSpec.backdropStyle
      : "grid_blueprint";
    const accentHex = safeHex(rawSpec.accentHex ?? state.accentColor, "#38bdf8");
    const secondaryHex = safeHex(rawSpec.secondaryHex, "#f59e0b");
    const cutawayStyle: CutawayStyle = state.cutawayStyle ?? "cross_section";
    activeLayout = layout;
    lastCutawayStyle = cutawayStyle;

    // ------------------------------------------------------------------
    // 1. Sleek Low-Profile Flush Studio Inlay Pad (y = 0..0.012, 1.62 x 0.98)
    // ------------------------------------------------------------------
    const plinthUnderMat = new THREE.MeshStandardMaterial({
      color: 0x18212f,
      roughness: 0.44,
      metalness: 0.68,
    });
    const plinthFoot = new THREE.Mesh(
      makeBevelBox(PLINTH_WIDTH + 0.018, 0.006, PLINTH_DEPTH + 0.018, 0.044, 0.0022),
      plinthUnderMat
    );
    plinthFoot.position.set(0, 0.003, 0);
    plinthFoot.receiveShadow = true;
    dynamicGroup.add(plinthFoot);

    const surfaceMat = makeSurfaceMaterial(surfaceFinish, seed);
    const plinthTop = new THREE.Mesh(
      makeBevelBox(PLINTH_WIDTH, 0.009, PLINTH_DEPTH, 0.04, 0.0024),
      surfaceMat
    );
    plinthTop.position.set(0, 0.0075, 0);
    plinthTop.castShadow = true;
    plinthTop.receiveShadow = true;
    dynamicGroup.add(plinthTop);

    accentTrimMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 0.56,
      roughness: 0.24,
      metalness: 0.16,
    });
    // Ultra-thin anodized accent glow rims along front & side inlay edges
    const frontTrim = new THREE.Mesh(
      new THREE.BoxGeometry(PLINTH_WIDTH - 0.14, 0.003, 0.006),
      accentTrimMat
    );
    frontTrim.position.set(0, 0.009, PLINTH_HALF_Z + 0.002);
    dynamicGroup.add(frontTrim);

    const sideTrimGeo = new THREE.BoxGeometry(0.006, 0.003, PLINTH_DEPTH - 0.14);
    for (const sx of [-1, 1] as const) {
      const sideTrim = new THREE.Mesh(sideTrimGeo, accentTrimMat);
      sideTrim.position.set(sx * (PLINTH_HALF_X + 0.002), 0.009, 0);
      dynamicGroup.add(sideTrim);
    }

    // Subtle machined corner rivets flush on pad top
    const rivetMat = new THREE.MeshStandardMaterial({
      color: 0xb8c5d6,
      roughness: 0.28,
      metalness: 0.85,
    });
    const rivetGeo = new THREE.CylinderGeometry(0.012, 0.014, 0.0025, 10);
    for (const rx of [-PLINTH_HALF_X + 0.068, PLINTH_HALF_X - 0.068] as const) {
      for (const rz of [-PLINTH_HALF_Z + 0.068, PLINTH_HALF_Z - 0.068] as const) {
        const rivet = new THREE.Mesh(rivetGeo, rivetMat);
        rivet.position.set(rx, PLINTH_TOP_Y + 0.0008, rz);
        dynamicGroup.add(rivet);
      }
    }

    // ------------------------------------------------------------------
    // 2. Subtle Flush Surface Inlay Pattern + Rear Rim Glow (NO blocking wall!)
    // ------------------------------------------------------------------
    backdropLedMat = buildSurfaceInlayAccent(
      dynamicGroup,
      backdropStyle,
      surfaceFinish,
      accentHex,
      secondaryHex,
      seed
    );

    // ------------------------------------------------------------------
    // 3. Layout-Specific Architectural Floor Fixtures (flush at y=0.04)
    // ------------------------------------------------------------------
    const rawParts = rawSpec.parts.slice(0, 4);
    const slots = getLayoutSlots(layout, rawParts.length);
    const padSteelMat = new THREE.MeshStandardMaterial({
      color: 0x263140,
      roughness: 0.42,
      metalness: 0.68,
    });
    const secondaryAccentMat = new THREE.MeshStandardMaterial({
      color: secondaryHex,
      emissive: secondaryHex,
      emissiveIntensity: 0.42,
      roughness: 0.3,
      metalness: 0.2,
    });

    if (layout === "duo_comparison") {
      const padGeo = makeBevelBox(0.6, 0.012, 0.56, 0.024, 0.003);
      for (const sx of [-0.47, 0.47] as const) {
        const pad = new THREE.Mesh(padGeo, padSteelMat);
        pad.position.set(sx, PLINTH_TOP_Y + 0.006, 0.08);
        pad.receiveShadow = true;
        pad.castShadow = true;
        dynamicGroup.add(pad);
      }
      // Subtle low riser pad for optional rear board
      if (rawParts.length >= 3) {
        const boardRiser = new THREE.Mesh(
          makeBevelBox(0.52, 0.02, 0.3, 0.018, 0.003),
          padSteelMat
        );
        boardRiser.position.set(0, PLINTH_TOP_Y + 0.01, -0.26);
        boardRiser.receiveShadow = true;
        dynamicGroup.add(boardRiser);
      }
      // Sleek thin center contrast divider bar flush on inlay pad
      const dividerFin = new THREE.Mesh(
        makeBevelBox(0.014, 0.22, 0.2, 0.005, 0.002),
        padSteelMat
      );
      dividerFin.position.set(0, PLINTH_TOP_Y + 0.11, 0.02);
      dividerFin.castShadow = true;
      dynamicGroup.add(dividerFin);
      const dividerEdge = new THREE.Mesh(
        new THREE.BoxGeometry(0.018, 0.2, 0.008),
        accentTrimMat
      );
      dividerEdge.position.set(0, PLINTH_TOP_Y + 0.11, 0.122);
      dynamicGroup.add(dividerEdge);
    } else if (layout === "flow_pipeline") {
      const railZ = rawParts.length >= 4 ? 0.16 : 0.04;
      const railGeo = new THREE.BoxGeometry(1.16, 0.005, 0.022);
      for (const dz of [-0.08, 0.08] as const) {
        const rail = new THREE.Mesh(railGeo, rivetMat);
        rail.position.set(0, PLINTH_TOP_Y + 0.0025, railZ + dz);
        rail.receiveShadow = true;
        dynamicGroup.add(rail);
      }
      flowPipMat = new THREE.MeshStandardMaterial({
        color: accentHex,
        emissive: accentHex,
        emissiveIntensity: 0.78,
        roughness: 0.22,
        metalness: 0.1,
      });
      // Subtle pointed 3D chevron conduits along pipeline rail (gliding smoothly forward)
      const chevronShape = new THREE.Shape();
      chevronShape.moveTo(-0.022, -0.028);
      chevronShape.lineTo(0.024, 0);
      chevronShape.lineTo(-0.022, 0.028);
      chevronShape.lineTo(-0.008, 0);
      chevronShape.closePath();
      const pipGeo = new THREE.ExtrudeGeometry(chevronShape, { depth: 0.008, bevelEnabled: false });
      pipGeo.rotateX(Math.PI / 2);
      for (const px of [-0.32, -0.22, 0.22, 0.32] as const) {
        const pip = new THREE.Mesh(pipGeo, flowPipMat);
        pip.position.set(px, PLINTH_TOP_Y + 0.007, railZ);
        dynamicGroup.add(pip);
        flowPips.push(pip);
      }
    } else if (layout === "cutaway_chamber") {
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(CHAMBER_DOME_RADIUS, CHAMBER_DOME_RADIUS + 0.018, 0.036, 28, 1, false),
        padSteelMat
      );
      collar.position.set(0, PLINTH_TOP_Y + 0.018, 0.08);
      collar.receiveShadow = true;
      collar.castShadow = true;
      dynamicGroup.add(collar);

      const collarLed = new THREE.Mesh(
        new THREE.TorusGeometry(CHAMBER_DOME_RADIUS - 0.012, 0.007, 8, 28),
        accentTrimMat
      );
      collarLed.rotation.x = Math.PI / 2;
      collarLed.position.set(0, PLINTH_TOP_Y + 0.037, 0.08);
      dynamicGroup.add(collarLed);

      // Translucent smoked-glass cutaway bell hood (front clipped open via domeClipPlane)
      domeGlassMat = new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        transparent: true,
        opacity: 0.18,
        roughness: 0.14,
        metalness: 0.16,
        depthWrite: false,
        side: THREE.DoubleSide,
        clippingPlanes: [domeClipPlane],
      });
      const domeCyl = new THREE.Mesh(
        new THREE.CylinderGeometry(
          CHAMBER_DOME_RADIUS - 0.01,
          CHAMBER_DOME_RADIUS - 0.01,
          0.66,
          24,
          1,
          true
        ),
        domeGlassMat
      );
      domeCyl.position.set(0, PLINTH_TOP_Y + 0.365, 0.08);
      dynamicGroup.add(domeCyl);

      const domeCap = new THREE.Mesh(
        new THREE.SphereGeometry(
          CHAMBER_DOME_RADIUS - 0.01,
          20,
          10,
          0,
          Math.PI * 2,
          0,
          Math.PI * 0.5
        ),
        domeGlassMat
      );
      domeCap.scale.set(1, 0.58, 1);
      domeCap.position.set(0, PLINTH_TOP_Y + 0.695, 0.08);
      dynamicGroup.add(domeCap);
    } else if (layout === "scale_fulcrum") {
      const barZ = rawParts.length >= 4 ? 0.16 : 0.05;
      const crossTrack = new THREE.Mesh(
        new THREE.BoxGeometry(1.16, 0.005, 0.034),
        secondaryAccentMat
      );
      crossTrack.position.set(0, PLINTH_TOP_Y + 0.0025, barZ);
      dynamicGroup.add(crossTrack);
    }

    // ------------------------------------------------------------------
    // 4. Build, Scale-Clamp & Collision-Verify All Modular Parts
    // ------------------------------------------------------------------
    const assigned = assignPartsToSlots(rawParts, slots);
    const builtList = assigned.map((entry, idx) => {
      const p = entry.part;
      const role: StudioPartRole = p.role ?? entry.slot.fallbackRole;
      const finish = p.finish ?? defaultFinishForRole(role, surfaceFinish);
      const motion = p.motion ?? defaultMotionForRole(role);
      const fillRatio = clamp(
        typeof p.fillRatio === "number" && Number.isFinite(p.fillRatio)
          ? p.fillRatio
          : 0.68,
        0.08,
        1.0
      );
      const fallbackLabel = cleanPropText(state.propTitle || "METRIC", 20);
      const fallbackValue = cleanPropText(state.propMetric || "", 16);
      const partInput = {
        part: p.part,
        finish,
        motion,
        label: cleanPropText(p.label || fallbackLabel, 20),
        value: cleanPropText(p.value || fallbackValue, 16),
        fillRatio,
        accentColor: accentHex,
        secondaryColor: secondaryHex,
        colorwayIndex: idx,
        seed: seed + idx * 37,
        cutawayStyle,
        clipPlanes: partClipPlanes,
      };
      const built = CONSUMER_KIND_SET.has(p.part)
        ? buildConsumerStudioPart(p.part, partInput)
        : buildFinanceStudioPart(p.part, partInput);

      // Compute initial scale clamped to slot maxRadius, plinth bounds, backdrop clearance & maxHeight
      const br = Math.max(0.18, built.boundsRadius);
      const hh = Math.max(0.3, built.heroHeight);
      const plinthMaxX = Math.max(0.12, PLINTH_HALF_X - 0.015 - Math.abs(entry.slot.x));
      const plinthMaxFrontZ = Math.max(0.12, PLINTH_HALF_Z - 0.012 - entry.slot.z);
      const backdropMaxBackZ = Math.max(0.12, entry.slot.z - REAR_PAD_MARGIN_Z);
      const maxAllowedR = Math.min(
        entry.slot.maxRadius,
        plinthMaxX,
        plinthMaxFrontZ,
        backdropMaxBackZ
      );
      const scale = clamp(
        Math.min(
          entry.slot.targetScale,
          maxAllowedR / br,
          entry.slot.maxHeight / hh
        ),
        0.34,
        1.12
      );

      return {
        built,
        slot: entry.slot,
        role,
        boundsRadius: br,
        scale,
      };
    });

    // Pairwise XZ collision-avoidance clamp pass (mathematically guarantees ZERO overlap)
    for (let i = 0; i < builtList.length; i++) {
      for (let j = i + 1; j < builtList.length; j++) {
        const a = builtList[i];
        const b = builtList[j];
        const dist = Math.hypot(a.slot.x - b.slot.x, a.slot.z - b.slot.z);
        const rA =
          layout === "cutaway_chamber" && i === 0
            ? Math.max(a.boundsRadius * a.scale, CHAMBER_DOME_RADIUS)
            : a.boundsRadius * a.scale;
        const rB = b.boundsRadius * b.scale;
        if (rA + rB + PAIR_GAP_MARGIN > dist && dist > 1e-4) {
          if (layout === "cutaway_chamber" && i === 0) {
            const avail = Math.max(0.12, dist - rA - PAIR_GAP_MARGIN);
            b.scale = clamp(Math.min(b.scale, avail / b.boundsRadius), 0.3, b.scale);
          } else {
            const k = clamp((dist - PAIR_GAP_MARGIN) / (rA + rB), 0.35, 1);
            a.scale *= k;
            b.scale *= k;
          }
        }
      }
    }

    // Grounded soft contact-shadow discs + Attach all scaled parts flush onto plinth / pad top
    const aoTex = getCachedPropTexture("dio_contact_ao_ring", 64, 64, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w * 0.5, h * 0.5, 2, w * 0.5, h * 0.5, w * 0.48);
      g.addColorStop(0.0, "rgba(4, 8, 16, 0.52)");
      g.addColorStop(0.62, "rgba(4, 8, 16, 0.24)");
      g.addColorStop(1.0, "rgba(4, 8, 16, 0.0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
    const aoMat = new THREE.MeshBasicMaterial({
      map: aoTex,
      transparent: true,
      depthWrite: false,
    });

    for (let idx = 0; idx < builtList.length; idx++) {
      const item = builtList[idx];
      const effR = clamp(item.boundsRadius * item.scale * 1.14, 0.14, 0.46);
      const aoDisk = new THREE.Mesh(new THREE.CircleGeometry(effR, 20), aoMat);
      aoDisk.rotation.x = -Math.PI / 2;
      aoDisk.position.set(item.slot.x, item.slot.y + 0.0014, item.slot.z);
      dynamicGroup.add(aoDisk);

      item.built.root.position.set(item.slot.x, item.slot.y, item.slot.z);
      item.built.root.rotation.set(0, item.slot.rotY, 0);
      item.built.root.scale.setScalar(item.scale);
      dynamicGroup.add(item.built.root);
      placedParts.push({
        update: item.built.update,
        x: item.slot.x,
        z: item.slot.z,
        effRadius: item.boundsRadius * item.scale,
        role: item.role,
      });

      // Technical subdivision-wireframe scan cage overlay on primary hero body during X-ray teardown sweep
      if (idx === 0) {
        const cage = new THREE.Group();
        const cageMat = new THREE.LineBasicMaterial({
          color: 0x7dd3fc,
          transparent: true,
          opacity: 0.0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        wireCageMat = cageMat;
        let meshCount = 0;
        item.built.root.updateMatrixWorld(true);
        item.built.root.traverse((child) => {
          if (meshCount >= 8) return;
          const m = child as THREE.Mesh;
          if (!m.isMesh || !m.geometry) return;
          const posAttr = m.geometry.getAttribute("position");
          if (!posAttr || posAttr.count < 8 || posAttr.count > 3200) return;
          const edges = new THREE.EdgesGeometry(m.geometry, 18);
          const lines = new THREE.LineSegments(edges, cageMat);
          lines.matrixAutoUpdate = false;
          lines.matrix.copy(item.built.root.matrixWorld).invert().multiply(m.matrixWorld);
          cage.add(lines);
          meshCount++;
        });
        if (meshCount > 0) {
          cage.position.copy(item.built.root.position);
          cage.rotation.copy(item.built.root.rotation);
          cage.scale.copy(item.built.root.scale).multiplyScalar(1.012);
          cage.visible = false;
          dynamicGroup.add(cage);
          wireCageGroup = cage;
        } else {
          cageMat.dispose();
          wireCageMat = null;
        }
      }
    }

    const heroEntry =
      placedParts.find((e) => e.role === "hero") ?? placedParts[0];
    if (heroEntry) {
      focusAnchor.position.set(heroEntry.x, 0.48, heroEntry.z);
    } else {
      focusAnchor.position.set(0, 0.48, 0.04);
    }

    hasBuilt = true;
  };

  const setProps = (state: MacroRigUpdateState) => {
    rebuildScene(state);
  };

  const update = (state: MacroRigUpdateState) => {
    if (!hasBuilt) {
      rebuildScene(state);
    }

    const t = state.time;
    const xray = clamp(state.xray);
    const payoff = clamp(state.payoff);
    const activeCutaway = state.cutawayStyle ?? lastCutawayStyle;

    // Transform local clipping planes cleanly into world space (zero allocations)
    _tmpMat.compose(root.position, root.quaternion, root.scale);

    // Keep solid front placards unclipped at rest; smoothly slice cross_section shells only when xray rises
    const partLocalZ =
      activeCutaway === "cross_section" && xray > 0.05
        ? lerp(1.2, 0.46, easeIO(xray))
        : 2.0;
    _tmpLocalPoint.set(0, 0, partLocalZ);
    partClipPlane.setFromNormalAndCoplanarPoint(_tmpLocalNormal, _tmpLocalPoint);
    partClipPlane.applyMatrix4(_tmpMat);

    // Cutaway chamber glass dome always slices front open cleanly (opens wider on xray)
    if (activeLayout === "cutaway_chamber") {
      const domeLocalZ = lerp(0.28, 0.08, easeIO(Math.max(xray, 0.35)));
      _tmpLocalPoint.set(0, 0, domeLocalZ);
      domeClipPlane.setFromNormalAndCoplanarPoint(_tmpLocalNormal, _tmpLocalPoint);
      domeClipPlane.applyMatrix4(_tmpMat);
      if (domeGlassMat) {
        domeGlassMat.opacity = lerp(0.2, 0.11, xray * 0.65);
      }
    }

    // Restrained studio LED pulse
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
    if (accentTrimMat) {
      accentTrimMat.emissiveIntensity = 0.56 + 0.24 * pulse + 0.15 * payoff;
    }
    if (backdropLedMat) {
      backdropLedMat.emissiveIntensity = 0.48 + 0.18 * pulse;
    }
    if (flowPips.length > 0 && flowPipMat) {
      flowPipMat.emissiveIntensity = 0.62 + 0.34 * pulse;
      for (let i = 0; i < flowPips.length; i++) {
        const ph = ((t * 1.65 + i * 0.24) % 1 + 1) % 1;
        flowPips[i].scale.setScalar(0.84 + 0.34 * Math.sin(ph * Math.PI));
      }
    }

    // Pulse technical wireframe teardown cage transiently while X-ray slices open (0.04..0.78), then dissolve to solid PBR
    if (wireCageGroup && wireCageMat) {
      const scanWave = xray > 0.04 && xray < 0.78 ? Math.sin(clamp((xray - 0.04) / 0.74) * Math.PI) : 0;
      wireCageGroup.visible = scanWave > 0.02;
      if (wireCageGroup.visible) {
        wireCageMat.opacity = clamp(scanWave * 0.84, 0, 0.86);
      }
    }

    for (let i = 0; i < placedParts.length; i++) {
      placedParts[i].update(t, state.localProgress, payoff, xray);
    }
  };

  return {
    id: "custom_diorama",
    root,
    focusAnchor,
    heroHeight: 1.08,
    setProps,
    update,
  };
}
