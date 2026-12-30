import * as THREE from "three";
import type { MacroRigHandle, MacroRigUpdateState } from "../macroRigs";
import {
  buildPropCacheKey,
  cleanPropText,
  drawDynamicTickerCanvas,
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
  sstep,
} from "../studioCore";

function safeAccent(raw: string | undefined, fallback = "#FFE14D"): string {
  const s = cleanPropText(raw, 12);
  return /^#[0-9A-Fa-f]{6}$/.test(s) ? s : fallback;
}

function makeBrushedMetalMaps(
  baseHex: string,
  seed: number,
  streakCount = 520
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const map = createCanvasTex(512, 512, (ctx, w, h) => {
    const rng = mulberry32(seed);
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < streakCount; i++) {
      const y = rng() * h;
      ctx.fillStyle =
        rng() < 0.5 ? "rgba(255,255,255,0.032)" : "rgba(0,0,0,0.048)";
      ctx.fillRect(0, y, w, 1 + rng() * 1.4);
    }
  });
  const bumpMap = createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed + 17);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < streakCount; i++) {
        const y = rng() * h;
        const v = rng() < 0.5 ? 106 : 150;
        ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
        ctx.fillRect(0, y, w, 1.2);
      }
    },
    false
  );
  return { map, bumpMap };
}

function getCachedShroudLabelTex(spec: DynamicPropSpec): THREE.CanvasTexture {
  const key = buildPropCacheKey("server_shroud", spec);
  const title = cleanPropText(spec.propTitle || "COMPUTE CORE", 18).toUpperCase();
  const sublabel = cleanPropText(
    spec.propSublabel || spec.propMetric || "HIGH DENSITY",
    22
  ).toUpperCase();
  const accent = safeAccent(spec.accentColor, "#D9924C");
  const hasTickerData = Boolean(
    (spec.propItems && spec.propItems.length >= 2) || spec.propMetric
  );

  return getCachedPropTexture(key, 512, 512, (ctx, w, h) => {
    const rng = mulberry32((spec.seed ?? 101) + 9);
    ctx.fillStyle = "#1b2230";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 420; i++) {
      ctx.fillStyle =
        rng() < 0.5 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.05)";
      ctx.fillRect(0, rng() * h, w, 1.2);
    }

    if (hasTickerData) {
      // Render dynamic live tape inside recessed window when topic metrics are supplied
      ctx.save();
      ctx.beginPath();
      ctx.rect(62, 66, w - 124, 210);
      ctx.clip();
      ctx.translate(62, 66);
      drawDynamicTickerCanvas(ctx, w - 124, 210, spec);
      ctx.restore();
      ctx.strokeStyle = "#2b3547";
      ctx.lineWidth = 4;
      ctx.strokeRect(62, 66, w - 124, 210);
    } else {
      ctx.fillStyle = "#0e131c";
      ctx.fillRect(62, 66, w - 124, 210);
      for (let x = 76; x < w - 76; x += 18) {
        ctx.fillStyle = "#2b3547";
        ctx.fillRect(x, 76, 6, 190);
      }
    }

    // Crisp visible front strip (stays 100% clear of top fin deck!)
    ctx.fillStyle = accent;
    ctx.fillRect(42, h - 46, w - 84, 6);
    ctx.fillStyle = "#e2e8f0";
    ctx.font = `700 ${title.length > 14 ? 30 : 36}px 'Space Grotesk', system-ui, sans-serif`;
    ctx.textAlign = "left";
    ctx.fillText(title, 46, h - 64, 232);
    ctx.fillStyle = "#94a3b8";
    ctx.font = `600 ${sublabel.length > 16 ? 18 : 22}px 'Space Grotesk', system-ui, sans-serif`;
    ctx.textAlign = "right";
    ctx.fillText(sublabel, w - 46, h - 66, 172);
    ctx.textAlign = "left";
  });
}

function makeServerPcbTex(seed: number): THREE.CanvasTexture {
  return createCanvasTex(512, 512, (ctx, w, h) => {
    const rng = mulberry32(seed + 31);
    ctx.fillStyle = "#0c2b26";
    ctx.fillRect(0, 0, w, h);

    // Fiberglass substrate weave
    ctx.strokeStyle = "rgba(24, 96, 78, 0.25)";
    ctx.lineWidth = 1;
    for (let i = 0; i < w; i += 12) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(w, i);
      ctx.stroke();
    }

    // Crisp symmetric copper high-speed diff-pair buses radiating from center die
    const cx = w / 2;
    const cy = h / 2;
    for (let i = -9; i <= 9; i++) {
      const off = i * 9;
      ctx.strokeStyle = i % 3 === 0 ? "#c88d4b" : "#226f5a";
      ctx.lineWidth = i % 3 === 0 ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(cx + off, cy - 48);
      ctx.lineTo(cx + off, 54);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + off, cy + 48);
      ctx.lineTo(cx + off, h - 54);
      ctx.stroke();
    }
    for (let i = -6; i <= 6; i++) {
      const off = i * 11;
      ctx.strokeStyle = Math.abs(i) % 2 === 0 ? "#d39c57" : "#227a61";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx - 58, cy + off);
      ctx.lineTo(42, cy + off);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + 58, cy + off);
      ctx.lineTo(w - 42, cy + off);
      ctx.stroke();
    }

    // Scattered micro SMD pads
    for (let i = 0; i < 160; i++) {
      const px = 28 + Math.floor(rng() * (w - 56));
      const py = 28 + Math.floor(rng() * (h - 56));
      if (Math.abs(px - cx) < 110 && Math.abs(py - cy) < 110) continue;
      ctx.fillStyle = i % 4 === 0 ? "#e2c074" : "#94a3b8";
      ctx.fillRect(px, py, 5, 3);
    }

    // Copper edge fingers
    ctx.fillStyle = "#c89643";
    for (let x = 44; x < w - 44; x += 14) {
      ctx.fillRect(x, 8, 8, 22);
      ctx.fillRect(x, h - 30, 8, 22);
    }
  });
}

function makeSiliconDieTex(): THREE.CanvasTexture {
  return createCanvasTex(512, 512, (ctx, w, h) => {
    const gr = ctx.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, "#0b1220");
    gr.addColorStop(0.5, "#172338");
    gr.addColorStop(1, "#090f1a");
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);

    // Compute SM lithography reticle tiles
    const pad = 28;
    const cols = 8;
    const rows = 8;
    const cw = (w - pad * 2) / cols;
    const ch = (h - pad * 2) / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? "rgba(56,189,248,0.08)" : "rgba(148,163,184,0.06)";
        ctx.fillRect(pad + c * cw + 3, pad + r * ch + 3, cw - 6, ch - 6);
        ctx.strokeStyle = "rgba(125,211,252,0.16)";
        ctx.lineWidth = 1;
        ctx.strokeRect(pad + c * cw + 3, pad + r * ch + 3, cw - 6, ch - 6);
      }
    }
    // Crisp central cache spine
    ctx.fillStyle = "rgba(217,158,76,0.22)";
    ctx.fillRect(w / 2 - 10, pad, 20, h - pad * 2);
  });
}

function makeHbmStackTex(): THREE.CanvasTexture {
  return createCanvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#18202c";
    ctx.fillRect(0, 0, w, h);
    // Horizontal wafer die-stack seams
    for (let y = 18; y < h; y += 22) {
      ctx.fillStyle = "#4b5568";
      ctx.fillRect(0, y, w, 4);
      ctx.fillStyle = "#0e131b";
      ctx.fillRect(0, y + 4, w, 2);
    }
    ctx.strokeStyle = "rgba(203,213,225,0.22)";
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, w - 16, h - 16);
  });
}

function createCoolingFanRotor(radius: number, blades: number, mat: THREE.Material): THREE.Group {
  const rotor = new THREE.Group();
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.28, radius * 0.28, 0.032, 16), mat);
  hub.rotation.x = Math.PI / 2;
  rotor.add(hub);

  const bladeGeo = createRoundedBoxGeometry(radius * 0.22, radius * 0.68, 0.01, 0.004, 0.002);
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2;
    const pivot = new THREE.Group();
    pivot.rotation.z = a;
    const blade = new THREE.Mesh(bladeGeo, mat);
    blade.position.set(0, radius * 0.56, 0);
    blade.rotation.y = 0.48;
    pivot.add(blade);
    rotor.add(pivot);
  }
  return rotor;
}

export function buildAiChipServerRig(seed = 101): MacroRigHandle {
  const root = new THREE.Group();
  root.name = "ai_chip_server";

  const darkAlumMaps = makeBrushedMetalMaps("#262f3d", seed + 10);
  const brightAlumMaps = makeBrushedMetalMaps("#4e596a", seed + 21);
  const copperMaps = makeBrushedMetalMaps("#c67545", seed + 32, 340);
  const defaultSpec: DynamicPropSpec = {
    propTitle: "COMPUTE CORE",
    propSublabel: "HIGH DENSITY",
    accentColor: "#FFE14D",
    seed: seed + 41,
  };
  let currentSlotKey = "";
  const shroudTex = getCachedShroudLabelTex(defaultSpec);
  const pcbTex = makeServerPcbTex(seed + 52);
  const dieTex = makeSiliconDieTex();
  const hbmTex = makeHbmStackTex();
  const closedLedColor = new THREE.Color(0x38bdf8);

  let lastPropTitle: string | undefined;
  let lastPropMetric: string | undefined;
  let lastCalloutMetric: string | undefined;
  let lastPropSublabel: string | undefined;
  let lastAccentColor: string | undefined;
  let lastPropItems: MacroRigUpdateState["propItems"];

  // Clipping plane in rig-local space transformed to world space each frame
  const localClipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0.72);
  const worldClipPlane = localClipPlane.clone();
  const normalMatrix = new THREE.Matrix3();

  const chassisMat = new THREE.MeshStandardMaterial({
    map: darkAlumMaps.map,
    bumpMap: darkAlumMaps.bumpMap,
    bumpScale: 0.008,
    metalness: 0.82,
    roughness: 0.36,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    map: brightAlumMaps.map,
    bumpMap: brightAlumMaps.bumpMap,
    bumpScale: 0.006,
    metalness: 0.88,
    roughness: 0.28,
  });

  const copperMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: copperMaps.map,
    bumpMap: copperMaps.bumpMap,
    bumpScale: 0.008,
    metalness: 0.92,
    roughness: 0.25,
  });

  const finMat = new THREE.MeshStandardMaterial({
    color: 0x3a4556,
    metalness: 0.84,
    roughness: 0.34,
  });

  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x101319,
    roughness: 0.88,
    metalness: 0.04,
  });

  // Shroud outer material supports clean local clipping OR dark translucent xray_shell
  const shroudMat = new THREE.MeshStandardMaterial({
    map: shroudTex,
    bumpMap: darkAlumMaps.bumpMap,
    bumpScale: 0.008,
    metalness: 0.74,
    roughness: 0.32,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
    clipShadows: true,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  const shroudSideMat = new THREE.MeshStandardMaterial({
    color: 0x202836,
    map: darkAlumMaps.map,
    bumpMap: darkAlumMaps.bumpMap,
    bumpScale: 0.008,
    metalness: 0.78,
    roughness: 0.34,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
    clipShadows: true,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  // --- Base tray seated strictly at y = 0 (total width <= 1.42u!) ---
  const footGeo = new THREE.CylinderGeometry(0.055, 0.06, 0.024, 16);
  for (const [fx, fz] of [
    [-0.54, -0.34],
    [0.54, -0.34],
    [-0.54, 0.34],
    [0.54, 0.34],
  ] as const) {
    const foot = new THREE.Mesh(footGeo, rubberMat);
    foot.position.set(fx, 0.012, fz);
    foot.castShadow = true;
    foot.receiveShadow = true;
    root.add(foot);
  }

  const baseTray = new THREE.Mesh(
    createRoundedBoxGeometry(1.30, 0.10, 0.86, 0.035, 0.012),
    chassisMat
  );
  baseTray.position.set(0, 0.072, 0);
  baseTray.castShadow = true;
  baseTray.receiveShadow = true;
  root.add(baseTray);

  // Machined side rack-ear flanges keeping max width strictly 1.42u (<< 1.85u)
  const earGeo = createRoundedBoxGeometry(0.06, 0.44, 0.045, 0.01, 0.005);
  for (const sx of [-1, 1] as const) {
    const ear = new THREE.Mesh(earGeo, trimMat);
    ear.position.set(sx * 0.68, 0.28, 0.39);
    ear.castShadow = true;
    root.add(ear);

    const rail = new THREE.Mesh(
      createRoundedBoxGeometry(0.035, 0.36, 0.78, 0.008, 0.004),
      chassisMat
    );
    rail.position.set(sx * 0.65, 0.26, -0.02);
    rail.castShadow = true;
    root.add(rail);
  }

  // Lower PCB side walls framing dark interior shadow chamber
  const rearWall = new THREE.Mesh(
    createRoundedBoxGeometry(1.24, 0.36, 0.045, 0.01, 0.005),
    chassisMat
  );
  rearWall.position.set(0, 0.30, -0.405);
  rearWall.castShadow = true;
  root.add(rearWall);

  // Recessed front intake bezel housing dual spinning blower fans
  const frontBezel = new THREE.Mesh(
    createRoundedBoxGeometry(1.24, 0.13, 0.055, 0.018, 0.006),
    chassisMat
  );
  frontBezel.position.set(0, 0.145, 0.41);
  frontBezel.castShadow = true;
  root.add(frontBezel);

  // Dual recessed spinning front-bezel fans + dual rear exhaust fans
  const fanRotors: THREE.Group[] = [];
  const fanRingGeo = new THREE.TorusGeometry(0.14, 0.016, 10, 28);
  const fanBarGeo = new THREE.BoxGeometry(0.28, 0.012, 0.01);
  const fanHubCapGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.02, 14);
  for (const sx of [-0.36, 0.36] as const) {
    // Rear exhaust fan assembly (clearly visible from rear/side 3/4 orbits)
    const rHousing = new THREE.Mesh(fanRingGeo, trimMat);
    rHousing.position.set(sx, 0.30, -0.435);
    root.add(rHousing);
    const rRotor = createCoolingFanRotor(0.132, 9, trimMat);
    rRotor.position.set(sx, 0.30, -0.42);
    root.add(rRotor);
    fanRotors.push(rRotor);

    // Front intake fan mounted cleanly inside recessed bezel cavity
    const fHousing = new THREE.Mesh(fanRingGeo, trimMat);
    fHousing.scale.setScalar(0.86);
    fHousing.position.set(sx * 0.94, 0.255, 0.43);
    root.add(fHousing);
    const fRotor = createCoolingFanRotor(0.112, 9, trimMat);
    fRotor.position.set(sx * 0.94, 0.255, 0.415);
    root.add(fRotor);
    fanRotors.push(fRotor);

    // Thin safety grille bars across front intake
    const barH = new THREE.Mesh(fanBarGeo, chassisMat);
    barH.scale.setScalar(0.86);
    barH.position.set(sx * 0.94, 0.255, 0.438);
    root.add(barH);
    const barV = new THREE.Mesh(fanBarGeo, chassisMat);
    barV.scale.setScalar(0.86);
    barV.rotation.z = Math.PI / 2;
    barV.position.set(sx * 0.94, 0.255, 0.438);
    root.add(barV);

    const cap = new THREE.Mesh(fanHubCapGeo, copperMat);
    cap.rotation.x = Math.PI / 2;
    cap.position.set(sx * 0.94, 0.255, 0.426);
    root.add(cap);
  }

  // Front crisp power status bar
  const statusLedMat = new THREE.MeshStandardMaterial({
    color: 0xffe14d,
    emissive: 0xffe14d,
    emissiveIntensity: 0.9,
    roughness: 0.25,
  });
  const statusBar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.014, 0.014), statusLedMat);
  statusBar.position.set(0, 0.145, 0.44);
  root.add(statusBar);

  // Subtle rear braided power connector block tucked tight behind chassis
  const powerPlugGeo = createRoundedBoxGeometry(0.16, 0.08, 0.09, 0.012, 0.004);
  for (const sx of [-0.10, 0.10] as const) {
    const plug = new THREE.Mesh(powerPlugGeo, rubberMat);
    plug.position.set(sx, 0.15, -0.455);
    root.add(plug);
  }

  // --- Hex chassis fasteners (InstancedMesh) ---
  const boltGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.014, 6);
  const boltPositions: [number, number, number, number][] = [
    [-0.68, 0.16, 0.415, Math.PI / 2],
    [-0.68, 0.40, 0.415, Math.PI / 2],
    [0.68, 0.16, 0.415, Math.PI / 2],
    [0.68, 0.40, 0.415, Math.PI / 2],
    [-0.56, 0.13, 0.36, 0],
    [0.56, 0.13, 0.36, 0],
    [-0.56, 0.13, -0.34, 0],
    [0.56, 0.13, -0.34, 0],
  ];
  const bolts = new THREE.InstancedMesh(boltGeo, trimMat, boltPositions.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < boltPositions.length; i++) {
    const [bx, by, bz, rx] = boltPositions[i];
    dummy.position.set(bx, by, bz);
    dummy.rotation.set(rx, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    bolts.setMatrixAt(i, dummy.matrix);
  }
  bolts.instanceMatrix.needsUpdate = true;
  root.add(bolts);

  // --- INTERNALS (PCB + Mirror-Dark Silicon Die + 8 HBM3e + Copper Heatpipes + Fins + LEDs) ---
  const internals = new THREE.Group();
  root.add(internals);

  const pcb = new THREE.Mesh(
    createRoundedBoxGeometry(1.16, 0.032, 0.74, 0.018, 0.004),
    new THREE.MeshStandardMaterial({
      map: pcbTex,
      roughness: 0.46,
      metalness: 0.18,
    })
  );
  pcb.position.set(0, 0.142, 0);
  pcb.receiveShadow = true;
  internals.add(pcb);

  // Dual solid copper busbars flanking PCB left & right
  const busBarGeo = createRoundedBoxGeometry(0.044, 0.042, 0.64, 0.008, 0.004);
  for (const sx of [-0.50, 0.50] as const) {
    const bus = new THREE.Mesh(busBarGeo, copperMat);
    bus.position.set(sx, 0.175, 0);
    bus.castShadow = true;
    internals.add(bus);
  }

  // Interposer substrate package + machined silver stiffener frame
  const interposer = new THREE.Mesh(
    createRoundedBoxGeometry(0.62, 0.024, 0.46, 0.016, 0.004),
    new THREE.MeshStandardMaterial({ color: 0x154032, roughness: 0.42, metalness: 0.25 })
  );
  interposer.position.set(0, 0.17, 0);
  internals.add(interposer);

  const stiffenerLeft = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.036, 0.44), trimMat);
  stiffenerLeft.position.set(-0.30, 0.182, 0);
  const stiffenerRight = stiffenerLeft.clone();
  stiffenerRight.position.x = 0.30;
  const stiffenerTop = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.036, 0.026), trimMat);
  stiffenerTop.position.set(0, 0.182, -0.21);
  const stiffenerBot = stiffenerTop.clone();
  stiffenerBot.position.z = 0.21;
  internals.add(stiffenerLeft, stiffenerRight, stiffenerTop, stiffenerBot);

  // HERO FOCAL MESH: Mirror-dark silicon GPU die (MeshPhysicalMaterial clearcoat only)
  const dieMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: dieTex,
    metalness: 0.94,
    roughness: 0.09,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    emissive: 0x0b2e4a,
    emissiveIntensity: 0.32,
  });
  const die = new THREE.Mesh(
    createRoundedBoxGeometry(0.26, 0.056, 0.26, 0.012, 0.005),
    dieMat
  );
  die.position.set(0, 0.214, 0);
  die.castShadow = true;
  internals.add(die);

  // 8 Symmetric HBM3e Memory Stacks via InstancedMesh (4 left + 4 right of die)
  const hbmGeo = createRoundedBoxGeometry(0.072, 0.052, 0.068, 0.006, 0.003);
  const hbmMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: hbmTex,
    metalness: 0.48,
    roughness: 0.3,
  });
  const hbmStacks = new THREE.InstancedMesh(hbmGeo, hbmMat, 8);
  const hbmZ = [-0.126, -0.042, 0.042, 0.126];
  let hIdx = 0;
  for (const sx of [-0.195, 0.195] as const) {
    for (let j = 0; j < 4; j++) {
      dummy.position.set(sx, 0.21, hbmZ[j]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      hbmStacks.setMatrixAt(hIdx++, dummy.matrix);
    }
  }
  hbmStacks.instanceMatrix.needsUpdate = true;
  hbmStacks.castShadow = true;
  internals.add(hbmStacks);

  // Cylindrical VRM capacitors flanking top/bottom power rail (InstancedMesh)
  const vrmGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.058, 12);
  const vrmCount = 16;
  const vrms = new THREE.InstancedMesh(vrmGeo, trimMat, vrmCount);
  for (let i = 0; i < 8; i++) {
    const vx = -0.35 + i * 0.10;
    dummy.position.set(vx, 0.185, -0.295);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    vrms.setMatrixAt(i, dummy.matrix);

    dummy.position.set(vx, 0.185, 0.295);
    dummy.updateMatrix();
    vrms.setMatrixAt(i + 8, dummy.matrix);
  }
  vrms.instanceMatrix.needsUpdate = true;
  internals.add(vrms);

  // Brushed copper heatpipes curving from die side collars out into side fin stacks
  const pipeSpecs: readonly THREE.Vector3[][] = [
    [
      new THREE.Vector3(-0.11, 0.23, -0.08),
      new THREE.Vector3(-0.34, 0.26, -0.14),
      new THREE.Vector3(-0.46, 0.28, -0.26),
      new THREE.Vector3(-0.56, 0.30, -0.32),
    ],
    [
      new THREE.Vector3(0.11, 0.23, -0.08),
      new THREE.Vector3(0.34, 0.26, -0.14),
      new THREE.Vector3(0.46, 0.28, -0.26),
      new THREE.Vector3(0.56, 0.30, -0.32),
    ],
    [
      new THREE.Vector3(-0.11, 0.23, 0.08),
      new THREE.Vector3(-0.34, 0.26, 0.14),
      new THREE.Vector3(-0.46, 0.28, 0.22),
      new THREE.Vector3(-0.56, 0.30, 0.28),
    ],
    [
      new THREE.Vector3(0.11, 0.23, 0.08),
      new THREE.Vector3(0.34, 0.26, 0.14),
      new THREE.Vector3(0.46, 0.28, 0.22),
      new THREE.Vector3(0.56, 0.30, 0.28),
    ],
  ];
  for (const pts of pipeSpecs) {
    const curve = new THREE.CatmullRomCurve3(pts);
    const pipe = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.017, 10, false), copperMat);
    pipe.castShadow = true;
    internals.add(pipe);
  }

  // Dark matte aluminum cooling fin array along left & right wings (InstancedMesh)
  const sideFinGeo = new THREE.BoxGeometry(0.15, 0.17, 0.011);
  const finsPerSide = 14;
  const finArray = new THREE.InstancedMesh(sideFinGeo, finMat, finsPerSide * 2);
  let fIdx = 0;
  for (const sx of [-0.46, 0.46] as const) {
    for (let i = 0; i < finsPerSide; i++) {
      const fz = -0.32 + (i / (finsPerSide - 1)) * 0.64;
      dummy.position.set(sx, 0.28, fz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      finArray.setMatrixAt(fIdx++, dummy.matrix);
    }
  }
  finArray.instanceMatrix.needsUpdate = true;
  finArray.castShadow = true;
  internals.add(finArray);

  // Directional trace LEDs pulsing crisply along copper busbars (InstancedMesh, no blobs!)
  const ledCount = 24;
  const ledGeo = new THREE.BoxGeometry(0.022, 0.012, 0.036);
  const ledMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const traceLeds = new THREE.InstancedMesh(ledGeo, ledMat, ledCount);
  const ledBaseColor = new THREE.Color(0xffe14d);
  const ledDimColor = new THREE.Color(0x1f2e3d);
  const ledTempColor = new THREE.Color();
  internals.add(traceLeds);

  // --- Exploded guide rails (visible only during exploded cutaway) ---
  const guideRailGroup = new THREE.Group();
  guideRailGroup.visible = false;
  const guideGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.42, 6);
  const guideMat = new THREE.MeshBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.45,
  });
  for (const [gx, gz] of [
    [-0.54, -0.34],
    [0.54, -0.34],
    [-0.54, 0.34],
    [0.54, 0.34],
  ] as const) {
    const rod = new THREE.Mesh(guideGeo, guideMat);
    rod.position.set(gx, 0.44, gz);
    guideRailGroup.add(rod);
  }
  root.add(guideRailGroup);

  // --- HINGED TOP ALUMINUM SHROUD LID ---
  const hingePivot = new THREE.Group();
  hingePivot.position.set(0, 0.47, -0.39);
  root.add(hingePivot);

  // Rear mechanical brass hinge knuckles
  const knuckleGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.14, 12);
  for (const hx of [-0.36, 0.36] as const) {
    const knuckle = new THREE.Mesh(knuckleGeo, copperMat);
    knuckle.rotation.z = Math.PI / 2;
    knuckle.position.set(hx, 0.0, 0.0);
    hingePivot.add(knuckle);
  }

  // Main shroud lid shell (clipped cleanly by localClipPlane in cross_section mode)
  const shroudTop = new THREE.Mesh(
    createRoundedBoxGeometry(1.24, 0.072, 0.80, 0.03, 0.012),
    shroudMat
  );
  shroudTop.position.set(0, 0.018, 0.39);
  shroudTop.castShadow = true;
  shroudTop.receiveShadow = true;
  hingePivot.add(shroudTop);

  // Skirted side apron on lid
  const shroudSkirtL = new THREE.Mesh(
    new THREE.BoxGeometry(0.035, 0.25, 0.78),
    shroudSideMat
  );
  shroudSkirtL.position.set(-0.605, -0.105, 0.39);
  const shroudSkirtR = shroudSkirtL.clone();
  shroudSkirtR.position.x = 0.605;
  const shroudSkirtF = new THREE.Mesh(
    new THREE.BoxGeometry(1.22, 0.12, 0.03),
    shroudSideMat
  );
  shroudSkirtF.position.set(0, -0.04, 0.775);
  hingePivot.add(shroudSkirtL, shroudSkirtR, shroudSkirtF);

  // Top external radiator fin deck on shroud (InstancedMesh)
  const topFinGeo = new THREE.BoxGeometry(0.016, 0.068, 0.56);
  const topFinCount = 20;
  const topFins = new THREE.InstancedMesh(topFinGeo, shroudSideMat, topFinCount);
  for (let i = 0; i < topFinCount; i++) {
    dummy.position.set(-0.475 + (i / (topFinCount - 1)) * 0.95, 0.078, 0.38);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    topFins.setMatrixAt(i, dummy.matrix);
  }
  topFins.instanceMatrix.needsUpdate = true;
  topFins.castShadow = true;
  hingePivot.add(topFins);

  // Crisp machined cut-face rim indicator bar showing wall thickness at slice plane
  const sliceRimMat = new THREE.MeshStandardMaterial({
    color: 0xe2a858,
    emissive: 0x6b4510,
    emissiveIntensity: 0.4,
    metalness: 0.85,
    roughness: 0.25,
  });
  const sliceRim = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.088, 0.80), sliceRimMat);
  sliceRim.visible = false;
  hingePivot.add(sliceRim);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(0, 0.29, 0.02);
  root.add(focusAnchor);

  const setProps = (state: MacroRigUpdateState) => {
    lastPropTitle = state.propTitle;
    lastPropMetric = state.propMetric;
    lastCalloutMetric = state.calloutMetric;
    lastPropSublabel = state.propSublabel;
    lastAccentColor = state.accentColor;
    lastPropItems = state.propItems;

    const accent = safeAccent(state.accentColor, "#FFE14D");
    const nextSpec: DynamicPropSpec = {
      propTitle: cleanPropText(state.propTitle || "COMPUTE CORE", 18),
      propSublabel: state.propSublabel ? cleanPropText(state.propSublabel, 22) : undefined,
      propMetric: state.propMetric ?? state.calloutMetric,
      propItems: state.propItems,
      accentColor: accent,
      seed: seed + 41,
    };
    const slotKey = buildPropCacheKey("server_slot", nextSpec);
    if (slotKey === currentSlotKey) {
      return;
    }
    currentSlotKey = slotKey;

    shroudMat.map = getCachedShroudLabelTex(nextSpec);
    ledBaseColor.set(accent);
    dieMat.emissive.copy(ledBaseColor).multiplyScalar(0.32);
    sliceRimMat.emissive.copy(ledBaseColor).multiplyScalar(0.28);
  };

  const update = (state: MacroRigUpdateState) => {
    const {
      time,
      beat,
      xray,
      payoff,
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
    const openAmt =
      beat === "establishing" ? 0 : easeIO(clamp(xk * 1.12));

    // Accent tint for directional trace pulses (zero per-frame allocations)
    statusLedMat.color.copy(openAmt > 0.25 ? ledBaseColor : closedLedColor);
    statusLedMat.emissive.copy(statusLedMat.color);
    statusLedMat.emissiveIntensity = 0.65 + 0.35 * Math.sin(time * 5.0);

    // Cutaway mode switching
    if (cutawayStyle === "exploded") {
      shroudMat.transparent = false;
      shroudMat.opacity = 1;
      shroudMat.depthWrite = true;
      shroudSideMat.transparent = false;
      shroudSideMat.opacity = 1;
      shroudSideMat.depthWrite = true;
      localClipPlane.constant = 1.4;
      hingePivot.rotation.x = 0;
      hingePivot.position.set(0, lerp(0.47, 0.86, openAmt), -0.39);
      guideRailGroup.visible = openAmt > 0.06;
      sliceRim.visible = false;
    } else if (cutawayStyle === "xray_shell") {
      shroudMat.transparent = true;
      shroudMat.opacity = lerp(1.0, 0.26, openAmt);
      shroudMat.depthWrite = openAmt < 0.3;
      shroudSideMat.transparent = true;
      shroudSideMat.opacity = lerp(1.0, 0.26, openAmt);
      shroudSideMat.depthWrite = openAmt < 0.3;
      localClipPlane.constant = 1.4;
      hingePivot.rotation.x = 0;
      hingePivot.position.set(0, 0.47, -0.39);
      guideRailGroup.visible = false;
      sliceRim.visible = false;
    } else {
      // cross_section: hinge opens gracefully + surgical X-axis clip reveals silicon die
      shroudMat.transparent = false;
      shroudMat.opacity = 1;
      shroudMat.depthWrite = true;
      shroudSideMat.transparent = false;
      shroudSideMat.opacity = 1;
      shroudSideMat.depthWrite = true;
      const sliceX = lerp(0.74, -0.26, openAmt);
      localClipPlane.constant = sliceX;
      hingePivot.position.set(0, 0.47, -0.39);
      hingePivot.rotation.x = -openAmt * 0.72; // lifts cleanly upward (~41 deg)
      guideRailGroup.visible = false;
      sliceRim.visible = openAmt > 0.06;
      sliceRim.position.set(sliceX, 0.018, 0.39);
    }

    // Transform local clip plane into world space so Z/pos/scale from stage work cleanly
    root.updateWorldMatrix(true, false);
    normalMatrix.getNormalMatrix(root.matrixWorld);
    worldClipPlane.copy(localClipPlane).applyMatrix4(root.matrixWorld, normalMatrix);

    // Spin intake & exhaust fans smoothly
    const spinSpeed = beat === "xray" || beat === "result" ? 13.5 : 6.2;
    for (let i = 0; i < fanRotors.length; i++) {
      fanRotors[i].rotation.z = time * spinSpeed * (i % 2 === 0 ? 1 : -1);
    }

    // Mirror-dark silicon die subtly breathes emissive edge when exposed
    const diePulse = 0.25 + 0.35 * openAmt * (0.6 + 0.4 * Math.sin(time * 5.2)) + payoff * 0.2;
    dieMat.emissiveIntensity = sstep(0, 1, diePulse) * 0.72;

    // Directional LED pulses racing along both copper busbars
    for (let i = 0; i < ledCount; i++) {
      const side = i < 12 ? -1 : 1;
      const idx = i % 12;
      const t = idx / 11;
      const lz = lerp(-0.29, 0.29, t);
      const wave = Math.sin(time * 7.5 - idx * 0.65 + (side < 0 ? 0 : Math.PI));
      const lit = clamp((wave + 0.35) / 1.35) * (0.35 + 0.65 * openAmt);
      dummy.position.set(side * 0.50, 0.20, lz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 0.8 + lit * 0.45);
      dummy.updateMatrix();
      traceLeds.setMatrixAt(i, dummy.matrix);
      ledTempColor.copy(ledDimColor).lerp(ledBaseColor, lit);
      traceLeds.setColorAt(i, ledTempColor);
    }
    traceLeds.instanceMatrix.needsUpdate = true;
    if (traceLeds.instanceColor) {
      traceLeds.instanceColor.needsUpdate = true;
    }
  };

  return {
    id: "ai_chip_server",
    root,
    focusAnchor,
    heroHeight: 0.42,
    setProps,
    update,
  };
}
