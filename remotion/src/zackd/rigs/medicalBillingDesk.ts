import * as THREE from "three";
import type { MacroRigHandle, MacroRigUpdateState } from "../macroRigs";
import {
  buildPropCacheKey,
  cleanPropText,
  deriveRatioFromItems,
  drawDynamicDossierCanvas,
  drawDynamicScreenCanvas,
  getCachedPropTexture,
  type DynamicPropSpec,
} from "../propCanvas";
import { clamp, easeIO, lerp, mulberry32 } from "../studioCore";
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

interface BillingBarRow {
  readonly label: string;
  readonly value: string;
  readonly ratio: number;
  readonly highlight: boolean;
}

function deriveBillingBars(
  items?: readonly PropItemProps[],
  metric?: string,
  propRatio?: number
): [BillingBarRow, BillingBarRow, BillingBarRow] {
  if (items && items.length >= 2) {
    const picked = items.slice(0, 3);
    const nums = picked.map((it) => parseAmount(it.value));
    const maxVal = Math.max(
      ...nums.filter((v): v is number => v !== null),
      1
    );
    const rows: BillingBarRow[] = picked.map((it, idx) => {
      const n = nums[idx];
      const ratio = n !== null ? clamp(n / maxVal, 0.2, 1.0) : idx === 1 ? 0.85 : 0.45;
      return {
        label: cleanPropText(it.label, 14).toUpperCase(),
        value: cleanPropText(it.value, 10).toUpperCase(),
        ratio,
        highlight: Boolean(it.highlight),
      };
    });
    while (rows.length < 3) {
      const fallbackIdx = rows.length;
      const sum = Math.min(1, rows.reduce((acc, r) => acc + r.ratio, 0) * 0.55);
      rows.push({
        label: fallbackIdx === 2 ? "PATIENT DUE" : "SPREAD",
        value: fallbackIdx === 2 ? cleanPropText(metric || "BILLED", 10).toUpperCase() : "MARKUP",
        ratio: clamp(sum, 0.28, 0.96),
        highlight: fallbackIdx === 1,
      });
    }
    return [rows[0], rows[1], rows[2]];
  }

  const baseShare = clamp(
    propRatio !== undefined && Number.isFinite(propRatio)
      ? propRatio
      : deriveRatioFromItems(items, metric, 0.36),
    0.16,
    0.72
  );
  const spreadShare = clamp(1 - baseShare * 0.55, 0.32, 0.98);
  const dueShare = clamp(0.45 + (1 - baseShare) * 0.4, 0.26, 0.95);
  return [
    { label: "LIST PRICE", value: "BASE", ratio: baseShare, highlight: false },
    { label: "SPREAD", value: "MARKUP", ratio: spreadShare, highlight: true },
    {
      label: "OUT OF POCKET",
      value: cleanPropText(metric || "DUE", 10).toUpperCase(),
      ratio: dueShare,
      highlight: false,
    },
  ];
}

function drawClinicalLedgerCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: DynamicPropSpec,
  bars: [BillingBarRow, BillingBarRow, BillingBarRow]
): void {
  const accent = safeHex(spec.accentColor, "#38bdf8");
  const title = cleanPropText(spec.propTitle || "EOB AUDIT", 20).toUpperCase();
  const metric = cleanPropText(spec.propMetric || "BILLED", 14).toUpperCase();
  const sublabel = cleanPropText(spec.propSublabel || "CLAIM BREAKDOWN", 26).toUpperCase();

  const gr = ctx.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, "#081726");
  gr.addColorStop(1, "#040b14");
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal clinical grid
  ctx.strokeStyle = "rgba(56,189,248,0.12)";
  ctx.lineWidth = 1;
  for (let y = Math.round(h * 0.24); y < h * 0.86; y += Math.round(h * 0.14)) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Header strip
  ctx.fillStyle = "rgba(14,116,144,0.28)";
  ctx.fillRect(0, 0, w, Math.round(h * 0.16));
  ctx.fillStyle = accent;
  ctx.fillRect(0, Math.round(h * 0.16), w, 3);

  ctx.textAlign = "left";
  ctx.fillStyle = "#e0f2fe";
  ctx.font = `800 ${Math.round(h * 0.072)}px sans-serif`;
  ctx.fillText(title, Math.round(w * 0.045), Math.round(h * 0.105));

  ctx.textAlign = "right";
  ctx.fillStyle = "#f87171";
  ctx.font = `900 ${Math.round(h * 0.078)}px monospace`;
  ctx.fillText(metric, Math.round(w * 0.955), Math.round(h * 0.108));

  // Flow rows: List Price -> Spread/Markup -> Out-of-Pocket
  const rowColors = ["#38bdf8", "#ef4444", "#f59e0b"];
  let ry = Math.round(h * 0.28);
  const step = Math.round(h * 0.19);
  for (let i = 0; i < 3; i++) {
    const row = bars[i];
    const barColor = row.highlight ? "#ef4444" : rowColors[i];

    if (row.highlight) {
      ctx.fillStyle = "rgba(239,68,68,0.16)";
      ctx.fillRect(w * 0.035, ry - h * 0.075, w * 0.93, h * 0.155);
      ctx.strokeStyle = "rgba(248,113,113,0.72)";
      ctx.lineWidth = 2;
      ctx.strokeRect(w * 0.035, ry - h * 0.075, w * 0.93, h * 0.155);
    }

    ctx.textAlign = "left";
    ctx.fillStyle = row.highlight ? "#fecaca" : "#cbd5e1";
    ctx.font = `800 ${Math.round(h * 0.056)}px monospace`;
    const prefix = i === 0 ? "" : "-> ";
    ctx.fillText(`${prefix}${row.label}`, Math.round(w * 0.055), ry);

    ctx.textAlign = "right";
    ctx.fillStyle = row.highlight ? "#fca5a5" : "#f8fafc";
    ctx.font = `900 ${Math.round(h * 0.064)}px monospace`;
    ctx.fillText(row.value, Math.round(w * 0.94), ry);

    // Mini track + fill meter bar
    const trackX = Math.round(w * 0.055);
    const trackY = ry + Math.round(h * 0.025);
    const trackW = Math.round(w * 0.885);
    const trackH = Math.round(h * 0.032);
    ctx.fillStyle = "rgba(148,163,184,0.22)";
    ctx.fillRect(trackX, trackY, trackW, trackH);
    ctx.fillStyle = barColor;
    ctx.fillRect(trackX, trackY, Math.max(8, Math.round(trackW * row.ratio)), trackH);

    ry += step;
  }

  // Footer
  ctx.textAlign = "left";
  ctx.fillStyle = accent;
  ctx.font = `700 ${Math.round(h * 0.05)}px monospace`;
  ctx.fillText(sublabel, Math.round(w * 0.045), Math.round(h * 0.925));
  ctx.textAlign = "right";
  ctx.fillStyle = "#64748b";
  ctx.font = `700 ${Math.round(h * 0.044)}px monospace`;
  ctx.fillText("AUDIT SCAN", Math.round(w * 0.955), Math.round(h * 0.925));
  ctx.textAlign = "left";
}

function drawRxLabelCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: DynamicPropSpec
): void {
  const title = cleanPropText(spec.propTitle || "RX AUDIT", 14).toUpperCase();
  const metric = cleanPropText(spec.propMetric || "RETAIL", 10).toUpperCase();
  const sublabel = cleanPropText(spec.propSublabel || "FORMULARY", 18).toUpperCase();
  const accent = safeHex(spec.accentColor, "#0284c7");

  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, w, Math.round(h * 0.24));

  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.font = `900 ${Math.round(h * 0.14)}px sans-serif`;
  ctx.fillText("RX", Math.round(w * 0.2), Math.round(h * 0.17));
  ctx.font = `800 ${Math.round(h * 0.1)}px monospace`;
  ctx.fillText(title, Math.round(w * 0.6), Math.round(h * 0.165));

  ctx.fillStyle = "#0f172a";
  ctx.font = `900 ${Math.round(h * 0.18)}px monospace`;
  ctx.fillText(metric, Math.round(w * 0.5), Math.round(h * 0.52));

  ctx.fillStyle = "#dc2626";
  ctx.fillRect(Math.round(w * 0.1), Math.round(h * 0.63), Math.round(w * 0.8), Math.round(h * 0.17));
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 ${Math.round(h * 0.088)}px sans-serif`;
  ctx.fillText(sublabel, Math.round(w * 0.5), Math.round(h * 0.745));

  ctx.fillStyle = "#334155";
  ctx.fillRect(Math.round(w * 0.14), Math.round(h * 0.86), Math.round(w * 0.72), Math.round(h * 0.04));
  ctx.textAlign = "left";
}

export function buildMedicalBillingDeskRig(seed = 808): MacroRigHandle {
  const root = new THREE.Group();
  const deskGroup = new THREE.Group();
  root.add(deskGroup);

  const localSlicePlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.5);
  const worldSlicePlane = new THREE.Plane();
  const _matWorld = new THREE.Matrix4();

  // Shared PBR materials (low-cost MeshStandardMaterial + 2 MeshPhysicalMaterial focal parts)
  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0x1b2432,
    metalness: 0.56,
    roughness: 0.4,
  });
  const chassisTrimMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.72,
    roughness: 0.3,
  });
  const interiorMat = new THREE.MeshStandardMaterial({
    color: 0x0b121d,
    metalness: 0.18,
    roughness: 0.86,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.85,
    roughness: 0.25,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xe5b84b,
    metalness: 0.86,
    roughness: 0.24,
  });
  const accentLedMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.0,
    roughness: 0.25,
    metalness: 0.1,
  });

  // ------------------------------------------------------------------
  // 1. HOSPITAL BILLING TERMINAL (x = -0.15, flush on y = 0)
  // ------------------------------------------------------------------
  const termX = -0.16;
  const termW = 0.76;
  const baseH = 0.04;
  const bayH = 0.24;
  const bayD = 0.34;
  const bayBottomY = baseH;
  const bayTopY = baseH + bayH;

  const basePlinth = new THREE.Mesh(
    new THREE.BoxGeometry(termW + 0.04, baseH, bayD + 0.06),
    chassisMat
  );
  basePlinth.position.set(termX, baseH * 0.5, 0);
  basePlinth.castShadow = true;
  basePlinth.receiveShadow = true;
  deskGroup.add(basePlinth);

  const wallT = 0.022;
  const backWall = new THREE.Mesh(
    new THREE.BoxGeometry(termW, bayH, wallT),
    chassisMat
  );
  backWall.position.set(termX, bayBottomY + bayH * 0.5, -bayD * 0.5 + wallT * 0.5);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  deskGroup.add(backWall);

  const innerBack = new THREE.Mesh(
    new THREE.PlaneGeometry(termW - 0.05, bayH - 0.03),
    interiorMat
  );
  innerBack.position.set(termX, bayBottomY + bayH * 0.5, -bayD * 0.5 + wallT + 0.002);
  deskGroup.add(innerBack);

  const leftWall = new THREE.Mesh(
    new THREE.BoxGeometry(wallT, bayH, bayD),
    chassisMat
  );
  leftWall.position.set(termX - termW * 0.5 + wallT * 0.5, bayBottomY + bayH * 0.5, 0);
  leftWall.castShadow = true;
  deskGroup.add(leftWall);

  const rightWall = new THREE.Mesh(
    new THREE.BoxGeometry(wallT, bayH, bayD),
    chassisMat
  );
  rightWall.position.set(termX + termW * 0.5 - wallT * 0.5, bayBottomY + bayH * 0.5, 0);
  rightWall.castShadow = true;
  deskGroup.add(rightWall);

  const bayDeck = new THREE.Mesh(
    new THREE.BoxGeometry(termW, wallT, bayD),
    chassisMat
  );
  bayDeck.position.set(termX, bayTopY - wallT * 0.5, 0);
  bayDeck.castShadow = true;
  bayDeck.receiveShadow = true;
  deskGroup.add(bayDeck);

  // Surgical cutaway front housing panel
  const frontClipMat = new THREE.MeshStandardMaterial({
    color: 0x243044,
    metalness: 0.58,
    roughness: 0.36,
    clippingPlanes: [worldSlicePlane],
    side: THREE.DoubleSide,
  });
  const frontPlateGroup = new THREE.Group();
  deskGroup.add(frontPlateGroup);

  const frontPlate = new THREE.Mesh(
    new THREE.BoxGeometry(termW - 0.01, bayH - 0.01, 0.02),
    frontClipMat
  );
  frontPlate.position.set(termX, bayBottomY + bayH * 0.5, bayD * 0.5 - 0.01);
  frontPlate.castShadow = true;
  frontPlateGroup.add(frontPlate);

  const frontVentBar = new THREE.Mesh(
    new THREE.BoxGeometry(termW * 0.62, 0.028, 0.008),
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.72,
      clippingPlanes: [worldSlicePlane],
      side: THREE.DoubleSide,
    })
  );
  frontVentBar.position.set(termX, bayBottomY + bayH * 0.54, bayD * 0.5 + 0.004);
  frontPlateGroup.add(frontVentBar);

  // Cut-rim frame shown when casing slices open
  const trimFrame = new THREE.Group();
  const trimZ = bayD * 0.5 - 0.008;
  const trimThick = 0.012;
  const tTop = new THREE.Mesh(
    new THREE.BoxGeometry(termW - 0.02, trimThick, 0.026),
    chassisTrimMat
  );
  tTop.position.set(termX, bayTopY - trimThick * 0.5, trimZ);
  const tBot = tTop.clone();
  tBot.position.set(termX, bayBottomY + trimThick * 0.5, trimZ);
  const tLeft = new THREE.Mesh(
    new THREE.BoxGeometry(trimThick, bayH, 0.026),
    chassisTrimMat
  );
  tLeft.position.set(termX - termW * 0.5 + trimThick * 0.5 + 0.01, bayBottomY + bayH * 0.5, trimZ);
  const tRight = tLeft.clone();
  tRight.position.set(termX + termW * 0.5 - trimThick * 0.5 - 0.01, bayBottomY + bayH * 0.5, trimZ);
  trimFrame.add(tTop, tBot, tLeft, tRight);
  trimFrame.visible = false;
  deskGroup.add(trimFrame);

  // ------------------------------------------------------------------
  // 2. CALIBRATED SLIDING MARKUP PLUNGER BARS (inside cutaway bay)
  // ------------------------------------------------------------------
  const tickGeo = new THREE.BoxGeometry(0.04, 0.006, 0.008);
  const ticks = new THREE.InstancedMesh(tickGeo, brassMat, 10);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 10; i++) {
    dummy.position.set(
      termX - termW * 0.41,
      bayBottomY + 0.025 + i * 0.019,
      -bayD * 0.5 + wallT + 0.012
    );
    dummy.scale.set(i % 3 === 0 ? 1.35 : 0.72, 1, 1);
    dummy.updateMatrix();
    ticks.setMatrixAt(i, dummy.matrix);
  }
  ticks.instanceMatrix.needsUpdate = true;
  deskGroup.add(ticks);

  const plungerColors = [0x38bdf8, 0xef4444, 0xf59e0b];
  const plungerMeshes: THREE.Mesh[] = [];
  const plungerCaps: THREE.Mesh[] = [];
  const plungerMats: THREE.MeshStandardMaterial[] = [];
  const maxBarW = termW - 0.16;

  for (let i = 0; i < 3; i++) {
    const rowY = bayBottomY + 0.175 - i * 0.062;

    // Guide rod
    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, maxBarW + 0.02, 8),
      steelMat
    );
    rod.rotation.z = Math.PI * 0.5;
    rod.position.set(termX + 0.015, rowY, 0.0);
    deskGroup.add(rod);

    // Sliding colored plunger sleeve anchored from left edge
    const pMat = new THREE.MeshStandardMaterial({
      color: plungerColors[i],
      emissive: plungerColors[i],
      emissiveIntensity: i === 1 ? 0.42 : 0.18,
      metalness: 0.4,
      roughness: 0.28,
    });
    plungerMats.push(pMat);

    const bar = new THREE.Mesh(new THREE.BoxGeometry(1, 0.032, 0.068), pMat);
    bar.position.set(termX - maxBarW * 0.5 + 0.015, rowY, 0.015);
    deskGroup.add(bar);
    plungerMeshes.push(bar);

    // Brushed brass piston collar head tracking bar tip
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.044, 0.088), brassMat);
    cap.position.set(termX, rowY, 0.015);
    deskGroup.add(cap);
    plungerCaps.push(cap);
  }

  // ------------------------------------------------------------------
  // 3. ANGLED UPPER BACKLIT LEDGER MONITOR (y = 0.28..0.72)
  // ------------------------------------------------------------------
  const monitorPivot = new THREE.Group();
  monitorPivot.position.set(termX, bayTopY + 0.012, -0.05);
  monitorPivot.rotation.x = -0.17;
  deskGroup.add(monitorPivot);

  const neck = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.06, 0.12),
    chassisMat
  );
  neck.position.set(0, 0.02, -0.02);
  monitorPivot.add(neck);

  const hoodW = 0.72;
  const hoodH = 0.41;
  const hood = new THREE.Mesh(
    new THREE.BoxGeometry(hoodW, hoodH, 0.065),
    chassisMat
  );
  hood.position.set(0, 0.23, 0);
  hood.castShadow = true;
  monitorPivot.add(hood);

  const screenMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const screenMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(hoodW - 0.075, hoodH - 0.07),
    screenMat
  );
  screenMesh.position.set(0, 0.23, 0.0345);
  monitorPivot.add(screenMesh);

  // Focal MeshPhysicalMaterial #1: anti-glare glossy monitor glass pane
  const screenGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(hoodW - 0.07, hoodH - 0.065),
    new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.06,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
    })
  );
  screenGlass.position.set(0, 0.23, 0.037);
  monitorPivot.add(screenGlass);

  // Subtle top accent bezel bar + status LED
  const topBar = new THREE.Mesh(
    new THREE.BoxGeometry(hoodW - 0.04, 0.012, 0.018),
    accentLedMat
  );
  topBar.position.set(0, 0.436, 0.028);
  monitorPivot.add(topBar);

  // ------------------------------------------------------------------
  // 4. EOB AUDIT SCANNER BED (x = 0.43, z = 0.10, flush y = 0)
  // ------------------------------------------------------------------
  const scanX = 0.42;
  const scanZ = 0.11;
  const scanDeck = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.055, 0.34),
    chassisMat
  );
  scanDeck.position.set(scanX, 0.0275, scanZ);
  scanDeck.castShadow = true;
  scanDeck.receiveShadow = true;
  deskGroup.add(scanDeck);

  const scanGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.3, 0.28),
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.35,
      roughness: 0.12,
    })
  );
  scanGlass.rotation.x = -Math.PI * 0.5;
  scanGlass.position.set(scanX, 0.0565, scanZ);
  deskGroup.add(scanGlass);

  const dossierMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.0,
  });
  const dossierSheet = new THREE.Mesh(
    new THREE.PlaneGeometry(0.24, 0.26),
    dossierMat
  );
  dossierSheet.rotation.x = -Math.PI * 0.5;
  dossierSheet.rotation.z = -0.04;
  dossierSheet.position.set(scanX, 0.0585, scanZ);
  deskGroup.add(dossierSheet);

  const scanBeam = new THREE.Mesh(
    new THREE.BoxGeometry(0.29, 0.008, 0.012),
    accentLedMat
  );
  scanBeam.position.set(scanX, 0.064, scanZ);
  deskGroup.add(scanBeam);

  // ------------------------------------------------------------------
  // 5. CLINICAL PRESCRIPTION VIAL (x = 0.42, z = -0.17, flush on y = 0)
  // ------------------------------------------------------------------
  const vialGroup = new THREE.Group();
  vialGroup.position.set(0.42, 0, -0.17);
  deskGroup.add(vialGroup);

  const vialPad = new THREE.Mesh(
    new THREE.CylinderGeometry(0.115, 0.12, 0.022, 18),
    steelMat
  );
  vialPad.position.y = 0.011;
  vialPad.receiveShadow = true;
  vialGroup.add(vialPad);

  const vialBaseY = 0.022;
  const vialH = 0.28;

  // Inner capsule pills (InstancedMesh: 12 low-poly capsules inside bottom half)
  const capGeo = new THREE.CapsuleGeometry(0.016, 0.022, 2, 6);
  const pillMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.32,
    metalness: 0.04,
  });
  const pills = new THREE.InstancedMesh(capGeo, pillMat, 12);
  const rng = mulberry32(seed + 41);
  const pillCol = new THREE.Color();
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2 + rng() * 0.4;
    const rad = 0.016 + rng() * 0.042;
    const py = vialBaseY + 0.03 + Math.floor(i / 4) * 0.038 + rng() * 0.012;
    dummy.position.set(Math.cos(angle) * rad, py, Math.sin(angle) * rad);
    dummy.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    pills.setMatrixAt(i, dummy.matrix);
    pillCol.setHex(i % 2 === 0 ? 0xfef3c7 : 0xe2e8f0);
    pills.setColorAt(i, pillCol);
  }
  pills.instanceMatrix.needsUpdate = true;
  if (pills.instanceColor) {
    pills.instanceColor.needsUpdate = true;
  }
  vialGroup.add(pills);

  // Focal MeshPhysicalMaterial #2: translucent amber cylindrical pill bottle
  const vialMat = new THREE.MeshPhysicalMaterial({
    color: 0xd97706,
    roughness: 0.14,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.12,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const vialBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.088, 0.084, vialH, 18),
    vialMat
  );
  vialBody.position.y = vialBaseY + vialH * 0.5;
  vialBody.castShadow = true;
  vialGroup.add(vialBody);

  // Wrap-around dynamic RX label arc facing front (+Z)
  const labelMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.62,
    metalness: 0.0,
  });
  const vialLabel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0895, 0.087, 0.145, 16, 1, true, -0.95, 1.9),
    labelMat
  );
  vialLabel.position.y = vialBaseY + vialH * 0.56;
  vialGroup.add(vialLabel);

  // White child-safe cap + instanced knurl grip ribs
  const capGroup = new THREE.Group();
  capGroup.position.y = vialBaseY + vialH;
  vialGroup.add(capGroup);

  const capWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.42,
    metalness: 0.02,
  });
  const capCyl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.095, 0.095, 0.056, 16),
    capWhiteMat
  );
  capCyl.position.y = 0.028;
  capCyl.castShadow = true;
  capGroup.add(capCyl);

  const knurlGeo = new THREE.BoxGeometry(0.008, 0.048, 0.012);
  const knurls = new THREE.InstancedMesh(knurlGeo, capWhiteMat, 12);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    dummy.position.set(Math.sin(a) * 0.094, 0.028, Math.cos(a) * 0.094);
    dummy.rotation.set(0, a, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    knurls.setMatrixAt(i, dummy.matrix);
  }
  knurls.instanceMatrix.needsUpdate = true;
  capGroup.add(knurls);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(-0.02, 0.36, 0.04);
  root.add(focusAnchor);

  // ------------------------------------------------------------------
  // 6. CACHED DYNAMIC PROP STATE (zero per-frame canvas redraws)
  // ------------------------------------------------------------------
  let lastSlotKey = "";
  let barTargets: [BillingBarRow, BillingBarRow, BillingBarRow] = deriveBillingBars();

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
    const key = `${buildPropCacheKey("medical_billing_desk", spec)}|r:${state.propRatio ?? "auto"}`;
    if (key === lastSlotKey) {
      return;
    }
    lastSlotKey = key;

    const accentHex = safeHex(state.accentColor, "#38bdf8");
    accentLedMat.color.set(accentHex);
    accentLedMat.emissive.set(accentHex);

    barTargets = deriveBillingBars(state.propItems, spec.propMetric, state.propRatio);

    // Update backlit ledger monitor CanvasTexture
    const screenTex = getCachedPropTexture(
      `mbd_scr|${key}`,
      512,
      288,
      (ctx, w, h) => {
        if (state.propItems && state.propItems.length >= 2) {
          drawClinicalLedgerCanvas(ctx, w, h, spec, barTargets);
        } else {
          drawDynamicScreenCanvas(ctx, w, h, spec, "due");
        }
      },
      { srgb: true }
    );
    screenMat.map = screenTex;
    screenMat.needsUpdate = true;

    // Update EOB audit dossier sheet lying on scanner bed
    const dossierTex = getCachedPropTexture(
      `mbd_dos|${key}`,
      256,
      320,
      (ctx, w, h) => drawDynamicDossierCanvas(ctx, w, h, spec),
      { srgb: true }
    );
    dossierMat.map = dossierTex;
    dossierMat.needsUpdate = true;

    // Update prescription vial wrap-around label
    const labelTex = getCachedPropTexture(
      `mbd_lbl|${key}`,
      256,
      128,
      (ctx, w, h) => drawRxLabelCanvas(ctx, w, h, spec),
      { srgb: true }
    );
    labelMat.map = labelTex;
    labelMat.needsUpdate = true;

    // Sync plunger bar colors for highlighted spread row
    for (let i = 0; i < 3; i++) {
      const targetColor = barTargets[i].highlight
        ? "#ef4444"
        : i === 0
          ? accentHex
          : plungerColors[i];
      plungerMats[i].color.set(targetColor);
      plungerMats[i].emissive.set(targetColor);
    }
  };

  const update = (state: MacroRigUpdateState) => {
    applyDynamicProps(state);

    const openK = easeIO(clamp(state.xray));
    const payoffK = easeIO(clamp(state.payoff));
    const mode = state.cutawayStyle ?? "cross_section";

    // Slide markup plunger bars dynamically out to their target ratios
    const leftEdgeX = termX - maxBarW * 0.5 + 0.015;
    for (let i = 0; i < 3; i++) {
      const breath = 0.012 * Math.sin(state.time * 3.0 + i * 1.4);
      const activeRatio = clamp(
        lerp(barTargets[i].ratio * 0.35, barTargets[i].ratio, clamp(openK * 0.9 + payoffK * 0.35)) +
          breath,
        0.12,
        1.0
      );
      const barW = Math.max(0.06, activeRatio * maxBarW);
      plungerMeshes[i].scale.x = barW;
      plungerMeshes[i].position.x = leftEdgeX + barW * 0.5;
      plungerCaps[i].position.x = leftEdgeX + barW;
      plungerMats[i].emissiveIntensity = barTargets[i].highlight
        ? 0.45 + 0.35 * payoffK + 0.12 * Math.sin(state.time * 5.0)
        : 0.16 + 0.14 * openK;
    }

    // Sweeping EOB optical scanner bar
    scanBeam.position.z = scanZ + Math.sin(state.time * 2.2) * 0.115;
    accentLedMat.emissiveIntensity = 0.72 + 0.35 * payoffK + 0.15 * Math.sin(state.time * 4.2);

    // Cutaway modes for lower billing casing + vial cap lift
    if (mode === "cross_section") {
      const sliceY = lerp(bayTopY + 0.04, bayBottomY + 0.01, openK);
      localSlicePlane.set(new THREE.Vector3(0, -1, 0), sliceY);
      frontPlateGroup.position.set(0, 0, 0);
      frontPlateGroup.rotation.set(0, 0, 0);
      frontClipMat.transparent = false;
      frontClipMat.opacity = 1;
      frontClipMat.depthWrite = true;
      trimFrame.visible = openK > 0.06;
      capGroup.position.y = vialBaseY + vialH;
    } else if (mode === "exploded") {
      localSlicePlane.set(new THREE.Vector3(0, -1, 0), 10);
      frontPlateGroup.position.set(-0.14 * openK, -0.01 * openK, 0.22 * openK);
      frontPlateGroup.rotation.set(0, -0.26 * openK, 0);
      frontClipMat.transparent = false;
      frontClipMat.opacity = 1;
      frontClipMat.depthWrite = true;
      trimFrame.visible = openK > 0.06;
      capGroup.position.y = vialBaseY + vialH + 0.09 * openK;
    } else {
      localSlicePlane.set(new THREE.Vector3(0, -1, 0), 10);
      frontPlateGroup.position.set(0, 0, 0);
      frontPlateGroup.rotation.set(0, 0, 0);
      frontClipMat.transparent = openK > 0.03;
      frontClipMat.opacity = lerp(1, 0.2, openK);
      frontClipMat.depthWrite = openK < 0.42;
      trimFrame.visible = false;
      capGroup.position.y = vialBaseY + vialH;
    }

    // Subtle monitor tilt responsiveness
    monitorPivot.rotation.x = -0.17 - 0.04 * payoffK;

    root.updateWorldMatrix(true, false);
    _matWorld.copy(deskGroup.matrix).premultiply(root.matrixWorld);
    worldSlicePlane.copy(localSlicePlane).applyMatrix4(_matWorld);
  };

  return {
    id: "medical_billing_desk",
    root,
    focusAnchor,
    heroHeight: 0.5,
    setProps: applyDynamicProps,
    update,
  };
}
