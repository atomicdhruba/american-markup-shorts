import * as THREE from "three";
import type { MacroRigHandle, MacroRigUpdateState } from "../macroRigs";
import {
  buildPropCacheKey,
  cleanPropText,
  drawDynamicNameplateCanvas,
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

function safeAccent(raw: string | undefined, fallback = "#FF5E3A"): string {
  const s = cleanPropText(raw, 12);
  return /^#[0-9A-Fa-f]{6}$/.test(s) ? s : fallback;
}

function resolveCoinGlyph(spec: DynamicPropSpec): string {
  const blob = `${spec.propMetric ?? ""} ${(spec.propItems ?? []).map((it) => it.value).join(" ")}`;
  if (blob.includes("€")) return "€";
  if (blob.includes("£")) return "£";
  if (blob.includes("¥")) return "¥";
  if (blob.includes("¢")) return "¢";
  if (blob.includes("$")) return "$";
  if (blob.includes("%")) return "%";
  return "$";
}

function makeGunmetalMaps(seed: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const map = createCanvasTex(512, 512, (ctx, w, h) => {
    const rng = mulberry32(seed);
    ctx.fillStyle = "#222933";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4200; i++) {
      ctx.fillStyle =
        rng() < 0.5 ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.06)";
      const s = 1 + rng() * 1.8;
      ctx.fillRect(rng() * w, rng() * h, s, s);
    }
  });
  const bumpMap = createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed + 13);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 4200; i++) {
        const v = rng() < 0.5 ? 105 : 152;
        ctx.fillStyle = `rgba(${v},${v},${v},0.4)`;
        const s = 1 + rng() * 1.6;
        ctx.fillRect(rng() * w, rng() * h, s, s);
      }
    },
    false
  );
  return { map, bumpMap };
}

function makeDialFaceTex(): THREE.CanvasTexture {
  return createCanvasTex(512, 512, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.fillStyle = "#0e1218";
    ctx.fillRect(0, 0, w, h);
    ctx.beginPath();
    ctx.arc(cx, cy, 240, 0, Math.PI * 2);
    ctx.fillStyle = "#121720";
    ctx.fill();
    ctx.strokeStyle = "#c99640";
    ctx.lineWidth = 8;
    ctx.stroke();

    // Precision tick ring 0..99
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
      const major = i % 5 === 0;
      const r0 = major ? 182 : 198;
      const r1 = 222;
      ctx.strokeStyle = major ? "#f1d38a" : "#9aa6b8";
      ctx.lineWidth = major ? 5 : 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
  });
}

function getCachedNameplateTex(spec: DynamicPropSpec): THREE.CanvasTexture {
  const key = buildPropCacheKey("vault_plate", spec);
  return getCachedPropTexture(key, 512, 160, (ctx, w, h) =>
    drawDynamicNameplateCanvas(ctx, w, h, spec)
  );
}

function getCachedCoinFaceMap(glyph: string): THREE.CanvasTexture {
  return getCachedPropTexture(`vault_coin_face|${glyph}`, 256, 256, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const gr = ctx.createRadialGradient(cx * 0.85, cy * 0.78, 12, cx, cy, 128);
    gr.addColorStop(0, "#ffe48a");
    gr.addColorStop(0.6, "#d9a43b");
    gr.addColorStop(1, "#9a6b1d");
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#f9e1a0";
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, 108, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "#7c5210";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 94, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#4a3008";
    ctx.font = `800 ${glyph.length > 1 ? 86 : 132}px 'Anton', 'Space Grotesk', system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph, cx, cy + 8);
  });
}

function getCachedCoinFaceBump(glyph: string): THREE.CanvasTexture {
  return getCachedPropTexture(
    `vault_coin_bump|${glyph}`,
    256,
    256,
    (ctx, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      ctx.fillStyle = "#707070";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#e0e0e0";
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(cx, cy, 108, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#f2f2f2";
      ctx.font = `800 ${glyph.length > 1 ? 86 : 132}px 'Anton', 'Space Grotesk', system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(glyph, cx, cy + 8);
    },
    { srgb: false }
  );
}

function makeCoinEdgeBump(): THREE.CanvasTexture {
  return createCanvasTex(
    256,
    64,
    (ctx, w, h) => {
      ctx.fillStyle = "#505050";
      ctx.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 6) {
        ctx.fillStyle = "#e8e8e8";
        ctx.fillRect(x, 0, 3, h);
      }
    },
    false
  );
}

function createRatchetWheelGeometry(
  innerR: number,
  outerR: number,
  teeth: number,
  depth: number
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2;
    const a1 = ((i + 0.72) / teeth) * Math.PI * 2;
    const a2 = ((i + 0.80) / teeth) * Math.PI * 2;
    const p0x = Math.cos(a0) * innerR;
    const p0y = Math.sin(a0) * innerR;
    const p1x = Math.cos(a1) * outerR;
    const p1y = Math.sin(a1) * outerR;
    const p2x = Math.cos(a2) * innerR;
    const p2y = Math.sin(a2) * innerR;
    if (i === 0) shape.moveTo(p0x, p0y);
    else shape.lineTo(p0x, p0y);
    shape.lineTo(p1x, p1y);
    shape.lineTo(p2x, p2y);
  }
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR * 0.28, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

function createHelicalSpringGeometry(
  radius: number,
  height: number,
  turns: number,
  wireR: number
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = Math.max(24, turns * 10);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, t * height, Math.sin(a) * radius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, steps, wireR, 7, false);
}

export function buildSubscriptionVaultRig(seed = 101): MacroRigHandle {
  const root = new THREE.Group();
  root.name = "subscription_vault";

  const gunmetal = makeGunmetalMaps(seed + 40);
  const dialTex = makeDialFaceTex();
  const defaultSpec: DynamicPropSpec = {
    propTitle: "LOCKED TERMS",
    propSublabel: undefined,
    propMetric: "$",
    accentColor: "#FF5E3A",
    seed,
  };
  let currentSlotKey = "";
  const plateTex = getCachedNameplateTex(defaultSpec);
  const coinEdgeBump = makeCoinEdgeBump();
  const initGlyph = resolveCoinGlyph(defaultSpec);
  const coinFaceTex = getCachedCoinFaceMap(initGlyph);
  const coinFaceBumpTex = getCachedCoinFaceBump(initGlyph);
  const brassBaseColor = new THREE.Color(0xd9a646);
  const accentTmpColor = new THREE.Color(0xff5e3a);

  let lastPropTitle: string | undefined;
  let lastPropMetric: string | undefined;
  let lastCalloutMetric: string | undefined;
  let lastPropSublabel: string | undefined;
  let lastAccentColor: string | undefined;
  let lastPropItems: MacroRigUpdateState["propItems"];

  // Local clipping plane cuts open the RIGHT armor sidewall toward the +X 3/4 camera
  const localClipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0.56);
  const worldClipPlane = localClipPlane.clone();
  const normalMatrix = new THREE.Matrix3();

  const shellMat = new THREE.MeshStandardMaterial({
    map: gunmetal.map,
    bumpMap: gunmetal.bumpMap,
    bumpScale: 0.012,
    metalness: 0.72,
    roughness: 0.38,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
    clipShadows: true,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  const intactSteelMat = new THREE.MeshStandardMaterial({
    map: gunmetal.map,
    bumpMap: gunmetal.bumpMap,
    bumpScale: 0.012,
    metalness: 0.76,
    roughness: 0.34,
  });

  const darkCavityMat = new THREE.MeshStandardMaterial({
    color: 0x0e131a,
    roughness: 0.85,
    metalness: 0.25,
  });

  // HERO FOCAL MATERIAL: Gleaming brushed brass for wheel/ratchet/chute/pins
  const brassMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9a646,
    metalness: 0.94,
    roughness: 0.22,
    clearcoat: 0.5,
    clearcoatRoughness: 0.2,
  });

  const steelTrimMat = new THREE.MeshStandardMaterial({
    color: 0x8794a8,
    metalness: 0.88,
    roughness: 0.28,
  });

  const coinFaceMat = new THREE.MeshStandardMaterial({
    map: coinFaceTex,
    bumpMap: coinFaceBumpTex,
    bumpScale: 0.012,
    metalness: 0.92,
    roughness: 0.24,
  });
  const coinEdgeMat = new THREE.MeshStandardMaterial({
    color: 0xd69f38,
    bumpMap: coinEdgeBump,
    bumpScale: 0.014,
    metalness: 0.92,
    roughness: 0.28,
  });
  const coinMats = [coinEdgeMat, coinFaceMat, coinFaceMat];
  const coinGeo = new THREE.CylinderGeometry(0.088, 0.088, 0.021, 24);

  // --- 4 bolted steel feet seated strictly at y = 0 ---
  const footGeo = new THREE.CylinderGeometry(0.068, 0.078, 0.045, 16);
  for (const [fx, fz] of [
    [-0.33, -0.26],
    [0.33, -0.26],
    [-0.33, 0.26],
    [0.33, 0.26],
  ] as const) {
    const foot = new THREE.Mesh(footGeo, intactSteelMat);
    foot.position.set(fx, 0.0225, fz);
    foot.castShadow = true;
    foot.receiveShadow = true;
    root.add(foot);
  }

  // --- Solid floor + back wall + left wall (never clipped!) ---
  const floorSlab = new THREE.Mesh(
    createRoundedBoxGeometry(0.90, 0.055, 0.76, 0.024, 0.008),
    intactSteelMat
  );
  floorSlab.position.set(0, 0.072, 0);
  floorSlab.castShadow = true;
  floorSlab.receiveShadow = true;
  root.add(floorSlab);

  const innerFloor = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.012, 0.66), darkCavityMat);
  innerFloor.position.set(0, 0.102, 0);
  innerFloor.receiveShadow = true;
  root.add(innerFloor);

  const leftWall = new THREE.Mesh(
    createRoundedBoxGeometry(0.062, 0.76, 0.76, 0.024, 0.008),
    intactSteelMat
  );
  leftWall.position.set(-0.42, 0.46, 0);
  leftWall.castShadow = true;
  leftWall.receiveShadow = true;
  root.add(leftWall);

  const backWall = new THREE.Mesh(
    createRoundedBoxGeometry(0.86, 0.76, 0.062, 0.024, 0.008),
    intactSteelMat
  );
  backWall.position.set(0, 0.46, -0.35);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  root.add(backWall);

  const backInner = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.70, 0.014), darkCavityMat);
  backInner.position.set(0, 0.46, -0.312);
  root.add(backInner);

  // --- Right + top clipped outer armor shell ---
  const clippedShellGroup = new THREE.Group();
  root.add(clippedShellGroup);

  const rightWall = new THREE.Mesh(
    createRoundedBoxGeometry(0.062, 0.76, 0.76, 0.024, 0.008),
    shellMat
  );
  rightWall.position.set(0.42, 0.46, 0);
  rightWall.castShadow = true;
  rightWall.receiveShadow = true;
  clippedShellGroup.add(rightWall);

  const topWall = new THREE.Mesh(
    createRoundedBoxGeometry(0.90, 0.062, 0.76, 0.024, 0.008),
    shellMat
  );
  topWall.position.set(0, 0.84, 0);
  topWall.castShadow = true;
  topWall.receiveShadow = true;
  clippedShellGroup.add(topWall);

  // Machined bright steel cross-section rim trim frame tracking slice plane
  const rimTrimMat = new THREE.MeshStandardMaterial({
    color: 0xd9a646,
    metalness: 0.88,
    roughness: 0.24,
  });
  const sliceRimGroup = new THREE.Group();
  const rimTop = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.066, 0.76), rimTrimMat);
  rimTop.position.set(0, 0.84, 0);
  const rimBack = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.74, 0.016), rimTrimMat);
  rimBack.position.set(0, 0.46, -0.35);
  const rimBot = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.056, 0.76), rimTrimMat);
  rimBot.position.set(0, 0.072, 0);
  sliceRimGroup.add(rimTop, rimBack, rimBot);
  sliceRimGroup.visible = false;
  root.add(sliceRimGroup);

  // --- Brass top coin drop chute seated firmly on roof (total ~0.95u tall) ---
  const chuteGroup = new THREE.Group();
  root.add(chuteGroup);

  const chuteCollar = new THREE.Mesh(
    createRoundedBoxGeometry(0.30, 0.06, 0.14, 0.016, 0.006),
    brassMat
  );
  chuteCollar.position.set(0.02, 0.90, 0.10);
  chuteCollar.castShadow = true;
  chuteGroup.add(chuteCollar);

  const chuteSlot = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.045, 0.048),
    new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 0.95 })
  );
  chuteSlot.position.set(0.02, 0.912, 0.10);
  chuteGroup.add(chuteSlot);

  // Internal angled brass coin guide chute positioned cleanly in front of the
  // tumbler springs/pins/ratchet/pawl (z=0.10, depth=0.062 -> z in [0.069, 0.131])
  const chuteRamp = new THREE.Mesh(
    createRoundedBoxGeometry(0.34, 0.016, 0.062, 0.006, 0.002),
    brassMat
  );
  chuteRamp.position.set(0.12, 0.70, 0.10);
  chuteRamp.rotation.z = -0.40;
  chuteGroup.add(chuteRamp);

  // --- Hinged Armored Front Door with Spoked Brass Combination Wheel ---
  const hingePivot = new THREE.Group();
  hingePivot.position.set(-0.42, 0.46, 0.36);
  root.add(hingePivot);

  // Heavy external steel hinge barrels on left edge
  const barrelGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.14, 14);
  for (const hy of [-0.22, 0.22] as const) {
    const barrel = new THREE.Mesh(barrelGeo, steelTrimMat);
    barrel.position.set(-0.02, hy, 0.01);
    barrel.castShadow = true;
    hingePivot.add(barrel);
  }

  const doorSlab = new THREE.Mesh(
    createRoundedBoxGeometry(0.84, 0.72, 0.068, 0.028, 0.012),
    intactSteelMat
  );
  doorSlab.position.set(0.42, 0, 0.01);
  doorSlab.castShadow = true;
  doorSlab.receiveShadow = true;
  hingePivot.add(doorSlab);

  // Steel locking bolt stubs along door right interior edge
  const boltGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.09, 12);
  for (const by of [-0.20, 0, 0.20] as const) {
    const bolt = new THREE.Mesh(boltGeo, steelTrimMat);
    bolt.rotation.z = Math.PI / 2;
    bolt.position.set(0.85, by, -0.015);
    hingePivot.add(bolt);
  }

  // Engraved brass nameplate above dial
  const nameplateMat = new THREE.MeshStandardMaterial({
    map: plateTex,
    metalness: 0.78,
    roughness: 0.28,
  });
  const nameplate = new THREE.Mesh(
    new THREE.BoxGeometry(0.40, 0.105, 0.016),
    nameplateMat
  );
  nameplate.position.set(0.42, 0.23, 0.052);
  hingePivot.add(nameplate);

  // Precision dial backing ring
  const dialFace = new THREE.Mesh(
    new THREE.CylinderGeometry(0.165, 0.175, 0.022, 32),
    new THREE.MeshStandardMaterial({
      map: dialTex,
      metalness: 0.45,
      roughness: 0.35,
    })
  );
  dialFace.rotation.x = Math.PI / 2;
  dialFace.position.set(0.42, -0.04, 0.052);
  hingePivot.add(dialFace);

  // Spoked Brass Combination Wheel
  const wheel = new THREE.Group();
  wheel.position.set(0.42, -0.04, 0.095);
  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.022, 12, 36), brassMat);
  wheelRim.castShadow = true;
  wheel.add(wheelRim);
  const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.052, 0.055, 20), brassMat);
  wheelHub.rotation.x = Math.PI / 2;
  wheel.add(wheelHub);
  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.35, 10), brassMat);
    spoke.rotation.z = (i / 4) * Math.PI;
    wheel.add(spoke);
  }
  // Knurled outer handle peg
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.016, 0.06, 12), brassMat);
  knob.rotation.x = Math.PI / 2;
  knob.position.set(0.18, 0, 0.032);
  wheel.add(knob);
  hingePivot.add(wheel);

  // --- INTERNAL LOCKSMITH MECHANICS (Brass Ratchet + Pawl + 3 Spring-Loaded Tumbler Pins) ---
  const internals = new THREE.Group();
  root.add(internals);

  // Back mounting steel plate inside cavity
  const mechPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.54, 0.50, 0.025),
    new THREE.MeshStandardMaterial({ color: 0x1a222c, metalness: 0.72, roughness: 0.42 })
  );
  mechPlate.position.set(0.06, 0.43, -0.14);
  internals.add(mechPlate);

  // Heavy gleaming 12-tooth brass ratchet wheel
  const ratchetGeo = createRatchetWheelGeometry(0.145, 0.195, 12, 0.05);
  const ratchet = new THREE.Mesh(ratchetGeo, brassMat);
  ratchet.position.set(0.08, 0.38, -0.05);
  ratchet.castShadow = true;
  internals.add(ratchet);

  const ratchetAxle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.12, 16),
    steelTrimMat
  );
  ratchetAxle.rotation.x = Math.PI / 2;
  ratchetAxle.position.set(0.08, 0.38, -0.07);
  internals.add(ratchetAxle);

  // Mechanical locking pawl riding teeth of ratchet wheel
  const pawlPivot = new THREE.Group();
  pawlPivot.position.set(0.27, 0.54, -0.05);
  const pawlArm = new THREE.Mesh(
    createRoundedBoxGeometry(0.15, 0.032, 0.042, 0.008, 0.004),
    steelTrimMat
  );
  pawlArm.position.set(-0.07, -0.02, 0);
  pawlArm.rotation.z = 0.28;
  pawlPivot.add(pawlArm);
  const pawlTip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.042), brassMat);
  pawlTip.position.set(-0.14, -0.045, 0);
  pawlPivot.add(pawlTip);
  const pawlPin = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.06, 12), brassMat);
  pawlPin.rotation.x = Math.PI / 2;
  pawlPivot.add(pawlPin);
  internals.add(pawlPivot);

  // 3 Vertical Spring-Loaded Brass Tumbler Pins inside cutaway brass cylinder housing
  const tumblerBlock = new THREE.Mesh(
    new THREE.BoxGeometry(0.30, 0.13, 0.068),
    new THREE.MeshStandardMaterial({ color: 0x2a3342, metalness: 0.78, roughness: 0.36 })
  );
  tumblerBlock.position.set(0.01, 0.66, -0.082);
  internals.add(tumblerBlock);

  const shearLineMat = new THREE.MeshStandardMaterial({
    color: 0xff5e3a,
    emissive: 0xff4520,
    emissiveIntensity: 0.7,
    roughness: 0.3,
  });
  const shearLine = new THREE.Mesh(
    new THREE.BoxGeometry(0.31, 0.008, 0.076),
    shearLineMat
  );
  shearLine.position.set(0.01, 0.61, -0.076);
  internals.add(shearLine);

  const pinGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.16, 14);
  const springGeo = createHelicalSpringGeometry(0.027, 0.11, 5, 0.0045);
  const tumblerPins: THREE.Mesh[] = [];
  const tumblerSprings: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const px = -0.08 + i * 0.09;
    const pin = new THREE.Mesh(pinGeo, brassMat);
    pin.position.set(px, 0.64, -0.005);
    pin.castShadow = true;
    internals.add(pin);
    tumblerPins.push(pin);

    const spring = new THREE.Mesh(springGeo, steelTrimMat);
    spring.position.set(px, 0.67, -0.005);
    internals.add(spring);
    tumblerSprings.push(spring);
  }

  // --- Stacked trapped coins inside bottom of vault (InstancedMesh!) ---
  const stackPositions: [number, number, number][] = [];
  const rng = mulberry32(seed + 77);
  // 3 tidy stacks on vault floor
  const stackSpecs: [number, number, number][] = [
    [-0.22, -0.10, 5],
    [0.14, 0.11, 7],
    [0.24, -0.10, 6],
  ];
  for (const [sx, sz, count] of stackSpecs) {
    for (let j = 0; j < count; j++) {
      stackPositions.push([
        sx + (rng() - 0.5) * 0.012,
        0.118 + j * 0.022,
        sz + (rng() - 0.5) * 0.012,
      ]);
    }
  }
  const stackedCoins = new THREE.InstancedMesh(coinGeo, coinMats, stackPositions.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < stackPositions.length; i++) {
    const [cx, cy, cz] = stackPositions[i];
    dummy.position.set(cx, cy, cz);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    stackedCoins.setMatrixAt(i, dummy.matrix);
  }
  stackedCoins.instanceMatrix.needsUpdate = true;
  stackedCoins.castShadow = true;
  stackedCoins.receiveShadow = true;
  internals.add(stackedCoins);

  // 3 active dropping coins spaced cleanly (min pairwise > 0.29u) along the front chute lane (z=0.10)
  const droppingCoins: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(coinGeo, coinMats);
    c.castShadow = true;
    root.add(c);
    droppingCoins.push(c);
  }

  // Subtle guide rods shown in exploded cutaway only
  const guideGroup = new THREE.Group();
  guideGroup.visible = false;
  const gRodMat = new THREE.MeshBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.45,
  });
  for (const [gy, gz] of [
    [0.22, 0.28],
    [0.72, 0.28],
    [0.22, -0.26],
    [0.72, -0.26],
  ] as const) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.34, 6), gRodMat);
    rod.rotation.z = Math.PI / 2;
    rod.position.set(0.56, gy, gz);
    guideGroup.add(rod);
  }
  root.add(guideGroup);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(0.08, 0.48, 0.04);
  root.add(focusAnchor);

  const setProps = (state: MacroRigUpdateState) => {
    lastPropTitle = state.propTitle;
    lastPropMetric = state.propMetric;
    lastCalloutMetric = state.calloutMetric;
    lastPropSublabel = state.propSublabel;
    lastAccentColor = state.accentColor;
    lastPropItems = state.propItems;

    const accent = safeAccent(state.accentColor, "#FF5E3A");
    const nextSpec: DynamicPropSpec = {
      propTitle: cleanPropText(state.propTitle || "LOCKED TERMS", 18),
      propSublabel: state.propSublabel ? cleanPropText(state.propSublabel, 24) : undefined,
      propMetric: state.propMetric ?? state.calloutMetric,
      propItems: state.propItems,
      accentColor: accent,
      seed,
    };
    const slotKey = buildPropCacheKey("vault_slot", nextSpec);
    if (slotKey === currentSlotKey) {
      return;
    }
    currentSlotKey = slotKey;

    nameplateMat.map = getCachedNameplateTex(nextSpec);
    const glyph = resolveCoinGlyph(nextSpec);
    coinFaceMat.map = getCachedCoinFaceMap(glyph);
    coinFaceMat.bumpMap = getCachedCoinFaceBump(glyph);

    accentTmpColor.set(accent);
    shearLineMat.color.copy(accentTmpColor);
    shearLineMat.emissive.copy(accentTmpColor);
    rimTrimMat.color.copy(brassBaseColor).lerp(accentTmpColor, 0.28);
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
      state.accentColor !== lastAccentColor ||
      state.propItems !== lastPropItems
    ) {
      setProps(state);
    }

    const xk = clamp(xray);
    const openAmt = beat === "establishing" ? 0 : easeIO(clamp(xk * 1.15));

    if (cutawayStyle === "exploded") {
      shellMat.transparent = false;
      shellMat.opacity = 1;
      shellMat.depthWrite = true;
      localClipPlane.constant = 1.0;
      clippedShellGroup.position.set(lerp(0, 0.32, openAmt), 0, 0);
      hingePivot.rotation.y = 0;
      hingePivot.position.set(-0.42, 0.46, lerp(0.36, 0.66, openAmt));
      chuteGroup.position.set(0, lerp(0, 0.16, openAmt), 0);
      guideGroup.visible = openAmt > 0.08;
      sliceRimGroup.visible = false;
    } else if (cutawayStyle === "xray_shell") {
      shellMat.transparent = true;
      shellMat.opacity = lerp(1.0, 0.26, openAmt);
      shellMat.depthWrite = openAmt < 0.3;
      localClipPlane.constant = 1.0;
      clippedShellGroup.position.set(0, 0, 0);
      hingePivot.rotation.y = -openAmt * 0.25;
      hingePivot.position.set(-0.42, 0.46, 0.36);
      chuteGroup.position.set(0, 0, 0);
      guideGroup.visible = false;
      sliceRimGroup.visible = false;
    } else {
      // cross_section: armored door glides cleanly left (-0.84..0.00, total width ~1.29u)
      // while right steel wall + roof slice open cleanly at x=-0.22 revealing ALL 3 tumbler pins, ratchet & pawl
      shellMat.transparent = false;
      shellMat.opacity = 1;
      shellMat.depthWrite = true;
      const sliceX = lerp(0.56, -0.22, openAmt);
      localClipPlane.constant = sliceX;
      clippedShellGroup.position.set(0, 0, 0);
      hingePivot.position.set(lerp(-0.42, -0.84, openAmt), 0.46, lerp(0.36, 0.40, openAmt));
      hingePivot.rotation.y = 0;
      chuteGroup.position.set(0, 0, 0);
      guideGroup.visible = false;
      sliceRimGroup.visible = openAmt > 0.06;
      sliceRimGroup.position.set(sliceX, 0, 0);
    }

    // Transform clipping plane to world space every frame
    root.updateWorldMatrix(true, false);
    normalMatrix.getNormalMatrix(root.matrixWorld);
    worldClipPlane.copy(localClipPlane).applyMatrix4(root.matrixWorld, normalMatrix);

    // Mechanical stepped ratchet rotation + clicking locking pawl
    const stepRate = 2.0;
    const rawStep = time * stepRate;
    const stepIdx = Math.floor(rawStep);
    const stepFrac = rawStep - stepIdx;
    const toothSnap = easeIO(clamp((stepFrac - 0.55) / 0.32));
    const ratchetAngle = -((stepIdx + toothSnap) / 12) * Math.PI * 2;

    if (beat === "establishing") {
      wheel.rotation.z = Math.sin(time * 1.4) * 0.22;
    } else {
      wheel.rotation.z = ratchetAngle * -1.5;
    }
    ratchet.rotation.z = ratchetAngle;
    // Pawl lifts smoothly as tooth passes under it, then drops crisply with lock!
    const pawlKick = Math.sin(clamp((stepFrac - 0.45) / 0.4) * Math.PI);
    pawlPivot.rotation.z = pawlKick * 0.24;

    // 3 spring-loaded tumbler pins lock down sequentially each beat
    for (let i = 0; i < tumblerPins.length; i++) {
      const phase = (time * 1.6 - i * 0.33) % 1;
      const lift = phase < 0.28 ? Math.sin((phase / 0.28) * Math.PI) * 0.055 : 0;
      const lockDepth = openAmt * 0.024;
      tumblerPins[i].position.y = 0.655 + lift - lockDepth;
      const comp = clamp(1 - (lift - lockDepth) * 5.0, 0.58, 1.25);
      tumblerSprings[i].scale.y = comp;
      tumblerSprings[i].position.y = 0.725 - (comp * 0.04);
    }

    // Active coins drop straight through the z=0.10 slot (face toward camera, thickness inside slot),
    // roll smoothly ON TOP of the front brass chute ramp (clearing springs, pins, ratchet & pawl by >=0.043u in Z),
    // then arc right off the ramp lip and settle into the front-right interior coin stack.
    const rampAngle = -0.40;
    const rampHalfLen = 0.17;
    const rampNormalX = -Math.sin(rampAngle);
    const rampNormalY = Math.cos(rampAngle);
    const rampCoinOffset = 0.008 + 0.088 + 0.004;
    const rampStartX = 0.12 - Math.cos(rampAngle) * rampHalfLen + rampNormalX * rampCoinOffset;
    const rampStartY = 0.70 - Math.sin(rampAngle) * rampHalfLen + rampNormalY * rampCoinOffset;
    const rampEndX = 0.12 + Math.cos(rampAngle) * rampHalfLen + rampNormalX * rampCoinOffset;
    const rampEndY = 0.70 + Math.sin(rampAngle) * rampHalfLen + rampNormalY * rampCoinOffset;
    const laneZ = 0.10;

    const activeDropping = beat === "aftermath" ? 2 : droppingCoins.length;
    for (let i = 0; i < droppingCoins.length; i++) {
      const coin = droppingCoins[i];
      if (i >= activeDropping) {
        coin.visible = false;
        continue;
      }
      const p = (time * 0.58 + i / activeDropping) % 1;
      if (p < 0.28) {
        // Vertical drop through the top brass chute slot onto the start of the ramp
        const u = p / 0.28;
        coin.position.set(rampStartX, lerp(1.18, rampStartY, u * u), laneZ);
        coin.rotation.set(Math.PI / 2, u * 0.8 + i * 0.5, 0);
        coin.visible = true;
      } else if (p < 0.58) {
        // Rolling cleanly ON TOP of the angled brass ramp well in front of the pawl & ratchet
        const u = (p - 0.28) / 0.30;
        coin.position.set(
          lerp(rampStartX, rampEndX, u),
          lerp(rampStartY, rampEndY, u),
          laneZ
        );
        coin.rotation.set(Math.PI / 2, 0.8 + i * 0.5 + u * Math.PI * 1.6, 0);
        coin.visible = openAmt > 0.05;
      } else if (p < 0.92) {
        // Clear parabolic drop off the right lip of the ramp down onto the front-right coin stack
        const u = (p - 0.58) / 0.34;
        const px = rampEndX + 0.075 * Math.sin(u * Math.PI * 0.72) - 0.16 * Math.pow(u, 4);
        const py = lerp(rampEndY, 0.27, u * u);
        const pz = lerp(laneZ, 0.112, u);
        coin.position.set(px, py, pz);
        coin.rotation.set(lerp(Math.PI / 2, 0.25, u * u), i * 1.1 + u * Math.PI * 1.2, 0);
        coin.visible = openAmt > 0.05;
      } else {
        coin.visible = false;
      }
      const fadeScale = p < 0.08 ? p / 0.08 : p > 0.84 ? (0.92 - p) / 0.08 : 1;
      coin.scale.setScalar(clamp(fadeScale, 0.01, 1));
    }
  };

  return {
    id: "subscription_vault",
    root,
    focusAnchor,
    heroHeight: 0.50,
    setProps,
    update,
  };
}
