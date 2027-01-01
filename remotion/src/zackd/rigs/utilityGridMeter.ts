import * as THREE from "three";
import type { MacroRigHandle, MacroRigUpdateState } from "../macroRigs";
import {
  buildPropCacheKey,
  cleanPropText,
  deriveRatioFromItems,
  drawDynamicScreenCanvas,
  drawDynamicTickerCanvas,
  getCachedPropTexture,
} from "../propCanvas";
import { clamp, easeIO, lerp, mulberry32 } from "../studioCore";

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

function makeSpurGearGeo(
  innerR: number,
  outerR: number,
  teeth: number,
  depth: number
): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2;
    const a1 = ((i + 0.22) / teeth) * Math.PI * 2;
    const a2 = ((i + 0.56) / teeth) * Math.PI * 2;
    const a3 = ((i + 0.78) / teeth) * Math.PI * 2;
    const p0x = Math.cos(a0) * innerR;
    const p0y = Math.sin(a0) * innerR;
    if (i === 0) s.moveTo(p0x, p0y);
    else s.lineTo(p0x, p0y);
    s.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
    s.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    s.lineTo(Math.cos(a3) * innerR, Math.sin(a3) * innerR);
  }
  s.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR * 0.34, 0, Math.PI * 2, true);
  s.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: false,
    curveSegments: 2,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

function safeHex(raw: string | undefined, fallback: string): string {
  return raw && /^#[0-9A-Fa-f]{6}$/.test(raw) ? raw : fallback;
}

function drawRegisterDialPlate(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  metric: string,
  sublabel: string
): void {
  ctx.fillStyle = "#161d26";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#d9a646";
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  const digits = metric.replace(/[^0-9]/g, "").padStart(5, "0").slice(-5);
  const cellW = (w - 32) / 5;
  for (let i = 0; i < 5; i++) {
    const x = 16 + i * cellW;
    ctx.fillStyle = i === 4 ? "#7f1d1d" : "#0a0f16";
    ctx.fillRect(x + 2, 14, cellW - 4, h * 0.52);
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 2, 14, cellW - 4, h * 0.52);
    ctx.fillStyle = "#f8fafc";
    ctx.font = `900 ${Math.round(h * 0.38)}px monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(digits[i], x + cellW * 0.5, 14 + h * 0.27);
  }
  ctx.fillStyle = "#eab308";
  ctx.font = `700 ${Math.round(h * 0.16)}px monospace`;
  ctx.textAlign = "center";
  ctx.fillText(cleanPropText(sublabel || "KWH METER", 20).toUpperCase(), w * 0.5, h * 0.83);
}

export function buildUtilityGridMeterRig(seed = 850): MacroRigHandle {
  const root = new THREE.Group();
  root.name = "utility_grid_meter";

  const rng = mulberry32(seed + 13);
  const GLASS_R = 0.285;
  const BAR_COUNT = 8;

  // Clip plane cuts open the +X side of the curved smoked-glass upper dome
  const localClipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), GLASS_R + 0.09);
  const worldClipPlane = localClipPlane.clone();
  const normalMatrix = new THREE.Matrix3();

  // Cached procedural anodized / concrete grain bump (zero per-frame redraws)
  const metalBump = getCachedPropTexture(
    `utility_metal_bump|${seed}`,
    128,
    128,
    (ctx, w, h) => {
      const r = mulberry32(seed + 7);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 380; i++) {
        const v = r() < 0.5 ? 112 : 148;
        ctx.fillStyle = `rgba(${v},${v},${v},0.32)`;
        ctx.fillRect(0, r() * h, w, 1);
      }
    },
    { srgb: false }
  );

  const concreteBump = getCachedPropTexture(
    `utility_pad_bump|${seed}`,
    128,
    128,
    (ctx, w, h) => {
      const r = mulberry32(seed + 23);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 420; i++) {
        const v = r() < 0.5 ? 96 : 162;
        ctx.fillStyle = `rgba(${v},${v},${v},0.28)`;
        ctx.fillRect(r() * w, r() * h, 2, 2);
      }
    },
    { srgb: false, repeat: [2, 2] }
  );

  const padMat = new THREE.MeshStandardMaterial({
    color: 0x202630,
    bumpMap: concreteBump,
    bumpScale: 0.01,
    metalness: 0.14,
    roughness: 0.84,
  });

  const casingMat = new THREE.MeshStandardMaterial({
    color: 0x2c3645,
    bumpMap: metalBump,
    bumpScale: 0.008,
    metalness: 0.72,
    roughness: 0.36,
  });

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x9aa8ba,
    metalness: 0.88,
    roughness: 0.28,
  });

  const darkCoreMat = new THREE.MeshStandardMaterial({
    color: 0x0e141e,
    metalness: 0.32,
    roughness: 0.78,
  });

  const copperCoilMat = new THREE.MeshStandardMaterial({
    color: 0xd96b27,
    emissive: 0xff6b1a,
    emissiveIntensity: 0.42,
    metalness: 0.86,
    roughness: 0.26,
  });

  const copperWireMat = new THREE.MeshStandardMaterial({
    color: 0xb8521c,
    metalness: 0.9,
    roughness: 0.3,
  });

  const rotorAlumMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.9,
    roughness: 0.24,
  });

  const rotorMarkMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 0.35,
    metalness: 0.15,
    roughness: 0.52,
  });

  // Focal MeshPhysicalMaterial #1: brass register gear train & utility collar hardware
  const brassMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9a646,
    metalness: 0.92,
    roughness: 0.24,
    clearcoat: 0.45,
    clearcoatRoughness: 0.22,
  });

  // Focal MeshPhysicalMaterial #2: curved smoked-glass upper meter dome sliced by THREE.Plane
  const glassDomeMat = new THREE.MeshPhysicalMaterial({
    color: 0x6ca8c8,
    metalness: 0.08,
    roughness: 0.14,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
  });

  const glassRingMat = new THREE.MeshStandardMaterial({
    color: 0x93d4f5,
    metalness: 0.25,
    roughness: 0.18,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    clippingPlanes: [worldClipPlane],
  });

  const dialPlateMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.22,
    roughness: 0.65,
    metalness: 0.1,
  });

  const screenMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.62,
    roughness: 0.86,
    metalness: 0.0,
  });

  const barMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.3,
    metalness: 0.28,
  });

  const pulsePipMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.85,
    roughness: 0.3,
    metalness: 0.1,
  });

  // --- Grounded substation / wall-plinth base flush at y = 0 ---
  const subPad = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 0.056, 0.80),
    padMat
  );
  subPad.position.set(0, 0.028, 0);
  subPad.castShadow = true;
  subPad.receiveShadow = true;
  root.add(subPad);

  const plinthDeck = new THREE.Mesh(
    makeBevelBox(1.06, 0.064, 0.70, 0.024, 0.008),
    casingMat
  );
  plinthDeck.position.set(0, 0.088, 0);
  plinthDeck.castShadow = true;
  plinthDeck.receiveShadow = true;
  root.add(plinthDeck);

  // 4 instanced hex anchor bolts securing plinth pad
  const dummy = new THREE.Object3D();
  const boltGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.022, 6);
  const anchorBolts = new THREE.InstancedMesh(boltGeo, brassMat, 4);
  const boltCoords: readonly [number, number][] = [
    [-0.53, 0.34],
    [0.53, 0.34],
    [-0.53, -0.34],
    [0.53, -0.34],
  ];
  for (let i = 0; i < 4; i++) {
    dummy.position.set(boltCoords[i][0], 0.062, boltCoords[i][1]);
    dummy.rotation.set(0, 0.3, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    anchorBolts.setMatrixAt(i, dummy.matrix);
  }
  anchorBolts.instanceMatrix.needsUpdate = true;
  root.add(anchorBolts);

  // --- Industrial wall-mount backplate & feeder conduits ---
  const wallMount = new THREE.Mesh(
    makeBevelBox(0.66, 0.78, 0.092, 0.028, 0.008),
    casingMat
  );
  wallMount.position.set(0, 0.51, -0.26);
  wallMount.castShadow = true;
  wallMount.receiveShadow = true;
  root.add(wallMount);

  const coolingFinGeo = new THREE.BoxGeometry(0.56, 0.016, 0.026);
  const coolingFins = new THREE.InstancedMesh(coolingFinGeo, steelMat, 6);
  for (let i = 0; i < 6; i++) {
    dummy.position.set(0, 0.28 + i * 0.095, -0.315);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    coolingFins.setMatrixAt(i, dummy.matrix);
  }
  coolingFins.instanceMatrix.needsUpdate = true;
  root.add(coolingFins);

  // Dual steel feeder conduits with brass compression glands
  const conduitGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.42, 10);
  const glandGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.034, 8);
  for (const cx of [-0.23, 0.23] as const) {
    const pipe = new THREE.Mesh(conduitGeo, steelMat);
    pipe.position.set(cx, 0.33, -0.175);
    pipe.castShadow = true;
    root.add(pipe);

    const lowerGland = new THREE.Mesh(glandGeo, brassMat);
    lowerGland.position.set(cx, 0.136, -0.175);
    root.add(lowerGland);

    const upperGland = new THREE.Mesh(glandGeo, brassMat);
    upperGland.position.set(cx, 0.54, -0.175);
    root.add(upperGland);
  }

  // --- Lower cast-aluminum meter socket base ---
  const socketBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.305, 0.318, 0.19, 16),
    casingMat
  );
  socketBase.position.set(0, 0.215, 0);
  socketBase.castShadow = true;
  socketBase.receiveShadow = true;
  root.add(socketBase);

  const socketCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.295, 0.014, 6, 16),
    brassMat
  );
  socketCollar.rotation.x = Math.PI / 2;
  socketCollar.position.set(0, 0.31, 0);
  root.add(socketCollar);

  // Small LED pulse status pip & utility tamper seal on lower socket rim
  const pulsePip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, 0.016, 8),
    pulsePipMat
  );
  pulsePip.rotation.x = Math.PI / 2;
  pulsePip.position.set(0.08, 0.22, 0.31);
  root.add(pulsePip);

  const sealPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.044, 0.056, 0.014),
    brassMat
  );
  sealPlate.position.set(-0.085, 0.22, 0.312);
  root.add(sealPlate);

  // --- Internal Exposed Mechanism (copper load coils, spinning aluminum rotor disc, brass gear train) ---
  const innerDeck = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.38, 0.032),
    darkCoreMat
  );
  innerDeck.position.set(0, 0.495, -0.155);
  root.add(innerDeck);

  // Dual glowing copper load coils (voltage + current coils) + wound wire rings + busbars
  const coilCoreGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.135, 12);
  const coilWrapGeo = new THREE.TorusGeometry(0.054, 0.01, 6, 12);
  const busBarGeo = new THREE.BoxGeometry(0.026, 0.13, 0.018);
  for (const cx of [-0.105, 0.105] as const) {
    const core = new THREE.Mesh(coilCoreGeo, copperCoilMat);
    core.position.set(cx, 0.395, -0.02);
    core.castShadow = true;
    root.add(core);

    for (const wy of [0.355, 0.395, 0.435] as const) {
      const wrap = new THREE.Mesh(coilWrapGeo, copperWireMat);
      wrap.rotation.x = Math.PI / 2;
      wrap.position.set(cx, wy, -0.02);
      root.add(wrap);
    }

    const bar = new THREE.Mesh(busBarGeo, copperCoilMat);
    bar.position.set(cx, 0.31, -0.03);
    root.add(bar);
  }

  // Spinning aluminum induction rotor disc + painted notch tab + spindle shaft
  const rotorGroup = new THREE.Group();
  rotorGroup.position.set(0, 0.505, 0.025);
  root.add(rotorGroup);

  const rotorDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.148, 0.148, 0.014, 16),
    rotorAlumMat
  );
  rotorDisc.castShadow = true;
  rotorDisc.receiveShadow = true;
  rotorGroup.add(rotorDisc);

  const rotorHub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.03, 0.03, 10),
    brassMat
  );
  rotorGroup.add(rotorHub);

  // High-contrast index tab so rotation reads clearly at 30fps
  const rotorTab = new THREE.Mesh(
    new THREE.BoxGeometry(0.032, 0.018, 0.056),
    rotorMarkMat
  );
  rotorTab.position.set(0, 0.002, 0.106);
  rotorGroup.add(rotorTab);

  const spindle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.01, 0.01, 0.25, 8),
    steelMat
  );
  spindle.position.set(0, 0.525, 0.025);
  root.add(spindle);

  // C-slot brake magnet yoke straddling the left rotor rim without clipping
  const yokeTop = new THREE.Mesh(
    new THREE.BoxGeometry(0.068, 0.02, 0.068),
    darkCoreMat
  );
  yokeTop.position.set(-0.142, 0.534, 0.025);
  const yokeBot = new THREE.Mesh(
    new THREE.BoxGeometry(0.068, 0.02, 0.068),
    darkCoreMat
  );
  yokeBot.position.set(-0.142, 0.476, 0.025);
  const yokeBack = new THREE.Mesh(
    new THREE.BoxGeometry(0.02, 0.078, 0.068),
    darkCoreMat
  );
  yokeBack.position.set(-0.168, 0.505, 0.025);
  root.add(yokeTop, yokeBot, yokeBack);

  // Brass register gear train & kWh dial plate behind upper gears
  const dialPlate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.24, 0.072),
    dialPlateMat
  );
  dialPlate.position.set(0, 0.628, -0.136);
  root.add(dialPlate);

  const gearCenter = new THREE.Mesh(
    makeSpurGearGeo(0.052, 0.068, 12, 0.028),
    brassMat
  );
  gearCenter.position.set(0.0, 0.62, 0.018);
  gearCenter.castShadow = true;
  root.add(gearCenter);

  const gearRight = new THREE.Mesh(
    makeSpurGearGeo(0.038, 0.052, 9, 0.028),
    brassMat
  );
  gearRight.position.set(0.098, 0.652, 0.032);
  gearRight.castShadow = true;
  root.add(gearRight);

  const gearLeft = new THREE.Mesh(
    makeSpurGearGeo(0.028, 0.04, 7, 0.026),
    steelMat
  );
  gearLeft.position.set(-0.088, 0.652, 0.032);
  gearLeft.castShadow = true;
  root.add(gearLeft);

  // --- Curved Smoked-Glass Upper Dome (sliced via THREE.Plane) ---
  const clippedShellGroup = new THREE.Group();
  root.add(clippedShellGroup);

  const glassWall = new THREE.Mesh(
    new THREE.CylinderGeometry(GLASS_R, GLASS_R, 0.34, 16, 1, true),
    glassDomeMat
  );
  glassWall.position.set(0, 0.48, 0);
  clippedShellGroup.add(glassWall);

  // Smooth rounded top dome profile using LatheGeometry (16 radial segments)
  const domePts = [
    new THREE.Vector2(GLASS_R, 0),
    new THREE.Vector2(GLASS_R * 0.96, 0.042),
    new THREE.Vector2(GLASS_R * 0.84, 0.09),
    new THREE.Vector2(GLASS_R * 0.62, 0.128),
    new THREE.Vector2(GLASS_R * 0.32, 0.15),
    new THREE.Vector2(0.0, 0.156),
  ];
  const glassDomeCap = new THREE.Mesh(
    new THREE.LatheGeometry(domePts, 16),
    glassDomeMat
  );
  glassDomeCap.position.set(0, 0.65, 0);
  clippedShellGroup.add(glassDomeCap);

  const glassMidRib = new THREE.Mesh(
    new THREE.TorusGeometry(GLASS_R + 0.004, 0.008, 6, 16),
    glassRingMat
  );
  glassMidRib.rotation.x = Math.PI / 2;
  glassMidRib.position.set(0, 0.495, 0);
  clippedShellGroup.add(glassMidRib);

  // Brass rim edge markers tracking the cross-section plane (hidden cleanly if |sliceX| exits glass radius)
  const sliceRimGroup = new THREE.Group();
  const rimFront = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.34, 0.012), brassMat);
  rimFront.position.set(0, 0.48, GLASS_R);
  const rimBack = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.34, 0.012), brassMat);
  rimBack.position.set(0, 0.48, -GLASS_R);
  const rimTopBar = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 1), brassMat);
  rimTopBar.position.set(0, 0.65, 0);
  sliceRimGroup.add(rimFront, rimBack, rimTopBar);
  sliceRimGroup.visible = false;
  root.add(sliceRimGroup);

  // --- Matte LCD Rate Display mounted CLEAR of glass cylinder (x <= -0.35, z >= 0.34) ---
  const screenStanchion = new THREE.Mesh(
    new THREE.BoxGeometry(0.048, 0.28, 0.044),
    casingMat
  );
  screenStanchion.position.set(-0.40, 0.24, 0.31);
  screenStanchion.rotation.set(0.18, 0, 0.08);
  screenStanchion.castShadow = true;
  root.add(screenStanchion);

  const screenMount = new THREE.Group();
  screenMount.position.set(-0.43, 0.46, 0.36);
  screenMount.rotation.set(-0.08, 0.18, 0);
  root.add(screenMount);

  const bezel = new THREE.Mesh(
    makeBevelBox(0.36, 0.27, 0.032, 0.022, 0.008),
    darkCoreMat
  );
  bezel.castShadow = true;
  screenMount.add(bezel);

  const screenPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.31, 0.225),
    screenMat
  );
  screenPlane.position.set(0, 0, 0.0175);
  screenMount.add(screenPlane);

  // --- Right-side animated surge/tier InstancedMesh load bars (clear of socket radius 0.318) ---
  const railStrip = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.018, 0.44),
    darkCoreMat
  );
  railStrip.position.set(0.41, 0.125, 0.06);
  root.add(railStrip);

  const barGeo = new THREE.BoxGeometry(0.036, 1, 0.036);
  barGeo.translate(0, 0.5, 0);
  const loadBars = new THREE.InstancedMesh(barGeo, barMat, BAR_COUNT);
  loadBars.castShadow = true;
  loadBars.receiveShadow = true;
  root.add(loadBars);

  const baseBarHeights = new Float32Array(BAR_COUNT);
  const barCoords: [number, number][] = [];
  for (let i = 0; i < BAR_COUNT; i++) {
    const t = i / (BAR_COUNT - 1);
    const col = i % 2;
    barCoords.push([col === 0 ? 0.375 : 0.44, lerp(0.24, -0.12, t)]);
    baseBarHeights[i] = 0.09 + rng() * 0.22;
  }

  // Subtle brass guide rods shown only in exploded cutaway mode
  const guideGroup = new THREE.Group();
  guideGroup.visible = false;
  const guideMat = new THREE.MeshBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.45,
  });
  for (const gy of [0.36, 0.62] as const) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.28, 6), guideMat);
    rod.rotation.z = Math.PI / 2;
    rod.position.set(0.32, gy, 0);
    guideGroup.add(rod);
  }
  root.add(guideGroup);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(0.0, 0.48, 0.04);
  root.add(focusAnchor);

  // Pre-allocated scratch values & texture cache guard (zero per-frame redraws or allocations)
  let lastSlotKey = "";
  const tmpColor = new THREE.Color();
  const cachedAccent = new THREE.Color("#f59e0b");
  let hiBarIdx = BAR_COUNT - 1;
  let loadRatio = 0.68;

  const applyProps = (state: MacroRigUpdateState) => {
    const accent = safeHex(state.accentColor, "#f59e0b");
    const variant = cleanPropText(state.propVariant, 24).toLowerCase();
    const useScreenMode = variant === "bill" || variant === "statement" || variant === "screen";
    const screenMode = state.beat === "establishing" ? "due" : "approved";
    const spec = {
      propTitle: state.propTitle || "GRID RATE",
      propMetric: state.propMetric || "$248",
      propSublabel: state.propSublabel || "PEAK SURCHARGE",
      propVariant: state.propVariant,
      propItems:
        state.propItems && state.propItems.length > 0
          ? state.propItems
          : [
              { label: "Base kWh", value: "$112", highlight: false },
              { label: "Grid Fee", value: "$68", highlight: false },
              { label: "Peak Surge", value: "$68", highlight: true },
            ],
      accentColor: accent,
      seed,
    };
    const slotKey = `${useScreenMode ? screenMode : "ticker"}|${buildPropCacheKey("utility_grid_meter", spec)}`;
    if (slotKey === lastSlotKey) {
      return;
    }
    lastSlotKey = slotKey;
    cachedAccent.set(accent);

    const screenTex = getCachedPropTexture(
      `utility_lcd|${slotKey}`,
      384,
      288,
      (ctx, w, h) => {
        if (useScreenMode) {
          drawDynamicScreenCanvas(ctx, w, h, spec, screenMode);
        } else {
          drawDynamicTickerCanvas(ctx, w, h, spec);
        }
      }
    );
    screenMat.map = screenTex;
    screenMat.emissiveMap = screenTex;
    screenMat.needsUpdate = true;

    const dialTex = getCachedPropTexture(
      `utility_dial|${slotKey}`,
      256,
      80,
      (ctx, w, h) => drawRegisterDialPlate(ctx, w, h, spec.propMetric, spec.propSublabel)
    );
    dialPlateMat.map = dialTex;
    dialPlateMat.emissiveMap = dialTex;
    dialPlateMat.needsUpdate = true;

    loadRatio = clamp(
      state.propRatio ?? deriveRatioFromItems(spec.propItems, spec.propMetric, 0.68),
      0.16,
      0.96
    );
    const items = spec.propItems;
    const hiIdx = items.findIndex((it) => it.highlight);
    hiBarIdx =
      hiIdx >= 0
        ? Math.min(BAR_COUNT - 1, Math.round((hiIdx / Math.max(1, items.length)) * (BAR_COUNT - 1)))
        : BAR_COUNT - 1;

    for (let i = 0; i < BAR_COUNT; i++) {
      const f = i / (BAR_COUNT - 1);
      if (items.length >= 2) {
        const mapped = items[i % items.length];
        const m = String(mapped.value ?? "").replace(/,/g, "").match(/\d+(?:\.\d+)?/);
        const v = m ? clamp(Number.parseFloat(m[0]) / Math.max(100, loadRatio * 200), 0.16, 1.0) : 0.28 + f * loadRatio;
        baseBarHeights[i] = 0.08 + v * 0.28;
      } else {
        baseBarHeights[i] = 0.07 + (0.24 + 0.76 * loadRatio * (0.4 + 0.6 * f)) * 0.26;
      }
      if (i === hiBarIdx) {
        tmpColor.copy(cachedAccent);
      } else if (i >= BAR_COUNT - 2) {
        tmpColor.set("#ef4444");
      } else if (i >= BAR_COUNT / 2) {
        tmpColor.set("#f59e0b");
      } else {
        tmpColor.set("#38bdf8");
      }
      loadBars.setColorAt(i, tmpColor);
    }
    if (loadBars.instanceColor) {
      loadBars.instanceColor.needsUpdate = true;
    }
  };

  const update = (state: MacroRigUpdateState) => {
    applyProps(state);

    const { time, beat, xray, payoff, cutawayStyle = "cross_section" } = state;
    const xk = clamp(xray);
    const openAmt = beat === "establishing" ? 0 : easeIO(clamp(xk * 1.15));

    if (cutawayStyle === "exploded") {
      glassDomeMat.opacity = 0.44;
      glassRingMat.opacity = 0.54;
      localClipPlane.constant = 1.0;
      clippedShellGroup.position.set(lerp(0, 0.28, openAmt), lerp(0, 0.12, openAmt), 0);
      guideGroup.visible = openAmt > 0.08;
      sliceRimGroup.visible = false;
    } else if (cutawayStyle === "xray_shell") {
      glassDomeMat.opacity = lerp(0.44, 0.14, openAmt);
      glassRingMat.opacity = lerp(0.54, 0.18, openAmt);
      localClipPlane.constant = 1.0;
      clippedShellGroup.position.set(0, 0, 0);
      guideGroup.visible = false;
      sliceRimGroup.visible = false;
    } else {
      glassDomeMat.opacity = 0.42;
      glassRingMat.opacity = 0.52;
      const sliceX = lerp(GLASS_R + 0.09, -0.04, openAmt);
      localClipPlane.constant = sliceX;
      clippedShellGroup.position.set(0, 0, 0);
      guideGroup.visible = false;
      // Hide rim bar cleanly whenever |sliceX| exits glass radius
      sliceRimGroup.visible = openAmt > 0.08 && Math.abs(sliceX) < GLASS_R - 0.012;
      if (sliceRimGroup.visible) {
        const zHit = Math.sqrt(Math.max(0.005, GLASS_R * GLASS_R - sliceX * sliceX));
        rimFront.position.z = zHit;
        rimBack.position.z = -zHit;
        rimTopBar.scale.z = zHit * 2;
        sliceRimGroup.position.set(sliceX, 0, 0);
      }
    }

    root.updateWorldMatrix(true, false);
    normalMatrix.getNormalMatrix(root.matrixWorld);
    worldClipPlane.copy(localClipPlane).applyMatrix4(root.matrixWorld, normalMatrix);

    // Spinning aluminum rotor disc + meshing brass register gear train
    const surgeBoost = 1 + clamp(payoff) * 0.65 + loadRatio * 0.35;
    const discSpin = time * (beat === "aftermath" ? 1.35 : 2.1 * surgeBoost);
    rotorGroup.rotation.y = discSpin;

    const gearAngle = discSpin * 0.42;
    gearCenter.rotation.z = gearAngle;
    gearRight.rotation.z = -gearAngle * (12 / 9) + 0.14;
    gearLeft.rotation.z = -gearAngle * (12 / 7) + 0.08;

    // Glowing copper load coils + LED pulse pip track load surge
    const coilPulse = 0.5 + 0.5 * Math.sin(time * 3.8);
    copperCoilMat.emissiveIntensity = lerp(0.36, 0.92, clamp(payoff * 0.6 + loadRatio * 0.35)) + coilPulse * 0.12;
    pulsePipMat.emissiveIntensity = 0.35 + (Math.sin(time * 5.2 * surgeBoost) > 0.25 ? 0.85 : 0.0);

    // Animated surge/tier load bars seated atop plinth deck (y = 0.134)
    const barBoost = 1 + clamp(payoff) * 0.28;
    for (let i = 0; i < BAR_COUNT; i++) {
      const wave = Math.sin(time * 2.4 + i * 0.75) * 0.028;
      const h = clamp(baseBarHeights[i] * (i === hiBarIdx ? barBoost : 1) + wave, 0.04, 0.40);
      dummy.position.set(barCoords[i][0], 0.134, barCoords[i][1]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, h, 1);
      dummy.updateMatrix();
      loadBars.setMatrixAt(i, dummy.matrix);
    }
    loadBars.instanceMatrix.needsUpdate = true;
  };

  return {
    id: "utility_grid_meter",
    root,
    focusAnchor,
    heroHeight: 0.50,
    setProps: applyProps,
    update,
  };
}
