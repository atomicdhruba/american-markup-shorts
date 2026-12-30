import * as THREE from "three";
import type { MacroRigHandle, MacroRigUpdateState } from "../macroRigs";
import {
  buildPropCacheKey,
  cleanPropText,
  drawDynamicReceiptCanvas,
  getCachedPropTexture,
  type DynamicPropSpec,
} from "../propCanvas";
import { clamp, easeIO, lerp } from "../studioCore";

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function safeHex(raw: string | undefined, fallback: string): string {
  const s = String(raw ?? "").trim();
  return HEX_RE.test(s) ? s : fallback;
}

function drawKioskOrderScreen(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: DynamicPropSpec,
  tipMode: boolean
): void {
  const accent = safeHex(spec.accentColor, "#f59e0b");
  const title = cleanPropText(spec.propTitle || "SELF ORDER", 18).toUpperCase();
  const metric = cleanPropText(spec.propMetric || "$0.00", 12).toUpperCase();
  const sublabel = cleanPropText(spec.propSublabel || "SELECT OPTION", 22).toUpperCase();
  const rows =
    spec.propItems && spec.propItems.length > 0
      ? spec.propItems.slice(0, 4)
      : [
          { label: "APP ORDER", value: "LOWER", highlight: false },
          { label: "MENU BOARD", value: metric, highlight: true },
        ];

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#101c2d");
  bg.addColorStop(1, "#080f18");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Header band
  ctx.fillStyle = "#182940";
  ctx.fillRect(0, 0, w, Math.round(h * 0.13));
  ctx.fillStyle = accent;
  ctx.fillRect(0, Math.round(h * 0.13), w, 5);

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${Math.round(w * 0.088)}px sans-serif`;
  ctx.fillText(title, w * 0.5, h * 0.088);

  // Price comparison rows
  let ry = h * 0.24;
  const step = h * 0.11;
  for (const row of rows) {
    const lbl = cleanPropText(row.label, 16).toUpperCase();
    const val = cleanPropText(row.value, 10).toUpperCase();
    if (row.highlight) {
      ctx.fillStyle = "rgba(239,68,68,0.22)";
      ctx.fillRect(w * 0.06, ry - step * 0.62, w * 0.88, step * 0.82);
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 3;
      ctx.strokeRect(w * 0.06, ry - step * 0.62, w * 0.88, step * 0.82);
    } else {
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(w * 0.06, ry - step * 0.62, w * 0.88, step * 0.82);
    }
    ctx.textAlign = "left";
    ctx.fillStyle = row.highlight ? "#fecaca" : "#e2e8f0";
    ctx.font = `800 ${Math.round(w * 0.058)}px monospace`;
    ctx.fillText(lbl, w * 0.095, ry - 4);

    ctx.textAlign = "right";
    ctx.fillStyle = row.highlight ? "#f87171" : "#4ade80";
    ctx.font = `900 ${Math.round(w * 0.064)}px monospace`;
    ctx.fillText(val, w * 0.905, ry - 4);
    ry += step;
  }

  // Tip preset selector bar
  const tipTop = h * 0.68;
  ctx.textAlign = "center";
  ctx.fillStyle = "#94a3b8";
  ctx.font = `700 ${Math.round(w * 0.046)}px sans-serif`;
  ctx.fillText("ADD TIP PRESET", w * 0.5, tipTop - 8);

  const tips = ["18%", "20%", "25%"];
  const btnGap = w * 0.03;
  const btnW = (w * 0.88 - btnGap * 2) / 3;
  const btnH = h * 0.1;
  for (let i = 0; i < 3; i++) {
    const bx = w * 0.06 + i * (btnW + btnGap);
    const active = (tipMode && i === 2) || (!tipMode && i === 1);
    ctx.fillStyle = active ? accent : "#1e293b";
    ctx.fillRect(bx, tipTop + 4, btnW, btnH);
    ctx.strokeStyle = active ? "#ffffff" : "#475569";
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, tipTop + 4, btnW, btnH);
    ctx.fillStyle = active ? "#09090b" : "#f8fafc";
    ctx.font = `900 ${Math.round(w * 0.068)}px sans-serif`;
    ctx.fillText(tips[i], bx + btnW * 0.5, tipTop + btnH * 0.66);
  }

  // Bottom total CTA
  ctx.fillStyle = tipMode ? "#dc2626" : accent;
  ctx.fillRect(w * 0.06, h * 0.835, w * 0.88, h * 0.12);
  ctx.fillStyle = tipMode ? "#ffffff" : "#09090b";
  ctx.font = `900 ${Math.round(w * 0.088)}px sans-serif`;
  ctx.fillText(metric, w * 0.5, h * 0.905);
  ctx.font = `700 ${Math.round(w * 0.038)}px monospace`;
  ctx.fillText(sublabel, w * 0.5, h * 0.942);
  ctx.textAlign = "left";
}

function drawBagLabelCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: DynamicPropSpec,
  variant: "delivery_bag" | "coffee_cup"
): void {
  const title = cleanPropText(
    spec.propTitle || (variant === "coffee_cup" ? "ORDER CUP" : "DELIVERY"),
    14
  ).toUpperCase();
  const metric = cleanPropText(spec.propMetric || "TOTAL", 10).toUpperCase();
  const accent = safeHex(spec.accentColor, "#dc2626");

  if (variant === "coffee_cup") {
    ctx.fillStyle = "#b08968";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(w * 0.16, h * 0.16, w * 0.68, h * 0.68);
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(w * 0.16, h * 0.16, w * 0.68, h * 0.16);
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 ${Math.round(h * 0.1)}px monospace`;
    ctx.fillText(title, w * 0.5, h * 0.275);
    ctx.fillStyle = "#b91c1c";
    ctx.font = `900 ${Math.round(h * 0.22)}px sans-serif`;
    ctx.fillText(metric, w * 0.5, h * 0.62);
  } else {
    ctx.fillStyle = "#c89f6d";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#f5f1e8";
    ctx.fillRect(w * 0.14, h * 0.22, w * 0.72, h * 0.52);
    ctx.fillStyle = accent;
    ctx.fillRect(w * 0.14, h * 0.22, w * 0.72, h * 0.13);
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${Math.round(h * 0.08)}px sans-serif`;
    ctx.fillText(title, w * 0.5, h * 0.31);
    ctx.fillStyle = "#18181b";
    ctx.font = `900 ${Math.round(h * 0.18)}px monospace`;
    ctx.fillText(metric, w * 0.5, h * 0.59);
  }
  ctx.textAlign = "left";
}

export function buildDriveThruKioskRig(seed = 809): MacroRigHandle {
  const root = new THREE.Group();
  const assembly = new THREE.Group();
  root.add(assembly);

  // Side-right angled cutaway plane exposing printer spool & payment PCB from front-right 3/4 view
  const localSlicePlane = new THREE.Plane(new THREE.Vector3(-0.92, 0, -0.39).normalize(), 1.5);
  const worldSlicePlane = new THREE.Plane();
  const _matWorld = new THREE.Matrix4();

  const trayMat = new THREE.MeshStandardMaterial({
    color: 0xbac4cf,
    metalness: 0.82,
    roughness: 0.28,
  });
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e2430,
    metalness: 0.48,
    roughness: 0.42,
  });
  const innerMat = new THREE.MeshStandardMaterial({
    color: 0x0e131b,
    metalness: 0.2,
    roughness: 0.85,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xdca944,
    metalness: 0.86,
    roughness: 0.25,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.84,
    roughness: 0.26,
  });
  const bezelAccentMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.9,
    roughness: 0.25,
    metalness: 0.2,
  });

  // ------------------------------------------------------------------
  // 1. STAINLESS ORDER TRAY PLATFORM (flush y = 0)
  // ------------------------------------------------------------------
  const trayW = 1.02;
  const trayH = 0.04;
  const trayD = 0.54;
  const tray = new THREE.Mesh(
    new THREE.BoxGeometry(trayW, trayH, trayD),
    trayMat
  );
  tray.position.set(0, trayH * 0.5, 0);
  tray.receiveShadow = true;
  tray.castShadow = true;
  assembly.add(tray);

  const lipH = 0.018;
  const lipF = new THREE.Mesh(new THREE.BoxGeometry(trayW, lipH, 0.016), steelMat);
  lipF.position.set(0, trayH + lipH * 0.5, trayD * 0.5 - 0.008);
  const lipB = lipF.clone();
  lipB.position.z = -trayD * 0.5 + 0.008;
  const lipL = new THREE.Mesh(new THREE.BoxGeometry(0.016, lipH, trayD), steelMat);
  lipL.position.set(-trayW * 0.5 + 0.008, trayH + lipH * 0.5, 0);
  const lipR = lipL.clone();
  lipR.position.x = trayW * 0.5 - 0.008;
  assembly.add(lipF, lipB, lipL, lipR);

  // ------------------------------------------------------------------
  // 2. ANGLED SELF-ORDER TOUCHSCREEN TOTEM (x = -0.17)
  // ------------------------------------------------------------------
  const kioskX = -0.17;
  const pedestal = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.2, 0.2),
    bodyMat
  );
  pedestal.position.set(kioskX, trayH + 0.1, -0.06);
  pedestal.castShadow = true;
  assembly.add(pedestal);

  const totemGroup = new THREE.Group();
  totemGroup.position.set(kioskX, trayH + 0.46, -0.03);
  totemGroup.rotation.x = -0.11;
  assembly.add(totemGroup);

  const kW = 0.5;
  const kH = 0.62;
  const kD = 0.19;

  // Front fascia wall (opaque housing holding touchscreen)
  const frontWall = new THREE.Mesh(
    new THREE.BoxGeometry(kW, kH, 0.036),
    bodyMat
  );
  frontWall.position.set(0, 0, kD * 0.5 - 0.018);
  frontWall.castShadow = true;
  totemGroup.add(frontWall);

  // Left structural wall (opaque)
  const leftSide = new THREE.Mesh(
    new THREE.BoxGeometry(0.026, kH, kD),
    bodyMat
  );
  leftSide.position.set(-kW * 0.5 + 0.013, 0, 0);
  leftSide.castShadow = true;
  totemGroup.add(leftSide);

  // Dark inner back wall lining
  const innerBack = new THREE.Mesh(
    new THREE.BoxGeometry(kW - 0.03, kH - 0.03, 0.02),
    innerMat
  );
  innerBack.position.set(-0.01, 0, -kD * 0.5 + 0.012);
  totemGroup.add(innerBack);

  // Removable / clippable back-right housing shell
  const backClipMat = new THREE.MeshStandardMaterial({
    color: 0x263042,
    metalness: 0.52,
    roughness: 0.36,
    clippingPlanes: [worldSlicePlane],
    side: THREE.DoubleSide,
  });
  const shellGroup = new THREE.Group();
  totemGroup.add(shellGroup);

  const rightShell = new THREE.Mesh(
    new THREE.BoxGeometry(0.03, kH, kD),
    backClipMat
  );
  rightShell.position.set(kW * 0.5 - 0.015, 0, 0);
  rightShell.castShadow = true;
  shellGroup.add(rightShell);

  const rearShell = new THREE.Mesh(
    new THREE.BoxGeometry(kW, kH, 0.024),
    backClipMat
  );
  rearShell.position.set(0, 0, -kD * 0.5 + 0.008);
  shellGroup.add(rearShell);

  const topShell = new THREE.Mesh(
    new THREE.BoxGeometry(kW, 0.028, kD),
    backClipMat
  );
  topShell.position.set(0, kH * 0.5 - 0.014, 0);
  shellGroup.add(topShell);

  // Touchscreen canvas + glowing accent bezel
  const screenMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const screenMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(kW - 0.08, kH - 0.14),
    screenMat
  );
  screenMesh.position.set(0, 0.03, kD * 0.5 + 0.003);
  totemGroup.add(screenMesh);

  // Focal MeshPhysicalMaterial #1: glossy touchscreen glass cover
  const touchGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(kW - 0.074, kH - 0.134),
    new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      roughness: 0.05,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
    })
  );
  touchGlass.position.set(0, 0.03, kD * 0.5 + 0.006);
  totemGroup.add(touchGlass);

  // Glowing bezel strips
  const bzT = new THREE.Mesh(new THREE.BoxGeometry(kW - 0.056, 0.012, 0.012), bezelAccentMat);
  bzT.position.set(0, kH * 0.5 - 0.038, kD * 0.5 + 0.003);
  const bzB = bzT.clone();
  bzB.position.y = -kH * 0.5 + 0.098;
  const bzL = new THREE.Mesh(new THREE.BoxGeometry(0.012, kH - 0.124, 0.012), bezelAccentMat);
  bzL.position.set(-kW * 0.5 + 0.034, 0.03, kD * 0.5 + 0.003);
  const bzR = bzL.clone();
  bzR.position.x = kW * 0.5 - 0.034;
  totemGroup.add(bzT, bzB, bzL, bzR);

  // Receipt dispense slot + sliding thermal receipt slip
  const slotTrim = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.016, 0.02),
    steelMat
  );
  slotTrim.position.set(0, -kH * 0.5 + 0.05, kD * 0.5 + 0.004);
  totemGroup.add(slotTrim);

  const slipMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
  const receiptSlip = new THREE.Mesh(
    new THREE.PlaneGeometry(0.15, 0.13),
    slipMat
  );
  receiptSlip.rotation.x = -0.68;
  receiptSlip.position.set(0, -kH * 0.5 + 0.015, kD * 0.5 + 0.036);
  totemGroup.add(receiptSlip);

  // ------------------------------------------------------------------
  // 3. INTERNAL MECHANISMS (Thermal Printer Spool + Payment PCB Module)
  // ------------------------------------------------------------------
  const spoolGroup = new THREE.Group();
  spoolGroup.position.set(0.05, -0.09, -0.01);
  totemGroup.add(spoolGroup);

  const paperRollMat = new THREE.MeshStandardMaterial({
    color: 0xf4f1e8,
    roughness: 0.82,
    metalness: 0.0,
  });
  const paperSpool = new THREE.Mesh(
    new THREE.CylinderGeometry(0.072, 0.072, 0.18, 16),
    paperRollMat
  );
  paperSpool.rotation.z = Math.PI * 0.5;
  spoolGroup.add(paperSpool);

  const spoolAxle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.016, 0.24, 10),
    brassMat
  );
  spoolAxle.rotation.z = Math.PI * 0.5;
  spoolGroup.add(spoolAxle);

  // Instanced serrated thermal cutter teeth bar
  const toothGeo = new THREE.BoxGeometry(0.012, 0.014, 0.01);
  const teeth = new THREE.InstancedMesh(toothGeo, steelMat, 8);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 8; i++) {
    dummy.position.set(-0.07 + i * 0.02, -0.068, 0.072);
    dummy.rotation.set(0, 0, Math.PI * 0.25);
    dummy.updateMatrix();
    teeth.setMatrixAt(i, dummy.matrix);
  }
  teeth.instanceMatrix.needsUpdate = true;
  spoolGroup.add(teeth);

  // Payment processor PCB module mounted above spool
  const pcbGroup = new THREE.Group();
  pcbGroup.position.set(0.04, 0.14, -0.015);
  totemGroup.add(pcbGroup);

  const pcbBoard = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.18, 0.018),
    new THREE.MeshStandardMaterial({
      color: 0x0f3d2e,
      roughness: 0.48,
      metalness: 0.22,
    })
  );
  pcbGroup.add(pcbBoard);

  const chipGeo = new THREE.BoxGeometry(0.07, 0.07, 0.018);
  const icChip = new THREE.Mesh(
    chipGeo,
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.38, metalness: 0.3 })
  );
  icChip.position.set(-0.04, 0.02, 0.015);
  pcbGroup.add(icChip);

  const capGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.036, 8);
  const caps = new THREE.InstancedMesh(capGeo, brassMat, 6);
  for (let i = 0; i < 6; i++) {
    dummy.position.set(0.055 + (i % 2) * 0.038, -0.04 + Math.floor(i / 2) * 0.04, 0.024);
    dummy.rotation.set(Math.PI * 0.5, 0, 0);
    dummy.updateMatrix();
    caps.setMatrixAt(i, dummy.matrix);
  }
  caps.instanceMatrix.needsUpdate = true;
  pcbGroup.add(caps);

  // ------------------------------------------------------------------
  // 4. STAINLESS TRAY RIGHT-SIDE VARIANT PROP (x = 0.33, y = 0.04)
  // ------------------------------------------------------------------
  const propSlot = new THREE.Group();
  propSlot.position.set(0.32, trayH, 0.08);
  assembly.add(propSlot);

  // Variant A: "kiosk" -> tap-to-pay reader puck + small burger carton box
  const kioskProp = new THREE.Group();
  const tapReader = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.12), bodyMat);
  tapReader.position.set(0, 0.07, 0);
  tapReader.rotation.x = -0.2;
  tapReader.castShadow = true;
  kioskProp.add(tapReader);
  // Focal MeshPhysicalMaterial #2: glossy tap-to-pay lens cap
  const nfcPad = new THREE.Mesh(
    new THREE.BoxGeometry(0.13, 0.08, 0.014),
    new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      emissive: 0x10b981,
      emissiveIntensity: 0.45,
      roughness: 0.12,
      clearcoat: 1.0,
    })
  );
  nfcPad.position.set(0, 0.085, 0.06);
  nfcPad.rotation.x = -0.2;
  kioskProp.add(nfcPad);
  propSlot.add(kioskProp);

  // Variant B: "delivery_bag" -> gusseted kraft takeout bag + handles + seal sticker
  const bagProp = new THREE.Group();
  const bagMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.0,
  });
  const bagBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.32, 0.15),
    bagMat
  );
  bagBody.position.set(0, 0.16, 0);
  bagBody.castShadow = true;
  bagProp.add(bagBody);

  const bagFold = new THREE.Mesh(
    new THREE.BoxGeometry(0.25, 0.065, 0.04),
    new THREE.MeshStandardMaterial({ color: 0xb98d5c, roughness: 0.9 })
  );
  bagFold.position.set(0, 0.31, 0.06);
  bagProp.add(bagFold);

  const sealSticker = new THREE.Mesh(
    new THREE.BoxGeometry(0.065, 0.095, 0.008),
    new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 })
  );
  sealSticker.position.set(0, 0.295, 0.082);
  bagProp.add(sealSticker);

  const handleMat = new THREE.MeshStandardMaterial({ color: 0x9c7244, roughness: 0.9 });
  const hLeft = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.075, 0.016), handleMat);
  hLeft.position.set(-0.05, 0.355, 0.0);
  const hRight = hLeft.clone();
  hRight.position.x = 0.05;
  const hTop = new THREE.Mesh(new THREE.BoxGeometry(0.116, 0.016, 0.016), handleMat);
  hTop.position.set(0, 0.388, 0.0);
  bagProp.add(hLeft, hRight, hTop);
  bagProp.visible = false;
  propSlot.add(bagProp);

  // Variant C: "coffee_cup" -> tapered paper cup + ribbed sleeve + domed sip lid
  const cupProp = new THREE.Group();
  const cupBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.062, 0.26, 16),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.62 })
  );
  cupBody.position.set(0, 0.13, 0);
  cupBody.castShadow = true;
  cupProp.add(cupBody);

  const sleeveMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
  });
  const cupSleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.084, 0.072, 0.13, 16, 1, true),
    sleeveMat
  );
  cupSleeve.position.set(0, 0.135, 0);
  cupProp.add(cupSleeve);

  const cupLid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.082, 0.098, 0.044, 16),
    new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.34 })
  );
  cupLid.position.set(0, 0.275, 0);
  cupProp.add(cupLid);
  cupProp.visible = false;
  propSlot.add(cupProp);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(-0.04, 0.43, 0.04);
  root.add(focusAnchor);

  let lastSlotKey = "";
  let currentVariant: "kiosk" | "delivery_bag" | "coffee_cup" = "kiosk";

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
    const isTipPhase = state.beat === "result" || state.beat === "aftermath";
    const key = `${buildPropCacheKey("drive_thru_kiosk", spec)}|tip:${isTipPhase ? 1 : 0}`;
    if (key === lastSlotKey) {
      return;
    }
    lastSlotKey = key;

    const accentHex = safeHex(state.accentColor, "#f59e0b");
    bezelAccentMat.color.set(accentHex);
    bezelAccentMat.emissive.set(accentHex);

    const vRaw = cleanPropText(state.propVariant || "kiosk", 24).toLowerCase();
    currentVariant =
      vRaw === "delivery_bag"
        ? "delivery_bag"
        : vRaw === "coffee_cup"
          ? "coffee_cup"
          : "kiosk";

    kioskProp.visible = currentVariant === "kiosk";
    bagProp.visible = currentVariant === "delivery_bag";
    cupProp.visible = currentVariant === "coffee_cup";

    const screenTex = getCachedPropTexture(
      `dtk_scr|${key}`,
      384,
      512,
      (ctx, w, h) => drawKioskOrderScreen(ctx, w, h, spec, isTipPhase),
      { srgb: true }
    );
    screenMat.map = screenTex;
    screenMat.needsUpdate = true;

    const slipTex = getCachedPropTexture(
      `dtk_rcpt|${key}`,
      192,
      256,
      (ctx, w, h) => drawDynamicReceiptCanvas(ctx, w, h, spec),
      { srgb: true }
    );
    slipMat.map = slipTex;
    slipMat.needsUpdate = true;

    if (currentVariant === "delivery_bag") {
      const bagTex = getCachedPropTexture(
        `dtk_bag|${key}`,
        256,
        256,
        (ctx, w, h) => drawBagLabelCanvas(ctx, w, h, spec, "delivery_bag"),
        { srgb: true }
      );
      bagMat.map = bagTex;
      bagMat.needsUpdate = true;
    } else if (currentVariant === "coffee_cup") {
      const cupTex = getCachedPropTexture(
        `dtk_cup|${key}`,
        256,
        128,
        (ctx, w, h) => drawBagLabelCanvas(ctx, w, h, spec, "coffee_cup"),
        { srgb: true }
      );
      sleeveMat.map = cupTex;
      sleeveMat.needsUpdate = true;
    }
  };

  const update = (state: MacroRigUpdateState) => {
    applyDynamicProps(state);

    const openK = easeIO(clamp(state.xray));
    const payoffK = easeIO(clamp(state.payoff));
    const mode = state.cutawayStyle ?? "cross_section";

    // Spin thermal paper spool & dispense receipt slip cleanly above tray
    paperSpool.rotation.x = state.time * (0.4 + payoffK * 1.4);
    const slipExt = lerp(0.0, 0.055, clamp(payoffK + openK * 0.35));
    receiptSlip.position.y = -kH * 0.5 + 0.015 - slipExt * 0.62;
    receiptSlip.position.z = kD * 0.5 + 0.036 + slipExt * 0.72;

    bezelAccentMat.emissiveIntensity = 0.72 + 0.42 * payoffK + 0.14 * Math.sin(state.time * 4.5);

    if (mode === "cross_section") {
      // Slice open right/back housing to reveal spool & payment PCB
      const cutConst = lerp(0.38, -0.02, openK);
      localSlicePlane.set(new THREE.Vector3(-0.92, 0, -0.39).normalize(), cutConst);
      shellGroup.position.set(0, 0, 0);
      shellGroup.rotation.set(0, 0, 0);
      backClipMat.transparent = false;
      backClipMat.opacity = 1;
      backClipMat.depthWrite = true;
    } else if (mode === "exploded") {
      localSlicePlane.set(new THREE.Vector3(-0.92, 0, -0.39).normalize(), 10);
      shellGroup.position.set(0.24 * openK, 0.02 * openK, -0.14 * openK);
      shellGroup.rotation.set(0, 0.38 * openK, 0);
      backClipMat.transparent = false;
      backClipMat.opacity = 1;
      backClipMat.depthWrite = true;
    } else {
      localSlicePlane.set(new THREE.Vector3(-0.92, 0, -0.39).normalize(), 10);
      shellGroup.position.set(0, 0, 0);
      shellGroup.rotation.set(0, 0, 0);
      backClipMat.transparent = openK > 0.03;
      backClipMat.opacity = lerp(1, 0.22, openK);
      backClipMat.depthWrite = openK < 0.42;
    }

    root.updateWorldMatrix(true, false);
    _matWorld.copy(totemGroup.matrix).premultiply(assembly.matrix).premultiply(root.matrixWorld);
    worldSlicePlane.copy(localSlicePlane).applyMatrix4(_matWorld);
  };

  return {
    id: "drive_thru_kiosk",
    root,
    focusAnchor,
    heroHeight: 0.54,
    setProps: applyDynamicProps,
    update,
  };
}
