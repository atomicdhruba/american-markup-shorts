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

type ScreenMode = "due" | "approved" | "approved_cut";

function makeAnodizedTex(baseHex: string, seed: number): {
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
        rng() < 0.5 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.038)";
      ctx.fillRect(0, y, w, 1 + rng() * 1.5);
    }
    for (let i = 0; i < 2400; i++) {
      ctx.fillStyle =
        rng() < 0.5 ? "rgba(255,255,255,0.02)" : "rgba(0,0,0,0.03)";
      ctx.fillRect(rng() * w, rng() * h, 1.4, 1.4);
    }
  });
  const bumpMap = createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed + 17);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) {
        const y = rng() * h;
        const v = rng() < 0.5 ? 110 : 148;
        ctx.fillStyle = `rgba(${v},${v},${v},0.32)`;
        ctx.fillRect(0, y, w, 1.2);
      }
    },
    false
  );
  return { map, bumpMap };
}

function makeSkinTex(seed: number): THREE.CanvasTexture {
  return createCanvasTex(512, 512, (ctx, w, h) => {
    const rng = mulberry32(seed);
    ctx.fillStyle = "#d9a480";
    ctx.fillRect(0, 0, w, h);
    // Subtle skin subsurface mottling
    for (let i = 0; i < 2200; i++) {
      ctx.fillStyle =
        rng() < 0.5 ? "rgba(255,222,198,0.05)" : "rgba(150,86,58,0.055)";
      const r = 1 + rng() * 3.5;
      ctx.beginPath();
      ctx.arc(rng() * w, rng() * h, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function makePcbTex(seed: number): THREE.CanvasTexture {
  return createCanvasTex(512, 512, (ctx, w, h) => {
    const rng = mulberry32(seed);
    ctx.fillStyle = "#0b3d2c";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(24, 108, 76, 0.28)";
    ctx.lineWidth = 1.5;
    for (let i = 0; i < w; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(w, i);
      ctx.stroke();
    }
    ctx.lineCap = "round";
    for (let i = 0; i < 58; i++) {
      let x = Math.round((rng() * w) / 20) * 20;
      let y = Math.round((rng() * h) / 20) * 20;
      ctx.strokeStyle = i % 4 === 0 ? "#d9a94b" : "#248763";
      ctx.lineWidth = i % 4 === 0 ? 4 : 2.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      const segs = 3 + Math.floor(rng() * 4);
      for (let s = 0; s < segs; s++) {
        const dir = Math.floor(rng() * 4);
        const step = 28 + Math.floor(rng() * 3) * 24;
        if (dir === 0) x += step;
        else if (dir === 1) y += step;
        else if (dir === 2) {
          x += step * 0.7;
          y += step * 0.7;
        } else {
          x -= step * 0.7;
          y += step * 0.7;
        }
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.fillStyle = "#e6ba5c";
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(220,245,235,0.42)";
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 20, w - 40, h - 40);
    ctx.fillStyle = "rgba(220,245,235,0.72)";
    ctx.font = "bold 16px monospace";
    ctx.fillText("POS-SEC v5", 32, 46);
    ctx.fillText("NFC-COIL", 360, 480);
  });
}

function makeCreditCardTex(): THREE.CanvasTexture {
  return createCanvasTex(512, 320, (ctx, w, h) => {
    const gr = ctx.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, "#141b26");
    gr.addColorStop(0.45, "#27344d");
    gr.addColorStop(1, "#0e141e");
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);

    // Subtle specular metallic diagonal ribbon
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.beginPath();
    ctx.moveTo(w * 0.2, 0);
    ctx.lineTo(w * 0.56, 0);
    ctx.lineTo(w * 0.2, h);
    ctx.lineTo(-w * 0.14, h);
    ctx.closePath();
    ctx.fill();

    // Fine gold edge accent
    ctx.fillStyle = "#ffe14d";
    ctx.fillRect(0, h - 28, w, 7);

    // Header
    ctx.fillStyle = "#94a3b8";
    ctx.font = "bold 16px sans-serif";
    ctx.fillText("MEMBER DEBIT", 36, 52);

    // Contactless symbol
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(146, 134, 10 + i * 9, -0.7, 0.7);
      ctx.stroke();
    }

    // Embossed digits
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "bold 26px monospace";
    ctx.fillText("4532  8910  2241  9088", 36, 224);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "bold 14px sans-serif";
    ctx.fillText("VALID 08/29", 36, 266);

    // Unbranded dual circle mark
    ctx.fillStyle = "#dc2626";
    ctx.beginPath();
    ctx.arc(w - 76, h - 68, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(250,204,21,0.92)";
    ctx.beginPath();
    ctx.arc(w - 50, h - 68, 22, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawScreenCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  mode: ScreenMode
): void {
  const gr = ctx.createLinearGradient(0, 0, 0, h);
  if (mode === "approved" || mode === "approved_cut") {
    gr.addColorStop(0, "#0b221a");
    gr.addColorStop(1, "#060e12");
  } else {
    gr.addColorStop(0, "#0c192c");
    gr.addColorStop(1, "#060d18");
  }
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, w, h);

  const isCut = mode === "approved_cut";
  const isApprovedMode = mode === "approved" || isCut;

  // Header bar
  ctx.fillStyle = isApprovedMode
    ? "rgba(34,197,94,0.22)"
    : "rgba(255,255,255,0.08)";
  ctx.fillRect(0, 0, w, 54);
  ctx.font = "bold 22px sans-serif";
  ctx.fillStyle = isApprovedMode ? "#4ade80" : "#7dd3fc";
  ctx.fillText(isApprovedMode ? "APPROVED" : "SECURE PAY", 28, 35);

  ctx.fillStyle = isApprovedMode ? "#22c55e" : "#38bdf8";
  ctx.beginPath();
  ctx.arc(isCut ? 294 : w - 34, 27, 9, 0, Math.PI * 2);
  ctx.fill();

  const cx = isCut ? 172 : w / 2;
  ctx.textAlign = "center";
  if (mode === "due") {
    // Contactless arcs
    ctx.save();
    ctx.translate(cx, 162);
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 8;
    ctx.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      ctx.globalAlpha = 0.95 - i * 0.24;
      ctx.beginPath();
      ctx.arc(0, 0, 26 + i * 21, -Math.PI * 0.72, -Math.PI * 0.28);
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    ctx.fillStyle = "rgba(15,34,58,0.92)";
    ctx.strokeStyle = "rgba(56,189,248,0.5)";
    ctx.lineWidth = 3;
    ctx.fillRect(42, 198, w - 84, 178);
    ctx.strokeRect(42, 198, w - 84, 178);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "bold 24px sans-serif";
    ctx.fillText("TOTAL DUE", cx, 246);
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 84px sans-serif";
    ctx.fillText("$100.00", cx, 338);

    ctx.fillStyle = "#ffe14d";
    ctx.font = "bold 26px sans-serif";
    ctx.fillText("TAP CARD", cx, 434);
  } else {
    // Checkmark badge
    ctx.fillStyle = "#16a34a";
    ctx.beginPath();
    ctx.arc(cx, 118, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 9;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx - 16, 119);
    ctx.lineTo(cx - 4, 132);
    ctx.lineTo(cx + 18, 104);
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.font = isCut ? "900 60px sans-serif" : "900 66px sans-serif";
    ctx.fillText("$100.00", cx, 224);

    // High-contrast red fee banner (sized to stay 100% legible in cutaway!)
    const bannerX = isCut ? 24 : 36;
    const bannerW = isCut ? 296 : w - 72;
    ctx.fillStyle = "#dc2626";
    ctx.fillRect(bannerX, 260, bannerW, 92);
    ctx.strokeStyle = "#fca5a5";
    ctx.lineWidth = 3;
    ctx.strokeRect(bannerX, 260, bannerW, 92);
    ctx.fillStyle = "#ffffff";
    ctx.font = isCut ? "900 40px sans-serif" : "900 40px sans-serif";
    ctx.fillText(isCut ? "+3% FEE" : "APPROVED +3% FEE", cx, 320);

    ctx.fillStyle = "#ffe14d";
    ctx.font = isCut ? "bold 24px monospace" : "bold 26px monospace";
    ctx.fillText(isCut ? "TOLL: $3.00" : "SWIPE TOLL: $3.00", cx, 408);
    ctx.fillStyle = "#94a3b8";
    ctx.font = isCut ? "bold 20px monospace" : "bold 20px monospace";
    ctx.fillText(isCut ? "NET: $97.00" : "MERCHANT NET $97.00", cx, 452);
  }
  ctx.textAlign = "left";
}

function makeCoinTextures(seed: number): {
  faceMap: THREE.CanvasTexture;
  edgeMap: THREE.CanvasTexture;
} {
  const faceMap = createCanvasTex(256, 256, (ctx, w, h) => {
    const gr = ctx.createRadialGradient(w * 0.38, h * 0.34, 8, w / 2, h / 2, w / 2);
    gr.addColorStop(0, "#fff0b0");
    gr.addColorStop(0.55, "#d8a138");
    gr.addColorStop(1, "#8c5f16");
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#7c5210";
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w * 0.42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#6e460d";
    ctx.font = "900 132px sans-serif";
    ctx.fillText("$", w / 2 + 2, h / 2 + 6);
    ctx.fillStyle = "#ffe89a";
    ctx.fillText("$", w / 2, h / 2 + 2);
  });
  const edgeMap = createCanvasTex(
    256,
    32,
    (ctx, w, h) => {
      const rng = mulberry32(seed);
      ctx.fillStyle = "#a87822";
      ctx.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 6) {
        ctx.fillStyle = x % 12 === 0 ? "#f2cc6c" : "#6b470c";
        ctx.fillRect(x, 0, 3, h);
      }
      for (let i = 0; i < 20; i++) {
        ctx.fillStyle = "rgba(255,240,180,0.08)";
        ctx.fillRect(rng() * w, 0, 6, h);
      }
    },
    true,
    [2, 1]
  );
  return { faceMap, edgeMap };
}

function buildSculptedFinger(
  len1: number,
  len2: number,
  radius: number,
  skinMat: THREE.MeshStandardMaterial,
  nailMat: THREE.MeshStandardMaterial,
  curl1: number,
  curl2: number
): THREE.Group {
  const root = new THREE.Group();
  // Smooth organic joint blend spheres matched tightly to phalanx radii (no bead seams)
  const baseJoint = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.94, 14, 12),
    skinMat
  );
  baseJoint.scale.set(1.06, 0.86, 0.96);
  root.add(baseJoint);

  const p1Pivot = new THREE.Group();
  p1Pivot.rotation.z = curl1;
  root.add(p1Pivot);

  const phal1 = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.84, radius * 0.94, len1 + radius * 0.2, 16),
    skinMat
  );
  phal1.position.set(-len1 * 0.5, 0, 0);
  phal1.rotation.z = Math.PI * 0.5;
  phal1.scale.set(1.0, 0.86, 0.96);
  phal1.castShadow = true;
  p1Pivot.add(phal1);

  const midJoint = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.84, 14, 12),
    skinMat
  );
  midJoint.scale.set(1.04, 0.85, 0.95);
  midJoint.position.set(-len1, 0, 0);
  p1Pivot.add(midJoint);

  const p2Pivot = new THREE.Group();
  p2Pivot.position.set(-len1, 0, 0);
  p2Pivot.rotation.z = curl2;
  p1Pivot.add(p2Pivot);

  const phal2 = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.72, radius * 0.84, len2 + radius * 0.16, 16),
    skinMat
  );
  phal2.position.set(-len2 * 0.5, 0, 0);
  phal2.rotation.z = Math.PI * 0.5;
  phal2.scale.set(1.0, 0.84, 0.94);
  phal2.castShadow = true;
  p2Pivot.add(phal2);

  const tip = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.72, 14, 12),
    skinMat
  );
  tip.position.set(-len2, 0, 0);
  tip.scale.set(1.08, 0.82, 0.94);
  tip.castShadow = true;
  p2Pivot.add(tip);

  const nail = new THREE.Mesh(
    createRoundedBoxGeometry(len2 * 0.44, radius * 0.22, radius * 0.84, 0.005, 0.002),
    nailMat
  );
  nail.position.set(-len2 * 0.84, radius * 0.52, 0);
  p2Pivot.add(nail);

  return root;
}

export function buildCardTerminalRig(seed = 101): RigHandle {
  const root = new THREE.Group();
  const metal = makeAnodizedTex("#252d3b", seed);
  const pcbTex = makePcbTex(seed + 5);
  const cardTex = makeCreditCardTex();
  const skinTex = makeSkinTex(seed + 9);
  const coinTex = makeCoinTextures(seed + 13);

  // Dynamic dual-state screen canvas
  const screenCanvas = document.createElement("canvas");
  screenCanvas.width = 512;
  screenCanvas.height = 512;
  const screenCtx = screenCanvas.getContext("2d");
  if (screenCtx) {
    drawScreenCanvas(screenCtx, 512, 512, "due");
  }
  const screenTex = new THREE.CanvasTexture(screenCanvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  screenTex.anisotropy = 4;
  screenTex.needsUpdate = true;
  let currentScreenMode: ScreenMode = "due";

  // World-space clipping plane synced every update() from local X slice
  const localSlicePlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0.35);
  const worldSlicePlane = new THREE.Plane();
  const _planeMat = new THREE.Matrix4();

  const shellMat = new THREE.MeshStandardMaterial({
    map: metal.map,
    bumpMap: metal.bumpMap,
    bumpScale: 0.006,
    color: 0x3b4454,
    metalness: 0.58,
    roughness: 0.36,
    clippingPlanes: [worldSlicePlane],
    clipShadows: true,
    side: THREE.DoubleSide,
  });

  const staticBodyMat = new THREE.MeshStandardMaterial({
    map: metal.map,
    bumpMap: metal.bumpMap,
    bumpScale: 0.006,
    color: 0x2c3442,
    metalness: 0.52,
    roughness: 0.42,
  });

  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x16191f,
    metalness: 0.04,
    roughness: 0.88,
  });

  const sliceRimMat = new THREE.MeshStandardMaterial({
    color: 0x7a8799,
    emissive: 0x1e293b,
    emissiveIntensity: 0.14,
    metalness: 0.18,
    roughness: 0.66,
  });

  // Shift terminal slightly left (-0.08) so side coin tray stays cleanly inside X: 64..912
  const terminal = new THREE.Group();
  terminal.position.set(-0.08, 0, 0);
  root.add(terminal);

  // 4 grounded rubber feet seated flush at y = 0
  const footGeo = new THREE.CylinderGeometry(0.032, 0.036, 0.022, 16);
  const footCoords: readonly [number, number][] = [
    [-0.20, -0.18],
    [0.20, -0.18],
    [-0.20, 0.20],
    [0.20, 0.20],
  ];
  for (const [fx, fz] of footCoords) {
    const foot = new THREE.Mesh(footGeo, rubberMat);
    foot.position.set(fx, 0.011, fz);
    foot.castShadow = true;
    foot.receiveShadow = true;
    terminal.add(foot);
  }

  // Lower solid chassis floor tray (always grounded opaque base)
  const baseTray = new THREE.Mesh(
    createRoundedBoxGeometry(0.50, 0.058, 0.52, 0.042, 0.012),
    staticBodyMat
  );
  baseTray.position.set(0, 0.048, 0.01);
  baseTray.castShadow = true;
  baseTray.receiveShadow = true;
  terminal.add(baseTray);

  // Sloped terminal outer profile (extruded side silhouette!)
  const sideShape = new THREE.Shape();
  sideShape.moveTo(-0.24, 0.055); // rear bottom
  sideShape.lineTo(0.26, 0.055); // front bottom
  sideShape.lineTo(0.27, 0.145); // front chin
  sideShape.lineTo(0.03, 0.44); // angled screen slope end
  sideShape.lineTo(-0.05, 0.59); // raised top NFC bezel crest
  sideShape.lineTo(-0.22, 0.55); // rear NFC slope
  sideShape.lineTo(-0.26, 0.34); // thermal roll back bump
  sideShape.closePath();

  const shellGeo = new THREE.ExtrudeGeometry(sideShape, {
    depth: 0.44,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.02,
    bevelSegments: 3,
    curveSegments: 8,
  });
  shellGeo.center();
  // Rotate so shape X runs along +Z (front), extrude depth runs along X (width)
  shellGeo.rotateY(-Math.PI * 0.5);
  shellGeo.computeVertexNormals();

  // Group for cutaway outer shell (clips in cross_section, slides in exploded, dims in xray_shell)
  const shellGroup = new THREE.Group();
  terminal.add(shellGroup);

  const outerShell = new THREE.Mesh(shellGeo, shellMat);
  outerShell.position.set(0, 0.325, 0.005);
  outerShell.castShadow = true;
  outerShell.receiveShadow = true;
  shellGroup.add(outerShell);

  // Left outer shell wall stays opaque as grounded silhouette context

  // Sloped top NFC glass tap deck (hero clearcoat surface #1)
  const nfcPadMat = new THREE.MeshPhysicalMaterial({
    color: 0x0e1624,
    roughness: 0.14,
    metalness: 0.25,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
    clippingPlanes: [worldSlicePlane],
    side: THREE.DoubleSide,
  });
  const nfcPad = new THREE.Mesh(
    createRoundedBoxGeometry(0.42, 0.02, 0.21, 0.028, 0.005),
    nfcPadMat
  );
  const nfcSlopeAngle = 0.24; // tilts gently toward front viewer (+Z)
  nfcPad.position.set(0, 0.578, -0.105);
  nfcPad.rotation.x = nfcSlopeAngle;
  nfcPad.castShadow = true;
  nfcPad.receiveShadow = true;
  shellGroup.add(nfcPad);

  // Subtle NFC wave ring decal printed on top glass
  const nfcIconMat = new THREE.MeshBasicMaterial({
    map: createCanvasTex(256, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 7;
      ctx.lineCap = "round";
      for (let i = 0; i < 4; i++) {
        ctx.globalAlpha = 0.92 - i * 0.18;
        ctx.beginPath();
        ctx.arc(w / 2, h * 0.68, 16 + i * 16, -Math.PI * 0.78, -Math.PI * 0.22);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#94a3b8";
      ctx.font = "bold 18px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("TAP TO PAY", w / 2, h * 0.9);
    }),
    transparent: true,
    opacity: 0.9,
    clippingPlanes: [worldSlicePlane],
  });
  const nfcDecal = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.12), nfcIconMat);
  nfcDecal.rotation.x = -Math.PI * 0.5;
  nfcDecal.position.set(0, 0.0115, 0.01);
  nfcPad.add(nfcDecal);

  // Status LED strip right above screen crest
  const statusLedMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.5,
    roughness: 0.25,
    clippingPlanes: [worldSlicePlane],
  });
  const statusLed = new THREE.Mesh(
    createRoundedBoxGeometry(0.22, 0.012, 0.018, 0.004, 0.002),
    statusLedMat
  );
  statusLed.position.set(0, 0.535, 0.006);
  statusLed.rotation.x = 0.62;
  shellGroup.add(statusLed);

  // Angled high-contrast emissive LCD screen
  const screenBezelMat = new THREE.MeshStandardMaterial({
    color: 0x0b1018,
    roughness: 0.28,
    metalness: 0.35,
    clippingPlanes: [worldSlicePlane],
  });
  const screenBezel = new THREE.Mesh(
    createRoundedBoxGeometry(0.39, 0.295, 0.02, 0.022, 0.005),
    screenBezelMat
  );
  screenBezel.position.set(0, 0.365, 0.118);
  screenBezel.rotation.x = -0.78;
  shellGroup.add(screenBezel);

  const screenFaceMat = new THREE.MeshStandardMaterial({
    map: screenTex,
    emissiveMap: screenTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.92,
    roughness: 0.16,
    metalness: 0.05,
    clippingPlanes: [worldSlicePlane],
  });
  const screenFace = new THREE.Mesh(new THREE.PlaneGeometry(0.348, 0.252), screenFaceMat);
  screenFace.position.set(0, 0, 0.0112);
  screenBezel.add(screenFace);

  // Compact tactile rubber keypad (InstancedMesh — 1 draw call for 12 keys!)
  const keyGeo = createRoundedBoxGeometry(0.068, 0.018, 0.036, 0.005, 0.003);
  const keyMat = new THREE.MeshStandardMaterial({
    color: 0x222936,
    roughness: 0.62,
    metalness: 0.15,
    clippingPlanes: [worldSlicePlane],
  });
  const keypad = new THREE.InstancedMesh(keyGeo, keyMat, 12);
  const dummy = new THREE.Object3D();
  const keyColor = new THREE.Color();
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c;
      const kx = (c - 1) * 0.092;
      const ky = 0.22 - r * 0.032;
      const kz = 0.205 + r * 0.028;
      dummy.position.set(kx, ky, kz);
      dummy.rotation.set(0.68, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      keypad.setMatrixAt(idx, dummy.matrix);
      if (r === 3 && c === 0) keyColor.setHex(0xdc2626); // Cancel
      else if (r === 3 && c === 1) keyColor.setHex(0xeab308); // Clear
      else if (r === 3 && c === 2) keyColor.setHex(0x16a34a); // Enter
      else keyColor.setHex(0x283140);
      keypad.setColorAt(idx, keyColor);
    }
  }
  keypad.instanceMatrix.needsUpdate = true;
  if (keypad.instanceColor) keypad.instanceColor.needsUpdate = true;
  shellGroup.add(keypad);

  // Thick matte-grey inner wall rim (U-frame shell cross-section matching exact outerShell bounds!)
  const outerRimPts = [
    new THREE.Vector2(-0.24, 0.055),
    new THREE.Vector2(0.26, 0.055),
    new THREE.Vector2(0.27, 0.145),
    new THREE.Vector2(0.03, 0.44),
    new THREE.Vector2(-0.05, 0.59),
    new THREE.Vector2(-0.22, 0.55),
    new THREE.Vector2(-0.26, 0.34),
  ];
  const rimFrameShape = new THREE.Shape(outerRimPts);
  rimFrameShape.closePath();

  const innerWallThickness = 0.032;
  const cxRim = -0.02;
  const cyRim = 0.31;
  const innerRimHole = new THREE.Path();
  for (let i = outerRimPts.length - 1; i >= 0; i--) {
    const pt = outerRimPts[i];
    const vx = pt.x - cxRim;
    const vy = pt.y - cyRim;
    const len = Math.hypot(vx, vy) || 1;
    const ix = pt.x - (vx / len) * innerWallThickness;
    const iy = pt.y - (vy / len) * innerWallThickness;
    if (i === outerRimPts.length - 1) innerRimHole.moveTo(ix, iy);
    else innerRimHole.lineTo(ix, iy);
  }
  innerRimHole.closePath();
  rimFrameShape.holes.push(innerRimHole);

  const rimGeo = new THREE.ExtrudeGeometry(rimFrameShape, {
    depth: 0.026,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 6,
  });
  rimGeo.computeBoundingBox();
  const shellRawBox = new THREE.ExtrudeGeometry(sideShape, {
    depth: 0.44,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.02,
    bevelSegments: 3,
    curveSegments: 8,
  });
  shellRawBox.computeBoundingBox();
  const rawCenter = new THREE.Vector3();
  shellRawBox.boundingBox?.getCenter(rawCenter);
  shellRawBox.dispose();
  // Match shellGeo.center() + rotateY(-PI/2) alignment identically!
  rimGeo.translate(-rawCenter.x, -rawCenter.y, -0.013);
  rimGeo.rotateY(-Math.PI * 0.5);
  rimGeo.computeVertexNormals();

  const rimFrame = new THREE.Mesh(rimGeo, sliceRimMat);
  rimFrame.position.set(0, 0.325, 0.005);
  rimFrame.castShadow = true;
  rimFrame.receiveShadow = true;
  rimFrame.visible = false;
  terminal.add(rimFrame);

  // ---------- INTERNAL CUTAWAY MECHANISM ----------
  const internals = new THREE.Group();
  terminal.add(internals);

  // Dark inner structural backing cavity on left side (frames copper & PCB with deep shadows)
  const cavityMat = new THREE.MeshStandardMaterial({
    color: 0x10151f,
    roughness: 0.85,
    metalness: 0.2,
  });
  const cavityWall = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.38, 0.38), cavityMat);
  cavityWall.position.set(-0.18, 0.26, -0.01);
  internals.add(cavityWall);

  // Matte deep-green PCB sitting vertically-tilted inside terminal cavity
  const pcbMat = new THREE.MeshStandardMaterial({
    map: pcbTex,
    roughness: 0.56,
    metalness: 0.12,
  });
  const pcb = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.018, 0.36), pcbMat);
  pcb.position.set(0.0, 0.19, 0.0);
  pcb.rotation.x = 0.22;
  internals.add(pcb);

  // Central ASIC security processor mounted on PCB
  const icMat = new THREE.MeshStandardMaterial({
    color: 0x171b22,
    roughness: 0.35,
    metalness: 0.45,
  });
  const asicChip = new THREE.Mesh(
    createRoundedBoxGeometry(0.11, 0.022, 0.11, 0.006, 0.003),
    icMat
  );
  asicChip.position.set(-0.02, 0.02, 0.02);
  pcb.add(asicChip);

  const asicCapMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xff5a26,
    emissiveIntensity: 0.25,
    roughness: 0.35,
    metalness: 0.65,
  });
  const asicStripe = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.006, 0.014), asicCapMat);
  asicStripe.position.set(0, 0.013, 0);
  asicChip.add(asicStripe);

  // Instanced SMD capacitors/resistors along PCB
  const smdGeo = new THREE.BoxGeometry(0.018, 0.012, 0.011);
  const smdMat = new THREE.MeshStandardMaterial({
    color: 0xd9a441,
    metalness: 0.78,
    roughness: 0.32,
  });
  const smds = new THREE.InstancedMesh(smdGeo, smdMat, 14);
  const rng = mulberry32(seed + 41);
  for (let i = 0; i < 14; i++) {
    const sx = (rng() - 0.5) * 0.26;
    const sz = (rng() - 0.5) * 0.24;
    dummy.position.set(sx < 0.05 && sx > -0.09 && Math.abs(sz) < 0.08 ? 0.11 : sx, 0.014, sz);
    dummy.rotation.set(0, rng() > 0.5 ? Math.PI * 0.5 : 0, 0);
    dummy.scale.setScalar(0.8 + rng() * 0.5);
    dummy.updateMatrix();
    smds.setMatrixAt(i, dummy.matrix);
  }
  smds.instanceMatrix.needsUpdate = true;
  pcb.add(smds);

  // 3D Coiled Copper NFC Antenna Loop directly beneath top NFC pad
  const copperMat = new THREE.MeshStandardMaterial({
    color: 0xd67c44,
    emissive: 0xb45309,
    emissiveIntensity: 0.15,
    metalness: 0.9,
    roughness: 0.26,
  });
  const coilGroup = new THREE.Group();
  coilGroup.position.set(0.01, 0.495, -0.09);
  coilGroup.rotation.x = nfcSlopeAngle;
  internals.add(coilGroup);

  const spiralPts: THREE.Vector3[] = [];
  const turns = 4;
  const totalPts = 64;
  for (let i = 0; i <= totalPts; i++) {
    const t = i / totalPts;
    const angle = t * turns * Math.PI * 2;
    const rx = lerp(0.155, 0.068, t);
    const rz = lerp(0.072, 0.032, t);
    // Squarish rounded rectangle profile for realistic NFC antenna coil
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const px = Math.sign(ca) * Math.pow(Math.abs(ca), 0.55) * rx;
    const pz = Math.sign(sa) * Math.pow(Math.abs(sa), 0.55) * rz;
    spiralPts.push(new THREE.Vector3(px, 0, pz));
  }
  const coilCurve = new THREE.CatmullRomCurve3(spiralPts);
  const nfcCoil = new THREE.Mesh(
    new THREE.TubeGeometry(coilCurve, 84, 0.0055, 8, false),
    copperMat
  );
  coilGroup.add(nfcCoil);

  // Silver EMV contact block behind front chin
  const silverMat = new THREE.MeshStandardMaterial({
    color: 0xbcc5d1,
    metalness: 0.86,
    roughness: 0.28,
  });
  const emvBlock = new THREE.Mesh(
    createRoundedBoxGeometry(0.18, 0.044, 0.09, 0.008, 0.003),
    silverMat
  );
  emvBlock.position.set(0.02, 0.115, 0.165);
  internals.add(emvBlock);
  for (let p = -2; p <= 2; p++) {
    const pin = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.008, 0.032), smdMat);
    pin.position.set(p * 0.028, 0.024, 0);
    emvBlock.add(pin);
  }

  // Mini internal thermal roll nestled in rear upper bay
  const paperMat = new THREE.MeshStandardMaterial({
    color: 0xeae5da,
    roughness: 0.9,
    metalness: 0.0,
  });
  const rollGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.24, 24);
  rollGeo.rotateZ(Math.PI * 0.5);
  const thermalRoll = new THREE.Mesh(rollGeo, paperMat);
  thermalRoll.position.set(-0.04, 0.34, -0.155);
  internals.add(thermalRoll);

  // ---------- INTERIOR BRASS COIN CHUTE & ISSUER TRAY ----------
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc9963b,
    metalness: 0.88,
    roughness: 0.28,
  });
  // Chute ends cleanly above the tray lip & top stacked coin (top coin surface y = 0.095 -> >= 0.039u clearance!)
  const chuteStart = new THREE.Vector3(0.03, 0.238, 0.035);
  const chuteEnd = new THREE.Vector3(0.376, 0.140, 0.066);
  const chuteCurve = new THREE.CatmullRomCurve3([
    chuteStart,
    new THREE.Vector3(0.15, 0.205, 0.046),
    new THREE.Vector3(0.27, 0.171, 0.056),
    chuteEnd,
  ]);
  const chuteVec = new THREE.Vector3().subVectors(chuteEnd, chuteStart);
  const chuteLen = chuteVec.length();
  const chuteMid = new THREE.Vector3().addVectors(chuteStart, chuteEnd).multiplyScalar(0.5);
  // Machined U-channel brass chute floor + side rails aligned exactly with chuteCurve
  const chuteDeck = new THREE.Mesh(new THREE.BoxGeometry(chuteLen, 0.012, 0.086), brassMat);
  chuteDeck.position.copy(chuteMid);
  chuteDeck.quaternion.setFromUnitVectors(
    new THREE.Vector3(1, 0, 0),
    chuteVec.clone().normalize()
  );
  chuteDeck.castShadow = true;
  internals.add(chuteDeck);
  for (const rz of [-0.042, 0.042]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(chuteLen, 0.026, 0.008), brassMat);
    rail.position.set(0, 0.014, rz);
    chuteDeck.add(rail);
  }

  // Issuer catch tray seated flush on y = 0 at right side (total terminal+tray X stays <= +0.52)
  const trayGroup = new THREE.Group();
  trayGroup.position.set(0.46, 0, 0.07);
  terminal.add(trayGroup);

  const trayFloor = new THREE.Mesh(
    createRoundedBoxGeometry(0.22, 0.024, 0.20, 0.022, 0.006),
    staticBodyMat
  );
  trayFloor.position.set(0, 0.012, 0);
  trayFloor.castShadow = true;
  trayFloor.receiveShadow = true;
  trayGroup.add(trayFloor);

  const wallGeoFB = new THREE.BoxGeometry(0.21, 0.052, 0.014);
  const wallGeoLR = new THREE.BoxGeometry(0.014, 0.052, 0.19);
  for (const wz of [-0.092, 0.092]) {
    const w = new THREE.Mesh(wallGeoFB, brassMat);
    w.position.set(0, 0.036, wz);
    trayGroup.add(w);
  }
  const wR = new THREE.Mesh(wallGeoLR, brassMat);
  wR.position.set(0.10, 0.036, 0);
  trayGroup.add(wR);

  // Pooled InstancedMesh physical brass coins (12 ridged coins, 1 draw call!)
  const coinRadius = 0.036;
  const coinThick = 0.011;
  const coinCount = 12;
  const coinGeo = new THREE.CylinderGeometry(coinRadius, coinRadius, coinThick, 22, 1);
  const coinMatFace = new THREE.MeshStandardMaterial({
    map: coinTex.faceMap,
    metalness: 0.88,
    roughness: 0.26,
  });
  const coinMatEdge = new THREE.MeshStandardMaterial({
    map: coinTex.edgeMap,
    metalness: 0.9,
    roughness: 0.34,
  });
  const coinsMesh = new THREE.InstancedMesh(
    coinGeo,
    [coinMatEdge, coinMatFace, coinMatFace],
    coinCount
  );
  coinsMesh.castShadow = true;
  coinsMesh.receiveShadow = true;
  terminal.add(coinsMesh);

  // Precomputed landing stack positions inside issuer tray (2 neat stacks of 6!)
  const stackPos: THREE.Vector3[] = [];
  for (let i = 0; i < coinCount; i++) {
    const stackIdx = i < 6 ? 0 : 1;
    const heightIdx = i % 6;
    const sx = 0.46 + (stackIdx === 0 ? -0.042 : 0.044) + ((i % 3) - 1) * 0.004;
    const sz = 0.07 + (stackIdx === 0 ? -0.018 : 0.022) + ((i % 2) - 0.5) * 0.005;
    stackPos.push(new THREE.Vector3(sx, 0.024 + coinThick * 0.5 + heightIdx * (coinThick + 0.001), sz));
  }
  const _coinPt = new THREE.Vector3();

  // ---------- SCULPTED ARTICULATED FOREARM, HAND & BEVELED EMV CARD ----------
  const skinMat = new THREE.MeshStandardMaterial({
    map: skinTex,
    roughness: 0.58,
    metalness: 0.02,
  });
  const nailMat = new THREE.MeshStandardMaterial({
    color: 0xeec9b0,
    roughness: 0.38,
    metalness: 0.04,
  });
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.82,
    metalness: 0.02,
  });
  const cuffMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.78,
    metalness: 0.0,
  });

  // Pivot right around NFC tap center so card always touches parallel to glass pad
  const handRig = new THREE.Group();
  terminal.add(handRig);

  // Card is a child of handRig — ZERO floating unheld cards!
  const cardMatFace = new THREE.MeshPhysicalMaterial({
    map: cardTex,
    metalness: 0.38,
    roughness: 0.28,
    clearcoat: 0.55,
    clearcoatRoughness: 0.22,
  });
  const cardGeo = createRoundedBoxGeometry(0.32, 0.012, 0.20, 0.018, 0.0028);
  // Flip V on top/bottom faces so card digits read upright from front +Z camera
  const cardUv = cardGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < cardUv.count; i++) {
    cardUv.setY(i, 1 - cardUv.getY(i));
  }
  cardUv.needsUpdate = true;
  const emvCard = new THREE.Mesh(cardGeo, cardMatFace);
  emvCard.castShadow = true;
  emvCard.receiveShadow = true;
  handRig.add(emvCard);

  // Raised gold EMV contact chip on top face of card
  const chipMesh = new THREE.Mesh(
    createRoundedBoxGeometry(0.052, 0.004, 0.04, 0.006, 0.001),
    smdMat
  );
  chipMesh.position.set(-0.088, 0.007, -0.015);
  emvCard.add(chipMesh);

  // Palm seated gripping the RIGHT edge of the card (card extends left over NFC pad)
  const handGroup = new THREE.Group();
  handGroup.position.set(0.215, 0.008, 0.0);
  handRig.add(handGroup);

  // Smooth tapered organic palm (wider at knuckles, tapering softly into wrist)
  const palmShape = new THREE.Shape();
  palmShape.moveTo(-0.012, -0.064);
  palmShape.quadraticCurveTo(0.048, -0.068, 0.098, -0.046);
  palmShape.quadraticCurveTo(0.118, 0.0, 0.098, 0.046);
  palmShape.quadraticCurveTo(0.048, 0.072, -0.012, 0.058);
  palmShape.quadraticCurveTo(-0.022, 0.0, -0.012, -0.064);
  const palmGeo = new THREE.ExtrudeGeometry(palmShape, {
    depth: 0.024,
    bevelEnabled: true,
    bevelThickness: 0.011,
    bevelSize: 0.010,
    bevelSegments: 4,
    curveSegments: 10,
  });
  palmGeo.rotateX(Math.PI * 0.5);
  palmGeo.center();
  palmGeo.computeVertexNormals();
  const palm = new THREE.Mesh(palmGeo, skinMat);
  palm.position.set(0.048, 0.010, 0.0);
  palm.castShadow = true;
  palm.receiveShadow = true;
  handGroup.add(palm);

  // Thumb resting flush across TOP surface of card (+Y = +0.006 -> thumb pad kisses surface!)
  const thumb = buildSculptedFinger(0.056, 0.044, 0.0155, skinMat, nailMat, 0.14, -0.08);
  thumb.position.set(-0.006, 0.014, 0.044);
  thumb.rotation.set(0.08, 0.24, 0.06);
  handGroup.add(thumb);

  // Index & middle fingers physically tucked flush underneath card (-Y = -0.006)
  const idxFinger = buildSculptedFinger(0.056, 0.042, 0.013, skinMat, nailMat, -0.14, 0.12);
  idxFinger.position.set(-0.006, -0.012, 0.032);
  handGroup.add(idxFinger);

  const midFinger = buildSculptedFinger(0.058, 0.044, 0.013, skinMat, nailMat, -0.12, 0.14);
  midFinger.position.set(-0.004, -0.012, -0.004);
  handGroup.add(midFinger);

  const ringFinger = buildSculptedFinger(0.05, 0.038, 0.0125, skinMat, nailMat, -0.24, 0.34);
  ringFinger.position.set(-0.002, -0.015, -0.038);
  handGroup.add(ringFinger);

  const pinkyFinger = buildSculptedFinger(0.042, 0.032, 0.011, skinMat, nailMat, -0.34, 0.42);
  pinkyFinger.position.set(0.004, -0.015, -0.064);
  handGroup.add(pinkyFinger);

  // Continuous anatomically tapered wrist -> forearm -> shirt cuff -> blazer sleeve extending past +1.35 X
  // Note: after rotateZ(+PI/2), radiusTop maps to -X (wrist) and radiusBottom maps to +X (elbow/shoulder)!
  const wrist = new THREE.Mesh(
    new THREE.SphereGeometry(0.042, 16, 12),
    skinMat
  );
  wrist.scale.set(1.25, 0.72, 1.06);
  wrist.position.set(0.112, 0.010, 0);
  handGroup.add(wrist);

  const forearmGeo = new THREE.CylinderGeometry(0.041, 0.055, 0.31, 20);
  forearmGeo.rotateZ(Math.PI * 0.5);
  const forearm = new THREE.Mesh(forearmGeo, skinMat);
  forearm.scale.set(1.0, 0.76, 1.04);
  forearm.position.set(0.255, 0.018, 0.006);
  forearm.castShadow = true;
  handGroup.add(forearm);

  const shirtCuffGeo = new THREE.CylinderGeometry(0.057, 0.062, 0.052, 20);
  shirtCuffGeo.rotateZ(Math.PI * 0.5);
  const shirtCuff = new THREE.Mesh(shirtCuffGeo, cuffMat);
  shirtCuff.scale.set(1.0, 0.80, 1.04);
  shirtCuff.position.set(0.41, 0.026, 0.012);
  handGroup.add(shirtCuff);

  // Long tapered blazer sleeve exiting cleanly past x = +1.55 in world-relative X
  const sleeveGeo = new THREE.CylinderGeometry(0.066, 0.112, 1.16, 22);
  sleeveGeo.rotateZ(Math.PI * 0.5);
  const sleeve = new THREE.Mesh(sleeveGeo, sleeveMat);
  sleeve.scale.set(1.0, 0.86, 1.06);
  sleeve.position.set(1.00, 0.052, 0.032);
  sleeve.castShadow = true;
  handGroup.add(sleeve);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(-0.02, 0.42, 0.04);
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
    const isApproved =
      beat === "result" ||
      beat === "aftermath" ||
      xk > 0.14 ||
      (beat === "establishing" && localProgress > 0.48);

    const isClipOpen = cutawayStyle === "cross_section" && xk > 0.14;
    const nextMode: ScreenMode = isApproved
      ? isClipOpen
        ? "approved_cut"
        : "approved"
      : "due";
    if (nextMode !== currentScreenMode && screenCtx) {
      drawScreenCanvas(screenCtx, 512, 512, nextMode);
      screenTex.needsUpdate = true;
      currentScreenMode = nextMode;
    }

    // Status LED reflects tap -> fee reveal
    if (nextMode === "approved" && (beat === "result" || xk > 0.35)) {
      statusLedMat.color.setHex(0xff5e3a);
      statusLedMat.emissive.setHex(0xff5e3a);
      statusLedMat.emissiveIntensity = 1.4 + 0.5 * Math.sin(time * 9.0);
    } else if (nextMode === "approved") {
      statusLedMat.color.setHex(0x22c55e);
      statusLedMat.emissive.setHex(0x22c55e);
      statusLedMat.emissiveIntensity = 1.5;
    } else {
      statusLedMat.color.setHex(0x38bdf8);
      statusLedMat.emissive.setHex(0x38bdf8);
      statusLedMat.emissiveIntensity = 1.1 + 0.35 * Math.sin(time * 4.0);
    }

    // ---- Hand & card tap choreography (ZERO clipping into NFC glass pad!) ----
    let hover = 0.16;
    let slideX = 0.06;
    let slideZ = 0.02;
    let handYaw = -0.14;

    if (beat === "establishing") {
      // Smooth approach -> crisp tap pause at 0.44..0.68 -> gentle ease lift
      const downK = easeIO(sstep(0.08, 0.42, localProgress));
      const holdLift = easeIO(sstep(0.76, 1.0, localProgress));
      hover = lerp(0.17, 0.022, downK) + holdLift * 0.05;
      slideX = lerp(0.12, 0.0, downK) + holdLift * 0.06;
      slideZ = lerp(0.04, 0.0, downK);
      handYaw = lerp(-0.22, -0.04, downK);
    } else if (beat === "xray") {
      // Withdraw smoothly to side so cutaway NFC coil & PCB stay 100% clear
      const retract = easeIO(clamp(xk * 1.15));
      hover = lerp(0.072, 0.24, retract) + Math.sin(time * 2.2) * 0.008;
      slideX = lerp(0.06, 0.34, retract);
      slideZ = lerp(0.0, -0.04, retract);
      handYaw = lerp(-0.04, -0.32, retract);
    } else if (beat === "result") {
      hover = 0.26 + Math.sin(time * 1.8) * 0.01;
      slideX = 0.38;
      slideZ = -0.06;
      handYaw = -0.34;
    } else {
      // Aftermath calm echo of opening pose
      hover = 0.14 + Math.sin(time * 1.5) * 0.01;
      slideX = 0.14;
      slideZ = 0.02;
      handYaw = -0.18;
    }
    handRig.position.set(slideX, 0.592 + hover, -0.105 + slideZ);
    handRig.rotation.set(nfcSlopeAngle, handYaw, 0.02);

    // ---- Cutaway outer shell modes ----
    const openK = easeIO(xk);
    const clipMode = cutawayStyle === "cross_section";
    const explodeMode = cutawayStyle === "exploded";
    const ghostMode = cutawayStyle === "xray_shell";

    if (clipMode) {
      // Slice open right side of terminal inward to x = +0.06 so LCD "$100.00" + "+3% FEE" stays crisp!
      const sliceX = lerp(0.30, 0.06, openK);
      // Local plane normal (-1, 0, 0) keeps everything with x <= sliceX!
      localSlicePlane.set(new THREE.Vector3(-1, 0, 0), sliceX);
      shellGroup.position.set(0, 0, 0);
      shellMat.opacity = 1;
      shellMat.transparent = false;
      shellMat.depthWrite = true;
      nfcPadMat.opacity = 1;
      nfcPadMat.transparent = false;
      screenFaceMat.opacity = 1;
      screenFaceMat.transparent = false;
      screenBezelMat.opacity = 1;
      screenBezelMat.transparent = false;
      keyMat.opacity = 1;
      keyMat.transparent = false;
      rimFrame.visible = openK > 0.04;
      rimFrame.position.x = sliceX - 0.013;
      // Only show left half + interior smoothly
      internals.visible = openK > 0.02;
    } else if (explodeMode) {
      // Disable clipping & slide whole outer bezel smoothly up-left
      localSlicePlane.set(new THREE.Vector3(-1, 0, 0), 10);
      shellGroup.position.set(-0.16 * openK, 0.24 * openK, -0.06 * openK);
      shellMat.opacity = 1;
      shellMat.transparent = false;
      shellMat.depthWrite = true;
      nfcPadMat.opacity = 1;
      nfcPadMat.transparent = false;
      screenFaceMat.opacity = 1;
      screenFaceMat.transparent = false;
      screenBezelMat.opacity = 1;
      screenBezelMat.transparent = false;
      keyMat.opacity = 1;
      keyMat.transparent = false;
      rimFrame.visible = false;
      internals.visible = openK > 0.02;
    } else if (ghostMode) {
      // Subtle dark charcoal translucent shell (NEVER milky teal gelatin!)
      localSlicePlane.set(new THREE.Vector3(-1, 0, 0), 10);
      shellGroup.position.set(0, 0, 0);
      const op = lerp(1, 0.26, openK);
      const trans = openK > 0.03;
      shellMat.transparent = trans;
      shellMat.opacity = op;
      shellMat.depthWrite = openK < 0.42;
      shellMat.color.setHex(openK > 0.08 ? 0x182232 : 0x3b4454);
      nfcPadMat.transparent = trans;
      nfcPadMat.opacity = lerp(1, 0.34, openK);
      screenFaceMat.transparent = trans;
      screenFaceMat.opacity = lerp(1, 0.42, openK);
      screenBezelMat.transparent = trans;
      screenBezelMat.opacity = lerp(1, 0.28, openK);
      keyMat.transparent = trans;
      keyMat.opacity = lerp(1, 0.32, openK);
      rimFrame.visible = false;
      internals.visible = openK > 0.02;
    }

    // Update world-space clipping plane cleanly regardless of ZackDStage root offset/rotation/scale
    root.updateWorldMatrix(true, false);
    _planeMat.copy(terminal.matrix).premultiply(root.matrixWorld);
    worldSlicePlane.copy(localSlicePlane).applyMatrix4(_planeMat);

    // Subtle internal emissive highlight (no additive flare sprite blobs!)
    const pulse = 0.25 + 0.75 * Math.max(payoff, openK * 0.7);
    copperMat.emissiveIntensity = 0.14 + pulse * 0.48 * (0.75 + 0.25 * Math.sin(time * 7.5));
    asicCapMat.emissiveIntensity = 0.2 + pulse * 0.9 * (0.8 + 0.2 * Math.sin(time * 9.0));
    thermalRoll.rotation.x = -time * 0.9 * (xk > 0.2 ? 1 : 0.15);

    // ---- Physical ridged brass coins rolling down chute into issuer tray ----
    const showCoins = beat !== "establishing" && (xk > 0.08 || beat === "result" || beat === "aftermath");
    coinsMesh.visible = showCoins;
    if (showCoins) {
      const flowSpeed = beat === "aftermath" ? 0.0 : 0.52;
      for (let i = 0; i < coinCount; i++) {
        const startOffset = i * 0.095;
        const rawT =
          beat === "aftermath"
            ? 1.0
            : beat === "result"
              ? clamp(localProgress * 1.45 - startOffset * 0.5 + 0.35)
              : clamp((xk * 1.25 - startOffset) + (time * flowSpeed * 0.18));

        if (rawT <= 0.01) {
          dummy.position.set(0, -10, 0);
          dummy.scale.setScalar(0.001);
        } else if (rawT < 0.72) {
          // Rolling down U-channel chute!
          const u = easeIO(rawT / 0.72);
          chuteCurve.getPoint(u, _coinPt);
          dummy.position.copy(_coinPt);
          dummy.position.y += coinRadius * 0.85;
          dummy.rotation.set(Math.PI * 0.5, 0, -u * Math.PI * 4.5);
          dummy.scale.setScalar(1);
        } else {
          // Clean drop from elevated chute mouth straight onto tray stack (zero stack piercing!)
          const landU = clamp((rawT - 0.72) / 0.28);
          const target = stackPos[i];
          const easeU = easeIO(landU);
          const arcLift = Math.sin(landU * Math.PI) * 0.038;
          const dropBounce = landU > 0.65 ? Math.sin(((landU - 0.65) / 0.35) * Math.PI) * 0.014 : 0;
          dummy.position.set(
            lerp(chuteEnd.x, target.x, easeU),
            lerp(chuteEnd.y + coinRadius * 0.9, target.y, easeU * easeU) + arcLift + dropBounce,
            lerp(chuteEnd.z, target.z, easeU)
          );
          dummy.rotation.set(lerp(Math.PI * 0.48, 0, easeU), 0, 0);
          dummy.scale.setScalar(1);
        }
        dummy.updateMatrix();
        coinsMesh.setMatrixAt(i, dummy.matrix);
      }
      coinsMesh.instanceMatrix.needsUpdate = true;
    }
  };

  return {
    id: "card_terminal",
    root,
    focusAnchor,
    heroHeight: 0.46,
    update,
  };
}
