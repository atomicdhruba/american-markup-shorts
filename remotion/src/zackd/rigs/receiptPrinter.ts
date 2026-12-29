import * as THREE from "three";
import {
  clamp,
  createCanvasTex,
  createRoundedBoxGeometry,
  easeIO,
  lerp,
  mulberry32,
  sstep,
} from "../studioCore";
import type { CameraBeat, CutawayStyle, ShotType, VisualRigId } from "../types";

export interface RigUpdateState {
  readonly time: number;
  readonly localProgress: number;
  readonly beat: CameraBeat;
  readonly xray: number;
  readonly payoff: number;
  readonly accentColor: string;
  readonly calloutMetric?: string;
  readonly cutawayStyle?: CutawayStyle;
  readonly shotType?: ShotType;
  readonly cameraQuat?: THREE.Quaternion;
}

export interface RigHandle {
  readonly id: VisualRigId;
  readonly root: THREE.Group;
  readonly focusAnchor: THREE.Object3D;
  readonly heroHeight: number;
  readonly update: (state: RigUpdateState) => void;
}

function makeBrushedDarkTex(baseHex: string, seed: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const map = createCanvasTex(512, 512, (ctx, w, h) => {
    const rng = mulberry32(seed);
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 650; i++) {
      const y = rng() * h;
      ctx.fillStyle =
        rng() < 0.5 ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.042)";
      ctx.fillRect(0, y, w, 1 + rng() * 1.4);
    }
  });
  const bumpMap = createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed + 23);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 800; i++) {
        const y = rng() * h;
        const v = rng() < 0.5 ? 108 : 148;
        ctx.fillStyle = `rgba(${v},${v},${v},0.32)`;
        ctx.fillRect(0, y, w, 1.2);
      }
    },
    false
  );
  return { map, bumpMap };
}

function makeThermalReceiptTex(seed: number): THREE.CanvasTexture {
  return createCanvasTex(512, 1024, (ctx, w, h) => {
    const rng = mulberry32(seed);
    ctx.fillStyle = "#f4f1e8";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1600; i++) {
      ctx.fillStyle = `rgba(120,110,98,${0.03 + rng() * 0.04})`;
      ctx.fillRect(rng() * w, rng() * h, 2, 2);
    }

    // Perforation faint side margin tint
    ctx.fillStyle = "rgba(0,0,0,0.04)";
    ctx.fillRect(0, 0, 12, h);
    ctx.fillRect(w - 12, 0, 12, h);

    // Header (top of paper -> emerges first out of slot!)
    ctx.textAlign = "center";
    ctx.fillStyle = "#18181b";
    ctx.font = "900 44px monospace";
    ctx.fillText("CHECKOUT RECEIPT", w / 2, 92);
    ctx.font = "bold 24px monospace";
    ctx.fillStyle = "#52525b";
    ctx.fillText("TERM #04 · CARD PRESENT", w / 2, 134);

    ctx.strokeStyle = "#3f3f46";
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(36, 174);
    ctx.lineTo(w - 36, 174);
    ctx.stroke();
    ctx.setLineDash([]);

    // Subtotal row
    ctx.textAlign = "left";
    ctx.fillStyle = "#18181b";
    ctx.font = "bold 32px monospace";
    ctx.fillText("SUBTOTAL", 42, 252);
    ctx.textAlign = "right";
    ctx.fillText("$97.00", w - 42, 252);

    ctx.textAlign = "left";
    ctx.fillStyle = "#52525b";
    ctx.font = "bold 26px monospace";
    ctx.fillText("MERCHANT FEE", 42, 326);
    ctx.textAlign = "right";
    ctx.fillText("INCLUDED", w - 42, 326);

    // Crisp glowing red scorched fee highlight band!
    const burnGrad = ctx.createLinearGradient(0, 396, 0, 514);
    burnGrad.addColorStop(0, "rgba(220, 38, 38, 0.24)");
    burnGrad.addColorStop(0.5, "rgba(220, 38, 38, 0.34)");
    burnGrad.addColorStop(1, "rgba(220, 38, 38, 0.24)");
    ctx.fillStyle = burnGrad;
    ctx.fillRect(24, 398, w - 48, 114);
    ctx.strokeStyle = "#dc2626";
    ctx.lineWidth = 5;
    ctx.strokeRect(24, 398, w - 48, 114);

    ctx.textAlign = "left";
    ctx.fillStyle = "#991b1b";
    ctx.font = "900 30px monospace";
    ctx.fillText("HIDDEN SWIPE FEE", 40, 444);
    ctx.fillStyle = "#dc2626";
    ctx.font = "900 36px monospace";
    ctx.fillText("+$3.00", 40, 492);
    ctx.textAlign = "right";
    ctx.fillStyle = "#991b1b";
    ctx.font = "bold 26px monospace";
    ctx.fillText("(3.0%)", w - 40, 490);

    // Breakdown line (exact match to $3.00 70%/30% split HUD: $2.10 / $0.90)
    ctx.textAlign = "center";
    ctx.fillStyle = "#3f3f46";
    ctx.font = "bold 23px monospace";
    ctx.fillText("BANK $2.10  /  NETWORK $0.90", w / 2, 578);

    // Divider
    ctx.strokeStyle = "#18181b";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(36, 634);
    ctx.lineTo(w - 36, 634);
    ctx.stroke();

    // Total
    ctx.textAlign = "left";
    ctx.fillStyle = "#09090b";
    ctx.font = "900 46px monospace";
    ctx.fillText("TOTAL", 42, 712);
    ctx.textAlign = "right";
    ctx.fillText("$100.00", w - 42, 712);

    // Barcode
    let bx = 56;
    ctx.fillStyle = "#18181b";
    while (bx < w - 56) {
      const bw = 3 + Math.floor(rng() * 7);
      ctx.fillRect(bx, 780, bw, 138);
      bx += bw + 4 + Math.floor(rng() * 6);
    }

    ctx.textAlign = "center";
    ctx.fillStyle = "#52525b";
    ctx.font = "bold 22px monospace";
    ctx.fillText("CUSTOMER COPY", w / 2, 966);
    ctx.textAlign = "left";
  });
}

function makeRollSideTex(): THREE.CanvasTexture {
  return createCanvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#eae4d8";
    ctx.fillRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    for (let r = 24; r < w * 0.49; r += 5) {
      ctx.strokeStyle = r % 10 === 0 ? "#c8bfb0" : "#ded7c9";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = "#27272a";
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.fill();
  });
}

function createSpurGearGeometry(
  outerR: number,
  rootR: number,
  teeth: number,
  thickness: number
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.22;
    const a2 = a0 + step * 0.32;
    const a3 = a0 + step * 0.56;
    const a4 = a0 + step * 0.66;
    if (i === 0) shape.moveTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
    else shape.lineTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
    shape.lineTo(Math.cos(a1) * rootR, Math.sin(a1) * rootR);
    shape.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    shape.lineTo(Math.cos(a3) * outerR, Math.sin(a3) * outerR);
    shape.lineTo(Math.cos(a4) * rootR, Math.sin(a4) * rootR);
  }
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, rootR * 0.28, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.002,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.center();
  return geo;
}

function createSerratedBladeGeometry(width: number, teeth: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const hw = width * 0.5;
  const toothW = width / teeth;
  shape.moveTo(-hw, -0.02);
  shape.lineTo(hw, -0.02);
  shape.lineTo(hw, 0.004);
  for (let i = teeth - 1; i >= 0; i--) {
    const xBase = -hw + i * toothW;
    shape.lineTo(xBase + toothW * 0.5, 0.022);
    shape.lineTo(xBase, 0.004);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.007,
    bevelEnabled: false,
  });
  geo.center();
  return geo;
}

export function buildReceiptPrinterRig(seed = 202): RigHandle {
  const root = new THREE.Group();
  const metal = makeBrushedDarkTex("#28303e", seed);
  const receiptTex = makeThermalReceiptTex(seed + 7);
  receiptTex.wrapS = THREE.ClampToEdgeWrapping;
  receiptTex.wrapT = THREE.ClampToEdgeWrapping;
  const rollSideTex = makeRollSideTex();

  // World-space clipping plane synced every update()
  const localSlicePlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0.36);
  const worldSlicePlane = new THREE.Plane();
  const _matWorld = new THREE.Matrix4();

  const bodyStaticMat = new THREE.MeshStandardMaterial({
    map: metal.map,
    bumpMap: metal.bumpMap,
    bumpScale: 0.006,
    color: 0x2a3140,
    metalness: 0.52,
    roughness: 0.4,
  });

  const hoodMat = new THREE.MeshStandardMaterial({
    map: metal.map,
    bumpMap: metal.bumpMap,
    bumpScale: 0.006,
    color: 0x3b4455,
    metalness: 0.58,
    roughness: 0.34,
    clippingPlanes: [worldSlicePlane],
    clipShadows: true,
    side: THREE.DoubleSide,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd09e40,
    metalness: 0.9,
    roughness: 0.25,
  });

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xbcc6d4,
    metalness: 0.9,
    roughness: 0.26,
  });

  const clippedSteelMat = new THREE.MeshStandardMaterial({
    color: 0xbcc6d4,
    metalness: 0.9,
    roughness: 0.26,
    clippingPlanes: [worldSlicePlane],
    clipShadows: true,
    side: THREE.DoubleSide,
  });

  const clippedRubberMat = new THREE.MeshStandardMaterial({
    color: 0x15181f,
    roughness: 0.88,
    metalness: 0.04,
    clippingPlanes: [worldSlicePlane],
    clipShadows: true,
    side: THREE.DoubleSide,
  });

  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x15181f,
    roughness: 0.88,
    metalness: 0.04,
  });

  // 4 rubber feet seated flush at y = 0
  const footGeo = new THREE.CylinderGeometry(0.032, 0.036, 0.022, 16);
  for (const [fx, fz] of [
    [-0.24, -0.20],
    [0.24, -0.20],
    [-0.24, 0.20],
    [0.24, 0.20],
  ] as const) {
    const foot = new THREE.Mesh(footGeo, rubberMat);
    foot.position.set(fx, 0.011, fz);
    foot.castShadow = true;
    foot.receiveShadow = true;
    root.add(foot);
  }

  // Heavy lower chassis base (always solid opaque grounded anchor)
  const lowerBase = new THREE.Mesh(
    createRoundedBoxGeometry(0.60, 0.145, 0.52, 0.036, 0.012),
    bodyStaticMat
  );
  lowerBase.position.set(0, 0.092, 0);
  lowerBase.castShadow = true;
  lowerBase.receiveShadow = true;
  root.add(lowerBase);

  // Inner dark shadow bay walls
  const bayFloor = new THREE.Mesh(
    new THREE.BoxGeometry(0.50, 0.016, 0.42),
    new THREE.MeshStandardMaterial({ color: 0x0f131b, roughness: 0.9 })
  );
  bayFloor.position.set(0, 0.168, 0);
  root.add(bayFloor);

  // Front fascia panel indicators (on lower base so always visible!)
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x22c55e,
    emissiveIntensity: 1.4,
    roughness: 0.25,
  });
  const powerLed = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.012, 0.01), ledMat);
  powerLed.position.set(-0.20, 0.108, 0.262);
  root.add(powerLed);

  const feedBtn = new THREE.Mesh(
    createRoundedBoxGeometry(0.068, 0.026, 0.018, 0.006, 0.003),
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.4,
      metalness: 0.2,
    })
  );
  feedBtn.position.set(0.20, 0.108, 0.262);
  root.add(feedBtn);

  // ---------- HINGED / CLIPPABLE UPPER HOOD ----------
  const hoodPivot = new THREE.Group();
  hoodPivot.position.set(0, 0.165, -0.255); // realistic rear clamshell hinge!
  root.add(hoodPivot);

  const hoodShape = new THREE.Shape();
  hoodShape.moveTo(0.0, 0.0); // rear bottom hinge
  hoodShape.lineTo(0.51, 0.0); // front bottom lip
  hoodShape.lineTo(0.51, 0.145); // front lower wall
  hoodShape.lineTo(0.41, 0.265); // angled exit bevel
  hoodShape.lineTo(0.06, 0.275); // flat top rear crown
  hoodShape.lineTo(0.0, 0.165); // rounded rear curve
  hoodShape.closePath();

  const hoodGeo = new THREE.ExtrudeGeometry(hoodShape, {
    depth: 0.56,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.016,
    bevelSegments: 3,
    curveSegments: 8,
  });
  hoodGeo.center();
  hoodGeo.rotateY(-Math.PI * 0.5);
  hoodGeo.computeVertexNormals();

  const hoodMesh = new THREE.Mesh(hoodGeo, hoodMat);
  hoodMesh.position.set(0, 0.135, 0.255);
  hoodMesh.castShadow = true;
  hoodMesh.receiveShadow = true;
  hoodPivot.add(hoodMesh);

  // Dark matte inner wall liner + crisp cut trim so sliced front-right shroud shows thick housing wall
  const hoodInnerMat = new THREE.MeshStandardMaterial({
    color: 0x202733,
    roughness: 0.82,
    metalness: 0.18,
    clippingPlanes: [worldSlicePlane],
    clipShadows: true,
    side: THREE.BackSide,
  });
  const hoodInner = new THREE.Mesh(hoodGeo, hoodInnerMat);
  hoodInner.position.set(0, 0.135, 0.255);
  hoodInner.scale.set(0.955, 0.945, 0.955);
  hoodPivot.add(hoodInner);

  // Recessed paper slot bezel cut across upper crown (clips cleanly with angled shroud cutaway!)
  const slotTrim = new THREE.Mesh(
    new THREE.BoxGeometry(0.44, 0.022, 0.044),
    clippedRubberMat
  );
  slotTrim.position.set(0, 0.274, 0.36);
  hoodPivot.add(slotTrim);

  // Steel serrated tear blade right along front edge of exit slot (clips cleanly with shroud!)
  const tearBlade = new THREE.Mesh(
    createSerratedBladeGeometry(0.41, 18),
    clippedSteelMat
  );
  tearBlade.position.set(0, 0.285, 0.382);
  tearBlade.rotation.x = -0.25;
  hoodPivot.add(tearBlade);

  // Crisp dark machined cut-trim bezel matching the exact angled front-right slice plane
  // Plane n=(-0.77,0,-0.64).normalize(), d=0.04 enters front wall at (-0.160, +0.255) & exits rear at (+0.264, -0.255)
  const cutTrimMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    emissive: 0x1e293b,
    emissiveIntensity: 0.16,
    metalness: 0.35,
    roughness: 0.58,
  });
  const cutTrimGroup = new THREE.Group();
  const addTrimSeg = (a: THREE.Vector3, b: THREE.Vector3, thick = 0.018) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const seg = new THREE.Mesh(new THREE.BoxGeometry(len, thick, thick), cutTrimMat);
    seg.position.addVectors(a, b).multiplyScalar(0.5);
    seg.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize());
    cutTrimGroup.add(seg);
  };
  const pFrontBot = new THREE.Vector3(-0.160, 0.165, 0.255);
  const pFrontMid = new THREE.Vector3(-0.160, 0.310, 0.255);
  const pCrownFront = new THREE.Vector3(-0.077, 0.432, 0.155);
  const pCrownRear = new THREE.Vector3(0.214, 0.440, -0.195);
  const pRearMid = new THREE.Vector3(0.264, 0.330, -0.255);
  const pRearBot = new THREE.Vector3(0.264, 0.165, -0.255);
  addTrimSeg(pFrontBot, pFrontMid);
  addTrimSeg(pFrontMid, pCrownFront);
  addTrimSeg(pCrownFront, pCrownRear);
  addTrimSeg(pCrownRear, pRearMid);
  addTrimSeg(pRearMid, pRearBot);
  addTrimSeg(pRearBot, pFrontBot, 0.014);
  cutTrimGroup.visible = false;
  root.add(cutTrimGroup);

  // Side manual feed thumbwheel on right axle (with solid steel shaft into chassis!)
  const wheelGeo = createSpurGearGeometry(0.062, 0.054, 20, 0.02);
  const thumbWheel = new THREE.Mesh(wheelGeo, steelMat);
  thumbWheel.rotation.y = Math.PI * 0.5;
  thumbWheel.position.set(0.325, 0.365, 0.105);
  root.add(thumbWheel);
  const wheelAxleGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.14, 12);
  wheelAxleGeo.rotateZ(Math.PI * 0.5);
  const wheelAxle = new THREE.Mesh(wheelAxleGeo, steelMat);
  wheelAxle.position.set(0.258, 0.365, 0.105);
  root.add(wheelAxle);

  // Subtle vertical hinge guide pins (visible when hood explodes open)
  const guideGroup = new THREE.Group();
  const guideMat = new THREE.MeshBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.55,
  });
  for (const gx of [-0.22, 0.22]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.18, 6), guideMat);
    rod.position.set(gx, 0.25, -0.22);
    guideGroup.add(rod);
  }
  guideGroup.visible = false;
  root.add(guideGroup);

  // ---------- INTERNAL CUTAWAY MECHANISM ----------
  // 1. White thermal paper roll with realistic spiral edge texture
  const paperRollGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.38, 28);
  paperRollGeo.rotateZ(Math.PI * 0.5);
  const paperRollBodyMat = new THREE.MeshStandardMaterial({
    color: 0xf0ebe1,
    roughness: 0.9,
    metalness: 0.0,
  });
  const paperRollSideMat = new THREE.MeshStandardMaterial({
    map: rollSideTex,
    roughness: 0.85,
  });
  const paperRoll = new THREE.Mesh(paperRollGeo, [
    paperRollBodyMat,
    paperRollSideMat,
    paperRollSideMat,
  ]);
  paperRoll.position.set(-0.04, 0.295, -0.095);
  paperRoll.castShadow = true;
  root.add(paperRoll);

  // Spindle shaft through roll
  const spindleGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.46, 12);
  spindleGeo.rotateZ(Math.PI * 0.5);
  const spindle = new THREE.Mesh(spindleGeo, steelMat);
  spindle.position.copy(paperRoll.position);
  root.add(spindle);

  // 2. Black rubber platen roller directly at printhead nip
  const platenGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.42, 20);
  platenGeo.rotateZ(Math.PI * 0.5);
  const platen = new THREE.Mesh(platenGeo, rubberMat);
  platen.position.set(-0.04, 0.365, 0.105);
  root.add(platen);

  // 3. Meshed Brass Stepper Gear Train (exact pitch-radius center distances!)
  const gearTrain = new THREE.Group();
  gearTrain.position.set(0.212, 0.285, 0.048);
  root.add(gearTrain);

  const motorBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.044, 0.044, 0.082, 18),
    bodyStaticMat
  );
  motorBody.rotation.z = Math.PI * 0.5;
  motorBody.position.set(-0.048, -0.072, -0.054);
  gearTrain.add(motorBody);

  // Gear 1 (12t drive pinion, pitchR 0.042)
  const g1 = new THREE.Mesh(createSpurGearGeometry(0.049, 0.035, 12, 0.018), brassMat);
  g1.rotation.y = Math.PI * 0.5;
  g1.position.set(0.005, -0.072, -0.054);
  gearTrain.add(g1);

  // Gear 2 (16t idler meshed with g1: dist 0.0976 vs 0.042+0.056=0.098)
  const g2 = new THREE.Mesh(createSpurGearGeometry(0.064, 0.048, 16, 0.018), brassMat);
  g2.rotation.y = Math.PI * 0.5;
  g2.position.set(0.005, -0.004, 0.016);
  gearTrain.add(g2);

  // Gear 3 (12t platen driver coaxial with platen at y=+0.080, z=+0.065: dist 0.0972 vs 0.056+0.0415=0.0975)
  const g3 = new THREE.Mesh(createSpurGearGeometry(0.046, 0.037, 12, 0.018), steelMat);
  g3.rotation.y = Math.PI * 0.5;
  g3.position.set(0.005, 0.08, 0.065);
  gearTrain.add(g3);

  // 4. Micro-heating element ceramic printhead scorching the red fee row (flush on front of receipt!)
  const printheadGroup = new THREE.Group();
  printheadGroup.position.set(-0.04, 0.398, 0.128);
  printheadGroup.rotation.x = 0.18;
  root.add(printheadGroup);

  const headBlock = new THREE.Mesh(
    createRoundedBoxGeometry(0.41, 0.022, 0.028, 0.004, 0.002),
    steelMat
  );
  headBlock.position.set(0, 0.014, 0.002);
  printheadGroup.add(headBlock);

  const heaterStripMat = new THREE.MeshStandardMaterial({
    color: 0xff6b2b,
    emissive: 0xff3b00,
    emissiveIntensity: 0.9,
    roughness: 0.24,
    metalness: 0.18,
  });
  // Glowing ceramic thermal heater bar pressing flush against the front of the receipt at z≈0.111!
  const heaterStrip = new THREE.Mesh(
    new THREE.BoxGeometry(0.385, 0.016, 0.018),
    heaterStripMat
  );
  heaterStrip.position.set(0, -0.006, -0.006);
  printheadGroup.add(heaterStrip);

  // Crisp glowing thermal heater resistor dots along front-facing bar (zero glare blob!)
  const dotGeo = new THREE.BoxGeometry(0.016, 0.011, 0.008);
  const dotMat = new THREE.MeshStandardMaterial({
    color: 0xffc45c,
    emissive: 0xff2a00,
    emissiveIntensity: 1.1,
    roughness: 0.22,
  });
  const heaterDots = new THREE.InstancedMesh(dotGeo, dotMat, 14);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 14; i++) {
    dummy.position.set(-0.172 + i * 0.0265, -0.006, 0.004);
    dummy.updateMatrix();
    heaterDots.setMatrixAt(i, dummy.matrix);
  }
  heaterDots.instanceMatrix.needsUpdate = true;
  printheadGroup.add(heaterDots);

  // ---------- DYNAMIC CONTINUOUS THERMAL PAPER RIBBON (ZERO SQUASHING!) ----------
  const ROWS = 14;
  const paperW = 0.36;
  const fullLen = 0.58; // total printed height emerging cleanly to y <= 1.01
  const paperGeo = new THREE.PlaneGeometry(paperW, fullLen, 1, ROWS);
  const posAttr = paperGeo.attributes.position as THREE.BufferAttribute;
  const uvAttr = paperGeo.attributes.uv as THREE.BufferAttribute;

  const receiptMat = new THREE.MeshStandardMaterial({
    map: receiptTex,
    roughness: 0.88,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const receiptMesh = new THREE.Mesh(paperGeo, receiptMat);
  receiptMesh.position.set(-0.04, 0, 0);
  receiptMesh.castShadow = true;
  receiptMesh.receiveShadow = true;
  root.add(receiptMesh);

  // Update curved ribbon vertices & UVs cleanly so text ALWAYS prints sharp at the slot/printhead
  const updatePaperStrip = (visibleLen: number, curlWave: number) => {
    const safeLen = Math.max(0.14, visibleLen);
    for (let r = 0; r <= ROWS; r++) {
      // s = 0 is bottom (at printhead y = 0.365), s = 1 is top leading tip!
      const s = 1 - r / ROWS;
      const distFromHead = s * safeLen;
      const y = 0.37 + distFromHead * 0.96 - Math.pow(distFromHead, 2.2) * 0.14;
      const z =
        0.105 +
        distFromHead * 0.24 -
        Math.pow(distFromHead, 2.0) * 0.34 +
        Math.sin(distFromHead * 7.0 + curlWave) * 0.006 * s;

      // Exact unstretched texture coordinate: top tip = 1.0 (CORNER MARKET), downward at exact 1:1 scale
      const distFromTip = safeLen - distFromHead;
      const v = clamp(1.0 - distFromTip / fullLen, 0.01, 0.99);

      for (let c = 0; c <= 1; c++) {
        const vi = r * 2 + c;
        const x = c === 0 ? -paperW * 0.5 : paperW * 0.5;
        posAttr.setXYZ(vi, x, y, z);
        uvAttr.setXY(vi, c === 0 ? 0 : 1, v);
      }
    }
    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
    paperGeo.computeVertexNormals();
  };

  // Faint internal bridge strip from paper roll to printhead nip
  const feedBridge = new THREE.Mesh(
    new THREE.PlaneGeometry(paperW, 0.21),
    paperRollBodyMat
  );
  feedBridge.position.set(-0.04, 0.34, 0.01);
  feedBridge.rotation.x = 1.15;
  feedBridge.material.side = THREE.DoubleSide;
  root.add(feedBridge);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(-0.02, 0.54, 0.08);
  root.add(focusAnchor);

  const update = ({
    time,
    localProgress,
    beat,
    xray,
    payoff,
    cutawayStyle = "cross_section",
  }: RigUpdateState) => {
    const xk = clamp(xray);
    const openK = easeIO(xk);

    // Feed receipt smoothly from header -> subtotal -> red hidden fee -> total
    let feed = 0.36;
    if (beat === "establishing") {
      feed = lerp(0.18, 0.54, easeIO(localProgress));
    } else if (beat === "xray") {
      // Advance directly across the HIDDEN SWIPE FEE +$3.00 row while opening cutaway!
      feed = lerp(0.54, 0.88, easeIO(sstep(0.05, 0.92, localProgress)));
    } else if (beat === "result") {
      feed = lerp(0.72, 1.0, easeIO(clamp(localProgress * 1.15)));
    } else {
      feed = 0.96;
    }

    updatePaperStrip(feed * fullLen, time * 1.1);

    // Synchronous rotation of paper roll, platen, thumbwheel & 3 meshed brass gears!
    const feedAngle = feed * 11.5;
    paperRoll.rotation.x = -feedAngle * 0.55;
    platen.rotation.x = -feedAngle * 1.6;
    thumbWheel.rotation.z = -feedAngle * 1.6;
    g1.rotation.z = feedAngle * 2.4;
    g2.rotation.z = -g1.rotation.z * (12 / 16);
    g3.rotation.z = -g2.rotation.z * (16 / 12);

    // Pulse ceramic printhead intensely when scorching HIDDEN SWIPE FEE (+$3.00) or in proof beat
    const feeScorch =
      beat === "xray"
        ? sstep(0.08, 0.32, localProgress) * (1 - sstep(0.88, 1.0, localProgress) * 0.25)
        : beat === "result"
          ? 1.0
          : 0.22;
    const heat = (0.55 + feeScorch * 2.1 + payoff * 0.55) * (0.88 + 0.12 * Math.sin(time * 16.0));
    heaterStripMat.emissiveIntensity = heat;
    dotMat.emissiveIntensity = heat * 1.25;

    // Status LED shifts emerald -> amber/red when scorching hidden fee
    if (feeScorch > 0.45) {
      ledMat.color.setHex(0xff5e3a);
      ledMat.emissive.setHex(0xff5e3a);
      ledMat.emissiveIntensity = 1.4 + 0.4 * Math.sin(time * 10);
    } else {
      ledMat.color.setHex(0x22c55e);
      ledMat.emissive.setHex(0x22c55e);
      ledMat.emissiveIntensity = 1.2;
    }

    // ---- Cutaway hood modes ----
    const isClip = cutawayStyle === "cross_section";
    const isExploded = cutawayStyle === "exploded";
    const isGhost = cutawayStyle === "xray_shell";

    if (isClip) {
      // Diagonal front-right corner shroud cutaway exposes BOTH the 3-gear brass train AND red thermal heater bar!
      const clipNormal = new THREE.Vector3(-0.77, 0, -0.64).normalize();
      const clipDist = lerp(0.48, 0.04, openK);
      localSlicePlane.set(clipNormal, clipDist);
      hoodPivot.position.set(0, 0.165, -0.255);
      hoodPivot.rotation.set(0, 0, 0);
      hoodMat.transparent = false;
      hoodMat.opacity = 1;
      hoodMat.depthWrite = true;
      hoodInnerMat.transparent = false;
      hoodInnerMat.opacity = 1;
      hoodInnerMat.depthWrite = true;
      clippedSteelMat.transparent = false;
      clippedSteelMat.opacity = 1;
      clippedRubberMat.transparent = false;
      clippedRubberMat.opacity = 1;
      cutTrimGroup.visible = openK > 0.85;
      guideGroup.visible = false;
    } else if (isExploded) {
      // Hinged clamshell lifts & pivots cleanly upward exposing full internal mechanism!
      localSlicePlane.set(new THREE.Vector3(-1, 0, 0), 10);
      hoodPivot.position.set(0, 0.165 + 0.16 * openK, -0.255 - 0.06 * openK);
      hoodPivot.rotation.set(-0.62 * openK, 0, 0);
      hoodMat.transparent = false;
      hoodMat.opacity = 1;
      hoodMat.depthWrite = true;
      hoodInnerMat.transparent = false;
      hoodInnerMat.opacity = 1;
      hoodInnerMat.depthWrite = true;
      cutTrimGroup.visible = false;
      guideGroup.visible = openK > 0.06;
    } else if (isGhost) {
      // Neutral dark charcoal translucent hood (zero milky teal gelatin!)
      localSlicePlane.set(new THREE.Vector3(-1, 0, 0), 10);
      hoodPivot.position.set(0, 0.165, -0.255);
      hoodPivot.rotation.set(0, 0, 0);
      hoodMat.transparent = openK > 0.03;
      hoodMat.opacity = lerp(1, 0.26, openK);
      hoodMat.depthWrite = openK < 0.42;
      hoodMat.color.setHex(openK > 0.08 ? 0x182232 : 0x3b4455);
      hoodInnerMat.transparent = openK > 0.03;
      hoodInnerMat.opacity = lerp(1, 0.18, openK);
      hoodInnerMat.depthWrite = openK < 0.42;
      cutTrimGroup.visible = false;
      guideGroup.visible = false;
    }

    root.updateWorldMatrix(true, false);
    _matWorld.copy(root.matrixWorld);
    worldSlicePlane.copy(localSlicePlane).applyMatrix4(_matWorld);
  };

  return {
    id: "receipt_printer",
    root,
    focusAnchor,
    heroHeight: 0.56,
    update,
  };
}
