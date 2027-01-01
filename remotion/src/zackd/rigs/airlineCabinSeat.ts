import * as THREE from "three";
import type { MacroRigHandle, MacroRigUpdateState } from "../macroRigs";
import {
  buildPropCacheKey,
  deriveRatioFromItems,
  drawDynamicScreenCanvas,
  getCachedPropTexture,
} from "../propCanvas";
import { clamp, easeIO, lerp, mulberry32 } from "../studioCore";

function makeBevelBox(
  w: number,
  h: number,
  d: number,
  radius = 0.024,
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

function safeHex(raw: string | undefined, fallback: string): string {
  return raw && /^#[0-9A-Fa-f]{6}$/.test(raw) ? raw : fallback;
}

function drawPitchRuler(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = "#18202b";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#f59e0b";
  ctx.fillRect(0, 0, w, 6);
  const labels = ["28\"", "30\"", "32\"", "34\""];
  ctx.font = `900 ${Math.round(h * 0.44)}px monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < labels.length; i++) {
    const x = ((i + 0.5) / labels.length) * w;
    ctx.fillStyle = i === 0 ? "#ef4444" : "#e2e8f0";
    ctx.fillText(labels[i], x, h * 0.58);
    ctx.fillStyle = "#94a3b8";
    ctx.fillRect(x, 6, 3, 14);
  }
}

export function buildAirlineCabinSeatRig(seed = 101): MacroRigHandle {
  const root = new THREE.Group();
  root.name = "airline_cabin_seat";

  // Clip plane slices open the front +X/+Z molded side fairing revealing the aluminum seat pitch rail & pivot truss
  const localClipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0.22);
  const worldClipPlane = localClipPlane.clone();
  const normalMatrix = new THREE.Matrix3();

  // Cached fabric weave bump (zero per-frame redraws)
  const fabricBump = getCachedPropTexture(
    `airline_fabric_bump|${seed}`,
    128,
    128,
    (ctx, w, h) => {
      const rng = mulberry32(seed + 11);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 4) {
        for (let x = 0; x < w; x += 4) {
          const v = (x + y) % 8 === 0 ? 152 : 108;
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(x, y, 2, 2);
          if (rng() < 0.15) {
            ctx.fillStyle = "rgba(255,255,255,0.12)";
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
    },
    { srgb: false, repeat: [2, 2] }
  );

  const rulerTex = getCachedPropTexture(
    `airline_pitch_ruler|${seed}`,
    256,
    64,
    drawPitchRuler
  );

  const counterMat = new THREE.MeshStandardMaterial({
    color: 0x1e2531,
    metalness: 0.52,
    roughness: 0.52,
  });

  const seatFabricMat = new THREE.MeshStandardMaterial({
    color: 0x1d3557,
    bumpMap: fabricBump,
    bumpScale: 0.008,
    metalness: 0.06,
    roughness: 0.82,
  });

  const clothCapMat = new THREE.MeshStandardMaterial({
    color: 0xedf2f7,
    roughness: 0.9,
    metalness: 0.02,
  });

  const aluminumMat = new THREE.MeshStandardMaterial({
    color: 0xaab6c6,
    metalness: 0.86,
    roughness: 0.28,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x121821,
    metalness: 0.45,
    roughness: 0.62,
  });

  // Cutaway molded shell material on front +Z seat skirt & outer armrest fairing
  const shellPlasticMat = new THREE.MeshStandardMaterial({
    color: 0xd0d7e0,
    metalness: 0.14,
    roughness: 0.42,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
    clipShadows: true,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  // Matching clipped dark trim so tray cup indent slices/fades identically with trayBoard
  const cupIndentMat = new THREE.MeshStandardMaterial({
    color: 0x121821,
    metalness: 0.45,
    roughness: 0.62,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
    clipShadows: true,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  // Focal clearcoat #1: sliding brass fee caliper & hardware
  const brassMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9a646,
    metalness: 0.94,
    roughness: 0.22,
    clearcoat: 0.5,
    clearcoatRoughness: 0.2,
  });

  // Focal clearcoat #2: hard-shell polycarbonate carry-on inside sizer cage
  const bagMat = new THREE.MeshPhysicalMaterial({
    color: 0xb91c1c,
    metalness: 0.16,
    roughness: 0.36,
    clearcoat: 0.55,
    clearcoatRoughness: 0.22,
  });

  const screenMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.65,
    roughness: 0.86,
    metalness: 0.0,
  });

  const stackMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.32,
    metalness: 0.18,
  });

  // --- Gate counter base flush at y = 0 ---
  const counterDeck = new THREE.Mesh(
    new THREE.BoxGeometry(1.22, 0.048, 0.66),
    counterMat
  );
  counterDeck.position.set(0, 0.024, 0);
  counterDeck.castShadow = true;
  counterDeck.receiveShadow = true;
  root.add(counterDeck);

  // Recessed front-left pitch ruler label strip
  const rulerStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(0.56, 0.042),
    new THREE.MeshStandardMaterial({ map: rulerTex, roughness: 0.42, metalness: 0.2 })
  );
  rulerStrip.position.set(-0.26, 0.05, 0.305);
  rulerStrip.rotation.x = -Math.PI * 0.42;
  root.add(rulerStrip);

  // --- Slotted Aluminum Seat Pitch Rail (L-track) ---
  const railFront = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.036, 0.042),
    aluminumMat
  );
  railFront.position.set(-0.22, 0.066, 0.15);
  railFront.castShadow = true;
  root.add(railFront);

  const railBack = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.036, 0.042),
    aluminumMat
  );
  railBack.position.set(-0.22, 0.066, -0.15);
  railBack.castShadow = true;
  root.add(railBack);

  // Instanced circular L-track locking slots (12 across both rails)
  const slotGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.01, 8);
  const trackSlots = new THREE.InstancedMesh(slotGeo, darkTrimMat, 12);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 6; i++) {
    const sx = -0.49 + i * 0.105;
    for (let r = 0; r < 2; r++) {
      dummy.position.set(sx, 0.085, r === 0 ? 0.15 : -0.15);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      trackSlots.setMatrixAt(i * 2 + r, dummy.matrix);
    }
  }
  trackSlots.instanceMatrix.needsUpdate = true;
  root.add(trackSlots);

  // --- Sculpted Aircraft Cabin Seat ---
  const seatGroup = new THREE.Group();
  seatGroup.position.set(-0.26, 0, 0);
  root.add(seatGroup);

  // Internal aluminum structural truss (exposed by side cutaway!)
  const trussFrame = new THREE.Group();
  seatGroup.add(trussFrame);
  for (const lz of [-0.15, 0.15] as const) {
    const frontLeg = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.24, 0.028), aluminumMat);
    frontLeg.position.set(0.11, 0.19, lz);
    frontLeg.rotation.z = 0.22;
    frontLeg.castShadow = true;
    trussFrame.add(frontLeg);

    const rearLeg = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.25, 0.028), aluminumMat);
    rearLeg.position.set(-0.12, 0.19, lz);
    rearLeg.rotation.z = -0.26;
    rearLeg.castShadow = true;
    trussFrame.add(rearLeg);

    const clampFoot = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.032, 0.05), brassMat);
    clampFoot.position.set(0.0, 0.092, lz);
    trussFrame.add(clampFoot);
  }

  // Exposed brass cross-brace beam & recline pivot gear on +Z side
  const crossBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.34, 10), aluminumMat);
  crossBeam.rotation.x = Math.PI / 2;
  crossBeam.position.set(0.02, 0.26, 0);
  trussFrame.add(crossBeam);

  const reclinePivot = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.036, 12), brassMat);
  reclinePivot.rotation.x = Math.PI / 2;
  reclinePivot.position.set(-0.14, 0.32, 0.175);
  trussFrame.add(reclinePivot);

  // Seat pan cushion & backrest
  const seatPan = new THREE.Mesh(
    makeBevelBox(0.38, 0.088, 0.36, 0.032, 0.012),
    seatFabricMat
  );
  seatPan.position.set(0.02, 0.33, 0);
  seatPan.castShadow = true;
  seatPan.receiveShadow = true;
  seatGroup.add(seatPan);

  const backrest = new THREE.Mesh(
    makeBevelBox(0.105, 0.48, 0.36, 0.034, 0.012),
    seatFabricMat
  );
  backrest.position.set(-0.18, 0.58, 0);
  backrest.rotation.z = 0.18;
  backrest.castShadow = true;
  backrest.receiveShadow = true;
  seatGroup.add(backrest);

  const headrestGroup = new THREE.Group();
  seatGroup.add(headrestGroup);
  const headrest = new THREE.Mesh(
    makeBevelBox(0.09, 0.135, 0.31, 0.028, 0.01),
    seatFabricMat
  );
  headrest.position.set(-0.23, 0.85, 0);
  headrest.rotation.z = 0.12;
  headrest.castShadow = true;
  headrestGroup.add(headrest);

  const antimacassar = new THREE.Mesh(
    new THREE.BoxGeometry(0.10, 0.11, 0.25),
    clothCapMat
  );
  antimacassar.position.set(-0.215, 0.85, 0);
  antimacassar.rotation.z = 0.12;
  headrestGroup.add(antimacassar);

  // Rear armrest (stays solid)
  const rearArm = new THREE.Mesh(
    makeBevelBox(0.28, 0.042, 0.045, 0.014, 0.006),
    darkTrimMat
  );
  rearArm.position.set(-0.02, 0.46, -0.20);
  seatGroup.add(rearArm);

  // Molded front +Z fairing shell (clipped cleanly by localClipPlane!)
  const clippedShellGroup = new THREE.Group();
  seatGroup.add(clippedShellGroup);

  const sideFairing = new THREE.Mesh(
    makeBevelBox(0.39, 0.24, 0.032, 0.02, 0.006),
    shellPlasticMat
  );
  sideFairing.position.set(-0.01, 0.24, 0.205);
  sideFairing.castShadow = true;
  clippedShellGroup.add(sideFairing);

  const frontArm = new THREE.Mesh(
    makeBevelBox(0.29, 0.044, 0.048, 0.014, 0.006),
    shellPlasticMat
  );
  frontArm.position.set(-0.02, 0.46, 0.205);
  clippedShellGroup.add(frontArm);

  const sliceRimGroup = new THREE.Group();
  const sliceBar = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.25, 0.044), brassMat);
  sliceBar.position.set(0, 0.24, 0.205);
  sliceRimGroup.add(sliceBar);
  sliceRimGroup.visible = false;
  seatGroup.add(sliceRimGroup);

  // Fold-down tray table mounted to clipped front-arm housing so it moves/slices/fades as one unit
  const trayHingeArm = new THREE.Mesh(
    new THREE.BoxGeometry(0.022, 0.022, 0.23),
    shellPlasticMat
  );
  trayHingeArm.position.set(0.12, 0.46, 0.095);
  clippedShellGroup.add(trayHingeArm);

  const trayPivot = new THREE.Group();
  trayPivot.position.set(0.12, 0.468, -0.02);
  clippedShellGroup.add(trayPivot);
  const trayBoard = new THREE.Mesh(
    makeBevelBox(0.18, 0.018, 0.21, 0.012, 0.004),
    shellPlasticMat
  );
  trayBoard.position.set(0.09, 0, 0);
  trayBoard.castShadow = true;
  trayPivot.add(trayBoard);
  const cupIndent = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.03, 0.006, 12),
    cupIndentMat
  );
  cupIndent.position.set(0.11, 0.007, 0.05);
  trayPivot.add(cupIndent);

  // --- Rising Add-On Fee Stack (InstancedMesh: Base Fare / Bag Fee / Seat Pick) + Sliding Brass Caliper ---
  const SLAT_COUNT = 12;
  const slatGeo = new THREE.BoxGeometry(0.14, 0.026, 0.12);
  const feeSlats = new THREE.InstancedMesh(slatGeo, stackMat, SLAT_COUNT);
  feeSlats.castShadow = true;
  feeSlats.receiveShadow = true;
  root.add(feeSlats);

  const caliperMast = new THREE.Mesh(
    new THREE.BoxGeometry(0.018, 0.44, 0.022),
    brassMat
  );
  caliperMast.position.set(0.16, 0.268, 0.21);
  caliperMast.castShadow = true;
  root.add(caliperMast);

  const caliperJaw = new THREE.Mesh(
    new THREE.BoxGeometry(0.15, 0.018, 0.03),
    brassMat
  );
  caliperJaw.position.set(0.085, 0.20, 0.21);
  caliperJaw.castShadow = true;
  root.add(caliperJaw);

  // --- Compact Carry-On Sizer Frame + Roller Bag (right side x = 0.38) ---
  const sizerGroup = new THREE.Group();
  sizerGroup.position.set(0.39, 0.048, 0.07);
  root.add(sizerGroup);

  const sW = 0.26;
  const sH = 0.40;
  const sD = 0.22;
  const postGeo = new THREE.BoxGeometry(0.018, sH, 0.018);
  for (const [px, pz] of [
    [-sW / 2, -sD / 2],
    [sW / 2, -sD / 2],
    [-sW / 2, sD / 2],
    [sW / 2, sD / 2],
  ] as const) {
    const post = new THREE.Mesh(postGeo, aluminumMat);
    post.position.set(px, sH / 2, pz);
    post.castShadow = true;
    sizerGroup.add(post);
  }
  for (const ry of [0.01, sH - 0.01] as const) {
    const railX1 = new THREE.Mesh(new THREE.BoxGeometry(sW + 0.018, 0.018, 0.018), aluminumMat);
    railX1.position.set(0, ry, sD / 2);
    const railX2 = railX1.clone();
    railX2.position.z = -sD / 2;
    const railZ1 = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, sD), aluminumMat);
    railZ1.position.set(sW / 2, ry, 0);
    const railZ2 = railZ1.clone();
    railZ2.position.x = -sW / 2;
    sizerGroup.add(railX1, railX2, railZ1, railZ2);
  }

  const bagGroup = new THREE.Group();
  sizerGroup.add(bagGroup);
  const bagShell = new THREE.Mesh(
    makeBevelBox(0.21, 0.30, 0.165, 0.026, 0.008),
    bagMat
  );
  bagShell.position.set(0, 0.19, 0);
  bagShell.castShadow = true;
  bagGroup.add(bagShell);

  const bagHandleL = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.085, 0.012), aluminumMat);
  bagHandleL.position.set(-0.045, 0.37, 0);
  const bagHandleR = bagHandleL.clone();
  bagHandleR.position.x = 0.045;
  const bagGrip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.016, 0.018), darkTrimMat);
  bagGrip.position.set(0, 0.415, 0);
  bagGroup.add(bagHandleL, bagHandleR, bagGrip);

  const wheelGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.024, 8);
  for (const [wx, wz] of [
    [-0.075, 0.055],
    [0.075, 0.055],
    [-0.075, -0.055],
    [0.075, -0.055],
  ] as const) {
    const wh = new THREE.Mesh(wheelGeo, darkTrimMat);
    wh.rotation.x = Math.PI / 2;
    wh.position.set(wx, 0.022, wz);
    bagGroup.add(wh);
  }

  // --- Dynamic Seat / Baggage Fee Screen Stand ---
  const screenPole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.024, 0.62, 10),
    aluminumMat
  );
  screenPole.position.set(0.32, 0.358, -0.22);
  screenPole.castShadow = true;
  root.add(screenPole);

  const screenMount = new THREE.Group();
  screenMount.position.set(0.32, 0.68, -0.18);
  screenMount.rotation.set(-0.08, -0.16, 0);
  root.add(screenMount);

  const bezel = new THREE.Mesh(makeBevelBox(0.45, 0.34, 0.036, 0.022, 0.008), darkTrimMat);
  bezel.castShadow = true;
  screenMount.add(bezel);

  const screenPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.39, 0.28), screenMat);
  screenPlane.position.set(0, 0, 0.0195);
  screenMount.add(screenPlane);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(0.05, 0.46, 0.04);
  root.add(focusAnchor);

  // Prop texture caching guard
  let lastPropKey = "";
  let cachedAccent = "#ef4444";
  let tierWeights: [number, number, number] = [0.42, 0.32, 0.26];

  const applyProps = (state: MacroRigUpdateState) => {
    const accent = safeHex(state.accentColor, "#ef4444");
    const mode = state.beat === "establishing" ? "due" : "approved";
    const spec = {
      propTitle: state.propTitle || "BASIC FARE",
      propMetric: state.propMetric || "$189",
      propSublabel: state.propSublabel || "FEES ADDED",
      propVariant: state.propVariant,
      propItems:
        state.propItems && state.propItems.length > 0
          ? state.propItems
          : [
              { label: "Base Fare", value: "$79", highlight: false },
              { label: "Bag Fee", value: "$65", highlight: true },
              { label: "Seat Pick", value: "$45", highlight: false },
            ],
      accentColor: accent,
      seed,
    };
    const key = `${mode}|${buildPropCacheKey("airline_cabin_seat", spec)}`;
    if (key === lastPropKey) {
      return;
    }
    lastPropKey = key;
    cachedAccent = accent;

    const screenTex = getCachedPropTexture(
      `airline_screen|${key}`,
      384,
      288,
      (ctx, w, h) => drawDynamicScreenCanvas(ctx, w, h, spec, mode)
    );
    screenMat.map = screenTex;
    screenMat.emissiveMap = screenTex;
    screenMat.needsUpdate = true;

    // Color 3 stacked tiers (4 slats each): Base Fare, Bag Fee, Seat Pick
    const ratio = clamp(
      state.propRatio ?? deriveRatioFromItems(spec.propItems, spec.propMetric, 0.56),
      0.2,
      0.85
    );
    tierWeights = [ratio * 0.72, (1 - ratio) * 0.58 + 0.12, (1 - ratio) * 0.42 + 0.1];

    const c = new THREE.Color();
    const tierColors = ["#38bdf8", "#f59e0b", cachedAccent];
    for (let i = 0; i < SLAT_COUNT; i++) {
      const tier = Math.floor(i / 4);
      c.set(tierColors[tier]);
      feeSlats.setColorAt(i, c);
    }
    if (feeSlats.instanceColor) {
      feeSlats.instanceColor.needsUpdate = true;
    }
  };

  const update = (state: MacroRigUpdateState) => {
    applyProps(state);

    const { time, localProgress, beat, xray, payoff, cutawayStyle = "cross_section" } = state;
    const xk = clamp(xray);
    const openAmt = beat === "establishing" ? 0 : easeIO(clamp(xk * 1.15));

    if (cutawayStyle === "exploded") {
      shellPlasticMat.transparent = false;
      shellPlasticMat.opacity = 1;
      shellPlasticMat.depthWrite = true;
      localClipPlane.constant = 1.0;
      clippedShellGroup.position.set(0, 0, lerp(0, 0.22, openAmt));
      headrestGroup.position.set(0, lerp(0, 0.08, openAmt), 0);
      bagGroup.position.set(0, lerp(0, 0.14, openAmt), 0);
      sliceRimGroup.visible = false;
    } else if (cutawayStyle === "xray_shell") {
      shellPlasticMat.transparent = true;
      shellPlasticMat.opacity = lerp(1.0, 0.24, openAmt);
      shellPlasticMat.depthWrite = openAmt < 0.3;
      localClipPlane.constant = 1.0;
      clippedShellGroup.position.set(0, 0, 0);
      headrestGroup.position.set(0, 0, 0);
      bagGroup.position.set(0, 0, 0);
      sliceRimGroup.visible = false;
    } else {
      shellPlasticMat.transparent = false;
      shellPlasticMat.opacity = 1;
      shellPlasticMat.depthWrite = true;
      const sliceX = lerp(0.36, -0.14, openAmt);
      // seatGroup sits at x = -0.26, so account for local plane origin in seatGroup space
      localClipPlane.constant = sliceX - 0.26;
      clippedShellGroup.position.set(0, 0, 0);
      headrestGroup.position.set(0, 0, 0);
      bagGroup.position.set(
        0,
        beat === "establishing" ? 0 : Math.sin(time * 2.2) * 0.015 + openAmt * 0.04,
        0
      );
      sliceRimGroup.visible = openAmt > 0.06 && sliceX >= -0.20 && sliceX <= 0.185;
      sliceRimGroup.position.set(sliceX, 0, 0);
    }

    cupIndentMat.transparent = shellPlasticMat.transparent;
    cupIndentMat.opacity = shellPlasticMat.opacity;
    cupIndentMat.depthWrite = shellPlasticMat.depthWrite;

    root.updateWorldMatrix(true, false);
    normalMatrix.getNormalMatrix(root.matrixWorld);
    worldClipPlane.copy(localClipPlane).applyMatrix4(root.matrixWorld, normalMatrix);

    // Fold-down tray table swings down from upright stowed angle to horizontal
    const deploy = easeIO(clamp(localProgress * 1.4));
    trayPivot.rotation.z = lerp(1.32, 0.0, deploy);

    // Rising add-on stack slats (Base -> Bag -> Seat) + sliding brass caliper jaw
    const revealTotal =
      beat === "establishing"
        ? 0.35
        : lerp(0.35, 1.0, easeIO(clamp(payoff * 0.8 + openAmt * 0.45)));
    const visibleFloat = revealTotal * SLAT_COUNT;
    const sumW = tierWeights[0] + tierWeights[1] + tierWeights[2];
    const unitStep = 0.028 * clamp(sumW, 0.85, 1.25);

    let topY = 0.056;
    for (let i = 0; i < SLAT_COUNT; i++) {
      const k = clamp(visibleFloat - i);
      const y = 0.062 + i * unitStep;
      dummy.position.set(0.065, y, 0.21);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(k > 0.02 ? 1 : 0.001, Math.max(0.001, k), k > 0.02 ? 1 : 0.001);
      dummy.updateMatrix();
      feeSlats.setMatrixAt(i, dummy.matrix);
      if (k > 0.05) {
        topY = Math.max(topY, y + 0.015 * k);
      }
    }
    feeSlats.instanceMatrix.needsUpdate = true;

    // Brass caliper jaw tracks top of fee stack
    caliperJaw.position.y = clamp(topY + 0.01, 0.09, 0.47);
  };

  return {
    id: "airline_cabin_seat",
    root,
    focusAnchor,
    heroHeight: 0.50,
    setProps: applyProps,
    update,
  };
}
