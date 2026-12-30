import * as THREE from "three";
import type { MacroRigHandle, MacroRigUpdateState } from "../macroRigs";
import {
  buildPropCacheKey,
  cleanPropText,
  deriveRatioFromItems,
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

function safeAccent(raw: string | undefined, fallback = "#FFE14D"): string {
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

function makeSlateMaps(seed: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const map = createCanvasTex(512, 512, (ctx, w, h) => {
    const rng = mulberry32(seed);
    ctx.fillStyle = "#202630";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4500; i++) {
      ctx.fillStyle =
        rng() < 0.5 ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.065)";
      const s = 1 + rng() * 2;
      ctx.fillRect(rng() * w, rng() * h, s, s);
    }
    // Faint mineral veins
    ctx.strokeStyle = "rgba(180,196,214,0.08)";
    ctx.lineWidth = 2;
    for (let v = 0; v < 7; v++) {
      let vx = rng() * w;
      let vy = rng() * h;
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      for (let s = 0; s < 5; s++) {
        vx += (rng() - 0.5) * 140;
        vy += (rng() - 0.3) * 110;
        ctx.lineTo(vx, vy);
      }
      ctx.stroke();
    }
  });
  const bumpMap = createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed + 11);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 4500; i++) {
        const v = rng() < 0.5 ? 108 : 148;
        ctx.fillStyle = `rgba(${v},${v},${v},0.42)`;
        const s = 1 + rng() * 2;
        ctx.fillRect(rng() * w, rng() * h, s, s);
      }
    },
    false
  );
  return { map, bumpMap };
}

function makeBrushedBrassMaps(seed: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const map = createCanvasTex(512, 512, (ctx, w, h) => {
    const rng = mulberry32(seed);
    ctx.fillStyle = "#cfa042";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 480; i++) {
      ctx.fillStyle =
        rng() < 0.5 ? "rgba(255,244,200,0.06)" : "rgba(70,48,12,0.07)";
      ctx.fillRect(0, rng() * h, w, 1.3);
    }
  });
  const bumpMap = createCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const rng = mulberry32(seed + 23);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 480; i++) {
        const v = rng() < 0.5 ? 112 : 146;
        ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
        ctx.fillRect(0, rng() * h, w, 1.2);
      }
    },
    false
  );
  return { map, bumpMap };
}

function getCachedGaugeArcTex(leftPct: number, accent: string): THREE.CanvasTexture {
  const lInt = Math.round(clamp(leftPct, 0.12, 0.88) * 100);
  const rInt = 100 - lInt;
  const key = `scale_gauge|${lInt}|${rInt}|${accent}`;
  return getCachedPropTexture(key, 512, 256, (ctx, w, h) => {
    ctx.fillStyle = "#161b23";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#d9a646";
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, w - 16, h - 16);

    const cx = w / 2;
    const cy = 22;
    const r = 185;
    const bias = (rInt - lInt) / 100; // >0 right heavier, <0 left heavier
    for (let i = -8; i <= 8; i++) {
      const a = Math.PI / 2 + i * 0.085;
      const major = i % 2 === 0;
      const r0 = major ? r - 30 : r - 18;
      const isBiasSide =
        Math.abs(bias) >= 0.05 &&
        ((bias > 0 && i >= 2) || (bias < 0 && i <= -2));
      ctx.strokeStyle = isBiasSide ? accent : i === 0 ? "#ffffff" : "#9aa8bc";
      ctx.lineWidth = major ? 5 : 2.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.stroke();
    }

    ctx.font = "900 32px monospace";
    ctx.textAlign = "left";
    ctx.fillStyle = lInt > rInt ? accent : "#cbd5e1";
    ctx.fillText(`${lInt}%`, 26, h - 24);
    ctx.textAlign = "right";
    ctx.fillStyle = rInt > lInt ? accent : "#cbd5e1";
    ctx.fillText(`${rInt}%`, w - 26, h - 24);
    ctx.textAlign = "left";
  });
}

function getCachedCoinFaceMap(glyph: string): THREE.CanvasTexture {
  return getCachedPropTexture(`scale_coin_face|${glyph}`, 256, 256, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const gr = ctx.createRadialGradient(cx * 0.85, cy * 0.78, 10, cx, cy, 128);
    gr.addColorStop(0, "#ffe896");
    gr.addColorStop(0.58, "#d9a53b");
    gr.addColorStop(1, "#946519");
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#f9e09d";
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, 108, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#4d3209";
    ctx.font = `800 ${glyph.length > 1 ? 86 : 132}px 'Anton', 'Space Grotesk', system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph, cx, cy + 8);
  });
}

function getCachedCoinFaceBump(glyph: string): THREE.CanvasTexture {
  return getCachedPropTexture(
    `scale_coin_bump|${glyph}`,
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

function createHorizontalCoilGeometry(
  radius: number,
  length: number,
  turns: number,
  wireR: number
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = Math.max(24, turns * 10);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(t * length, Math.cos(a) * radius, Math.sin(a) * radius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, steps, wireR, 7, false);
}

export function buildMoneyFlowScaleRig(seed = 101): MacroRigHandle {
  const root = new THREE.Group();
  root.name = "money_flow_scale";

  const slate = makeSlateMaps(seed + 50);
  const brass = makeBrushedBrassMaps(seed + 61);
  let leftPct = 0.30;
  let currentSlotKey = "";
  const gaugeTex = getCachedGaugeArcTex(leftPct, "#FFE14D");
  const coinEdgeBump = makeCoinEdgeBump();
  const coinFaceTex = getCachedCoinFaceMap("$");
  const coinFaceBumpTex = getCachedCoinFaceBump("$");

  let lastPropTitle: string | undefined;
  let lastPropMetric: string | undefined;
  let lastCalloutMetric: string | undefined;
  let lastPropSublabel: string | undefined;
  let lastAccentColor: string | undefined;
  let lastPropRatio: number | undefined;
  let lastPropItems: MacroRigUpdateState["propItems"];

  // Front clipping plane reveals hidden counterweight + bias spring inside stepped slate base
  const localClipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0.36);
  const worldClipPlane = localClipPlane.clone();
  const normalMatrix = new THREE.Matrix3();

  const clippedSlateMat = new THREE.MeshStandardMaterial({
    map: slate.map,
    bumpMap: slate.bumpMap,
    bumpScale: 0.012,
    metalness: 0.18,
    roughness: 0.56,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
    clipShadows: true,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  const slateColumnMat = new THREE.MeshStandardMaterial({
    map: slate.map,
    bumpMap: slate.bumpMap,
    bumpScale: 0.01,
    metalness: 0.22,
    roughness: 0.52,
  });

  // HERO FOCAL MATERIAL: Dark antique merchant brass
  const brassMat = new THREE.MeshPhysicalMaterial({
    map: brass.map,
    bumpMap: brass.bumpMap,
    bumpScale: 0.008,
    metalness: 0.92,
    roughness: 0.24,
    clearcoat: 0.45,
    clearcoatRoughness: 0.22,
  });

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x707d91,
    metalness: 0.86,
    roughness: 0.32,
  });

  const coinFaceMat = new THREE.MeshStandardMaterial({
    map: coinFaceTex,
    bumpMap: coinFaceBumpTex,
    bumpScale: 0.012,
    metalness: 0.92,
    roughness: 0.22,
  });
  const coinEdgeMat = new THREE.MeshStandardMaterial({
    color: 0xd69f38,
    bumpMap: coinEdgeBump,
    bumpScale: 0.014,
    metalness: 0.92,
    roughness: 0.28,
  });
  const coinMats = [coinEdgeMat, coinFaceMat, coinFaceMat];
  // Radius 0.082 / thickness 0.019 keeps even 10 stacked coins strictly clear of the 3 hanger rods!
  const coinGeo = new THREE.CylinderGeometry(0.082, 0.082, 0.019, 24);

  // --- Stepped dark slate pedestal (max outer radius 0.31u seated strictly at y = 0!) ---
  const baseShellGroup = new THREE.Group();
  root.add(baseShellGroup);

  const step1 = new THREE.Mesh(
    new THREE.CylinderGeometry(0.31, 0.33, 0.095, 36),
    clippedSlateMat
  );
  step1.position.set(0, 0.0475, 0);
  step1.castShadow = true;
  step1.receiveShadow = true;
  baseShellGroup.add(step1);

  const step2 = new THREE.Mesh(
    new THREE.CylinderGeometry(0.245, 0.275, 0.085, 36),
    clippedSlateMat
  );
  step2.position.set(0, 0.135, 0);
  step2.castShadow = true;
  step2.receiveShadow = true;
  baseShellGroup.add(step2);

  // Brass inlay collar ring between slate tiers
  const inlayRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.275, 0.009, 8, 40),
    brassMat
  );
  inlayRing.rotation.x = Math.PI / 2;
  inlayRing.position.set(0, 0.095, 0);
  baseShellGroup.add(inlayRing);

  // Central dark cavity backing plate inside pedestal (visible when clipped!)
  const cavityLiner = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.15, 0.02),
    new THREE.MeshStandardMaterial({ color: 0x0b0e14, roughness: 0.9 })
  );
  cavityLiner.position.set(0, 0.09, -0.055);
  root.add(cavityLiner);

  // Crisp machined brass cut-face rim frame tracking Z slice plane
  const sliceRimGroup = new THREE.Group();
  const rimTopBar = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.014, 0.014), brassMat);
  rimTopBar.position.set(0, 0.175, 0);
  const rimBotBar = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.012, 0.014), brassMat);
  rimBotBar.position.set(0, 0.008, 0);
  const rimPostL = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.17, 0.014), brassMat);
  rimPostL.position.set(-0.245, 0.09, 0);
  const rimPostR = rimPostL.clone();
  rimPostR.position.x = 0.245;
  sliceRimGroup.add(rimTopBar, rimBotBar, rimPostL, rimPostR);
  sliceRimGroup.visible = false;
  root.add(sliceRimGroup);

  // --- Hidden Internal Calibrated Bias Spring + Offset Brass Counterweight ---
  const internals = new THREE.Group();
  root.add(internals);

  const slideRail = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, 0.42, 10),
    steelMat
  );
  slideRail.rotation.z = Math.PI / 2;
  slideRail.position.set(0, 0.092, 0.05);
  internals.add(slideRail);

  // Offset calibrated brass counterweight block creating dynamic ratio bias
  const biasWeight = new THREE.Mesh(
    createRoundedBoxGeometry(0.145, 0.096, 0.11, 0.016, 0.006),
    brassMat
  );
  biasWeight.position.set(0.04, 0.092, 0.05);
  biasWeight.castShadow = true;
  internals.add(biasWeight);

  // Coiled helical brass bias spring pulling left side of counterweight
  const biasSpringRestLen = 0.13;
  const biasSpring = new THREE.Mesh(
    createHorizontalCoilGeometry(0.032, biasSpringRestLen, 7, 0.0055),
    steelMat
  );
  biasSpring.position.set(-0.20, 0.092, 0.05);
  internals.add(biasSpring);

  // --- Tapered central brass & slate column rising cleanly to fulcrum at y = 0.86u ---
  const column = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056, 0.088, 0.64, 28),
    slateColumnMat
  );
  column.position.set(0, 0.495, 0);
  column.castShadow = true;
  column.receiveShadow = true;
  root.add(column);

  // Brass fulcrum yoke & collar bands
  const lowerCollar = new THREE.Mesh(new THREE.TorusGeometry(0.084, 0.016, 10, 28), brassMat);
  lowerCollar.rotation.x = Math.PI / 2;
  lowerCollar.position.set(0, 0.185, 0);
  root.add(lowerCollar);

  const upperYoke = new THREE.Mesh(
    createRoundedBoxGeometry(0.13, 0.09, 0.10, 0.018, 0.008),
    brassMat
  );
  upperYoke.position.set(0, 0.835, 0);
  upperYoke.castShadow = true;
  root.add(upperYoke);

  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.12, 16), brassMat);
  finial.position.set(0, 0.94, 0);
  root.add(finial);

  // Calibrated front brass degree gauge plate mounted on column behind swinging needle
  const gaugePlateMat = new THREE.MeshStandardMaterial({
    map: gaugeTex,
    roughness: 0.36,
    metalness: 0.45,
  });
  const gaugePlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.125, 0.016),
    gaugePlateMat
  );
  gaugePlate.position.set(0, 0.66, 0.068);
  root.add(gaugePlate);

  // --- Pivoting Merchant Balance Cross-Beam (total width w/ pans = 1.40u!) ---
  const beamPivot = new THREE.Group();
  beamPivot.position.set(0, 0.86, 0);
  root.add(beamPivot);

  const beam = new THREE.Mesh(
    createRoundedBoxGeometry(1.04, 0.048, 0.062, 0.016, 0.008),
    brassMat
  );
  beam.castShadow = true;
  beamPivot.add(beam);

  const pivotHub = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.09, 20), brassMat);
  pivotHub.rotation.x = Math.PI / 2;
  beamPivot.add(pivotHub);

  // Slender downward pointer needle reading against the calibrated gauge plate
  const needle = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.24, 10), brassMat);
  needle.rotation.z = Math.PI;
  needle.position.set(0, -0.12, 0.082);
  beamPivot.add(needle);

  // --- Suspended Left & Right Brass Dish Pans (max 10 coins per pan clearing rods!) ---
  const panProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.165, 0.008),
    new THREE.Vector2(0.215, 0.042),
    new THREE.Vector2(0.205, 0.046),
    new THREE.Vector2(0.155, 0.018),
    new THREE.Vector2(0.0, 0.012),
  ];
  const panGeo = new THREE.LatheGeometry(panProfile, 32);

  const hookOffsetX = 0.50;
  const suspendLen = 0.44;
  const MAX_PAN_COINS = 10;

  const leftPanGroup = new THREE.Group();
  const rightPanGroup = new THREE.Group();
  leftPanGroup.position.set(-hookOffsetX, 0, 0);
  rightPanGroup.position.set(hookOffsetX, 0, 0);
  beamPivot.add(leftPanGroup, rightPanGroup);

  const buildPanAssembly = (parent: THREE.Group, initialCount: number, rngSeed: number): THREE.InstancedMesh => {
    const pan = new THREE.Mesh(panGeo, brassMat);
    pan.position.y = -suspendLen;
    pan.castShadow = true;
    pan.receiveShadow = true;
    parent.add(pan);

    const hookEye = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 8, 16), brassMat);
    hookEye.position.set(0, -0.024, 0);
    parent.add(hookEye);

    // 3 taut suspension rods anchored at r=0.195 so all 10 stacked coins clear them cleanly
    const topPt = new THREE.Vector3(0, -0.025, 0);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
      const botPt = new THREE.Vector3(
        Math.cos(a) * 0.195,
        -suspendLen + 0.036,
        Math.sin(a) * 0.195
      );
      const dir = new THREE.Vector3().subVectors(botPt, topPt);
      const len = dir.length();
      const rod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0048, 0.0048, len, 6),
        brassMat
      );
      rod.position.copy(topPt).addScaledVector(dir, 0.5);
      rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      parent.add(rod);
    }

    const rng = mulberry32(rngSeed);
    const stack = new THREE.InstancedMesh(coinGeo, coinMats, MAX_PAN_COINS);
    const stackDummy = new THREE.Object3D();
    for (let i = 0; i < MAX_PAN_COINS; i++) {
      stackDummy.position.set(
        (rng() - 0.5) * 0.012,
        -suspendLen + 0.022 + i * 0.020,
        (rng() - 0.5) * 0.012
      );
      stackDummy.rotation.set(0, rng() * Math.PI * 2, 0);
      stackDummy.scale.setScalar(1);
      stackDummy.updateMatrix();
      stack.setMatrixAt(i, stackDummy.matrix);
    }
    stack.count = clamp(initialCount, 1, MAX_PAN_COINS);
    stack.instanceMatrix.needsUpdate = true;
    stack.castShadow = true;
    stack.receiveShadow = true;
    parent.add(stack);
    return stack;
  };

  // Initial dynamic coin stacks updated via setProps()
  const leftCoinStack = buildPanAssembly(leftPanGroup, 3, seed + 81);
  const rightCoinStack = buildPanAssembly(rightPanGroup, 7, seed + 92);

  // --- 14 Individual Physical Ridged 3D Coins Arcing Left -> Right (InstancedMesh!) ---
  const arcCoinCount = 14;
  const arcingCoins = new THREE.InstancedMesh(coinGeo, coinMats, arcCoinCount);
  arcingCoins.castShadow = true;
  root.add(arcingCoins);

  const dummy = new THREE.Object3D();
  const startWorld = new THREE.Vector3();
  const endWorld = new THREE.Vector3();

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(0, 0.58, 0);
  root.add(focusAnchor);

  const setProps = (state: MacroRigUpdateState) => {
    lastPropTitle = state.propTitle;
    lastPropMetric = state.propMetric;
    lastCalloutMetric = state.calloutMetric;
    lastPropSublabel = state.propSublabel;
    lastAccentColor = state.accentColor;
    lastPropRatio = state.propRatio;
    lastPropItems = state.propItems;

    const accent = safeAccent(state.accentColor, "#FFE14D");
    const metric = state.propMetric ?? state.calloutMetric;
    leftPct = clamp(
      state.propRatio ?? deriveRatioFromItems(state.propItems, metric, 0.30),
      0.12,
      0.88
    );

    const nextSpec: DynamicPropSpec = {
      propTitle: state.propTitle,
      propMetric: metric,
      propSublabel: state.propSublabel,
      propItems: state.propItems,
      accentColor: accent,
      seed,
    };
    const slotKey = `${buildPropCacheKey("scale_slot", nextSpec)}|${leftPct.toFixed(3)}`;
    if (slotKey === currentSlotKey) {
      return;
    }
    currentSlotKey = slotKey;

    const leftCoins = clamp(Math.round(leftPct * MAX_PAN_COINS), 1, MAX_PAN_COINS - 1);
    const rightCoins = clamp(MAX_PAN_COINS - leftCoins, 1, MAX_PAN_COINS - 1);
    leftCoinStack.count = leftCoins;
    rightCoinStack.count = rightCoins;

    gaugePlateMat.map = getCachedGaugeArcTex(leftPct, accent);
    const glyph = resolveCoinGlyph(nextSpec);
    coinFaceMat.map = getCachedCoinFaceMap(glyph);
    coinFaceMat.bumpMap = getCachedCoinFaceBump(glyph);
  };

  const update = (state: MacroRigUpdateState) => {
    const {
      time,
      localProgress,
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
      state.propRatio !== lastPropRatio ||
      state.propItems !== lastPropItems
    ) {
      setProps(state);
    }

    const xk = clamp(xray);
    const openAmt = beat === "establishing" ? 0 : easeIO(clamp(xk * 1.15));

    // Cutaway modes for stepped slate pedestal base
    if (cutawayStyle === "exploded") {
      clippedSlateMat.transparent = false;
      clippedSlateMat.opacity = 1;
      clippedSlateMat.depthWrite = true;
      localClipPlane.constant = 0.5;
      baseShellGroup.position.set(0, 0, lerp(0, 0.24, openAmt));
      sliceRimGroup.visible = false;
    } else if (cutawayStyle === "xray_shell") {
      clippedSlateMat.transparent = true;
      clippedSlateMat.opacity = lerp(1.0, 0.26, openAmt);
      clippedSlateMat.depthWrite = openAmt < 0.3;
      localClipPlane.constant = 0.5;
      baseShellGroup.position.set(0, 0, 0);
      sliceRimGroup.visible = false;
    } else {
      clippedSlateMat.transparent = false;
      clippedSlateMat.opacity = 1;
      clippedSlateMat.depthWrite = true;
      const sliceZ = lerp(0.36, -0.02, openAmt);
      localClipPlane.constant = sliceZ;
      baseShellGroup.position.set(0, 0, 0);
      sliceRimGroup.visible = openAmt > 0.06;
      sliceRimGroup.position.set(0, 0, Math.max(0.0, sliceZ));
    }

    // Transform clipping plane to world space every frame
    root.updateWorldMatrix(true, false);
    normalMatrix.getNormalMatrix(root.matrixWorld);
    worldClipPlane.copy(localClipPlane).applyMatrix4(root.matrixWorld, normalMatrix);

    // Smooth spring-damped merchant balance tilt proportional to actual left/right ratio
    const rightBias = 1 - leftPct - leftPct; // +0.40 at 30/70, 0.00 at 50/50, -0.70 at 85/15
    const targetTilt = clamp(-rightBias * 0.50, -0.28, 0.28);
    let tilt = targetTilt * 0.18;
    if (beat === "establishing") {
      tilt = targetTilt * 0.18 + Math.sin(time * 2.1) * 0.018;
    } else {
      const u = clamp(beat === "xray" ? Math.max(xk * 0.9, localProgress) : 0.65 + localProgress * 0.35);
      // Deterministic underdamped harmonic step settle (~2 realistic overshoots)
      const damped = 1 - Math.exp(-4.2 * u) * Math.cos(10.5 * u);
      tilt = lerp(targetTilt * 0.18, targetTilt, clamp(damped, -0.15, 1.16)) + Math.sin(time * 2.0) * 0.008;
    }

    beamPivot.rotation.z = tilt;
    // Keep suspended trays strictly level under gravity!
    leftPanGroup.rotation.z = -tilt;
    rightPanGroup.rotation.z = -tilt;

    // Hidden counterweight shifts proportionally to actual tilt + stretches/compresses helical spring
    const biasShift = clamp((-tilt / 0.28) * 0.095, -0.085, 0.105);
    biasWeight.position.x = biasShift;
    const springLen = (biasShift - 0.0725) - (-0.20);
    biasSpring.scale.x = clamp(springLen / biasSpringRestLen, 0.35, 1.85);

    // Launch & land cleanly above the beam/hook eyes (flowing toward the heavier pan!)
    const flowLeftToRight = rightBias >= 0;
    const startX = flowLeftToRight ? -hookOffsetX : hookOffsetX;
    const endX = flowLeftToRight ? hookOffsetX : -hookOffsetX;
    const startOffset = flowLeftToRight ? 0.02 : -0.02;
    startWorld.set(
      startX * Math.cos(tilt) + startOffset,
      0.86 + startX * Math.sin(tilt) + 0.08,
      0
    );
    endWorld.set(
      endX * Math.cos(tilt) - startOffset,
      0.86 + endX * Math.sin(tilt) + 0.08,
      0
    );

    // Individual rigid coins pour in evenly phase-spaced parabolic ballistic arcs
    const activeCount = Math.abs(rightBias) < 0.04 ? 2 : beat === "establishing" ? 3 : 5;
    const arcSpeed = 0.56;
    const apexBoost = 0.25;
    for (let i = 0; i < arcCoinCount; i++) {
      if (i >= activeCount) {
        dummy.position.set(0, -10, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        arcingCoins.setMatrixAt(i, dummy.matrix);
        continue;
      }

      const p = (time * arcSpeed + i / activeCount) % 1;
      const laneZ = (i % 2 === 0 ? 1 : -1) * 0.036;
      const staggerX = Math.sin(p * Math.PI * 2 + i * 1.7) * 0.006;

      const px = lerp(startWorld.x, endWorld.x, p) + staggerX;
      // True parabolic trajectory y(p) = linear(y0, y1, p) + 4*h*p*(1-p) clearing beam & finial
      const py = lerp(startWorld.y, endWorld.y, p) + 4 * apexBoost * p * (1 - p);
      // Forward Z lane clearance + alternating stagger so coins never clip hanger bars or each other
      const pz = 0.08 + (laneZ + 0.055) * Math.sin(p * Math.PI);

      dummy.position.set(px, py, pz);
      dummy.rotation.set(
        p * Math.PI * 2.6 + i * 0.75,
        time * 1.2 + i * 1.15,
        p * Math.PI * 1.8 + (i % 2 === 0 ? 0.22 : -0.22)
      );
      const scalePop = p < 0.08 ? p / 0.08 : p > 0.90 ? (1 - p) / 0.10 : 1;
      dummy.scale.setScalar(clamp(scalePop * 0.88, 0.01, 0.88));
      dummy.updateMatrix();
      arcingCoins.setMatrixAt(i, dummy.matrix);
    }
    arcingCoins.instanceMatrix.needsUpdate = true;
  };

  return {
    id: "money_flow_scale",
    root,
    focusAnchor,
    heroHeight: 0.56,
    setProps,
    update,
  };
}
