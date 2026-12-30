import * as THREE from "three";
import type { MacroRigHandle, MacroRigUpdateState } from "../macroRigs";
import {
  buildPropCacheKey,
  cleanPropText,
  deriveRatioFromItems,
  drawDynamicNameplateCanvas,
  drawDynamicPackageCanvas,
  getCachedPropTexture,
  type DynamicPropSpec,
} from "../propCanvas";
import { clamp, easeIO, lerp } from "../studioCore";
import type { PropItemProps } from "../types";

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

interface CostBlockSpec {
  readonly label: string;
  readonly value: string;
  readonly share: number;
  readonly colorHex: string;
  readonly highlight: boolean;
}

function deriveCostBlocks(
  items?: readonly PropItemProps[],
  metric?: string,
  propRatio?: number,
  accentHex = "#f59e0b"
): CostBlockSpec[] {
  const defaults: readonly [string, string, number, string][] = [
    ["FACTORY", "COST", 0.32, "#2563eb"],
    ["FREIGHT", "OCEAN", 0.18, "#0d9488"],
    ["TARIFF", "DUTY", 0.16, "#dc2626"],
    ["RETAIL MARKUP", cleanPropText(metric || "MARGIN", 10).toUpperCase(), 0.34, accentHex],
  ];

  if (items && items.length >= 2) {
    const picked = items.slice(0, 4);
    const nums = picked.map((it) => parseAmount(it.value));
    const validSum = nums.reduce<number>((acc, v) => acc + (v ?? 0), 0);
    const fallbackWeights = [0.32, 0.18, 0.16, 0.34];
    const blocks: CostBlockSpec[] = picked.map((it, i) => {
      const rawShare =
        nums[i] !== null && validSum > 1e-5
          ? (nums[i] as number) / validSum
          : fallbackWeights[i];
      return {
        label: cleanPropText(it.label, 16).toUpperCase(),
        value: cleanPropText(it.value, 10).toUpperCase(),
        share: clamp(rawShare, 0.1, 0.65),
        colorHex: it.highlight ? "#dc2626" : defaults[i][3],
        highlight: Boolean(it.highlight),
      };
    });

    const totalShare = blocks.reduce((acc, b) => acc + b.share, 0);
    return blocks.map((b) => ({ ...b, share: b.share / totalShare }));
  }

  const primary = clamp(
    propRatio !== undefined && Number.isFinite(propRatio)
      ? propRatio
      : deriveRatioFromItems(items, metric, 0.32),
    0.16,
    0.58
  );
  const rem = 1 - primary;
  return [
    { label: "FACTORY", value: `${Math.round(primary * 100)}%`, share: primary, colorHex: "#2563eb", highlight: false },
    { label: "FREIGHT", value: `${Math.round(rem * 28)}%`, share: rem * 0.28, colorHex: "#0d9488", highlight: false },
    { label: "TARIFF", value: `${Math.round(rem * 24)}%`, share: rem * 0.24, colorHex: "#dc2626", highlight: true },
    {
      label: "RETAIL MARKUP",
      value: cleanPropText(metric || `${Math.round(rem * 48)}%`, 10).toUpperCase(),
      share: rem * 0.48,
      colorHex: accentHex,
      highlight: false,
    },
  ];
}

function drawCostBandCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  block: CostBlockSpec
): void {
  ctx.fillStyle = block.colorHex;
  ctx.fillRect(0, 0, w, h);

  // Darkened top/bottom bevel shading strip
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(0, 0, w, Math.round(h * 0.1));
  ctx.fillRect(0, Math.round(h * 0.88), w, Math.round(h * 0.12));

  // Crisp left tag stripe
  ctx.fillStyle = "rgba(255,255,255,0.2)";
  ctx.fillRect(0, 0, Math.round(w * 0.04), h);

  const labelFontScale = block.label.length > 11 ? 0.36 : 0.44;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${Math.round(h * labelFontScale)}px sans-serif`;
  ctx.fillText(block.label, Math.round(w * 0.07), Math.round(h * 0.52), Math.round(w * 0.56));

  ctx.textAlign = "right";
  ctx.fillStyle = "#fef08a";
  ctx.font = `900 ${Math.round(h * 0.48)}px monospace`;
  ctx.fillText(block.value, Math.round(w * 0.94), Math.round(h * 0.52), Math.round(w * 0.28));
  ctx.textAlign = "left";
}

function drawHazardCurbCanvas(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = "#1f2937";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#eab308";
  const step = 32;
  for (let x = -h; x < w + h; x += step * 2) {
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + step, h);
    ctx.lineTo(x + step + h, 0);
    ctx.lineTo(x + h, 0);
    ctx.closePath();
    ctx.fill();
  }
}

export function buildShippingContainerRig(seed = 810): MacroRigHandle {
  const root = new THREE.Group();
  const dockGroup = new THREE.Group();
  root.add(dockGroup);

  // Horizontal right-to-left surgical cutaway slicing front corrugated wall open
  const localSlicePlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1.5);
  const worldSlicePlane = new THREE.Plane();
  const _matWorld = new THREE.Matrix4();

  // ------------------------------------------------------------------
  // 1. INSPECTION PLATFORM & TWIST-LOCK PADS (flush y = 0)
  // ------------------------------------------------------------------
  const platW = 1.38;
  const platH = 0.055;
  const platD = 0.66;
  const platMat = new THREE.MeshStandardMaterial({
    color: 0x262c36,
    roughness: 0.85,
    metalness: 0.14,
  });
  const platform = new THREE.Mesh(
    new THREE.BoxGeometry(platW, platH, platD),
    platMat
  );
  platform.position.set(0, platH * 0.5, 0);
  platform.receiveShadow = true;
  platform.castShadow = true;
  dockGroup.add(platform);

  const curbTex = getCachedPropTexture(
    "sc_hazard_curb",
    256,
    64,
    (ctx, w, h) => drawHazardCurbCanvas(ctx, w, h),
    { srgb: true, repeat: [2, 1] }
  );
  const curbStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(platW - 0.04, 0.042),
    new THREE.MeshStandardMaterial({ map: curbTex, roughness: 0.72 })
  );
  curbStrip.position.set(0, platH * 0.52, platD * 0.5 + 0.002);
  dockGroup.add(curbStrip);

  const cW = 1.18;
  const cH = 0.56;
  const cD = 0.5;
  const cBottomY = platH + 0.032; // twist-lock clearance pads
  const cTopY = cBottomY + cH;

  const padGeo = new THREE.BoxGeometry(0.085, 0.032, 0.085);
  const padMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.78,
    metalness: 0.4,
  });
  const twistPads = new THREE.InstancedMesh(padGeo, padMat, 4);
  const dummy = new THREE.Object3D();
  const cornerX = cW * 0.5 - 0.05;
  const cornerZ = cD * 0.5 - 0.05;
  const corners: readonly [number, number][] = [
    [-cornerX, -cornerZ],
    [cornerX, -cornerZ],
    [-cornerX, cornerZ],
    [cornerX, cornerZ],
  ];
  corners.forEach(([cx, cz], i) => {
    dummy.position.set(cx, platH + 0.016, cz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    twistPads.setMatrixAt(i, dummy.matrix);
  });
  twistPads.instanceMatrix.needsUpdate = true;
  dockGroup.add(twistPads);

  // ------------------------------------------------------------------
  // 2. CORRUGATED STEEL INTERMODAL CONTAINER
  // ------------------------------------------------------------------
  const steelShellMat = new THREE.MeshStandardMaterial({
    color: 0x1e4b6e,
    metalness: 0.58,
    roughness: 0.44,
  });
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x153650,
    metalness: 0.68,
    roughness: 0.38,
  });
  const interiorMat = new THREE.MeshStandardMaterial({
    color: 0x141923,
    roughness: 0.9,
    metalness: 0.12,
  });
  const cutRimMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.88,
    roughness: 0.24,
  });

  // Back, roof, floor, left & right structural panels
  const wallT = 0.022;
  const backWall = new THREE.Mesh(
    new THREE.BoxGeometry(cW, cH, wallT),
    steelShellMat
  );
  backWall.position.set(0, cBottomY + cH * 0.5, -cD * 0.5 + wallT * 0.5);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  dockGroup.add(backWall);

  const innerBack = new THREE.Mesh(
    new THREE.PlaneGeometry(cW - 0.08, cH - 0.06),
    interiorMat
  );
  innerBack.position.set(0, cBottomY + cH * 0.5, -cD * 0.5 + wallT + 0.002);
  dockGroup.add(innerBack);

  const floorWall = new THREE.Mesh(
    new THREE.BoxGeometry(cW, 0.026, cD),
    postMat
  );
  floorWall.position.set(0, cBottomY + 0.013, 0);
  floorWall.receiveShadow = true;
  dockGroup.add(floorWall);

  const roofWall = new THREE.Mesh(
    new THREE.BoxGeometry(cW, 0.026, cD),
    steelShellMat
  );
  roofWall.position.set(0, cTopY - 0.013, 0);
  roofWall.castShadow = true;
  dockGroup.add(roofWall);

  const leftWall = new THREE.Mesh(
    new THREE.BoxGeometry(wallT, cH, cD),
    steelShellMat
  );
  leftWall.position.set(-cW * 0.5 + wallT * 0.5, cBottomY + cH * 0.5, 0);
  leftWall.castShadow = true;
  dockGroup.add(leftWall);

  const rightWall = new THREE.Mesh(
    new THREE.BoxGeometry(wallT, cH, cD),
    steelShellMat
  );
  rightWall.position.set(cW * 0.5 - wallT * 0.5, cBottomY + cH * 0.5, 0);
  rightWall.castShadow = true;
  dockGroup.add(rightWall);

  // 4 forged corner posts
  for (const [cx, cz] of corners) {
    const post = new THREE.Mesh(
      new THREE.BoxGeometry(0.048, cH + 0.006, 0.048),
      postMat
    );
    post.position.set(
      Math.sign(cx) * (cW * 0.5 - 0.024),
      cBottomY + cH * 0.5,
      Math.sign(cz) * (cD * 0.5 - 0.024)
    );
    post.castShadow = true;
    dockGroup.add(post);
  }

  // Front top rail carrying dynamic brass stencil nameplate (always opaque & readable!)
  const frontTopRail = new THREE.Mesh(
    new THREE.BoxGeometry(cW, 0.068, 0.036),
    postMat
  );
  frontTopRail.position.set(0, cTopY - 0.034, cD * 0.5 - 0.018);
  dockGroup.add(frontTopRail);

  const nameplateMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.06,
    emissive: 0xffffff,
    emissiveIntensity: 0.16,
  });
  const nameplateMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.76, 0.056),
    nameplateMat
  );
  nameplateMesh.position.set(0, cTopY - 0.034, cD * 0.5 + 0.002);
  dockGroup.add(nameplateMesh);

  // Front bottom steel sill rail (stays opaque)
  const frontBotRail = new THREE.Mesh(
    new THREE.BoxGeometry(cW, 0.036, 0.032),
    postMat
  );
  frontBotRail.position.set(0, cBottomY + 0.018, cD * 0.5 - 0.016);
  dockGroup.add(frontBotRail);

  // Focal MeshPhysicalMaterial #1: glossy steel cargo door lock rods on right end face (+X)
  const lockRodMat = new THREE.MeshPhysicalMaterial({
    color: 0xd1d5db,
    metalness: 0.92,
    roughness: 0.18,
    clearcoat: 0.85,
  });
  for (let i = 0; i < 2; i++) {
    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.009, cH - 0.1, 8),
      lockRodMat
    );
    rod.position.set(cW * 0.5 + 0.01, cBottomY + cH * 0.5, -0.07 + i * 0.14);
    dockGroup.add(rod);
  }

  // Instanced corrugation ribs (back wall + roof)
  const ribBackGeo = new THREE.BoxGeometry(0.022, cH - 0.07, 0.016);
  const ribsBack = new THREE.InstancedMesh(ribBackGeo, steelShellMat, 16);
  for (let i = 0; i < 16; i++) {
    dummy.position.set(-0.5 + i * (1.0 / 15), cBottomY + cH * 0.5, -cD * 0.5 - 0.005);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    ribsBack.setMatrixAt(i, dummy.matrix);
  }
  ribsBack.instanceMatrix.needsUpdate = true;
  dockGroup.add(ribsBack);

  const ribRoofGeo = new THREE.BoxGeometry(0.022, 0.014, cD - 0.08);
  const ribsRoof = new THREE.InstancedMesh(ribRoofGeo, steelShellMat, 16);
  for (let i = 0; i < 16; i++) {
    dummy.position.set(-0.5 + i * (1.0 / 15), cTopY + 0.004, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    ribsRoof.setMatrixAt(i, dummy.matrix);
  }
  ribsRoof.instanceMatrix.needsUpdate = true;
  dockGroup.add(ribsRoof);

  // ------------------------------------------------------------------
  // 3. SURGICAL FRONT-WALL THREE.Plane CUTAWAY (wall + ribs + placard)
  // ------------------------------------------------------------------
  const frontClipMat = new THREE.MeshStandardMaterial({
    color: 0x1e4b6e,
    metalness: 0.58,
    roughness: 0.42,
    clippingPlanes: [worldSlicePlane],
    side: THREE.DoubleSide,
  });
  const placardClipMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.45,
    metalness: 0.12,
    clippingPlanes: [worldSlicePlane],
    side: THREE.DoubleSide,
  });

  const frontDoorGroup = new THREE.Group();
  dockGroup.add(frontDoorGroup);

  const frontWallH = cH - 0.104;
  const frontWallY = cBottomY + 0.036 + frontWallH * 0.5;
  const frontWall = new THREE.Mesh(
    new THREE.BoxGeometry(cW - 0.08, frontWallH, 0.018),
    frontClipMat
  );
  frontWall.position.set(0, frontWallY, cD * 0.5 - 0.012);
  frontWall.castShadow = true;
  frontDoorGroup.add(frontWall);

  const ribsFront = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.02, frontWallH - 0.02, 0.014),
    frontClipMat,
    16
  );
  for (let i = 0; i < 16; i++) {
    dummy.position.set(-0.48 + i * (0.96 / 15), frontWallY, cD * 0.5 + 0.002);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    ribsFront.setMatrixAt(i, dummy.matrix);
  }
  ribsFront.instanceMatrix.needsUpdate = true;
  frontDoorGroup.add(ribsFront);

  // Side stencil manifest placard mounted onto the clipped front wall
  const placard = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.34),
    placardClipMat
  );
  placard.position.set(-0.18, frontWallY, cD * 0.5 + 0.011);
  frontDoorGroup.add(placard);

  // Cutaway rim border frame shown when opened
  const trimFrame = new THREE.Group();
  const winW = cW - 0.08;
  const trimZ = cD * 0.5 - 0.006;
  const tfTop = new THREE.Mesh(new THREE.BoxGeometry(winW, 0.012, 0.026), cutRimMat);
  tfTop.position.set(0, cTopY - 0.068, trimZ);
  const tfBot = tfTop.clone();
  tfBot.position.set(0, cBottomY + 0.036, trimZ);
  const tfLeft = new THREE.Mesh(new THREE.BoxGeometry(0.012, frontWallH + 0.012, 0.026), cutRimMat);
  tfLeft.position.set(-winW * 0.5, frontWallY, trimZ);
  const tfRight = tfLeft.clone();
  tfRight.position.x = winW * 0.5;
  trimFrame.add(tfTop, tfBot, tfLeft, tfRight);
  trimFrame.visible = false;
  dockGroup.add(trimFrame);

  // ------------------------------------------------------------------
  // 4. INNER WOODEN PALLET (InstancedMesh: 11 slats/runners)
  // ------------------------------------------------------------------
  const palletY = cBottomY + 0.026;
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0xb58b57,
    roughness: 0.88,
    metalness: 0.02,
  });
  const palletSlats = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), woodMat, 11);
  let pIdx = 0;
  // 5 top deck slats
  for (let i = 0; i < 5; i++) {
    dummy.position.set(0, palletY + 0.044, -0.15 + i * 0.075);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(0.84, 0.014, 0.052);
    dummy.updateMatrix();
    palletSlats.setMatrixAt(pIdx++, dummy.matrix);
  }
  // 3 cross runner blocks
  for (let i = 0; i < 3; i++) {
    dummy.position.set(-0.34 + i * 0.34, palletY + 0.024, 0);
    dummy.scale.set(0.06, 0.028, 0.36);
    dummy.updateMatrix();
    palletSlats.setMatrixAt(pIdx++, dummy.matrix);
  }
  // 3 bottom boards
  for (let i = 0; i < 3; i++) {
    dummy.position.set(0, palletY + 0.005, -0.14 + i * 0.14);
    dummy.scale.set(0.84, 0.01, 0.06);
    dummy.updateMatrix();
    palletSlats.setMatrixAt(pIdx++, dummy.matrix);
  }
  palletSlats.instanceMatrix.needsUpdate = true;
  dockGroup.add(palletSlats);

  // ------------------------------------------------------------------
  // 5. STRATIFIED DYNAMIC COST BLOCKS (Factory, Freight, Tariff, Markup)
  // ------------------------------------------------------------------
  const stackBaseY = palletY + 0.052;
  const maxStackH = 0.39;
  const blockW = 0.78;
  const blockD = 0.32;

  const blockGroups: THREE.Group[] = [];
  const blockMeshes: THREE.Mesh[] = [];
  const blockMats: (THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial)[] = [];
  const labelMeshes: THREE.Mesh[] = [];
  const labelMats: THREE.MeshStandardMaterial[] = [];

  for (let i = 0; i < 4; i++) {
    const bg = new THREE.Group();
    dockGroup.add(bg);
    blockGroups.push(bg);

    // Focal MeshPhysicalMaterial #2 on top Retail Markup block for crisp premium sheen
    const mat =
      i === 3
        ? new THREE.MeshPhysicalMaterial({
            color: 0xf59e0b,
            roughness: 0.24,
            metalness: 0.25,
            clearcoat: 0.9,
            clearcoatRoughness: 0.18,
          })
        : new THREE.MeshStandardMaterial({
            color: 0x2563eb,
            roughness: 0.42,
            metalness: 0.18,
          });
    blockMats.push(mat);

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(blockW, 1, blockD), mat);
    mesh.castShadow = true;
    bg.add(mesh);
    blockMeshes.push(mesh);

    const lMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.38,
      metalness: 0.06,
    });
    labelMats.push(lMat);
    const lMesh = new THREE.Mesh(new THREE.PlaneGeometry(blockW - 0.04, 1), lMat);
    lMesh.position.z = blockD * 0.5 + 0.002;
    bg.add(lMesh);
    labelMeshes.push(lMesh);
  }

  // Right-side brass height gauge tick marks (InstancedMesh)
  const gaugeTicks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.036, 0.006, 0.012),
    cutRimMat,
    8
  );
  for (let i = 0; i < 8; i++) {
    dummy.position.set(0.45, stackBaseY + (i / 7) * maxStackH, 0.14);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(i === 0 || i === 7 ? 1.35 : 0.85, 1, 1);
    dummy.updateMatrix();
    gaugeTicks.setMatrixAt(i, dummy.matrix);
  }
  gaugeTicks.instanceMatrix.needsUpdate = true;
  dockGroup.add(gaugeTicks);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(0, 0.36, 0.06);
  root.add(focusAnchor);

  // ------------------------------------------------------------------
  // 6. CACHED DYNAMIC PROP STATE (zero per-frame canvas redraws)
  // ------------------------------------------------------------------
  let lastSlotKey = "";
  let currentBlocks: CostBlockSpec[] = deriveCostBlocks();

  const applyDynamicProps = (state: MacroRigUpdateState) => {
    const spec: DynamicPropSpec = {
      propTitle: state.propTitle,
      propMetric: state.propMetric ?? state.calloutMetric,
      propSublabel: state.propSublabel,
      propVariant: state.propVariant,
      propItems: state.propItems,
      accentColor: state.accentColor,
      seed,
    };
    const key = `${buildPropCacheKey("shipping_container", spec)}|r:${state.propRatio ?? "auto"}`;
    if (key === lastSlotKey) {
      return;
    }
    lastSlotKey = key;

    const accentHex = safeHex(state.accentColor, "#f59e0b");
    const vRaw = cleanPropText(state.propVariant || "", 20).toLowerCase();
    const hullColor =
      vRaw === "red" || vRaw === "crimson"
        ? 0x8f2626
        : vRaw === "green"
          ? 0x1f5a44
          : 0x1e4b6e;
    steelShellMat.color.setHex(hullColor);
    frontClipMat.color.setHex(hullColor);

    currentBlocks = deriveCostBlocks(state.propItems, spec.propMetric, state.propRatio, accentHex);

    // Top permanent brass stencil nameplate
    const plateTex = getCachedPropTexture(
      `sc_plate|${key}`,
      512,
      96,
      (ctx, w, h) => drawDynamicNameplateCanvas(ctx, w, h, spec),
      { srgb: true }
    );
    nameplateMat.map = plateTex;
    nameplateMat.emissiveMap = plateTex;
    nameplateMat.needsUpdate = true;

    // Clipped front manifest stencil placard
    const placardTex = getCachedPropTexture(
      `sc_plac|${key}`,
      256,
      256,
      (ctx, w, h) => drawDynamicPackageCanvas(ctx, w, h, spec),
      { srgb: true }
    );
    placardClipMat.map = placardTex;
    placardClipMat.needsUpdate = true;

    // Update each stratified cost block material & label texture
    for (let i = 0; i < 4; i++) {
      const hasBlock = i < currentBlocks.length;
      blockGroups[i].visible = hasBlock;
      if (!hasBlock) {
        continue;
      }
      const blk = currentBlocks[i];
      blockMats[i].color.set(blk.colorHex);
      blockMats[i].emissive.set(blk.highlight ? blk.colorHex : "#000000");

      const lblTex = getCachedPropTexture(
        `sc_blk_${i}|${key}`,
        256,
        64,
        (ctx, w, h) => drawCostBandCanvas(ctx, w, h, blk),
        { srgb: true }
      );
      labelMats[i].map = lblTex;
      labelMats[i].needsUpdate = true;
    }
  };

  const update = (state: MacroRigUpdateState) => {
    applyDynamicProps(state);

    const openK = easeIO(clamp(state.xray));
    const payoffK = easeIO(clamp(state.payoff));
    const mode = state.cutawayStyle ?? "cross_section";

    // Stack stratified cost blocks cleanly with crisp 0.006u seam gaps, guaranteed to sum to usableH
    const blockCount = Math.max(1, currentBlocks.length);
    const gap = 0.006;
    const usableH = maxStackH - gap * Math.max(0, blockCount - 1);
    const minH = blockCount <= 3 ? 0.072 : 0.056;
    const rawHeights = currentBlocks.map((b) => Math.max(minH, b.share * usableH));
    const rawSum = rawHeights.reduce((acc, v) => acc + v, 0);
    const scaleH = rawSum > 1e-5 ? usableH / rawSum : 1;
    let cursorY = stackBaseY;

    for (let i = 0; i < 4; i++) {
      const hasBlock = i < currentBlocks.length;
      blockGroups[i].visible = hasBlock;
      if (!hasBlock) {
        continue;
      }
      const blk = currentBlocks[i];
      const bh = rawHeights[i] * scaleH;
      const popZ = blk.highlight ? 0.042 * clamp(openK * 0.6 + payoffK * 0.6) : 0;

      blockGroups[i].position.set(0, cursorY + bh * 0.5, popZ);
      blockMeshes[i].scale.y = bh;
      labelMeshes[i].scale.y = bh * 0.88;
      blockMats[i].emissiveIntensity = blk.highlight
        ? 0.28 + 0.34 * payoffK + 0.1 * Math.sin(state.time * 4.5)
        : 0;

      cursorY += bh + gap;
    }

    // Cutaway modes on front corrugated wall + ribs + manifest placard
    if (mode === "cross_section") {
      // Slice horizontally from right to left across full front wall
      const sliceX = lerp(cW * 0.5 + 0.06, -cW * 0.5 + 0.02, openK);
      localSlicePlane.set(new THREE.Vector3(-1, 0, 0), sliceX);
      frontDoorGroup.position.set(0, 0, 0);
      frontDoorGroup.rotation.set(0, 0, 0);
      frontClipMat.transparent = false;
      frontClipMat.opacity = 1;
      frontClipMat.depthWrite = true;
      placardClipMat.transparent = false;
      placardClipMat.opacity = 1;
      placardClipMat.depthWrite = true;
      trimFrame.visible = openK > 0.04;
    } else if (mode === "exploded") {
      localSlicePlane.set(new THREE.Vector3(-1, 0, 0), 10);
      frontDoorGroup.position.set(-0.2 * openK, 0.015 * openK, 0.26 * openK);
      frontDoorGroup.rotation.set(0, -0.22 * openK, 0);
      frontClipMat.transparent = false;
      frontClipMat.opacity = 1;
      frontClipMat.depthWrite = true;
      placardClipMat.transparent = false;
      placardClipMat.opacity = 1;
      placardClipMat.depthWrite = true;
      trimFrame.visible = openK > 0.05;
    } else {
      localSlicePlane.set(new THREE.Vector3(-1, 0, 0), 10);
      frontDoorGroup.position.set(0, 0, 0);
      frontDoorGroup.rotation.set(0, 0, 0);
      frontClipMat.transparent = openK > 0.03;
      frontClipMat.opacity = lerp(1, 0.18, openK);
      frontClipMat.depthWrite = openK < 0.42;
      placardClipMat.transparent = openK > 0.03;
      placardClipMat.opacity = lerp(1, 0.22, openK);
      placardClipMat.depthWrite = openK < 0.42;
      trimFrame.visible = false;
    }

    root.updateWorldMatrix(true, false);
    _matWorld.copy(dockGroup.matrix).premultiply(root.matrixWorld);
    worldSlicePlane.copy(localSlicePlane).applyMatrix4(_matWorld);
  };

  return {
    id: "shipping_container",
    root,
    focusAnchor,
    heroHeight: 0.48,
    setProps: applyDynamicProps,
    update,
  };
}
