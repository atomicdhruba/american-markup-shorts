import * as THREE from "three";
import type { MacroRigHandle, MacroRigUpdateState } from "../macroRigs";
import {
  buildPropCacheKey,
  cleanPropText,
  deriveRatioFromItems,
  drawDynamicDossierCanvas,
  drawDynamicNameplateCanvas,
  getCachedPropTexture,
  type DynamicPropSpec,
} from "../propCanvas";
import { clamp, easeIO, lerp, mulberry32 } from "../studioCore";
import type { PropItemProps, VisualRigId } from "../types";

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function safeHex(raw: string | undefined, fallback: string): string {
  const s = String(raw ?? "").trim();
  return HEX_RE.test(s) ? s : fallback;
}

function makeBevelBox(
  w: number,
  h: number,
  d: number,
  radius = 0.022,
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

function makeGearGeometry(
  innerR: number,
  outerR: number,
  teeth: number,
  depth: number
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.16;
    const a2 = a0 + step * 0.44;
    const a3 = a0 + step * 0.6;
    const p0x = Math.cos(a0) * innerR;
    const p0y = Math.sin(a0) * innerR;
    if (i === 0) shape.moveTo(p0x, p0y);
    else shape.lineTo(p0x, p0y);
    shape.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
    shape.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    shape.lineTo(Math.cos(a3) * innerR, Math.sin(a3) * innerR);
  }
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR * 0.34, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 4,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

function parseLeadingAmount(raw: unknown): number | null {
  const s = String(raw ?? "").replace(/,/g, "");
  const m = s.match(/-?\d+(?:\.\d+)?/);
  if (!m) {
    return null;
  }
  const n = Math.abs(Number.parseFloat(m[0]));
  return Number.isFinite(n) && n > 1e-6 ? n : null;
}

interface MatchPairSpec {
  readonly workerLabel: string;
  readonly workerValue: string;
  readonly matchLabel: string;
  readonly matchValue: string;
  readonly workerShare: number;
  readonly matchShare: number;
}

function resolveMatchPair(
  items: readonly PropItemProps[] | undefined,
  metric: string | undefined,
  propRatio: number | undefined
): MatchPairSpec {
  const ratioRaw =
    propRatio !== undefined && Number.isFinite(propRatio)
      ? clamp(propRatio, 0.14, 0.86)
      : deriveRatioFromItems(items, metric, 0.5);

  if (items && items.length >= 2) {
    const first = items[0];
    const second = items[1];
    const n0 = parseLeadingAmount(first.value);
    const n1 = parseLeadingAmount(second.value);
    if (n0 !== null && n1 !== null && n0 + n1 > 1e-5) {
      const wShare = clamp(n0 / (n0 + n1), 0.16, 0.84);
      return {
        workerLabel: cleanPropText(first.label || "WORKER", 12).toUpperCase(),
        workerValue: cleanPropText(first.value, 10).toUpperCase(),
        matchLabel: cleanPropText(second.label || "MATCH", 12).toUpperCase(),
        matchValue: cleanPropText(second.value, 10).toUpperCase(),
        workerShare: wShare,
        matchShare: 1 - wShare,
      };
    }
    return {
      workerLabel: cleanPropText(first.label || "WORKER", 12).toUpperCase(),
      workerValue: cleanPropText(first.value, 10).toUpperCase(),
      matchLabel: cleanPropText(second.label || "MATCH", 12).toUpperCase(),
      matchValue: cleanPropText(second.value, 10).toUpperCase(),
      workerShare: clamp(ratioRaw, 0.18, 0.82),
      matchShare: clamp(1 - ratioRaw, 0.18, 0.82),
    };
  }

  const wPct = Math.round(ratioRaw * 100);
  const mPct = 100 - wPct;
  return {
    workerLabel: "WORKER",
    workerValue: `${wPct}%`,
    matchLabel: "MATCH",
    matchValue: `${mPct}%`,
    workerShare: clamp(ratioRaw, 0.18, 0.82),
    matchShare: clamp(1 - ratioRaw, 0.18, 0.82),
  };
}

function drawTaxMatchLcdCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: DynamicPropSpec,
  pair: MatchPairSpec
): void {
  const accent = safeHex(spec.accentColor, "#10b981");
  const title = cleanPropText(spec.propTitle || "FEDERAL MATCH", 18).toUpperCase();
  const metric = cleanPropText(spec.propMetric || "100% MATCH", 14).toUpperCase();
  const sublabel = cleanPropText(spec.propSublabel || "PAYROLL LEDGER", 24).toUpperCase();

  const gr = ctx.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, "#0b192c");
  gr.addColorStop(1, "#060e1a");
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, w, h);

  // Header strip
  ctx.fillStyle = "rgba(30,58,95,0.68)";
  ctx.fillRect(0, 0, w, Math.round(h * 0.19));
  ctx.fillStyle = "#fde68a";
  ctx.fillRect(0, Math.round(h * 0.19), w, 2);

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#93c5fd";
  ctx.font = `800 ${Math.round(h * 0.088)}px monospace`;
  ctx.fillText(title, w * 0.055, h * 0.1, w * 0.68);

  ctx.textAlign = "right";
  ctx.fillStyle = "#4ade80";
  ctx.font = `900 ${Math.round(h * 0.072)}px monospace`;
  ctx.fillText("LIVE", w * 0.945, h * 0.1, w * 0.18);

  // Primary readout
  ctx.textAlign = "center";
  ctx.fillStyle = "#f8fafc";
  ctx.font = `900 ${Math.round(h * (metric.length > 8 ? 0.19 : 0.24))}px sans-serif`;
  ctx.fillText(metric, w * 0.5, h * 0.39, w * 0.88);

  // Dual stacked comparison bar
  const barX = w * 0.07;
  const barW = w * 0.86;
  const barY = h * 0.56;
  const barH = h * 0.14;
  ctx.fillStyle = "#16243a";
  ctx.fillRect(barX, barY, barW, barH);

  const wW = Math.round(barW * pair.workerShare);
  ctx.fillStyle = "#e0a938";
  ctx.fillRect(barX, barY, wW, barH);
  ctx.fillStyle = accent;
  ctx.fillRect(barX + wW, barY, barW - wW, barH);

  ctx.strokeStyle = "rgba(255,255,255,0.28)";
  ctx.lineWidth = 2;
  ctx.strokeRect(barX, barY, barW, barH);

  // Labels under bar
  ctx.textAlign = "left";
  ctx.fillStyle = "#fde68a";
  ctx.font = `800 ${Math.round(h * 0.078)}px monospace`;
  ctx.fillText(`${pair.workerLabel} ${pair.workerValue}`, barX, h * 0.785, barW * 0.48);

  ctx.textAlign = "right";
  ctx.fillStyle = "#cbd5e1";
  ctx.font = `800 ${Math.round(h * 0.078)}px monospace`;
  ctx.fillText(`${pair.matchLabel} ${pair.matchValue}`, barX + barW, h * 0.785, barW * 0.48);

  // Footer sublabel
  ctx.textAlign = "center";
  ctx.fillStyle = "#94a3b8";
  ctx.font = `700 ${Math.round(h * 0.068)}px monospace`;
  ctx.fillText(sublabel, w * 0.5, h * 0.91, w * 0.88);
  ctx.textAlign = "left";
}

function drawChamberBackdropCanvas(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const gr = ctx.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, "#121f33");
  gr.addColorStop(1, "#0b1320");
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, w, h);

  // Crisp graduated measurement scale ticks along back interior vault wall
  ctx.strokeStyle = "rgba(148,163,184,0.22)";
  ctx.lineWidth = 2;
  for (let i = 1; i < 8; i++) {
    const y = Math.round((h * i) / 8);
    ctx.beginPath();
    ctx.moveTo(w * 0.06, y);
    ctx.lineTo(w * 0.94, y);
    ctx.stroke();
    ctx.fillStyle = "rgba(226,232,240,0.42)";
    ctx.font = "700 18px monospace";
    ctx.fillText(`${Math.round(((8 - i) / 8) * 100)}%`, w * 0.07, y - 6, w * 0.22);
  }
}

function drawStackTagCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  label: string,
  colorHex: string
): void {
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = colorHex;
  ctx.fillRect(0, 0, w, Math.round(h * 0.16));
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#f8fafc";
  ctx.font = `900 ${Math.round(h * (label.length > 9 ? 0.36 : 0.44))}px sans-serif`;
  ctx.fillText(cleanPropText(label, 12).toUpperCase(), w * 0.5, h * 0.58, w * 0.88);
  ctx.textAlign = "left";
}

export function buildTaxMatchVaultRig(seed = 830): MacroRigHandle {
  const root = new THREE.Group();
  root.name = "tax_match_vault";

  const rng = mulberry32(seed + 19);

  // Slices open front glass sash left-to-right/right-to-left along X inside chamber frame
  const localClipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1.5);
  const worldClipPlane = localClipPlane.clone();
  const normalMatrix = new THREE.Matrix3();
  const matWorld = new THREE.Matrix4();

  const titaniumBump = getCachedPropTexture(
    `tmv_titanium_bump|${seed}`,
    128,
    128,
    (ctx, w, h) => {
      const r = mulberry32(seed + 5);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 2) {
        const v = 114 + Math.floor(r() * 28);
        ctx.fillStyle = `rgba(${v},${v},${v},0.48)`;
        ctx.fillRect(0, y, w, 1);
      }
    },
    { srgb: false, repeat: [2, 2] }
  );

  // --- Materials (STRICT <= 2 MeshPhysicalMaterial highlights) ---
  // Highlight #1: brushed brass gears, coins, anchor bolts & vault trims
  const brassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdca944,
    metalness: 0.92,
    roughness: 0.23,
    clearcoat: 0.46,
    clearcoatRoughness: 0.22,
  });

  // Highlight #2: smoked glass front cutaway pane on right contribution match chamber
  const chamberGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x9cd1f0,
    metalness: 0.08,
    roughness: 0.14,
    clearcoat: 0.65,
    clearcoatRoughness: 0.16,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
  });

  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x1b2330,
    roughness: 0.84,
    metalness: 0.18,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x8b98ab,
    bumpMap: titaniumBump,
    bumpScale: 0.008,
    metalness: 0.78,
    roughness: 0.34,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x2a3444,
    metalness: 0.72,
    roughness: 0.42,
  });
  const sashClipMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.74,
    roughness: 0.36,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
  });
  const navyMat = new THREE.MeshStandardMaterial({
    color: 0x122645,
    metalness: 0.28,
    roughness: 0.54,
  });
  const matchCoinMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    metalness: 0.76,
    roughness: 0.28,
  });
  const paperEdgeMat = new THREE.MeshStandardMaterial({
    color: 0xf1ead9,
    roughness: 0.88,
    metalness: 0.02,
  });
  const folderCoverMat = new THREE.MeshStandardMaterial({
    color: 0x162b4d,
    roughness: 0.72,
    metalness: 0.08,
  });

  // Matte LCD display (zero specular glare blowout)
  const screenMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.0,
    emissive: 0xffffff,
    emissiveIntensity: 0.58,
  });
  const dossierMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.02,
  });
  const nameplateMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.08,
    emissive: 0xffffff,
    emissiveIntensity: 0.16,
  });
  const backdropMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.04,
  });
  const workerTagMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.04,
  });
  const matchTagMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.04,
  });
  const ledOkMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: 0x10b981,
    emissiveIntensity: 0.42,
    roughness: 0.45,
  });
  const ledAccentMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.36,
    roughness: 0.45,
  });

  // ------------------------------------------------------------------
  // 1. GROUNDED FEDERAL PLINTH (flush at y = 0, 1.14w x 0.66d)
  // ------------------------------------------------------------------
  const plinth = new THREE.Mesh(
    makeBevelBox(1.14, 0.068, 0.66, 0.028, 0.01),
    plinthMat
  );
  plinth.position.set(0, 0.034, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  root.add(plinth);

  const plinthTrim = new THREE.Mesh(
    new THREE.BoxGeometry(1.11, 0.012, 0.012),
    brassMat
  );
  plinthTrim.position.set(0, 0.036, 0.329);
  root.add(plinthTrim);

  // 6 instanced brass hex anchor bolts
  const boltGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.014, 6);
  const bolts = new THREE.InstancedMesh(boltGeo, brassMat, 6);
  const dummy = new THREE.Object3D();
  const boltPos: readonly [number, number][] = [
    [-0.51, 0.285],
    [0.0, 0.285],
    [0.51, 0.285],
    [-0.51, -0.285],
    [0.0, -0.285],
    [0.51, -0.285],
  ];
  boltPos.forEach(([bx, bz], i) => {
    dummy.position.set(bx, 0.075, bz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    bolts.setMatrixAt(i, dummy.matrix);
  });
  bolts.instanceMatrix.needsUpdate = true;
  root.add(bolts);

  // ------------------------------------------------------------------
  // 2. LEFT/CENTER FEDERAL DISBURSEMENT LEDGER MODULE
  // ------------------------------------------------------------------
  const ledgerChassis = new THREE.Mesh(
    makeBevelBox(0.52, 0.62, 0.4, 0.024, 0.01),
    titaniumMat
  );
  ledgerChassis.position.set(-0.245, 0.378, -0.1);
  ledgerChassis.castShadow = true;
  ledgerChassis.receiveShadow = true;
  root.add(ledgerChassis);

  const frontFascia = new THREE.Mesh(
    new THREE.BoxGeometry(0.47, 0.56, 0.024),
    navyMat
  );
  frontFascia.position.set(-0.245, 0.382, 0.11);
  frontFascia.receiveShadow = true;
  root.add(frontFascia);

  // Beveled matte digital LCD display
  const lcdBezel = new THREE.Mesh(
    makeBevelBox(0.42, 0.265, 0.028, 0.016, 0.006),
    darkSteelMat
  );
  lcdBezel.position.set(-0.245, 0.515, 0.132);
  root.add(lcdBezel);

  const lcdScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.375, 0.22),
    screenMat
  );
  lcdScreen.position.set(-0.245, 0.515, 0.148);
  root.add(lcdScreen);

  // Keypad matrix (3x2 InstancedMesh) + status pips below screen
  const keys = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.056, 0.024, 0.016),
    titaniumMat,
    6
  );
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3; c++) {
      dummy.position.set(-0.325 + c * 0.08, 0.335 - r * 0.036, 0.128);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      keys.setMatrixAt(r * 3 + c, dummy.matrix);
    }
  }
  keys.instanceMatrix.needsUpdate = true;
  root.add(keys);

  const led1 = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.012, 0.01), ledOkMat);
  led1.position.set(-0.1, 0.352, 0.126);
  root.add(led1);
  const led2 = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.012, 0.01), ledAccentMat);
  led2.position.set(-0.1, 0.322, 0.126);
  root.add(led2);

  // ------------------------------------------------------------------
  // 3. STAMPED TAX / LEDGER FOLIO STACK (front-left plinth deck)
  // ------------------------------------------------------------------
  const folioGroup = new THREE.Group();
  folioGroup.position.set(-0.245, 0.068, 0.215);
  root.add(folioGroup);

  const folioBase = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.016, 0.185),
    folderCoverMat
  );
  folioBase.position.set(0, 0.008, 0);
  folioBase.castShadow = true;
  folioBase.receiveShadow = true;
  folioGroup.add(folioBase);

  const PAGE_COUNT = 8;
  const pages = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.39, 0.0046, 0.165),
    paperEdgeMat,
    PAGE_COUNT
  );
  for (let i = 0; i < PAGE_COUNT; i++) {
    dummy.position.set((rng() - 0.5) * 0.008, 0.019 + i * 0.0052, (rng() - 0.5) * 0.006);
    dummy.rotation.set(0, (rng() - 0.5) * 0.016, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    pages.setMatrixAt(i, dummy.matrix);
  }
  pages.instanceMatrix.needsUpdate = true;
  folioGroup.add(pages);

  // Tilted readable dossier sheet facing the elevated hero camera cleanly
  const easelGroup = new THREE.Group();
  easelGroup.position.set(0, 0.118, 0.012);
  easelGroup.rotation.x = -0.78;
  folioGroup.add(easelGroup);

  const easelBack = new THREE.Mesh(
    new THREE.BoxGeometry(0.41, 0.21, 0.012),
    folderCoverMat
  );
  easelBack.castShadow = true;
  easelGroup.add(easelBack);

  const dossierSheet = new THREE.Mesh(
    new THREE.PlaneGeometry(0.385, 0.188),
    dossierMat
  );
  dossierSheet.position.z = 0.008;
  easelGroup.add(dossierSheet);

  const brassClip = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.02, 0.022),
    brassMat
  );
  brassClip.position.set(0, 0.1, 0.009);
  easelGroup.add(brassClip);

  // ------------------------------------------------------------------
  // 4. RIGHT GLASS-FRONTED CONTRIBUTION MATCH CHAMBER (x: 0.05..0.52)
  // ------------------------------------------------------------------
  const chamberX = 0.285;
  const chamberW = 0.47;
  const chamberBotY = 0.098;
  const chamberTopY = 0.688;
  const chamberH = chamberTopY - chamberBotY;
  const chamberFrontZ = 0.165;
  const chamberBackZ = -0.22;

  const chamberFloor = new THREE.Mesh(
    new THREE.BoxGeometry(chamberW, 0.03, 0.4),
    darkSteelMat
  );
  chamberFloor.position.set(chamberX, 0.083, -0.028);
  chamberFloor.receiveShadow = true;
  root.add(chamberFloor);

  const chamberBackWall = new THREE.Mesh(
    new THREE.BoxGeometry(chamberW, chamberH, 0.026),
    darkSteelMat
  );
  chamberBackWall.position.set(chamberX, chamberBotY + chamberH * 0.5, chamberBackZ);
  chamberBackWall.castShadow = true;
  chamberBackWall.receiveShadow = true;
  root.add(chamberBackWall);

  // Cached graduated scale backdrop inside rear vault chamber wall
  const backdropTex = getCachedPropTexture(
    "tmv_chamber_backdrop",
    256,
    256,
    drawChamberBackdropCanvas,
    { srgb: true }
  );
  backdropMat.map = backdropTex;
  const chamberScalePlane = new THREE.Mesh(
    new THREE.PlaneGeometry(chamberW - 0.05, chamberH - 0.05),
    backdropMat
  );
  chamberScalePlane.position.set(
    chamberX,
    chamberBotY + chamberH * 0.5,
    chamberBackZ + 0.015
  );
  root.add(chamberScalePlane);

  const chamberLeftWall = new THREE.Mesh(
    new THREE.BoxGeometry(0.026, chamberH, 0.4),
    titaniumMat
  );
  chamberLeftWall.position.set(0.063, chamberBotY + chamberH * 0.5, -0.028);
  chamberLeftWall.castShadow = true;
  root.add(chamberLeftWall);

  const chamberRightWall = new THREE.Mesh(
    new THREE.BoxGeometry(0.026, chamberH, 0.4),
    titaniumMat
  );
  chamberRightWall.position.set(0.507, chamberBotY + chamberH * 0.5, -0.028);
  chamberRightWall.castShadow = true;
  root.add(chamberRightWall);

  const chamberRoof = new THREE.Mesh(
    new THREE.BoxGeometry(chamberW + 0.01, 0.028, 0.41),
    titaniumMat
  );
  chamberRoof.position.set(chamberX, chamberTopY - 0.014, -0.028);
  chamberRoof.castShadow = true;
  root.add(chamberRoof);

  // Narrow intact front framing posts & sills
  const frontPostGeo = new THREE.BoxGeometry(0.028, chamberH, 0.028);
  const fPostL = new THREE.Mesh(frontPostGeo, darkSteelMat);
  fPostL.position.set(0.064, chamberBotY + chamberH * 0.5, chamberFrontZ);
  const fPostR = fPostL.clone();
  fPostR.position.x = 0.506;
  root.add(fPostL, fPostR);

  // Angled top coin delivery chute from ledger module into right match stack
  const chuteArm = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.028, 0.088),
    brassMat
  );
  chuteArm.position.set(0.185, 0.618, 0.05);
  chuteArm.rotation.z = -0.22;
  root.add(chuteArm);

  const chuteLip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.028, 0.06, 10),
    darkSteelMat
  );
  chuteLip.position.set(0.345, 0.568, 0.05);
  root.add(chuteLip);

  // ------------------------------------------------------------------
  // 5. INTERLOCKING BRASS GEARS (rear plane z = -0.138, clear of coins)
  // ------------------------------------------------------------------
  const gearZ = -0.138;
  const g1 = new THREE.Mesh(makeGearGeometry(0.072, 0.094, 12, 0.024), brassMat);
  g1.position.set(0.195, 0.485, gearZ);
  root.add(g1);

  const g2 = new THREE.Mesh(makeGearGeometry(0.048, 0.068, 8, 0.024), brassMat);
  g2.position.set(0.329, 0.446, gearZ);
  root.add(g2);

  const g3 = new THREE.Mesh(makeGearGeometry(0.058, 0.079, 10, 0.022), darkSteelMat);
  g3.position.set(0.386, 0.334, gearZ);
  root.add(g3);

  const axleGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.09, 8);
  axleGeo.rotateX(Math.PI / 2);
  for (const [ax, ay] of [
    [0.195, 0.485],
    [0.329, 0.446],
    [0.386, 0.334],
  ] as const) {
    const axle = new THREE.Mesh(axleGeo, titaniumMat);
    axle.position.set(ax, ay, gearZ - 0.032);
    root.add(axle);
  }

  // ------------------------------------------------------------------
  // 6. DUAL VERTICAL COIN STACKS + FALLING ARC COINS (InstancedMesh)
  // ------------------------------------------------------------------
  const MAX_COINS = 20;
  const coinGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.0145, 14);
  const coinStepY = 0.0168;
  const stackBaseY = chamberBotY + 0.012;
  const workerX = 0.195;
  const matchX = 0.375;
  const coinZ = 0.052;

  const workerStack = new THREE.InstancedMesh(coinGeo, brassMat, MAX_COINS);
  workerStack.castShadow = true;
  workerStack.receiveShadow = true;
  root.add(workerStack);

  const matchStack = new THREE.InstancedMesh(coinGeo, matchCoinMat, MAX_COINS);
  matchStack.castShadow = true;
  matchStack.receiveShadow = true;
  root.add(matchStack);

  const FALL_COUNT = 5;
  const fallingCoins = new THREE.InstancedMesh(coinGeo, matchCoinMat, FALL_COUNT);
  root.add(fallingCoins);

  // Front lower chamber sill bar backing the stack label plaques (flush above plinth y=0.068)
  const frontSill = new THREE.Mesh(
    new THREE.BoxGeometry(chamberW - 0.02, 0.044, 0.024),
    darkSteelMat
  );
  frontSill.position.set(chamberX, 0.09, chamberFrontZ + 0.004);
  root.add(frontSill);

  // Small crisp matte stack label plaques mounted flush onto front chamber sill
  const workerTag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.165, 0.038),
    workerTagMat
  );
  workerTag.position.set(workerX, 0.09, chamberFrontZ + 0.018);
  root.add(workerTag);

  const matchTag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.165, 0.038),
    matchTagMat
  );
  matchTag.position.set(matchX, 0.09, chamberFrontZ + 0.018);
  root.add(matchTag);

  // ------------------------------------------------------------------
  // 7. GLASS-FRONTED CUTAWAY DOOR (cross_section / exploded / xray_shell)
  // ------------------------------------------------------------------
  const clippedDoorGroup = new THREE.Group();
  root.add(clippedDoorGroup);

  const winW = chamberW - 0.056;
  const winH = chamberH - 0.04;
  const winCenterY = chamberBotY + chamberH * 0.5;
  const glassPane = new THREE.Mesh(
    new THREE.BoxGeometry(winW, winH, 0.01),
    chamberGlassMat
  );
  glassPane.position.set(chamberX, winCenterY, chamberFrontZ);
  clippedDoorGroup.add(glassPane);

  // Thin brushed sash bars clipped in lockstep with the glass pane
  const sashTop = new THREE.Mesh(
    new THREE.BoxGeometry(winW, 0.016, 0.022),
    sashClipMat
  );
  sashTop.position.set(chamberX, winCenterY + winH * 0.5 - 0.008, chamberFrontZ);
  const sashBot = sashTop.clone();
  sashBot.position.y = winCenterY - winH * 0.5 + 0.008;
  clippedDoorGroup.add(sashTop, sashBot);

  // Cut-plane brass rim bar tracking the horizontal X slice
  const sliceRimGroup = new THREE.Group();
  const sliceBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.012, winH + 0.012, 0.024),
    brassMat
  );
  sliceBar.position.set(0, winCenterY, chamberFrontZ + 0.004);
  sliceRimGroup.add(sliceBar);
  sliceRimGroup.visible = false;
  root.add(sliceRimGroup);

  // ------------------------------------------------------------------
  // 8. TOP BRUSHED BRASS NAMEPLATE CROWN (seated flush y = 0.688..0.818)
  // ------------------------------------------------------------------
  const crownBeam = new THREE.Mesh(
    makeBevelBox(0.94, 0.11, 0.22, 0.018, 0.008),
    navyMat
  );
  crownBeam.position.set(0.02, 0.742, -0.02);
  crownBeam.castShadow = true;
  root.add(crownBeam);

  const crownCap = new THREE.Mesh(
    new THREE.BoxGeometry(0.96, 0.018, 0.24),
    brassMat
  );
  crownCap.position.set(0.02, 0.806, -0.02);
  root.add(crownCap);

  const nameplate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.84, 0.088),
    nameplateMat
  );
  nameplate.position.set(0.02, 0.742, 0.094);
  root.add(nameplate);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(0.02, 0.42, 0.06);
  root.add(focusAnchor);

  // ------------------------------------------------------------------
  // 9. CACHED DYNAMIC PROP STATE (zero per-frame canvas redraws)
  // ------------------------------------------------------------------
  let lastSlotKey = "";
  let currentPair: MatchPairSpec = resolveMatchPair(undefined, undefined, 0.5);

  const applyProps = (state: MacroRigUpdateState) => {
    const accent = safeHex(state.accentColor, "#10b981");
    const spec: DynamicPropSpec = {
      propTitle: state.propTitle || "FEDERAL MATCH",
      propMetric: state.propMetric ?? state.calloutMetric ?? "100% MATCH",
      propSublabel: state.propSublabel || "PAYROLL LEDGER",
      propVariant: state.propVariant,
      propItems:
        state.propItems && state.propItems.length > 0
          ? state.propItems
          : [
              { label: "WORKER", value: "50%", highlight: false },
              { label: "MATCH", value: "50%", highlight: true },
            ],
      accentColor: accent,
      seed,
    };
    const key = `${buildPropCacheKey("tax_match_vault", spec)}|r:${state.propRatio ?? "auto"}`;
    if (key === lastSlotKey) {
      return;
    }
    lastSlotKey = key;

    currentPair = resolveMatchPair(spec.propItems, spec.propMetric, state.propRatio);
    matchCoinMat.color.set(accent);
    ledAccentMat.color.set(accent);
    ledAccentMat.emissive.set(accent);

    const lcdTex = getCachedPropTexture(
      `tmv_lcd|${key}`,
      448,
      256,
      (ctx, w, h) => drawTaxMatchLcdCanvas(ctx, w, h, spec, currentPair),
      { srgb: true }
    );
    screenMat.map = lcdTex;
    screenMat.emissiveMap = lcdTex;
    screenMat.needsUpdate = true;

    const dossierTex = getCachedPropTexture(
      `tmv_dossier|${key}`,
      384,
      256,
      (ctx, w, h) => drawDynamicDossierCanvas(ctx, w, h, spec),
      { srgb: true }
    );
    dossierMat.map = dossierTex;
    dossierMat.needsUpdate = true;

    const plateTex = getCachedPropTexture(
      `tmv_plate|${key}`,
      512,
      96,
      (ctx, w, h) => drawDynamicNameplateCanvas(ctx, w, h, spec),
      { srgb: true }
    );
    nameplateMat.map = plateTex;
    nameplateMat.emissiveMap = plateTex;
    nameplateMat.needsUpdate = true;

    const wTagTex = getCachedPropTexture(
      `tmv_wtag|${key}`,
      192,
      64,
      (ctx, w, h) => drawStackTagCanvas(ctx, w, h, currentPair.workerLabel, "#d9a646"),
      { srgb: true }
    );
    workerTagMat.map = wTagTex;
    workerTagMat.needsUpdate = true;

    const mTagTex = getCachedPropTexture(
      `tmv_mtag|${key}`,
      192,
      64,
      (ctx, w, h) => drawStackTagCanvas(ctx, w, h, currentPair.matchLabel, accent),
      { srgb: true }
    );
    matchTagMat.map = mTagTex;
    matchTagMat.needsUpdate = true;
  };

  const update = (state: MacroRigUpdateState) => {
    applyProps(state);

    const { time, beat, xray, payoff, cutawayStyle = "cross_section" } = state;
    const openAmt = beat === "establishing" ? 0 : easeIO(clamp(xray * 1.12));
    const payoffAmt = easeIO(clamp(payoff));

    // Interlocking brass gear train turns continuously with exact pitch tooth ratios
    const baseAngle = time * 0.85;
    g1.rotation.z = baseAngle;
    g2.rotation.z = -baseAngle * (12 / 8) + Math.PI / 8;
    g3.rotation.z = baseAngle * (12 / 10) + Math.PI / 10;

    // Dual coin stacks dynamically proportioned by deriveRatioFromItems & animated with xray/payoff
    const maxShare = Math.max(currentPair.workerShare, currentPair.matchShare, 0.25);
    const workerTargetCount = Math.max(
      3,
      Math.round((currentPair.workerShare / maxShare) * 16)
    );
    const matchTargetCount = Math.max(
      3,
      Math.round((currentPair.matchShare / maxShare) * 18)
    );

    const workerVisible = clamp(
      Math.round(workerTargetCount * lerp(0.58, 1.0, clamp(openAmt * 0.6 + payoffAmt * 0.4))),
      1,
      MAX_COINS
    );
    const matchGrowth = lerp(0.28, 1.0, easeIO(clamp(openAmt * 0.55 + payoffAmt * 0.72)));
    const matchVisible = clamp(Math.round(matchTargetCount * matchGrowth), 1, MAX_COINS);

    for (let i = 0; i < MAX_COINS; i++) {
      if (i < workerVisible) {
        dummy.position.set(
          workerX + Math.sin(i * 1.7) * 0.0022,
          stackBaseY + i * coinStepY,
          coinZ + Math.cos(i * 2.1) * 0.0022
        );
        dummy.rotation.set(0, i * 0.35, 0);
        dummy.scale.set(1, 1, 1);
      } else {
        dummy.position.set(workerX, -1, coinZ);
        dummy.scale.set(0, 0, 0);
      }
      dummy.updateMatrix();
      workerStack.setMatrixAt(i, dummy.matrix);

      if (i < matchVisible) {
        dummy.position.set(
          matchX + Math.cos(i * 1.9) * 0.0024,
          stackBaseY + i * coinStepY,
          coinZ + Math.sin(i * 2.3) * 0.0024
        );
        dummy.rotation.set(0, -i * 0.31, 0);
        dummy.scale.set(1, 1, 1);
      } else {
        dummy.position.set(matchX, -1, coinZ);
        dummy.scale.set(0, 0, 0);
      }
      dummy.updateMatrix();
      matchStack.setMatrixAt(i, dummy.matrix);
    }
    workerStack.instanceMatrix.needsUpdate = true;
    matchStack.instanceMatrix.needsUpdate = true;

    // Falling coins arcing cleanly from top chute down onto top of match stack
    const matchTopY = stackBaseY + matchVisible * coinStepY + 0.006;
    const fallActive = beat === "establishing" ? 0.35 : clamp(0.6 + payoffAmt * 0.4 + openAmt * 0.2);
    for (let i = 0; i < FALL_COUNT; i++) {
      const p = ((time * 0.72 + i / FALL_COUNT) % 1 + 1) % 1;
      if (p > 0.94 || (beat === "establishing" && i >= 2)) {
        dummy.position.set(matchX, -1, coinZ);
        dummy.scale.set(0, 0, 0);
      } else {
        const t = p / 0.94;
        const arcX = lerp(0.338, matchX, t) + Math.sin(t * Math.PI) * 0.018;
        const arcY = lerp(0.556, matchTopY, t * t) + Math.sin(t * Math.PI) * 0.025;
        const s = (t < 0.08 ? t / 0.08 : 1) * fallActive;
        dummy.position.set(arcX, arcY, coinZ);
        dummy.rotation.set(t * Math.PI * 1.4, t * 2.5, t * 0.8);
        dummy.scale.set(s, s, s);
      }
      dummy.updateMatrix();
      fallingCoins.setMatrixAt(i, dummy.matrix);
    }
    fallingCoins.instanceMatrix.needsUpdate = true;

    // Cutaway modes on right contribution match chamber glass door
    if (cutawayStyle === "exploded") {
      localClipPlane.constant = 10;
      clippedDoorGroup.position.set(0.08 * openAmt, 0.015 * openAmt, 0.24 * openAmt);
      clippedDoorGroup.rotation.set(0, 0.22 * openAmt, 0);
      chamberGlassMat.opacity = 0.28;
      sashClipMat.transparent = false;
      sashClipMat.opacity = 1;
      sashClipMat.depthWrite = true;
      sliceRimGroup.visible = false;
    } else if (cutawayStyle === "xray_shell") {
      localClipPlane.constant = 10;
      clippedDoorGroup.position.set(0, 0, 0);
      clippedDoorGroup.rotation.set(0, 0, 0);
      chamberGlassMat.opacity = lerp(0.34, 0.1, openAmt);
      sashClipMat.transparent = openAmt > 0.03;
      sashClipMat.opacity = lerp(1, 0.22, openAmt);
      sashClipMat.depthWrite = openAmt < 0.36;
      sliceRimGroup.visible = false;
    } else {
      const sliceX = lerp(0.515, 0.068, openAmt);
      localClipPlane.constant = sliceX;
      clippedDoorGroup.position.set(0, 0, 0);
      clippedDoorGroup.rotation.set(0, 0, 0);
      chamberGlassMat.opacity = 0.32;
      sashClipMat.transparent = false;
      sashClipMat.opacity = 1;
      sashClipMat.depthWrite = true;
      sliceRimGroup.visible = openAmt > 0.05 && sliceX > 0.085 && sliceX < 0.495;
      sliceRimGroup.position.x = sliceX;
    }

    root.updateWorldMatrix(true, false);
    matWorld.copy(root.matrixWorld);
    normalMatrix.getNormalMatrix(matWorld);
    worldClipPlane.copy(localClipPlane).applyMatrix4(matWorld, normalMatrix);
  };

  return {
    id: "tax_match_vault" as VisualRigId,
    root,
    focusAnchor,
    heroHeight: 0.50,
    setProps: applyProps,
    update,
  };
}
