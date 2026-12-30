import * as THREE from "three";
import type { MacroRigHandle, MacroRigUpdateState } from "../macroRigs";
import {
  buildPropCacheKey,
  drawDynamicDossierCanvas,
  drawDynamicNameplateCanvas,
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

function makeEccentricCamGeo(baseR: number, lobeR: number, depth: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const segs = 18;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const lobe = Math.pow(Math.max(0, Math.cos(a)), 3) * (lobeR - baseR);
    const r = baseR + lobe;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, 0, baseR * 0.34, 0, Math.PI * 2, true);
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

function makeCompactSpringGeo(
  radius: number,
  height: number,
  turns: number,
  wireR: number
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = Math.max(18, turns * 6);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, t * height, Math.sin(a) * radius));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), steps, wireR, 5, false);
}

function safeHex(raw: string | undefined, fallback: string): string {
  return raw && /^#[0-9A-Fa-f]{6}$/.test(raw) ? raw : fallback;
}

export function buildFilingLedgerPressRig(seed = 101): MacroRigHandle {
  const root = new THREE.Group();
  root.name = "filing_ledger_press";

  const rng = mulberry32(seed + 31);

  // Slices open the front +Z wall of the press head housing revealing the brass eccentric cam & stamping die
  const localClipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0.28);
  const worldClipPlane = localClipPlane.clone();
  const normalMatrix = new THREE.Matrix3();

  const ironBump = getCachedPropTexture(
    `filing_iron_bump|${seed}`,
    128,
    128,
    (ctx, w, h) => {
      const r = mulberry32(seed + 7);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) {
        const v = r() < 0.5 ? 102 : 154;
        ctx.fillStyle = `rgba(${v},${v},${v},0.42)`;
        ctx.fillRect(r() * w, r() * h, 2, 2);
      }
    },
    { srgb: false }
  );

  const leatherBump = getCachedPropTexture(
    `filing_leather_bump|${seed}`,
    128,
    128,
    (ctx, w, h) => {
      const r = mulberry32(seed + 23);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 700; i++) {
        const v = r() < 0.5 ? 114 : 146;
        ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
        ctx.fillRect(r() * w, r() * h, 3, 2);
      }
    },
    { srgb: false, repeat: [2, 2] }
  );

  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x1e222a,
    bumpMap: ironBump,
    bumpScale: 0.012,
    metalness: 0.72,
    roughness: 0.52,
  });

  const housingClipMat = new THREE.MeshStandardMaterial({
    color: 0x222730,
    bumpMap: ironBump,
    bumpScale: 0.012,
    metalness: 0.74,
    roughness: 0.48,
    side: THREE.DoubleSide,
    clippingPlanes: [worldClipPlane],
    clipShadows: true,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  // Focal clearcoat #1: brass cam, nameplate bezel, stamping die & ledger corner brackets
  const brassMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9a646,
    metalness: 0.94,
    roughness: 0.21,
    clearcoat: 0.52,
    clearcoatRoughness: 0.2,
  });

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x9aa6b8,
    metalness: 0.9,
    roughness: 0.24,
  });

  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x4b1d22,
    bumpMap: leatherBump,
    bumpScale: 0.01,
    roughness: 0.68,
    metalness: 0.06,
  });

  const paperEdgeMat = new THREE.MeshStandardMaterial({
    color: 0xf1eadb,
    roughness: 0.88,
    metalness: 0.02,
  });

  // Focal clearcoat #2: readable dynamic SEC/legal dossier sheet
  const dossierMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.66,
    metalness: 0.02,
    clearcoat: 0.14,
  });

  const nameplateMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    metalness: 0.78,
    roughness: 0.28,
  });

  const sealMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.42,
    metalness: 0.08,
  });

  // --- Heavy Cast-Iron Base Anvil flush on y = 0 ---
  const baseAnvil = new THREE.Mesh(
    makeBevelBox(1.12, 0.072, 0.76, 0.032, 0.012),
    ironMat
  );
  baseAnvil.position.set(0, 0.036, 0);
  baseAnvil.castShadow = true;
  baseAnvil.receiveShadow = true;
  root.add(baseAnvil);

  // Brass platen insert beneath ledger
  const platen = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.016, 0.56), brassMat);
  platen.position.set(0.02, 0.08, 0.06);
  platen.receiveShadow = true;
  root.add(platen);

  // 8 instanced brass anchor bolts along base perimeter
  const boltGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.018, 6);
  const bolts = new THREE.InstancedMesh(boltGeo, brassMat, 8);
  const dummy = new THREE.Object3D();
  const boltCoords: [number, number][] = [
    [-0.49, -0.31],
    [-0.17, -0.31],
    [0.17, -0.31],
    [0.49, -0.31],
    [-0.49, 0.31],
    [-0.17, 0.31],
    [0.17, 0.31],
    [0.49, 0.31],
  ];
  for (let i = 0; i < boltCoords.length; i++) {
    dummy.position.set(boltCoords[i][0], 0.076, boltCoords[i][1]);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    bolts.setMatrixAt(i, dummy.matrix);
  }
  bolts.instanceMatrix.needsUpdate = true;
  root.add(bolts);

  // --- Bound Leather Docket Ledger ---
  const ledgerGroup = new THREE.Group();
  ledgerGroup.position.set(0.02, 0.088, 0.065);
  root.add(ledgerGroup);

  const leatherCover = new THREE.Mesh(
    new THREE.BoxGeometry(0.74, 0.026, 0.52),
    leatherMat
  );
  leatherCover.position.set(0, 0.013, 0);
  leatherCover.castShadow = true;
  leatherCover.receiveShadow = true;
  ledgerGroup.add(leatherCover);

  // Gold-tooled spine bands along left spine edge
  for (let i = 0; i < 4; i++) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.098, 0.022), brassMat);
    band.position.set(-0.365, 0.056, -0.18 + i * 0.12);
    ledgerGroup.add(band);
  }

  // 4 stamped brass corner brackets
  for (const [cx, cz] of [
    [0.34, 0.23],
    [0.34, -0.23],
    [-0.34, 0.23],
    [-0.34, -0.23],
  ] as const) {
    const corner = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.032, 0.068), brassMat);
    corner.position.set(cx, 0.015, cz);
    ledgerGroup.add(corner);
  }

  // Stacked docket pages (InstancedMesh, 14 fanned parchment leaves)
  const PAGE_COUNT = 14;
  const pageGeo = new THREE.BoxGeometry(0.68, 0.0052, 0.48);
  const pages = new THREE.InstancedMesh(pageGeo, paperEdgeMat, PAGE_COUNT);
  for (let i = 0; i < PAGE_COUNT; i++) {
    dummy.position.set(
      (rng() - 0.5) * 0.008 + 0.006,
      0.029 + i * 0.0058,
      (rng() - 0.5) * 0.006
    );
    dummy.rotation.set(0, (rng() - 0.5) * 0.008, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    pages.setMatrixAt(i, dummy.matrix);
  }
  pages.instanceMatrix.needsUpdate = true;
  pages.castShadow = true;
  pages.receiveShadow = true;
  ledgerGroup.add(pages);

  // Readable top dynamic printed document sheet (SEC 10-K / legal dossier)
  const topSheet = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.46), dossierMat);
  topSheet.rotation.x = -Math.PI / 2;
  topSheet.position.set(0.006, 0.114, 0);
  topSheet.receiveShadow = true;
  ledgerGroup.add(topSheet);

  // Embossed red ink seal landing right beneath the stamping die on the highlighted clause
  const embossedSeal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.062, 0.066, 0.008, 16),
    sealMat
  );
  embossedSeal.position.set(0.06, 0.116, 0.08);
  embossedSeal.scale.set(0.01, 1, 0.01);
  ledgerGroup.add(embossedSeal);

  // --- Cast-Iron C-Frame Column & Arch ---
  const column = new THREE.Mesh(
    makeBevelBox(0.32, 0.68, 0.22, 0.028, 0.01),
    ironMat
  );
  column.position.set(-0.04, 0.412, -0.24);
  column.castShadow = true;
  column.receiveShadow = true;
  root.add(column);

  // Rear top structural bridge connecting column to ram housing
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.10, 0.30), ironMat);
  bridge.position.set(0.02, 0.77, -0.06);
  bridge.castShadow = true;
  root.add(bridge);

  // Side leverage handle arm + turned brass ball knob (kept compact inside safe box)
  const leverPivot = new THREE.Group();
  leverPivot.position.set(-0.20, 0.64, 0.06);
  root.add(leverPivot);

  const leverArm = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.32, 10), steelMat);
  leverArm.rotation.z = Math.PI / 2;
  leverArm.position.set(-0.15, 0, 0);
  leverArm.castShadow = true;
  leverPivot.add(leverArm);

  const leverKnob = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 10), brassMat);
  leverKnob.position.set(-0.31, 0, 0);
  leverKnob.castShadow = true;
  leverPivot.add(leverKnob);

  // --- Internal Brass Eccentric Cam, Guide Rods, Return Spring & Stamping Die ---
  const mechGroup = new THREE.Group();
  root.add(mechGroup);

  const camWheel = new THREE.Mesh(makeEccentricCamGeo(0.066, 0.102, 0.056), brassMat);
  camWheel.position.set(0.08, 0.64, 0.09);
  camWheel.castShadow = true;
  mechGroup.add(camWheel);

  const camAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.34, 10), steelMat);
  camAxle.rotation.z = Math.PI / 2;
  camAxle.position.set(-0.04, 0.64, 0.09);
  mechGroup.add(camAxle);

  // Twin vertical guide rods
  const guideRodGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.36, 8);
  for (const gx of [-0.04, 0.20] as const) {
    const rod = new THREE.Mesh(guideRodGeo, steelMat);
    rod.position.set(gx, 0.54, 0.11);
    mechGroup.add(rod);
  }

  // Plunging ram assembly + cam follower block + helical return spring
  const ramGroup = new THREE.Group();
  ramGroup.position.set(0.08, 0.44, 0.145);
  mechGroup.add(ramGroup);

  const ramShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.34, 12), steelMat);
  ramShaft.position.set(0, 0.15, 0);
  ramGroup.add(ramShaft);

  const camFollower = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.044, 0.10), brassMat);
  camFollower.position.set(0, 0.30, -0.028);
  ramGroup.add(camFollower);

  const dieCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.094, 0.048, 16), brassMat);
  dieCollar.position.set(0, -0.024, 0);
  dieCollar.castShadow = true;
  ramGroup.add(dieCollar);

  const inkFace = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.012, 16), sealMat);
  inkFace.position.set(0, -0.052, 0);
  ramGroup.add(inkFace);

  const returnSpring = new THREE.Mesh(
    makeCompactSpringGeo(0.036, 0.12, 4, 0.0055),
    steelMat
  );
  returnSpring.position.set(0.08, 0.44, 0.145);
  mechGroup.add(returnSpring);

  // --- Sliding Cutaway Press Head Housing (slices open +Z front wall!) ---
  const clippedShellGroup = new THREE.Group();
  root.add(clippedShellGroup);

  const headHousing = new THREE.Mesh(
    makeBevelBox(0.38, 0.31, 0.32, 0.028, 0.01),
    housingClipMat
  );
  headHousing.position.set(0.06, 0.65, 0.08);
  headHousing.castShadow = true;
  clippedShellGroup.add(headHousing);

  // Intact upper brow beam + brass archival nameplate mounted solidly above cutaway window
  const nameplateGroup = new THREE.Group();
  root.add(nameplateGroup);
  const browBeam = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.11, 0.18), ironMat);
  browBeam.position.set(0.06, 0.85, -0.02);
  browBeam.castShadow = true;
  nameplateGroup.add(browBeam);
  const nameplate = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.086, 0.016), nameplateMat);
  nameplate.position.set(0.06, 0.85, 0.076);
  nameplateGroup.add(nameplate);

  // Brass cross-section trim frame tracking the slice plane
  const sliceRimGroup = new THREE.Group();
  const rimTop = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.014, 0.014), brassMat);
  rimTop.position.set(0.06, 0.80, 0);
  const rimL = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.31, 0.014), brassMat);
  rimL.position.set(-0.128, 0.65, 0);
  const rimR = rimL.clone();
  rimR.position.x = 0.248;
  sliceRimGroup.add(rimTop, rimL, rimR);
  sliceRimGroup.visible = false;
  root.add(sliceRimGroup);

  const focusAnchor = new THREE.Object3D();
  focusAnchor.position.set(0.04, 0.44, 0.06);
  root.add(focusAnchor);

  // Prop texture caching guard (zero per-frame canvas redraws!)
  let lastPropKey = "";

  const applyProps = (state: MacroRigUpdateState) => {
    const accent = safeHex(state.accentColor, "#dc2626");
    const spec = {
      propTitle: state.propTitle || "SEC 10-K",
      propMetric: state.propMetric || "CLAUSE 4B",
      propSublabel: state.propSublabel || "PUBLIC FILING",
      propVariant: state.propVariant,
      propItems:
        state.propItems && state.propItems.length > 0
          ? state.propItems
          : [
              { label: "Base Fee Schedule", value: "INCLUDED", highlight: false },
              { label: "Surcharge Provision", value: "ACTIVE", highlight: true },
              { label: "Effective Term", value: "ANNUAL", highlight: false },
            ],
      accentColor: accent,
      seed,
    };
    const key = buildPropCacheKey("filing_ledger_press", spec);
    if (key === lastPropKey) {
      return;
    }
    lastPropKey = key;

    sealMat.color.set(accent);

    const dossierTex = getCachedPropTexture(
      `filing_dossier|${key}`,
      512,
      384,
      (ctx, w, h) => drawDynamicDossierCanvas(ctx, w, h, spec)
    );
    dossierMat.map = dossierTex;
    dossierMat.needsUpdate = true;

    const plateTex = getCachedPropTexture(
      `filing_plate|${key}`,
      384,
      96,
      (ctx, w, h) => drawDynamicNameplateCanvas(ctx, w, h, spec)
    );
    nameplateMat.map = plateTex;
    nameplateMat.needsUpdate = true;
  };

  const update = (state: MacroRigUpdateState) => {
    applyProps(state);

    const { time, beat, xray, payoff, cutawayStyle = "cross_section" } = state;
    const xk = clamp(xray);
    const openAmt = beat === "establishing" ? 0 : easeIO(clamp(xk * 1.15));

    if (cutawayStyle === "exploded") {
      housingClipMat.transparent = false;
      housingClipMat.opacity = 1;
      housingClipMat.depthWrite = true;
      localClipPlane.constant = 1.0;
      clippedShellGroup.position.set(0, 0, lerp(0, 0.24, openAmt));
      nameplateGroup.position.set(0, lerp(0, 0.10, openAmt), 0);
      sliceRimGroup.visible = false;
    } else if (cutawayStyle === "xray_shell") {
      housingClipMat.transparent = true;
      housingClipMat.opacity = lerp(1.0, 0.24, openAmt);
      housingClipMat.depthWrite = openAmt < 0.3;
      localClipPlane.constant = 1.0;
      clippedShellGroup.position.set(0, 0, 0);
      nameplateGroup.position.set(0, 0, 0);
      sliceRimGroup.visible = false;
    } else {
      housingClipMat.transparent = false;
      housingClipMat.opacity = 1;
      housingClipMat.depthWrite = true;
      const sliceZ = lerp(0.28, -0.02, openAmt);
      localClipPlane.constant = sliceZ;
      clippedShellGroup.position.set(0, 0, 0);
      nameplateGroup.position.set(0, 0, 0);
      sliceRimGroup.visible = openAmt > 0.06;
      sliceRimGroup.position.set(0, 0, sliceZ);
    }

    root.updateWorldMatrix(true, false);
    normalMatrix.getNormalMatrix(root.matrixWorld);
    worldClipPlane.copy(localClipPlane).applyMatrix4(root.matrixWorld, normalMatrix);

    // Eccentric cam rotates and plunges the stamping die down onto the highlighted clause (y=0.258 bottom)
    const camPhase = (time * 1.45) % (Math.PI * 2);
    const strikePulse =
      beat === "establishing"
        ? 0.15
        : Math.max(Math.pow(Math.max(0, Math.sin(camPhase)), 2), clamp(payoff) * 0.85);
    camWheel.rotation.z = -camPhase;
    leverPivot.rotation.z = lerp(0.28, -0.32, strikePulse);

    // Ram plunges cleanly down to touch top of embossed seal (0.204 + 0.056 = 0.260)
    const ramY = lerp(0.45, 0.262, strikePulse);
    ramGroup.position.y = ramY;

    // Helical return spring compresses cleanly above die collar
    const springComp = clamp(1 - strikePulse * 0.45, 0.45, 1.05);
    returnSpring.scale.y = springComp;
    returnSpring.position.y = ramY + 0.024;

    // Embossed crimson/accent seal stamps permanently onto clause once struck
    const stamped = clamp(Math.max(strikePulse > 0.72 ? 1 : 0, payoff * 1.2));
    const sealScale = lerp(0.01, 1.0, easeIO(stamped));
    embossedSeal.scale.set(sealScale, 1, sealScale);
  };

  return {
    id: "filing_ledger_press",
    root,
    focusAnchor,
    heroHeight: 0.50,
    setProps: applyProps,
    update,
  };
}
