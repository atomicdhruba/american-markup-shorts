import * as THREE from "three";
import {
  cleanPropText,
  getCachedPropTexture,
} from "../propCanvas";
import { clamp, easeIO, lerp, mulberry32 } from "../studioCore";

export interface BuiltStudioPart {
  readonly root: THREE.Group;
  readonly boundsRadius: number;
  readonly heroHeight: number;
  readonly update: (t: number, localProgress: number, payoff: number, xray: number) => void;
}

export interface BuildStudioPartInput {
  readonly part: string;
  readonly finish: string;
  readonly motion: string;
  readonly label: string;
  readonly value: string;
  readonly fillRatio: number; // 0.08..1.0
  readonly accentColor: string;
  readonly secondaryColor: string;
  readonly colorwayIndex: number;
  readonly seed: number;
  readonly cutawayStyle: "cross_section" | "exploded" | "xray_shell";
  readonly clipPlanes: readonly THREE.Plane[];
}

export const CONSUMER_PART_KINDS = [
  "coffee_cup_cutaway",
  "pharma_autoinjector_pen",
  "pharma_vial_tray",
  "gpu_heatsink_module",
  "water_cooling_tower",
  "fuel_pump_unit",
  "oil_barrel_drum",
  "smartphone_slate",
  "curved_tv_monitor",
  "prescription_bottle",
  "grocery_carton_pack",
  "aluminum_soda_can",
  "sneaker_display_box",
  "graduation_cap_scroll",
] as const;

export type ConsumerPartKind = (typeof CONSUMER_PART_KINDS)[number];

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function safeHex(raw: string | undefined, fallback: string): string {
  const s = String(raw ?? "").trim();
  return HEX_RE.test(s) ? s : fallback;
}

function hexToColor(hex: string, fallback: number): THREE.Color {
  return HEX_RE.test(hex) ? new THREE.Color(hex) : new THREE.Color(fallback);
}

interface FinishSpec {
  readonly color: number;
  readonly roughness: number;
  readonly metalness: number;
  readonly transparent?: boolean;
  readonly opacity?: number;
  readonly tintable?: boolean;
}

const FINISH_PALETTE: Readonly<Record<string, FinishSpec>> = {
  brushed_steel: { color: 0xb0bccb, roughness: 0.34, metalness: 0.8, tintable: true },
  anodized_dark: { color: 0x26303e, roughness: 0.44, metalness: 0.68, tintable: true },
  matte_ceramic: { color: 0xe6e2d8, roughness: 0.8, metalness: 0.04, tintable: true },
  smoked_glass: {
    color: 0xdbeafe,
    roughness: 0.14,
    metalness: 0.15,
    transparent: true,
    opacity: 0.24,
  },
  copper_brass: { color: 0xcf8d4e, roughness: 0.28, metalness: 0.86 },
  pharma_amber: {
    color: 0xd97706,
    roughness: 0.2,
    metalness: 0.06,
    transparent: true,
    opacity: 0.66,
  },
  clinical_white: { color: 0xf1f5f9, roughness: 0.68, metalness: 0.06 },
  cash_green: { color: 0x10b981, roughness: 0.46, metalness: 0.28 },
  alert_coral: { color: 0xef4444, roughness: 0.46, metalness: 0.18 },
  ice_cyan: { color: 0x38bdf8, roughness: 0.34, metalness: 0.3 },
  gold_alloy: { color: 0xe0b34a, roughness: 0.26, metalness: 0.88 },
};

const COLORWAY_SHIFTS = [0x000000, -0x060402, 0x050300, -0x080806] as const;

function applyColorwayShift(baseHex: number, colorwayIndex: number, enabled: boolean): number {
  if (!enabled) return baseHex;
  const idx = ((Math.trunc(colorwayIndex) % COLORWAY_SHIFTS.length) + COLORWAY_SHIFTS.length) % COLORWAY_SHIFTS.length;
  const delta = COLORWAY_SHIFTS[idx];
  const r = clamp(((baseHex >> 16) & 0xff) + ((delta >> 16) & 0xff), 18, 248);
  const g = clamp(((baseHex >> 8) & 0xff) + ((delta >> 8) & 0xff), 18, 248);
  const b = clamp((baseHex & 0xff) + (delta & 0xff), 18, 248);
  return (r << 16) | (g << 8) | b;
}

function clipSpread(input: BuildStudioPartInput): Partial<THREE.MeshStandardMaterialParameters> {
  return input.clipPlanes.length > 0 ? { clippingPlanes: [...input.clipPlanes] } : {};
}

function makeFinishMat(
  finish: string,
  colorwayIndex: number,
  overrides?: THREE.MeshStandardMaterialParameters
): THREE.MeshStandardMaterial {
  const spec = FINISH_PALETTE[finish] ?? FINISH_PALETTE.brushed_steel;
  const color = applyColorwayShift(spec.color, colorwayIndex, Boolean(spec.tintable));
  return new THREE.MeshStandardMaterial({
    color,
    roughness: spec.roughness,
    metalness: spec.metalness,
    transparent: spec.transparent ?? false,
    opacity: spec.opacity ?? 1,
    depthWrite: spec.transparent ? false : true,
    ...overrides,
  });
}

function makeGlassMat(
  input: BuildStudioPartInput,
  opacity = 0.24,
  color = 0xdbeafe
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    transparent: true,
    opacity,
    roughness: 0.14,
    metalness: 0.15,
    depthWrite: false,
    side: THREE.DoubleSide,
    ...clipSpread(input),
  });
}

function makeBevelBox(
  w: number,
  h: number,
  d: number,
  radius = 0.02,
  bevel = 0.006
): THREE.BufferGeometry {
  const b = Math.min(bevel, w * 0.16, h * 0.16, d * 0.24);
  const iw = Math.max(0.006, w - b * 2);
  const ih = Math.max(0.006, h - b * 2);
  const r = Math.max(0.002, Math.min(radius, iw * 0.45, ih * 0.45));
  const hw = iw / 2;
  const hh = ih / 2;
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.004, d - b * 2),
    bevelEnabled: b > 0.001,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 1,
    curveSegments: 3,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

function buildInputKey(tag: string, input: BuildStudioPartInput): string {
  return [
    "spc",
    tag,
    cleanPropText(input.label, 20),
    cleanPropText(input.value, 16),
    Math.round(clamp(input.fillRatio, 0.08, 1) * 100),
    safeHex(input.accentColor, "#38bdf8"),
    safeHex(input.secondaryColor, "#0f172a"),
    input.colorwayIndex,
    input.seed,
  ].join("|");
}

function makePlacardTexture(
  input: BuildStudioPartInput,
  tag: string,
  w = 256,
  h = 96
): THREE.CanvasTexture {
  const label = cleanPropText(input.label || "METRIC", 18).toUpperCase();
  const value = cleanPropText(input.value || "100%", 14).toUpperCase();
  const accent = safeHex(input.accentColor, "#38bdf8");
  const secondary = safeHex(input.secondaryColor, "#0f172a");
  return getCachedPropTexture(
    buildInputKey(`placard_${tag}`, input),
    w,
    h,
    (ctx, cw, ch) => {
      const gr = ctx.createLinearGradient(0, 0, 0, ch);
      gr.addColorStop(0, "#101b2c");
      gr.addColorStop(1, "#070d16");
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, cw, ch);

      ctx.fillStyle = accent;
      ctx.fillRect(0, 0, Math.round(cw * 0.045), ch);
      ctx.fillStyle = secondary;
      ctx.fillRect(cw - Math.round(cw * 0.025), 0, Math.round(cw * 0.025), ch);

      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 3;
      ctx.strokeRect(2, 2, cw - 4, ch - 4);

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#94a3b8";
      ctx.font = `800 ${Math.round(ch * 0.23)}px monospace`;
      ctx.fillText(label, cw * 0.51, ch * 0.3, cw * 0.84);

      ctx.fillStyle = "#f8fafc";
      ctx.font = `900 ${Math.round(ch * (value.length > 9 ? 0.33 : 0.42))}px sans-serif`;
      ctx.fillText(value, cw * 0.51, ch * 0.69, cw * 0.84);
      ctx.textAlign = "left";
    },
    { srgb: true }
  );
}

function createFrontPlacard(
  input: BuildStudioPartInput,
  tag: string,
  width: number,
  height: number,
  frameMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const backing = new THREE.Mesh(
    makeBevelBox(width + 0.018, height + 0.018, 0.022, 0.012, 0.004),
    frameMat
  );
  backing.castShadow = true;
  backing.receiveShadow = true;
  g.add(backing);

  const tex = makePlacardTexture(input, tag, 256, 96);
  const faceMat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.78,
    metalness: 0.05,
    emissive: 0xffffff,
    emissiveMap: tex,
    emissiveIntensity: 0.16,
  });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), faceMat);
  face.position.z = 0.013;
  g.add(face);
  return g;
}

function computeMotionTerms(
  motion: string,
  t: number,
  payoff: number,
  xray: number,
  cutawayStyle: BuildStudioPartInput["cutawayStyle"]
): {
  spin: number;
  piston: number;
  fillWave: number;
  flowPhase: number;
  pulse: number;
  explodeLift: number;
  shellFade: number;
  stampDrop: number;
  floatBob: number;
} {
  const p = clamp(payoff);
  const x = clamp(xray);
  const baseExplode =
    cutawayStyle === "exploded" ? 0.55 + 0.45 * Math.max(p, x) : motion === "xray_explode" ? Math.max(p, x) : x * 0.65;
  const shellFade =
    cutawayStyle === "xray_shell" ? clamp(0.45 + 0.55 * Math.max(x, p * 0.75)) : x * 0.85;
  const spinSpeed = motion === "spin_mechanism" ? 3.2 : 1.05;
  const piston =
    motion === "piston_compress"
      ? clamp(0.2 + 0.65 * easeIO(p) + 0.15 * Math.sin(t * 2.6))
      : clamp(0.15 + 0.7 * easeIO(p));
  const fillWave =
    motion === "fluid_fill"
      ? 0.045 * Math.sin(t * 3.1)
      : 0.014 * Math.sin(t * 2.0);
  const flowPhase = motion === "flow_stream" ? (t * 0.9) % 1 : (t * 0.42) % 1;
  const pulse =
    motion === "needle_surge"
      ? 0.5 + 0.5 * Math.sin(t * 5.2)
      : 0.5 + 0.5 * Math.sin(t * 2.4);
  const stampDrop =
    motion === "stamp_impact"
      ? easeIO(clamp((p - 0.18) / 0.45))
      : easeIO(p);
  const floatBob =
    motion === "float_inspect"
      ? 0.018 + 0.014 * Math.sin(t * 2.1)
      : 0;
  return {
    spin: t * spinSpeed,
    piston,
    fillWave,
    flowPhase,
    pulse,
    explodeLift: clamp(baseExplode),
    shellFade,
    stampDrop,
    floatBob,
  };
}

function addCutawaySeamBars(
  parent: THREE.Object3D,
  radius: number,
  yBottom: number,
  yTop: number,
  openHalfAngle: number,
  mat: THREE.Material
): void {
  const h = yTop - yBottom;
  const barGeo = new THREE.BoxGeometry(0.013, h, 0.02);
  for (const sgn of [-1, 1] as const) {
    const a = sgn * openHalfAngle;
    const bar = new THREE.Mesh(barGeo, mat);
    bar.position.set(Math.sin(a) * radius, (yBottom + yTop) * 0.5, Math.cos(a) * radius);
    bar.rotation.y = a;
    parent.add(bar);
  }
}

function makeBrushedMetalMat(input: BuildStudioPartInput, fallbackFinish: string): THREE.MeshStandardMaterial {
  const tex = getCachedPropTexture(
    `spc_brushed|${input.seed}|${input.finish}`,
    128,
    128,
    (ctx, w, h) => {
      const r = mulberry32(input.seed + 13);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 2) {
        const v = 112 + Math.floor(r() * 32);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(0, y, w, 1);
      }
    },
    { srgb: false, repeat: [1, 1] }
  );
  return makeFinishMat(input.finish || fallbackFinish, input.colorwayIndex, {
    bumpMap: tex,
    bumpScale: 0.005,
  });
}

// =====================================================================
// 1. COFFEE CUP CUTAWAY
// =====================================================================
function buildCoffeeCupCutaway(input: BuildStudioPartInput): BuiltStudioPart {
  const root = new THREE.Group();
  root.name = "coffee_cup_cutaway";

  const accentHex = safeHex(input.accentColor, "#f59e0b");
  const accentMat = new THREE.MeshStandardMaterial({
    color: hexToColor(accentHex, 0xf59e0b),
    roughness: 0.42,
    metalness: 0.16,
  });
  const baseMat = makeFinishMat("anodized_dark", input.colorwayIndex);
  const ceramicMat = makeFinishMat("matte_ceramic", input.colorwayIndex, {
    side: THREE.DoubleSide,
  });
  const innerMat = new THREE.MeshStandardMaterial({
    color: 0xd6cfc2,
    roughness: 0.88,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const trimMat = makeFinishMat("copper_brass", input.colorwayIndex);
  const glassMat = makeGlassMat(input, 0.24, 0xdbeafe);
  const lidMat = makeFinishMat("anodized_dark", input.colorwayIndex);
  const coffeeMat = new THREE.MeshStandardMaterial({
    color: 0x3b2314,
    roughness: 0.28,
    metalness: 0.08,
  });
  const cremaMat = new THREE.MeshStandardMaterial({
    color: 0xd9a774,
    roughness: 0.72,
    metalness: 0.02,
  });
  const steamMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.28,
    roughness: 0.9,
    depthWrite: false,
  });

  // Grounded coaster base at y = 0..0.04
  const coaster = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.255, 0.04, 20), baseMat);
  coaster.position.y = 0.02;
  coaster.castShadow = true;
  coaster.receiveShadow = true;
  root.add(coaster);

  const coasterRing = new THREE.Mesh(new THREE.TorusGeometry(0.242, 0.006, 8, 20), trimMat);
  coasterRing.rotation.x = Math.PI / 2;
  coasterRing.position.y = 0.04;
  root.add(coasterRing);

  const cupGroup = new THREE.Group();
  root.add(cupGroup);

  const openHalf = 0.36 * Math.PI;
  const cupPts: THREE.Vector2[] = [
    new THREE.Vector2(0.004, 0.042),
    new THREE.Vector2(0.14, 0.042),
    new THREE.Vector2(0.165, 0.24),
    new THREE.Vector2(0.195, 0.48),
    new THREE.Vector2(0.214, 0.68),
    new THREE.Vector2(0.224, 0.692),
  ];
  const outerShell = new THREE.Mesh(
    new THREE.LatheGeometry(cupPts, 18, openHalf, Math.PI * 2 - openHalf * 2),
    ceramicMat
  );
  outerShell.castShadow = true;
  outerShell.receiveShadow = true;
  cupGroup.add(outerShell);

  const innerPts = cupPts.map((p) => new THREE.Vector2(Math.max(0.004, p.x - 0.014), p.y + 0.008));
  const innerShell = new THREE.Mesh(
    new THREE.LatheGeometry(innerPts, 18, openHalf, Math.PI * 2 - openHalf * 2),
    innerMat
  );
  cupGroup.add(innerShell);

  const innerCupRadiusAt = (y: number): number => {
    const minPt = innerPts[1];
    if (y <= minPt.y) return minPt.x;
    for (let i = 1; i < innerPts.length - 1; i++) {
      const a = innerPts[i];
      const b = innerPts[i + 1];
      if (y <= b.y) {
        const tSeg = (y - a.y) / Math.max(0.0001, b.y - a.y);
        return lerp(a.x, b.x, tSeg);
      }
    }
    return innerPts[innerPts.length - 1].x;
  };

  // Thick slice seam bars angled along taper
  const seamBar = (sgn: number) => {
    const xBot = Math.sin(sgn * openHalf) * 0.138;
    const zBot = Math.cos(sgn * openHalf) * 0.138;
    const xTop = Math.sin(sgn * openHalf) * 0.21;
    const zTop = Math.cos(sgn * openHalf) * 0.21;
    const p0 = new THREE.Vector3(xBot, 0.045, zBot);
    const p1 = new THREE.Vector3(xTop, 0.682, zTop);
    const mid = p0.clone().add(p1).multiplyScalar(0.5);
    const len = p0.distanceTo(p1);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.015, len, 0.022), trimMat);
    m.position.copy(mid);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize());
    cupGroup.add(m);
  };
  seamBar(-1);
  seamBar(1);

  // Front clipped glass cutaway window
  const frontGlass = new THREE.Mesh(
    new THREE.LatheGeometry(cupPts, 14, -openHalf, openHalf * 2),
    glassMat
  );
  cupGroup.add(frontGlass);

  // Insulated kraft sleeve wrapping back & sides
  const sleeveTex = getCachedPropTexture(
    buildInputKey("coffee_sleeve", input),
    256,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = "#b58454";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#8a5c32";
      for (let x = 0; x < w; x += 14) {
        ctx.fillRect(x, 0, 5, h);
      }
      ctx.fillStyle = "#1f140d";
      ctx.fillRect(0, Math.round(h * 0.26), w, Math.round(h * 0.48));
      ctx.fillStyle = accentHex;
      ctx.fillRect(0, Math.round(h * 0.24), w, 4);
      ctx.fillRect(0, Math.round(h * 0.74), w, 4);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#f8fafc";
      ctx.font = "900 22px sans-serif";
      ctx.fillText(cleanPropText(input.label || "ROAST", 14).toUpperCase(), w * 0.5, h * 0.43, w * 0.8);
      ctx.fillStyle = accentHex;
      ctx.font = "800 18px monospace";
      ctx.fillText(cleanPropText(input.value || "$6.50", 12).toUpperCase(), w * 0.5, h * 0.63, w * 0.8);
      ctx.textAlign = "left";
    },
    { srgb: true }
  );
  const sleeveMat = new THREE.MeshStandardMaterial({
    map: sleeveTex,
    roughness: 0.86,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const sleevePts: THREE.Vector2[] = [
    new THREE.Vector2(0.172, 0.22),
    new THREE.Vector2(0.194, 0.46),
  ];
  const sleeve = new THREE.Mesh(
    new THREE.LatheGeometry(sleevePts, 18, openHalf, Math.PI * 2 - openHalf * 2),
    sleeveMat
  );
  cupGroup.add(sleeve);

  // Dynamic coffee liquid + crema column inside
  const liquidGroup = new THREE.Group();
  cupGroup.add(liquidGroup);
  const coffeeCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.125, 1, 20), coffeeMat);
  coffeeCyl.position.y = 0.5;
  liquidGroup.add(coffeeCyl);

  const cremaDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.164, 0.032, 20), cremaMat);
  cupGroup.add(cremaDisc);

  // Bubble spheres on top of crema (in cupGroup so spheres never squash with liquid scale)
  const bubbles: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.013 + (i % 2) * 0.005, 8, 6), accentMat);
    const a = (i - 1) * 0.65;
    b.position.set(Math.sin(a) * 0.065, 0.4, Math.cos(a) * 0.055 + 0.03);
    cupGroup.add(b);
    bubbles.push(b);
  }

  // Stepped sip lid lifting on explode
  const lidGroup = new THREE.Group();
  root.add(lidGroup);
  const lidPts: THREE.Vector2[] = [
    new THREE.Vector2(0.228, 0.684),
    new THREE.Vector2(0.236, 0.718),
    new THREE.Vector2(0.214, 0.735),
    new THREE.Vector2(0.194, 0.79),
    new THREE.Vector2(0.02, 0.794),
    new THREE.Vector2(0.004, 0.794),
  ];
  const lid = new THREE.Mesh(new THREE.LatheGeometry(lidPts, 18), lidMat);
  lid.castShadow = true;
  lidGroup.add(lid);

  const sipTab = new THREE.Mesh(makeBevelBox(0.075, 0.02, 0.05, 0.008, 0.003), accentMat);
  sipTab.position.set(0, 0.8, 0.145);
  lidGroup.add(sipTab);

  // Rising steam rings above sip hole
  const steamRings: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.008, 6, 12), steamMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.86 + i * 0.06, 0.06);
    root.add(ring);
    steamRings.push(ring);
  }

  // Front crisp angled placard on coaster edge
  const placard = createFrontPlacard(input, "coffee", 0.3, 0.1, baseMat);
  placard.position.set(0, 0.088, 0.225);
  placard.rotation.x = -0.34;
  root.add(placard);

  const baseFill = clamp(input.fillRatio, 0.12, 0.96);

  return {
    root,
    boundsRadius: 0.32,
    heroHeight: 0.98,
    update(t, localProgress, payoff, xray) {
      const m = computeMotionTerms(input.motion, t, payoff, xray, input.cutawayStyle);
      const entry = easeIO(clamp(localProgress * 1.4));
      const fill = clamp(lerp(0.14, baseFill, entry) + m.fillWave * 0.5, 0.1, 0.94);
      const liquidH = lerp(0.08, 0.57, fill);
      const liquidTopY = 0.052 + liquidH;
      const maxRScale = Math.max(0.65, (innerCupRadiusAt(liquidTopY) - 0.006) / 0.165);
      const rScale = Math.min(lerp(0.84, 1.04, fill), maxRScale);
      liquidGroup.position.y = 0.052;
      liquidGroup.scale.set(rScale, liquidH, rScale);
      cremaDisc.position.y = liquidTopY + 0.014;
      cremaDisc.scale.set(rScale, 1, rScale);

      bubbles.forEach((b, i) => {
        b.position.y = liquidTopY + 0.036 + Math.sin(t * 2.8 + i * 2.1) * 0.006;
      });

      cupGroup.position.y = m.floatBob;
      lidGroup.position.y = m.floatBob + m.explodeLift * 0.14;
      lidGroup.rotation.y = input.motion === "spin_mechanism" ? m.spin * 0.25 : 0;

      frontGlass.visible = input.cutawayStyle !== "exploded" || xray < 0.8;
      glassMat.opacity = lerp(0.28, 0.08, m.explodeLift * 0.65);

      if (input.cutawayStyle === "xray_shell") {
        ceramicMat.transparent = m.shellFade > 0.08;
        ceramicMat.opacity = lerp(1, 0.26, m.shellFade);
        ceramicMat.depthWrite = ceramicMat.opacity > 0.72;
        sleeveMat.transparent = m.shellFade > 0.08;
        sleeveMat.opacity = lerp(1, 0.22, m.shellFade);
        sleeveMat.depthWrite = sleeveMat.opacity > 0.72;
      }

      steamRings.forEach((r, i) => {
        const ph = (m.flowPhase + i / steamRings.length) % 1;
        r.position.y = 0.84 + m.explodeLift * 0.12 + ph * 0.16;
        r.position.x = Math.sin(t * 1.4 + i) * 0.02;
        const sc = lerp(0.55, 1.25, ph);
        r.scale.set(sc, sc, sc);
        r.visible = true;
      });
    },
  };
}

// =====================================================================
// 2. PHARMA AUTOINJECTOR PEN
// =====================================================================
function buildPharmaAutoinjectorPen(input: BuildStudioPartInput): BuiltStudioPart {
  const root = new THREE.Group();
  root.name = "pharma_autoinjector_pen";

  const accentHex = safeHex(input.accentColor, "#38bdf8");
  const steelMat = makeBrushedMetalMat(input, "brushed_steel");
  const darkMat = makeFinishMat("anodized_dark", input.colorwayIndex);
  const whiteMat = makeFinishMat("clinical_white", input.colorwayIndex, { side: THREE.DoubleSide });
  const accentMat = new THREE.MeshStandardMaterial({
    color: hexToColor(accentHex, 0x38bdf8),
    roughness: 0.36,
    metalness: 0.24,
  });
  const peptideMat = new THREE.MeshStandardMaterial({
    color: hexToColor(accentHex, 0x38bdf8),
    emissive: hexToColor(accentHex, 0x38bdf8),
    emissiveIntensity: 0.34,
    roughness: 0.22,
    metalness: 0.12,
    transparent: true,
    opacity: 0.82,
  });
  const glassMat = makeGlassMat(input, 0.26, 0xe0f2fe);
  const stopperMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.15 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xdbe4ef, roughness: 0.2, metalness: 0.92 });

  // Grounded circular dock cradle at y = 0..0.068
  const dock = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.068, 20), darkMat);
  dock.position.y = 0.034;
  dock.castShadow = true;
  dock.receiveShadow = true;
  root.add(dock);

  const collarRing = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.015, 8, 18), steelMat);
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.y = 0.072;
  root.add(collarRing);

  const penBody = new THREE.Group();
  root.add(penBody);

  // Lower needle shield cutaway nose cone (y = 0.068..0.21)
  const nosePts: THREE.Vector2[] = [
    new THREE.Vector2(0.085, 0.07),
    new THREE.Vector2(0.088, 0.13),
    new THREE.Vector2(0.118, 0.21),
  ];
  const noseShell = new THREE.Mesh(
    new THREE.LatheGeometry(nosePts, 16, 0.42 * Math.PI, 1.16 * Math.PI),
    darkMat
  );
  penBody.add(noseShell);

  const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.003, 0.12, 8), chromeMat);
  needle.position.y = 0.14;
  penBody.add(needle);

  // Lower cutaway medical barrel around cartridge window
  const openHalf = 0.34 * Math.PI;
  const barrelShell = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.118, 0.42, 18, 1, true, openHalf, Math.PI * 2 - openHalf * 2),
    whiteMat
  );
  barrelShell.position.y = 0.42;
  barrelShell.castShadow = true;
  penBody.add(barrelShell);

  addCutawaySeamBars(penBody, 0.116, 0.21, 0.63, openHalf, steelMat);

  // Transparent glass peptide cartridge
  const cartridge = new THREE.Mesh(new THREE.CylinderGeometry(0.094, 0.094, 0.4, 16), glassMat);
  cartridge.position.y = 0.42;
  penBody.add(cartridge);

  // Dynamic glowing peptide cylinder
  const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.084, 1, 14), peptideMat);
  penBody.add(liquid);

  // Rubber plunger stopper riding atop liquid
  const stopper = new THREE.Mesh(new THREE.CylinderGeometry(0.086, 0.086, 0.036, 14), stopperMat);
  penBody.add(stopper);

  // Upper barrel sleeve (y = 0.62..0.86)
  const upperSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.122, 0.122, 0.24, 18), steelMat);
  upperSleeve.position.y = 0.74;
  upperSleeve.castShadow = true;
  penBody.add(upperSleeve);

  // Translucent cutaway window on upper spring housing
  const springGroup = new THREE.Group();
  penBody.add(springGroup);
  const coilPts: THREE.Vector3[] = [];
  const coilTurns = 5;
  for (let i = 0; i <= 20; i++) {
    const u = i / 20;
    const a = u * coilTurns * Math.PI * 2;
    coilPts.push(new THREE.Vector3(Math.cos(a) * 0.044, u * 0.22, Math.sin(a) * 0.044));
  }
  const springGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coilPts), 20, 0.009, 6, false);
  const spring = new THREE.Mesh(springGeo, chromeMat);
  springGroup.add(spring);

  // Stainless plunger rod advancing downward
  const plungerRod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.34, 10), chromeMat);
  penBody.add(plungerRod);

  // Top dosage trigger cap
  const topCap = new THREE.Group();
  root.add(topCap);
  const capCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.114, 0.122, 0.11, 18), accentMat);
  capCyl.position.y = 0.915;
  capCyl.castShadow = true;
  topCap.add(capCyl);

  const capDome = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.114, 0.036, 16), whiteMat);
  capDome.position.y = 0.985;
  topCap.add(capDome);

  // Front crisp dosage plate angled onto cradle
  const placard = createFrontPlacard(input, "pen", 0.3, 0.105, darkMat);
  placard.position.set(0, 0.1, 0.215);
  placard.rotation.x = -0.4;
  root.add(placard);

  const baseFill = clamp(input.fillRatio, 0.15, 0.95);

  return {
    root,
    boundsRadius: 0.3,
    heroHeight: 1.06,
    update(t, localProgress, payoff, xray) {
      const m = computeMotionTerms(input.motion, t, payoff, xray, input.cutawayStyle);
      const disp = clamp(m.piston * 0.55);
      const fill = clamp(lerp(baseFill, Math.max(0.14, baseFill - disp * 0.55), easeIO(localProgress)) + m.fillWave * 0.3, 0.1, 0.95);
      const liqH = lerp(0.05, 0.32, fill);
      liquid.scale.set(1, liqH, 1);
      liquid.position.y = 0.228 + liqH * 0.5;
      stopper.position.y = 0.228 + liqH + 0.018;

      const plungerTopY = 0.87 - disp * 0.12;
      plungerRod.position.y = stopper.position.y + 0.17;
      const springSpan = Math.max(0.08, plungerTopY - (stopper.position.y + 0.035));
      springGroup.position.y = stopper.position.y + 0.035;
      springGroup.scale.set(1, springSpan / 0.22, 1);

      penBody.position.y = m.floatBob;
      topCap.position.y = m.floatBob - disp * 0.045 + m.explodeLift * 0.11;
      upperSleeve.visible = true;
      if (input.cutawayStyle === "xray_shell") {
        upperSleeve.material = whiteMat;
        whiteMat.transparent = m.shellFade > 0.08;
        whiteMat.opacity = lerp(1, 0.25, m.shellFade);
        whiteMat.depthWrite = whiteMat.opacity > 0.72;
      }
      peptideMat.emissiveIntensity = 0.28 + 0.22 * m.pulse;
    },
  };
}

// =====================================================================
// 3. PHARMA VIAL TRAY
// =====================================================================
function buildPharmaVialTray(input: BuildStudioPartInput): BuiltStudioPart {
  const root = new THREE.Group();
  root.name = "pharma_vial_tray";

  const accentHex = safeHex(input.accentColor, "#38bdf8");
  const secondaryHex = safeHex(input.secondaryColor, "#ef4444");
  const steelMat = makeBrushedMetalMat(input, "brushed_steel");
  const matPad = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9, metalness: 0.04 });
  const glassMat = makeGlassMat(input, 0.25, 0xe0f2fe);
  const collarMat = new THREE.MeshStandardMaterial({ color: 0xd1dae6, roughness: 0.26, metalness: 0.88 });

  // Grounded tray base at y = 0..0.056
  const tray = new THREE.Mesh(makeBevelBox(0.66, 0.056, 0.36, 0.025, 0.008), steelMat);
  tray.position.y = 0.028;
  tray.castShadow = true;
  tray.receiveShadow = true;
  root.add(tray);

  const trayRim = new THREE.Mesh(makeBevelBox(0.61, 0.02, 0.31, 0.02, 0.004), matPad);
  trayRim.position.y = 0.056;
  trayRim.receiveShadow = true;
  root.add(trayRim);

  // Subtle side handles (within +/-0.36 X)
  for (const sgn of [-1, 1] as const) {
    const h = new THREE.Mesh(makeBevelBox(0.028, 0.024, 0.16, 0.008, 0.004), collarMat);
    h.position.set(sgn * 0.335, 0.046, -0.02);
    root.add(h);
  }

  const vialPts: THREE.Vector2[] = [
    new THREE.Vector2(0.004, 0.0),
    new THREE.Vector2(0.068, 0.0),
    new THREE.Vector2(0.072, 0.02),
    new THREE.Vector2(0.072, 0.24),
    new THREE.Vector2(0.04, 0.295),
    new THREE.Vector2(0.04, 0.345),
    new THREE.Vector2(0.052, 0.365),
  ];
  const vialGeo = new THREE.LatheGeometry(vialPts, 16);

  const capColors = [hexToColor(secondaryHex, 0xef4444), hexToColor(accentHex, 0x38bdf8), new THREE.Color(0x10b981)];
  const mults = [0.78, 1.0, 0.62];
  const liquidMeshes: THREE.Mesh[] = [];
  const capGroups: THREE.Group[] = [];
  const bandMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.85, metalness: 0.02 });

  [-0.195, 0, 0.195].forEach((vx, idx) => {
    const g = new THREE.Group();
    g.position.set(vx, 0.066, -0.032);
    root.add(g);

    const glass = new THREE.Mesh(vialGeo, glassMat);
    glass.castShadow = true;
    g.add(glass);

    const liqMat = new THREE.MeshStandardMaterial({
      color: capColors[idx],
      emissive: capColors[idx],
      emissiveIntensity: 0.24,
      roughness: 0.24,
      metalness: 0.1,
    });
    const liq = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 1, 14), liqMat);
    g.add(liq);
    liquidMeshes.push(liq);

    // Paper Rx band wrapped rear/side so glowing liquid stays readable from front
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.074, 0.074, 0.11, 14, 1, true, 0.55 * Math.PI, 0.9 * Math.PI),
      bandMat
    );
    band.position.y = 0.135;
    g.add(band);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.044, 14), collarMat);
    collar.position.y = 0.352;
    g.add(collar);

    const capGroup = new THREE.Group();
    capGroup.position.y = 0.382;
    const capMat = new THREE.MeshStandardMaterial({
      color: capColors[idx],
      roughness: 0.42,
      metalness: 0.16,
    });
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.036, 14), capMat);
    cap.castShadow = true;
    capGroup.add(cap);
    g.add(capGroup);
    capGroups.push(capGroup);
  });

  // Crisp front placard seated on tray front edge
  const placard = createFrontPlacard(input, "vial", 0.42, 0.105, matPad);
  placard.position.set(0, 0.09, 0.175);
  placard.rotation.x = -0.34;
  root.add(placard);

  const baseFill = clamp(input.fillRatio, 0.12, 0.96);

  return {
    root,
    boundsRadius: 0.43,
    heroHeight: 0.56,
    update(t, localProgress, payoff, xray) {
      const m = computeMotionTerms(input.motion, t, payoff, xray, input.cutawayStyle);
      const entry = easeIO(clamp(localProgress * 1.4));
      liquidMeshes.forEach((liq, idx) => {
        const f = clamp(baseFill * mults[idx] * lerp(0.25, 1, entry) + m.fillWave * 0.4, 0.08, 0.92);
        const h = lerp(0.04, 0.215, f);
        liq.scale.set(1, h, 1);
        liq.position.y = 0.012 + h * 0.5;
        const lm = liq.material as THREE.MeshStandardMaterial;
        lm.emissiveIntensity = 0.2 + 0.18 * m.pulse;
      });
      capGroups.forEach((cg, idx) => {
        const lift = m.explodeLift * (0.065 + idx * 0.015) + m.floatBob * 0.6;
        cg.position.y = 0.382 + lift;
        cg.rotation.y = m.spin * (idx % 2 === 0 ? 0.3 : -0.3);
      });
    },
  };
}

// =====================================================================
// 4. GPU HEATSINK MODULE
// =====================================================================
function buildGpuHeatsinkModule(input: BuildStudioPartInput): BuiltStudioPart {
  const root = new THREE.Group();
  root.name = "gpu_heatsink_module";

  const accentHex = safeHex(input.accentColor, "#22d3ee");
  const aluMat = makeBrushedMetalMat(input, "brushed_steel");
  const shroudMat = makeFinishMat("anodized_dark", input.colorwayIndex);
  const copperMat = makeFinishMat("copper_brass", input.colorwayIndex);
  const goldMat = makeFinishMat("gold_alloy", input.colorwayIndex);
  const pcbMat = new THREE.MeshStandardMaterial({ color: 0x0f2d23, roughness: 0.72, metalness: 0.14 });
  const dieMat = new THREE.MeshStandardMaterial({
    color: hexToColor(accentHex, 0x22d3ee),
    emissive: hexToColor(accentHex, 0x22d3ee),
    emissiveIntensity: 0.62,
    roughness: 0.18,
    metalness: 0.65,
  });

  // 4 corner standoffs (y = 0..0.028)
  const standoffGeo = new THREE.CylinderGeometry(0.018, 0.02, 0.028, 8);
  for (const [sx, sz] of [
    [-0.29, -0.17],
    [0.29, -0.17],
    [-0.29, 0.17],
    [0.29, 0.17],
  ] as const) {
    const sf = new THREE.Mesh(standoffGeo, copperMat);
    sf.position.set(sx, 0.014, sz);
    root.add(sf);
  }

  // PCB base slab (y = 0.028..0.064)
  const pcb = new THREE.Mesh(makeBevelBox(0.66, 0.036, 0.4, 0.016, 0.005), pcbMat);
  pcb.position.y = 0.046;
  pcb.castShadow = true;
  pcb.receiveShadow = true;
  root.add(pcb);

  // Golden PCIe finger connector strip along back edge
  const pcie = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.016, 0.024), goldMat);
  pcie.position.set(-0.08, 0.036, -0.205);
  root.add(pcie);

  // Center silicon GPU package & glowing die
  const substrate = new THREE.Mesh(makeBevelBox(0.22, 0.022, 0.22, 0.01, 0.004), shroudMat);
  substrate.position.y = 0.075;
  root.add(substrate);

  const gpuDie = new THREE.Mesh(makeBevelBox(0.115, 0.018, 0.115, 0.006, 0.003), dieMat);
  gpuDie.position.y = 0.095;
  root.add(gpuDie);

  // Perimeter SMD capacitor chips
  const smd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.014, 0.01, 0.014), goldMat, 12);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 12; i++) {
    const side = Math.floor(i / 3);
    const k = (i % 3) - 1;
    if (side === 0) dummy.position.set(k * 0.06, 0.09, 0.088);
    else if (side === 1) dummy.position.set(k * 0.06, 0.09, -0.088);
    else if (side === 2) dummy.position.set(0.088, 0.09, k * 0.06);
    else dummy.position.set(-0.088, 0.09, k * 0.06);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    smd.setMatrixAt(i, dummy.matrix);
  }
  smd.instanceMatrix.needsUpdate = true;
  root.add(smd);

  // Upper cooling core assembly (lifts cleanly when exploded/xray)
  const finCore = new THREE.Group();
  root.add(finCore);

  const finCount = 14;
  const finGeo = new THREE.BoxGeometry(0.012, 0.14, 0.34);
  const fins = new THREE.InstancedMesh(finGeo, aluMat, finCount);
  fins.castShadow = true;
  for (let i = 0; i < finCount; i++) {
    const fx = -0.27 + (i / (finCount - 1)) * 0.54;
    dummy.position.set(fx, 0.175, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    fins.setMatrixAt(i, dummy.matrix);
  }
  fins.instanceMatrix.needsUpdate = true;
  finCore.add(fins);

  // 3 bent copper heatpipes threading through fins
  for (let i = -1; i <= 1; i++) {
    const pz = i * 0.085;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.29, 0.18, pz),
      new THREE.Vector3(-0.14, 0.135, pz),
      new THREE.Vector3(0.0, 0.115, pz),
      new THREE.Vector3(0.14, 0.135, pz),
      new THREE.Vector3(0.29, 0.18, pz),
    ]);
    const pipe = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.014, 8, false), copperMat);
    finCore.add(pipe);
  }

  // Beveled top shroud + 2 axial fans
  const shroudGroup = new THREE.Group();
  root.add(shroudGroup);
  const shroudTop = new THREE.Mesh(makeBevelBox(0.68, 0.056, 0.41, 0.025, 0.008), shroudMat);
  shroudTop.position.y = 0.275;
  shroudTop.castShadow = true;
  shroudGroup.add(shroudTop);

  const fanRotors: THREE.Group[] = [];
  for (const fx of [-0.165, 0.165] as const) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.012, 8, 18), aluMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(fx, 0.305, 0);
    shroudGroup.add(ring);

    const rotor = new THREE.Group();
    rotor.position.set(fx, 0.305, 0);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.022, 10), copperMat);
    rotor.add(hub);
    for (let b = 0; b < 7; b++) {
      const a = (b / 7) * Math.PI * 2;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.008, 0.088), aluMat);
      blade.position.set(Math.sin(a) * 0.068, 0, Math.cos(a) * 0.068);
      blade.rotation.set(0.32, a, 0);
      rotor.add(blade);
    }
    shroudGroup.add(rotor);
    fanRotors.push(rotor);
  }

  // Front crisp temp / price badge
  const badge = createFrontPlacard(input, "gpu", 0.34, 0.098, shroudMat);
  badge.position.set(0, 0.075, 0.218);
  badge.rotation.x = -0.45;
  root.add(badge);

  return {
    root,
    boundsRadius: 0.45,
    heroHeight: 0.62,
    update(t, localProgress, payoff, xray) {
      const m = computeMotionTerms(input.motion, t, payoff, xray, input.cutawayStyle);
      const lift = Math.max(m.explodeLift, input.cutawayStyle === "cross_section" ? easeIO(payoff) * 0.72 : 0);
      finCore.position.y = lift * 0.12 + m.floatBob * 0.5;
      shroudGroup.position.y = lift * 0.28 + m.floatBob;
      const spinMult = input.motion === "spin_mechanism" ? 2.4 : 1.4;
      fanRotors[0].rotation.y = m.spin * spinMult;
      fanRotors[1].rotation.y = -m.spin * spinMult;
      dieMat.emissiveIntensity = 0.45 + 0.55 * m.pulse * (0.4 + 0.6 * clamp(localProgress));
      if (input.cutawayStyle === "xray_shell") {
        shroudMat.transparent = m.shellFade > 0.08;
        shroudMat.opacity = lerp(1, 0.26, m.shellFade);
        shroudMat.depthWrite = shroudMat.opacity > 0.72;
      }
    },
  };
}

// =====================================================================
// 5. WATER COOLING TOWER
// =====================================================================
function buildWaterCoolingTower(input: BuildStudioPartInput): BuiltStudioPart {
  const root = new THREE.Group();
  root.name = "water_cooling_tower";

  const accentHex = safeHex(input.accentColor, "#38bdf8");
  const concreteMat = makeFinishMat("matte_ceramic", input.colorwayIndex, { side: THREE.DoubleSide });
  const darkMat = makeFinishMat("anodized_dark", input.colorwayIndex);
  const steelMat = makeBrushedMetalMat(input, "brushed_steel");
  const glassMat = makeGlassMat(input, 0.22, 0xcffafe);
  const waterMat = new THREE.MeshStandardMaterial({
    color: hexToColor(accentHex, 0x38bdf8),
    emissive: hexToColor(accentHex, 0x0ea5e9),
    emissiveIntensity: 0.34,
    roughness: 0.18,
    metalness: 0.22,
    transparent: true,
    opacity: 0.8,
  });
  const mistMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.24,
    roughness: 0.9,
    depthWrite: false,
  });

  // Circular catch basin plinth at y = 0..0.075
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.075, 20), darkMat);
  basin.position.y = 0.0375;
  basin.castShadow = true;
  basin.receiveShadow = true;
  root.add(basin);

  const pool = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.285, 0.012, 18), waterMat);
  pool.position.y = 0.076;
  root.add(pool);

  // Hyperbolic concrete cooling tower shell (cutaway open front)
  const openHalf = 0.36 * Math.PI;
  const hyperPts: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const u = i / 10;
    const y = 0.075 + u * 0.785;
    const waist = u - 0.62;
    const r = 0.175 + waist * waist * 0.31;
    hyperPts.push(new THREE.Vector2(r, y));
  }
  const outerStack = new THREE.Mesh(
    new THREE.LatheGeometry(hyperPts, 18, openHalf, Math.PI * 2 - openHalf * 2),
    concreteMat
  );
  outerStack.castShadow = true;
  outerStack.receiveShadow = true;
  root.add(outerStack);

  const frontGlass = new THREE.Mesh(
    new THREE.LatheGeometry(hyperPts, 14, -openHalf, openHalf * 2),
    glassMat
  );
  root.add(frontGlass);

  // Slice rim edge accent rings along top & base
  const topCollar = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.01, 6, 18), steelMat);
  topCollar.rotation.x = Math.PI / 2;
  topCollar.position.y = 0.86;
  root.add(topCollar);

  // Vertical cutaway seam highlight bars
  for (const sgn of [-1, 1] as const) {
    const a = sgn * openHalf;
    const curve = new THREE.CatmullRomCurve3(
      hyperPts.map((p) => new THREE.Vector3(Math.sin(a) * p.x, p.y, Math.cos(a) * p.x))
    );
    const bar = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.008, 6, false), steelMat);
    root.add(bar);
  }

  // Internal glowing blue water intake column
  const waterCol = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.068, 1, 12), waterMat);
  root.add(waterCol);

  // Spray header torus rings
  for (const ry of [0.38, 0.56] as const) {
    const sprayRing = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.011, 6, 14), steelMat);
    sprayRing.rotation.x = Math.PI / 2;
    sprayRing.position.y = ry;
    root.add(sprayRing);
  }

  // Internal turbine rotor
  const turbine = new THREE.Group();
  turbine.position.y = 0.23;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.04, 10), steelMat);
  turbine.add(hub);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.012, 0.14), steelMat);
    blade.position.set(Math.sin(a) * 0.09, 0, Math.cos(a) * 0.09);
    blade.rotation.set(0.36, a, 0);
    turbine.add(blade);
  }
  root.add(turbine);

  // External left intake feed pipe
  const pipeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.33, 0.075, 0),
    new THREE.Vector3(-0.33, 0.3, 0),
    new THREE.Vector3(-0.22, 0.3, 0),
  ]);
  const pipe = new THREE.Mesh(new THREE.TubeGeometry(pipeCurve, 12, 0.022, 8, false), steelMat);
  root.add(pipe);

  // Rising mist toruses above rim
  const mistRings: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const mr = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.022, 6, 14), mistMat);
    mr.rotation.x = Math.PI / 2;
    mr.position.y = 0.9 + i * 0.08;
    root.add(mr);
    mistRings.push(mr);
  }

  // Front meter plate
  const plate = createFrontPlacard(input, "cooling", 0.32, 0.1, darkMat);
  plate.position.set(0, 0.086, 0.305);
  plate.rotation.x = -0.34;
  root.add(plate);

  const baseFill = clamp(input.fillRatio, 0.14, 0.95);

  return {
    root,
    boundsRadius: 0.39,
    heroHeight: 1.12,
    update(t, localProgress, payoff, xray) {
      const m = computeMotionTerms(input.motion, t, payoff, xray, input.cutawayStyle);
      const entry = easeIO(clamp(localProgress * 1.4));
      const fill = clamp(lerp(0.18, baseFill, entry) + m.fillWave * 0.5, 0.12, 0.94);
      const colH = lerp(0.16, 0.64, fill);
      waterCol.scale.set(1, colH, 1);
      waterCol.position.y = 0.075 + colH * 0.5;
      waterMat.emissiveIntensity = 0.25 + 0.28 * m.pulse;

      turbine.rotation.y = m.spin * (input.motion === "spin_mechanism" ? 1.8 : 1.1);
      if (input.cutawayStyle === "xray_shell") {
        concreteMat.transparent = m.shellFade > 0.08;
        concreteMat.opacity = lerp(1, 0.28, m.shellFade);
        concreteMat.depthWrite = concreteMat.opacity > 0.72;
      }
      mistRings.forEach((mr, i) => {
        const ph = (m.flowPhase + i / mistRings.length) % 1;
        mr.position.y = 0.87 + ph * 0.24;
        const sc = lerp(0.65, 1.38, ph);
        mr.scale.set(sc, sc, sc);
      });
    },
  };
}

// =====================================================================
// 6. FUEL PUMP UNIT
// =====================================================================
function buildFuelPumpUnit(input: BuildStudioPartInput): BuiltStudioPart {
  const root = new THREE.Group();
  root.name = "fuel_pump_unit";

  const accentHex = safeHex(input.accentColor, "#f59e0b");
  const secondaryHex = safeHex(input.secondaryColor, "#ef4444");
  const bodyMat = makeFinishMat("clinical_white", input.colorwayIndex);
  const darkMat = makeFinishMat("anodized_dark", input.colorwayIndex);
  const steelMat = makeBrushedMetalMat(input, "brushed_steel");
  const accentMat = new THREE.MeshStandardMaterial({
    color: hexToColor(accentHex, 0xf59e0b),
    emissive: hexToColor(accentHex, 0xf59e0b),
    emissiveIntensity: 0.34,
    roughness: 0.36,
    metalness: 0.14,
  });
  const hoseMat = new THREE.MeshStandardMaterial({ color: 0x181c24, roughness: 0.82, metalness: 0.08 });
  const glassMat = makeGlassMat(input, 0.24, 0xdbeafe);

  // Island curb base at y = 0..0.068
  const island = new THREE.Mesh(makeBevelBox(0.54, 0.068, 0.36, 0.032, 0.01), darkMat);
  island.position.y = 0.034;
  island.castShadow = true;
  island.receiveShadow = true;
  root.add(island);

  const curbStripe = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.014, 0.012), accentMat);
  curbStripe.position.set(0, 0.04, 0.178);
  root.add(curbStripe);

  // Dispenser pedestal body (y = 0.068..0.81)
  const chassis = new THREE.Mesh(makeBevelBox(0.35, 0.74, 0.24, 0.034, 0.01), bodyMat);
  chassis.position.y = 0.438;
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  root.add(chassis);

  // Contrasting side accent trim panels
  const trimL = new THREE.Mesh(makeBevelBox(0.03, 0.68, 0.2, 0.01, 0.004), darkMat);
  trimL.position.set(-0.18, 0.44, 0);
  const trimR = trimL.clone();
  trimR.position.x = 0.18;
  root.add(trimL, trimR);

  // Recessed LCD price readout
  const lcdBezel = new THREE.Mesh(makeBevelBox(0.28, 0.24, 0.024, 0.016, 0.004), darkMat);
  lcdBezel.position.set(0, 0.59, 0.122);
  root.add(lcdBezel);

  const lcdTex = getCachedPropTexture(
    buildInputKey("fuel_lcd", input),
    256,
    256,
    (ctx, w, h) => {
      const gr = ctx.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, "#0b192c");
      gr.addColorStop(1, "#060e19");
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = accentHex;
      ctx.fillRect(0, 0, w, Math.round(h * 0.18));
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#090d16";
      ctx.font = "900 22px monospace";
      ctx.fillText(cleanPropText(input.label || "REGULAR", 16).toUpperCase(), w * 0.5, h * 0.095, w * 0.88);

      ctx.fillStyle = "#f8fafc";
      const val = cleanPropText(input.value || "$4.19/GAL", 12).toUpperCase();
      ctx.font = `900 ${val.length > 7 ? 42 : 52}px sans-serif`;
      ctx.fillText(val, w * 0.5, h * 0.44, w * 0.86);

      ctx.fillStyle = "#94a3b8";
      ctx.font = "700 18px monospace";
      ctx.fillText("PER GALLON", w * 0.5, h * 0.64, w * 0.8);

      const f = clamp(input.fillRatio, 0.08, 1);
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(w * 0.1, h * 0.74, w * 0.8, h * 0.13);
      ctx.fillStyle = accentHex;
      ctx.fillRect(w * 0.1, h * 0.74, Math.round(w * 0.8 * f), h * 0.13);
      ctx.textAlign = "left";
    },
    { srgb: true }
  );
  const lcdMat = new THREE.MeshStandardMaterial({
    map: lcdTex,
    emissive: 0xffffff,
    emissiveMap: lcdTex,
    emissiveIntensity: 0.46,
    roughness: 0.8,
    metalness: 0.0,
  });
  const lcdScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.245, 0.2), lcdMat);
  lcdScreen.position.set(0, 0.59, 0.136);
  root.add(lcdScreen);

  // 3 grade selector buttons
  const gradeColors = [new THREE.Color(0xf59e0b), new THREE.Color(accentHex), new THREE.Color(secondaryHex)];
  for (let i = 0; i < 3; i++) {
    const btn = new THREE.Mesh(
      makeBevelBox(0.068, 0.044, 0.018, 0.006, 0.003),
      new THREE.MeshStandardMaterial({ color: gradeColors[i], roughness: 0.4, metalness: 0.1 })
    );
    btn.position.set((i - 1) * 0.085, 0.415, 0.125);
    root.add(btn);
  }

  // Lower cutaway service chamber framed outside chassis front face (z >= 0.12)
  const serviceBayBack = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.22, 0.014), darkMat);
  serviceBayBack.position.set(0, 0.22, 0.122);
  root.add(serviceBayBack);

  const bayFrameTop = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.016, 0.036), darkMat);
  bayFrameTop.position.set(0, 0.326, 0.132);
  const bayFrameBot = bayFrameTop.clone();
  bayFrameBot.position.y = 0.114;
  const bayFrameL = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.228, 0.036), darkMat);
  bayFrameL.position.set(-0.126, 0.22, 0.132);
  const bayFrameR = bayFrameL.clone();
  bayFrameR.position.x = 0.126;
  root.add(bayFrameTop, bayFrameBot, bayFrameL, bayFrameR);

  const meterPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.195, 10), makeFinishMat("copper_brass", 0));
  meterPipe.position.set(-0.048, 0.22, 0.135);
  root.add(meterPipe);

  const flowWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.02, 12), accentMat);
  flowWheel.rotation.x = Math.PI / 2;
  flowWheel.position.set(0.044, 0.22, 0.135);
  root.add(flowWheel);

  const serviceWindow = new THREE.Mesh(new THREE.PlaneGeometry(0.236, 0.198), glassMat);
  serviceWindow.position.set(0, 0.22, 0.151);
  root.add(serviceWindow);

  // Illuminated top awning box
  const canopy = new THREE.Group();
  root.add(canopy);
  const topBox = new THREE.Mesh(makeBevelBox(0.46, 0.125, 0.3, 0.028, 0.008), darkMat);
  topBox.position.y = 0.875;
  topBox.castShadow = true;
  canopy.add(topBox);

  const lightBand = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.04, 0.308), accentMat);
  lightBand.position.y = 0.875;
  canopy.add(lightBand);

  // Side holster + rubber hose + silver trigger nozzle
  const holster = new THREE.Mesh(makeBevelBox(0.068, 0.14, 0.09, 0.012, 0.004), darkMat);
  holster.position.set(0.215, 0.45, 0.01);
  root.add(holster);

  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.19, 0.65, -0.02),
    new THREE.Vector3(0.29, 0.48, 0.03),
    new THREE.Vector3(0.275, 0.22, 0.05),
    new THREE.Vector3(0.22, 0.26, 0.02),
    new THREE.Vector3(0.215, 0.43, 0.02),
  ]);
  const hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 16, 0.015, 8, false), hoseMat);
  hose.castShadow = true;
  root.add(hose);

  const nozzleHandle = new THREE.Mesh(makeBevelBox(0.032, 0.12, 0.064, 0.008, 0.003), steelMat);
  nozzleHandle.position.set(0.215, 0.49, 0.02);
  nozzleHandle.rotation.z = 0.24;
  root.add(nozzleHandle);

  const nozzleSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.11, 8), steelMat);
  nozzleSpout.position.set(0.22, 0.56, 0.05);
  nozzleSpout.rotation.x = 0.65;
  root.add(nozzleSpout);

  return {
    root,
    boundsRadius: 0.38,
    heroHeight: 0.98,
    update(t, localProgress, payoff, xray) {
      const m = computeMotionTerms(input.motion, t, payoff, xray, input.cutawayStyle);
      flowWheel.rotation.y = m.spin * (1.2 + clamp(localProgress));
      canopy.position.y = m.explodeLift * 0.09 + m.floatBob * 0.5;
      accentMat.emissiveIntensity = 0.28 + 0.3 * m.pulse;
      lcdMat.emissiveIntensity = 0.42 + 0.14 * m.pulse;
      if (input.cutawayStyle === "xray_shell") {
        bodyMat.transparent = m.shellFade > 0.08;
        bodyMat.opacity = lerp(1, 0.28, m.shellFade);
        bodyMat.depthWrite = bodyMat.opacity > 0.72;
      }
    },
  };
}

// =====================================================================
// 7. OIL BARREL DRUM
// =====================================================================
function buildOilBarrelDrum(input: BuildStudioPartInput): BuiltStudioPart {
  const root = new THREE.Group();
  root.name = "oil_barrel_drum";

  const accentHex = safeHex(input.accentColor, "#f59e0b");
  const drumMat = makeBrushedMetalMat(input, "anodized_dark");
  drumMat.side = THREE.DoubleSide;
  const innerMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.72,
    metalness: 0.55,
    side: THREE.DoubleSide,
  });
  const hoopMat = new THREE.MeshStandardMaterial({
    color: hexToColor(accentHex, 0xf59e0b),
    roughness: 0.4,
    metalness: 0.45,
    side: THREE.DoubleSide,
  });
  const brassMat = makeFinishMat("copper_brass", input.colorwayIndex);
  const valveRedMat = makeFinishMat("alert_coral", input.colorwayIndex);
  const glassMat = makeGlassMat(input, 0.22, 0xdbeafe);
  const oilMat = new THREE.MeshStandardMaterial({
    color: 0x111722,
    roughness: 0.16,
    metalness: 0.48,
    emissive: 0x0b2533,
    emissiveIntensity: 0.22,
  });
  const sheenMat = new THREE.MeshStandardMaterial({
    color: 0x1e4e5f,
    emissive: 0x0e7490,
    emissiveIntensity: 0.28,
    roughness: 0.14,
    metalness: 0.72,
  });

  // Grounded drip containment ring at y = 0..0.048
  const pallet = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.3, 0.048, 20), new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.85, metalness: 0.2 }));
  pallet.position.y = 0.024;
  pallet.castShadow = true;
  pallet.receiveShadow = true;
  root.add(pallet);

  // Corrugated steel drum lathe profile with rolling hoops
  const openHalf = 0.36 * Math.PI;
  const barrelPts: THREE.Vector2[] = [
    new THREE.Vector2(0.004, 0.048),
    new THREE.Vector2(0.225, 0.048),
    new THREE.Vector2(0.236, 0.064),
    new THREE.Vector2(0.224, 0.08),
    new THREE.Vector2(0.224, 0.255),
    new THREE.Vector2(0.24, 0.275),
    new THREE.Vector2(0.224, 0.295),
    new THREE.Vector2(0.224, 0.48),
    new THREE.Vector2(0.24, 0.5),
    new THREE.Vector2(0.224, 0.52),
    new THREE.Vector2(0.224, 0.708),
    new THREE.Vector2(0.236, 0.724),
    new THREE.Vector2(0.225, 0.738),
  ];
  const outer = new THREE.Mesh(
    new THREE.LatheGeometry(barrelPts, 18, openHalf, Math.PI * 2 - openHalf * 2),
    drumMat
  );
  outer.castShadow = true;
  outer.receiveShadow = true;
  root.add(outer);

  const innerPts = barrelPts.map((p) => new THREE.Vector2(Math.max(0.004, p.x - 0.015), p.y + 0.006));
  const inner = new THREE.Mesh(
    new THREE.LatheGeometry(innerPts, 18, openHalf, Math.PI * 2 - openHalf * 2),
    innerMat
  );
  root.add(inner);

  addCutawaySeamBars(root, 0.224, 0.056, 0.728, openHalf, hoopMat);

  // Clipped front glass window
  const frontGlass = new THREE.Mesh(
    new THREE.LatheGeometry(barrelPts, 14, -openHalf, openHalf * 2),
    glassMat
  );
  root.add(frontGlass);

  // Accent rolling band highlight strips
  for (const hy of [0.275, 0.5] as const) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.242, 0.009, 6, 18), hoopMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = hy;
    root.add(band);
  }

  // Dynamic crude oil fluid column
  const oilGroup = new THREE.Group();
  root.add(oilGroup);
  const oilCol = new THREE.Mesh(new THREE.CylinderGeometry(0.204, 0.204, 1, 16), oilMat);
  oilCol.position.y = 0.5;
  oilGroup.add(oilCol);

  const sheenDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.202, 0.202, 0.02, 16), sheenMat);
  sheenDisc.position.y = 1.0;
  oilGroup.add(sheenDisc);

  // Top chime lid + brass gate valve + red wheel
  const lidGroup = new THREE.Group();
  root.add(lidGroup);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.226, 0.226, 0.022, 18), drumMat);
  lid.position.y = 0.738;
  lidGroup.add(lid);

  const bung = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.026, 8), brassMat);
  bung.position.set(-0.09, 0.758, -0.05);
  lidGroup.add(bung);

  const valveStem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.026, 0.08, 10), brassMat);
  valveStem.position.set(0.09, 0.785, 0.02);
  lidGroup.add(valveStem);

  const valveWheel = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.01, 6, 12), valveRedMat);
  valveWheel.rotation.x = Math.PI / 2;
  valveWheel.position.set(0.09, 0.832, 0.02);
  lidGroup.add(valveWheel);

  // Front crisp hazard placard
  const placard = createFrontPlacard(input, "barrel", 0.34, 0.11, hoopMat);
  placard.position.set(0, 0.105, 0.268);
  placard.rotation.x = -0.3;
  root.add(placard);

  const baseFill = clamp(input.fillRatio, 0.12, 0.94);

  return {
    root,
    boundsRadius: 0.34,
    heroHeight: 0.9,
    update(t, localProgress, payoff, xray) {
      const m = computeMotionTerms(input.motion, t, payoff, xray, input.cutawayStyle);
      const entry = easeIO(clamp(localProgress * 1.4));
      const fill = clamp(lerp(0.16, baseFill, entry) + m.fillWave * 0.45, 0.1, 0.92);
      const h = lerp(0.08, 0.62, fill);
      oilGroup.position.y = 0.058;
      oilGroup.scale.set(1, h, 1);
      sheenDisc.scale.set(1, 1 / Math.max(0.08, h), 1);

      valveWheel.rotation.y = m.spin;
      lidGroup.position.y = m.explodeLift * 0.12 + m.floatBob * 0.6;
      if (input.cutawayStyle === "xray_shell") {
        drumMat.transparent = m.shellFade > 0.08;
        drumMat.opacity = lerp(1, 0.28, m.shellFade);
        drumMat.depthWrite = drumMat.opacity > 0.72;
      }
    },
  };
}

// =====================================================================
// 8. SMARTPHONE SLATE
// =====================================================================
function buildSmartphoneSlate(input: BuildStudioPartInput): BuiltStudioPart {
  const root = new THREE.Group();
  root.name = "smartphone_slate";

  const accentHex = safeHex(input.accentColor, "#38bdf8");
  const secondaryHex = safeHex(input.secondaryColor, "#ef4444");
  const frameMat = makeBrushedMetalMat(input, "brushed_steel");
  const dockMat = makeFinishMat("anodized_dark", input.colorwayIndex);
  const backMat = new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.56, metalness: 0.35 });
  const lensMat = new THREE.MeshStandardMaterial({ color: 0x0b0f18, roughness: 0.14, metalness: 0.8 });
  const glassMat = makeGlassMat(input, 0.2, 0xdbeafe);

  // Minimalist dock stand seated flush at y = 0..0.044
  const dockBase = new THREE.Mesh(makeBevelBox(0.28, 0.044, 0.24, 0.024, 0.008), dockMat);
  dockBase.position.y = 0.022;
  dockBase.castShadow = true;
  dockBase.receiveShadow = true;
  root.add(dockBase);

  const cradleBack = new THREE.Mesh(makeBevelBox(0.2, 0.09, 0.04, 0.012, 0.005), frameMat);
  cradleBack.position.set(0, 0.08, -0.04);
  cradleBack.rotation.x = -0.244;
  root.add(cradleBack);

  // Phone tilted cleanly at 14 deg (-0.244 rad)
  const phoneGroup = new THREE.Group();
  phoneGroup.position.set(0, 0.415, 0.01);
  phoneGroup.rotation.x = -0.244;
  root.add(phoneGroup);

  const body = new THREE.Mesh(makeBevelBox(0.36, 0.72, 0.036, 0.046, 0.008), frameMat);
  body.castShadow = true;
  body.receiveShadow = true;
  phoneGroup.add(body);

  const backPlate = new THREE.Mesh(makeBevelBox(0.33, 0.69, 0.008, 0.038, 0.003), backMat);
  backPlate.position.z = -0.018;
  phoneGroup.add(backPlate);

  // Raised rear camera bump + 3 lens rings
  const camIsland = new THREE.Mesh(makeBevelBox(0.135, 0.145, 0.02, 0.022, 0.004), dockMat);
  camIsland.position.set(-0.072, 0.23, -0.028);
  phoneGroup.add(camIsland);
  const lensPositions: readonly [number, number][] = [
    [-0.098, 0.262],
    [-0.098, 0.198],
    [-0.046, 0.23],
  ];
  for (const [lx, ly] of lensPositions) {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.014, 14), frameMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(lx, ly, -0.038);
    phoneGroup.add(ring);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.016, 12), lensMat);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(lx, ly, -0.04);
    phoneGroup.add(lens);
  }

  // Dynamic OLED live app screen
  const oledTex = getCachedPropTexture(
    buildInputKey("phone_oled", input),
    256,
    512,
    (ctx, w, h) => {
      const gr = ctx.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, "#0b1628");
      gr.addColorStop(1, "#060a14");
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, w, h);

      // Status bar + dynamic pill
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "700 18px sans-serif";
      ctx.fillText("9:41", 20, 32, 60);
      ctx.fillStyle = "#020617";
      ctx.fillRect(w * 0.34, 14, w * 0.32, 24);
      ctx.fillStyle = "#22c55e";
      ctx.fillRect(w - 50, 18, 28, 14);

      // Hero app card
      ctx.fillStyle = "rgba(30,41,59,0.9)";
      ctx.fillRect(18, 66, w - 36, 178);
      ctx.fillStyle = accentHex;
      ctx.fillRect(18, 66, w - 36, 8);

      ctx.textAlign = "center";
      ctx.fillStyle = "#94a3b8";
      ctx.font = "800 20px monospace";
      ctx.fillText(cleanPropText(input.label || "APP METRIC", 16).toUpperCase(), w * 0.5, 114, w - 60);

      ctx.fillStyle = "#ffffff";
      const val = cleanPropText(input.value || "$29.99", 12).toUpperCase();
      ctx.font = `900 ${val.length > 8 ? 40 : 52}px sans-serif`;
      ctx.fillText(val, w * 0.5, 184, w - 58);

      // Progress bar from fillRatio
      const f = clamp(input.fillRatio, 0.08, 1);
      ctx.textAlign = "left";
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "700 16px monospace";
      ctx.fillText("SHARE", 22, 278, 100);
      ctx.textAlign = "right";
      ctx.fillStyle = accentHex;
      ctx.fillText(`${Math.round(f * 100)}%`, w - 22, 278, 80);

      ctx.fillStyle = "#1e293b";
      ctx.fillRect(20, 294, w - 40, 26);
      ctx.fillStyle = accentHex;
      ctx.fillRect(20, 294, Math.round((w - 40) * f), 26);

      // Clean toggle rows
      for (let r = 0; r < 3; r++) {
        const ry = 346 + r * 48;
        ctx.fillStyle = "rgba(15,23,42,0.92)";
        ctx.fillRect(18, ry, w - 36, 38);
        ctx.fillStyle = r === 0 ? accentHex : r === 1 ? secondaryHex : "#475569";
        ctx.fillRect(w - 72, ry + 8, 42, 22);
        ctx.fillStyle = "#f8fafc";
        ctx.beginPath();
        ctx.arc(r < 2 ? w - 42 : w - 60, ry + 19, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.textAlign = "left";
        ctx.fillStyle = "#94a3b8";
        ctx.font = "700 15px monospace";
        const rowLbl = r === 0 ? "AUTO RENEW" : r === 1 ? "HIDDEN FEE" : "OPT OUT";
        ctx.fillText(rowLbl, 30, ry + 24, 140);
      }
      ctx.textAlign = "left";
    },
    { srgb: true }
  );
  const oledMat = new THREE.MeshStandardMaterial({
    map: oledTex,
    emissive: 0xffffff,
    emissiveMap: oledTex,
    emissiveIntensity: 0.48,
    roughness: 0.56,
    metalness: 0.08,
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.326, 0.676), oledMat);
  screen.position.z = 0.02;
  phoneGroup.add(screen);

  // Floating glass layer separating slightly on exploded/xray
  const layerGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.33, 0.68), glassMat);
  layerGlass.position.z = 0.025;
  phoneGroup.add(layerGlass);

  return {
    root,
    boundsRadius: 0.34,
    heroHeight: 0.84,
    update(t, localProgress, payoff, xray) {
      const m = computeMotionTerms(input.motion, t, payoff, xray, input.cutawayStyle);
      phoneGroup.position.y = 0.415 + m.floatBob;
      phoneGroup.rotation.y = Math.sin(t * 0.9) * 0.03 * clamp(localProgress);
      layerGlass.position.z = 0.025 + m.explodeLift * 0.068;
      oledMat.emissiveIntensity = 0.44 + 0.16 * m.pulse;
    },
  };
}

// =====================================================================
// 9. CURVED TV MONITOR
// =====================================================================
function buildCurvedArcScreenGeometry(
  width: number,
  height: number,
  curveDepth: number,
  segs = 12
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const x = (u - 0.5) * width;
    const nx = (u - 0.5) * 2; // -1..1
    const z = nx * nx * curveDepth; // edges curve gently toward +Z viewer
    positions.push(x, -height * 0.5, z, x, height * 0.5, z);
    uvs.push(u, 0, u, 1);
    if (i < segs) {
      const k = i * 2;
      indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildCurvedTvMonitor(input: BuildStudioPartInput): BuiltStudioPart {
  const root = new THREE.Group();
  root.name = "curved_tv_monitor";

  const accentHex = safeHex(input.accentColor, "#38bdf8");
  const secondaryHex = safeHex(input.secondaryColor, "#ef4444");
  const standMat = makeFinishMat("anodized_dark", input.colorwayIndex);
  const bezelMat = makeBrushedMetalMat(input, "anodized_dark");
  bezelMat.side = THREE.DoubleSide;
  const ledMat = new THREE.MeshStandardMaterial({
    color: hexToColor(accentHex, 0x38bdf8),
    emissive: hexToColor(accentHex, 0x38bdf8),
    emissiveIntensity: 0.55,
    roughness: 0.4,
  });

  // Base foot seated at y = 0..0.032
  const foot = new THREE.Mesh(makeBevelBox(0.32, 0.032, 0.22, 0.018, 0.006), standMat);
  foot.position.y = 0.016;
  foot.castShadow = true;
  foot.receiveShadow = true;
  root.add(foot);

  // Riser neck
  const neck = new THREE.Mesh(makeBevelBox(0.088, 0.24, 0.044, 0.01, 0.004), standMat);
  neck.position.set(0, 0.15, -0.025);
  neck.castShadow = true;
  root.add(neck);

  // Curved TV assembly
  const panelGroup = new THREE.Group();
  panelGroup.position.set(0, 0.46, -0.01);
  root.add(panelGroup);

  const backing = new THREE.Mesh(buildCurvedArcScreenGeometry(0.76, 0.44, 0.068, 12), bezelMat);
  backing.position.z = -0.022;
  backing.castShadow = true;
  panelGroup.add(backing);

  const sideCapL = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.44, 0.028), bezelMat);
  sideCapL.position.set(-0.378, 0, 0.058);
  const sideCapR = sideCapL.clone();
  sideCapR.position.x = 0.378;
  panelGroup.add(sideCapL, sideCapR);

  // Curved OLED front display
  const tvTex = getCachedPropTexture(
    buildInputKey("curved_tv", input),
    512,
    256,
    (ctx, w, h) => {
      const gr = ctx.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, "#0b192c");
      gr.addColorStop(1, "#070c17");
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, w, h);

      // Subtle widescreen UI header
      ctx.fillStyle = "rgba(30,41,59,0.78)";
      ctx.fillRect(0, 0, w, 46);
      ctx.fillStyle = accentHex;
      ctx.fillRect(0, 44, w, 3);
      ctx.font = "800 20px monospace";
      ctx.fillStyle = "#cbd5e1";
      ctx.fillText(cleanPropText(input.label || "STREAMING TIER", 20).toUpperCase(), 24, 30, w - 120);

      // Hero price/tier text
      ctx.textAlign = "center";
      ctx.fillStyle = "#f8fafc";
      const val = cleanPropText(input.value || "$15.49/MO", 14).toUpperCase();
      ctx.font = `900 ${val.length > 9 ? 54 : 68}px sans-serif`;
      ctx.fillText(val, w * 0.5, h * 0.52, w * 0.86);

      // Bottom tier progress track
      const f = clamp(input.fillRatio, 0.08, 1);
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(w * 0.1, h * 0.74, w * 0.8, 26);
      ctx.fillStyle = accentHex;
      ctx.fillRect(w * 0.1, h * 0.74, Math.round(w * 0.8 * f), 26);
      ctx.textAlign = "left";
    },
    { srgb: true }
  );
  const tvMat = new THREE.MeshStandardMaterial({
    map: tvTex,
    emissive: 0xffffff,
    emissiveMap: tvTex,
    emissiveIntensity: 0.46,
    roughness: 0.62,
    metalness: 0.06,
  });
  const tvScreen = new THREE.Mesh(buildCurvedArcScreenGeometry(0.71, 0.39, 0.064, 12), tvMat);
  panelGroup.add(tvScreen);

  const chinLed = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.01, 0.012), ledMat);
  chinLed.position.set(0, -0.224, 0.008);
  panelGroup.add(chinLed);

  // Translucent AD LAYER glass pane sliding forward during payoff/xray
  const adTex = getCachedPropTexture(
    buildInputKey("tv_ad_layer", input),
    256,
    128,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "rgba(239,68,68,0.22)";
      ctx.fillRect(8, 8, w - 16, h - 16);
      ctx.strokeStyle = secondaryHex;
      ctx.lineWidth = 6;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.fillStyle = secondaryHex;
      ctx.fillRect(16, 16, 108, 30);
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 18px monospace";
      ctx.fillText("AD LAYER", 24, 37, 94);
    },
    { srgb: true }
  );
  const adMat = new THREE.MeshStandardMaterial({
    map: adTex,
    transparent: true,
    opacity: 0.85,
    roughness: 0.14,
    metalness: 0.15,
    depthWrite: false,
    side: THREE.DoubleSide,
    ...clipSpread(input),
  });
  const adPane = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.36), adMat);
  adPane.position.z = 0.078;
  panelGroup.add(adPane);

  return {
    root,
    boundsRadius: 0.43,
    heroHeight: 0.72,
    update(t, localProgress, payoff, xray) {
      const m = computeMotionTerms(input.motion, t, payoff, xray, input.cutawayStyle);
      panelGroup.position.y = 0.46 + m.floatBob;
      const slide = Math.max(m.explodeLift, easeIO(payoff) * 0.78);
      adPane.position.z = 0.078 + slide * 0.085;
      adMat.opacity = clamp(0.28 + 0.62 * Math.max(slide, localProgress * 0.35), 0.18, 0.9);
      ledMat.emissiveIntensity = 0.35 + 0.4 * m.pulse;
    },
  };
}

// =====================================================================
// 10. PRESCRIPTION BOTTLE
// =====================================================================
function buildPrescriptionBottle(input: BuildStudioPartInput): BuiltStudioPart {
  const root = new THREE.Group();
  root.name = "prescription_bottle";

  const accentHex = safeHex(input.accentColor, "#ef4444");
  const secondaryHex = safeHex(input.secondaryColor, "#38bdf8");
  const coasterMat = makeFinishMat("anodized_dark", input.colorwayIndex);
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    transparent: true,
    opacity: 0.56,
    roughness: 0.18,
    metalness: 0.08,
    depthWrite: false,
    side: THREE.DoubleSide,
    ...clipSpread(input),
  });
  const capMat = makeFinishMat("clinical_white", input.colorwayIndex);

  // Coaster tray seated at y = 0..0.038
  const coaster = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.235, 0.038, 20), coasterMat);
  coaster.position.y = 0.019;
  coaster.castShadow = true;
  coaster.receiveShadow = true;
  root.add(coaster);

  // Amber translucent pharmacy cylinder (y = 0.038..0.64)
  const bottleBody = new THREE.Mesh(new THREE.CylinderGeometry(0.162, 0.162, 0.59, 20), amberMat);
  bottleBody.position.y = 0.333;
  root.add(bottleBody);

  const neckLip = new THREE.Mesh(new THREE.TorusGeometry(0.162, 0.012, 6, 18), makeFinishMat("pharma_amber", 0));
  neckLip.rotation.x = Math.PI / 2;
  neckLip.position.y = 0.625;
  root.add(neckLip);

  // Vertical ribbed pharmacy cylinder accents (wrap rear/sides clear of front cutaway & Rx label)
  const ribs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.012, 0.52, 0.012), new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.3, transparent: true, opacity: 0.5, depthWrite: false }), 10);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 10; i++) {
    const a = 0.42 * Math.PI + (i / 9) * 1.16 * Math.PI;
    dummy.position.set(Math.sin(a) * 0.162, 0.33, Math.cos(a) * 0.162);
    dummy.rotation.set(0, a, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    ribs.setMatrixAt(i, dummy.matrix);
  }
  ribs.instanceMatrix.needsUpdate = true;
  root.add(ribs);

  // Stacked colored tablets visible inside amber shell
  const MAX_PILLS = 32;
  const pillGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.032, 10);
  const pillMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.06 });
  const pills = new THREE.InstancedMesh(pillGeo, pillMat, MAX_PILLS);
  const rng = mulberry32(input.seed + 77);
  const c1 = hexToColor(accentHex, 0xef4444);
  const c2 = hexToColor(secondaryHex, 0x38bdf8);
  const pillMatrices: THREE.Matrix4[] = [];
  for (let i = 0; i < MAX_PILLS; i++) {
    const layer = Math.floor(i / 4);
    const slot = i % 4;
    const angle = slot * (Math.PI * 0.5) + layer * 0.72 + (rng() - 0.5) * 0.25;
    const rad = 0.068 + (rng() - 0.5) * 0.018;
    dummy.position.set(Math.sin(angle) * rad, 0.062 + layer * 0.056 + (rng() - 0.5) * 0.01, Math.cos(angle) * rad);
    dummy.rotation.set((rng() - 0.5) * 0.42, rng() * Math.PI, (rng() - 0.5) * 0.42);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    pillMatrices.push(dummy.matrix.clone());
    pills.setColorAt(i, i % 3 === 0 ? c1 : i % 3 === 1 ? c2 : new THREE.Color(0xf8fafc));
  }
  pills.instanceMatrix.needsUpdate = true;
  if (pills.instanceColor) pills.instanceColor.needsUpdate = true;
  root.add(pills);

  // Crisp white Rx label wrapped on outer front/right exterior (left-to-right, FrontSide),
  // leaving the left front amber chamber completely open so pills glow through
  const rxTex = getCachedPropTexture(
    buildInputKey("rx_label_v2", input),
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#fafaf9";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.fillStyle = accentHex;
      ctx.fillRect(0, 0, w, 42);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 20px monospace";
      ctx.fillText("RX #4821", 18, 22, w - 36);
      ctx.textAlign = "center";
      ctx.fillStyle = "#111827";
      ctx.font = "900 28px sans-serif";
      ctx.fillText(cleanPropText(input.label || "PRESCRIPTION", 16).toUpperCase(), w * 0.5, 96, w - 32);
      ctx.fillStyle = "#dc2626";
      ctx.font = "900 40px sans-serif";
      ctx.fillText(cleanPropText(input.value || "$890/MO", 12).toUpperCase(), w * 0.5, 152, w - 32);
      ctx.fillStyle = "#e5e7eb";
      ctx.fillRect(22, 186, w - 44, 3);
      ctx.fillStyle = "#3f3f46";
      for (let bx = 26; bx < w - 28; bx += 10) {
        const bw = (bx * 7) % 13 < 6 ? 5 : 2;
        ctx.fillRect(bx, 200, bw, 32);
      }
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    },
    { srgb: true }
  );
  const rxMat = new THREE.MeshStandardMaterial({ map: rxTex, roughness: 0.86, metalness: 0.02, side: THREE.FrontSide });
  const rxWrap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.167, 0.167, 0.26, 20, 1, true, -0.12 * Math.PI, 0.48 * Math.PI),
    rxMat
  );
  rxWrap.position.y = 0.36;
  root.add(rxWrap);

  // Ridged white child-safety cap (y = 0.628..0.758)
  const capGroup = new THREE.Group();
  root.add(capGroup);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.186, 0.186, 0.128, 18), capMat);
  cap.position.y = 0.692;
  cap.castShadow = true;
  capGroup.add(cap);

  const capRibs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.016, 0.118, 0.018), capMat, 12);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    dummy.position.set(Math.sin(a) * 0.186, 0.692, Math.cos(a) * 0.186);
    dummy.rotation.set(0, a, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    capRibs.setMatrixAt(i, dummy.matrix);
  }
  capRibs.instanceMatrix.needsUpdate = true;
  capGroup.add(capRibs);

  // Front crisp angled Rx placard
  const placard = createFrontPlacard(input, "rx", 0.3, 0.1, coasterMat);
  placard.position.set(0, 0.09, 0.21);
  placard.rotation.x = -0.34;
  root.add(placard);

  const baseFill = clamp(input.fillRatio, 0.15, 0.96);

  return {
    root,
    boundsRadius: 0.3,
    heroHeight: 0.84,
    update(t, localProgress, payoff, xray) {
      const m = computeMotionTerms(input.motion, t, payoff, xray, input.cutawayStyle);
      const entry = easeIO(clamp(localProgress * 1.4));
      const shown = Math.max(3, Math.round(MAX_PILLS * baseFill * lerp(0.25, 1, entry)));
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let i = 0; i < MAX_PILLS; i++) {
        pills.setMatrixAt(i, i < shown ? pillMatrices[i] : zero);
      }
      pills.instanceMatrix.needsUpdate = true;

      const capLift =
        input.cutawayStyle === "exploded"
          ? m.explodeLift * 0.055
          : input.cutawayStyle === "xray_shell"
          ? m.explodeLift * 0.012
          : m.explodeLift * 0.028;
      capGroup.position.y = capLift + m.floatBob * 0.25;
      capGroup.rotation.y = m.spin * (input.motion === "spin_mechanism" ? 0.8 : 0.22);
      if (input.cutawayStyle === "xray_shell") {
        amberMat.opacity = lerp(0.58, 0.24, m.shellFade);
      }
    },
  };
}

// =====================================================================
// 11. GROCERY CARTON PACK
// =====================================================================
function buildGroceryCartonPack(input: BuildStudioPartInput): BuiltStudioPart {
  const root = new THREE.Group();
  root.name = "grocery_carton_pack";

  const accentHex = safeHex(input.accentColor, "#f59e0b");
  const secondaryHex = safeHex(input.secondaryColor, "#ef4444");
  const shelfMat = makeFinishMat("anodized_dark", input.colorwayIndex);
  const cartonOuterMat = new THREE.MeshStandardMaterial({
    color: hexToColor(accentHex, 0xd97706),
    roughness: 0.78,
    metalness: 0.04,
  });
  const cartonInnerMat = new THREE.MeshStandardMaterial({ color: 0xb08b63, roughness: 0.9, metalness: 0.02 });
  const granuleMat = new THREE.MeshStandardMaterial({ color: 0xe6b85c, roughness: 0.82, metalness: 0.04 });
  const markerMat = new THREE.MeshStandardMaterial({
    color: hexToColor(secondaryHex, 0xef4444),
    emissive: hexToColor(secondaryHex, 0xef4444),
    emissiveIntensity: 0.42,
    roughness: 0.45,
  });
  const linerMat = makeGlassMat(input, 0.22, 0xf8fafc);

  // Retail shelf base strip seated at y = 0..0.042
  const shelf = new THREE.Mesh(makeBevelBox(0.54, 0.042, 0.34, 0.018, 0.006), shelfMat);
  shelf.position.y = 0.021;
  shelf.castShadow = true;
  shelf.receiveShadow = true;
  root.add(shelf);

  // Hollow open-front beveled box shell (x: -0.21..0.21, y: 0.042..0.722, z: -0.12..0.12)
  const wallBack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.68, 0.018), cartonOuterMat);
  wallBack.position.set(0, 0.382, -0.111);
  wallBack.castShadow = true;
  root.add(wallBack);

  const wallBackInner = new THREE.Mesh(new THREE.PlaneGeometry(0.384, 0.644), cartonInnerMat);
  wallBackInner.position.set(0, 0.382, -0.101);
  root.add(wallBackInner);

  const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.68, 0.24), cartonOuterMat);
  wallL.position.set(-0.201, 0.382, 0);
  wallL.castShadow = true;
  const wallR = wallL.clone();
  wallR.position.x = 0.201;
  root.add(wallL, wallR);

  const wallTop = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.018, 0.24), cartonOuterMat);
  wallTop.position.set(0, 0.713, 0);
  const wallBot = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.018, 0.24), cartonOuterMat);
  wallBot.position.set(0, 0.051, 0);
  root.add(wallTop, wallBot);

  // Inner product fill column vs hollow slack-fill headspace
  const fillColumn = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1, 0.19), granuleMat);
  root.add(fillColumn);

  const linerBox = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.62, 0.2), linerMat);
  linerBox.position.set(0, 0.37, -0.005);
  root.add(linerBox);

  // Horizontal "SLACK FILL" level line bar
  const fillLine = new THREE.Mesh(new THREE.BoxGeometry(0.385, 0.016, 0.016), markerMat);
  root.add(fillLine);

  // Front retail CPG graphic face (clipped / sliding open)
  const frontTex = getCachedPropTexture(
    buildInputKey("carton_front", input),
    256,
    384,
    (ctx, w, h) => {
      const gr = ctx.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, accentHex);
      gr.addColorStop(1, "#1e293b");
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, 0, w, 66);
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffe14d";
      ctx.font = "900 28px sans-serif";
      ctx.fillText(cleanPropText(input.label || "FAMILY SIZE", 14).toUpperCase(), w * 0.5, 44, w * 0.88);

      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(20, 96, w - 40, 128);
      ctx.fillStyle = "#0f172a";
      ctx.font = "900 32px sans-serif";
      ctx.fillText(cleanPropText(input.value || "14.2 OZ", 12).toUpperCase(), w * 0.5, 174, w * 0.72);

      const f = clamp(input.fillRatio, 0.08, 1);
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillRect(36, 258, w - 72, 34);
      ctx.fillStyle = secondaryHex;
      ctx.fillRect(36, 258, Math.round((w - 72) * f), 34);
      ctx.textAlign = "left";
    },
    { srgb: true }
  );
  const frontMat = new THREE.MeshStandardMaterial({
    map: frontTex,
    roughness: 0.74,
    metalness: 0.05,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    ...clipSpread(input),
  });
  const frontDoor = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.68), frontMat);
  frontDoor.position.set(0, 0.382, 0.123);
  root.add(frontDoor);

  // Embossed front net-weight placard always visible on shelf edge
  const placard = createFrontPlacard(input, "carton", 0.36, 0.098, shelfMat);
  placard.position.set(0, 0.088, 0.158);
  placard.rotation.x = -0.32;
  root.add(placard);

  const baseFill = clamp(input.fillRatio, 0.12, 0.95);

  return {
    root,
    boundsRadius: 0.36,
    heroHeight: 0.78,
    update(t, localProgress, payoff, xray) {
      const m = computeMotionTerms(input.motion, t, payoff, xray, input.cutawayStyle);
      const entry = easeIO(clamp(localProgress * 1.4));
      const fill = clamp(lerp(0.16, baseFill, entry) + m.fillWave * 0.25, 0.1, 0.92);
      const h = lerp(0.08, 0.62, fill);
      fillColumn.scale.set(1, h, 1);
      fillColumn.position.set(0, 0.06 + h * 0.5, -0.005);
      fillLine.position.set(0, 0.06 + h, 0.098);
      markerMat.emissiveIntensity = 0.28 + 0.35 * m.pulse;

      const reveal = Math.max(m.explodeLift, input.cutawayStyle === "cross_section" ? 0.65 + 0.35 * easeIO(payoff) : xray);
      frontDoor.position.x = input.cutawayStyle === "exploded" ? reveal * 0.22 : 0;
      frontDoor.position.z = 0.123 + (input.cutawayStyle === "exploded" ? reveal * 0.08 : 0);
      frontMat.opacity = input.cutawayStyle === "cross_section" ? lerp(0.92, 0.12, reveal) : lerp(0.95, 0.22, m.shellFade);
      frontMat.depthWrite = frontMat.opacity > 0.72;
      frontDoor.visible = frontMat.opacity > 0.06;
    },
  };
}

// =====================================================================
// 12. ALUMINUM SODA CAN
// =====================================================================
function buildAluminumSodaCan(input: BuildStudioPartInput): BuiltStudioPart {
  const root = new THREE.Group();
  root.name = "aluminum_soda_can";

  const accentHex = safeHex(input.accentColor, "#ef4444");
  const aluMat = makeBrushedMetalMat(input, "brushed_steel");
  aluMat.side = THREE.DoubleSide;
  const coasterMat = makeFinishMat("anodized_dark", input.colorwayIndex);
  const glassMat = makeGlassMat(input, 0.22, 0xdbeafe);
  const sodaMat = new THREE.MeshStandardMaterial({
    color: hexToColor(accentHex, 0xef4444),
    emissive: hexToColor(accentHex, 0xef4444),
    emissiveIntensity: 0.26,
    roughness: 0.2,
    metalness: 0.15,
    transparent: true,
    opacity: 0.85,
  });
  const fizzMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65, metalness: 0.04 });

  // Grounded coaster disc at y = 0..0.032
  const coaster = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.215, 0.032, 20), coasterMat);
  coaster.position.y = 0.016;
  coaster.castShadow = true;
  coaster.receiveShadow = true;
  root.add(coaster);

  // Shouldered aluminum beverage can lathe (open cutaway front)
  const openHalf = 0.34 * Math.PI;
  const canPts: THREE.Vector2[] = [
    new THREE.Vector2(0.004, 0.032),
    new THREE.Vector2(0.132, 0.032),
    new THREE.Vector2(0.158, 0.068),
    new THREE.Vector2(0.16, 0.62),
    new THREE.Vector2(0.132, 0.705),
    new THREE.Vector2(0.138, 0.735),
    new THREE.Vector2(0.126, 0.742),
  ];
  const outer = new THREE.Mesh(
    new THREE.LatheGeometry(canPts, 18, openHalf, Math.PI * 2 - openHalf * 2),
    aluMat
  );
  outer.castShadow = true;
  outer.receiveShadow = true;
  root.add(outer);

  addCutawaySeamBars(root, 0.158, 0.072, 0.625, openHalf, aluMat);

  const frontGlass = new THREE.Mesh(
    new THREE.LatheGeometry(canPts, 14, -openHalf, openHalf * 2),
    glassMat
  );
  root.add(frontGlass);

  // Label ring wrapping exterior back & sides
  const canTex = getCachedPropTexture(
    buildInputKey("soda_label", input),
    512,
    256,
    (ctx, w, h) => {
      const gr = ctx.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, accentHex);
      gr.addColorStop(1, "#0f172a");
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = "#f8fafc";
      ctx.beginPath();
      ctx.moveTo(0, h * 0.65);
      ctx.lineTo(w, h * 0.28);
      ctx.lineTo(w, h * 0.56);
      ctx.lineTo(0, h * 0.92);
      ctx.closePath();
      ctx.fill();

      ctx.textAlign = "center";
      ctx.fillStyle = "#0f172a";
      ctx.font = "900 44px sans-serif";
      ctx.fillText(cleanPropText(input.label || "SODA", 12).toUpperCase(), w * 0.5, h * 0.55, w * 0.8);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "900 28px monospace";
      ctx.fillText(cleanPropText(input.value || "12 FL OZ", 12).toUpperCase(), w * 0.5, h * 0.82, w * 0.72);
      ctx.textAlign = "left";
    },
    { srgb: true }
  );
  const labelMat = new THREE.MeshStandardMaterial({ map: canTex, roughness: 0.42, metalness: 0.45, side: THREE.DoubleSide });
  const labelWrap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.163, 0.163, 0.52, 18, 1, true, openHalf, Math.PI * 2 - openHalf * 2),
    labelMat
  );
  labelWrap.position.y = 0.345;
  root.add(labelWrap);

  // Dynamic fizzing liquid inside + foam rim + rising bubbles
  const liquidGroup = new THREE.Group();
  root.add(liquidGroup);
  const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 1, 16), sodaMat);
  liquid.position.y = 0.5;
  liquidGroup.add(liquid);

  const foam = new THREE.Mesh(new THREE.CylinderGeometry(0.146, 0.146, 0.032, 16), fizzMat);
  foam.position.y = 1.0;
  liquidGroup.add(foam);

  const bubbles: THREE.Mesh[] = [];
  const rng = mulberry32(input.seed + 31);
  for (let i = 0; i < 8; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.011 + rng() * 0.008, 6, 6), fizzMat);
    b.position.set((rng() - 0.5) * 0.18, 0.1, 0.05 + rng() * 0.08);
    root.add(b);
    bubbles.push(b);
  }

  // Top metallic lid + pivoting pull tab
  const lidGroup = new THREE.Group();
  root.add(lidGroup);
  const topLid = new THREE.Mesh(new THREE.CylinderGeometry(0.128, 0.128, 0.018, 18), aluMat);
  topLid.position.y = 0.73;
  lidGroup.add(topLid);

  const tabPivot = new THREE.Group();
  tabPivot.position.set(0, 0.742, -0.02);
  const tab = new THREE.Mesh(makeBevelBox(0.044, 0.01, 0.088, 0.01, 0.002), aluMat);
  tab.position.z = 0.03;
  tabPivot.add(tab);
  lidGroup.add(tabPivot);

  // Crisp front plinth stat tag
  const placard = createFrontPlacard(input, "soda", 0.3, 0.095, coasterMat);
  placard.position.set(0, 0.084, 0.195);
  placard.rotation.x = -0.34;
  root.add(placard);

  const baseFill = clamp(input.fillRatio, 0.14, 0.94);

  return {
    root,
    boundsRadius: 0.28,
    heroHeight: 0.82,
    update(t, localProgress, payoff, xray) {
      const m = computeMotionTerms(input.motion, t, payoff, xray, input.cutawayStyle);
      const entry = easeIO(clamp(localProgress * 1.4));
      const fill = clamp(lerp(0.16, baseFill, entry) + m.fillWave * 0.45, 0.1, 0.9);
      const liqH = lerp(0.08, 0.56, fill);
      liquidGroup.position.y = 0.052;
      liquidGroup.scale.set(1, liqH, 1);
      foam.scale.set(1, 1 / Math.max(0.08, liqH), 1);

      bubbles.forEach((b, i) => {
        const ph = (m.flowPhase + i / bubbles.length) % 1;
        b.position.y = 0.07 + ph * (liqH - 0.02);
      });

      tabPivot.rotation.x = -0.58 * easeIO(payoff);
      lidGroup.position.y = m.explodeLift * 0.11 + m.floatBob * 0.7;
      sodaMat.emissiveIntensity = 0.2 + 0.2 * m.pulse;
      if (input.cutawayStyle === "xray_shell") {
        aluMat.transparent = m.shellFade > 0.08;
        aluMat.opacity = lerp(1, 0.26, m.shellFade);
        aluMat.depthWrite = aluMat.opacity > 0.72;
        labelMat.transparent = m.shellFade > 0.08;
        labelMat.opacity = lerp(1, 0.22, m.shellFade);
        labelMat.depthWrite = labelMat.opacity > 0.72;
      }
    },
  };
}

// =====================================================================
// 13. SNEAKER DISPLAY BOX
// =====================================================================
function buildSneakerDisplayBox(input: BuildStudioPartInput): BuiltStudioPart {
  const root = new THREE.Group();
  root.name = "sneaker_display_box";

  const accentHex = safeHex(input.accentColor, "#ef4444");
  const secondaryHex = safeHex(input.secondaryColor, "#38bdf8");
  const baseMat = makeFinishMat("anodized_dark", input.colorwayIndex);
  const railMat = makeBrushedMetalMat(input, "anodized_dark");
  const glassMat = makeGlassMat(input, 0.22, 0xdbeafe);
  const soleMat = new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.76, metalness: 0.04 });
  const outsoleMat = new THREE.MeshStandardMaterial({ color: hexToColor(accentHex, 0xef4444), roughness: 0.65, metalness: 0.06 });
  const upperMat = new THREE.MeshStandardMaterial({ color: hexToColor(accentHex, 0xef4444), roughness: 0.56, metalness: 0.08 });
  const collarMat = new THREE.MeshStandardMaterial({ color: hexToColor(secondaryHex, 0x1e293b), roughness: 0.62, metalness: 0.06 });
  const whiteLeatherMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.64, metalness: 0.04 });
  const stripMat = new THREE.MeshStandardMaterial({
    color: hexToColor(accentHex, 0xef4444),
    emissive: hexToColor(accentHex, 0xef4444),
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });

  // Grounded collector pedestal at y = 0..0.056
  const base = new THREE.Mesh(makeBevelBox(0.64, 0.056, 0.34, 0.022, 0.008), baseMat);
  base.position.y = 0.028;
  base.castShadow = true;
  base.receiveShadow = true;
  root.add(base);

  const glowStrip = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.01, 0.01), stripMat);
  glowStrip.position.set(0, 0.046, 0.168);
  root.add(glowStrip);

  // Acrylic drop-front display case frame (y = 0.056..0.46)
  const postGeo = new THREE.BoxGeometry(0.018, 0.404, 0.018);
  for (const [px, pz] of [
    [-0.29, -0.14],
    [0.29, -0.14],
    [-0.29, 0.14],
    [0.29, 0.14],
  ] as const) {
    const p = new THREE.Mesh(postGeo, railMat);
    p.position.set(px, 0.258, pz);
    root.add(p);
  }

  const caseTop = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.016, 0.3), glassMat);
  caseTop.position.set(0, 0.46, 0);
  root.add(caseTop);

  const caseBack = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.4, 0.012), glassMat);
  caseBack.position.set(0, 0.258, -0.145);
  root.add(caseBack);

  const caseL = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.4, 0.28), glassMat);
  caseL.position.set(-0.292, 0.258, 0);
  const caseR = caseL.clone();
  caseR.position.x = 0.292;
  root.add(caseL, caseR);

  // Hinged drop-front acrylic door
  const doorPivot = new THREE.Group();
  doorPivot.position.set(0, 0.062, 0.145);
  const dropDoor = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.39, 0.012), glassMat);
  dropDoor.position.set(0, 0.195, 0);
  doorPivot.add(dropDoor);
  root.add(doorPivot);

  // Sculpted sneaker silhouette seated cleanly inside on low clear riser
  const shoeGroup = new THREE.Group();
  shoeGroup.position.set(-0.02, 0.072, 0.0);
  shoeGroup.rotation.y = 0.14;
  root.add(shoeGroup);

  const soleShape = new THREE.Shape();
  soleShape.moveTo(-0.21, 0);
  soleShape.lineTo(0.18, 0);
  soleShape.quadraticCurveTo(0.24, 0.01, 0.25, 0.048);
  soleShape.lineTo(0.18, 0.056);
  soleShape.lineTo(-0.2, 0.068);
  soleShape.quadraticCurveTo(-0.23, 0.036, -0.21, 0);
  const midsoleGeo = new THREE.ExtrudeGeometry(soleShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 1,
    curveSegments: 4,
  });
  midsoleGeo.translate(0, 0, -0.07);
  midsoleGeo.computeVertexNormals();
  const midsole = new THREE.Mesh(midsoleGeo, soleMat);
  midsole.castShadow = true;
  shoeGroup.add(midsole);

  const tread = new THREE.Mesh(makeBevelBox(0.42, 0.018, 0.148, 0.006, 0.003), outsoleMat);
  tread.position.set(0.01, 0.008, 0);
  shoeGroup.add(tread);

  // Upper profile extruded
  const upperShape = new THREE.Shape();
  upperShape.moveTo(-0.195, 0.064);
  upperShape.lineTo(0.22, 0.052);
  upperShape.quadraticCurveTo(0.235, 0.098, 0.12, 0.125);
  upperShape.lineTo(0.02, 0.21);
  upperShape.lineTo(-0.08, 0.245);
  upperShape.lineTo(-0.17, 0.225);
  upperShape.quadraticCurveTo(-0.215, 0.15, -0.195, 0.064);
  const upperGeo = new THREE.ExtrudeGeometry(upperShape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.008,
    bevelSegments: 1,
    curveSegments: 4,
  });
  upperGeo.translate(0, 0, -0.06);
  upperGeo.computeVertexNormals();
  const upper = new THREE.Mesh(upperGeo, whiteLeatherMat);
  upper.castShadow = true;
  shoeGroup.add(upper);

  // Heel counter & collar cuff accent
  const heel = new THREE.Mesh(makeBevelBox(0.11, 0.135, 0.142, 0.016, 0.005), upperMat);
  heel.position.set(-0.135, 0.145, 0);
  shoeGroup.add(heel);

  const cuff = new THREE.Mesh(makeBevelBox(0.13, 0.058, 0.138, 0.014, 0.005), collarMat);
  cuff.position.set(-0.105, 0.23, 0);
  cuff.rotation.z = -0.18;
  shoeGroup.add(cuff);

  // Side chevron emblem stripe
  const stripe = new THREE.Mesh(makeBevelBox(0.16, 0.032, 0.016, 0.006, 0.003), upperMat);
  stripe.position.set(-0.01, 0.128, 0.072);
  stripe.rotation.z = -0.22;
  shoeGroup.add(stripe);

  // 4 diagonal white lace bars
  for (let i = 0; i < 4; i++) {
    const lace = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.012, 0.104), soleMat);
    lace.position.set(0.01 + i * 0.034, 0.205 - i * 0.022, 0);
    lace.rotation.z = -0.6;
    shoeGroup.add(lace);
  }

  // Glowing hang-tag badge on front-right edge
  const badge = createFrontPlacard(input, "sneaker", 0.28, 0.098, baseMat);
  badge.position.set(0.12, 0.088, 0.185);
  badge.rotation.x = -0.34;
  root.add(badge);

  return {
    root,
    boundsRadius: 0.41,
    heroHeight: 0.56,
    update(t, localProgress, payoff, xray) {
      const m = computeMotionTerms(input.motion, t, payoff, xray, input.cutawayStyle);
      const open = Math.max(m.explodeLift, input.cutawayStyle === "cross_section" ? easeIO(payoff) * 0.8 : 0);
      doorPivot.rotation.x = open * 0.46;
      shoeGroup.position.y = 0.072 + m.floatBob + open * 0.045;
      shoeGroup.rotation.y = 0.14 + Math.sin(t * 1.1) * 0.08 * clamp(localProgress);
      stripMat.emissiveIntensity = 0.36 + 0.36 * m.pulse;
    },
  };
}

// =====================================================================
// 14. GRADUATION CAP & DIPLOMA SCROLL
// =====================================================================
function buildGraduationCapScroll(input: BuildStudioPartInput): BuiltStudioPart {
  const root = new THREE.Group();
  root.name = "graduation_cap_scroll";

  const accentHex = safeHex(input.accentColor, "#e0b34a");
  const secondaryHex = safeHex(input.secondaryColor, "#dc2626");
  const plinthMat = makeFinishMat("anodized_dark", input.colorwayIndex);
  const capMat = new THREE.MeshStandardMaterial({ color: 0x161b24, roughness: 0.78, metalness: 0.12 });
  const goldMat = makeFinishMat("gold_alloy", input.colorwayIndex);
  const parchmentMat = new THREE.MeshStandardMaterial({ color: 0xf4ecd9, roughness: 0.86, metalness: 0.02 });
  const ribbonMat = new THREE.MeshStandardMaterial({
    color: hexToColor(secondaryHex, 0xdc2626),
    roughness: 0.44,
    metalness: 0.14,
  });
  const sealMat = new THREE.MeshStandardMaterial({
    color: hexToColor(accentHex, 0xe0b34a),
    roughness: 0.35,
    metalness: 0.65,
  });

  // Grounded stepped display plinth at y = 0..0.058
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.058, 20), plinthMat);
  plinth.position.y = 0.029;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  root.add(plinth);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.284, 0.008, 6, 20), goldMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.058;
  root.add(rim);

  // Subtle elevated velvet riser holding mortarboard cap proudly
  const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.135, 0.19, 16), plinthMat);
  riser.position.set(0, 0.153, -0.025);
  riser.castShadow = true;
  root.add(riser);

  // Mortarboard graduation cap
  const capGroup = new THREE.Group();
  capGroup.position.set(0, 0.255, -0.025);
  capGroup.rotation.x = 0.075;
  root.add(capGroup);

  const skullcap = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.162, 0.175, 18), capMat);
  skullcap.position.y = 0.088;
  skullcap.castShadow = true;
  capGroup.add(skullcap);

  const board = new THREE.Mesh(makeBevelBox(0.43, 0.024, 0.43, 0.016, 0.005), capMat);
  board.position.y = 0.184;
  board.rotation.y = Math.PI / 4;
  board.castShadow = true;
  capGroup.add(board);

  const button = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.02, 12), goldMat);
  button.position.y = 0.204;
  capGroup.add(button);

  // Draped gold tassel cord running to right diamond corner
  const cordCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.206, 0),
    new THREE.Vector3(0.16, 0.205, 0.016),
    new THREE.Vector3(0.308, 0.201, 0.0),
    new THREE.Vector3(0.312, 0.15, 0.0),
  ]);
  const cord = new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 12, 0.007, 6, false), goldMat);
  capGroup.add(cord);

  // Swinging gold tassel fringe
  const tasselPivot = new THREE.Group();
  tasselPivot.position.set(0.312, 0.15, 0);
  const tasselKnot = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), goldMat);
  tasselPivot.add(tasselKnot);
  const tasselCone = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.026, 0.115, 10), goldMat);
  tasselCone.position.y = -0.068;
  tasselPivot.add(tasselCone);
  capGroup.add(tasselPivot);

  // Rolled cream diploma parchment + ribbon band + wax seal
  const scrollGroup = new THREE.Group();
  scrollGroup.position.set(0, 0.105, 0.165);
  scrollGroup.rotation.z = 0.04;
  root.add(scrollGroup);

  const scroll = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.38, 16), parchmentMat);
  scroll.rotation.z = Math.PI / 2;
  scroll.castShadow = true;
  scrollGroup.add(scroll);

  const innerRoll = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.024, 0.386, 12),
    new THREE.MeshStandardMaterial({ color: 0x3b2f24, roughness: 0.9 })
  );
  innerRoll.rotation.z = Math.PI / 2;
  scrollGroup.add(innerRoll);

  const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.046, 16), ribbonMat);
  ribbon.rotation.z = Math.PI / 2;
  scrollGroup.add(ribbon);

  const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.016, 12), sealMat);
  seal.rotation.x = Math.PI / 2;
  seal.position.set(0, 0, 0.046);
  scrollGroup.add(seal);

  // Tiny brass fork cradles supporting diploma above plinth
  for (const fx of [-0.115, 0.115] as const) {
    const fork = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 0.044), goldMat);
    fork.position.set(fx, 0.072, 0.165);
    root.add(fork);
  }

  // Front crisp stat tag
  const badge = createFrontPlacard(input, "grad", 0.32, 0.1, plinthMat);
  badge.position.set(0, 0.078, 0.275);
  badge.rotation.x = -0.36;
  root.add(badge);

  return {
    root,
    boundsRadius: 0.36,
    heroHeight: 0.56,
    update(t, localProgress, payoff, xray) {
      const m = computeMotionTerms(input.motion, t, payoff, xray, input.cutawayStyle);
      capGroup.position.y = 0.255 + m.explodeLift * 0.085 + m.floatBob - m.stampDrop * 0.018;
      capGroup.rotation.y = Math.sin(t * 0.7) * 0.06 * clamp(localProgress);
      tasselPivot.rotation.z = Math.sin(t * 2.2) * (0.09 + 0.14 * clamp(payoff));
      tasselPivot.rotation.x = Math.cos(t * 1.7) * 0.05;
      scrollGroup.position.y = 0.105 + m.floatBob * 0.35;
    },
  };
}

// =====================================================================
// FACTORY DISPATCH
// =====================================================================
export function buildConsumerStudioPart(
  kind: string,
  input: BuildStudioPartInput
): BuiltStudioPart {
  switch (kind) {
    case "coffee_cup_cutaway":
      return buildCoffeeCupCutaway(input);
    case "pharma_autoinjector_pen":
      return buildPharmaAutoinjectorPen(input);
    case "pharma_vial_tray":
      return buildPharmaVialTray(input);
    case "gpu_heatsink_module":
      return buildGpuHeatsinkModule(input);
    case "water_cooling_tower":
      return buildWaterCoolingTower(input);
    case "fuel_pump_unit":
      return buildFuelPumpUnit(input);
    case "oil_barrel_drum":
      return buildOilBarrelDrum(input);
    case "smartphone_slate":
      return buildSmartphoneSlate(input);
    case "curved_tv_monitor":
      return buildCurvedTvMonitor(input);
    case "prescription_bottle":
      return buildPrescriptionBottle(input);
    case "grocery_carton_pack":
      return buildGroceryCartonPack(input);
    case "aluminum_soda_can":
      return buildAluminumSodaCan(input);
    case "sneaker_display_box":
      return buildSneakerDisplayBox(input);
    case "graduation_cap_scroll":
      return buildGraduationCapScroll(input);
    default:
      return buildGroceryCartonPack(input);
  }
}
