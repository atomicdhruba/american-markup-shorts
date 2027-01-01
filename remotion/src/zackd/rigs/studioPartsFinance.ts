import * as THREE from "three";
import { cleanPropText, getCachedPropTexture } from "../propCanvas";
import { clamp, easeIO, lerp, mulberry32 } from "../studioCore";

export interface BuiltFinancePart {
  readonly root: THREE.Group;
  readonly boundsRadius: number;
  readonly heroHeight: number;
  readonly update: (t: number, localProgress: number, payoff: number, xray: number) => void;
}

export interface BuildFinancePartInput {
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

export const FINANCE_PART_KINDS = [
  "airplane_tail_fin",
  "ev_battery_pack",
  "solar_panel_array",
  "ticket_kiosk_gate",
  "hydraulic_press_head",
  "gear_mechanism_box",
  "siphon_pipe_manifold",
  "balance_beam_scale",
  "led_price_billboard",
  "bar_pillar_cluster",
  "gauge_dial_console",
  "coin_mint_stack",
  "cash_bale_palette",
  "dossier_stamp_rig",
] as const;

export type FinancePartKind = (typeof FINANCE_PART_KINDS)[number];

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function safeHex(raw: string | undefined, fallback: string): string {
  const s = String(raw ?? "").trim();
  return HEX_RE.test(s) ? s : fallback;
}

function makeBevelBox(
  w: number,
  h: number,
  d: number,
  radius = 0.018,
  bevel = 0.007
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

function makeGearGeometry(
  innerR: number,
  outerR: number,
  teeth: number,
  depth: number
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.16;
    const a2 = a0 + step * 0.44;
    const a3 = a0 + step * 0.6;
    const p0x = Math.cos(a0) * innerR;
    const p0y = Math.sin(a0) * innerR;
    if (i === 0) shape.moveTo(p0x, p0y);
    else shape.lineTo(p0x, p0y);
    shape.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
    shape.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    shape.lineTo(Math.cos(a3) * innerR, Math.sin(a3) * innerR);
  }
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR * 0.34, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: Math.min(0.003, depth * 0.12),
    bevelSize: Math.min(0.0025, (outerR - innerR) * 0.14),
    bevelSegments: 1,
    curveSegments: 3,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

interface MaterialSpec {
  readonly color: number;
  readonly roughness: number;
  readonly metalness: number;
  readonly transparent?: boolean;
  readonly opacity?: number;
  readonly depthWrite?: boolean;
  readonly bump?: boolean;
}

const FINISH_TABLE: Readonly<Record<string, MaterialSpec>> = {
  brushed_steel: { color: 0xaab6c4, roughness: 0.3, metalness: 0.86, bump: true },
  anodized_dark: { color: 0x263140, roughness: 0.38, metalness: 0.78, bump: true },
  matte_ceramic: { color: 0xd8d3c9, roughness: 0.82, metalness: 0.04 },
  smoked_glass: {
    color: 0xdbeafe,
    roughness: 0.14,
    metalness: 0.15,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  },
  copper_brass: { color: 0xd4a042, roughness: 0.26, metalness: 0.9, bump: true },
  pharma_amber: {
    color: 0xc86d1f,
    roughness: 0.22,
    metalness: 0.08,
    transparent: true,
    opacity: 0.72,
  },
  clinical_white: { color: 0xedf1f6, roughness: 0.48, metalness: 0.06 },
  cash_green: { color: 0x1d7a52, roughness: 0.42, metalness: 0.22 },
  alert_coral: { color: 0xe25341, roughness: 0.36, metalness: 0.18 },
  ice_cyan: { color: 0x38bdf8, roughness: 0.28, metalness: 0.32 },
  gold_alloy: { color: 0xe9ba4c, roughness: 0.22, metalness: 0.94, bump: true },
};

interface SharedPalette {
  readonly finishKey: string;
  readonly accentHex: string;
  readonly secondaryHex: string;
  readonly fillRatio: number;
  readonly labelText: string;
  readonly valueText: string;
  readonly clipPlanes: THREE.Plane[];
  readonly heroMat: THREE.MeshStandardMaterial;
  readonly steelMat: THREE.MeshStandardMaterial;
  readonly darkSteelMat: THREE.MeshStandardMaterial;
  readonly brassMat: THREE.MeshStandardMaterial;
  readonly copperMat: THREE.MeshStandardMaterial;
  readonly chromeMat: THREE.MeshStandardMaterial;
  readonly goldMat: THREE.MeshStandardMaterial;
  readonly ceramicMat: THREE.MeshStandardMaterial;
  readonly accentMat: THREE.MeshStandardMaterial;
  readonly secondaryMat: THREE.MeshStandardMaterial;
  readonly glassMat: THREE.MeshStandardMaterial;
  readonly plinthMat: THREE.MeshStandardMaterial;
  readonly brushedBump: THREE.CanvasTexture;
}

function getBrushedBump(seed: number): THREE.CanvasTexture {
  return getCachedPropTexture(
    `fin_bump|${seed % 7}`,
    128,
    128,
    (ctx, w, h) => {
      const r = mulberry32(101 + (seed % 7) * 13);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 2) {
        const v = 110 + Math.floor(r() * 34);
        ctx.fillStyle = `rgba(${v},${v},${v},0.42)`;
        ctx.fillRect(0, y, w, 1);
      }
    },
    { srgb: false, repeat: [2, 2] }
  );
}

function makeFinishMaterial(
  finish: string,
  bump: THREE.CanvasTexture,
  colorwayIndex: number,
  clipPlanes?: THREE.Plane[]
): THREE.MeshStandardMaterial {
  const spec = FINISH_TABLE[finish] ?? FINISH_TABLE.brushed_steel;
  const col = new THREE.Color(spec.color);
  if (colorwayIndex > 0 && finish !== "smoked_glass" && finish !== "clinical_white") {
    const shift = ((colorwayIndex % 5) - 2) * 0.015;
    col.offsetHSL(shift * 0.5, 0, shift);
  }
  const hasClips = Boolean(clipPlanes && clipPlanes.length > 0);
  const params: THREE.MeshStandardMaterialParameters = {
    color: col,
    roughness: spec.roughness,
    metalness: spec.metalness,
    transparent: Boolean(spec.transparent),
    opacity: spec.opacity ?? 1,
    depthWrite: spec.depthWrite ?? true,
    side: hasClips || spec.transparent ? THREE.DoubleSide : THREE.FrontSide,
  };
  if (spec.bump) {
    params.bumpMap = bump;
    params.bumpScale = 0.006;
  }
  if (hasClips && clipPlanes) {
    params.clippingPlanes = clipPlanes;
  }
  return new THREE.MeshStandardMaterial(params);
}

function makeGlassMaterial(clipPlanes: THREE.Plane[]): THREE.MeshStandardMaterial {
  const params: THREE.MeshStandardMaterialParameters = {
    color: 0xdbeafe,
    transparent: true,
    opacity: 0.24,
    roughness: 0.14,
    metalness: 0.15,
    depthWrite: false,
    side: THREE.DoubleSide,
  };
  if (clipPlanes.length > 0) {
    params.clippingPlanes = clipPlanes;
  }
  return new THREE.MeshStandardMaterial(params);
}

function createPalette(input: BuildFinancePartInput): SharedPalette {
  const accentHex = safeHex(input.accentColor, "#10b981");
  const secondaryHex = safeHex(input.secondaryColor, "#38bdf8");
  const fillRatio = clamp(Number.isFinite(input.fillRatio) ? input.fillRatio : 0.62, 0.08, 1.0);
  const labelText = cleanPropText(input.label || "METRIC", 20).toUpperCase();
  const valueText = cleanPropText(input.value || `${Math.round(fillRatio * 100)}%`, 16).toUpperCase();
  const clipPlanes = [...input.clipPlanes];
  const brushedBump = getBrushedBump(input.seed);
  const hasClips = clipPlanes.length > 0;

  return {
    finishKey: input.finish,
    accentHex,
    secondaryHex,
    fillRatio,
    labelText,
    valueText,
    clipPlanes,
    heroMat: makeFinishMaterial(input.finish, brushedBump, input.colorwayIndex, clipPlanes),
    steelMat: new THREE.MeshStandardMaterial({
      color: 0xa7b4c4,
      roughness: 0.32,
      metalness: 0.84,
      bumpMap: brushedBump,
      bumpScale: 0.005,
    }),
    darkSteelMat: new THREE.MeshStandardMaterial({
      color: 0x26303d,
      roughness: 0.42,
      metalness: 0.72,
      bumpMap: brushedBump,
      bumpScale: 0.004,
      side: hasClips ? THREE.DoubleSide : THREE.FrontSide,
    }),
    brassMat: new THREE.MeshStandardMaterial({
      color: 0xd6a244,
      roughness: 0.25,
      metalness: 0.9,
      bumpMap: brushedBump,
      bumpScale: 0.004,
    }),
    copperMat: new THREE.MeshStandardMaterial({
      color: 0xc97343,
      roughness: 0.28,
      metalness: 0.88,
    }),
    chromeMat: new THREE.MeshStandardMaterial({
      color: 0xdbe4ee,
      roughness: 0.16,
      metalness: 0.95,
    }),
    goldMat: new THREE.MeshStandardMaterial({
      color: 0xe8b94a,
      roughness: 0.22,
      metalness: 0.93,
    }),
    ceramicMat: new THREE.MeshStandardMaterial({
      color: 0xdfdace,
      roughness: 0.78,
      metalness: 0.05,
    }),
    accentMat: new THREE.MeshStandardMaterial({
      color: accentHex,
      roughness: 0.32,
      metalness: 0.26,
      emissive: accentHex,
      emissiveIntensity: 0.24,
    }),
    secondaryMat: new THREE.MeshStandardMaterial({
      color: secondaryHex,
      roughness: 0.36,
      metalness: 0.28,
      emissive: secondaryHex,
      emissiveIntensity: 0.2,
    }),
    glassMat: makeGlassMaterial(clipPlanes),
    plinthMat: new THREE.MeshStandardMaterial({
      color: 0x1c2432,
      roughness: 0.8,
      metalness: 0.2,
    }),
    brushedBump,
  };
}

function makeBadgeTexture(
  keyPrefix: string,
  label: string,
  value: string,
  accentHex: string,
  w = 384,
  h = 128,
  opts?: { dark?: boolean; ratio?: number }
): THREE.CanvasTexture {
  const dark = opts?.dark !== false;
  const ratio = opts?.ratio;
  const rKey = ratio !== undefined ? Math.round(ratio * 100) : "n";
  const key = `${keyPrefix}|${label}|${value}|${accentHex}|${dark ? 1 : 0}|${rKey}`;
  return getCachedPropTexture(
    key,
    w,
    h,
    (ctx, cw, ch) => {
      if (dark) {
        const g = ctx.createLinearGradient(0, 0, 0, ch);
        g.addColorStop(0, "#0f1c2e");
        g.addColorStop(1, "#08101c");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, cw, ch);
        ctx.fillStyle = accentHex;
        ctx.fillRect(0, 0, cw, Math.max(4, Math.round(ch * 0.08)));
        ctx.strokeStyle = "rgba(255,255,255,0.22)";
        ctx.lineWidth = 3;
        ctx.strokeRect(2, 2, cw - 4, ch - 4);
      } else {
        const g = ctx.createLinearGradient(0, 0, 0, ch);
        g.addColorStop(0, "#dfba64");
        g.addColorStop(0.5, "#f0d284");
        g.addColorStop(1, "#b48631");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, cw, ch);
        ctx.strokeStyle = "#4d3610";
        ctx.lineWidth = 6;
        ctx.strokeRect(5, 5, cw - 10, ch - 10);
      }

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = dark ? "#93c5fd" : "#3f2a0b";
      ctx.font = `800 ${Math.round(ch * 0.22)}px monospace`;
      ctx.fillText(label, cw * 0.5, ch * (ratio !== undefined ? 0.28 : 0.34), cw * 0.88);

      ctx.fillStyle = dark ? "#f8fafc" : "#181006";
      ctx.font = `900 ${Math.round(ch * (value.length > 9 ? 0.32 : 0.38))}px sans-serif`;
      ctx.fillText(value, cw * 0.5, ch * (ratio !== undefined ? 0.6 : 0.69), cw * 0.88);

      if (ratio !== undefined) {
        const bx = cw * 0.08;
        const bw = cw * 0.84;
        const by = ch * 0.82;
        const bh = Math.max(6, Math.round(ch * 0.09));
        ctx.fillStyle = dark ? "#1e293b" : "rgba(0,0,0,0.25)";
        ctx.fillRect(bx, by, bw, bh);
        ctx.fillStyle = accentHex;
        ctx.fillRect(bx, by, bw * clamp(ratio, 0.04, 1), bh);
      }
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    },
    { srgb: true }
  );
}

function makeBadgeMesh(
  w: number,
  h: number,
  tex: THREE.CanvasTexture,
  dark = true
): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex,
    emissive: 0xffffff,
    emissiveMap: tex,
    emissiveIntensity: dark ? 0.34 : 0.14,
    roughness: 0.88,
    metalness: 0.0,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
}

function makeAngledPlaque(
  w: number,
  h: number,
  p: SharedPalette,
  keyPrefix: string,
  dark = true,
  ratio?: number
): THREE.Group {
  const g = new THREE.Group();
  const bezel = new THREE.Mesh(makeBevelBox(w + 0.024, h + 0.022, 0.022, 0.01, 0.005), p.darkSteelMat);
  bezel.castShadow = true;
  g.add(bezel);
  const tex = makeBadgeTexture(keyPrefix, p.labelText, p.valueText, p.accentHex, 384, 128, {
    dark,
    ratio,
  });
  const face = makeBadgeMesh(w, h, tex, dark);
  face.position.z = 0.0125;
  g.add(face);
  return g;
}

function computeMotionScalar(motion: string, t: number, payoff: number): number {
  const p = clamp(payoff);
  switch (motion) {
    case "piston_compress":
      return clamp(0.18 + 0.62 * (0.5 - 0.5 * Math.cos(t * 2.1)) + p * 0.32);
    case "stamp_impact": {
      const cyc = ((t * 0.65) % 1 + 1) % 1;
      const slam = cyc > 0.68 && cyc < 0.82 ? easeIO((cyc - 0.68) / 0.14) : cyc >= 0.82 ? Math.max(0, 1 - (cyc - 0.82) / 0.18) : 0;
      return clamp(Math.max(slam, p > 0.55 ? 0.92 : p * 0.6));
    }
    case "needle_surge":
      return clamp(0.5 + 0.14 * Math.sin(t * 3.1) + p * 0.38);
    case "float_inspect":
      return 0.5 + 0.5 * Math.sin(t * 1.4);
    default:
      return p;
  }
}

function applyCutawayCover(
  cover: THREE.Object3D,
  mat: THREE.MeshStandardMaterial,
  baseY: number,
  baseZ: number,
  cutawayStyle: BuildFinancePartInput["cutawayStyle"],
  xray: number,
  baseOpacity = 1.0,
  liftY = 0.14,
  slideZ = 0.06
): void {
  const k = easeIO(clamp(xray));
  if (cutawayStyle === "exploded") {
    cover.position.y = baseY + k * liftY;
    cover.position.z = baseZ + k * slideZ;
    mat.opacity = baseOpacity;
    mat.transparent = baseOpacity < 0.99;
    mat.depthWrite = baseOpacity >= 0.99;
  } else if (cutawayStyle === "xray_shell") {
    cover.position.y = baseY;
    cover.position.z = baseZ;
    const op = lerp(baseOpacity, Math.min(0.18, baseOpacity), k);
    mat.transparent = op < 0.98;
    mat.opacity = op;
    mat.depthWrite = op >= 0.4;
  } else {
    cover.position.y = baseY;
    cover.position.z = baseZ;
    mat.opacity = baseOpacity;
    mat.transparent = baseOpacity < 0.99;
    mat.depthWrite = baseOpacity >= 0.99;
  }
}

function finishPart(
  root: THREE.Group,
  boundsRadius: number,
  heroHeight: number,
  update: BuiltFinancePart["update"]
): BuiltFinancePart {
  return { root, boundsRadius, heroHeight, update };
}

// ------------------------------------------------------------------
// 1. AIRPLANE TAIL FIN
// ------------------------------------------------------------------
function buildAirplaneTailFin(input: BuildFinancePartInput): BuiltFinancePart {
  const p = createPalette(input);
  const root = new THREE.Group();
  root.name = "finance_airplane_tail_fin";

  const plinth = new THREE.Mesh(makeBevelBox(0.6, 0.05, 0.36, 0.02, 0.008), p.plinthMat);
  plinth.position.set(0, 0.025, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  root.add(plinth);

  const saddleGeo = makeBevelBox(0.06, 0.14, 0.2, 0.012, 0.005);
  for (const sx of [-0.14, 0.14]) {
    const saddle = new THREE.Mesh(saddleGeo, p.darkSteelMat);
    saddle.position.set(sx, 0.12, -0.02);
    saddle.castShadow = true;
    root.add(saddle);
  }

  // Fuselage section (axis along X)
  const fuseY = 0.295;
  const fuseZ = -0.02;
  const fuseR = 0.135;
  const fuseLen = 0.48;
  const fuseShellMat = makeFinishMaterial(input.finish === "anodized_dark" ? "clinical_white" : input.finish, p.brushedBump, input.colorwayIndex, p.clipPlanes);
  const fuseGeo = new THREE.CylinderGeometry(fuseR, fuseR, fuseLen, 18, 1, true, Math.PI * 0.28, Math.PI * 1.44);
  fuseGeo.rotateZ(Math.PI / 2);
  const fuseShell = new THREE.Mesh(fuseGeo, fuseShellMat);
  fuseShell.position.set(0, fuseY, fuseZ);
  fuseShell.castShadow = true;
  fuseShell.receiveShadow = true;
  root.add(fuseShell);

  // Dark cabin interior backing & deck
  const cabinDeck = new THREE.Mesh(new THREE.BoxGeometry(fuseLen - 0.02, 0.018, fuseR * 1.75), p.darkSteelMat);
  cabinDeck.position.set(0, fuseY - 0.03, fuseZ);
  root.add(cabinDeck);

  // Backlit passenger cabin window strip
  const winTex = getCachedPropTexture(
    `fin_air_win|${p.secondaryHex}`,
    256,
    64,
    (ctx, w, h) => {
      ctx.fillStyle = "#16263d";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 6; i++) {
        const cx = 24 + i * 40;
        const g = ctx.createLinearGradient(0, 12, 0, 52);
        g.addColorStop(0, "#e0f2fe");
        g.addColorStop(1, p.secondaryHex);
        ctx.fillStyle = g;
        ctx.fillRect(cx - 11, 14, 22, 34);
        ctx.strokeStyle = "#94a3b8";
        ctx.lineWidth = 2;
        ctx.strokeRect(cx - 11, 14, 22, 34);
      }
    },
    { srgb: true }
  );
  const winStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(0.41, 0.072),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: winTex,
      emissive: 0xffffff,
      emissiveMap: winTex,
      emissiveIntensity: 0.72,
      roughness: 0.45,
      metalness: 0.05,
    })
  );
  winStrip.position.set(-0.01, fuseY + 0.03, fuseZ + 0.038);
  root.add(winStrip);

  // Tiny seat rows inside cutaway cabin
  const seatGeo = new THREE.BoxGeometry(0.032, 0.048, 0.04);
  for (let i = 0; i < 5; i++) {
    const seat = new THREE.Mesh(seatGeo, p.accentMat);
    seat.position.set(-0.15 + i * 0.075, fuseY + 0.002, fuseZ + 0.068);
    root.add(seat);
  }

  // Front smoked glass cutaway hatch
  const hatchGeo = new THREE.CylinderGeometry(fuseR + 0.003, fuseR + 0.003, fuseLen - 0.01, 14, 1, true, -Math.PI * 0.28, Math.PI * 0.56);
  hatchGeo.rotateZ(Math.PI / 2);
  const hatch = new THREE.Mesh(hatchGeo, p.glassMat);
  hatch.position.set(0, fuseY, fuseZ);
  root.add(hatch);

  // Bulkhead collar rings on left & right cut fuselage ends
  const ringGeo = new THREE.TorusGeometry(fuseR - 0.002, 0.014, 8, 18);
  ringGeo.rotateY(Math.PI / 2);
  for (const ex of [-fuseLen / 2, fuseLen / 2]) {
    const ring = new THREE.Mesh(ringGeo, p.steelMat);
    ring.position.set(ex, fuseY, fuseZ);
    root.add(ring);
    const cap = new THREE.Mesh(new THREE.CircleGeometry(fuseR - 0.01, 14), p.darkSteelMat);
    cap.rotation.y = ex < 0 ? -Math.PI / 2 : Math.PI / 2;
    cap.position.set(ex, fuseY, fuseZ);
    root.add(cap);
  }

  // Swept vertical stabilizer tail fin
  const finShape = new THREE.Shape();
  finShape.moveTo(-0.08, 0);
  finShape.lineTo(0.21, 0);
  finShape.lineTo(0.25, 0.52);
  finShape.lineTo(0.14, 0.54);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.03,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 1,
    curveSegments: 3,
  });
  finGeo.translate(0, 0, -0.015);
  finGeo.computeVertexNormals();
  const finMesh = new THREE.Mesh(finGeo, p.accentMat);
  finMesh.position.set(0.01, fuseY + fuseR - 0.025, fuseZ);
  finMesh.castShadow = true;
  finMesh.receiveShadow = true;
  root.add(finMesh);

  // Crisp rudder stripe accent bar
  const rudderBar = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.44, 0.048), p.goldMat);
  rudderBar.position.set(0.22, fuseY + 0.36, fuseZ);
  rudderBar.rotation.z = -0.06;
  root.add(rudderBar);

  // Horizontal stabilizers
  const hStabGeo = makeBevelBox(0.12, 0.022, 0.14, 0.008, 0.004);
  for (const side of [-1, 1]) {
    const hs = new THREE.Mesh(hStabGeo, p.steelMat);
    hs.position.set(0.12, fuseY + 0.035, fuseZ + side * 0.165);
    hs.rotation.y = side * 0.25;
    root.add(hs);
  }

  // Turbine cowl mounted cleanly on left-upper side pylon (clear of front plaque)
  const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.075), p.darkSteelMat);
  pylon.position.set(-0.14, fuseY - 0.04, fuseZ + 0.105);
  pylon.rotation.x = 0.38;
  root.add(pylon);

  const cowlGroup = new THREE.Group();
  cowlGroup.position.set(-0.14, fuseY - 0.065, fuseZ + 0.135);
  root.add(cowlGroup);

  const cowlGeo = new THREE.CylinderGeometry(0.054, 0.048, 0.125, 16, 1, true);
  cowlGeo.rotateZ(Math.PI / 2);
  const cowlMat = p.steelMat.clone();
  cowlMat.side = THREE.DoubleSide;
  const cowl = new THREE.Mesh(cowlGeo, cowlMat);
  cowl.castShadow = true;
  cowlGroup.add(cowl);

  const intakeRing = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.007, 8, 16), p.chromeMat);
  intakeRing.rotation.y = Math.PI / 2;
  intakeRing.position.x = -0.062;
  cowlGroup.add(intakeRing);

  const fanHub = new THREE.Group();
  fanHub.position.x = -0.036;
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.019, 0.04, 10), p.darkSteelMat);
  spinner.rotation.z = Math.PI / 2;
  fanHub.add(spinner);
  const bladeGeo = new THREE.BoxGeometry(0.007, 0.038, 0.013);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const blade = new THREE.Mesh(bladeGeo, p.chromeMat);
    blade.position.set(0, Math.cos(a) * 0.026, Math.sin(a) * 0.026);
    blade.rotation.x = a;
    blade.rotation.y = 0.4;
    fanHub.add(blade);
  }
  cowlGroup.add(fanHub);

  // Airline code plate on front plinth (well clear of cowl)
  const plaque = makeAngledPlaque(0.32, 0.09, p, "fin_air", true);
  plaque.position.set(0.08, 0.092, 0.148);
  plaque.rotation.x = -0.42;
  root.add(plaque);

  const update = (t: number, _lp: number, payoff: number, xray: number) => {
    const spinSpeed = input.motion === "spin_mechanism" ? 6.2 : 3.4;
    fanHub.rotation.x = t * spinSpeed;
    const floatLift = input.motion === "float_inspect" ? Math.sin(t * 1.4) * 0.008 : 0;
    cowlGroup.position.y = fuseY - 0.065 + floatLift * 0.3;
    const hatchLift = Math.max(xray, payoff * 0.35);
    applyCutawayCover(hatch, p.glassMat, fuseY, fuseZ, input.cutawayStyle, hatchLift, 0.24, 0.09, 0.08);
  };

  return finishPart(root, 0.41, 0.96, update);
}

// ------------------------------------------------------------------
// 2. EV BATTERY PACK
// ------------------------------------------------------------------
function buildEvBatteryPack(input: BuildFinancePartInput): BuiltFinancePart {
  const p = createPalette(input);
  const root = new THREE.Group();
  root.name = "finance_ev_battery_pack";

  // Skid feet seated cleanly at y = 0
  const footGeo = makeBevelBox(0.56, 0.036, 0.075, 0.01, 0.004);
  for (const fz of [-0.17, 0.17]) {
    const foot = new THREE.Mesh(footGeo, p.darkSteelMat);
    foot.position.set(0, 0.018, fz);
    foot.castShadow = true;
    foot.receiveShadow = true;
    root.add(foot);
  }

  // Machined aluminum floorpan tray (y = 0.036..0.116)
  const trayFloor = new THREE.Mesh(makeBevelBox(0.58, 0.036, 0.44, 0.016, 0.006), p.steelMat);
  trayFloor.position.set(0, 0.054, 0);
  trayFloor.castShadow = true;
  trayFloor.receiveShadow = true;
  root.add(trayFloor);

  // Perimeter rim walls
  const wallH = 0.165;
  const wallY = 0.072 + wallH / 2;
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(0.56, wallH, 0.024), p.darkSteelMat);
  backWall.position.set(0, wallY, -0.205);
  const frontLip = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.068, 0.022), p.darkSteelMat);
  frontLip.position.set(0, 0.106, 0.205);
  const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.024, wallH, 0.43), p.steelMat);
  sideL.position.set(-0.275, wallY, 0);
  const sideR = sideL.clone();
  sideR.position.x = 0.275;
  root.add(backWall, frontLip, sideL, sideR);

  // 6x4 cylindrical 4680-style lithium cell matrix
  const COLS = 6;
  const ROWS = 4;
  const cellGeo = new THREE.CylinderGeometry(0.029, 0.029, 0.138, 10);
  const capGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.012, 10);
  const chargedCapMat = new THREE.MeshStandardMaterial({
    color: p.accentHex,
    emissive: p.accentHex,
    emissiveIntensity: 0.42,
    roughness: 0.34,
    metalness: 0.22,
  });
  const cappedCapMat = new THREE.MeshStandardMaterial({
    color: 0x3b4656,
    roughness: 0.56,
    metalness: 0.42,
  });

  const cellBody = new THREE.InstancedMesh(cellGeo, p.darkSteelMat, COLS * ROWS);
  cellBody.castShadow = true;
  const chargedCaps = new THREE.InstancedMesh(capGeo, chargedCapMat, COLS * ROWS);
  const cappedCaps = new THREE.InstancedMesh(capGeo, cappedCapMat, COLS * ROWS);
  const dummy = new THREE.Object3D();

  const totalCells = COLS * ROWS;
  const chargedCount = Math.max(1, Math.round(p.fillRatio * totalCells));
  const cellPos: Array<[number, number]> = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const idx = r * COLS + c;
      const cx = -0.2 + c * 0.08;
      const cz = -0.125 + r * 0.083;
      cellPos.push([cx, cz]);
      dummy.position.set(cx, 0.141, cz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      cellBody.setMatrixAt(idx, dummy.matrix);

      const isCharged = idx < chargedCount;
      dummy.position.set(cx, 0.214, cz);
      dummy.scale.setScalar(isCharged ? 1 : 0);
      dummy.updateMatrix();
      chargedCaps.setMatrixAt(idx, dummy.matrix);

      dummy.scale.setScalar(isCharged ? 0 : 1);
      dummy.updateMatrix();
      cappedCaps.setMatrixAt(idx, dummy.matrix);
    }
  }
  cellBody.instanceMatrix.needsUpdate = true;
  chargedCaps.instanceMatrix.needsUpdate = true;
  cappedCaps.instanceMatrix.needsUpdate = true;
  root.add(cellBody, chargedCaps, cappedCaps);

  // Copper BMS busbars connecting cell rows
  const busGeo = new THREE.BoxGeometry(0.46, 0.01, 0.016);
  for (let r = 0; r < ROWS; r++) {
    const bus = new THREE.Mesh(busGeo, p.copperMat);
    bus.position.set(0, 0.224, -0.125 + r * 0.083);
    root.add(bus);
  }

  // Side HV orange connectors
  const hvMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.42, metalness: 0.15 });
  const hvBlock = new THREE.Mesh(makeBevelBox(0.055, 0.075, 0.085, 0.008, 0.004), hvMat);
  hvBlock.position.set(0.24, 0.265, -0.12);
  root.add(hvBlock);

  // Cutaway protective lid group
  const lidGroup = new THREE.Group();
  const lidBaseY = 0.258;
  lidGroup.position.set(0, lidBaseY, 0);
  const lidMat = makeFinishMaterial("anodized_dark", p.brushedBump, input.colorwayIndex, p.clipPlanes);
  const lidFrame = new THREE.Mesh(makeBevelBox(0.56, 0.022, 0.42, 0.014, 0.005), lidMat);
  lidGroup.add(lidFrame);
  const lidGlass = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.014, 0.3), p.glassMat);
  lidGlass.position.y = 0.01;
  lidGroup.add(lidGlass);
  root.add(lidGroup);

  // Front spec badge angled toward camera
  const badge = makeAngledPlaque(0.38, 0.1, p, "fin_ev", true, p.fillRatio);
  badge.position.set(0, 0.125, 0.232);
  badge.rotation.x = -0.36;
  root.add(badge);

  const update = (t: number, _lp: number, payoff: number, xray: number) => {
    const openAmt = Math.max(xray, input.cutawayStyle === "exploded" ? 0.55 + payoff * 0.45 : payoff * 0.65);
    applyCutawayCover(lidGroup, lidMat, lidBaseY, 0, input.cutawayStyle, openAmt, 0.92, 0.18, 0.06);
    const activeGlow = 0.34 + 0.18 * Math.sin(t * 2.8) + payoff * 0.22;
    chargedCapMat.emissiveIntensity = activeGlow;

    const dynCharged = clamp(
      Math.round(p.fillRatio * lerp(0.58, 1.0, easeIO(clamp(0.45 + payoff * 0.55))) * totalCells),
      1,
      totalCells
    );
    for (let i = 0; i < totalCells; i++) {
      const [cx, cz] = cellPos[i];
      const on = i < dynCharged;
      dummy.position.set(cx, 0.214, cz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(on ? 1 : 0);
      dummy.updateMatrix();
      chargedCaps.setMatrixAt(i, dummy.matrix);
      dummy.scale.setScalar(on ? 0 : 1);
      dummy.updateMatrix();
      cappedCaps.setMatrixAt(i, dummy.matrix);
    }
    chargedCaps.instanceMatrix.needsUpdate = true;
    cappedCaps.instanceMatrix.needsUpdate = true;
  };

  return finishPart(root, 0.4, 0.46, update);
}

// ------------------------------------------------------------------
// 3. SOLAR PANEL ARRAY
// ------------------------------------------------------------------
function buildSolarPanelArray(input: BuildFinancePartInput): BuiltFinancePart {
  const p = createPalette(input);
  const root = new THREE.Group();
  root.name = "finance_solar_panel_array";

  const slab = new THREE.Mesh(makeBevelBox(0.56, 0.055, 0.42, 0.02, 0.008), p.plinthMat);
  slab.position.set(0, 0.0275, 0);
  slab.castShadow = true;
  slab.receiveShadow = true;
  root.add(slab);

  // Twin rear support struts seated flush on slab
  const strutGeo = new THREE.CylinderGeometry(0.014, 0.017, 0.34, 8);
  for (const sx of [-0.21, 0.03]) {
    const strut = new THREE.Mesh(strutGeo, p.steelMat);
    strut.position.set(sx, 0.215, -0.055);
    strut.castShadow = true;
    root.add(strut);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.016, 0.06), p.darkSteelMat);
    foot.position.set(sx, 0.063, -0.055);
    root.add(foot);
  }

  // Tilted photovoltaic panel group
  const panelPivot = new THREE.Group();
  panelPivot.position.set(-0.09, 0.385, -0.03);
  panelPivot.rotation.x = -0.58;
  root.add(panelPivot);

  const frame = new THREE.Mesh(makeBevelBox(0.38, 0.36, 0.024, 0.012, 0.005), p.steelMat);
  frame.castShadow = true;
  frame.receiveShadow = true;
  panelPivot.add(frame);

  const pvTex = getCachedPropTexture(
    `fin_pv_cells|${p.accentHex}`,
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#0a1f3d";
      ctx.fillRect(0, 0, w, h);
      const cols = 4;
      const rows = 5;
      const pad = 6;
      const cw = (w - pad * (cols + 1)) / cols;
      const ch = (h - pad * (rows + 1)) / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = pad + c * (cw + pad);
          const y = pad + r * (ch + pad);
          const gr = ctx.createLinearGradient(x, y, x + cw, y + ch);
          gr.addColorStop(0, "#123f7a");
          gr.addColorStop(0.5, "#0d2e5c");
          gr.addColorStop(1, "#164e8c");
          ctx.fillStyle = gr;
          ctx.fillRect(x, y, cw, ch);
          ctx.strokeStyle = "rgba(226,232,240,0.58)";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x + cw * 0.33, y);
          ctx.lineTo(x + cw * 0.33, y + ch);
          ctx.moveTo(x + cw * 0.67, y);
          ctx.lineTo(x + cw * 0.67, y + ch);
          ctx.stroke();
        }
      }
      ctx.strokeStyle = "rgba(56,189,248,0.28)";
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, w - 4, h - 4);
    },
    { srgb: true }
  );
  const pvFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.35, 0.33),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pvTex,
      roughness: 0.24,
      metalness: 0.42,
      emissive: 0x0c4a6e,
      emissiveIntensity: 0.2,
    })
  );
  pvFace.position.z = 0.0135;
  panelPivot.add(pvFace);

  // Side inverter cube mounted cleanly on pedestal post
  const invPost = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.16, 8), p.darkSteelMat);
  invPost.position.set(0.19, 0.135, -0.02);
  root.add(invPost);

  const invBox = new THREE.Mesh(makeBevelBox(0.125, 0.21, 0.11, 0.012, 0.005), p.ceramicMat);
  invBox.position.set(0.19, 0.31, -0.02);
  invBox.castShadow = true;
  root.add(invBox);

  // Inverter conduit bridge
  const conduitCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.09, 0.31, -0.04),
    new THREE.Vector3(0.13, 0.25, -0.03),
    new THREE.Vector3(0.14, 0.24, -0.02),
  ]);
  root.add(new THREE.Mesh(new THREE.TubeGeometry(conduitCurve, 8, 0.01, 6, false), p.copperMat));

  // Glowing kW LEDs on inverter front
  const ledMats: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.MeshStandardMaterial({
      color: i < 3 ? p.accentHex : 0xf59e0b,
      emissive: i < 3 ? p.accentHex : 0xf59e0b,
      emissiveIntensity: 0.55,
      roughness: 0.35,
    });
    ledMats.push(m);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.016, 0.012), m);
    led.position.set(0.155 + i * 0.023, 0.365, 0.036);
    root.add(led);
  }

  const invScreenTex = makeBadgeTexture("fin_inv", "OUTPUT", p.valueText, p.accentHex, 256, 128, {
    dark: true,
    ratio: p.fillRatio,
  });
  const invScreen = makeBadgeMesh(0.098, 0.072, invScreenTex, true);
  invScreen.position.set(0.19, 0.295, 0.0365);
  root.add(invScreen);

  // Front slab spec plaque
  const plaque = makeAngledPlaque(0.38, 0.095, p, "fin_sol", true, p.fillRatio);
  plaque.position.set(-0.04, 0.095, 0.175);
  plaque.rotation.x = -0.46;
  root.add(plaque);

  const update = (t: number, _lp: number, payoff: number) => {
    panelPivot.rotation.x = -0.58 + Math.sin(t * 0.7) * 0.06 - payoff * 0.04;
    const activeLeds = Math.max(1, Math.round(p.fillRatio * ledMats.length));
    ledMats.forEach((m, idx) => {
      const pulse = 0.4 + 0.35 * (0.5 + 0.5 * Math.sin(t * 3.4 - idx * 0.8));
      m.emissiveIntensity = idx < activeLeds ? pulse : 0.06;
    });
  };

  return finishPart(root, 0.37, 0.55, update);
}

// ------------------------------------------------------------------
// 4. TICKET KIOSK GATE
// ------------------------------------------------------------------
function buildTicketKioskGate(input: BuildFinancePartInput): BuiltFinancePart {
  const p = createPalette(input);
  const root = new THREE.Group();
  root.name = "finance_ticket_kiosk_gate";

  const base = new THREE.Mesh(makeBevelBox(0.54, 0.045, 0.4, 0.018, 0.007), p.plinthMat);
  base.position.set(0, 0.0225, 0);
  base.receiveShadow = true;
  base.castShadow = true;
  root.add(base);

  // Main brushed steel turnstile cabinet
  const cabinet = new THREE.Mesh(makeBevelBox(0.2, 0.54, 0.34, 0.02, 0.008), p.steelMat);
  cabinet.position.set(-0.12, 0.315, 0);
  cabinet.castShadow = true;
  cabinet.receiveShadow = true;
  root.add(cabinet);

  // Dark contactless tap pad on top deck
  const readerPad = new THREE.Mesh(makeBevelBox(0.14, 0.022, 0.14, 0.01, 0.004), p.darkSteelMat);
  readerPad.position.set(-0.12, 0.59, 0.05);
  readerPad.rotation.x = 0.18;
  root.add(readerPad);

  const surgeMat = new THREE.MeshStandardMaterial({
    color: p.accentHex,
    emissive: p.accentHex,
    emissiveIntensity: 0.65,
    roughness: 0.32,
  });
  const frontStrip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.048, 0.016), surgeMat);
  frontStrip.position.set(-0.12, 0.44, 0.172);
  root.add(frontStrip);

  // Opposite slim glass barrier rail post
  const rightPost = new THREE.Mesh(makeBevelBox(0.068, 0.46, 0.28, 0.014, 0.005), p.darkSteelMat);
  rightPost.position.set(0.21, 0.275, 0);
  rightPost.castShadow = true;
  root.add(rightPost);

  const glassWing = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.34, 0.22), p.glassMat);
  glassWing.position.set(0.21, 0.34, 0);
  root.add(glassWing);

  // Spinning 3-arm stainless tripod barrier (axle along X so YZ sweep NEVER touches cabinet/post)
  const rotorHub = new THREE.Group();
  rotorHub.position.set(0.045, 0.39, 0.02);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.14, 12), p.darkSteelMat);
  shaft.rotation.z = Math.PI / 2;
  shaft.position.x = -0.045;
  rotorHub.add(shaft);

  const hubBall = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.048, 0.055, 14), p.chromeMat);
  hubBall.rotation.z = Math.PI / 2;
  rotorHub.add(hubBall);

  const armGeo = new THREE.CylinderGeometry(0.011, 0.012, 0.185, 10);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const arm = new THREE.Mesh(armGeo, p.chromeMat);
    arm.position.set(0.012, Math.cos(a) * 0.095, Math.sin(a) * 0.095);
    arm.rotation.x = a;
    arm.castShadow = true;
    rotorHub.add(arm);
  }
  root.add(rotorHub);

  // Top marquee pylon + dynamic surge display
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.18, 10), p.darkSteelMat);
  mast.position.set(-0.12, 0.67, -0.08);
  root.add(mast);

  const marquee = new THREE.Mesh(makeBevelBox(0.46, 0.21, 0.07, 0.016, 0.006), p.darkSteelMat);
  marquee.position.set(0, 0.81, -0.06);
  marquee.castShadow = true;
  root.add(marquee);

  const mTex = makeBadgeTexture("fin_kiosk", p.labelText, p.valueText, p.accentHex, 384, 160, {
    dark: true,
    ratio: p.fillRatio,
  });
  const mFace = makeBadgeMesh(0.41, 0.165, mTex, true);
  mFace.position.set(0, 0.81, -0.022);
  root.add(mFace);

  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), surgeMat);
  beacon.position.set(0.18, 0.925, -0.06);
  root.add(beacon);

  const update = (t: number, _lp: number, payoff: number) => {
    const spinRate = input.motion === "spin_mechanism" ? 2.4 : 1.05;
    rotorHub.rotation.x = t * spinRate + payoff * Math.PI * 0.65;
    const pulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 5.2));
    surgeMat.emissiveIntensity = 0.35 + pulse * 0.55;
    beacon.scale.setScalar(0.88 + pulse * 0.24);
  };

  return finishPart(root, 0.36, 0.96, update);
}

// ------------------------------------------------------------------
// 5. HYDRAULIC PRESS HEAD
// ------------------------------------------------------------------
function buildHydraulicPressHead(input: BuildFinancePartInput): BuiltFinancePart {
  const p = createPalette(input);
  const root = new THREE.Group();
  root.name = "finance_hydraulic_press_head";

  // Heavy anvil base
  const anvil = new THREE.Mesh(makeBevelBox(0.54, 0.08, 0.4, 0.018, 0.008), p.darkSteelMat);
  anvil.position.set(0, 0.04, 0);
  anvil.castShadow = true;
  anvil.receiveShadow = true;
  root.add(anvil);

  // Twin chrome guide columns
  const colGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.8, 12);
  for (const cx of [-0.195, 0.195]) {
    const col = new THREE.Mesh(colGeo, p.chromeMat);
    col.position.set(cx, 0.48, -0.02);
    col.castShadow = true;
    root.add(col);
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.022, 6), p.brassMat);
    bolt.position.set(cx, 0.091, -0.02);
    root.add(bolt);
  }

  // Upper fixed crown beam + top cylinder barrel
  const crown = new THREE.Mesh(makeBevelBox(0.5, 0.095, 0.22, 0.016, 0.007), p.steelMat);
  crown.position.set(0, 0.88, -0.02);
  crown.castShadow = true;
  root.add(crown);

  const cylBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.088, 0.14, 16), p.darkSteelMat);
  cylBarrel.position.set(0, 0.995, -0.02);
  cylBarrel.castShadow = true;
  root.add(cylBarrel);

  const cylCap = new THREE.Mesh(new THREE.CylinderGeometry(0.094, 0.094, 0.022, 16), p.brassMat);
  cylCap.position.set(0, 1.072, -0.02);
  root.add(cylCap);

  // Piston rod extending down from barrel
  const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.48, 14), p.chromeMat);
  piston.position.set(0, 0.72, -0.02);
  root.add(piston);

  // Compressible bright spring coil & elastomer core on anvil
  const springGroup = new THREE.Group();
  springGroup.position.set(0, 0.08, -0.02);
  const turns = 6;
  const springPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 42; i++) {
    const u = i / 42;
    const ang = u * turns * Math.PI * 2;
    springPts.push(new THREE.Vector3(Math.cos(ang) * 0.072, u * 0.26, Math.sin(ang) * 0.072));
  }
  const springGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(springPts), 42, 0.013, 6, false);
  const springMesh = new THREE.Mesh(springGeo, p.accentMat);
  springMesh.castShadow = true;
  springGroup.add(springMesh);

  const coreBlock = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.25, 12), p.brassMat);
  coreBlock.position.y = 0.125;
  springGroup.add(coreBlock);
  root.add(springGroup);

  // Moving upper ram crosshead + die platen
  const ramGroup = new THREE.Group();
  const ramBeam = new THREE.Mesh(makeBevelBox(0.46, 0.078, 0.19, 0.014, 0.006), p.heroMat);
  ramBeam.castShadow = true;
  ramGroup.add(ramBeam);

  const bushingGeo = new THREE.CylinderGeometry(0.043, 0.043, 0.11, 12);
  for (const bx of [-0.195, 0.195]) {
    const b = new THREE.Mesh(bushingGeo, p.brassMat);
    b.position.x = bx;
    ramGroup.add(b);
  }
  const diePlaten = new THREE.Mesh(makeBevelBox(0.2, 0.036, 0.17, 0.01, 0.004), p.darkSteelMat);
  diePlaten.position.y = -0.056;
  ramGroup.add(diePlaten);
  ramGroup.position.set(0, 0.415, -0.02);
  root.add(ramGroup);

  // Pressure tag plaque on front anvil
  const plaque = makeAngledPlaque(0.38, 0.098, p, "fin_press", true, p.fillRatio);
  plaque.position.set(0, 0.088, 0.195);
  plaque.rotation.x = -0.32;
  root.add(plaque);

  const update = (t: number, _lp: number, payoff: number) => {
    const comp = computeMotionScalar(
      input.motion === "float_inspect" ? "piston_compress" : input.motion,
      t,
      payoff
    );
    const springH = lerp(0.27, 0.135, comp);
    springGroup.scale.y = springH / 0.26;
    const ramCenterY = 0.08 + springH + 0.074;
    ramGroup.position.y = ramCenterY;
    const pistonTop = 0.925;
    const pistonLen = Math.max(0.18, pistonTop - ramCenterY);
    piston.scale.y = pistonLen / 0.48;
    piston.position.y = ramCenterY + pistonLen * 0.5;
  };

  return finishPart(root, 0.36, 1.09, update);
}

// ------------------------------------------------------------------
// 6. GEAR MECHANISM BOX
// ------------------------------------------------------------------
function buildGearMechanismBox(input: BuildFinancePartInput): BuiltFinancePart {
  const p = createPalette(input);
  const root = new THREE.Group();
  root.name = "finance_gear_mechanism_box";

  const plinth = new THREE.Mesh(makeBevelBox(0.56, 0.055, 0.36, 0.018, 0.007), p.plinthMat);
  plinth.position.set(0, 0.0275, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  root.add(plinth);

  // Machined cutaway housing (hollow open front)
  const boxW = 0.52;
  const boxH = 0.52;
  const boxD = 0.22;
  const boxY = 0.055 + boxH / 2;
  const backW = new THREE.Mesh(new THREE.BoxGeometry(boxW, boxH, 0.03), p.darkSteelMat);
  backW.position.set(0, boxY, -boxD / 2 + 0.015);
  backW.receiveShadow = true;
  const topW = new THREE.Mesh(new THREE.BoxGeometry(boxW, 0.028, boxD), p.steelMat);
  topW.position.set(0, boxY + boxH / 2 - 0.014, 0);
  const botW = new THREE.Mesh(new THREE.BoxGeometry(boxW, 0.028, boxD), p.steelMat);
  botW.position.set(0, boxY - boxH / 2 + 0.014, 0);
  const leftW = new THREE.Mesh(new THREE.BoxGeometry(0.028, boxH, boxD), p.steelMat);
  leftW.position.set(-boxW / 2 + 0.014, boxY, 0);
  const rightW = new THREE.Mesh(new THREE.BoxGeometry(0.028, boxH, boxD), p.steelMat);
  rightW.position.set(boxW / 2 - 0.014, boxY, 0);
  root.add(backW, topW, botW, leftW, rightW);

  // 3 meshing beveled gears at exact pitch-circle center distances (module m = 0.014)
  const mod = 0.0135;
  const N1 = 12;
  const N2 = 8;
  const N3 = 10;
  const R1 = (N1 * mod) / 2; // 0.081
  const R2 = (N2 * mod) / 2; // 0.054
  const R3 = (N3 * mod) / 2; // 0.0675

  const g1X = -0.11;
  const g1Y = 0.25;
  const a12 = 0.56; // rad
  const g2X = g1X + (R1 + R2) * Math.cos(a12);
  const g2Y = g1Y + (R1 + R2) * Math.sin(a12);
  const a23 = -0.5;
  const g3X = g2X + (R2 + R3) * Math.cos(a23);
  const g3Y = g2Y + (R2 + R3) * Math.sin(a23);
  const gearZ = -0.012;

  const g1 = new THREE.Mesh(makeGearGeometry(R1 - 0.011, R1 + 0.009, N1, 0.044), p.brassMat);
  g1.position.set(g1X, g1Y, gearZ);
  g1.castShadow = true;
  const g2 = new THREE.Mesh(makeGearGeometry(R2 - 0.01, R2 + 0.009, N2, 0.046), p.accentMat);
  g2.position.set(g2X, g2Y, gearZ);
  g2.castShadow = true;
  const g3 = new THREE.Mesh(makeGearGeometry(R3 - 0.01, R3 + 0.009, N3, 0.042), p.steelMat);
  g3.position.set(g3X, g3Y, gearZ);
  g3.castShadow = true;
  root.add(g1, g2, g3);

  // Axles & hex hubs
  const axleGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.11, 10);
  axleGeo.rotateX(Math.PI / 2);
  for (const [ax, ay] of [
    [g1X, g1Y],
    [g2X, g2Y],
    [g3X, g3Y],
  ] as const) {
    const axle = new THREE.Mesh(axleGeo, p.chromeMat);
    axle.position.set(ax, ay, gearZ - 0.018);
    root.add(axle);
  }

  // Output axle protruding cleanly out right housing wall
  const outAxleGroup = new THREE.Group();
  outAxleGroup.position.set(boxW / 2 + 0.032, g3Y, gearZ);
  const outAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.085, 12), p.chromeMat);
  outAxle.rotation.z = Math.PI / 2;
  outAxleGroup.add(outAxle);
  const outCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.026, 6), p.brassMat);
  outCollar.rotation.z = Math.PI / 2;
  outCollar.position.x = 0.036;
  outAxleGroup.add(outCollar);
  root.add(outAxleGroup);

  // Clipped smoked glass front cover
  const glassGroup = new THREE.Group();
  const coverZ = boxD / 2 - 0.006;
  const glassPane = new THREE.Mesh(new THREE.BoxGeometry(boxW - 0.056, boxH - 0.056, 0.012), p.glassMat);
  glassGroup.add(glassPane);
  glassGroup.position.set(0, boxY, coverZ);
  root.add(glassGroup);

  // Exact meshing phase offsets (tooth center = 0.30*step, gap center = 0.80*step)
  const step2 = (Math.PI * 2) / N2;
  const step3 = (Math.PI * 2) / N3;
  const p2Base = a12 * (1 + N1 / N2) + Math.PI - 1.1 * step2;
  const p3Base = a23 + Math.PI - 1.1 * step3 - (p2Base - a23) * (N2 / N3);

  // Top badge plate seated flush
  const badge = makeAngledPlaque(0.38, 0.1, p, "fin_gear", true);
  badge.position.set(0, 0.64, 0.02);
  badge.rotation.x = -0.18;
  root.add(badge);

  const update = (t: number, _lp: number, payoff: number, xray: number) => {
    const rate = input.motion === "spin_mechanism" ? 1.5 : 0.95;
    const baseA = t * rate + payoff * 1.1;
    g1.rotation.z = baseA;
    g2.rotation.z = -baseA * (N1 / N2) + p2Base;
    g3.rotation.z = baseA * (N1 / N3) + p3Base;
    outAxleGroup.rotation.x = g3.rotation.z;
    applyCutawayCover(glassGroup, p.glassMat, boxY, coverZ, input.cutawayStyle, Math.max(xray, payoff * 0.4), 0.24, 0.06, 0.1);
  };

  return finishPart(root, 0.39, 0.72, update);
}

// ------------------------------------------------------------------
// 7. SIPHON PIPE MANIFOLD (WIDE <= 0.62)
// ------------------------------------------------------------------
function buildSiphonPipeManifold(input: BuildFinancePartInput): BuiltFinancePart {
  const p = createPalette(input);
  const root = new THREE.Group();
  root.name = "finance_siphon_pipe_manifold";

  const plinth = new THREE.Mesh(makeBevelBox(0.82, 0.055, 0.32, 0.02, 0.008), p.plinthMat);
  plinth.position.set(0, 0.0275, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  root.add(plinth);

  // Left & right cylindrical reservoir tanks + brass bolted collars
  const tankGeo = new THREE.CylinderGeometry(0.088, 0.092, 0.24, 16);
  const collarGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.045, 8);
  const leftFluid = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.19, 14), p.secondaryMat);
  leftFluid.position.set(-0.29, 0.155, -0.02);
  const rightFluid = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.19, 14), p.accentMat);
  rightFluid.position.set(0.29, 0.155, -0.02);
  root.add(leftFluid, rightFluid);

  const tankGlassMat = makeGlassMaterial(p.clipPlanes);
  for (const tx of [-0.29, 0.29]) {
    const tank = new THREE.Mesh(tankGeo, tankGlassMat);
    tank.position.set(tx, 0.175, -0.02);
    root.add(tank);
    const botRing = new THREE.Mesh(collarGeo, p.brassMat);
    botRing.scale.set(1, 0.6, 1);
    botRing.position.set(tx, 0.068, -0.02);
    const topRing = new THREE.Mesh(collarGeo, p.brassMat);
    topRing.position.set(tx, 0.305, -0.02);
    root.add(botRing, topRing);
  }

  // Arching U-bend translucent flow conduit connecting both brass collars
  const archCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.29, 0.315, -0.02),
    new THREE.Vector3(-0.29, 0.56, -0.02),
    new THREE.Vector3(-0.16, 0.69, -0.02),
    new THREE.Vector3(0, 0.71, -0.02),
    new THREE.Vector3(0.16, 0.69, -0.02),
    new THREE.Vector3(0.29, 0.56, -0.02),
    new THREE.Vector3(0.29, 0.315, -0.02),
  ]);
  const pipeGeo = new THREE.TubeGeometry(archCurve, 28, 0.048, 12, false);
  const pipeMesh = new THREE.Mesh(pipeGeo, p.glassMat);
  root.add(pipeMesh);

  // Brass saddle collars along elbows
  for (const u of [0.16, 0.5, 0.84]) {
    const pt = archCurve.getPointAt(u);
    const tan = archCurve.getTangentAt(u);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.009, 8, 14), p.brassMat);
    ring.position.copy(pt);
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tan);
    root.add(ring);
  }

  // Center pressure valve wheel at arch peak
  const valveStem = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.1, 10), p.brassMat);
  valveStem.rotation.x = Math.PI / 2;
  valveStem.position.set(0, 0.71, 0.045);
  root.add(valveStem);

  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0, 0.71, 0.095);
  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.011, 8, 16), p.accentMat);
  wheelGroup.add(wheelRim);
  const spokeGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.14, 6);
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Mesh(spokeGeo, p.brassMat);
    sp.rotation.z = (i * Math.PI) / 3;
    wheelGroup.add(sp);
  }
  root.add(wheelGroup);

  // 5 glowing energy/dollar spheres moving continuously left -> right along tube
  const sphereGeo = new THREE.SphereGeometry(0.029, 10, 8);
  const sphereMat = new THREE.MeshStandardMaterial({
    color: 0xfde68a,
    emissive: p.accentHex,
    emissiveIntensity: 0.78,
    roughness: 0.24,
    metalness: 0.18,
  });
  const spheres: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const sp = new THREE.Mesh(sphereGeo, sphereMat);
    root.add(sp);
    spheres.push(sp);
  }
  const tmpPt = new THREE.Vector3();

  // Front flow telemetry plaque
  const plaque = makeAngledPlaque(0.42, 0.098, p, "fin_siphon", true, p.fillRatio);
  plaque.position.set(0, 0.095, 0.148);
  plaque.rotation.x = -0.38;
  root.add(plaque);

  const update = (t: number, _lp: number, payoff: number) => {
    const speed = input.motion === "flow_stream" ? 0.56 : 0.36;
    for (let i = 0; i < spheres.length; i++) {
      const u = ((t * speed + i / spheres.length) % 1 + 1) % 1;
      archCurve.getPointAt(u, tmpPt);
      spheres[i].position.copy(tmpPt);
      const endFade = u < 0.06 ? u / 0.06 : u > 0.94 ? (1 - u) / 0.06 : 1;
      spheres[i].scale.setScalar(0.65 + 0.35 * endFade);
    }
    wheelGroup.rotation.z = t * 0.9 + payoff * Math.PI;
    const fill = clamp(p.fillRatio * lerp(0.55, 1.0, easeIO(payoff)), 0.14, 1.0);
    leftFluid.scale.y = clamp(1.12 - fill * 0.55, 0.24, 1.0);
    leftFluid.position.y = 0.068 + (0.19 * leftFluid.scale.y) / 2;
    rightFluid.scale.y = fill;
    rightFluid.position.y = 0.068 + (0.19 * rightFluid.scale.y) / 2;
  };

  return finishPart(root, 0.48, 0.83, update);
}

// ------------------------------------------------------------------
// 8. BALANCE BEAM SCALE (WIDE <= 0.62)
// ------------------------------------------------------------------
function buildBalanceBeamScale(input: BuildFinancePartInput): BuiltFinancePart {
  const p = createPalette(input);
  const root = new THREE.Group();
  root.name = "finance_balance_beam_scale";

  const plinth = new THREE.Mesh(makeBevelBox(0.76, 0.06, 0.32, 0.02, 0.008), p.plinthMat);
  plinth.position.set(0, 0.03, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  root.add(plinth);

  // Machined brass pyramid pedestal
  const pedBase = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.135, 0.045, 4), p.darkSteelMat);
  pedBase.rotation.y = Math.PI / 4;
  pedBase.position.set(0, 0.0825, -0.01);
  root.add(pedBase);

  const pedShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.088, 0.52, 4), p.brassMat);
  pedShaft.rotation.y = Math.PI / 4;
  pedShaft.position.set(0, 0.365, -0.01);
  pedShaft.castShadow = true;
  root.add(pedShaft);

  const fulcrumHead = new THREE.Mesh(makeBevelBox(0.085, 0.085, 0.075, 0.015, 0.006), p.darkSteelMat);
  fulcrumHead.position.set(0, 0.635, -0.01);
  root.add(fulcrumHead);

  // Oscillating crossbar beam
  const beamPivot = new THREE.Group();
  beamPivot.position.set(0, 0.64, -0.01);
  root.add(beamPivot);

  const beam = new THREE.Mesh(makeBevelBox(0.72, 0.04, 0.044, 0.014, 0.005), p.brassMat);
  beam.castShadow = true;
  beamPivot.add(beam);

  const pointer = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.13, 6), p.accentMat);
  pointer.position.set(0, 0.085, 0.015);
  beamPivot.add(pointer);

  // Twin hanging wire trays kept horizontally level via counter-rotation
  const buildPanRig = (side: -1 | 1, weightCount: number, mat: THREE.MeshStandardMaterial) => {
    const hanger = new THREE.Group();
    hanger.position.set(side * 0.33, 0, 0);
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.005, 6, 10), p.brassMat);
    hanger.add(hook);

    const drop = 0.34;
    const wireLen = Math.hypot(0.092, drop);
    const wireGeo = new THREE.CylinderGeometry(0.0045, 0.0045, wireLen, 6);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.3;
      const wx = Math.cos(a) * 0.092;
      const wz = Math.sin(a) * 0.092;
      const wire = new THREE.Mesh(wireGeo, p.steelMat);
      wire.position.set(wx * 0.5, -drop * 0.5, wz * 0.5);
      wire.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(-wx, drop, -wz).normalize()
      );
      hanger.add(wire);
    }

    const pan = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.085, 0.024, 16), p.brassMat);
    pan.position.y = -drop;
    pan.castShadow = true;
    pan.receiveShadow = true;
    hanger.add(pan);

    const wGeo = new THREE.CylinderGeometry(0.044, 0.048, 0.032, 12);
    for (let i = 0; i < weightCount; i++) {
      const wt = new THREE.Mesh(wGeo, mat);
      wt.position.set((i % 2 === 0 ? -1 : 1) * 0.012, -drop + 0.028 + i * 0.031, 0);
      wt.castShadow = true;
      hanger.add(wt);
    }
    return hanger;
  };

  const leftWeights = Math.max(1, Math.round((1 - p.fillRatio * 0.6) * 4));
  const rightWeights = Math.max(1, Math.round(p.fillRatio * 4));
  const leftPan = buildPanRig(-1, leftWeights, p.secondaryMat);
  const rightPan = buildPanRig(1, rightWeights, p.accentMat);
  beamPivot.add(leftPan, rightPan);

  // Front brass plaque
  const plaque = makeAngledPlaque(0.4, 0.1, p, "fin_scale", false);
  plaque.position.set(0, 0.095, 0.148);
  plaque.rotation.x = -0.35;
  root.add(plaque);

  const targetTilt = clamp((0.5 - p.fillRatio) * 0.44, -0.22, 0.22);

  const update = (t: number, _lp: number, payoff: number) => {
    const settle = easeIO(clamp(0.35 + payoff * 0.65));
    const sway = Math.sin(t * 1.9) * 0.035 * (1 - payoff * 0.45);
    const angle = targetTilt * settle + sway;
    beamPivot.rotation.z = angle;
    leftPan.rotation.z = -angle;
    rightPan.rotation.z = -angle;
  };

  return finishPart(root, 0.49, 0.81, update);
}

// ------------------------------------------------------------------
// 9. LED PRICE BILLBOARD (WIDE <= 0.62)
// ------------------------------------------------------------------
function buildLedPriceBillboard(input: BuildFinancePartInput): BuiltFinancePart {
  const p = createPalette(input);
  const root = new THREE.Group();
  root.name = "finance_led_price_billboard";

  const base = new THREE.Mesh(makeBevelBox(0.76, 0.06, 0.28, 0.02, 0.008), p.plinthMat);
  base.position.set(0, 0.03, 0);
  base.castShadow = true;
  base.receiveShadow = true;
  root.add(base);

  const baseGlow = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.014, 0.014), p.accentMat);
  baseGlow.position.set(0, 0.056, 0.132);
  root.add(baseGlow);

  // Twin steel stanchions
  const postGeo = new THREE.BoxGeometry(0.055, 0.2, 0.07);
  for (const px of [-0.28, 0.28]) {
    const post = new THREE.Mesh(postGeo, p.steelMat);
    post.position.set(px, 0.155, -0.01);
    post.castShadow = true;
    root.add(post);
  }

  // Main beveled architectural scoreboard cabinet
  const cab = new THREE.Mesh(makeBevelBox(0.84, 0.56, 0.115, 0.024, 0.009), p.darkSteelMat);
  cab.position.set(0, 0.51, -0.01);
  cab.castShadow = true;
  cab.receiveShadow = true;
  root.add(cab);

  // Top canopy hood lip
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.028, 0.155), p.steelMat);
  hood.position.set(0, 0.798, 0.005);
  root.add(hood);

  // Crisp 512x320 LED billboard canvas (every fillText strictly guarded by maxWidth)
  const bbTex = getCachedPropTexture(
    `fin_bb|${p.labelText}|${p.valueText}|${p.accentHex}|${Math.round(p.fillRatio * 100)}`,
    512,
    320,
    (ctx, w, h) => {
      const gr = ctx.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, "#0c192b");
      gr.addColorStop(1, "#050a14");
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, w, h);

      // Subtle LED scan grid
      ctx.fillStyle = "rgba(255,255,255,0.035)";
      for (let y = 0; y < h; y += 8) {
        ctx.fillRect(0, y, w, 2);
      }

      // Header band
      ctx.fillStyle = "rgba(30,41,59,0.78)";
      ctx.fillRect(0, 0, w, 62);
      ctx.fillStyle = p.accentHex;
      ctx.fillRect(0, 62, w, 4);

      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#93c5fd";
      ctx.font = "800 26px monospace";
      ctx.fillText(p.labelText, 24, 32, w - 120);

      ctx.textAlign = "right";
      ctx.fillStyle = p.accentHex;
      ctx.font = "900 22px monospace";
      ctx.fillText("LIVE", w - 24, 32, 80);

      // Hero metric
      ctx.textAlign = "center";
      ctx.fillStyle = "#f8fafc";
      const valFontPx = p.valueText.length > 9 ? 74 : p.valueText.length > 6 ? 94 : 112;
      ctx.font = `900 ${valFontPx}px sans-serif`;
      ctx.fillText(p.valueText, w * 0.5, 166, w - 48);

      // Bottom progress meter bar
      const bx = 32;
      const bw = w - 64;
      const by = 244;
      const bh = 38;
      ctx.fillStyle = "#172438";
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = p.accentHex;
      ctx.fillRect(bx, by, bw * p.fillRatio, bh);
      ctx.strokeStyle = "rgba(255,255,255,0.3)";
      ctx.lineWidth = 3;
      ctx.strokeRect(bx, by, bw, bh);

      ctx.textAlign = "left";
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "700 20px monospace";
      ctx.fillText("INDEX LEVEL", bx, 298, bw * 0.55);
      ctx.textAlign = "right";
      ctx.fillStyle = "#fde68a";
      ctx.fillText(`${Math.round(p.fillRatio * 100)}%`, bx + bw, 298, bw * 0.35);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    },
    { srgb: true }
  );

  const screenMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: bbTex,
    emissive: 0xffffff,
    emissiveMap: bbTex,
    emissiveIntensity: 0.44,
    roughness: 0.88,
    metalness: 0.0,
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.48), screenMat);
  screen.position.set(0, 0.51, 0.052);
  root.add(screen);

  // Rear cooling vent detail for 360 degree studio shots
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.016, 0.02), p.steelMat);
    fin.position.set(0, 0.38 + i * 0.085, -0.072);
    root.add(fin);
  }

  const update = (t: number, _lp: number, payoff: number) => {
    screenMat.emissiveIntensity = 0.4 + 0.08 * Math.sin(t * 2.6) + payoff * 0.08;
  };

  return finishPart(root, 0.46, 0.82, update);
}

// ------------------------------------------------------------------
// 10. BAR PILLAR CLUSTER
// ------------------------------------------------------------------
function buildBarPillarCluster(input: BuildFinancePartInput): BuiltFinancePart {
  const p = createPalette(input);
  const root = new THREE.Group();
  root.name = "finance_bar_pillar_cluster";

  const plinthLow = new THREE.Mesh(makeBevelBox(0.56, 0.05, 0.38, 0.018, 0.007), p.plinthMat);
  plinthLow.position.set(0, 0.025, 0);
  plinthLow.castShadow = true;
  plinthLow.receiveShadow = true;
  root.add(plinthLow);

  const plinthTop = new THREE.Mesh(makeBevelBox(0.5, 0.04, 0.3, 0.014, 0.006), p.steelMat);
  plinthTop.position.set(0, 0.07, -0.015);
  plinthTop.receiveShadow = true;
  root.add(plinthTop);

  // Reference scale backboard
  const rulerTex = getCachedPropTexture(
    "fin_bar_grid",
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#111b2a";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(148,163,184,0.28)";
      ctx.lineWidth = 2;
      for (let i = 1; i <= 4; i++) {
        const y = h - (h * i) / 5;
        ctx.beginPath();
        ctx.moveTo(16, y);
        ctx.lineTo(w - 16, y);
        ctx.stroke();
        ctx.fillStyle = "rgba(226,232,240,0.48)";
        ctx.font = "700 18px monospace";
        ctx.fillText(`${i * 25}%`, 16, y - 6, 60);
      }
    },
    { srgb: true }
  );
  const backFrame = new THREE.Mesh(makeBevelBox(0.49, 0.64, 0.024, 0.012, 0.005), p.darkSteelMat);
  backFrame.position.set(0, 0.41, -0.13);
  root.add(backFrame);
  const rulerPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.45, 0.59),
    new THREE.MeshStandardMaterial({ color: 0xffffff, map: rulerTex, roughness: 0.9, metalness: 0 })
  );
  rulerPlane.position.set(0, 0.41, -0.115);
  root.add(rulerPlane);

  // 4 extruded chamfered vertical data columns
  const rng = mulberry32(input.seed + 31);
  const heights = [
    0.19 + rng() * 0.09,
    0.29 + rng() * 0.1,
    0.37 + rng() * 0.09,
    lerp(0.28, 0.6, p.fillRatio),
  ];
  const barGeo = makeBevelBox(0.088, 1.0, 0.092, 0.012, 0.005);
  const bars: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const isHero = i === 3;
    const mat = isHero ? p.accentMat : i === 2 ? p.secondaryMat : p.darkSteelMat;
    const bar = new THREE.Mesh(barGeo, mat);
    bar.position.set(-0.171 + i * 0.114, 0.09 + heights[i] * 0.5, -0.015);
    bar.scale.y = heights[i];
    bar.castShadow = true;
    bar.receiveShadow = true;
    root.add(bar);
    bars.push(bar);
  }

  // Hero column crown collar marker
  const heroCrown = new THREE.Mesh(new THREE.BoxGeometry(0.102, 0.02, 0.106), p.goldMat);
  heroCrown.position.set(-0.171 + 3 * 0.114, 0.09 + heights[3] + 0.01, -0.015);
  root.add(heroCrown);

  // Front base plaque
  const plaque = makeAngledPlaque(0.42, 0.098, p, "fin_bar", true, p.fillRatio);
  plaque.position.set(0, 0.085, 0.165);
  plaque.rotation.x = -0.38;
  root.add(plaque);

  const update = (t: number, lp: number, payoff: number) => {
    const entry = easeIO(clamp(lp * 2.1 + 0.18));
    for (let i = 0; i < 4; i++) {
      const wave = i === 3 ? 1 + Math.sin(t * 2.6) * 0.02 + payoff * 0.06 : 1;
      const h = Math.max(0.06, heights[i] * entry * wave);
      bars[i].scale.y = h;
      bars[i].position.y = 0.09 + h * 0.5;
      if (i === 3) {
        heroCrown.position.y = 0.09 + h + 0.01;
      }
    }
  };

  return finishPart(root, 0.35, 0.78, update);
}

// ------------------------------------------------------------------
// 11. GAUGE DIAL CONSOLE
// ------------------------------------------------------------------
function buildGaugeDialConsole(input: BuildFinancePartInput): BuiltFinancePart {
  const p = createPalette(input);
  const root = new THREE.Group();
  root.name = "finance_gauge_dial_console";

  // Extruded slanted console body seated flush at y = 0
  const sideShape = new THREE.Shape();
  sideShape.moveTo(-0.18, 0);
  sideShape.lineTo(0.18, 0);
  sideShape.lineTo(0.18, 0.24);
  sideShape.lineTo(-0.04, 0.74);
  sideShape.lineTo(-0.18, 0.74);
  sideShape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(sideShape, {
    depth: 0.48,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 1,
    curveSegments: 3,
  });
  bodyGeo.translate(0, 0, -0.24);
  bodyGeo.rotateY(-Math.PI / 2);
  bodyGeo.computeVertexNormals();
  const body = new THREE.Mesh(bodyGeo, p.steelMat);
  body.position.y = 0.01;
  body.castShadow = true;
  body.receiveShadow = true;
  root.add(body);

  // Slanted upper panel face aligned with forward-sloping front face (+Z; slope: dz=-0.22, dy=0.50 -> angle=-0.415)
  const panelGroup = new THREE.Group();
  panelGroup.position.set(0, 0.51, 0.082);
  panelGroup.rotation.x = -0.415;
  root.add(panelGroup);

  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.018, 8, 20), p.darkSteelMat);
  panelGroup.add(bezel);

  // Dial face CanvasTexture with green/amber/red arc segments
  const dialTex = getCachedPropTexture(
    `fin_dial|${p.accentHex}`,
    256,
    256,
    (ctx, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      ctx.fillStyle = "#0e1726";
      ctx.beginPath();
      ctx.arc(cx, cy, 122, 0, Math.PI * 2);
      ctx.fill();

      const drawArc = (a0: number, a1: number, col: string) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = 22;
        ctx.beginPath();
        ctx.arc(cx, cy, 92, a0, a1);
        ctx.stroke();
      };
      drawArc(Math.PI * 0.78, Math.PI * 1.32, "#10b981");
      drawArc(Math.PI * 1.32, Math.PI * 1.78, "#f59e0b");
      drawArc(Math.PI * 1.78, Math.PI * 2.22, "#ef4444");

      // Tick marks
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 3;
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI * 0.78 + (i / 8) * (Math.PI * 1.44);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 68, cy + Math.sin(a) * 68);
        ctx.lineTo(cx + Math.cos(a) * 106, cy + Math.sin(a) * 106);
        ctx.stroke();
      }
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "800 20px monospace";
      ctx.textAlign = "center";
      ctx.fillText("LOW", cx - 54, cy + 72, 60);
      ctx.fillText("MAX", cx + 54, cy + 72, 60);
      ctx.textAlign = "left";
    },
    { srgb: true }
  );
  const dialFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.156, 20),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: dialTex,
      emissive: 0xffffff,
      emissiveMap: dialTex,
      emissiveIntensity: 0.34,
      roughness: 0.85,
      metalness: 0.0,
    })
  );
  dialFace.position.z = 0.006;
  panelGroup.add(dialFace);

  // Sweeping needle pivot
  const needlePivot = new THREE.Group();
  needlePivot.position.z = 0.018;
  const needleMesh = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.125, 0.008), p.accentMat);
  needleMesh.position.y = 0.05;
  needlePivot.add(needleMesh);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.016, 12), p.brassMat);
  hub.rotation.x = Math.PI / 2;
  needlePivot.add(hub);
  panelGroup.add(needlePivot);

  // Smoked glass dial dome
  const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.158, 0.158, 0.016, 20), p.glassMat);
  dome.rotation.x = Math.PI / 2;
  dome.position.z = 0.026;
  panelGroup.add(dome);

  // Lower vertical digital LCD readout + switches
  const lcdBezel = new THREE.Mesh(makeBevelBox(0.36, 0.128, 0.02, 0.01, 0.004), p.darkSteelMat);
  lcdBezel.position.set(0, 0.125, 0.194);
  root.add(lcdBezel);
  const lcdTex = makeBadgeTexture("fin_gauge_lcd", p.labelText, p.valueText, p.accentHex, 384, 128, {
    dark: true,
    ratio: p.fillRatio,
  });
  const lcdFace = makeBadgeMesh(0.33, 0.105, lcdTex, true);
  lcdFace.position.set(0, 0.125, 0.206);
  root.add(lcdFace);

  const update = (t: number, _lp: number, payoff: number, xray: number) => {
    const startA = Math.PI * 0.72; // left low
    const endA = -Math.PI * 0.72; // right max
    const surge = Math.sin(t * 2.9) * (input.motion === "needle_surge" ? 0.1 : 0.045);
    const val = clamp(p.fillRatio * lerp(0.55, 1.0, easeIO(payoff)) + surge, 0.05, 1.0);
    needlePivot.rotation.z = lerp(startA, endA, val);
    dome.position.z = 0.026 + (input.cutawayStyle === "exploded" ? xray * 0.08 : 0);
  };

  return finishPart(root, 0.36, 0.76, update);
}

// ------------------------------------------------------------------
// 12. COIN MINT STACK
// ------------------------------------------------------------------
function buildCoinMintStack(input: BuildFinancePartInput): BuiltFinancePart {
  const p = createPalette(input);
  const root = new THREE.Group();
  root.name = "finance_coin_mint_stack";

  // Stepped velvet / brushed steel platter
  const outerPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.265, 0.28, 0.04, 20), p.steelMat);
  outerPlate.position.set(0, 0.02, 0);
  outerPlate.castShadow = true;
  outerPlate.receiveShadow = true;
  root.add(outerPlate);

  const velvetMat = new THREE.MeshStandardMaterial({ color: 0x16243a, roughness: 0.92, metalness: 0.02 });
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.235, 0.028, 20), velvetMat);
  pad.position.set(0, 0.054, 0);
  pad.receiveShadow = true;
  root.add(pad);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.232, 0.009, 8, 20), p.goldMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.068;
  root.add(rim);

  // 3 staggered ribbed gold coin stacks
  const coinGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.0155, 14);
  const coinStep = 0.0175;
  const baseStackY = 0.076;
  const stackSpecs: readonly [number, number, number][] = [
    [-0.105, 0.02, 7],
    [0.01, -0.065, 11],
    [0.095, 0.05, Math.max(5, Math.round(lerp(6, 16, p.fillRatio)))],
  ];
  const totalStatic = stackSpecs.reduce((a, b) => a + b[2], 0);
  const staticCoins = new THREE.InstancedMesh(coinGeo, p.goldMat, totalStatic);
  staticCoins.castShadow = true;
  staticCoins.receiveShadow = true;
  const dummy = new THREE.Object3D();
  let idx = 0;
  for (const [sx, sz, count] of stackSpecs) {
    for (let i = 0; i < count; i++) {
      dummy.position.set(
        sx + Math.sin(i * 1.9) * 0.0022,
        baseStackY + i * coinStep,
        sz + Math.cos(i * 2.1) * 0.0022
      );
      dummy.rotation.set(0, i * 0.36, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      staticCoins.setMatrixAt(idx++, dummy.matrix);
    }
  }
  staticCoins.instanceMatrix.needsUpdate = true;
  root.add(staticCoins);

  // Overhead mint slot chute gantry kept close above the main hero coin stack
  const heroTopY = baseStackY + stackSpecs[2][2] * coinStep + 0.008;
  const slotLipY = heroTopY + 0.15;
  const chuteArmY = slotLipY + 0.028;
  const postHeight = Math.max(0.28, chuteArmY - 0.04);

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, postHeight, 10), p.darkSteelMat);
  post.position.set(0.095, 0.04 + postHeight * 0.5, -0.175);
  post.castShadow = true;
  root.add(post);

  const chuteArm = new THREE.Mesh(makeBevelBox(0.09, 0.042, 0.28, 0.012, 0.005), p.brassMat);
  chuteArm.position.set(0.095, chuteArmY, -0.06);
  chuteArm.castShadow = true;
  root.add(chuteArm);

  const slotLip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.028, 0.036), p.darkSteelMat);
  slotLip.position.set(0.095, slotLipY, 0.05);
  root.add(slotLip);

  // Slightly tilted coins emerging directly from the chute lip onto the main hero stack
  const FALL_N = 2;
  const falling = new THREE.InstancedMesh(coinGeo, p.goldMat, FALL_N);
  root.add(falling);
  const dropTopY = slotLipY - 0.018;

  // Front platter plaque (seated in velvet pad, text face lifted clear of gold rim)
  const plaque = makeAngledPlaque(0.36, 0.09, p, "fin_mint", true);
  plaque.position.set(-0.02, 0.116, 0.205);
  plaque.rotation.x = -0.35;
  root.add(plaque);

  const update = (t: number, _lp: number, payoff: number) => {
    const rate = 0.52 + payoff * 0.2;
    for (let i = 0; i < FALL_N; i++) {
      const u = ((t * rate + i / FALL_N) % 1 + 1) % 1;
      const dropEase = u * (0.45 + 0.55 * u);
      dummy.position.set(0.095, lerp(dropTopY, heroTopY, dropEase), 0.05);
      dummy.rotation.set(
        0.2 * (1 - u) + Math.sin(u * Math.PI) * 0.16,
        t * 1.4 + i * 1.2,
        0.12 * (1 - u)
      );
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      falling.setMatrixAt(i, dummy.matrix);
    }
    falling.instanceMatrix.needsUpdate = true;
  };

  return finishPart(root, 0.32, chuteArmY + 0.03, update);
}

// ------------------------------------------------------------------
// 13. CASH BALE PALETTE
// ------------------------------------------------------------------
function buildCashBalePalette(input: BuildFinancePartInput): BuiltFinancePart {
  const p = createPalette(input);
  const root = new THREE.Group();
  root.name = "finance_cash_bale_palette";

  // Brushed miniature warehouse skid / pallet seated flush at y = 0
  const runnerGeo = makeBevelBox(0.06, 0.036, 0.36, 0.008, 0.003);
  for (const rx of [-0.21, 0, 0.21]) {
    const r = new THREE.Mesh(runnerGeo, p.steelMat);
    r.position.set(rx, 0.018, 0);
    r.castShadow = true;
    r.receiveShadow = true;
    root.add(r);
  }
  const blockGeo = new THREE.BoxGeometry(0.06, 0.036, 0.06);
  for (const rx of [-0.21, 0.21]) {
    for (const bz of [-0.14, 0.14]) {
      const blk = new THREE.Mesh(blockGeo, p.darkSteelMat);
      blk.position.set(rx, 0.054, bz);
      root.add(blk);
    }
  }
  const slatGeo = makeBevelBox(0.52, 0.02, 0.06, 0.006, 0.002);
  for (let i = 0; i < 5; i++) {
    const slat = new THREE.Mesh(slatGeo, p.steelMat);
    slat.position.set(0, 0.082, -0.144 + i * 0.072);
    slat.castShadow = true;
    slat.receiveShadow = true;
    root.add(slat);
  }

  // Banknote CanvasTextures (top USD engraving face + cream side edge)
  const billTopTex = getCachedPropTexture(
    `fin_usd_top|${p.accentHex}`,
    256,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = "#c8dec3";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#1f5c3a";
      ctx.lineWidth = 6;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.strokeStyle = "#3f7d58";
      ctx.lineWidth = 2;
      ctx.strokeRect(16, 16, w - 32, h - 32);

      // Center guilloche medallion
      ctx.fillStyle = "#2b6e49";
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#e8f3e4";
      ctx.font = "900 32px serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("$", w / 2, h / 2, 50);

      // Corner denominations
      ctx.fillStyle = "#18472d";
      ctx.font = "900 22px monospace";
      ctx.fillText("100", 40, 34, 48);
      ctx.fillText("100", w - 40, 34, 48);
      ctx.fillText("100", 40, h - 32, 48);
      ctx.fillText("100", w - 40, h - 32, 48);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    },
    { srgb: true }
  );

  const billSideTex = getCachedPropTexture(
    "fin_usd_side",
    128,
    64,
    (ctx, w, h) => {
      ctx.fillStyle = "#ded8c8";
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 3) {
        ctx.fillStyle = y % 6 === 0 ? "#b8b09c" : "#eae4d6";
        ctx.fillRect(0, y, w, 1);
      }
    },
    { srgb: true }
  );

  const strapTex = makeBadgeTexture("fin_strap", p.labelText, p.valueText, p.accentHex, 256, 128, {
    dark: false,
  });

  const billTopMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: billTopTex, roughness: 0.78, metalness: 0.02 });
  const billSideMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: billSideTex, roughness: 0.84, metalness: 0.02 });
  const strapMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: strapTex,
    emissive: 0xffffff,
    emissiveMap: strapTex,
    emissiveIntensity: 0.14,
    roughness: 0.82,
    metalness: 0.02,
  });

  const makeBrick = (bx: number, by: number, bz: number, yaw: number) => {
    const grp = new THREE.Group();
    const brickGeo = new THREE.BoxGeometry(0.22, 0.125, 0.13);
    const brick = new THREE.Mesh(brickGeo, [
      billSideMat,
      billSideMat,
      billTopMat,
      billSideMat,
      billSideMat,
      billSideMat,
    ]);
    brick.castShadow = true;
    brick.receiveShadow = true;
    grp.add(brick);

    const band = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.13, 0.136), strapMat);
    grp.add(band);
    grp.position.set(bx, by, bz);
    grp.rotation.y = yaw;
    return grp;
  };

  // 4 stacked tightly banded brick bundles seated cleanly on pallet top y = 0.092
  const baleGroup = new THREE.Group();
  baleGroup.add(makeBrick(-0.125, 0.155, 0.0, 0.025));
  baleGroup.add(makeBrick(0.125, 0.155, 0.0, -0.02));
  const topLeft = makeBrick(-0.118, 0.281, -0.008, -0.04);
  const topRight = makeBrick(0.118, 0.281, 0.006, 0.035);
  baleGroup.add(topLeft, topRight);
  root.add(baleGroup);

  const manifestTag = makeAngledPlaque(0.32, 0.088, p, "fin_cash", true, p.fillRatio);
  manifestTag.position.set(0, 0.088, 0.185);
  manifestTag.rotation.x = -0.34;
  root.add(manifestTag);

  const update = (t: number, _lp: number, payoff: number) => {
    if (input.motion === "float_inspect") {
      topLeft.position.y = 0.281 + Math.sin(t * 2.0) * 0.004;
      topRight.position.y = 0.281 + Math.sin(t * 2.0 + 0.8) * 0.004;
    } else if (input.motion === "xray_explode") {
      const k = easeIO(clamp(payoff));
      topLeft.position.y = 0.281 + k * 0.08;
      topRight.position.y = 0.281 + k * 0.08;
    } else {
      topLeft.position.y = 0.281;
      topRight.position.y = 0.281;
    }
  };

  return finishPart(root, 0.36, 0.36, update);
}

// ------------------------------------------------------------------
// 14. DOSSIER STAMP RIG
// ------------------------------------------------------------------
function buildDossierStampRig(input: BuildFinancePartInput): BuiltFinancePart {
  const p = createPalette(input);
  const root = new THREE.Group();
  root.name = "finance_dossier_stamp_rig";

  // Desk filing tray seated flush at y = 0
  const tray = new THREE.Mesh(makeBevelBox(0.54, 0.044, 0.4, 0.018, 0.007), p.darkSteelMat);
  tray.position.set(0, 0.022, 0);
  tray.castShadow = true;
  tray.receiveShadow = true;
  root.add(tray);

  // Open stitched navy government binder
  const navyCoverMat = new THREE.MeshStandardMaterial({ color: 0x182b4c, roughness: 0.72, metalness: 0.08 });
  const cover = new THREE.Mesh(makeBevelBox(0.46, 0.022, 0.31, 0.01, 0.004), navyCoverMat);
  cover.position.set(-0.015, 0.055, 0.01);
  cover.castShadow = true;
  cover.receiveShadow = true;
  root.add(cover);

  // Left & right open paper page blocks
  const paperTex = getCachedPropTexture(
    `fin_doc_page|${p.labelText}|${p.valueText}`,
    384,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#f4efe2";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#111827";
      ctx.fillRect(0, 0, w, 34);
      ctx.fillStyle = "#fde68a";
      ctx.font = "900 18px sans-serif";
      ctx.fillText(p.labelText, 16, 23, w - 32);

      // Clean archival text lines
      ctx.fillStyle = "#94a3b8";
      for (let i = 0; i < 6; i++) {
        const y = 58 + i * 24;
        ctx.fillRect(20, y, w * (i % 2 === 0 ? 0.8 : 0.62), 6);
      }
      ctx.fillStyle = "#cbd5e1";
      ctx.fillRect(20, 210, w * 0.45, 8);
    },
    { srgb: true }
  );
  const paperSideMat = new THREE.MeshStandardMaterial({ color: 0xebe4d1, roughness: 0.86, metalness: 0.02 });
  const paperTopMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: paperTex, roughness: 0.88, metalness: 0.02 });

  const leftPage = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.275), [
    paperSideMat,
    paperSideMat,
    paperSideMat,
    paperSideMat,
    paperSideMat,
    paperSideMat,
  ]);
  leftPage.position.set(-0.125, 0.076, 0.01);
  leftPage.receiveShadow = true;

  const rightPage = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.275), [
    paperSideMat,
    paperSideMat,
    paperTopMat,
    paperSideMat,
    paperSideMat,
    paperSideMat,
  ]);
  rightPage.position.set(0.095, 0.076, 0.01);
  rightPage.receiveShadow = true;
  root.add(leftPage, rightPage);

  // Stitched spine ridge
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.305, 8), p.goldMat);
  spine.rotation.x = Math.PI / 2;
  spine.position.set(-0.015, 0.078, 0.01);
  root.add(spine);

  // Ink stamp mark revealed directly on right sheet center after impact
  const stampTex = getCachedPropTexture(
    `fin_stamp_ink|${p.labelText}|${p.valueText}|${p.accentHex}`,
    256,
    128,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = "#dc2626";
      ctx.lineWidth = 10;
      ctx.strokeRect(10, 10, w - 20, h - 20);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#dc2626";
      ctx.font = "900 42px sans-serif";
      ctx.fillText(p.valueText, w / 2, h * 0.44, w - 36);
      ctx.font = "800 20px monospace";
      ctx.fillText(p.labelText, w / 2, h * 0.77, w - 36);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    },
    { srgb: true }
  );
  const stampMarkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: stampTex,
    transparent: true,
    opacity: 0.94,
    roughness: 0.85,
    metalness: 0.0,
    depthWrite: false,
  });
  const stampMark = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.082), stampMarkMat);
  stampMark.rotation.x = -Math.PI / 2;
  stampMark.rotation.z = -0.14;
  stampMark.position.set(0.095, 0.088, 0.032);
  root.add(stampMark);

  // Rear pedestal + hinged crimson/steel stamper arm descending cleanly onto sheet center
  const post = new THREE.Mesh(makeBevelBox(0.075, 0.24, 0.075, 0.012, 0.005), p.darkSteelMat);
  post.position.set(0.095, 0.164, -0.165);
  post.castShadow = true;
  root.add(post);

  const armPivot = new THREE.Group();
  armPivot.position.set(0.095, 0.26, -0.165);
  root.add(armPivot);

  const armBeam = new THREE.Mesh(makeBevelBox(0.056, 0.044, 0.23, 0.012, 0.004), p.steelMat);
  armBeam.position.set(0, 0, 0.095);
  armBeam.castShadow = true;
  armPivot.add(armBeam);

  const crimsonMat = new THREE.MeshStandardMaterial({ color: 0xc82829, roughness: 0.36, metalness: 0.18 });
  const stampPlunger = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.14, 14), p.chromeMat);
  stampPlunger.position.set(0, -0.068, 0.197);
  armPivot.add(stampPlunger);

  const stampKnob = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), crimsonMat);
  stampKnob.position.set(0, 0.056, 0.197);
  stampKnob.castShadow = true;
  armPivot.add(stampKnob);

  const stampPad = new THREE.Mesh(makeBevelBox(0.115, 0.032, 0.078, 0.008, 0.003), crimsonMat);
  stampPad.position.set(0, -0.145, 0.197);
  stampPad.castShadow = true;
  armPivot.add(stampPad);

  const update = (t: number, _lp: number, payoff: number) => {
    const down = computeMotionScalar("stamp_impact", t, payoff);
    // rotX = 0 hits right sheet cleanly at stampPad bottom y = 0.26 - 0.161 = 0.099 (right on top of page y=0.086!)
    // rotX = -0.68 lifts head high & clear above the binder
    armPivot.rotation.x = lerp(-0.68, 0.04, down);
    stampMarkMat.opacity = clamp(down > 0.72 || payoff > 0.35 ? 0.96 : 0.25 + payoff * 0.7, 0.2, 0.98);
  };

  return finishPart(root, 0.36, 0.49, update);
}

export function buildFinanceStudioPart(
  kind: string,
  input: BuildFinancePartInput
): BuiltFinancePart {
  switch (kind) {
    case "airplane_tail_fin":
      return buildAirplaneTailFin(input);
    case "ev_battery_pack":
      return buildEvBatteryPack(input);
    case "solar_panel_array":
      return buildSolarPanelArray(input);
    case "ticket_kiosk_gate":
      return buildTicketKioskGate(input);
    case "hydraulic_press_head":
      return buildHydraulicPressHead(input);
    case "gear_mechanism_box":
      return buildGearMechanismBox(input);
    case "siphon_pipe_manifold":
      return buildSiphonPipeManifold(input);
    case "balance_beam_scale":
      return buildBalanceBeamScale(input);
    case "led_price_billboard":
      return buildLedPriceBillboard(input);
    case "bar_pillar_cluster":
      return buildBarPillarCluster(input);
    case "gauge_dial_console":
      return buildGaugeDialConsole(input);
    case "coin_mint_stack":
      return buildCoinMintStack(input);
    case "cash_bale_palette":
      return buildCashBalePalette(input);
    case "dossier_stamp_rig":
      return buildDossierStampRig(input);
    default:
      return buildLedPriceBillboard(input);
  }
}
