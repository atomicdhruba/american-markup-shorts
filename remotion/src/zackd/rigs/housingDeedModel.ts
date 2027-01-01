import * as THREE from "three";
import type { MacroRigHandle, MacroRigUpdateState } from "../macroRigs";
import {
  buildPropCacheKey,
  cleanPropText,
  deriveRatioFromItems,
  drawDynamicDossierCanvas,
  drawDynamicNameplateCanvas,
  drawDynamicTickerCanvas,
  getCachedPropTexture,
  type DynamicPropSpec,
} from "../propCanvas";
import { clamp, easeIO, lerp, mulberry32 } from "../studioCore";
import type { PropItemProps, VisualRigId } from "../types";

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function safeHex(raw: string | undefined, fallback: string): string {
  const s = String(raw ?? "").trim();
  return HEX_RE.test(s) ? s : fallback;
}

function parseAmount(raw: unknown): number | null {
  const s = String(raw ?? "").replace(/,/g, "");
  const m = s.match(/-?\d+(?:\.\d+)?/);
  if (!m) {
    return null;
  }
  const n = Math.abs(Number.parseFloat(m[0]));
  return Number.isFinite(n) && n > 1e-6 ? n : null;
}

function makeBevelBox(
  w: number,
  h: number,
  d: number,
  radius = 0.02,
  bevel = 0.008
): THREE.BufferGeometry {
  const b = Math.min(bevel, w * 0.16, h * 0.16, d * 0.24);
  const iw = Math.max(0.008, w - b * 2);
  const ih = Math.max(0.008, h - b * 2);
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

function makeGableTriangleGeo(depthHalf: number, peakH: number, thickness: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-depthHalf, 0);
  s.lineTo(depthHalf, 0);
  s.lineTo(0, peakH);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 1,
  });
  geo.translate(0, 0, -thickness * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

interface HousingBandSpec {
  readonly label: string;
  readonly value: string;
  readonly share: number;
  readonly colorHex: string;
  readonly highlight: boolean;
}

function deriveHousingBands(
  items?: readonly PropItemProps[],
  metric?: string,
  propRatio?: number,
  accentHex = "#f59e0b"
): HousingBandSpec[] {
  const palette = ["#2563eb", "#dc2626", "#0d9488", accentHex];

  // Never pad duplicate blocks when < 4 items are supplied!
  if (items && items.length >= 2) {
    const picked = items.slice(0, 4);
    const nums = picked.map((it) => parseAmount(it.value));
    const validSum = nums.reduce<number>((acc, v) => acc + (v ?? 0), 0);
    const fallbackWeights = [0.42, 0.3, 0.18, 0.1];
    const bands = picked.map((it, i) => {
      const share =
        nums[i] !== null && validSum > 1e-5
          ? (nums[i] as number) / validSum
          : fallbackWeights[i] ?? 0.25;
      return {
        label: cleanPropText(it.label, 14).toUpperCase(),
        value: cleanPropText(it.value, 10).toUpperCase(),
        share: clamp(share, 0.12, 0.72),
        colorHex: it.highlight ? "#dc2626" : palette[i % palette.length],
        highlight: Boolean(it.highlight),
      };
    });
    const sum = bands.reduce((acc, b) => acc + b.share, 0);
    return bands.map((b) => ({ ...b, share: b.share / Math.max(1e-5, sum) }));
  }

  const principal = clamp(
    propRatio !== undefined && Number.isFinite(propRatio)
      ? propRatio
      : deriveRatioFromItems(items, metric, 0.42),
    0.2,
    0.6
  );
  const rem = 1 - principal;
  const interest = rem * 0.62;
  const taxHoa = rem * 0.38;
  return [
    {
      label: "PRINCIPAL",
      value: `${Math.round(principal * 100)}%`,
      share: principal,
      colorHex: "#2563eb",
      highlight: false,
    },
    {
      label: "INTEREST",
      value: `${Math.round(interest * 100)}%`,
      share: interest,
      colorHex: "#dc2626",
      highlight: true,
    },
    {
      label: "TAX & INS",
      value: cleanPropText(metric || `${Math.round(taxHoa * 100)}%`, 10).toUpperCase(),
      share: taxHoa,
      colorHex: accentHex,
      highlight: false,
    },
  ];
}

function drawCostBandCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  band: HousingBandSpec
): void {
  ctx.fillStyle = band.colorHex;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(0, 0, w, Math.round(h * 0.12));
  ctx.fillRect(0, Math.round(h * 0.88), w, Math.round(h * 0.12));

  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.fillRect(0, 0, Math.round(w * 0.045), h);

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${Math.round(h * (band.label.length > 10 ? 0.36 : 0.44))}px sans-serif`;
  ctx.fillText(band.label, Math.round(w * 0.075), Math.round(h * 0.52), Math.round(w * 0.55));

  ctx.textAlign = "right";
  ctx.fillStyle = "#fef08a";
  ctx.font = `900 ${Math.round(h * 0.46)}px monospace`;
  ctx.fillText(band.value, Math.round(w * 0.94), Math.round(h * 0.52), Math.round(w * 0.28));
  ctx.textAlign = "left";
}

function drawSidingCanvas(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = "#cfd7e0";
  ctx.fillRect(0, 0, w, h);
  const rows = 14;
  const rowH = h / rows;
  for (let i = 0; i < rows; i++) {
    const y = Math.round(i * rowH);
    const gr = ctx.createLinearGradient(0, y, 0, y + rowH);
    gr.addColorStop(0, "#dde4ec");
    gr.addColorStop(0.84, "#c2cbd6");
    gr.addColorStop(1, "#9aa5b4");
    ctx.fillStyle = gr;
    ctx.fillRect(0, y, w, Math.ceil(rowH));
  }
}

export function buildHousingDeedModelRig(seed = 840): MacroRigHandle {
  const root = new THREE.Group();
  root.name = "housing_deed_model";

  const rng = mulberry32(seed + 41);

  // Slices front clapboard siding wall & front pitched roof slope horizontally along X
  const localClipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1.5);
  const worldClipPlane = localClipPlane.clone();
  const normalMatrix = new THREE.Matrix3();
  const matWorld = new THREE.Matrix4();

  const sidingTex = getCachedPropTexture(
    `hdm_siding|${seed}`,
    256,
    256,
    drawSidingCanvas,
    { srgb: true, repeat: [1, 1] }
  );
  const concreteBump = getCachedPropTexture(
    `hdm_concrete_bump|${seed}`,
    128,
    128,
    (ctx, w, h) => {
      const r = mulberry32(seed + 9);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 800; i++) {
        const v = r() < 0.5 ? 104 : 152;
        ctx.fillStyle = `rgba(${v},${v},${v},0.4)`;
        ctx.fillRect(r() * w, r() * h, 2, 2);
      }
    },
    { srgb: false, repeat: [2, 2] }
  );

  // --- Materials (STRICT <= 2 MeshPhysicalMaterial highlights) ---
  // Highlight #1: standing-seam architectural charcoal/slate pitched roof
  const slateRoofClipMat = new THREE.MeshPhysicalMaterial({
    color: 0x263140,
    metalness: 0.28,
    roughness: 0.36,
    clearcoat: 0.32,
    clearcoatRoughness: 0.34,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
  });

  // Highlight #2: brass ridge crest, lot survey pins & front door hardware
  const brassTrimMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9a646,
    metalness: 0.9,
    roughness: 0.24,
    clearcoat: 0.42,
    clearcoatRoughness: 0.22,
  });

  const slateRearRoofMat = new THREE.MeshStandardMaterial({
    color: 0x263140,
    metalness: 0.28,
    roughness: 0.42,
  });
  const lotBaseMat = new THREE.MeshStandardMaterial({
    color: 0x232b36,
    bumpMap: concreteBump,
    bumpScale: 0.008,
    roughness: 0.88,
    metalness: 0.08,
  });
  const concreteSlabMat = new THREE.MeshStandardMaterial({
    color: 0x76808f,
    bumpMap: concreteBump,
    bumpScale: 0.008,
    roughness: 0.86,
    metalness: 0.06,
  });
  const lawnMat = new THREE.MeshStandardMaterial({
    color: 0x2e4a3d,
    roughness: 0.94,
    metalness: 0.0,
  });
  const sidingMat = new THREE.MeshStandardMaterial({
    map: sidingTex,
    roughness: 0.82,
    metalness: 0.04,
  });
  const sidingClipMat = new THREE.MeshStandardMaterial({
    map: sidingTex,
    roughness: 0.82,
    metalness: 0.04,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
  });
  const trimClipMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.56,
    metalness: 0.25,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
  });
  const doorClipMat = new THREE.MeshStandardMaterial({
    color: 0x1d3557,
    roughness: 0.62,
    metalness: 0.14,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
  });
  const windowGlowClipMat = new THREE.MeshStandardMaterial({
    color: 0xffd28a,
    emissive: 0xffb347,
    emissiveIntensity: 0.42,
    roughness: 0.35,
    metalness: 0.0,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
  });
  const interiorMat = new THREE.MeshStandardMaterial({
    color: 0xefe7d6,
    roughness: 0.9,
    metalness: 0.0,
  });
  const timberMat = new THREE.MeshStandardMaterial({
    color: 0xb57c45,
    roughness: 0.84,
    metalness: 0.02,
  });
  const hearthGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffd48f,
    emissive: 0xffa838,
    emissiveIntensity: 0.45,
    roughness: 0.55,
  });
  const kitchenGlowMat = new THREE.MeshStandardMaterial({
    color: 0x99d8f5,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.34,
    roughness: 0.55,
  });
  const steelFrameMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.72,
    roughness: 0.36,
  });
  const shrubMat = new THREE.MeshStandardMaterial({
    color: 0x3a6148,
    roughness: 0.92,
    metalness: 0.0,
  });
  const chimneyMat = new THREE.MeshStandardMaterial({
    color: 0x6b3a36,
    roughness: 0.88,
    metalness: 0.02,
  });

  // Matte deed/rate placard & top nameplate (zero specular glare blowout on bright paper)
  const placardMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.90,
    metalness: 0.0,
    emissive: 0xffffff,
    emissiveIntensity: 0.14,
  });
  const nameplateMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.06,
    emissive: 0xffffff,
    emissiveIntensity: 0.14,
  });

  // ------------------------------------------------------------------
  // 1. GROUNDED CONCRETE / SLATE LOT BASE (flush at y = 0)
  // ------------------------------------------------------------------
  const lotBase = new THREE.Mesh(
    makeBevelBox(1.16, 0.064, 0.72, 0.024, 0.01),
    lotBaseMat
  );
  lotBase.position.set(0, 0.032, 0);
  lotBase.castShadow = true;
  lotBase.receiveShadow = true;
  root.add(lotBase);

  const lawnStrip = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, 0.01, 0.56),
    lawnMat
  );
  lawnStrip.position.set(-0.18, 0.068, -0.02);
  lawnStrip.receiveShadow = true;
  root.add(lawnStrip);

  const dummy = new THREE.Object3D();
  // 4 instanced brass parcel survey pins at lot corners
  const pinGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.026, 6);
  const pins = new THREE.InstancedMesh(pinGeo, brassTrimMat, 4);
  const pinCoords: readonly [number, number][] = [
    [-0.535, -0.315],
    [0.535, -0.315],
    [-0.535, 0.315],
    [0.535, 0.315],
  ];
  pinCoords.forEach(([px, pz], i) => {
    dummy.position.set(px, 0.077, pz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    pins.setMatrixAt(i, dummy.matrix);
  });
  pins.instanceMatrix.needsUpdate = true;
  root.add(pins);

  // Small architectural scale shrubs beside left foundation wall
  const shrubs = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.03, 8, 6),
    shrubMat,
    4
  );
  for (let i = 0; i < 4; i++) {
    dummy.position.set(-0.515, 0.088 + (i % 2) * 0.008, -0.14 + i * 0.085);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(0.85 + rng() * 0.25, 0.72 + rng() * 0.28, 0.9 + rng() * 0.2);
    dummy.updateMatrix();
    shrubs.setMatrixAt(i, dummy.matrix);
  }
  shrubs.instanceMatrix.needsUpdate = true;
  root.add(shrubs);

  // ------------------------------------------------------------------
  // 2. HOUSE CORE STRUCTURE (shifted left: xCenter = -0.18, x: -0.52..0.16)
  // ------------------------------------------------------------------
  const hx = -0.18;
  const hW = 0.68;
  const hD = 0.44;
  const hZ = -0.04;
  const slabTopY = 0.104;
  const wallH = 0.42; // 1st floor 0.104..0.314, 2nd floor 0.314..0.524
  const eaveY = slabTopY + wallH; // 0.524
  const gableH = 0.21; // ridge y = 0.734
  const ridgeY = eaveY + gableH;
  const halfD = hD * 0.5;
  const frontZ = hZ + halfD; // 0.18
  const backZ = hZ - halfD; // -0.26

  const foundation = new THREE.Mesh(
    new THREE.BoxGeometry(hW + 0.04, 0.04, hD + 0.04),
    concreteSlabMat
  );
  foundation.position.set(hx, 0.084, hZ);
  foundation.castShadow = true;
  foundation.receiveShadow = true;
  root.add(foundation);

  // Back wall + matte interior drywall liner
  const backWall = new THREE.Mesh(
    new THREE.BoxGeometry(hW, wallH, 0.024),
    sidingMat
  );
  backWall.position.set(hx, slabTopY + wallH * 0.5, backZ + 0.012);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  root.add(backWall);

  const innerBack = new THREE.Mesh(
    new THREE.PlaneGeometry(hW - 0.04, wallH - 0.02),
    interiorMat
  );
  innerBack.position.set(hx, slabTopY + wallH * 0.5, backZ + 0.026);
  root.add(innerBack);

  // Left & Right side walls + solid gable triangles
  const leftWall = new THREE.Mesh(
    new THREE.BoxGeometry(0.024, wallH, hD),
    sidingMat
  );
  leftWall.position.set(hx - hW * 0.5 + 0.012, slabTopY + wallH * 0.5, hZ);
  leftWall.castShadow = true;
  root.add(leftWall);

  const rightWall = new THREE.Mesh(
    new THREE.BoxGeometry(0.024, wallH, hD),
    sidingMat
  );
  rightWall.position.set(hx + hW * 0.5 - 0.012, slabTopY + wallH * 0.5, hZ);
  rightWall.castShadow = true;
  root.add(rightWall);

  const gableGeo = makeGableTriangleGeo(halfD, gableH, 0.024);
  const leftGable = new THREE.Mesh(gableGeo, sidingMat);
  leftGable.position.set(hx - hW * 0.5 + 0.012, eaveY, hZ);
  leftGable.castShadow = true;
  root.add(leftGable);

  const rightGable = new THREE.Mesh(gableGeo, sidingMat);
  rightGable.position.set(hx + hW * 0.5 - 0.012, eaveY, hZ);
  rightGable.castShadow = true;
  root.add(rightGable);

  // Interior room divider & subtle glowing rear room cores
  const midPartition = new THREE.Mesh(
    new THREE.BoxGeometry(0.018, wallH - 0.02, 0.14),
    interiorMat
  );
  midPartition.position.set(hx, slabTopY + wallH * 0.5, backZ + 0.095);
  root.add(midPartition);

  const hearthCore = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.13, 0.018),
    hearthGlowMat
  );
  hearthCore.position.set(hx - 0.16, slabTopY + 0.1, backZ + 0.036);
  root.add(hearthCore);

  const kitchenCore = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.12, 0.018),
    kitchenGlowMat
  );
  kitchenCore.position.set(hx + 0.16, slabTopY + 0.1, backZ + 0.036);
  root.add(kitchenCore);

  const upperCoreL = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.1, 0.018),
    hearthGlowMat
  );
  upperCoreL.position.set(hx - 0.16, slabTopY + 0.31, backZ + 0.036);
  root.add(upperCoreL);

  // Warm exposed timber joists & roof rafters (InstancedMesh)
  const joistGeo = new THREE.BoxGeometry(0.02, 0.022, hD - 0.04);
  const joists = new THREE.InstancedMesh(joistGeo, timberMat, 14);
  for (let i = 0; i < 7; i++) {
    const jx = hx - 0.27 + i * 0.09;
    // 2nd floor joists
    dummy.position.set(jx, slabTopY + 0.21, hZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    joists.setMatrixAt(i, dummy.matrix);
    // attic ceiling joists
    dummy.position.set(jx, eaveY - 0.008, hZ);
    dummy.updateMatrix();
    joists.setMatrixAt(7 + i, dummy.matrix);
  }
  joists.instanceMatrix.needsUpdate = true;
  root.add(joists);

  const slopeRun = halfD + 0.035;
  const slopeLen = Math.hypot(slopeRun, gableH + 0.028);
  const roofPitch = Math.atan2(gableH, halfD);

  const rafterGeo = new THREE.BoxGeometry(0.018, 0.02, slopeLen - 0.04);
  const rafters = new THREE.InstancedMesh(rafterGeo, timberMat, 10);
  for (let i = 0; i < 5; i++) {
    const rx = hx - 0.26 + i * 0.13;
    // rear rafters
    dummy.position.set(rx, eaveY + gableH * 0.48, hZ - halfD * 0.5);
    dummy.rotation.set(-roofPitch, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    rafters.setMatrixAt(i, dummy.matrix);
    // front rafters
    dummy.position.set(rx, eaveY + gableH * 0.48, hZ + halfD * 0.5);
    dummy.rotation.set(roofPitch, 0, 0);
    dummy.updateMatrix();
    rafters.setMatrixAt(5 + i, dummy.matrix);
  }
  rafters.instanceMatrix.needsUpdate = true;
  root.add(rafters);

  // Rear standing-seam charcoal roof (stays intact & grounded) + brick chimney
  const roofW = hW + 0.06;
  const rearRoof = new THREE.Mesh(
    new THREE.BoxGeometry(roofW, 0.024, slopeLen),
    slateRearRoofMat
  );
  rearRoof.position.set(hx, eaveY + gableH * 0.5, hZ - slopeRun * 0.5 + 0.01);
  rearRoof.rotation.x = -roofPitch;
  rearRoof.castShadow = true;
  rearRoof.receiveShadow = true;
  root.add(rearRoof);

  const seamOffsetY = 0.015 * Math.cos(roofPitch);
  const seamOffsetZ = 0.015 * Math.sin(roofPitch);

  const rearSeams = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.01, 0.012, slopeLen - 0.01),
    steelFrameMat,
    9
  );
  for (let i = 0; i < 9; i++) {
    dummy.position.set(
      hx - roofW * 0.44 + i * ((roofW * 0.88) / 8),
      eaveY + gableH * 0.5 + seamOffsetY,
      hZ - slopeRun * 0.5 + 0.01 - seamOffsetZ
    );
    dummy.rotation.set(-roofPitch, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    rearSeams.setMatrixAt(i, dummy.matrix);
  }
  rearSeams.instanceMatrix.needsUpdate = true;
  root.add(rearSeams);

  const chimney = new THREE.Mesh(
    new THREE.BoxGeometry(0.088, 0.2, 0.088),
    chimneyMat
  );
  chimney.position.set(hx - 0.24, ridgeY - 0.025, hZ - 0.14);
  chimney.castShadow = true;
  root.add(chimney);

  const ridgeBeam = new THREE.Mesh(
    new THREE.BoxGeometry(roofW + 0.014, 0.024, 0.032),
    brassTrimMat
  );
  ridgeBeam.position.set(hx, ridgeY + 0.008, hZ);
  root.add(ridgeBeam);

  // ------------------------------------------------------------------
  // 3. STRATIFIED DYNAMIC COST BANDS INSIDE CUTAWAY BAY (1..4 items, NO padding!)
  // ------------------------------------------------------------------
  const bandBaseY = slabTopY + 0.008;
  const maxBandStackH = 0.39;
  const bandW = 0.56;
  const bandD = 0.16;
  const bandZ = hZ + 0.07;

  const bandGroups: THREE.Group[] = [];
  const bandMeshes: THREE.Mesh[] = [];
  const bandMats: THREE.MeshStandardMaterial[] = [];
  const bandLabelMeshes: THREE.Mesh[] = [];
  const bandLabelMats: THREE.MeshStandardMaterial[] = [];

  for (let i = 0; i < 4; i++) {
    const bg = new THREE.Group();
    root.add(bg);
    bandGroups.push(bg);

    const bMat = new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      roughness: 0.44,
      metalness: 0.18,
    });
    bandMats.push(bMat);

    const bMesh = new THREE.Mesh(new THREE.BoxGeometry(bandW, 1, bandD), bMat);
    bMesh.castShadow = true;
    bg.add(bMesh);
    bandMeshes.push(bMesh);

    const lMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.84,
      metalness: 0.02,
    });
    bandLabelMats.push(lMat);
    const lMesh = new THREE.Mesh(new THREE.PlaneGeometry(bandW - 0.04, 1), lMat);
    lMesh.position.z = bandD * 0.5 + 0.002;
    bg.add(lMesh);
    bandLabelMeshes.push(lMesh);
  }

  // Right-side vertical steel gauge tick rail inside interior bay
  const gaugeTicks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.028, 0.006, 0.012),
    brassTrimMat,
    6
  );
  for (let i = 0; i < 6; i++) {
    dummy.position.set(hx + 0.302, bandBaseY + (i / 5) * maxBandStackH, bandZ + 0.05);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(i === 0 || i === 5 ? 1.25 : 0.85, 1, 1);
    dummy.updateMatrix();
    gaugeTicks.setMatrixAt(i, dummy.matrix);
  }
  gaugeTicks.instanceMatrix.needsUpdate = true;
  root.add(gaugeTicks);

  // ------------------------------------------------------------------
  // 4. CUTAWAY FRONT SIDING WALL + PITCHED ROOF SLOPE (3 cutaway modes!)
  // ------------------------------------------------------------------
  const frontWallGroup = new THREE.Group();
  root.add(frontWallGroup);

  const frontWall = new THREE.Mesh(
    new THREE.BoxGeometry(hW, wallH, 0.024),
    sidingClipMat
  );
  frontWall.position.set(hx, slabTopY + wallH * 0.5, frontZ - 0.004);
  frontWall.castShadow = true;
  frontWallGroup.add(frontWall);

  // Entry door + brass knob
  const doorMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.115, 0.195, 0.016),
    doorClipMat
  );
  doorMesh.position.set(hx - 0.18, slabTopY + 0.098, frontZ + 0.012);
  frontWallGroup.add(doorMesh);

  // 3 framed glowing front windows clipped cleanly alongside front wall
  const winCoords: readonly [number, number][] = [
    [hx + 0.14, slabTopY + 0.118],
    [hx - 0.16, slabTopY + 0.315],
    [hx + 0.14, slabTopY + 0.315],
  ];
  for (const [wx, wy] of winCoords) {
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(0.148, 0.118, 0.016),
      trimClipMat
    );
    frame.position.set(wx, wy, frontZ + 0.011);
    const pane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.122, 0.092),
      windowGlowClipMat
    );
    pane.position.set(wx, wy, frontZ + 0.02);
    frontWallGroup.add(frame, pane);
  }

  const frontRoofGroup = new THREE.Group();
  root.add(frontRoofGroup);

  const frontRoof = new THREE.Mesh(
    new THREE.BoxGeometry(roofW, 0.024, slopeLen),
    slateRoofClipMat
  );
  frontRoof.position.set(hx, eaveY + gableH * 0.5, hZ + slopeRun * 0.5 - 0.01);
  frontRoof.rotation.x = roofPitch;
  frontRoof.castShadow = true;
  frontRoofGroup.add(frontRoof);

  const frontSeams = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.01, 0.012, slopeLen - 0.01),
    trimClipMat,
    9
  );
  for (let i = 0; i < 9; i++) {
    dummy.position.set(
      hx - roofW * 0.44 + i * ((roofW * 0.88) / 8),
      eaveY + gableH * 0.5 + seamOffsetY,
      hZ + slopeRun * 0.5 - 0.01 + seamOffsetZ
    );
    dummy.rotation.set(roofPitch, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    frontSeams.setMatrixAt(i, dummy.matrix);
  }
  frontSeams.instanceMatrix.needsUpdate = true;
  frontRoofGroup.add(frontSeams);

  // Brass cutaway slice edge rim bar tracking cross_section plane
  const sliceRimGroup = new THREE.Group();
  const wallRim = new THREE.Mesh(
    new THREE.BoxGeometry(0.012, wallH + 0.01, 0.032),
    brassTrimMat
  );
  wallRim.position.set(0, slabTopY + wallH * 0.5, frontZ);
  sliceRimGroup.add(wallRim);
  sliceRimGroup.visible = false;
  root.add(sliceRimGroup);

  // ------------------------------------------------------------------
  // 5. FRONT-RIGHT ARCHITECTURAL DEED / RATE PLACARD (clear of house!)
  // ------------------------------------------------------------------
  const placardStand = new THREE.Group();
  placardStand.position.set(0.4, 0.064, 0.14);
  placardStand.rotation.y = -0.18;
  root.add(placardStand);

  const standBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.105, 0.02, 12),
    steelFrameMat
  );
  standBase.position.y = 0.01;
  placardStand.add(standBase);

  const standPost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.018, 0.2, 10),
    steelFrameMat
  );
  standPost.position.y = 0.11;
  placardStand.add(standPost);

  const placardPivot = new THREE.Group();
  placardPivot.position.set(0, 0.26, 0.008);
  placardPivot.rotation.x = -0.12;
  placardStand.add(placardPivot);

  const placardFrame = new THREE.Mesh(
    makeBevelBox(0.32, 0.38, 0.026, 0.016, 0.006),
    steelFrameMat
  );
  placardFrame.castShadow = true;
  placardPivot.add(placardFrame);

  const placardFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.282, 0.34),
    placardMat
  );
  placardFace.position.z = 0.015;
  placardPivot.add(placardFace);

  const placardTopPin = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.022, 0.032),
    brassTrimMat
  );
  placardTopPin.position.set(0, 0.188, 0.004);
  placardPivot.add(placardTopPin);

  // ------------------------------------------------------------------
  // 6. TOP ARCHITECTURAL BRASS NAMEPLATE (anchored solidly on ridge!)
  // ------------------------------------------------------------------
  const plateSaddle = new THREE.Mesh(
    new THREE.BoxGeometry(0.64, 0.024, 0.048),
    steelFrameMat
  );
  plateSaddle.position.set(hx, ridgeY + 0.016, hZ);
  root.add(plateSaddle);

  const plateBacking = new THREE.Mesh(
    makeBevelBox(0.62, 0.094, 0.026, 0.01, 0.005),
    steelFrameMat
  );
  plateBacking.position.set(hx, ridgeY + 0.068, hZ);
  plateBacking.castShadow = true;
  root.add(plateBacking);

  const nameplate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.57, 0.072),
    nameplateMat
  );
  nameplate.position.set(hx, ridgeY + 0.068, hZ + 0.015);
  root.add(nameplate);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(-0.02, 0.38, 0.06);
  root.add(focusAnchor);

  // ------------------------------------------------------------------
  // 7. CACHED DYNAMIC PROP STATE (zero per-frame canvas redraws)
  // ------------------------------------------------------------------
  let lastSlotKey = "";
  let currentBands: HousingBandSpec[] = deriveHousingBands();

  const applyProps = (state: MacroRigUpdateState) => {
    const accent = safeHex(state.accentColor, "#f59e0b");
    const spec: DynamicPropSpec = {
      propTitle: state.propTitle || "MORTGAGE DEED",
      propMetric: state.propMetric ?? state.calloutMetric ?? "6.8% APR",
      propSublabel: state.propSublabel || "30-YR FIXED",
      propVariant: state.propVariant,
      propItems: state.propItems,
      accentColor: accent,
      seed,
    };
    const key = `${buildPropCacheKey("housing_deed_model", spec)}|r:${state.propRatio ?? "auto"}`;
    if (key === lastSlotKey) {
      return;
    }
    lastSlotKey = key;

    currentBands = deriveHousingBands(state.propItems, spec.propMetric, state.propRatio, accent);

    const vRaw = cleanPropText(spec.propVariant || "", 20).toLowerCase();
    const useTicker =
      vRaw === "rate" ||
      vRaw === "mortgage" ||
      vRaw === "yield" ||
      (vRaw === "" && (spec.propMetric ?? "").includes("%"));

    const placardTex = getCachedPropTexture(
      `hdm_placard|${useTicker ? "t" : "d"}|${key}`,
      320,
      384,
      (ctx, w, h) =>
        useTicker
          ? drawDynamicTickerCanvas(ctx, w, h, spec)
          : drawDynamicDossierCanvas(ctx, w, h, spec),
      { srgb: true }
    );
    placardMat.map = placardTex;
    placardMat.emissiveMap = placardTex;
    placardMat.emissiveIntensity = useTicker ? 0.28 : 0.14;
    placardMat.needsUpdate = true;

    const plateTex = getCachedPropTexture(
      `hdm_plate|${key}`,
      512,
      96,
      (ctx, w, h) => drawDynamicNameplateCanvas(ctx, w, h, spec),
      { srgb: true }
    );
    nameplateMat.map = plateTex;
    nameplateMat.emissiveMap = plateTex;
    nameplateMat.needsUpdate = true;

    for (let i = 0; i < 4; i++) {
      const hasBand = i < currentBands.length;
      bandGroups[i].visible = hasBand;
      if (!hasBand) {
        continue;
      }
      const band = currentBands[i];
      bandMats[i].color.set(band.colorHex);
      bandMats[i].emissive.set(band.highlight ? band.colorHex : "#000000");

      const lblTex = getCachedPropTexture(
        `hdm_band_${i}|${key}`,
        320,
        64,
        (ctx, w, h) => drawCostBandCanvas(ctx, w, h, band),
        { srgb: true }
      );
      bandLabelMats[i].map = lblTex;
      bandLabelMats[i].needsUpdate = true;
    }
  };

  const update = (state: MacroRigUpdateState) => {
    applyProps(state);

    const openK = state.beat === "establishing" ? 0 : easeIO(clamp(state.xray * 1.12));
    const payoffK = easeIO(clamp(state.payoff));
    const mode = state.cutawayStyle ?? "cross_section";

    // Stack variable-length dynamic cost bands cleanly (1..4, zero duplicates)
    const count = Math.max(1, currentBands.length);
    const gap = 0.008;
    const usableH = maxBandStackH - gap * Math.max(0, count - 1);
    const minH = count <= 3 ? 0.072 : 0.056;
    const rawHeights = currentBands.map((b) => Math.max(minH, b.share * usableH));
    const rawSum = rawHeights.reduce((acc, v) => acc + v, 0);
    const scaleH = rawSum > 1e-5 ? usableH / rawSum : 1;
    let cursorY = bandBaseY;

    for (let i = 0; i < 4; i++) {
      const hasBand = i < currentBands.length;
      bandGroups[i].visible = hasBand;
      if (!hasBand) {
        continue;
      }
      const band = currentBands[i];
      const bh = rawHeights[i] * scaleH;
      const popZ = band.highlight ? 0.036 * clamp(openK * 0.65 + payoffK * 0.55) : 0;

      bandGroups[i].position.set(hx, cursorY + bh * 0.5, bandZ + popZ);
      bandMeshes[i].scale.y = bh;
      bandLabelMeshes[i].scale.y = bh * 0.88;
      bandMats[i].emissiveIntensity = band.highlight
        ? 0.22 + 0.26 * payoffK + 0.06 * Math.sin(state.time * 4.2)
        : 0;
      cursorY += bh + gap;
    }

    // Subtle interior room warmth breathing
    hearthGlowMat.emissiveIntensity = 0.42 + 0.16 * payoffK + 0.05 * Math.sin(state.time * 2.8);
    kitchenGlowMat.emissiveIntensity = 0.3 + 0.12 * openK;

    // 3 cutaway modes on front clapboard wall + front pitched slate roof slope
    const setClipOpacity = (op: number, trans: boolean, dw: boolean) => {
      sidingClipMat.transparent = trans;
      sidingClipMat.opacity = op;
      sidingClipMat.depthWrite = dw;
      trimClipMat.transparent = trans;
      trimClipMat.opacity = op;
      trimClipMat.depthWrite = dw;
      doorClipMat.transparent = trans;
      doorClipMat.opacity = op;
      doorClipMat.depthWrite = dw;
      windowGlowClipMat.transparent = trans;
      windowGlowClipMat.opacity = op;
      windowGlowClipMat.depthWrite = dw;
      slateRoofClipMat.transparent = trans;
      slateRoofClipMat.opacity = op;
      slateRoofClipMat.depthWrite = dw;
    };

    // Slightly higher clip progress so mid-beat frames expose all stacked cost bands cleanly
    const openCut = state.beat === "establishing" ? 0 : easeIO(clamp(state.xray * 1.45));

    if (mode === "exploded") {
      // Slice open right bay so floating left facade + roof stub frame (never hide!) all cost bands & ridge plate
      const sliceX = lerp(hx + hW * 0.5 + 0.04, hx - hW * 0.5 + 0.04, openCut);
      localClipPlane.constant = sliceX;
      frontWallGroup.position.set(-0.04 * openK, 0, 0.12 * openK);
      frontRoofGroup.position.set(-0.04 * openK, 0.07 * openK, 0.06 * openK);
      setClipOpacity(1, false, true);
      sliceRimGroup.visible =
        openCut > 0.05 && sliceX > hx - hW * 0.5 + 0.02 && sliceX < hx + hW * 0.5 - 0.01;
      sliceRimGroup.position.set(sliceX, 0, 0.12 * openK);
    } else if (mode === "xray_shell") {
      localClipPlane.constant = 10;
      frontWallGroup.position.set(0, 0, 0);
      frontRoofGroup.position.set(0, 0, 0);
      setClipOpacity(lerp(1, 0.14, openK), openK > 0.03, openK < 0.35);
      sliceRimGroup.visible = false;
    } else {
      const sliceX = lerp(hx + hW * 0.5 + 0.04, hx - hW * 0.5 + 0.02, openCut);
      localClipPlane.constant = sliceX;
      frontWallGroup.position.set(0, 0, 0);
      frontRoofGroup.position.set(0, 0, 0);
      setClipOpacity(1, false, true);
      sliceRimGroup.visible =
        openCut > 0.05 && sliceX > hx - hW * 0.5 + 0.04 && sliceX < hx + hW * 0.5 - 0.01;
      sliceRimGroup.position.set(sliceX, 0, 0);
    }

    root.updateWorldMatrix(true, false);
    matWorld.copy(root.matrixWorld);
    normalMatrix.getNormalMatrix(matWorld);
    worldClipPlane.copy(localClipPlane).applyMatrix4(matWorld, normalMatrix);
  };

  return {
    id: "housing_deed_model" as VisualRigId,
    root,
    focusAnchor,
    heroHeight: 0.48,
    setProps: applyProps,
    update,
  };
}
