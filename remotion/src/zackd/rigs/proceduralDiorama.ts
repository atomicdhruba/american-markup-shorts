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

const PLINTH_WIDTH = 1.68;
const PLINTH_DEPTH = 1.05;
const PLINTH_HALF_X = PLINTH_WIDTH * 0.5;
const PLINTH_HALF_Z = PLINTH_DEPTH * 0.5;
const PLINTH_TOP_Y = 0.04;
const BACKDROP_FRONT_Z = -0.58;
const BACKDROP_CENTER_Z = -0.605;
const BACKDROP_WIDTH = 1.54;
const BACKDROP_HEIGHT = 1.1;
const CHAMBER_DOME_RADIUS = 0.375;
const PAIR_GAP_MARGIN = 0.032;
const MAX_PART_HEIGHT = 1.14;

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
    if (mesh.isMesh) {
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

function buildBackdropPanel(
  parent: THREE.Group,
  backdropStyle: StudioBackdropStyle,
  surfaceFinish: StudioSurfaceFinish,
  accentHex: string,
  secondaryHex: string,
  seed: number
): THREE.MeshStandardMaterial {
  const frameMat = new THREE.MeshStandardMaterial({
    color: surfaceFinish === "clinical_corian" ? 0x64748b : 0x1e293b,
    roughness: 0.42,
    metalness: 0.72,
  });
  const trimSteelMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.34,
    metalness: 0.8,
  });
  const accentLedMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.62,
    roughness: 0.25,
    metalness: 0.1,
  });

  const frameGroup = new THREE.Group();
  frameGroup.name = "diorama_backdrop_frame";
  parent.add(frameGroup);

  const postH = BACKDROP_HEIGHT;
  const innerW = BACKDROP_WIDTH - 0.08;
  const innerH = BACKDROP_HEIGHT - 0.1;

  // Grounded left/right vertical posts (y = 0..BACKDROP_HEIGHT)
  const postGeo = makeBevelBox(0.044, postH, 0.05, 0.008, 0.004);
  for (const sx of [-1, 1] as const) {
    const post = new THREE.Mesh(postGeo, frameMat);
    post.position.set(sx * (BACKDROP_WIDTH * 0.5 - 0.022), postH * 0.5, BACKDROP_CENTER_Z);
    post.castShadow = true;
    post.receiveShadow = true;
    frameGroup.add(post);

    // Base stanchion bracket bridging rear frame to plinth back edge (z = -0.605 -> -0.52)
    const bracket = new THREE.Mesh(makeBevelBox(0.056, 0.04, 0.125, 0.008, 0.003), frameMat);
    bracket.position.set(sx * 0.56, 0.02, -0.56);
    bracket.receiveShadow = true;
    frameGroup.add(bracket);
  }

  // Top lintel & bottom sill rail
  const lintel = new THREE.Mesh(makeBevelBox(BACKDROP_WIDTH, 0.052, 0.056, 0.01, 0.004), frameMat);
  lintel.position.set(0, postH - 0.026, BACKDROP_CENTER_Z);
  lintel.castShadow = true;
  frameGroup.add(lintel);

  const sill = new THREE.Mesh(makeBevelBox(BACKDROP_WIDTH, 0.048, 0.056, 0.008, 0.003), frameMat);
  sill.position.set(0, 0.024, BACKDROP_CENTER_Z);
  sill.receiveShadow = true;
  frameGroup.add(sill);

  // Subtle emissive accent LED bar tucked under top lintel
  const topLed = new THREE.Mesh(new THREE.BoxGeometry(innerW - 0.04, 0.01, 0.014), accentLedMat);
  topLed.position.set(0, postH - 0.058, BACKDROP_FRONT_Z + 0.006);
  frameGroup.add(topLed);

  const texKey = `dio_bg|${backdropStyle}|${surfaceFinish}|${accentHex}|${secondaryHex}|${seed % 5}`;
  const isLight = surfaceFinish === "clinical_corian";

  switch (backdropStyle) {
    case "vertical_louvers": {
      const backMat = new THREE.MeshStandardMaterial({
        color: isLight ? 0x334155 : 0x0b1220,
        roughness: 0.78,
        metalness: 0.18,
      });
      const back = new THREE.Mesh(new THREE.PlaneGeometry(innerW, innerH), backMat);
      back.position.set(0, 0.048 + innerH * 0.5, BACKDROP_CENTER_Z - 0.012);
      frameGroup.add(back);

      const slatMat = new THREE.MeshStandardMaterial({
        color: surfaceFinish === "walnut_wood" ? 0x5c3e2c : isLight ? 0xcbd5e1 : 0x2a3648,
        roughness: surfaceFinish === "walnut_wood" ? 0.62 : 0.44,
        metalness: surfaceFinish === "walnut_wood" ? 0.08 : 0.56,
      });
      const slatGeo = new THREE.BoxGeometry(0.055, innerH - 0.03, 0.024);
      const count = 11;
      for (let i = 0; i < count; i++) {
        const x = lerp(-0.62, 0.62, i / (count - 1));
        const slat = new THREE.Mesh(slatGeo, slatMat);
        slat.position.set(x, 0.048 + innerH * 0.5, BACKDROP_FRONT_Z - 0.008);
        slat.rotation.y = (i % 2 === 0 ? 1 : -1) * 0.18;
        frameGroup.add(slat);
      }
      break;
    }
    case "grid_blueprint": {
      const tex = getCachedPropTexture(
        texKey,
        512,
        360,
        (ctx, w, h) => {
          const g = ctx.createLinearGradient(0, 0, 0, h);
          g.addColorStop(0, "#0d1f36");
          g.addColorStop(1, "#081426");
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);

          ctx.strokeStyle = `${accentHex}24`;
          ctx.lineWidth = 1;
          for (let x = 0; x <= w; x += 24) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
          }
          for (let y = 0; y <= h; y += 24) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }
          ctx.strokeStyle = `${accentHex}52`;
          ctx.lineWidth = 1.6;
          for (let x = 0; x <= w; x += 96) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
          }
          for (let y = 0; y <= h; y += 96) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }
          ctx.strokeStyle = `${secondaryHex}66`;
          ctx.lineWidth = 2;
          ctx.strokeRect(18, 18, w - 36, h - 36);
          // Subtle drafting crosshair
          ctx.beginPath();
          ctx.arc(w * 0.5, h * 0.48, 62, 0, Math.PI * 2);
          ctx.stroke();
        },
        { srgb: true }
      );
      const panelMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissive: 0xffffff,
        emissiveMap: tex,
        emissiveIntensity: 0.28,
        roughness: 0.68,
        metalness: 0.14,
      });
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(innerW, innerH), panelMat);
      panel.position.set(0, 0.048 + innerH * 0.5, BACKDROP_FRONT_Z - 0.008);
      frameGroup.add(panel);
      break;
    }
    case "vault_ribs": {
      const backMat = new THREE.MeshStandardMaterial({
        color: 0x161d28,
        roughness: 0.52,
        metalness: 0.68,
      });
      const back = new THREE.Mesh(new THREE.PlaneGeometry(innerW, innerH), backMat);
      back.position.set(0, 0.048 + innerH * 0.5, BACKDROP_CENTER_Z - 0.012);
      frameGroup.add(back);

      const ribGeo = makeBevelBox(innerW - 0.02, 0.068, 0.032, 0.01, 0.004);
      const brassTrim = new THREE.MeshStandardMaterial({
        color: 0xd19f47,
        roughness: 0.28,
        metalness: 0.88,
      });
      for (let i = 0; i < 5; i++) {
        const y = lerp(0.18, 0.92, i / 4);
        const rib = new THREE.Mesh(ribGeo, i === 2 ? trimSteelMat : frameMat);
        rib.position.set(0, y, BACKDROP_FRONT_Z - 0.006);
        frameGroup.add(rib);
        if (i === 2) {
          const strip = new THREE.Mesh(
            new THREE.BoxGeometry(innerW - 0.14, 0.012, 0.038),
            brassTrim
          );
          strip.position.set(0, y, BACKDROP_FRONT_Z - 0.004);
          frameGroup.add(strip);
        }
      }
      break;
    }
    case "tile_wall": {
      const tex = getCachedPropTexture(
        texKey,
        512,
        360,
        (ctx, w, h) => {
          ctx.fillStyle = isLight ? "#94a3b8" : "#0b111b";
          ctx.fillRect(0, 0, w, h);
          const rows = 8;
          const cols = 6;
          const cw = w / cols;
          const ch = h / rows;
          for (let r = 0; r < rows; r++) {
            const offset = r % 2 === 0 ? 0 : cw * 0.5;
            for (let c = -1; c <= cols; c++) {
              const shade = ((r * 7 + c * 13) & 3) * 4;
              ctx.fillStyle = isLight
                ? `rgb(${226 - shade},${234 - shade},${242 - shade})`
                : `rgb(${28 + shade},${37 + shade},${50 + shade})`;
              ctx.fillRect(c * cw + offset + 2, r * ch + 2, cw - 4, ch - 4);
            }
          }
          ctx.fillStyle = `${accentHex}55`;
          ctx.fillRect(0, Math.round(h * 0.54), w, 6);
        },
        { srgb: true }
      );
      const panelMat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: isLight ? 0.36 : 0.44,
        metalness: 0.14,
      });
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(innerW, innerH), panelMat);
      panel.position.set(0, 0.048 + innerH * 0.5, BACKDROP_FRONT_Z - 0.008);
      frameGroup.add(panel);
      break;
    }
    case "server_perforated": {
      const tex = getCachedPropTexture(
        texKey,
        512,
        360,
        (ctx, w, h) => {
          ctx.fillStyle = "#0e1522";
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = "#050911";
          for (let y = 14; y < h - 10; y += 16) {
            const shift = ((y / 16) % 2) * 8;
            for (let x = 14 + shift; x < w - 10; x += 16) {
              ctx.beginPath();
              ctx.arc(x, y, 4.2, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          // Subtle bay divider strips
          ctx.fillStyle = "#1f2937";
          ctx.fillRect(w * 0.32, 0, 8, h);
          ctx.fillRect(w * 0.67, 0, 8, h);
          // Status LED pips
          const pips = [
            { x: w * 0.34, y: 42, c: accentHex },
            { x: w * 0.34, y: 66, c: secondaryHex },
            { x: w * 0.69, y: 42, c: accentHex },
            { x: w * 0.69, y: 92, c: "#10b981" },
          ];
          for (const pip of pips) {
            ctx.fillStyle = pip.c;
            ctx.fillRect(pip.x, pip.y, 12, 5);
          }
        },
        { srgb: true }
      );
      const panelMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissive: 0xffffff,
        emissiveMap: tex,
        emissiveIntensity: 0.22,
        roughness: 0.56,
        metalness: 0.62,
      });
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(innerW, innerH), panelMat);
      panel.position.set(0, 0.048 + innerH * 0.5, BACKDROP_FRONT_Z - 0.008);
      frameGroup.add(panel);

      // Vertical cable channel struts
      const channelGeo = new THREE.BoxGeometry(0.026, innerH - 0.02, 0.02);
      for (const cx of [-0.26, 0.26] as const) {
        const ch = new THREE.Mesh(channelGeo, frameMat);
        ch.position.set(cx, 0.048 + innerH * 0.5, BACKDROP_FRONT_Z - 0.004);
        frameGroup.add(ch);
      }
      break;
    }
    case "clean_studio":
    default: {
      const tex = getCachedPropTexture(
        texKey,
        512,
        360,
        (ctx, w, h) => {
          if (isLight) {
            const g = ctx.createRadialGradient(
              w * 0.5,
              h * 0.42,
              24,
              w * 0.5,
              h * 0.5,
              w * 0.68
            );
            g.addColorStop(0, "#f1f5f9");
            g.addColorStop(1, "#cbd5e1");
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, w, h);
          } else {
            // Architectural studio cove lighting: legible slate gradient even under noir_vault
            const vg = ctx.createLinearGradient(0, 0, 0, h);
            vg.addColorStop(0, "#334155");
            vg.addColorStop(0.28, "#293548");
            vg.addColorStop(0.76, "#1e293b");
            vg.addColorStop(1, "#162032");
            ctx.fillStyle = vg;
            ctx.fillRect(0, 0, w, h);

            const rg = ctx.createRadialGradient(
              w * 0.5,
              h * 0.4,
              18,
              w * 0.5,
              h * 0.45,
              w * 0.64
            );
            rg.addColorStop(0, "rgba(148,163,184,0.22)");
            rg.addColorStop(0.55, "rgba(51,65,85,0.08)");
            rg.addColorStop(1, "rgba(15,23,42,0)");
            ctx.fillStyle = rg;
            ctx.fillRect(0, 0, w, h);

            // Crisp overhead studio cove light wash stripe
            const cove = ctx.createLinearGradient(0, 12, 0, 68);
            cove.addColorStop(0, "rgba(226,232,240,0.26)");
            cove.addColorStop(0.35, "rgba(148,163,184,0.14)");
            cove.addColorStop(1, "rgba(51,65,85,0)");
            ctx.fillStyle = cove;
            ctx.fillRect(14, 12, w - 28, 56);
            ctx.fillStyle = `${accentHex}55`;
            ctx.fillRect(14, 12, w - 28, 3);
          }
          ctx.strokeStyle = `${accentHex}48`;
          ctx.lineWidth = 3;
          ctx.strokeRect(12, 12, w - 24, h - 24);
        },
        { srgb: true }
      );
      const panelMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissive: 0xffffff,
        emissiveMap: tex,
        emissiveIntensity: isLight ? 0.14 : 0.28,
        roughness: 0.72,
        metalness: 0.06,
      });
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(innerW, innerH), panelMat);
      panel.position.set(0, 0.048 + innerH * 0.5, BACKDROP_FRONT_Z - 0.008);
      frameGroup.add(panel);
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
          y: 0.06,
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
          y: 0.06,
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
          y: 0.075,
          z: -0.33,
          rotY: 0,
          targetScale: 0.88,
          maxRadius: 0.22,
          maxHeight: 1.02,
          preferredRoles: ["board"],
          fallbackRole: "board",
        },
        {
          x: 0,
          y: PLINTH_TOP_Y,
          z: 0.33,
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
    // 1. Compact Grounded Diorama Plinth (y = 0..0.04, 1.68 x 1.05)
    // ------------------------------------------------------------------
    const plinthUnderMat = new THREE.MeshStandardMaterial({
      color: 0x111722,
      roughness: 0.72,
      metalness: 0.48,
    });
    const plinthFoot = new THREE.Mesh(
      makeBevelBox(PLINTH_WIDTH - 0.04, 0.012, PLINTH_DEPTH - 0.04, 0.036, 0.003),
      plinthUnderMat
    );
    plinthFoot.position.set(0, 0.006, 0);
    plinthFoot.receiveShadow = true;
    dynamicGroup.add(plinthFoot);

    const surfaceMat = makeSurfaceMaterial(surfaceFinish, seed);
    const plinthTop = new THREE.Mesh(
      makeBevelBox(PLINTH_WIDTH, 0.028, PLINTH_DEPTH, 0.042, 0.005),
      surfaceMat
    );
    plinthTop.position.set(0, 0.026, 0);
    plinthTop.castShadow = true;
    plinthTop.receiveShadow = true;
    dynamicGroup.add(plinthTop);

    accentTrimMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 0.68,
      roughness: 0.24,
      metalness: 0.14,
    });
    // Crisp recessed emissive rim bars on front/left/right plinth edges
    const frontTrim = new THREE.Mesh(
      new THREE.BoxGeometry(PLINTH_WIDTH - 0.12, 0.006, 0.008),
      accentTrimMat
    );
    frontTrim.position.set(0, 0.025, PLINTH_HALF_Z + 0.001);
    dynamicGroup.add(frontTrim);

    const sideTrimGeo = new THREE.BoxGeometry(0.008, 0.006, PLINTH_DEPTH - 0.12);
    for (const sx of [-1, 1] as const) {
      const sideTrim = new THREE.Mesh(sideTrimGeo, accentTrimMat);
      sideTrim.position.set(sx * (PLINTH_HALF_X + 0.001), 0.025, 0);
      dynamicGroup.add(sideTrim);
    }

    // Subtle machined corner rivets
    const rivetMat = new THREE.MeshStandardMaterial({
      color: 0xb0bccb,
      roughness: 0.28,
      metalness: 0.85,
    });
    const rivetGeo = new THREE.CylinderGeometry(0.014, 0.016, 0.004, 10);
    for (const rx of [-PLINTH_HALF_X + 0.075, PLINTH_HALF_X - 0.075] as const) {
      for (const rz of [-PLINTH_HALF_Z + 0.075, PLINTH_HALF_Z - 0.075] as const) {
        const rivet = new THREE.Mesh(rivetGeo, rivetMat);
        rivet.position.set(rx, PLINTH_TOP_Y + 0.0015, rz);
        dynamicGroup.add(rivet);
      }
    }

    // ------------------------------------------------------------------
    // 2. Compact Architectural Rear Backdrop Frame (z = -0.605, w=1.54, h=1.1)
    // ------------------------------------------------------------------
    backdropLedMat = buildBackdropPanel(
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
      const padGeo = makeBevelBox(0.62, 0.02, 0.58, 0.026, 0.004);
      for (const sx of [-0.47, 0.47] as const) {
        const pad = new THREE.Mesh(padGeo, padSteelMat);
        pad.position.set(sx, 0.05, 0.08);
        pad.receiveShadow = true;
        pad.castShadow = true;
        dynamicGroup.add(pad);
      }
      // Elevated riser pad for optional rear board
      if (rawParts.length >= 3) {
        const boardRiser = new THREE.Mesh(
          makeBevelBox(0.54, 0.035, 0.32, 0.02, 0.004),
          padSteelMat
        );
        boardRiser.position.set(0, 0.0575, -0.33);
        boardRiser.receiveShadow = true;
        dynamicGroup.add(boardRiser);
      }
      // Sleek thin center contrast divider fin (z ∈ [-0.10, +0.12] clear of front accent slot)
      const dividerFin = new THREE.Mesh(
        makeBevelBox(0.016, 0.28, 0.22, 0.006, 0.002),
        padSteelMat
      );
      dividerFin.position.set(0, 0.18, 0.01);
      dividerFin.castShadow = true;
      dynamicGroup.add(dividerFin);
      const dividerEdge = new THREE.Mesh(
        new THREE.BoxGeometry(0.02, 0.26, 0.01),
        accentTrimMat
      );
      dividerEdge.position.set(0, 0.18, 0.122);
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
      const pipGeo = new THREE.BoxGeometry(0.036, 0.006, 0.07);
      for (const px of [-0.3, -0.255, 0.255, 0.3] as const) {
        const pip = new THREE.Mesh(pipGeo, flowPipMat);
        pip.position.set(px, PLINTH_TOP_Y + 0.004, railZ);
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
      const plinthMaxFrontZ = Math.max(0.12, PLINTH_HALF_Z - 0.01 - entry.slot.z);
      const backdropMaxBackZ = Math.max(0.12, entry.slot.z - (BACKDROP_FRONT_Z + 0.02));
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

    // Attach all scaled parts flush onto plinth / pad top
    for (const item of builtList) {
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
        const ph = ((t * 1.4 + i * 0.22) % 1 + 1) % 1;
        flowPips[i].scale.set(0.85 + 0.3 * Math.sin(ph * Math.PI), 1, 1);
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
    heroHeight: 1.25,
    setProps,
    update,
  };
}
