import * as THREE from "three";
import type { MacroRigHandle, MacroRigUpdateState } from "../macroRigs";
import {
  buildPropCacheKey,
  cleanPropText,
  deriveRatioFromItems,
  drawDynamicPackageCanvas,
  getCachedPropTexture,
  type DynamicPropSpec,
} from "../propCanvas";
import {
  clamp,
  createCanvasTex,
  createRoundedBoxGeometry,
  easeIO,
  lerp,
  mulberry32,
} from "../studioCore";

const VARIANT_BASE_HEX: Readonly<Record<string, string>> = {
  cereal: "#162d4c",
  chip_bag: "#18181b",
  detergent_jug: "#0f172a",
  ink_cartridge: "#09090b",
  default: "#162d4c",
};

function safeAccent(raw: string | undefined, fallback = "#FFE14D"): string {
  const s = cleanPropText(raw, 12);
  return /^#[0-9A-Fa-f]{6}$/.test(s) ? s : fallback;
}

function getCachedCartonFrontTex(spec: DynamicPropSpec): THREE.CanvasTexture {
  const key = buildPropCacheKey("pkg_front", spec);
  return getCachedPropTexture(key, 330, 512, (ctx, w, h) =>
    drawDynamicPackageCanvas(ctx, w, h, spec)
  );
}

function getCachedCartonSideTex(spec: DynamicPropSpec, seed: number): THREE.CanvasTexture {
  const key = buildPropCacheKey("pkg_side", spec);
  const variant = cleanPropText(spec.propVariant || "default", 24).toLowerCase();
  const baseHex = VARIANT_BASE_HEX[variant] ?? VARIANT_BASE_HEX.default;
  const rows = spec.propItems ?? [];
  return getCachedPropTexture(key, 170, 512, (ctx, w, h) => {
    const rng = mulberry32(seed);
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(14, 72, w - 28, 280);
    ctx.fillStyle = "#0f172a";
    ctx.font = "900 15px sans-serif";
    ctx.fillText("SPECIFICATIONS", 20, 98);
    ctx.fillRect(20, 108, w - 40, 5);
    ctx.font = "bold 11px sans-serif";
    let y = 132;
    for (let i = 0; i < 8; i++) {
      const item = rows[i];
      ctx.fillStyle = "#334155";
      const lbl = item ? cleanPropText(item.label, 12).toUpperCase() : `SPEC ${i + 1}`;
      ctx.fillText(lbl, 20, y);
      ctx.fillRect(20, y + 6, w - 40, 1.5);
      y += 26;
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(20, 388, w - 40, 86);
    ctx.fillStyle = "#111827";
    let bx = 30;
    while (bx < w - 30) {
      const bw = 2 + Math.floor(rng() * 4);
      ctx.fillRect(bx, 398, bw, 64);
      bx += bw + 2 + Math.floor(rng() * 3);
    }
  });
}

function makePaperGrainBump(seed: number): THREE.CanvasTexture {
  return createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 2400; i++) {
        const v = rng() < 0.5 ? 114 : 144;
        ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
        ctx.fillRect(rng() * w, rng() * h, 2, 2);
      }
    },
    false
  );
}

function makeFoilCrinkleBump(seed: number): THREE.CanvasTexture {
  return createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 480; i++) {
        const x = rng() * w;
        const y = rng() * h;
        const r = 10 + rng() * 34;
        const v = rng() < 0.5 ? 55 : 205;
        ctx.strokeStyle = `rgba(${v},${v},${v},0.36)`;
        ctx.lineWidth = 2 + rng() * 4;
        ctx.beginPath();
        ctx.moveTo(x - r, y - r * (rng() - 0.5));
        ctx.lineTo(x + r, y + r * (rng() - 0.5));
        ctx.stroke();
      }
    },
    false
  );
}

function getCachedCaliperPlaqueTex(
  topLabel: string,
  bottomLabel: string,
  bgHex: string,
  borderHex: string,
  textHex: string
): THREE.CanvasTexture {
  const safeTop = cleanPropText(topLabel, 14).toUpperCase();
  const safeBot = cleanPropText(bottomLabel, 12).toUpperCase();
  const key = `caliper|${safeTop}|${safeBot}|${bgHex}|${borderHex}|${textHex}`;
  return getCachedPropTexture(key, 256, 96, (ctx, w, h) => {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = borderHex;
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.textAlign = "center";
    ctx.fillStyle = borderHex;
    ctx.font = `bold ${safeTop.length > 10 ? 17 : 20}px sans-serif`;
    ctx.fillText(safeTop, w / 2, 32, w - 28);
    ctx.fillStyle = textHex;
    ctx.font = `900 ${safeBot.length > 8 ? 27 : 34}px sans-serif`;
    ctx.fillText(safeBot, w / 2, 74, w - 24);
    ctx.textAlign = "left";
  });
}

function derivePlaqueLabels(
  spec: DynamicPropSpec,
  fillRatio: number
): { oldTop: string; oldBot: string; nowTop: string; nowBot: string } {
  const items = spec.propItems ?? [];
  const pctFill = Math.round(fillRatio * 100);
  if (items.length >= 2) {
    const hiItem = items.find((it) => it.highlight) ?? items[items.length - 1];
    const baseItem = items.find((it) => it !== hiItem) ?? items[0];
    return {
      oldTop: cleanPropText(baseItem.label || "BASELINE", 14).toUpperCase(),
      oldBot: cleanPropText(baseItem.value || "100%", 12).toUpperCase(),
      nowTop: cleanPropText(hiItem.label || "ACTUAL", 14).toUpperCase(),
      nowBot: cleanPropText(hiItem.value || spec.propMetric || `${pctFill}%`, 12).toUpperCase(),
    };
  }
  const metric = cleanPropText(spec.propMetric, 12).toUpperCase();
  const sublabel = cleanPropText(spec.propSublabel, 12).toUpperCase();
  return {
    oldTop: sublabel ? "COMPARE" : "FULL FILL",
    oldBot: sublabel || "100%",
    nowTop: metric ? "ACTUAL" : "FILL LEVEL",
    nowBot: metric || `${pctFill}%`,
  };
}

function buildCrinkledFoilPouchGeometry(
  w: number,
  h: number,
  d: number,
  seed: number
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d, 16, 22, 8);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const rng = mulberry32(seed);
  // Deterministic soft pillow + crinkle facets
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);

    const ny = (y + h * 0.5) / h; // 0 bottom, 1 top
    const nx = x / (w * 0.5);
    const nz = z / (d * 0.5);

    // Pinch heat-sealed seams at top & bottom edges, belly bulge around ny=0.45
    const pinchTop = ny > 0.88 ? 1 - (ny - 0.88) / 0.12 * 0.82 : 1;
    const pinchBot = ny < 0.08 ? 0.55 + (ny / 0.08) * 0.45 : 1;
    const belly = 1 + Math.sin(ny * Math.PI) * 0.14 * (1 - Math.abs(nx) * 0.3);

    // Natural foil crinkle ridges
    const crinkle =
      Math.sin(nx * 9.5 + ny * 11.2) * 0.008 +
      Math.cos(nx * 15.0 - ny * 8.4) * 0.005 +
      (rng() - 0.5) * 0.004;

    x *= 0.96 + (1 - Math.abs(nz)) * 0.04;
    z = z * pinchTop * pinchBot * belly + Math.sign(nz || 1) * crinkle * Math.abs(nz);
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

export function buildShrinkPackageRig(seed = 303): MacroRigHandle {
  const root = new THREE.Group();
  const defaultSpec: DynamicPropSpec = {
    propTitle: "STANDARD PACK",
    propSublabel: "VOLUME CHECK",
    propMetric: "NET FILL",
    propVariant: "cereal",
    accentColor: "#FFE14D",
    seed,
  };
  let currentSlotKey = "";
  let fillRatio = 0.78;
  let maxSlump = clamp(1 - fillRatio, 0.05, 0.65);

  let lastPropTitle: string | undefined;
  let lastPropMetric: string | undefined;
  let lastCalloutMetric: string | undefined;
  let lastPropSublabel: string | undefined;
  let lastPropVariant: string | undefined;
  let lastAccentColor: string | undefined;
  let lastPropRatio: number | undefined;
  let lastPropItems: MacroRigUpdateState["propItems"];

  const frontTex = getCachedCartonFrontTex(defaultSpec);
  const sideTex = getCachedCartonSideTex(defaultSpec, seed + 11);
  const paperBump = makePaperGrainBump(seed + 19);
  const foilBump = makeFoilCrinkleBump(seed + 29);

  // World-space clipping plane slicing front carton window cleanly open!
  const localSlicePlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.5);
  const worldSlicePlane = new THREE.Plane();
  const _matWorld = new THREE.Matrix4();

  // Slightly shift carton left (-0.09) so right-side gold caliper & plaques stay centered inside X: 64..912!
  const pkgGroup = new THREE.Group();
  pkgGroup.position.set(-0.09, 0, 0);
  root.add(pkgGroup);

  const boxW = 0.62;
  const boxH = 0.96;
  const boxD = 0.25;

  const sideMat = new THREE.MeshStandardMaterial({
    map: sideTex,
    bumpMap: paperBump,
    bumpScale: 0.005,
    roughness: 0.58,
    metalness: 0.02,
  });
  const topBotMat = new THREE.MeshStandardMaterial({
    color: 0x162d4c,
    bumpMap: paperBump,
    bumpScale: 0.005,
    roughness: 0.58,
    metalness: 0.02,
  });
  const backMat = new THREE.MeshStandardMaterial({
    map: frontTex,
    bumpMap: paperBump,
    bumpScale: 0.005,
    roughness: 0.58,
    metalness: 0.02,
  });
  const kraftInnerMat = new THREE.MeshStandardMaterial({
    color: 0x26201a, // deep dark interior shadow so bright silver foil & gold caliper POP!
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const kraftEdgeMat = new THREE.MeshStandardMaterial({
    color: 0xb08a5d, // crisp cut cardboard thickness rim
    roughness: 0.78,
    metalness: 0.02,
  });

  // Solid back, sides, bottom & top shell (always opaque museum cross-section housing!)
  const wallThick = 0.014;
  const backWall = new THREE.Mesh(
    new THREE.BoxGeometry(boxW, boxH, wallThick),
    backMat
  );
  backWall.position.set(0, boxH * 0.5, -boxD * 0.5 + wallThick * 0.5);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  pkgGroup.add(backWall);

  // Dark kraft lining inside back wall
  const innerBack = new THREE.Mesh(
    new THREE.PlaneGeometry(boxW - 0.03, boxH - 0.03),
    kraftInnerMat
  );
  innerBack.position.set(0, boxH * 0.5, -boxD * 0.5 + wallThick + 0.002);
  pkgGroup.add(innerBack);

  const leftWall = new THREE.Mesh(
    new THREE.BoxGeometry(wallThick, boxH, boxD),
    sideMat
  );
  leftWall.position.set(-boxW * 0.5 + wallThick * 0.5, boxH * 0.5, 0);
  leftWall.castShadow = true;
  leftWall.receiveShadow = true;
  pkgGroup.add(leftWall);

  const rightWall = new THREE.Mesh(
    new THREE.BoxGeometry(wallThick, boxH, boxD),
    sideMat
  );
  rightWall.position.set(boxW * 0.5 - wallThick * 0.5, boxH * 0.5, 0);
  rightWall.castShadow = true;
  rightWall.receiveShadow = true;
  pkgGroup.add(rightWall);

  const bottomWall = new THREE.Mesh(
    new THREE.BoxGeometry(boxW, wallThick, boxD),
    topBotMat
  );
  bottomWall.position.set(0, wallThick * 0.5, 0);
  bottomWall.receiveShadow = true;
  pkgGroup.add(bottomWall);

  const topWall = new THREE.Mesh(
    new THREE.BoxGeometry(boxW, wallThick, boxD),
    topBotMat
  );
  topWall.position.set(0, boxH - wallThick * 0.5, 0);
  topWall.castShadow = true;
  pkgGroup.add(topWall);

  // Subtle top cardboard flap seam crease detail
  const seamStrip = new THREE.Mesh(
    new THREE.BoxGeometry(boxW - 0.02, 0.005, 0.012),
    new THREE.MeshStandardMaterial({ color: 0x0e1c30, roughness: 0.72 })
  );
  seamStrip.position.set(0, boxH + 0.001, 0);
  pkgGroup.add(seamStrip);

  // ---------- FRONT CUTAWAY FACE PANEL (clips clean window OR slides out!) ----------
  // Keep top header strip & bottom metric badge opaque in cross_section
  // while the middle front face clips open cleanly like a surgical window!
  const frontClipMat = new THREE.MeshStandardMaterial({
    map: frontTex,
    bumpMap: paperBump,
    bumpScale: 0.005,
    roughness: 0.52,
    metalness: 0.02,
    clippingPlanes: [worldSlicePlane],
    side: THREE.DoubleSide,
  });

  const frontDoorGroup = new THREE.Group();
  pkgGroup.add(frontDoorGroup);

  const frontFace = new THREE.Mesh(
    new THREE.BoxGeometry(boxW, boxH, wallThick),
    frontClipMat
  );
  frontFace.position.set(0, boxH * 0.5, boxD * 0.5 - wallThick * 0.5);
  frontFace.castShadow = true;
  frontFace.receiveShadow = true;
  frontDoorGroup.add(frontFace);

  // Surgical window lower header + bottom weight frame (stays opaque during cross_section!)
  const winTopY = boxH - 0.168;
  const winBotY = 0.182;
  const winH = winTopY - winBotY;

  const keepHeaderMat = new THREE.MeshStandardMaterial({
    map: frontTex,
    roughness: 0.55,
  });
  const keepHeader = new THREE.Mesh(
    new THREE.PlaneGeometry(boxW - 0.02, boxH - winTopY),
    keepHeaderMat
  );
  // Crop UVs to top header strip matching drawDynamicPackageCanvas (y: 0..0.175)
  const hdrUv = keepHeader.geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < hdrUv.count; i++) {
    hdrUv.setY(i, hdrUv.getY(i) === 1 ? 1.0 : 0.825);
  }
  keepHeader.position.set(0, boxH - (boxH - winTopY) * 0.5, boxD * 0.5 + 0.002);
  pkgGroup.add(keepHeader);

  const keepBottomMat = new THREE.MeshStandardMaterial({
    map: frontTex,
    roughness: 0.55,
  });
  const keepBottom = new THREE.Mesh(
    new THREE.PlaneGeometry(boxW - 0.02, winBotY),
    keepBottomMat
  );
  // Crop UVs to bottom badge pill matching drawDynamicPackageCanvas (y: 0.81..1.0)
  const botUv = keepBottom.geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < botUv.count; i++) {
    botUv.setY(i, botUv.getY(i) === 1 ? 0.19 : 0.0);
  }
  keepBottom.position.set(0, winBotY * 0.5, boxD * 0.5 + 0.002);
  pkgGroup.add(keepBottom);

  // Machined kraft-cardboard cut window rim frame selling crisp physical wall thickness!
  const trimFrame = new THREE.Group();
  const trimZ = boxD * 0.5 - wallThick * 0.4;
  const tTop = new THREE.Mesh(new THREE.BoxGeometry(boxW - 0.01, 0.014, 0.022), kraftEdgeMat);
  tTop.position.set(0, winTopY, trimZ);
  const tBot = tTop.clone();
  tBot.position.set(0, winBotY, trimZ);
  const tLeft = new THREE.Mesh(new THREE.BoxGeometry(0.014, winH + 0.014, 0.022), kraftEdgeMat);
  tLeft.position.set(-boxW * 0.5 + 0.012, (winTopY + winBotY) * 0.5, trimZ);
  const tRight = tLeft.clone();
  tRight.position.set(boxW * 0.5 - 0.012, (winTopY + winBotY) * 0.5, trimZ);
  trimFrame.add(tTop, tBot, tLeft, tRight);
  trimFrame.visible = false;
  pkgGroup.add(trimFrame);

  // ---------- INNER CRINKLY METALLIC SILVER FOIL POUCH ----------
  const pouchH = 0.78;
  const pouchGeo = buildCrinkledFoilPouchGeometry(0.51, pouchH, 0.17, seed + 55);
  const foilMat = new THREE.MeshPhysicalMaterial({
    color: 0xbac3ce,
    bumpMap: foilBump,
    bumpScale: 0.018,
    metalness: 0.86,
    roughness: 0.34,
    clearcoat: 0.35,
    clearcoatRoughness: 0.32,
  });
  const pouch = new THREE.Mesh(pouchGeo, foilMat);
  pouch.position.set(0, 0.02 + pouchH * 0.5, 0);
  pouch.castShadow = true;
  pouch.receiveShadow = true;
  pkgGroup.add(pouch);

  // Heat-sealed crimped top fin strip attached to pouch top edge!
  const crimpMat = new THREE.MeshStandardMaterial({
    color: 0xd0d7e0,
    bumpMap: foilBump,
    bumpScale: 0.012,
    metalness: 0.9,
    roughness: 0.3,
  });
  const topCrimp = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.026, 0.018), crimpMat);
  topCrimp.position.set(0, 0.02 + pouchH, 0);
  pkgGroup.add(topCrimp);

  // Subtle dark-tinted upper void backing cue line marking empty headroom (NO giant blurry red cube!)
  const voidStripeMat = new THREE.MeshBasicMaterial({
    color: 0xdc2626,
    transparent: true,
    opacity: 0.22,
  });
  const voidStripe = new THREE.Mesh(
    new THREE.PlaneGeometry(0.56, 0.20),
    voidStripeMat
  );
  voidStripe.position.set(0, 0.72, -0.095);
  voidStripe.visible = false;
  pkgGroup.add(voidStripe);

  // ---------- CRISP GOLD 3D CALIPER INDICATOR BARS + TICK HASH MARKS ----------
  const caliperGroup = new THREE.Group();
  pkgGroup.add(caliperGroup);

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xf4c430,
    emissive: 0xb45309,
    emissiveIntensity: 0.22,
    metalness: 0.85,
    roughness: 0.24,
  });
  const redCaliperMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0x991b1b,
    emissiveIntensity: 0.32,
    metalness: 0.55,
    roughness: 0.32,
  });

  // Vertical machined gold spine along right exterior flank (inside safe margin!)
  const railX = boxW * 0.5 + 0.048;
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.78, 0.014), goldMat);
  spine.position.set(railX, 0.43, boxD * 0.5 + 0.01);
  caliperGroup.add(spine);

  // 11 instanced horizontal graduation tick marks along gold caliper spine
  const tickGeo = new THREE.BoxGeometry(0.036, 0.006, 0.014);
  const ticks = new THREE.InstancedMesh(tickGeo, goldMat, 11);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 11; i++) {
    const ty = 0.06 + i * 0.074;
    const isMajor = i % 5 === 0;
    dummy.position.set(railX - (isMajor ? 0.014 : 0.008), ty, boxD * 0.5 + 0.01);
    dummy.scale.set(isMajor ? 1.25 : 0.72, 1, 1);
    dummy.updateMatrix();
    ticks.setMatrixAt(i, dummy.matrix);
  }
  ticks.instanceMatrix.needsUpdate = true;
  caliperGroup.add(ticks);

  // Fixed upper gold jaw marking baseline fill (y = 0.80)
  const oldFillY = 0.80;
  const oldJawGroup = new THREE.Group();
  oldJawGroup.position.set(0, oldFillY, boxD * 0.5 + 0.012);
  caliperGroup.add(oldJawGroup);

  const oldLine = new THREE.Mesh(
    new THREE.BoxGeometry(boxW + 0.09, 0.011, 0.011),
    goldMat
  );
  oldLine.position.set(0.01, 0, 0);
  oldJawGroup.add(oldLine);

  const initialLabels = derivePlaqueLabels(defaultSpec, fillRatio);
  const oldPlaqueMat = new THREE.MeshStandardMaterial({
    map: getCachedCaliperPlaqueTex(
      initialLabels.oldTop,
      initialLabels.oldBot,
      "#141923",
      "#ffe14d",
      "#ffffff"
    ),
    roughness: 0.4,
    metalness: 0.25,
  });
  const oldPlaque = new THREE.Mesh(
    createRoundedBoxGeometry(0.24, 0.09, 0.014, 0.008, 0.002),
    oldPlaqueMat
  );
  oldPlaque.position.set(railX + 0.13, 0.004, 0.004);
  oldJawGroup.add(oldPlaque);

  // Sliding lower crimson-amber jaw tracking ACTUAL slumped foil pouch top!
  const nowJawGroup = new THREE.Group();
  nowJawGroup.position.set(0, 0.63, boxD * 0.5 + 0.016);
  caliperGroup.add(nowJawGroup);

  const nowLine = new THREE.Mesh(
    new THREE.BoxGeometry(boxW + 0.09, 0.012, 0.012),
    redCaliperMat
  );
  nowLine.position.set(0.01, 0, 0);
  nowJawGroup.add(nowLine);

  const nowPlaqueMat = new THREE.MeshStandardMaterial({
    map: getCachedCaliperPlaqueTex(
      initialLabels.nowTop,
      initialLabels.nowBot,
      "#291014",
      "#ef4444",
      "#ffffff"
    ),
    roughness: 0.4,
    metalness: 0.25,
  });
  const nowPlaque = new THREE.Mesh(
    createRoundedBoxGeometry(0.24, 0.09, 0.014, 0.008, 0.002),
    nowPlaqueMat
  );
  nowPlaque.position.set(railX + 0.13, -0.004, 0.004);
  nowJawGroup.add(nowPlaque);

  // Vertical red dimension gap bar bridging baseline -> actual fill
  const gapBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.018, 0.18, 0.014),
    redCaliperMat
  );
  gapBar.position.set(railX, 0.71, boxD * 0.5 + 0.016);
  caliperGroup.add(gapBar);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(0.02, 0.56, 0.06);
  root.add(focusAnchor);

  const setProps = (state: MacroRigUpdateState) => {
    lastPropTitle = state.propTitle;
    lastPropMetric = state.propMetric;
    lastCalloutMetric = state.calloutMetric;
    lastPropSublabel = state.propSublabel;
    lastPropVariant = state.propVariant;
    lastAccentColor = state.accentColor;
    lastPropRatio = state.propRatio;
    lastPropItems = state.propItems;

    const accent = safeAccent(state.accentColor, "#FFE14D");
    const metric = state.propMetric ?? state.calloutMetric;
    const rawRatio =
      state.propRatio ?? deriveRatioFromItems(state.propItems, metric, 0.78);
    fillRatio = clamp(rawRatio, 0.2, 0.95);
    maxSlump = clamp(1 - fillRatio, 0.05, 0.65);

    const nextSpec: DynamicPropSpec = {
      propTitle: state.propTitle,
      propMetric: metric,
      propSublabel: state.propSublabel,
      propVariant: state.propVariant,
      propItems: state.propItems,
      accentColor: accent,
      seed,
    };
    const slotKey = `${buildPropCacheKey("shrink_pkg_slot", nextSpec)}|${fillRatio.toFixed(3)}`;
    if (slotKey === currentSlotKey) {
      return;
    }
    currentSlotKey = slotKey;

    const nextFront = getCachedCartonFrontTex(nextSpec);
    const nextSide = getCachedCartonSideTex(nextSpec, seed + 11);
    frontClipMat.map = nextFront;
    backMat.map = nextFront;
    keepHeaderMat.map = nextFront;
    keepBottomMat.map = nextFront;
    sideMat.map = nextSide;

    const variant = cleanPropText(nextSpec.propVariant || "default", 24).toLowerCase();
    topBotMat.color.set(VARIANT_BASE_HEX[variant] ?? VARIANT_BASE_HEX.default);

    const labels = derivePlaqueLabels(nextSpec, fillRatio);
    oldPlaqueMat.map = getCachedCaliperPlaqueTex(
      labels.oldTop,
      labels.oldBot,
      "#141923",
      accent,
      "#ffffff"
    );
    nowPlaqueMat.map = getCachedCaliperPlaqueTex(
      labels.nowTop,
      labels.nowBot,
      "#291014",
      "#ef4444",
      "#ffffff"
    );
  };

  const update = (state: MacroRigUpdateState) => {
    const {
      time,
      beat,
      xray,
      cutawayStyle = "cross_section",
    } = state;

    if (
      state.propTitle !== lastPropTitle ||
      state.propMetric !== lastPropMetric ||
      state.calloutMetric !== lastCalloutMetric ||
      state.propSublabel !== lastPropSublabel ||
      state.propVariant !== lastPropVariant ||
      state.accentColor !== lastAccentColor ||
      state.propRatio !== lastPropRatio ||
      state.propItems !== lastPropItems
    ) {
      setProps(state);
    }

    const xk = clamp(xray);
    const openK = easeIO(xk);

    // Physical foil pouch slumps dynamically based on propRatio / deriveRatioFromItems
    const shrink =
      beat === "establishing"
        ? 0.0
        : beat === "xray"
          ? easeIO(clamp(xk * 1.1)) * maxSlump
          : beat === "aftermath"
            ? maxSlump
            : maxSlump + Math.sin(time * 2.0) * 0.008;

    const fillScaleY = clamp(1 - shrink, 0.35, 1.0);
    const widenX = 1 + shrink * 0.09; // settles wider at base realistically!
    pouch.scale.set(widenX, fillScaleY, 1 + shrink * 0.08);
    pouch.position.y = 0.02 + pouchH * 0.5 * fillScaleY;

    const currentTopY = 0.02 + pouchH * fillScaleY;
    topCrimp.position.y = currentTopY;
    topCrimp.scale.x = widenX;

    // Track moving lower caliper jaw & dead-air gap bar smoothly without plaque collision
    caliperGroup.visible = beat !== "establishing" && openK > 0.08;
    nowJawGroup.position.y = currentTopY;
    nowPlaque.position.y = Math.min(-0.004, oldFillY - 0.10 - currentTopY);
    const gapH = Math.max(0.008, oldFillY - currentTopY);
    gapBar.visible = gapH > 0.02;
    gapBar.scale.y = gapH / 0.18;
    gapBar.position.y = currentTopY + gapH * 0.5;

    // Subtle dark headroom indicator strip behind empty space
    voidStripe.visible = caliperGroup.visible && gapH > 0.03;
    voidStripe.position.y = currentTopY + gapH * 0.5;
    voidStripe.scale.y = Math.max(0.1, gapH / 0.20);
    voidStripeMat.opacity = clamp(openK * 0.22) + 0.04 * Math.sin(time * 5.0);

    // ---- Cutaway front panel modes ----
    const isClip = cutawayStyle === "cross_section";
    const isExploded = cutawayStyle === "exploded";
    const isGhost = cutawayStyle === "xray_shell";

    if (isClip) {
      // Slice smoothly downward from top window lip down to bottom Net Wt. pill!
      const sliceY = lerp(boxH + 0.05, winBotY, openK);
      localSlicePlane.set(new THREE.Vector3(0, -1, 0), sliceY);
      frontDoorGroup.position.set(0, 0, 0);
      frontDoorGroup.rotation.set(0, 0, 0);
      frontClipMat.transparent = false;
      frontClipMat.opacity = 1;
      frontClipMat.depthWrite = true;
      keepHeader.visible = openK > 0.02;
      keepBottom.visible = openK > 0.02;
      trimFrame.visible = openK > 0.06;
    } else if (isExploded) {
      localSlicePlane.set(new THREE.Vector3(0, -1, 0), 10);
      frontDoorGroup.position.set(-0.24 * openK, 0.02 * openK, 0.20 * openK);
      frontDoorGroup.rotation.set(0, -0.35 * openK, 0);
      frontClipMat.transparent = false;
      frontClipMat.opacity = 1;
      frontClipMat.depthWrite = true;
      keepHeader.visible = false;
      keepBottom.visible = false;
      trimFrame.visible = openK > 0.06;
    } else if (isGhost) {
      localSlicePlane.set(new THREE.Vector3(0, -1, 0), 10);
      frontDoorGroup.position.set(0, 0, 0);
      frontDoorGroup.rotation.set(0, 0, 0);
      frontClipMat.transparent = openK > 0.03;
      frontClipMat.opacity = lerp(1, 0.22, openK);
      frontClipMat.depthWrite = openK < 0.42;
      keepHeader.visible = openK > 0.05;
      keepBottom.visible = openK > 0.05;
      trimFrame.visible = false;
    }

    root.updateWorldMatrix(true, false);
    _matWorld.copy(pkgGroup.matrix).premultiply(root.matrixWorld);
    worldSlicePlane.copy(localSlicePlane).applyMatrix4(_matWorld);
  };

  return {
    id: "shrink_package",
    root,
    focusAnchor,
    heroHeight: 0.54,
    setProps,
    update,
  };
}
