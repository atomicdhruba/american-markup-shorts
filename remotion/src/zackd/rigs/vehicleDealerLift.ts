import * as THREE from "three";
import type { MacroRigHandle, MacroRigUpdateState } from "../macroRigs";
import {
  buildPropCacheKey,
  cleanPropText,
  deriveRatioFromItems,
  drawDynamicReceiptCanvas,
  drawDynamicScreenCanvas,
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

function makeCoupeBodyGeo(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  // Aerodynamic low-poly EV coupe side silhouette with front & rear wheel arch cutouts
  s.moveTo(0.37, 0.078);
  s.lineTo(0.388, 0.118);
  s.lineTo(0.352, 0.156);
  s.lineTo(0.175, 0.194);
  s.lineTo(0.09, 0.205);
  s.lineTo(-0.22, 0.205);
  s.lineTo(-0.365, 0.204);
  s.lineTo(-0.382, 0.132);
  s.lineTo(-0.352, 0.078);
  // Rear wheel arch cutout around x = -0.225, y = 0.074, r = 0.088
  s.lineTo(-0.312, 0.074);
  s.absarc(-0.225, 0.074, 0.088, Math.PI, 0, true);
  // Lower rocker skirt
  s.lineTo(0.137, 0.074);
  // Front wheel arch cutout around x = +0.225, y = 0.074, r = 0.088
  s.absarc(0.225, 0.074, 0.088, Math.PI, 0, true);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.26,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.01,
    bevelSegments: 1,
    curveSegments: 4,
  });
  // Center along Z only so local Y wheel/chassis heights stay exact
  geo.translate(0, 0, -0.13);
  geo.computeVertexNormals();
  return geo;
}

function makeCoupeCanopyGeo(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0.168, 0.192);
  s.lineTo(0.032, 0.288);
  s.lineTo(-0.105, 0.288);
  s.lineTo(-0.275, 0.205);
  s.lineTo(-0.24, 0.192);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.008,
    bevelSegments: 1,
    curveSegments: 3,
  });
  geo.translate(0, 0, -0.11);
  geo.computeVertexNormals();
  return geo;
}

function makeWheelSpokeGeo(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const spokes = 5;
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    const da = 0.16;
    const r0 = 0.014;
    const r1 = 0.05;
    const p0x = Math.cos(a - da) * r0;
    const p0y = Math.sin(a - da) * r0;
    if (i === 0) s.moveTo(p0x, p0y);
    else s.lineTo(p0x, p0y);
    s.lineTo(Math.cos(a - da * 0.55) * r1, Math.sin(a - da * 0.55) * r1);
    s.lineTo(Math.cos(a + da * 0.55) * r1, Math.sin(a + da * 0.55) * r1);
    s.lineTo(Math.cos(a + da) * r0, Math.sin(a + da) * r0);
  }
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.014,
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

export function buildVehicleDealerLiftRig(seed = 860): MacroRigHandle {
  const root = new THREE.Group();
  root.name = "vehicle_dealer_lift";

  const CAR_X = -0.29;
  const CAR_Z = 0.05;
  const SHELL_HALF_Z = 0.155;
  const SLAT_COUNT = 12;

  // Clip plane slices away the front +Z side of the coupe shell to reveal EV internals
  const localClipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0.28);
  const worldClipPlane = localClipPlane.clone();
  const normalMatrix = new THREE.Matrix3();

  // Cached showroom epoxy floor grain bump (zero per-frame redraws)
  const floorBump = getCachedPropTexture(
    `dealer_floor_bump|${seed}`,
    128,
    128,
    (ctx, w, h) => {
      const r = mulberry32(seed + 17);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 420; i++) {
        const v = r() < 0.5 ? 100 : 158;
        ctx.fillStyle = `rgba(${v},${v},${v},0.28)`;
        ctx.fillRect(r() * w, r() * h, 2, 2);
      }
    },
    { srgb: false, repeat: [2, 2] }
  );

  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x1c222c,
    bumpMap: floorBump,
    bumpScale: 0.009,
    metalness: 0.2,
    roughness: 0.72,
  });

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x9aa8bc,
    metalness: 0.88,
    roughness: 0.28,
  });

  const aluminumMat = new THREE.MeshStandardMaterial({
    color: 0xb6c2d2,
    metalness: 0.84,
    roughness: 0.3,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x111722,
    metalness: 0.38,
    roughness: 0.66,
  });

  const safetyAmberMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    metalness: 0.18,
    roughness: 0.48,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x16191f,
    metalness: 0.05,
    roughness: 0.88,
  });

  const copperMotorMat = new THREE.MeshStandardMaterial({
    color: 0xd46b28,
    emissive: 0xd45b18,
    emissiveIntensity: 0.28,
    metalness: 0.9,
    roughness: 0.26,
  });

  const batteryTealMat = new THREE.MeshStandardMaterial({
    color: 0x14b8a6,
    emissive: 0x0d9488,
    emissiveIntensity: 0.62,
    metalness: 0.22,
    roughness: 0.32,
  });

  const batteryOrangeMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xea580c,
    emissiveIntensity: 0.58,
    metalness: 0.22,
    roughness: 0.32,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xe0f2fe,
    emissiveIntensity: 0.75,
    roughness: 0.26,
    metalness: 0.1,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
  });

  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 0.75,
    roughness: 0.28,
    metalness: 0.1,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
  });

  // Focal MeshPhysicalMaterial #1: aerodynamic coupe/EV body shell with front +Z cutaway
  const carBodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x2d5072,
    metalness: 0.48,
    roughness: 0.24,
    clearcoat: 0.72,
    clearcoatRoughness: 0.16,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  // Focal MeshPhysicalMaterial #2: smoked greenhouse canopy sliced by the same plane
  const glassCanopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x628ea8,
    metalness: 0.12,
    roughness: 0.14,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
  });

  const screenMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.24,
    roughness: 0.9,
    metalness: 0.0,
  });

  const stackMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.32,
    metalness: 0.2,
  });

  // --- Grounded showroom / service bay plinth flush at y = 0 ---
  const bayPlinth = new THREE.Mesh(
    new THREE.BoxGeometry(1.44, 0.046, 0.82),
    plinthMat
  );
  bayPlinth.position.set(0, 0.023, 0);
  bayPlinth.castShadow = true;
  bayPlinth.receiveShadow = true;
  root.add(bayPlinth);

  const dummy = new THREE.Object3D();
  // Instanced safety bay trim plates on floor deck
  const grateGeo = new THREE.BoxGeometry(0.14, 0.006, 0.032);
  const floorPlates = new THREE.InstancedMesh(grateGeo, safetyAmberMat, 6);
  for (let i = 0; i < 6; i++) {
    dummy.position.set(-0.56 + i * 0.14, 0.049, 0.34);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    floorPlates.setMatrixAt(i, dummy.matrix);
  }
  floorPlates.instanceMatrix.needsUpdate = true;
  root.add(floorPlates);

  // --- Twin rear offset hydraulic gantry columns (leaves front +Z cutaway 100% open!) ---
  const liftFrameGroup = new THREE.Group();
  root.add(liftFrameGroup);

  const colGeo = new THREE.BoxGeometry(0.068, 0.58, 0.064);
  const pistonGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.52, 10);
  const basePlateGeo = new THREE.BoxGeometry(0.13, 0.016, 0.12);
  for (const cx of [CAR_X - 0.19, CAR_X + 0.19] as const) {
    const col = new THREE.Mesh(colGeo, steelMat);
    col.position.set(cx, 0.336, -0.26);
    col.castShadow = true;
    col.receiveShadow = true;
    liftFrameGroup.add(col);

    const piston = new THREE.Mesh(pistonGeo, aluminumMat);
    piston.position.set(cx, 0.31, -0.215);
    liftFrameGroup.add(piston);

    const foot = new THREE.Mesh(basePlateGeo, darkTrimMat);
    foot.position.set(cx, 0.054, -0.26);
    liftFrameGroup.add(foot);
  }

  const headerBeam = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.044, 0.062),
    darkTrimMat
  );
  headerBeam.position.set(CAR_X, 0.628, -0.26);
  headerBeam.castShadow = true;
  liftFrameGroup.add(headerBeam);

  // --- Elevating Hydraulic Lift Carriage & Brushed Steel Runway Rails ---
  const liftCarriage = new THREE.Group();
  liftCarriage.position.set(CAR_X, 0.18, CAR_Z);
  root.add(liftCarriage);

  // Rear cantilever lift arms connecting columns (local z = -0.31) to runway rails (local z = ±0.125)
  const armGeo = new THREE.BoxGeometry(0.052, 0.026, 0.48);
  for (const ax of [-0.19, 0.19] as const) {
    const arm = new THREE.Mesh(armGeo, steelMat);
    arm.position.set(ax, -0.016, -0.09);
    arm.castShadow = true;
    liftCarriage.add(arm);

    const collar = new THREE.Mesh(
      new THREE.BoxGeometry(0.088, 0.072, 0.086),
      safetyAmberMat
    );
    collar.position.set(ax, 0.0, -0.31);
    liftCarriage.add(collar);
  }

  // Dual brushed-steel drive-on lift rails (top surface at local y = 0.014)
  const railGeo = new THREE.BoxGeometry(0.68, 0.028, 0.072);
  const stopGeo = new THREE.BoxGeometry(0.022, 0.028, 0.072);
  for (const rz of [-0.125, 0.125] as const) {
    const rail = new THREE.Mesh(railGeo, aluminumMat);
    rail.position.set(0, 0, rz);
    rail.castShadow = true;
    rail.receiveShadow = true;
    liftCarriage.add(rail);

    const frontStop = new THREE.Mesh(stopGeo, safetyAmberMat);
    frontStop.position.set(0.34, 0.016, rz);
    liftCarriage.add(frontStop);

    const rearStop = new THREE.Mesh(stopGeo, safetyAmberMat);
    rearStop.position.set(-0.34, 0.016, rz);
    liftCarriage.add(rearStop);
  }

  // --- Stylized Coupe/EV perched flush on lift rails (local y = 0.014 is rail top) ---
  const carRoot = new THREE.Group();
  carRoot.position.set(0, 0.014, 0);
  liftCarriage.add(carRoot);

  // Internal Aluminum Chassis Rails & Crossmembers (always solid, exposed by cutaway)
  const chassisRailGeo = new THREE.BoxGeometry(0.64, 0.028, 0.032);
  for (const cz of [-0.088, 0.088] as const) {
    const rail = new THREE.Mesh(chassisRailGeo, aluminumMat);
    rail.position.set(0, 0.086, cz);
    rail.castShadow = true;
    carRoot.add(rail);
  }
  const crossGeo = new THREE.BoxGeometry(0.036, 0.024, 0.19);
  for (const cx of [-0.225, 0, 0.225] as const) {
    const cross = new THREE.Mesh(crossGeo, aluminumMat);
    cross.position.set(cx, 0.086, 0);
    carRoot.add(cross);
  }

  // Battery Pack Tray + 12 Glowing Teal / Orange Battery Cell Modules
  const packTray = new THREE.Mesh(
    new THREE.BoxGeometry(0.30, 0.032, 0.205),
    darkTrimMat
  );
  packTray.position.set(0, 0.084, 0);
  carRoot.add(packTray);

  const cellGeo = new THREE.BoxGeometry(0.04, 0.036, 0.082);
  const tealCells = new THREE.InstancedMesh(cellGeo, batteryTealMat, 6);
  const orangeCells = new THREE.InstancedMesh(cellGeo, batteryOrangeMat, 6);
  let tIdx = 0;
  let oIdx = 0;
  for (let gx = 0; gx < 6; gx++) {
    const cx = -0.115 + gx * 0.046;
    for (let gz = 0; gz < 2; gz++) {
      const cz = gz === 0 ? -0.046 : 0.046;
      dummy.position.set(cx, 0.106, cz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      if ((gx + gz) % 2 === 0) {
        tealCells.setMatrixAt(tIdx++, dummy.matrix);
      } else {
        orangeCells.setMatrixAt(oIdx++, dummy.matrix);
      }
    }
  }
  tealCells.instanceMatrix.needsUpdate = true;
  orangeCells.instanceMatrix.needsUpdate = true;
  carRoot.add(tealCells, orangeCells);

  // Rear & Front Copper Electric Motor Housings + Cooling Ribs + HV Orange Busbars
  const rearMotor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.052, 0.14, 14),
    copperMotorMat
  );
  rearMotor.rotation.x = Math.PI / 2;
  rearMotor.position.set(-0.225, 0.108, 0);
  rearMotor.castShadow = true;
  carRoot.add(rearMotor);

  const motorRibGeo = new THREE.TorusGeometry(0.053, 0.007, 6, 12);
  for (const rz of [-0.042, 0, 0.042] as const) {
    const rib = new THREE.Mesh(motorRibGeo, copperMotorMat);
    rib.position.set(-0.225, 0.108, rz);
    carRoot.add(rib);
  }

  const frontMotor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.042, 0.12, 12),
    copperMotorMat
  );
  frontMotor.rotation.x = Math.PI / 2;
  frontMotor.position.set(0.225, 0.104, 0);
  frontMotor.castShadow = true;
  carRoot.add(frontMotor);

  const hvBusL = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.012, 0.012), batteryOrangeMat);
  hvBusL.position.set(0, 0.128, 0.04);
  const hvBusR = hvBusL.clone();
  hvBusR.position.z = -0.04;
  carRoot.add(hvBusL, hvBusR);

  // Interior sculpted seats (exposed when shell opens)
  const seatBackGeo = new THREE.BoxGeometry(0.028, 0.092, 0.068);
  const seatPanGeo = new THREE.BoxGeometry(0.072, 0.022, 0.068);
  for (const sz of [-0.056, 0.056] as const) {
    const pan = new THREE.Mesh(seatPanGeo, darkTrimMat);
    pan.position.set(-0.02, 0.145, sz);
    const back = new THREE.Mesh(seatBackGeo, darkTrimMat);
    back.position.set(-0.055, 0.19, sz);
    back.rotation.z = 0.22;
    carRoot.add(pan, back);
  }

  // --- 4 Wheels with Rotating 5-Spoke Alloy Rims ---
  const wheelSpinners: THREE.Group[] = [];
  const frontWheelGroups: THREE.Group[] = [];
  const tireGeo = new THREE.CylinderGeometry(0.074, 0.074, 0.046, 16);
  const rimBarrelGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.048, 12);
  const spokeGeo = makeWheelSpokeGeo();
  const rotorGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.014, 12);

  const wheelCoords: readonly [number, number, boolean][] = [
    [0.225, 0.142, true],
    [-0.225, 0.142, true],
    [0.225, -0.142, false],
    [-0.225, -0.142, false],
  ];
  for (const [wx, wz, isFrontSide] of wheelCoords) {
    const wGroup = new THREE.Group();
    wGroup.position.set(wx, 0.074, wz);
    carRoot.add(wGroup);
    if (isFrontSide) {
      frontWheelGroups.push(wGroup);
    }

    const spinner = new THREE.Group();
    wGroup.add(spinner);
    wheelSpinners.push(spinner);

    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.rotation.x = Math.PI / 2;
    tire.castShadow = true;
    tire.receiveShadow = true;
    spinner.add(tire);

    const rim = new THREE.Mesh(rimBarrelGeo, darkTrimMat);
    rim.rotation.x = Math.PI / 2;
    spinner.add(rim);

    const spokeFace = new THREE.Mesh(spokeGeo, aluminumMat);
    spokeFace.position.z = isFrontSide ? 0.022 : -0.022;
    spinner.add(spokeFace);

    const rotor = new THREE.Mesh(rotorGeo, steelMat);
    rotor.rotation.x = Math.PI / 2;
    rotor.position.z = isFrontSide ? -0.004 : 0.004;
    wGroup.add(rotor);
  }

  // --- Aerodynamic Coupe/EV Body Shell & Glass Canopy (sliced via THREE.Plane) ---
  const clippedShellGroup = new THREE.Group();
  carRoot.add(clippedShellGroup);

  const bodyMesh = new THREE.Mesh(makeCoupeBodyGeo(), carBodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  clippedShellGroup.add(bodyMesh);

  const canopyGroup = new THREE.Group();
  clippedShellGroup.add(canopyGroup);
  const canopyMesh = new THREE.Mesh(makeCoupeCanopyGeo(), glassCanopyMat);
  canopyGroup.add(canopyMesh);

  const headlightBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.018, 0.022, 0.24),
    headlightMat
  );
  headlightBar.position.set(0.376, 0.142, 0);
  clippedShellGroup.add(headlightBar);

  const taillightBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.018, 0.02, 0.24),
    taillightMat
  );
  taillightBar.position.set(-0.376, 0.188, 0);
  clippedShellGroup.add(taillightBar);

  // Subtle brass cutaway rim indicator along X at sliceZ
  const sliceRimGroup = new THREE.Group();
  const sliceBar = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.01, 0.012), safetyAmberMat);
  sliceBar.position.set(0, 0.206, 0);
  sliceRimGroup.add(sliceBar);
  sliceRimGroup.visible = false;
  carRoot.add(sliceRimGroup);

  // Subtle guide rods shown only in exploded cutaway mode
  const guideGroup = new THREE.Group();
  guideGroup.visible = false;
  const guideMat = new THREE.MeshBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.45,
  });
  for (const gx of [-0.14, 0.14] as const) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.22, 6), guideMat);
    rod.position.set(gx, 0.22, -0.05);
    guideGroup.add(rod);
  }
  carRoot.add(guideGroup);

  // --- Side Matte Vertical Monroney Dealer Sticker Board (0-overlap clearance across all angles) ---
  const boardStanchion = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.024, 0.24, 10),
    steelMat
  );
  boardStanchion.position.set(0.48, 0.175, 0.05);
  boardStanchion.castShadow = true;
  root.add(boardStanchion);

  const boardFoot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.064, 0.07, 0.018, 12),
    darkTrimMat
  );
  boardFoot.position.set(0.48, 0.055, 0.05);
  root.add(boardFoot);

  const boardMount = new THREE.Group();
  boardMount.position.set(0.48, 0.485, 0.05);
  boardMount.rotation.set(-0.04, -0.14, 0);
  root.add(boardMount);

  const boardBezel = new THREE.Mesh(
    makeBevelBox(0.32, 0.39, 0.028, 0.02, 0.006),
    darkTrimMat
  );
  boardBezel.castShadow = true;
  boardMount.add(boardBezel);

  const boardPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.28, 0.348),
    screenMat
  );
  boardPlane.position.set(0, 0, 0.0155);
  boardMount.add(boardPlane);

  // --- Rising Monthly-Cost / Markup Stack seated clear BELOW board bottom (topY <= 0.21) ---
  const slatGeo = new THREE.BoxGeometry(0.13, 0.012, 0.095);
  const costSlats = new THREE.InstancedMesh(slatGeo, stackMat, SLAT_COUNT);
  costSlats.castShadow = true;
  costSlats.receiveShadow = true;
  root.add(costSlats);

  const markerMast = new THREE.Mesh(
    new THREE.BoxGeometry(0.014, 0.185, 0.014),
    steelMat
  );
  markerMast.position.set(0.605, 0.138, 0.26);
  root.add(markerMast);

  const markerJaw = new THREE.Mesh(
    new THREE.BoxGeometry(0.15, 0.012, 0.022),
    safetyAmberMat
  );
  markerJaw.position.set(0.53, 0.12, 0.26);
  root.add(markerJaw);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(0.0, 0.36, 0.04);
  root.add(focusAnchor);

  // Pre-allocated state & prop cache guard (zero per-frame redraws or allocations)
  let lastSlotKey = "";
  const tmpColor = new THREE.Color();
  const tierColors = ["#38bdf8", "#f59e0b", "#ef4444"];
  let tierScale = 1.0;

  const applyProps = (state: MacroRigUpdateState) => {
    const accent = safeHex(state.accentColor, "#ef4444");
    const variant = cleanPropText(state.propVariant, 24).toLowerCase();
    const useScreen = variant === "screen" || variant === "loan";
    const screenMode = state.beat === "establishing" ? "due" : "approved";
    const spec = {
      propTitle: state.propTitle || "DEALER STICKER",
      propMetric: state.propMetric || "$842/MO",
      propSublabel: state.propSublabel || "MARKET ADJUSTMENT",
      propVariant: state.propVariant,
      propItems:
        state.propItems && state.propItems.length > 0
          ? state.propItems
          : [
              { label: "MSRP BASE", value: "$38,900", highlight: false },
              { label: "DOC & PREP", value: "$2,495", highlight: false },
              { label: "MARKUP FEE", value: "$6,500", highlight: true },
            ],
      accentColor: accent,
      seed,
    };
    const slotKey = `${useScreen ? screenMode : "receipt"}|${buildPropCacheKey("vehicle_dealer_lift", spec)}`;
    if (slotKey === lastSlotKey) {
      return;
    }
    lastSlotKey = slotKey;

    const tex = getCachedPropTexture(
      `dealer_board|${slotKey}`,
      288,
      384,
      (ctx, w, h) => {
        if (useScreen) {
          drawDynamicScreenCanvas(ctx, w, h, spec, screenMode);
        } else {
          drawDynamicReceiptCanvas(ctx, w, h, spec);
        }
      }
    );
    screenMat.map = tex;
    screenMat.emissiveMap = tex;
    screenMat.needsUpdate = true;

    const ratio = clamp(
      state.propRatio ?? deriveRatioFromItems(spec.propItems, spec.propMetric, 0.62),
      0.2,
      0.92
    );
    tierScale = clamp(0.86 + ratio * 0.36, 0.88, 1.2);
    tierColors[2] = accent;

    for (let i = 0; i < SLAT_COUNT; i++) {
      tmpColor.set(tierColors[Math.floor(i / 4)]);
      costSlats.setColorAt(i, tmpColor);
    }
    if (costSlats.instanceColor) {
      costSlats.instanceColor.needsUpdate = true;
    }
  };

  const update = (state: MacroRigUpdateState) => {
    applyProps(state);

    const { time, beat, xray, payoff, cutawayStyle = "cross_section" } = state;
    const xk = clamp(xray);
    const openAmt = beat === "establishing" ? 0 : easeIO(clamp(xk * 1.15));

    // Hydraulic lift smoothly raises the coupe off the showroom bay
    const targetLiftY = beat === "establishing" ? 0.145 : lerp(0.16, 0.255, easeIO(clamp(openAmt * 0.75 + payoff * 0.35)));
    liftCarriage.position.y = targetLiftY;

    if (cutawayStyle === "exploded") {
      carBodyMat.transparent = false;
      carBodyMat.opacity = 1;
      carBodyMat.depthWrite = true;
      localClipPlane.constant = 1.0;
      clippedShellGroup.position.set(0, lerp(0, 0.19, openAmt), 0);
      canopyGroup.position.set(0, lerp(0, 0.11, openAmt), 0);
      for (let i = 0; i < frontWheelGroups.length; i++) {
        frontWheelGroups[i].position.z = 0.142 + lerp(0, 0.085, openAmt);
      }
      guideGroup.visible = openAmt > 0.08;
      sliceRimGroup.visible = false;
    } else if (cutawayStyle === "xray_shell") {
      carBodyMat.transparent = true;
      carBodyMat.opacity = lerp(1.0, 0.22, openAmt);
      carBodyMat.depthWrite = openAmt < 0.3;
      localClipPlane.constant = 1.0;
      clippedShellGroup.position.set(0, 0, 0);
      canopyGroup.position.set(0, 0, 0);
      for (let i = 0; i < frontWheelGroups.length; i++) {
        frontWheelGroups[i].position.z = 0.142;
      }
      guideGroup.visible = false;
      sliceRimGroup.visible = false;
    } else {
      carBodyMat.transparent = false;
      carBodyMat.opacity = 1;
      carBodyMat.depthWrite = true;
      const sliceZ = lerp(0.28, -0.025, openAmt);
      // carRoot sits at CAR_Z = 0.05 in root local space
      localClipPlane.constant = CAR_Z + sliceZ;
      clippedShellGroup.position.set(0, 0, 0);
      canopyGroup.position.set(0, 0, 0);
      for (let i = 0; i < frontWheelGroups.length; i++) {
        frontWheelGroups[i].position.z = 0.142;
      }
      guideGroup.visible = false;
      sliceRimGroup.visible = openAmt > 0.08 && Math.abs(sliceZ) < SHELL_HALF_Z - 0.01;
      if (sliceRimGroup.visible) {
        sliceRimGroup.position.set(0, 0, sliceZ);
      }
    }

    root.updateWorldMatrix(true, false);
    normalMatrix.getNormalMatrix(root.matrixWorld);
    worldClipPlane.copy(localClipPlane).applyMatrix4(root.matrixWorld, normalMatrix);

    // Rotating wheel spokes
    const wheelAngle = -time * (beat === "aftermath" ? 0.85 : 1.65);
    for (let i = 0; i < wheelSpinners.length; i++) {
      wheelSpinners[i].rotation.z = wheelAngle;
    }

    // Subtle EV battery thermal/charge pulse
    const pulse = 0.5 + 0.5 * Math.sin(time * 3.1);
    const boost = clamp(payoff) * 0.35;
    batteryTealMat.emissiveIntensity = 0.48 + pulse * 0.24 + boost;
    batteryOrangeMat.emissiveIntensity = 0.45 + (1 - pulse) * 0.24 + boost;

    // Rising monthly-cost / markup tier stack seated on bay plinth (y = 0.046, capped <= 0.21)
    const reveal =
      beat === "establishing"
        ? 0.34
        : lerp(0.34, 1.0, easeIO(clamp(payoff * 0.78 + openAmt * 0.42)));
    const visibleFloat = reveal * SLAT_COUNT;
    const stepY = 0.0115 * clamp(tierScale, 0.9, 1.08);

    let topY = 0.056;
    for (let i = 0; i < SLAT_COUNT; i++) {
      const k = clamp(visibleFloat - i);
      const y = 0.053 + i * stepY;
      dummy.position.set(0.52, y, 0.26);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(k > 0.02 ? 1 : 0.001, Math.max(0.001, k), k > 0.02 ? 1 : 0.001);
      dummy.updateMatrix();
      costSlats.setMatrixAt(i, dummy.matrix);
      if (k > 0.05) {
        topY = Math.max(topY, y + 0.007 * k);
      }
    }
    costSlats.instanceMatrix.needsUpdate = true;
    markerJaw.position.y = clamp(topY + 0.008, 0.07, 0.22);
  };

  return {
    id: "vehicle_dealer_lift",
    root,
    focusAnchor,
    heroHeight: 0.48,
    setProps: applyProps,
    update,
  };
}
