import * as THREE from "three";
import type { MacroRigHandle, MacroRigUpdateState } from "../macroRigs";
import {
  buildPropCacheKey,
  cleanPropText,
  deriveRatioFromItems,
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

function drawTickerBand(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  title: string,
  metric: string,
  sublabel: string,
  accent: string,
  itemsSummary: string
): void {
  ctx.fillStyle = "#06101b";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "rgba(56,189,248,0.18)";
  ctx.fillRect(0, 0, w, 6);
  ctx.fillRect(0, h - 6, w, 6);

  const tape = itemsSummary
    ? `${title} ${metric}  ▲  ${itemsSummary}  •  ${sublabel}  `
    : `${title} ${metric}  ▲  ${sublabel}  •  `;

  ctx.textBaseline = "middle";
  ctx.font = `900 ${Math.round(h * 0.42)}px monospace`;
  ctx.fillStyle = accent;
  ctx.fillText(tape, 18, h * 0.52);
  ctx.fillStyle = "#e2e8f0";
  const measured = ctx.measureText(tape).width;
  if (measured < w - 20) {
    ctx.fillText(`${title} ${metric}`, 18 + measured + 28, h * 0.52);
  }
}

export function buildStockTickerTowerRig(seed = 101): MacroRigHandle {
  const root = new THREE.Group();
  root.name = "stock_ticker_tower";

  const rng = mulberry32(seed + 19);

  // Local clipping plane cuts open the +X right glass wall toward the 3/4 camera
  const localClipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0.42);
  const worldClipPlane = localClipPlane.clone();
  const normalMatrix = new THREE.Matrix3();

  // Cached procedural anodized grain map (zero per-frame redraw, anisotropy=1 on SwiftShader)
  const anodizedBump = getCachedPropTexture(
    `stock_anodized_bump|${seed}`,
    128,
    128,
    (ctx, w, h) => {
      const r = mulberry32(seed + 5);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 420; i++) {
        const v = r() < 0.5 ? 110 : 148;
        ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
        ctx.fillRect(0, r() * h, w, 1);
      }
    },
    { srgb: false }
  );

  const anodizedMat = new THREE.MeshStandardMaterial({
    color: 0x1d2532,
    bumpMap: anodizedBump,
    bumpScale: 0.008,
    metalness: 0.78,
    roughness: 0.34,
  });

  const darkCoreMat = new THREE.MeshStandardMaterial({
    color: 0x0b121b,
    metalness: 0.35,
    roughness: 0.78,
  });

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x8f9eb2,
    metalness: 0.88,
    roughness: 0.26,
  });

  // Focal clearcoat brass for order-book gearwheels & trim collar
  const brassMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9a646,
    metalness: 0.94,
    roughness: 0.22,
    clearcoat: 0.5,
    clearcoatRoughness: 0.2,
  });

  // Focal clearcoat smoked glass casing sliced by THREE.Plane
  const glassShellMat = new THREE.MeshPhysicalMaterial({
    color: 0x7fd4f5,
    metalness: 0.08,
    roughness: 0.14,
    clearcoat: 0.88,
    clearcoatRoughness: 0.12,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
  });

  const glassRingMat = new THREE.MeshStandardMaterial({
    color: 0x9ce2ff,
    metalness: 0.25,
    roughness: 0.18,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    clippingPlanes: [worldClipPlane],
  });

  const ledRingMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.88,
    roughness: 0.26,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });

  const screenMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.58,
    roughness: 0.86,
    metalness: 0.0,
  });

  const barMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.26,
    metalness: 0.35,
  });

  // --- Base plinth seated flush on y = 0 ---
  const footPad = new THREE.Mesh(
    new THREE.CylinderGeometry(0.49, 0.52, 0.05, 16),
    darkCoreMat
  );
  footPad.position.set(0, 0.025, 0);
  footPad.castShadow = true;
  footPad.receiveShadow = true;
  root.add(footPad);

  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(0.44, 0.47, 0.10, 16),
    anodizedMat
  );
  plinth.position.set(0, 0.10, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  root.add(plinth);

  const baseCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.435, 0.014, 6, 20),
    brassMat
  );
  baseCollar.rotation.x = Math.PI / 2;
  baseCollar.position.set(0, 0.15, 0);
  root.add(baseCollar);

  // 8 instanced hex brass rivets around base collar
  const rivetGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.02, 6);
  const rivets = new THREE.InstancedMesh(rivetGeo, brassMat, 8);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    dummy.position.set(Math.cos(a) * 0.455, 0.105, Math.sin(a) * 0.455);
    dummy.rotation.set(Math.PI / 2, -a, Math.PI / 2);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    rivets.setMatrixAt(i, dummy.matrix);
  }
  rivets.instanceMatrix.needsUpdate = true;
  root.add(rivets);

  // --- Curved LED Ticker Ring ---
  const ringBack = new THREE.Mesh(
    new THREE.CylinderGeometry(0.372, 0.372, 0.112, 16, 1, true),
    darkCoreMat
  );
  ringBack.position.set(0, 0.212, 0);
  root.add(ringBack);

  const tickerBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.39, 0.39, 0.102, 20, 1, true),
    ledRingMat
  );
  tickerBand.position.set(0, 0.212, 0);
  root.add(tickerBand);

  const upperRingTrim = new THREE.Mesh(
    new THREE.TorusGeometry(0.388, 0.011, 6, 20),
    steelMat
  );
  upperRingTrim.rotation.x = Math.PI / 2;
  upperRingTrim.position.set(0, 0.266, 0);
  root.add(upperRingTrim);

  // --- Rear anodized spine + instanced cooling slats + top crown ---
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.62, 0.14), anodizedMat);
  spine.position.set(0, 0.56, -0.22);
  spine.castShadow = true;
  spine.receiveShadow = true;
  root.add(spine);

  const slatGeo = new THREE.BoxGeometry(0.26, 0.016, 0.024);
  const slats = new THREE.InstancedMesh(slatGeo, steelMat, 6);
  for (let i = 0; i < 6; i++) {
    dummy.position.set(0, 0.34 + i * 0.085, -0.295);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    slats.setMatrixAt(i, dummy.matrix);
  }
  slats.instanceMatrix.needsUpdate = true;
  root.add(slats);

  const crownGroup = new THREE.Group();
  root.add(crownGroup);
  const topCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.30, 0.34, 0.072, 16),
    anodizedMat
  );
  topCap.position.set(0, 0.896, 0);
  topCap.castShadow = true;
  crownGroup.add(topCap);

  const finialRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.14, 0.012, 6, 16),
    brassMat
  );
  finialRing.rotation.x = Math.PI / 2;
  finialRing.position.set(0, 0.942, 0);
  crownGroup.add(finialRing);

  // --- Internal dark mounting deck + Brass Order-Book Gearwheels ---
  const innerPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.52, 0.036),
    darkCoreMat
  );
  innerPlate.position.set(0.02, 0.56, -0.10);
  root.add(innerPlate);

  const gearLarge = new THREE.Mesh(makeSpurGearGeo(0.105, 0.132, 12, 0.038), brassMat);
  gearLarge.position.set(0.04, 0.48, -0.02);
  gearLarge.castShadow = true;
  root.add(gearLarge);

  const gearMid = new THREE.Mesh(makeSpurGearGeo(0.074, 0.098, 9, 0.038), brassMat);
  gearMid.position.set(0.16, 0.65, 0.01);
  gearMid.castShadow = true;
  root.add(gearMid);

  const gearSmall = new THREE.Mesh(makeSpurGearGeo(0.052, 0.072, 7, 0.036), steelMat);
  gearSmall.position.set(0.205, 0.405, 0.03);
  gearSmall.castShadow = true;
  root.add(gearSmall);

  const axleGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.11, 8);
  for (const [gx, gy, gz] of [
    [0.04, 0.48, -0.04],
    [0.16, 0.65, -0.01],
    [0.205, 0.405, 0.01],
  ] as const) {
    const ax = new THREE.Mesh(axleGeo, steelMat);
    ax.rotation.x = Math.PI / 2;
    ax.position.set(gx, gy, gz);
    root.add(ax);
  }

  // --- Sliced Glass Casing ---
  const clippedShellGroup = new THREE.Group();
  root.add(clippedShellGroup);

  const glassWall = new THREE.Mesh(
    new THREE.CylinderGeometry(0.328, 0.328, 0.59, 18, 1, true),
    glassShellMat
  );
  glassWall.position.set(0, 0.562, 0);
  clippedShellGroup.add(glassWall);

  const glassMidRib = new THREE.Mesh(
    new THREE.TorusGeometry(0.33, 0.008, 6, 18),
    glassRingMat
  );
  glassMidRib.rotation.x = Math.PI / 2;
  glassMidRib.position.set(0, 0.56, 0);
  clippedShellGroup.add(glassMidRib);

  // Brass rim edge markers tracking the cross-section plane
  const sliceRimGroup = new THREE.Group();
  const rimFront = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.58, 0.014), brassMat);
  rimFront.position.set(0, 0.562, 0.322);
  const rimBack = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.58, 0.014), brassMat);
  rimBack.position.set(0, 0.562, -0.322);
  sliceRimGroup.add(rimFront, rimBack);
  sliceRimGroup.visible = false;
  root.add(sliceRimGroup);

  // --- Dynamic Sparkline Screen mounted front-left outside glassWall/glassMidRib radius ---
  const screenStanchion = new THREE.Mesh(
    new THREE.BoxGeometry(0.055, 0.24, 0.048),
    anodizedMat
  );
  screenStanchion.position.set(-0.34, 0.26, 0.29);
  screenStanchion.rotation.set(0.24, 0, 0.14);
  screenStanchion.castShadow = true;
  root.add(screenStanchion);

  const screenMount = new THREE.Group();
  screenMount.position.set(-0.37, 0.50, 0.36);
  screenMount.rotation.set(-0.08, 0.14, 0);
  root.add(screenMount);

  const bezel = new THREE.Mesh(makeBevelBox(0.40, 0.31, 0.036, 0.024, 0.008), anodizedMat);
  bezel.castShadow = true;
  screenMount.add(bezel);

  const screenPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.26), screenMat);
  screenPlane.position.set(0, 0, 0.0195);
  screenMount.add(screenPlane);

  // --- Animated Market Barometer Columns (InstancedMesh) on right terrace ---
  const BAR_COUNT = 10;
  const barGeo = new THREE.BoxGeometry(0.032, 1, 0.032);
  barGeo.translate(0, 0.5, 0);
  const barometerBars = new THREE.InstancedMesh(barGeo, barMat, BAR_COUNT);
  barometerBars.castShadow = true;
  barometerBars.receiveShadow = true;
  root.add(barometerBars);

  const baseBarHeights = new Float32Array(BAR_COUNT);
  const barCoords: [number, number][] = [];
  for (let i = 0; i < BAR_COUNT; i++) {
    const t = i / (BAR_COUNT - 1);
    barCoords.push([lerp(0.02, 0.37, t), lerp(0.32, 0.13, t * t)]);
    baseBarHeights[i] = 0.10 + rng() * 0.22;
  }

  // Subtle brass guide rods shown only in exploded cutaway mode
  const guideGroup = new THREE.Group();
  guideGroup.visible = false;
  const gMat = new THREE.MeshBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.45,
  });
  for (const gy of [0.34, 0.78] as const) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.32, 6), gMat);
    rod.rotation.z = Math.PI / 2;
    rod.position.set(0.42, gy, 0);
    guideGroup.add(rod);
  }
  root.add(guideGroup);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(0.04, 0.50, 0.06);
  root.add(focusAnchor);

  // Prop texture caching guard (zero per-frame canvas redraws!)
  let lastPropKey = "";
  const cachedAccent = new THREE.Color("#10b981");
  let tickerTex: THREE.CanvasTexture | null = null;
  let hiBarIdx = BAR_COUNT - 1;

  const applyProps = (state: MacroRigUpdateState) => {
    const accent = safeHex(state.accentColor, "#10b981");
    const spec = {
      propTitle: state.propTitle || "MARKET INDEX",
      propMetric: state.propMetric || "+14.2%",
      propSublabel: state.propSublabel || "ORDER FLOW",
      propVariant: state.propVariant,
      propItems: state.propItems,
      accentColor: accent,
      seed,
    };
    const key = buildPropCacheKey("stock_ticker_tower", spec);
    if (key === lastPropKey) {
      return;
    }
    lastPropKey = key;
    cachedAccent.set(accent);

    const screenTex = getCachedPropTexture(
      `ticker_screen|${key}`,
      384,
      288,
      (ctx, w, h) => drawDynamicTickerCanvas(ctx, w, h, spec)
    );
    screenMat.map = screenTex;
    screenMat.emissiveMap = screenTex;
    screenMat.needsUpdate = true;

    const title = cleanPropText(spec.propTitle, 16).toUpperCase();
    const metric = cleanPropText(spec.propMetric, 12).toUpperCase();
    const sublabel = cleanPropText(spec.propSublabel, 18).toUpperCase();
    const itemsSummary = (spec.propItems ?? [])
      .slice(0, 3)
      .map((it) => `${cleanPropText(it.label, 10)} ${cleanPropText(it.value, 8)}`)
      .join(" | ")
      .toUpperCase();

    tickerTex = getCachedPropTexture(
      `ticker_band|${key}`,
      512,
      96,
      (ctx, w, h) => drawTickerBand(ctx, w, h, title, metric, sublabel, accent, itemsSummary),
      { repeat: [2, 1] }
    );
    ledRingMat.map = tickerTex;
    ledRingMat.emissiveMap = tickerTex;
    ledRingMat.needsUpdate = true;

    // Derive barometer heights & colors from propItems / propRatio
    const ratio = clamp(
      state.propRatio ?? deriveRatioFromItems(state.propItems, state.propMetric, 0.72),
      0.12,
      0.96
    );
    const items = state.propItems ?? [];
    const hiIdx = items.findIndex((it) => it.highlight);
    hiBarIdx = hiIdx >= 0 ? Math.min(BAR_COUNT - 1, Math.round((hiIdx / Math.max(1, items.length)) * BAR_COUNT)) : BAR_COUNT - 2;

    const color = new THREE.Color();
    for (let i = 0; i < BAR_COUNT; i++) {
      const f = i / (BAR_COUNT - 1);
      if (items.length >= 2) {
        const mapped = items[i % items.length];
        const m = String(mapped.value ?? "").replace(/,/g, "").match(/\d+(?:\.\d+)?/);
        const v = m ? clamp(Number.parseFloat(m[0]) / 100, 0.18, 1.0) : 0.35 + f * ratio;
        baseBarHeights[i] = 0.08 + v * 0.24;
      } else {
        baseBarHeights[i] = 0.07 + (0.28 + 0.72 * ratio * Math.sin(f * Math.PI * 0.78 + 0.3)) * 0.24;
      }
      if (i === hiBarIdx) {
        color.copy(cachedAccent);
      } else if (i % 3 === 1) {
        color.set("#ef4444");
      } else if (i % 2 === 0) {
        color.set("#10b981");
      } else {
        color.set("#38bdf8");
      }
      barometerBars.setColorAt(i, color);
    }
    if (barometerBars.instanceColor) {
      barometerBars.instanceColor.needsUpdate = true;
    }
  };

  const update = (state: MacroRigUpdateState) => {
    applyProps(state);

    const { time, beat, xray, payoff, cutawayStyle = "cross_section" } = state;
    const xk = clamp(xray);
    const openAmt = beat === "establishing" ? 0 : easeIO(clamp(xk * 1.15));

    if (cutawayStyle === "exploded") {
      glassShellMat.opacity = 0.44;
      glassRingMat.opacity = 0.56;
      localClipPlane.constant = 1.0;
      clippedShellGroup.position.set(lerp(0, 0.30, openAmt), 0, 0);
      crownGroup.position.set(0, lerp(0, 0.14, openAmt), 0);
      guideGroup.visible = openAmt > 0.08;
      sliceRimGroup.visible = false;
    } else if (cutawayStyle === "xray_shell") {
      glassShellMat.opacity = lerp(0.46, 0.18, openAmt);
      glassRingMat.opacity = lerp(0.56, 0.20, openAmt);
      localClipPlane.constant = 1.0;
      clippedShellGroup.position.set(0, 0, 0);
      crownGroup.position.set(0, 0, 0);
      guideGroup.visible = false;
      sliceRimGroup.visible = false;
    } else {
      glassShellMat.opacity = 0.42;
      glassRingMat.opacity = 0.55;
      const sliceX = lerp(0.42, -0.06, openAmt);
      localClipPlane.constant = sliceX;
      clippedShellGroup.position.set(0, 0, 0);
      crownGroup.position.set(0, 0, 0);
      guideGroup.visible = false;
      sliceRimGroup.visible = openAmt > 0.08 && Math.abs(sliceX) < 0.315;
      if (sliceRimGroup.visible) {
        const zHit = Math.sqrt(Math.max(0.01, 0.328 * 0.328 - sliceX * sliceX));
        rimFront.position.z = zHit;
        rimBack.position.z = -zHit;
        sliceRimGroup.position.set(sliceX, 0, 0);
      }
    }

    root.updateWorldMatrix(true, false);
    normalMatrix.getNormalMatrix(root.matrixWorld);
    worldClipPlane.copy(localClipPlane).applyMatrix4(root.matrixWorld, normalMatrix);

    // Meshing brass gear train rotation
    const gearAngle = time * (beat === "aftermath" ? 0.55 : 1.05);
    gearLarge.rotation.z = gearAngle;
    gearMid.rotation.z = -gearAngle * (12 / 9) + 0.18;
    gearSmall.rotation.z = -gearAngle * (12 / 7) + 0.08;

    // Gentle scrolling LED ticker band
    if (tickerTex) {
      tickerTex.offset.x = (time * 0.12) % 1;
    }

    // Animated rising/falling barometer columns seated atop plinth terrace (y = 0.15)
    const boost = 1 + clamp(payoff) * 0.32;
    for (let i = 0; i < BAR_COUNT; i++) {
      const wave = Math.sin(time * 2.2 + i * 0.7) * 0.032;
      const h = clamp(baseBarHeights[i] * (i === hiBarIdx ? boost : 1) + wave, 0.04, 0.38);
      dummy.position.set(barCoords[i][0], 0.15, barCoords[i][1]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, h, 1);
      dummy.updateMatrix();
      barometerBars.setMatrixAt(i, dummy.matrix);
    }
    barometerBars.instanceMatrix.needsUpdate = true;
  };

  return {
    id: "stock_ticker_tower",
    root,
    focusAnchor,
    heroHeight: 0.50,
    setProps: applyProps,
    update,
  };
}
